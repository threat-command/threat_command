// Worker protocol and backend for maps: `maps`, `convertMap`, `convertUnits` (Milestone 3 plan 5.5), with a fake map importer
// (WP-B's convertMap/listMaps are stubs until it lands) and the real unit converter on the synthetic install.
import { describe, expect, it } from 'vitest';
import type { ConvertMapFn, ListMapsFn } from '@threat-command/importer';
import type { MapIndexV0 } from '@threat-command/packs';
import { installTree } from '../../../packages/importer/tests/pipeline/syntheticInstall';
import type { MemoryTree } from '../../../packages/importer/tests/helpers/memoryDirectory';
import { createImporterBackend, type ImportBackend } from '../src/worker/backend';
import { WorkerClient, type WorkerLike } from '../src/worker/client';
import { serve } from '../src/worker/importWorker';
import type { DirectoryInput, FromWorker, ToWorker } from '../src/worker/protocol';

function channel() {
  let toWorker: ((ev: { data: ToWorker }) => void) | null = null;
  let toMain: ((ev: { data: FromWorker }) => void) | null = null;
  const sent: ToWorker[] = [];
  const transfers: Transferable[][] = [];
  const worker: WorkerLike = {
    postMessage(m) { sent.push(m); queueMicrotask(() => toWorker?.({ data: m })); },
    addEventListener(type: 'message' | 'error', l: never) { if (type === 'message') toMain = l; },
    terminate() {},
  };
  const scope = {
    postMessage(m: FromWorker, t?: Transferable[]) { transfers.push(t ?? []); queueMicrotask(() => toMain?.({ data: m })); },
    addEventListener(_t: 'message', l: (ev: { data: ToWorker }) => void) { toWorker = l; },
  };
  return { worker, scope, sent, transfers };
}

const index: MapIndexV0 = {
  schema: 'gen.maps/0',
  maps: [{ id: 'zh.tournament-desert', label: 'Tournament Desert', path: 'maps/tournament-desert/map.json', official: true, skirmish: true, players: 2, size: [2040, 2700] }],
};

function stubBackend(over: Partial<ImportBackend> = {}): ImportBackend {
  const never = async (): Promise<never> => { throw new Error('not used'); };
  return { open: never, units: never, convertUnit: never, maps: async () => index, convertMap: never, convertUnits: never, ...over };
}

describe('worker protocol: maps', () => {
  it('maps() round-trips the index', async () => {
    const ch = channel();
    serve(ch.scope, stubBackend());
    const client = new WorkerClient(ch.worker);
    expect(await client.maps()).toEqual(index);
    expect(ch.sent[0]).toMatchObject({ t: 'maps' });
  });

  it('convertMap() carries pack-qualified files, object ids and diagnostics; buffers are transferred, a shared buffer is copied once', async () => {
    const ch = channel();
    const shared = new Uint8Array([1, 2, 3, 4]);
    const whole = new Uint8Array([9, 9]);
    serve(ch.scope, stubBackend({
      async convertMap(id, progress) {
        progress('map', 1, 2);
        return {
          files: new Map([['zh-maps/maps/x/map.json', whole], ['zh-skin/terrain/a.png', shared], ['zh-skin/terrain/b.png', shared]]),
          objectIds: ['zh.TreeA', 'zh.TreeB'], diagnostics: [{ severity: 'warning', code: 'w', message: id }],
        };
      },
    }));
    const client = new WorkerClient(ch.worker);
    const events: string[] = [];
    const r = await client.convertMap('zh.tournament-desert', (p) => events.push(`${p.phase} ${p.done}/${p.total}`));
    expect(events).toEqual(['map 1/2']);
    expect(r.files.map(([p]) => p)).toEqual(['zh-maps/maps/x/map.json', 'zh-skin/terrain/a.png', 'zh-skin/terrain/b.png']);
    expect(r.objectIds).toEqual(['zh.TreeA', 'zh.TreeB']);
    expect(r.diagnostics[0]?.message).toBe('zh.tournament-desert');
    const byPath = new Map(r.files);
    expect(byPath.get('zh-maps/maps/x/map.json')).toBe(whole.buffer);
    const a = byPath.get('zh-skin/terrain/a.png') as ArrayBuffer;
    const b = byPath.get('zh-skin/terrain/b.png') as ArrayBuffer;
    expect(a).not.toBe(b);                                  // one buffer cannot be transferred twice
    expect([...new Uint8Array(a)]).toEqual([1, 2, 3, 4]);
    expect([...new Uint8Array(b)]).toEqual([1, 2, 3, 4]);
    expect(ch.transfers.at(-1)).toHaveLength(3);
  });

  it('convertUnits() sends the ids and returns skin-relative files', async () => {
    const ch = channel();
    serve(ch.scope, stubBackend({
      async convertUnits(ids) { return { files: new Map(ids.map((i) => [`visual-states/${i}.json`, new Uint8Array([1])])), diagnostics: [] }; },
    }));
    const client = new WorkerClient(ch.worker);
    const r = await client.convertUnits(['zh.A', 'zh.B']);
    expect(ch.sent[0]).toMatchObject({ t: 'convertUnits', ids: ['zh.A', 'zh.B'] });
    expect(r.files.map(([p]) => p)).toEqual(['visual-states/zh.A.json', 'visual-states/zh.B.json']);
  });

  it('a backend failure rejects with the message', async () => {
    const ch = channel();
    serve(ch.scope, stubBackend({ async convertMap() { throw new Error('convertMap: not implemented'); } }));
    const client = new WorkerClient(ch.worker);
    await expect(client.convertMap('zh.x')).rejects.toThrow('convertMap: not implemented');
  });
});

