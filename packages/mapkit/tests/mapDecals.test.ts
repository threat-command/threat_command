// Map-placed ground decals (Map 01 build plan S3): look only. The hash protection is pinned here by name: a decal never moves `logicHash` (replays and saves would break), a map without
// decals keeps the `lookHash` it had before the feature (the literals below were measured on main at 7339d7ed5, before any decal code), and the list survives every route a map takes:
// compile, `.tcmap` export and import, an editor session's save, a resize.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAX_MAP_DECALS, MAX_STRIP_POINTS, validateMapSrc, validateMapSrcShape } from '@threat-command/packs';
import type { MapSrcDecalV0 } from '@threat-command/packs';
import { cloneFolder, compile, decodeFolder, encodeFolder, packTcmap, unpackTcmap } from '../src';
import type { MapSrcFolder } from '../src';
import { MapDoc } from '../src/editor';
import { compiledOf, legacyCompiledOf, modernCompiledOf, legacyFolderOf, modernFolderOf, palette, palette2050 } from './helpers';
import { hill } from './editor/helpers';

/** What `compile` gave on main before this feature: [logicHash, lookHash, sourceHash]. */
const BEFORE: Record<string, [string, string, string]> = {
  'seed7 gen 1.1.0': ['66215408948ca0e95b2af20bc11d930fe890ff9c9980d40fd71d3e3341395ba5', '6eab9a102986772f49653c78558dfcff159370cb45e138385b373b34b8c07b77', '95cd61bc4f3007f3f0008ba34f0d26dc6dde79bfc7fe63cffe8931f75369086e'],
  'seed1 gen 1.0.0 (s1-first-light)': ['3b831f07e4debc80eedfb13c25a71886090a708ebc3c4700a9751dad5f4c8fad', 'ce78464ba31cfea8b3d11da7ef870c1f72a54540739ccbba923edb2cc8a9a40b', 'c26a1b13aa08ea95d20d9987d9035ba89eeb8ea35a0203285afdc86e273cab5c'],
  'seed5 gen 1.2.0': ['b6c064b68bcaff038abd14b3b3bd7deb04950acb9890ac6cd1c1554d476c10e3', '1b11eb5cb2acd466dd22c55057d39fbeaa475557531a6982106e43792bd1d0a3', '31e86347e1b60b92e4e421c6223b4369b23b578f49992590ea7423c644656e23'],
  'seed12 gen 1.2.0': ['86af003440846e8e2051bfa7ad9f4b0ce984c7becd1d82b91d344ff90a62e6a7', '50c5e28cb3cf2ecf5fb788f1f734adbf7d61d9d7e5da1dbbe87955fcb189ec8e', '5925d0902ab244235354704f82b82211144fa06100e05a88ad12d703d2174252'],
};
/** The committed core map's own files compiled (the route the game and `maps:build` take). */
const COMMITTED_FIRST_LIGHT: [string, string, string] = ['3b831f07e4debc80eedfb13c25a71886090a708ebc3c4700a9751dad5f4c8fad', '0d2a92994ade6980330fb0027b7ad577586b9c7b1b379334a74a2799b2280f1b', '0b1cd2043f167bca19c02b8908ac1185769c061a290e805ae21a88a3780e3732'];

const DECALS: MapSrcDecalV0[] = [
  { uid: 'd1', kind: 'crater-m', pos: [800, 900], angle: 0.5, size: [30, 30], alpha: 0.9 },
  { uid: 'd2', kind: 'rubble-spill', pos: [900, 950], angle: 1.2, size: [28, 24], alpha: 0.8 },
  { uid: 'd3', kind: 'tyre-track', points: [[700, 700], [760, 720], [820, 760]], width: 8, alpha: 0.7 },
];
const withDecals = (f: MapSrcFolder, decals: MapSrcDecalV0[] = DECALS): MapSrcFolder => { const c = cloneFolder(f); c.doc.decals = structuredClone(decals); return c; };
const triple = (c: { logicHash: string; lookHash: string; sourceHash: string }): [string, string, string] => [c.logicHash, c.lookHash, c.sourceHash];

