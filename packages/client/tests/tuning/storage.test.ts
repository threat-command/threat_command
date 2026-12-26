// Saving and opening overlays (M7 WP-B, plan 9.3): the picker when the browser has one, a download and a file input when not, the dev store
// client; every save is stableJson in the documented key order, every open is validated. Mutation B6 (no fallback when showSaveFilePicker is
// missing) fails the first test.
import { describe, expect, it } from 'vitest';
import type { OverlayIssue, OverlayV1 } from '@threat-command/packs';
import { DevOverlayStore, OVERLAY_WRITE_HEADER, canonicalOverlay, openFromFiles, overlayFileName, parseOverlayText, saveToFile, serializeOverlay } from '../../src/tuning/storage';
import type { FileHandleLike, StorageEnv } from '../../src/tuning/storage';
import { CRUSADER, GUN, GUN_CLONE, overlay } from './fixtureDocs';

const buff: OverlayV1 = {
  // keys deliberately out of the documented order: the writer puts them back
  patches: [
    { op: 'clone', kind: 'weapons', entry: GUN_CLONE, from: GUN },
    { value: 90, path: 'damage.primary', entry: GUN_CLONE, kind: 'weapons', op: 'set' } as OverlayV1['patches'][number],
  ],
  targets: { schema: '^3', pack: 'zh-rules' } as OverlayV1['targets'],
  label: 'Crusader buff', id: 'owner-crusader-buff', schema: 'gen.overlay/1',
  source: { exportedAt: '2026-10-19T20:00:00Z', ref: null, tool: 'game-panel' } as OverlayV1['source'],
};

function envWith(parts: Partial<StorageEnv>): StorageEnv & { downloads: { name: string; text: string }[] } {
  const downloads: { name: string; text: string }[] = [];
  return { download: (name, text) => void downloads.push({ name, text }), pickFiles: async () => [], ...parts, downloads };
}

const okValidator = (): OverlayIssue[] => [];

