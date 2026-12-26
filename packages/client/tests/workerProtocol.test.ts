import { describe, expect, it } from 'vitest';
import type { ImportBackend } from '../src/worker/backend';
import { WorkerClient, type WorkerLike } from '../src/worker/client';
import { serve } from '../src/worker/importWorker';
import type { FromWorker, ToWorker } from '../src/worker/protocol';

/** Two ends of a fake worker channel: messages are delivered asynchronously, like postMessage. */
function channel() {
  let toWorker: ((ev: { data: ToWorker }) => void) | null = null;
  let toMain: ((ev: { data: FromWorker }) => void) | null = null;
  let onError: ((ev: { message?: string }) => void) | null = null;
  const sent: ToWorker[] = [];
  const transfers: Transferable[][] = [];
  const worker: WorkerLike = {
    postMessage(m) { sent.push(m); queueMicrotask(() => toWorker?.({ data: m })); },
    addEventListener(type: 'message' | 'error', l: never) { if (type === 'message') toMain = l; else onError = l; },
    terminate() {},
  };
  const scope = {
    postMessage(m: FromWorker, t?: Transferable[]) { transfers.push(t ?? []); queueMicrotask(() => toMain?.({ data: m })); },
    addEventListener(_t: 'message', l: (ev: { data: ToWorker }) => void) { toWorker = l; },
  };
  return {
    worker, scope, sent, transfers,
    crash: (message: string) => onError?.({ message }),
    deliver: (m: FromWorker) => toMain?.({ data: m }),
  };
}

const plan = { archives: [], excluded: [] };
const unitsFile = { schema: 'gen.units/0' as const, factions: [], units: [] };
const bindings = { schema: 'gen.skin-bindings/0' as const, bindings: {} };

function backend(over: Partial<ImportBackend> = {}): ImportBackend {
  return {
    async open() { return plan; },
    async units() { return { units: unitsFile, bindings }; },
    async audioCatalog() { return null; },
    async audioSample() { return null; },
    async convertUnit(id, progress) {
      progress('models', 1, 2);
      progress('textures', 2, 2);
      return { files: new Map([[`visual-states/${id}.json`, new Uint8Array([1, 2, 3])]]), diagnostics: [{ severity: 'info', code: 'x', message: 'm' }] };
    },
    ...over,
  };
}

describe('worker protocol: client <-> worker loop', () => {
  it('correlates replies to requests by reqId, out of order', async () => {
    const ch = channel();
    let release: (() => void) | null = null;
    serve(ch.scope, backend({
      convertUnit: (id) => (id === 'slow'
        ? new Promise((r) => { release = () => r({ files: new Map(), diagnostics: [] }); })
        : Promise.resolve({ files: new Map([['a', new Uint8Array(1)]]), diagnostics: [] })),
    }));
    const client = new WorkerClient(ch.worker);
    const slow = client.convertUnit('slow');
    const fast = await client.convertUnit('fast');
    expect(fast.files.map(([p]) => p)).toEqual(['a']);
    expect(client.inFlight).toBe(1);
    release!();
    expect((await slow).files).toEqual([]);
    expect(client.inFlight).toBe(0);
    expect(new Set(ch.sent.map((m) => m.reqId)).size).toBe(2);
  });

  it('delivers progress events to the requester only', async () => {
    const ch = channel();
    serve(ch.scope, backend());
    const client = new WorkerClient(ch.worker);
    const events: string[] = [];
    const r = await client.convertUnit('zh.X', (p) => events.push(`${p.phase} ${p.done}/${p.total}`));
    expect(events).toEqual(['models 1/2', 'textures 2/2']);
    expect(r.diagnostics).toEqual([{ severity: 'info', code: 'x', message: 'm' }]);
  });

  it('transfers unit file buffers and does not copy a whole-buffer view', async () => {
    const ch = channel();
    const whole = new Uint8Array([9, 9]);
    const view = new Uint8Array([0, 1, 2, 3, 4]).subarray(1, 3); // does not own its buffer
    serve(ch.scope, backend({ convertUnit: async () => ({ files: new Map([['whole', whole], ['view', view]]), diagnostics: [] }) }));
    const client = new WorkerClient(ch.worker);
    const r = await client.convertUnit('u');
    const byPath = new Map(r.files);
    expect(byPath.get('whole')).toBe(whole.buffer);
    expect([...new Uint8Array(byPath.get('view') as ArrayBuffer)]).toEqual([1, 2]);
    expect(byPath.get('view')!.byteLength).toBe(2);
    const last = ch.transfers[ch.transfers.length - 1] as ArrayBuffer[];
    expect(last).toHaveLength(2);
  });

  it('turns a backend failure into a rejected promise with the message', async () => {
    const ch = channel();
    serve(ch.scope, backend({ async open() { throw new Error('boom: not implemented'); } }));
    const client = new WorkerClient(ch.worker);
    await expect(client.open({ kind: 'http', baseUrl: 'http://x/' }, null, 'stock')).rejects.toThrow('boom: not implemented');
    expect(client.inFlight).toBe(0);
  });

  it('open() sends the directories and profile and resolves with the plan', async () => {
    const ch = channel();
    serve(ch.scope, backend());
    const client = new WorkerClient(ch.worker);
    const got = await client.open({ kind: 'http', baseUrl: 'http://x/zh/' }, { kind: 'http', baseUrl: 'http://x/base/' }, 'installed');
    expect(got).toEqual(plan);
    expect(ch.sent[0]).toMatchObject({ t: 'open', profile: 'installed', zh: { kind: 'http' }, base: { kind: 'http' } });
  });

  it('units() returns the units file and bindings', async () => {
    const ch = channel();
    serve(ch.scope, backend());
    const client = new WorkerClient(ch.worker);
    expect(await client.units()).toEqual({ units: unitsFile, bindings });
  });

  it('a worker crash rejects every in-flight request', async () => {
    const ch = channel();
    const client = new WorkerClient(ch.worker); // no serve(): nobody answers
    const a = client.units();
    const b = client.convertUnit('u');
    ch.crash('worker exploded');
    await expect(a).rejects.toThrow('worker exploded');
    await expect(b).rejects.toThrow('worker exploded');
  });

  it('ignores a late reply for an unknown reqId', async () => {
    const ch = channel();
    const client = new WorkerClient(ch.worker);
    const p = client.units();
    ch.deliver({ t: 'units', reqId: 999, units: unitsFile, bindings }); // nobody asked for reqId 999
    expect(client.inFlight).toBe(1);
    ch.deliver({ t: 'units', reqId: ch.sent[0]!.reqId, units: unitsFile, bindings });
    expect(await p).toEqual({ units: unitsFile, bindings });
    expect(client.inFlight).toBe(0);
  });
});