describe('decals never move the sim identity', () => {
  it('logicHash of a map with decals equals the same map without, and the sim input is deep equal', async () => {
    const plain = await legacyCompiledOf(1);
    const decorated = await compile(withDecals(legacyFolderOf(1)), { palette });
    expect(decorated.decals).toHaveLength(3);
    expect(decorated.logicHash).toBe('3b831f07e4debc80eedfb13c25a71886090a708ebc3c4700a9751dad5f4c8fad');
    expect(decorated.logicHash).toBe(plain.logicHash);
    // not only the hash: everything the sim is given is the same (the document minus its hash fields, the heights, the cliffs, the roads)
    const strip = (m: typeof plain.map): unknown => ({ ...m, meta: { ...m.meta, lookHash: null, sourceHash: null } });
    expect(strip(decorated.map)).toEqual(strip(plain.map));
    expect(Array.from(decorated.heights)).toEqual(Array.from(plain.heights));
    expect(Array.from(decorated.cliffs)).toEqual(Array.from(plain.cliffs));
    expect(decorated.roads).toEqual(plain.roads);
  });

  it('a different set of decals still gives the same logicHash', async () => {
    const other: MapSrcDecalV0[] = [{ uid: 'x', kind: 'worn-patch', pos: [1000, 1000], angle: 0, size: [44, 44], alpha: 0.4 }];
    expect((await compile(withDecals(legacyFolderOf(1), other), { palette })).logicHash).toBe('3b831f07e4debc80eedfb13c25a71886090a708ebc3c4700a9751dad5f4c8fad');
    expect((await compile(withDecals(modernFolderOf(5)), { palette: palette2050 })).logicHash).toBe(BEFORE['seed5 gen 1.2.0']?.[0]);
  });
});

describe('an existing map keeps its hashes', () => {
  it('lookHash, logicHash and sourceHash of four generated maps are what main gave before the feature', async () => {
    expect(triple(await compiledOf(7))).toEqual(BEFORE['seed7 gen 1.1.0']);
    expect(triple(await legacyCompiledOf(1))).toEqual(BEFORE['seed1 gen 1.0.0 (s1-first-light)']);
    expect(triple(await modernCompiledOf(5))).toEqual(BEFORE['seed5 gen 1.2.0']);
    expect(triple(await modernCompiledOf(12))).toEqual(BEFORE['seed12 gen 1.2.0']);
  });

  it('the committed core map s1-first-light, compiled from its own files, has its old lookHash and no decals.json', async () => {
    const dir = new URL('../../../content/maps/core/s1-first-light/', import.meta.url);
    const files: Record<string, Uint8Array> = {};
    for (const n of readdirSync(dir)) if (/\.(json|png)$/.test(n)) files[n] = new Uint8Array(readFileSync(new URL(n, dir)));
    const c = await compile(await decodeFolder(files), { palette: palette2050 });
    expect(triple(c)).toEqual(COMMITTED_FIRST_LIGHT);
    expect(Object.keys(c.packFiles()).some((p) => p.endsWith('decals.json'))).toBe(false);
  });

  it('an empty decals list is the same look as no list', async () => {
    const c = await compile(withDecals(legacyFolderOf(1), []), { palette });
    expect(c.lookHash).toBe((BEFORE['seed1 gen 1.0.0 (s1-first-light)'] as [string, string, string])[1]);
    expect(Object.keys(c.packFiles()).some((p) => p.endsWith('decals.json'))).toBe(false);
  });
});