describe('tuning.storage', () => {
  it('save falls back to a download', async () => {
    const env = envWith({});
    const r = await saveToFile(buff, env);
    expect(r).toEqual({ saved: true, via: 'download', name: 'owner-crusader-buff.json' });
    expect(env.downloads).toEqual([{ name: 'owner-crusader-buff.json', text: serializeOverlay(buff) }]);
  });

  it('save uses the save picker when the browser has one, and a cancelled picker saves nothing', async () => {
    const written: string[] = [];
    const handle: FileHandleLike = { name: 'owner-crusader-buff.json', getFile: async () => ({ text: async () => '' }), createWritable: async () => ({ write: async (d) => void written.push(d), close: async () => undefined }) };
    const env = envWith({ showSaveFilePicker: async (o) => { expect(o.suggestedName).toBe('owner-crusader-buff.json'); return handle; } });
    expect(await saveToFile(buff, env)).toEqual({ saved: true, via: 'picker', name: 'owner-crusader-buff.json' });
    expect(written).toEqual([serializeOverlay(buff)]);
    expect(env.downloads).toEqual([]);
    const abort = Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' });
    const cancelled = envWith({ showSaveFilePicker: async () => { throw abort; } });
    expect(await saveToFile(buff, cancelled)).toEqual({ saved: false, cancelled: true, message: 'save cancelled' });
    expect(cancelled.downloads).toEqual([]);
  });

  it('every save writes stableJson in the documented key order', () => {
    const text = serializeOverlay(buff);
    expect(Object.keys(JSON.parse(text) as object)).toEqual(['schema', 'id', 'label', 'targets', 'source', 'patches']);
    expect(text).toBe(`{
  "schema": "gen.overlay/1",
  "id": "owner-crusader-buff",
  "label": "Crusader buff",
  "targets": {
    "pack": "zh-rules",
    "schema": "^3"
  },
  "source": {
    "tool": "game-panel",
    "ref": null,
    "exportedAt": "2026-10-19T20:00:00Z"
  },
  "patches": [
    {
      "op": "clone",
      "kind": "weapons",
      "entry": "${GUN_CLONE}",
      "from": "${GUN}"
    },
    {
      "op": "set",
      "kind": "weapons",
      "entry": "${GUN_CLONE}",
      "path": "damage.primary",
      "value": 90
    }
  ]
}
`);
    expect(overlayFileName(buff)).toBe('owner-crusader-buff.json');
  });

  it('the writer keeps the optional fields (description, madeAgainst) in their documented places', () => {
    const full: OverlayV1 = { ...buff, description: 'Cheaper, harder-hitting Crusader', madeAgainst: { contentHash: '1a2b3c4d' } };
    expect(Object.keys(JSON.parse(serializeOverlay(full)) as object)).toEqual(['schema', 'id', 'label', 'description', 'targets', 'madeAgainst', 'source', 'patches']);
  });

  it('save -> open gives the same overlay (AC4.3 round trip, through the file fallback)', async () => {
    const env = envWith({});
    await saveToFile(buff, env);
    const back = await openFromFiles(envWith({ pickFiles: async () => env.downloads }), okValidator);
    expect(back.problems).toEqual([]);
    expect(back.overlays).toEqual([canonicalOverlay(buff)]);
  });

  it('open validates every file: a bad document is refused with its issue, the good ones open', async () => {
    const validate = (doc: unknown): OverlayIssue[] => ((doc as OverlayV1).id === 'bad-one' ? [{ severity: 'error', code: 'bad-op', overlay: 'bad-one', patch: 0, at: 'patches[0].op', message: 'unknown op "remove"' }] : []);
    const files = [
      { name: 'good.json', text: serializeOverlay(overlay('good', [{ op: 'set', kind: 'objects', entry: CRUSADER, path: 'cost.money', value: 700 }])) },
      { name: 'bad-one.json', text: serializeOverlay(overlay('bad-one', [])) },
      { name: 'notjson.json', text: '{nope' },
      { name: 'wrong.json', text: '{"schema":"gen.overlay/2","id":"x","label":"x","targets":{"pack":"zh-rules","schema":"^3"},"patches":[]}' },
    ];
    const r = await openFromFiles(envWith({ pickFiles: async () => files }), validate);
    expect(r.overlays.map((o) => o.id)).toEqual(['good']);
    expect(r.problems.map((p) => p.name)).toEqual(['bad-one.json', 'notjson.json', 'wrong.json']);
    expect(r.problems[0]?.message).toBe('bad-op at patches[0].op: unknown op "remove"');
  });

  it('the real validateOverlay: a good file opens clean, a bad op is refused with its code and place, a repeated path opens with a note', () => {
    const good = parseOverlayText(serializeOverlay(buff));
    expect(good).toMatchObject({ ok: true, warnings: [], note: null });
    const bad = parseOverlayText(JSON.stringify({ ...overlay('bad-op', []), patches: [{ op: 'remove', kind: 'objects', entry: CRUSADER, path: 'cost.money' }] }));
    expect(bad.ok ? 'opened' : bad.issues.map((i) => [i.code, i.at])).toEqual([['bad-op', 'patches[0].op']]);
    const twice = parseOverlayText(serializeOverlay(overlay('twice', [
      { op: 'set', kind: 'objects', entry: CRUSADER, path: 'cost.money', value: 700 },
      { op: 'mul', kind: 'objects', entry: CRUSADER, path: 'cost.money', value: 1.1 },
    ])));
    expect(twice.ok && [twice.warnings.map((w) => w.code), twice.note]).toEqual([['repeated-path'], 'twice.json opened with a warning: repeated-path at patches[1].path.']);
    const broken = (): OverlayIssue[] => { throw new Error('boom'); };
    expect(parseOverlayText(serializeOverlay(buff), broken)).toMatchObject({ ok: false, message: 'boom' });
  });

  it('the open picker is used when present; cancelling it opens nothing', async () => {
    const handle: FileHandleLike = { name: 'b.json', getFile: async () => ({ text: async () => serializeOverlay(buff) }) };
    expect((await openFromFiles(envWith({ showOpenFilePicker: async () => [handle] }), okValidator)).overlays.map((o) => o.id)).toEqual(['owner-crusader-buff']);
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    expect(await openFromFiles(envWith({ showOpenFilePicker: async () => { throw abort; } }), okValidator)).toEqual({ overlays: [], problems: [], notes: [] });
  });

  it('the dev store client: available() needs {overlays: true}; write PUTs stableJson with the write header', async () => {
    const calls: { url: string; init?: { method?: string; headers?: Record<string, string>; body?: string } }[] = [];
    const reply = (status: number, text: string) => ({ ok: status < 300, status, text: async () => text });
    const store = new DevOverlayStore(async (url, init) => {
      calls.push({ url, ...(init ? { init } : {}) });
      if (url.endsWith('status')) return reply(200, '{"overlays":true}');
      if (url.endsWith('/')) return reply(200, '[{"id":"a","name":"a.json","size":1,"modified":"x"}]');
      return init?.method === 'PUT' ? reply(200, '{}') : reply(200, serializeOverlay(buff));
    });
    expect(await store.available()).toBe(true);
    expect(await store.list()).toEqual([{ id: 'a', name: 'a.json', size: 1, modified: 'x' }]);
    expect(await store.write(buff)).toEqual({ saved: true, via: 'dev', name: 'owner-crusader-buff.json' });
    const put = calls.find((c) => c.init?.method === 'PUT');
    expect([put?.url, put?.init?.headers?.[OVERLAY_WRITE_HEADER], put?.init?.body]).toEqual(['/__gen/overlays/owner-crusader-buff.json', '1', serializeOverlay(buff)]);
    expect((await store.read('owner-crusader-buff', okValidator)).ok).toBe(true);
    expect(await store.read('../etc', okValidator)).toMatchObject({ ok: false });
    // a build or a server without the store: an HTML page, a 404, a network error
    expect(await new DevOverlayStore(async () => reply(200, '<!doctype html>')).available()).toBe(false);
    expect(await new DevOverlayStore(async () => reply(404, 'no')).available()).toBe(false);
    expect(await new DevOverlayStore(async () => { throw new Error('offline'); }).available()).toBe(false);
  });
});
