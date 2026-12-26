// Map-placed decor (Calder Ford clutter plan): render only. Pinned by name: decor never moves `logicHash` (replays and saves would break), a map without decor keeps the hashes it had, the list is
// in `lookHash` and `sourceHash` only when it is not empty, `decor.json` is written beside the map only then, and the validator refuses an over-cap or malformed list.
import { describe, expect, it } from 'vitest';
import { MAX_DECOR_SCALE, MAX_MAP_DECOR, MIN_DECOR_SCALE, parseMapDecor, validateMapSrc, validateMapSrcShape } from '@threat-command/packs';
import type { MapSrcDecorV0 } from '@threat-command/packs';
import { cloneFolder, compile, decodeFolder, encodeFolder, packTcmap, unpackTcmap } from '../src';
import type { MapSrcFolder } from '../src';
import { legacyCompiledOf, legacyFolderOf, modernCompiledOf, modernFolderOf, palette, palette2050 } from './helpers';

const PLAIN_FIRST_LIGHT = ['3b831f07e4debc80eedfb13c25a71886090a708ebc3c4700a9751dad5f4c8fad', 'ce78464ba31cfea8b3d11da7ef870c1f72a54540739ccbba923edb2cc8a9a40b', 'c26a1b13aa08ea95d20d9987d9035ba89e'];

const DECOR: MapSrcDecorV0[] = [
  { uid: 'c00001', template: 'Hedge', pos: [800, 900], angle: 0.5, scale: 1 },
  { uid: 'c00002', template: 'Barrel', pos: [850, 905], angle: 1.2, scale: 1.5 },
  { uid: 'c00003', template: 'Bench', pos: [900, 950], angle: 3 },
];
const withDecor = (f: MapSrcFolder, decor: MapSrcDecorV0[] = DECOR): MapSrcFolder => { const c = cloneFolder(f); c.doc.decor = structuredClone(decor); return c; };

describe('decor never moves the sim identity', () => {
  it('logicHash of a map with decor equals the same map without, and the sim input is deep equal', async () => {
    const plain = await legacyCompiledOf(1);
    const decorated = await compile(withDecor(legacyFolderOf(1)), { palette });
    expect(decorated.decor).toHaveLength(3);
    expect(decorated.logicHash).toBe(PLAIN_FIRST_LIGHT[0]);
    expect(decorated.logicHash).toBe(plain.logicHash);
    const strip = (m: typeof plain.map): unknown => ({ ...m, meta: { ...m.meta, lookHash: null, sourceHash: null } });
    expect(strip(decorated.map)).toEqual(strip(plain.map));
    expect(Array.from(decorated.heights)).toEqual(Array.from(plain.heights));
    expect(Array.from(decorated.cliffs)).toEqual(Array.from(plain.cliffs));
    expect(decorated.roads).toEqual(plain.roads);
  });

  it('a different list, and a different generator version, still give the unchanged logicHash', async () => {
    const other: MapSrcDecorV0[] = [{ uid: 'x', template: 'Crate', pos: [1000, 1000], angle: 0 }];
    expect((await compile(withDecor(legacyFolderOf(1), other), { palette })).logicHash).toBe(PLAIN_FIRST_LIGHT[0]);
    expect((await compile(withDecor(modernFolderOf(5)), { palette: palette2050 })).logicHash).toBe((await modernCompiledOf(5)).logicHash);
  });
});