describe('the look identity sees decals', () => {
  it('lookHash moves when a map gains decals and again when one is edited, and the same list gives the same hash', async () => {
    const a = await compile(withDecals(legacyFolderOf(1)), { palette });
    const b = await compile(withDecals(legacyFolderOf(1)), { palette });
    const edited = structuredClone(DECALS);
    (edited[0] as { alpha: number }).alpha = 0.5;
    const c = await compile(withDecals(legacyFolderOf(1), edited), { palette });
    const plain = BEFORE['seed1 gen 1.0.0 (s1-first-light)'] as [string, string, string];
    expect(a.lookHash).not.toBe(plain[1]);
    expect(b.lookHash).toBe(a.lookHash);
    expect(c.lookHash).not.toBe(a.lookHash);
    expect(a.sourceHash).not.toBe(plain[2]);
  });

  it('decals.json is written beside the map, with the list as it is in the source', async () => {
    const c = await compile(withDecals(legacyFolderOf(1)), { palette });
    const files = c.packFiles();
    const path = Object.keys(files).find((p) => p.endsWith('/decals.json'));
    expect(path).toBe(Object.keys(files).find((p) => p.endsWith('/map.json'))?.replace(/map\.json$/, 'decals.json'));
    expect(path).toMatch(/^maps\/[^/]+\/decals\.json$/);
    const doc = JSON.parse(new TextDecoder().decode(files[path as string])) as { schema: string; decals: unknown };
    expect(doc.schema).toBe('gen.map-decals/0');
    expect(doc.decals).toEqual(DECALS);
  });
});

describe('validation', () => {
  const doc = (decals: unknown): unknown => ({ ...legacyFolderOf(1).doc, decals });
  const first = (decals: unknown): { path: string; message: string } | undefined => validateMapSrc(doc(decals)).errors[0];

  it('an unknown kind fails with its path and the kinds there are', () => {
    const e = first([{ uid: 'a', kind: 'meteor', pos: [100, 100], angle: 0, size: [10, 10], alpha: 1 }]);
    expect(e?.path).toBe('decals[0].kind');
    expect(e?.message).toContain('unknown decal kind "meteor"');
    expect(e?.message).toContain('crater-m');
  });
  it('a decal outside the playable area, a duplicate uid, a bad alpha, a kind used as the wrong shape and too many all fail by path', () => {
    expect(first([{ uid: 'a', kind: 'crater-s', pos: [99999, 100], angle: 0, size: [10, 10], alpha: 1 }])?.path).toBe('decals[0].pos');
    expect(first([{ uid: 'a', kind: 'tyre-track', points: [[10, 10], [20, 3e5]], width: 8, alpha: 1 }])?.path).toBe('decals[0].points[1]');
    const one = { uid: 'a', kind: 'crater-s', pos: [100, 100], angle: 0, size: [10, 10], alpha: 1 };
    expect(first([one, { ...one }])?.path).toBe('decals[1].uid');
    expect(first([{ ...one, alpha: 1.5 }])?.path).toBe('decals[0].alpha');
    expect(first([{ ...one, kind: 'tyre-track' }])?.path).toBe('decals[0]');
    expect(first([{ uid: 'a', kind: 'crater-s', points: [[1, 1], [2, 2]], width: 3, alpha: 1 }])?.path).toBe('decals[0]');
    const many = Array.from({ length: MAX_MAP_DECALS + 1 }, (_, i) => ({ ...one, uid: `u${i}` }));
    expect(first(many)?.path).toBe('decals');
    expect(validateMapSrc(doc(many.slice(0, MAX_MAP_DECALS))).ok).toBe(true);
  });
  it('a strip of more than MAX_STRIP_POINTS points fails with the path of its points, by the validator and by the schema table', () => {
    const line = (n: number): [number, number][] => Array.from({ length: n }, (_, i) => [10 + i, 10]);
    const strip = (n: number): unknown => ({ uid: 'a', kind: 'tyre-track', points: line(n), width: 8, alpha: 1 });
    expect(validateMapSrc(doc([strip(MAX_STRIP_POINTS)])).ok).toBe(true);
    const e = first([strip(MAX_STRIP_POINTS + 1)]);
    expect([e?.path, e?.message]).toEqual(['decals[0].points', `has ${MAX_STRIP_POINTS + 1} points, a strip may have at most ${MAX_STRIP_POINTS}`]);
    expect(validateMapSrcShape(doc([strip(MAX_STRIP_POINTS)])).ok).toBe(true);
    expect(validateMapSrcShape(doc([strip(MAX_STRIP_POINTS + 1)])).ok).toBe(false);
    expect(MAX_MAP_DECALS).toBe(2000);
  });
  it('a map with good decals validates, and so does one with no list', () => {
    expect(validateMapSrc(doc(DECALS)).ok).toBe(true);
    expect(validateMapSrc(legacyFolderOf(1).doc).ok).toBe(true);
  });
  it('compile refuses a map whose decals do not validate, naming the path', async () => {
    const bad = withDecals(legacyFolderOf(1), [{ uid: 'a', kind: 'meteor', pos: [100, 100], angle: 0, size: [10, 10], alpha: 1 }]);
    await expect(compile(bad, { palette })).rejects.toThrow(/decals\[0\]\.kind/);
  });
});

