// The source format: canonical JSON, the folder codec, and the validator (docs/plans/maps-2050.md 3.4, 3.6 criteria 4 and 5).
import { describe, expect, it } from 'vitest';
import { validateMapSrc } from '@threat-command/packs';
import { canonicalJson, cloneFolder, decodeFolder, encodeFolder, sortedJson } from '../src';
import { folderOf } from './helpers';

describe('canonical JSON', () => {
  it('writes entity arrays one element per line and scalar arrays inline', () => {
    const text = canonicalJson({ a: 1, pts: [[1, 2], [3, 4]], list: [{ x: 1 }, { x: 2 }], n: null, s: 'q' });
    expect(text).toBe('{\n  "a": 1,\n  "pts": [\n    [1, 2],\n    [3, 4]\n  ],\n  "list": [\n    { "x": 1 },\n    { "x": 2 }\n  ],\n  "n": null,\n  "s": "q"\n}\n');
  });

  it('round trips: parse then write gives the same bytes', () => {
    const text = canonicalJson(folderOf(1).doc);
    expect(canonicalJson(JSON.parse(text))).toBe(text);
  });

  it('moving one object changes exactly one line of map.json', () => {
    const a = cloneFolder(folderOf(1));
    const b = cloneFolder(a);
    (b.doc.objects[3] as { pos: [number, number] }).pos = [1234, 567];
    const la = canonicalJson(a.doc).split('\n');
    const lb = canonicalJson(b.doc).split('\n');
    expect(lb.length).toBe(la.length);
    expect(la.filter((l, i) => l !== lb[i]).length).toBe(1);
  });

  it('sortedJson ignores key order and drops undefined', () => {
    expect(sortedJson({ b: 1, a: [{ d: 2, c: undefined }] })).toBe('{"a":[{"d":2}],"b":1}');
  });

  it('rejects a non-finite number', () => {
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(/non-finite/);
  });
});

describe('source folder codec', () => {
  it('encodes to four files and decodes to the same document and rasters', async () => {
    const f = folderOf(1);
    const files = encodeFolder(f);
    expect(Object.keys(files).sort()).toEqual(['height.png', 'map.json', 'paint.png', 'passability.png']);
    const back = await decodeFolder(files);
    expect(back.doc).toEqual(f.doc);
    expect(Array.from(back.height)).toEqual(Array.from(f.height));
    expect(Array.from(back.paint)).toEqual(Array.from(f.paint));
    expect(Array.from(back.passability)).toEqual(Array.from(f.passability));
  });

  it('refuses a raster whose size does not match the grid, naming the file', async () => {
    const files = encodeFolder(folderOf(1));
    const other = encodeFolder(folderOf(1, { size: 'M' }));
    await expect(decodeFolder({ ...files, 'height.png': other['height.png'] as Uint8Array })).rejects.toThrow(/height\.png is 341 x 341/);
  });
});

describe('validateMapSrc', () => {
  const base = (): ReturnType<typeof cloneFolder>['doc'] => cloneFolder(folderOf(1)).doc;

  it('accepts a generated document', () => {
    expect(validateMapSrc(base()).ok).toBe(true);
  });

  it('rejects an unknown template with its path', () => {
    const r = validateMapSrc(base(), { templates: new Set(['fx.Other']) });
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toEqual({ path: 'objects[0].template', message: 'unknown template "fx.SupplyDock"' });
  });

  it('rejects an out-of-grid point with its path', () => {
    const d = base();
    d.players[1] = { start: [99999, 5], team: null };
    const r = validateMapSrc(d);
    expect(r.errors.map((e) => e.path)).toContain('players[1].start');
  });

  it('rejects a self-intersecting water polygon', () => {
    const d = base();
    d.water.push({ uid: 'w01', kind: 'standing', height: 10, points: [[100, 100], [300, 300], [300, 100], [100, 300]] });
    const r = validateMapSrc(d);
    expect(r.errors).toContainEqual({ path: 'water[0].points', message: 'the polygon crosses itself' });
  });

  it('rejects an owner that is not a player, and a duplicate uid', () => {
    const d = base();
    (d.objects[0] as { owner: string }).owner = 'player9';
    (d.objects[1] as { uid: string }).uid = (d.objects[0] as { uid: string }).uid;
    const paths = validateMapSrc(d).errors.map((e) => e.path);
    expect(paths).toContain('objects[0].owner');
    expect(paths).toContain('objects[1].uid');
  });

  it('rejects an unknown terrain type when the world pack is given', () => {
    const r = validateMapSrc(base(), { terrainTypes: new Set(['x']) });
    expect(r.errors[0]?.path).toBe('textures[0].type');
  });
});