describe('the look identity sees decor only when there is some', () => {
  it('an empty list or none at all is the look it always was; a list moves lookHash and sourceHash; the same list gives the same hash', async () => {
    const plain = await legacyCompiledOf(1);
    const none = await compile(withDecor(legacyFolderOf(1), []), { palette });
    expect(none.lookHash).toBe(plain.lookHash);
    expect(none.lookHash).toBe(PLAIN_FIRST_LIGHT[1]);
    expect(Object.keys(none.packFiles()).some((p) => p.endsWith('decor.json'))).toBe(false);
    const a = await compile(withDecor(legacyFolderOf(1)), { palette });
    const b = await compile(withDecor(legacyFolderOf(1)), { palette });
    const edited = structuredClone(DECOR); (edited[0] as { angle: number }).angle = 0.6;
    const c = await compile(withDecor(legacyFolderOf(1), edited), { palette });
    expect(a.lookHash).not.toBe(plain.lookHash);
    expect(a.sourceHash).not.toBe(plain.sourceHash);
    expect(b.lookHash).toBe(a.lookHash);
    expect(c.lookHash).not.toBe(a.lookHash);
  });

  it('decor.json is written beside the map and reads back, scales clamped, unknown templates dropped', async () => {
    const c = await compile(withDecor(legacyFolderOf(1)), { palette });
    const file = Object.entries(c.packFiles()).find(([p]) => p.endsWith('/decor.json'));
    expect(file).toBeDefined();
    const doc = JSON.parse(new TextDecoder().decode((file as [string, Uint8Array])[1])) as { schema: string; decor: MapSrcDecorV0[] };
    expect(doc.schema).toBe('gen.map-decor/0');
    expect(parseMapDecor(doc)).toEqual(DECOR);
    const hostile = { schema: 'gen.map-decor/0', decor: [
      { uid: 'a', template: 'Barrel', pos: [1, 2], angle: 0, scale: 99 }, { uid: 'b', template: 'Barrel', pos: [1, 2], angle: 0, scale: -3 },
      { uid: 'c', template: 'TownHouse', pos: [1, 2], angle: 0 }, { uid: 'd', template: 'Crate', pos: [1], angle: 0 }, { uid: 'e', template: 'Crate', pos: [1, 2], angle: Infinity },
    ] };
    expect(parseMapDecor(hostile)).toEqual([{ uid: 'a', template: 'Barrel', pos: [1, 2], angle: 0, scale: MAX_DECOR_SCALE }, { uid: 'b', template: 'Barrel', pos: [1, 2], angle: 0, scale: MIN_DECOR_SCALE }]);
    expect(parseMapDecor({ schema: 'gen.map-decals/0', decor: [] })).toBeNull();
  });

  it('the reader stops at the cap', () => {
    const many = { schema: 'gen.map-decor/0', decor: Array.from({ length: MAX_MAP_DECOR + 50 }, (_, i) => ({ uid: `u${i}`, template: 'Crate', pos: [10, 10], angle: 0 })) };
    expect(parseMapDecor(many)).toHaveLength(MAX_MAP_DECOR);
  });

  it('the list survives a .tcmap export and import', async () => {
    const f = withDecor(legacyFolderOf(1));
    const c = await compile(f, { palette });
    const un = await unpackTcmap(await packTcmap({ files: encodeFolder(f), title: 'decor map', logicHash: c.logicHash, sourceHash: c.sourceHash }));
    const back = await decodeFolder(un.files);
    expect(back.doc.decor).toEqual(DECOR);
    expect((await compile(back, { palette })).lookHash).toBe(c.lookHash);
  });
});

describe('the validator refuses a bad decor list', () => {
  const ok = (decor: unknown): boolean => validateMapSrc({ ...legacyFolderOf(1).doc, decor }).ok;
  const faults = (decor: unknown): string[] => validateMapSrc({ ...legacyFolderOf(1).doc, decor }).errors.map((e) => `${e.path}: ${e.message}`);
  it('accepts the list, an empty one and none', () => {
    expect(ok(DECOR)).toBe(true);
    expect(ok([])).toBe(true);
    expect(validateMapSrc(legacyFolderOf(1).doc).ok).toBe(true);
  });
  it('refuses more than the cap, in the full validator and in the shape check', () => {
    const many = Array.from({ length: MAX_MAP_DECOR + 1 }, (_, i) => ({ uid: `u${i}`, template: 'Crate', pos: [100, 100], angle: 0 }));
    expect(ok(many)).toBe(false);
    expect(faults(many).some((m) => m.startsWith('decor:'))).toBe(true);
    expect(validateMapSrcShape({ ...legacyFolderOf(1).doc, decor: many }).ok).toBe(false);
    expect(ok(many.slice(0, MAX_MAP_DECOR))).toBe(true);
  });
  it('refuses an unknown template, a duplicate uid, a position off the map, a bad angle and a scale out of range, each by its path', () => {
    expect(faults([{ uid: 'a', template: 'TownHouse', pos: [100, 100], angle: 0 }])).toEqual([expect.stringContaining('decor[0].template')]);
    expect(faults([{ uid: 'a', template: 'Crate', pos: [100, 100], angle: 0 }, { uid: 'a', template: 'Crate', pos: [120, 100], angle: 0 }])).toEqual([expect.stringContaining('decor[1].uid')]);
    expect(faults([{ uid: 'a', template: 'Crate', pos: [-500, 100], angle: 0 }])).toEqual([expect.stringContaining('decor[0].pos')]);
    expect(faults([{ uid: 'a', template: 'Crate', pos: [100, 100], angle: 'x' }])).toEqual([expect.stringContaining('decor[0].angle')]);
    expect(faults([{ uid: 'a', template: 'Crate', pos: [100, 100], angle: 0, scale: 0.4 }])).toEqual([expect.stringContaining('decor[0].scale')]);
    expect(faults([{ uid: 'a', template: 'Crate', pos: [100, 100], angle: 0, scale: 2.5 }])).toEqual([expect.stringContaining('decor[0].scale')]);
    expect(ok({})).toBe(false);
  });
});