describe('the list survives the map\'s routes', () => {
  it('a source folder written and read back keeps the decals byte for byte', async () => {
    const f = withDecals(legacyFolderOf(1));
    const back = await decodeFolder(encodeFolder(f));
    expect(back.doc.decals).toEqual(DECALS);
  });

  it('a .tcmap export and import keeps the decals and the identity', async () => {
    const f = withDecals(legacyFolderOf(1));
    const c = await compile(f, { palette });
    const bytes = await packTcmap({ files: encodeFolder(f), title: 'decal map', logicHash: c.logicHash, sourceHash: c.sourceHash });
    const un = await unpackTcmap(bytes);
    const back = await decodeFolder(un.files);
    expect(back.doc.decals).toEqual(DECALS);
    const again = await compile(back, { palette });
    expect(triple(again)).toEqual(triple(c));
  });

  it('an editor session keeps the decals through edits, undo and save', async () => {
    const d = new MapDoc(withDecals(legacyFolderOf(1)));
    d.apply(hill(900, 900, 150));
    d.apply({ op: 'object.place', args: { template: 'fx.SupplyDock', pos: [400, 400] } });
    expect(d.folder.doc.decals).toEqual(DECALS);
    d.undo();
    d.undo();
    expect(d.folder.doc.decals).toEqual(DECALS);
    d.apply(hill(900, 900, 150));
    const saved = await decodeFolder(encodeFolder(d.folder));
    expect(saved.doc.decals).toEqual(DECALS);
    expect((await compile(saved, { palette })).decals).toEqual(DECALS);
  });

  it('a resize moves the decals with the ground and drops the ones that fall off', () => {
    const d = new MapDoc(withDecals(legacyFolderOf(1)));
    const [w, h] = [(d.folder.doc.grid.samplesX - 1 - 2 * d.folder.doc.grid.border) * 10, (d.folder.doc.grid.samplesY - 1 - 2 * d.folder.doc.grid.border) * 10];
    d.apply({ op: 'map.resize', args: { cellsX: w / 10 + 64, cellsY: h / 10 + 64, anchor: 'c' } });
    const grown = d.folder.doc.decals as MapSrcDecalV0[];
    expect(grown).toHaveLength(3);
    expect((grown[0] as { pos: [number, number] }).pos).toEqual([800 + 320, 900 + 320]);
    expect((grown[2] as { points: [number, number][] }).points[0]).toEqual([700 + 320, 700 + 320]);
    expect(validateMapSrc(d.folder.doc).ok).toBe(true);
    // cropped hard from the top-left corner: the crater at (800, 900) is off a 640-wide map
    d.apply({ op: 'map.resize', args: { cellsX: 64, cellsY: 64, anchor: 'nw' } });
    const kept = (d.folder.doc.decals as MapSrcDecalV0[]).map((x) => x.uid);
    expect(kept).not.toContain('d1');
    expect(validateMapSrc(d.folder.doc).ok).toBe(true);
  });
});