describe('worker protocol: progress while opening and listing units', () => {
  it('forwards backend progress for open and units to the requester', async () => {
    const ch = channel();
    serve(ch.scope, backend({
      async open(_zh, _base, _profile, progress) { progress?.('Opening archives', 1, 2); progress?.('Opening archives', 2, 2); return plan; },
      async units(progress) { progress?.('Reading object definitions', 0, 1); return { units: unitsFile, bindings }; },
    }));
    const client = new WorkerClient(ch.worker);
    const events: string[] = [];
    await client.open({ kind: 'http', baseUrl: 'http://x/' }, null, 'stock', (p) => events.push(`${p.phase} ${p.done}/${p.total}`));
    await client.units((p) => events.push(`${p.phase} ${p.done}/${p.total}`));
    expect(events).toEqual(['Opening archives 1/2', 'Opening archives 2/2', 'Reading object definitions 0/1']);
  });
});

describe('worker protocol: audio (Milestone 6)', () => {
  const audioBackend = (): ImportBackend => backend({
    async audioCatalog() { return { schema: 'gen.audio/0', events: [], eva: [], misc: [] }; },
    async audioSample(path) { return path === 'audio/sounds/a.wav' ? new Uint8Array([1, 2, 3, 4]) : null; },
  });

  it('the catalogue arrives, a sample arrives as bytes through a transferred buffer, and an unknown sample is null', async () => {
    const ch = channel();
    serve(ch.scope, audioBackend());
    const client = new WorkerClient(ch.worker);
    expect((await client.audioCatalog())?.schema).toBe('gen.audio/0');
    expect([...(await client.audioSample('audio/sounds/a.wav'))!]).toEqual([1, 2, 3, 4]);
    expect(await client.audioSample('audio/sounds/none.wav')).toBeNull();
    expect(ch.transfers.filter((t) => t.length > 0)).toHaveLength(1);
  });
});

describe('worker protocol: skin documents and files (Look milestone, frozen after phase 0)', () => {
  const skinBackend = (): ImportBackend => backend({
    async skinDoc(doc, key) { return doc === 'uiLayout' ? (key === 'controlbar' ? { schema: 'gen.ui-layout/0', id: key } : null) : { schema: 'gen.particles/0', systems: [] }; },
    async skinFile(path) { return path === 'textures/a.png' ? new Uint8Array([9, 8, 7]) : null; },
  });

  it('a document arrives as JSON, a keyed one by its key, and a document the registry lacks is null', async () => {
    const ch = channel();
    serve(ch.scope, skinBackend());
    const client = new WorkerClient(ch.worker);
    expect(await client.skinDoc('particles')).toEqual({ schema: 'gen.particles/0', systems: [] });
    expect(await client.skinDoc('uiLayout', 'controlbar')).toEqual({ schema: 'gen.ui-layout/0', id: 'controlbar' });
    expect(await client.skinDoc('uiLayout', 'nope')).toBeNull();
    const asked = ch.sent.filter((m): m is Extract<ToWorker, { t: 'skinDoc' }> => m.t === 'skinDoc');
    expect(asked.map((m) => [m.doc, m.key])).toEqual([['particles', undefined], ['uiLayout', 'controlbar'], ['uiLayout', 'nope']]);
  });

  it('a file arrives as bytes through a transferred buffer, and an unknown file is null', async () => {
    const ch = channel();
    serve(ch.scope, skinBackend());
    const client = new WorkerClient(ch.worker);
    expect([...(await client.skinFile('textures/a.png'))!]).toEqual([9, 8, 7]);
    expect(await client.skinFile('textures/none.png')).toBeNull();
    expect(ch.transfers.filter((t) => t.length > 0)).toHaveLength(1);
  });

  it('a backend failure comes back as a rejected request naming the message', async () => {
    const ch = channel();
    serve(ch.scope, backend({ async skinDoc() { throw new Error('gen.fx/0 is invalid'); } }));
    const client = new WorkerClient(ch.worker);
    await expect(client.skinDoc('fxLists')).rejects.toThrow('gen.fx/0 is invalid');
  });
});