function files(tree: MemoryTree, prefix: string): File[] {
  const out: File[] = [];
  for (const [name, v] of Object.entries(tree)) {
    if (typeof v === 'string' || v instanceof Uint8Array) {
      const f = new File([(typeof v === 'string' ? new TextEncoder().encode(v) : v) as BlobPart], name);
      Object.defineProperty(f, 'webkitRelativePath', { value: `${prefix}/${name}` });
      out.push(f);
    } else out.push(...files(v, `${prefix}/${name}`));
  }
  return out;
}
const input = (): DirectoryInput => ({ kind: 'files', files: files(installTree(), 'Zero Hour'), root: 'Zero Hour' });

describe('importer backend: maps and several objects', () => {
  const seen: Array<{ skip: string[] }> = [];
  const listMaps: ListMapsFn = async () => ({
    maps: [
      { id: 'zh.tournament-lake', vfsPath: 'maps/tournament lake/tournament lake.map', label: 'Tournament Lake', official: true, skirmish: true, players: 4, size: [400, 380] },
      { id: 'zh.tournament-desert', vfsPath: 'maps/x', label: null, official: true, skirmish: true, players: 2, size: [2040, 2700] },
    ],
    diagnostics: [],
  });
  const convertMap: ConvertMapFn = async (_data, id, opts) => {
    const skip = opts?.skip ?? new Set<string>();
    seen.push({ skip: [...skip].sort() });
    const all = new Map<string, Uint8Array>([
      [`zh-maps/maps/${id}/map.json`, new Uint8Array([1])], ['zh-skin/terrain/sand.png', new Uint8Array([2])], ['zh-skin/visual-states/zh.T.json', new Uint8Array([3])],
    ]);
    const files = new Map([...all].filter(([p]) => !skip.has(p)));
    return { id, files, map: {} as never, look: {} as never, objectIds: ['zh.TreeA'], diagnostics: [] };
  };

  it('maps() lists the importer\'s maps as an index sorted by id, with the map.json path', async () => {
    const backend = createImporterBackend({ listMaps, convertMap });
    await backend.open(input(), null, 'stock');
    const idx = await backend.maps();
    expect(idx.schema).toBe('gen.maps/0');
    expect(idx.maps.map((m) => [m.id, m.label, m.path, m.players, m.size])).toEqual([
      ['zh.tournament-desert', null, 'maps/tournament-desert/map.json', 2, [2040, 2700]],
      ['zh.tournament-lake', 'Tournament Lake', 'maps/tournament-lake/map.json', 4, [400, 380]],
    ]);
  });

  it('convertMap() skips skin files the page already holds (not visual states) and refuses before open', async () => {
    const backend = createImporterBackend({ listMaps, convertMap });
    await expect(backend.convertMap('zh.m', () => undefined)).rejects.toThrow('open a data folder first');
    await backend.open(input(), null, 'stock');
    const first = await backend.convertMap('zh.m', () => undefined);
    expect([...first.files.keys()].sort()).toEqual(['zh-maps/maps/zh.m/map.json', 'zh-skin/terrain/sand.png', 'zh-skin/visual-states/zh.T.json']);
    expect(first.objectIds).toEqual(['zh.TreeA']);
    const second = await backend.convertMap('zh.m', () => undefined);
    // sand.png was sent; the map's own files and visual states come again
    expect([...second.files.keys()].sort()).toEqual(['zh-maps/maps/zh.m/map.json', 'zh-skin/visual-states/zh.T.json']);
    expect(seen.at(-1)?.skip).toEqual(['zh-skin/terrain/sand.png']);
  });

  it('convertUnits() converts several objects, shares the sent set with convertUnit, and reports a bad id without failing the batch', async () => {
    const backend = createImporterBackend({ listMaps, convertMap });
    await backend.open(input(), null, 'stock');
    await backend.convertUnit('zh.UvTank', () => undefined);
    const phases: string[] = [];
    const r = await backend.convertUnits(['zh.UvTank', 'zh.UvJeep', 'zh.Nope'], (p, d, t) => phases.push(`${p} ${d}/${t}`));
    // the tank's glb was sent by convertUnit, so only its visual states come again
    expect(r.files.has('models/uvtank.glb')).toBe(false);
    expect(r.files.has('visual-states/zh.UvTank.json')).toBe(true);
    expect(r.files.has('models/uvjeep.glb')).toBe(true);
    expect(r.files.has('visual-states/zh.UvJeep.json')).toBe(true);
    expect(r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message)).toEqual(['zh.Nope: unknown unit zh.Nope']);
    expect(phases[0]).toBe('objects 0/3');
    expect(phases.at(-1)).toBe('objects 3/3');
  });
});
