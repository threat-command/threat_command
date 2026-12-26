import { describe, expect, it } from 'vitest';
import { MapFormatError, parseRawMap, type RawDict, type RawMap, type RawMapObject, type RawPolygon } from '../../src/map';
import { buildMapFile, defaultMapInput, eaWrap, refpackWrap, type MapBuildInput } from '../../src/testing';

const parse = (input: MapBuildInput): Promise<RawMap> => parseRawMap(buildMapFile(input));

function withBlend(patch: Partial<RawMap['blendTiles']>, heightPatch: Partial<RawMap['heightMap']> = {}): MapBuildInput {
  const base = defaultMapInput();
  return { ...base, heightMap: { ...base.heightMap, ...heightPatch }, blendTiles: { ...base.blendTiles, ...patch } };
}

describe('container and chunk tree', () => {
  it('reads the table of contents and lists every top-level chunk with its payload extent', async () => {
    const bytes = buildMapFile(defaultMapInput());
    const map = await parseRawMap(bytes);
    expect(map.compression).toBe('none');
    expect(map.chunks.map((c) => c.name)).toEqual(['HeightMapData', 'BlendTileData', 'WorldInfo', 'SidesList', 'ObjectsList', 'PolygonTriggers', 'GlobalLighting', 'WaypointsList']);
    const height = map.chunks[0]!;
    expect(height.version).toBe(4);
    // offset is the first PAYLOAD byte: the first i32 there is the width, 4.
    expect(new DataView(bytes.buffer).getInt32(height.offset, true)).toBe(4);
    // chunks are laid end to end after the table of contents
    for (let i = 1; i < map.chunks.length; i++) expect(map.chunks[i]!.offset).toBe(map.chunks[i - 1]!.offset + map.chunks[i - 1]!.size + 10);
    expect(map.chunks.at(-1)!.offset + map.chunks.at(-1)!.size).toBe(bytes.length);
  });

  it('records nested Object and PlayerScriptsList children', async () => {
    const map = await parse({
      ...defaultMapInput(),
      scriptsBytes: 33,
      objects: [
        { x: 1, y: 2, z: 3, angle: 0, flags: 0, name: 'A', dict: [], chunkVersion: 3 },
        { x: 4, y: 5, z: 6, angle: 0, flags: 0, name: 'B', dict: [], chunkVersion: 3 },
      ],
    });
    const objects = map.chunks.find((c) => c.name === 'ObjectsList')!;
    expect(objects.children!.map((c) => c.name)).toEqual(['Object', 'Object']);
    const sides = map.chunks.find((c) => c.name === 'SidesList')!;
    expect(sides.children!.map((c) => [c.name, c.size])).toEqual([['PlayerScriptsList', 33]]);
    expect(map.scriptsBytes).toBe(33);
  });

  it('round-trips a dict of all five value types, keeping file order', async () => {
    const dict: RawDict = [
      ['flagTrue', { type: 'bool', value: true }],
      ['flagFalse', { type: 'bool', value: false }],
      ['count', { type: 'int', value: -42 }],
      ['scale', { type: 'real', value: 0.5 }],
      ['label', { type: 'ascii', value: 'Hello' }],
      ['wide', { type: 'unicode', value: 'Grüße ☃' }],
      ['empty', { type: 'ascii', value: '' }],
    ];
    const map = await parse({ ...defaultMapInput(), worldInfo: dict });
    expect(map.worldInfo).toEqual(dict);
  });

  it('keeps a real as the float32 value read', async () => {
    const map = await parse({ ...defaultMapInput(), worldInfo: [['x', { type: 'real', value: 0.1 }]] });
    expect(map.worldInfo[0]![1]).toEqual({ type: 'real', value: Math.fround(0.1) });
    expect(Math.fround(0.1)).not.toBe(0.1);
  });

  it('skips an unknown top-level chunk by size and names it', async () => {
    const map = await parse({ ...defaultMapInput(), extraChunks: [{ name: 'MysteryChunk', version: 9, data: Uint8Array.of(1, 2, 3, 4, 5) }, { name: 'Other', version: 1, data: new Uint8Array(0) }] });
    expect(map.unknownChunks).toEqual(['MysteryChunk', 'Other']);
    expect(map.chunks.at(-2)).toMatchObject({ name: 'MysteryChunk', version: 9, size: 5 });
    expect(map.heightMap.width).toBe(4); // everything after still parsed
  });

  it('a parser that under-reads is an error naming the chunk', async () => {
    const input: MapBuildInput = {
      ...defaultMapInput(),
      omit: ['WorldInfo'],
      // a WorldInfo with one stray trailing byte after its (empty) dict
      extraChunks: [{ name: 'WorldInfo', version: 1, data: Uint8Array.of(0, 0, 0x7f) }],
    };
    await expect(parse(input)).rejects.toThrow(MapFormatError);
    await expect(parse(input)).rejects.toThrow(/'WorldInfo'.*not consumed exactly, 1 bytes left/);
  });

  it('a parser that over-reads is an error naming the chunk', async () => {
    const input: MapBuildInput = { ...defaultMapInput(), omit: ['WaypointsList'], extraChunks: [{ name: 'WaypointsList', version: 1, data: Uint8Array.of(2, 0, 0, 0, 1, 0, 0, 0) }] };
    await expect(parse(input)).rejects.toThrow(/'WaypointsList'.*implausible waypoint link count 2/);
  });

  it('an Object chunk with trailing bytes is an error', async () => {
    const bytes = buildMapFile({ ...defaultMapInput(), objects: [{ x: 0, y: 0, z: 0, angle: 0, flags: 0, name: 'A', dict: [], chunkVersion: 3 }] });
    // Rewrite the Object to version 1 (no dict): the dict bytes (2 bytes) are then left unread.
    const map = await parseRawMap(bytes);
    const obj = map.chunks.find((c) => c.name === 'ObjectsList')!.children![0]!;
    const patched = bytes.slice();
    new DataView(patched.buffer).setUint16(obj.offset - 6, 1, true); // child header: id u32, version u16
    await expect(parseRawMap(patched)).rejects.toThrow(/'Object'.*not consumed exactly/);
  });

  it('a missing CkMp table is an error at offset 0', async () => {
    const bytes = buildMapFile(defaultMapInput());
    bytes[0] = 0x58;
    await expect(parseRawMap(bytes)).rejects.toMatchObject({ name: 'MapFormatError', offset: 0, message: expect.stringContaining('CkMp') });
  });

  it('a truncated chunk is an error', async () => {
    const bytes = buildMapFile(defaultMapInput());
    await expect(parseRawMap(bytes.subarray(0, bytes.length - 3))).rejects.toThrow(/WaypointsList.*declares 4 bytes/);
  });

  it('trailing bytes too short for a chunk header are an error', async () => {
    const bytes = buildMapFile(defaultMapInput());
    const padded = new Uint8Array(bytes.length + 4);
    padded.set(bytes);
    await expect(parseRawMap(padded)).rejects.toThrow(/truncated chunk header/);
  });

  it('missing HeightMapData and BlendTileData are errors', async () => {
    await expect(parse({ ...defaultMapInput(), omit: ['HeightMapData'] })).rejects.toThrow(/HeightMapData/);
    await expect(parse({ ...defaultMapInput(), omit: ['BlendTileData'] })).rejects.toThrow(/BlendTileData/);
  });

  it('parses the same map through every compression wrapper', async () => {
    const plain = buildMapFile({ ...defaultMapInput(), objects: [{ x: 1, y: 2, z: 3, angle: 0.5, flags: 7, name: 'Tree', dict: [['k', { type: 'int', value: 1 }]], chunkVersion: 3 }] });
    const a = await parseRawMap(plain);
    const b = await parseRawMap(refpackWrap(plain));
    expect(b.compression).toBe('refpack');
    expect({ ...b, compression: 'none' }).toEqual(a);
    expect(() => eaWrap('NOX', 1, new Uint8Array(2))).not.toThrow();
    await expect(parseRawMap(eaWrap('EAB', plain.length, new Uint8Array(4)))).rejects.toThrow(/unsupported compression/);
  });
});

describe('HeightMapData', () => {
  it('v4 with three boundaries', async () => {
    const boundaries: [number, number][] = [[2, 2], [3, 1], [10, 20]];
    const map = await parse({ ...defaultMapInput(), heightMap: { ...defaultMapInput().heightMap, boundaries } });
    expect(map.heightMap).toMatchObject({ version: 4, width: 4, height: 4, border: 1, boundaries });
    expect(Array.from(map.heightMap.data)).toEqual(Array.from({ length: 16 }, (_, i) => i * 3));
  });

  it('v3 has a border but a single computed boundary', async () => {
    const hm = { ...defaultMapInput().heightMap, version: 3, border: 1 };
    const map = await parse({ ...defaultMapInput(), heightMap: hm, blendTiles: { ...defaultMapInput().blendTiles, version: 8 } });
    expect(map.heightMap.border).toBe(1);
    expect(map.heightMap.boundaries).toEqual([[2, 2]]);
  });

  it('v2 has no border: boundary is the full size', async () => {
    const hm = { ...defaultMapInput().heightMap, version: 2, border: 0 };
    const map = await parse({ ...defaultMapInput(), heightMap: hm });
    expect(map.heightMap.border).toBe(0);
    expect(map.heightMap.boundaries).toEqual([[4, 4]]);
  });

  it('v1 is half resolution: every second sample is kept', async () => {
    const data = Uint8Array.from({ length: 5 * 3 }, (_, i) => i); // 5 x 3 -> 3 x 2
    const base = defaultMapInput();
    const input: MapBuildInput = {
      ...base,
      heightMap: { version: 1, width: 5, height: 3, border: 0, boundaries: [], data },
      blendTiles: { ...base.blendTiles, version: 1, tileNdx: new Int16Array(15).map((_, i) => i << 2), blendTileNdx: new Int16Array(15), extraBlendTileNdx: new Int16Array(15), cliffInfoNdx: new Int16Array(15) },
    };
    const map = await parse(input);
    expect(map.heightMap).toMatchObject({ width: 3, height: 2, version: 1 });
    expect(Array.from(map.heightMap.data)).toEqual([0, 2, 4, 10, 12, 14]);
    expect(map.blendTiles.tileNdx.length).toBe(6);
    expect(Array.from(map.blendTiles.tileNdx)).toEqual([0, 2, 4, 10, 12, 14].map((i) => i << 2));
  });

  it('a data size that does not match width x height is an error', async () => {
    const base = defaultMapInput();
    await expect(parse({ ...base, heightMap: { ...base.heightMap, data: new Uint8Array(15) } })).rejects.toThrow(/data size 15/);
  });
});

describe('BlendTileData versions', () => {
  // 10 x 3 samples so (w+1)/8 = 1 and (w+7)/8 = 2 differ.
  const W = 10;
  const H = 3;
  const N = W * H;
  const heights = new Uint8Array(N);
  const blended = (v: number) => [
    { blendNdx: 0, horiz: 0, vert: 0, rightDiagonal: 0, leftDiagonal: 0, inverted: 0, longDiagonal: 0, customBlendEdgeClass: -1 },
    { blendNdx: 5, horiz: 1, vert: 0, rightDiagonal: 0, leftDiagonal: 0, inverted: 1, longDiagonal: v >= 3 ? 1 : 0, customBlendEdgeClass: v >= 4 ? 3 : -1 },
    { blendNdx: 9, horiz: 0, vert: 0, rightDiagonal: 1, leftDiagonal: 0, inverted: 2, longDiagonal: 0, customBlendEdgeClass: -1 },
  ];
  const cliffs = [
    { tileIndex: 0, uv: [0, 0, 0, 0, 0, 0, 0, 0] as RawMap['blendTiles']['cliffInfo'][number]['uv'], flip: 0, mutant: 0 },
    { tileIndex: 12, uv: [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3] as RawMap['blendTiles']['cliffInfo'][number]['uv'], flip: 1, mutant: 1 },
  ];
  function input(version: number, cliffBytes: number[]): { input: MapBuildInput; expected: RawMap['blendTiles'] } {
    const idx = (f: (i: number) => number): Int16Array => Int16Array.from({ length: N }, (_, i) => f(i));
    const bt: RawMap['blendTiles'] = {
      version,
      tileNdx: idx((i) => (i % 8) << 2),
      blendTileNdx: idx((i) => (i % 3 === 0 ? 1 : i % 3 === 1 ? 2 : 0)),
      extraBlendTileNdx: version >= 6 ? idx((i) => (i === 4 ? 2 : 0)) : new Int16Array(N),
      cliffInfoNdx: version >= 5 ? idx((i) => (i === 7 ? 1 : 0)) : new Int16Array(N),
      cliffState: Uint8Array.from(cliffBytes),
      numBitmapTiles: 32,
      numBlendedTiles: 3,
      textureClasses: [{ firstTile: 0, numTiles: 16, width: 4, name: 'Grass' }, { firstTile: 16, numTiles: 16, width: 4, name: 'Rock' }],
      edgeTextureClasses: version >= 4 ? [{ firstTile: 0, numTiles: 4, width: 2, name: 'Edge' }] : [],
      numEdgeTiles: version >= 4 ? 4 : 0,
      blendedTiles: blended(version),
      cliffInfo: version >= 5 ? cliffs : [cliffs[0]!],
    };
    if (version < 5) bt.cliffInfo = [cliffs[0]!];
    return { input: { ...defaultMapInput(), heightMap: { version: 4, width: W, height: H, border: 1, boundaries: [[8, 1]], data: heights }, blendTiles: bt }, expected: bt };
  }

  it('v8 round-trips, with full-width cliff rows', async () => {
    const { input: i, expected } = input(8, [0b10100101, 0b00000011, 0, 0b01000000, 0, 0]);
    const map = await parse(i);
    expect(map.blendTiles).toEqual(expected);
  });

  it('v7 round-trips: cliff rows are stored (w+1)/8 bytes wide and normalised to (w+7)/8', async () => {
    // Only the first byte of each row is on disk in v7; the second normalises to zero.
    const { input: i, expected } = input(7, [0b10100101, 0, 0b01000010, 0, 0b00000001, 0]);
    const bytes = buildMapFile(i);
    const map = await parseRawMap(bytes);
    expect(map.blendTiles).toEqual(expected);
    expect(map.blendTiles.cliffState.length).toBe(H * 2);
    // Prove the stored form really is short: 3 rows x 1 byte, not 3 x 2.
    const v8 = buildMapFile(input(8, [0b10100101, 0, 0b01000010, 0, 0b00000001, 0]).input);
    expect(v8.length - bytes.length).toBe(3); // one byte per row; nothing else differs between v7 and v8
  });

  it('v6 round-trips, with cliff flags derived from the heights', async () => {
    // One steep sample at (5,1): the four cells touching it are cliffs. Cells exist for x < 9, y < 2.
    const steep = new Uint8Array(N);
    steep[1 * W + 5] = 100;
    const base = input(6, [0x30, 0, 0x30, 0, 0, 0]);
    const map = await parse({ ...base.input, heightMap: { ...base.input.heightMap, data: steep } });
    expect(Array.from(map.blendTiles.cliffState)).toEqual([0x30, 0, 0x30, 0, 0, 0]);
    expect(map.blendTiles).toEqual(base.expected);
  });

  it('v5 round-trips: no extra blend layer on disk, cliff indices present', async () => {
    const { input: i, expected } = input(5, [0, 0, 0, 0, 0, 0]);
    const map = await parse(i);
    expect(Array.from(map.blendTiles.extraBlendTileNdx)).toEqual(new Array(N).fill(0));
    expect(map.blendTiles).toEqual(expected);
    expect(Array.from(map.blendTiles.cliffInfoNdx)).toContain(1);
    expect(map.blendTiles.cliffInfo).toHaveLength(2); // default + one mapped entry
  });

  it('v4 has edge classes but no cliff data', async () => {
    const { input: i, expected } = input(4, [0, 0, 0, 0, 0, 0]);
    const map = await parse(i);
    expect(map.blendTiles).toEqual(expected);
    expect(map.blendTiles.edgeTextureClasses).toEqual([{ firstTile: 0, numTiles: 4, width: 2, name: 'Edge' }]);
    expect(map.blendTiles.blendedTiles[1]!.customBlendEdgeClass).toBe(3);
  });

  it('v3 has the long-diagonal byte but no custom edge class', async () => {
    const { input: i, expected } = input(3, [0, 0, 0, 0, 0, 0]);
    const map = await parse(i);
    expect(map.blendTiles).toEqual(expected);
    expect(map.blendTiles.blendedTiles[1]).toMatchObject({ longDiagonal: 1, customBlendEdgeClass: -1 });
  });

  it('v2 has neither', async () => {
    const { input: i, expected } = input(2, [0, 0, 0, 0, 0, 0]);
    const map = await parse(i);
    expect(map.blendTiles).toEqual(expected);
    expect(map.blendTiles.blendedTiles[1]).toMatchObject({ longDiagonal: 0, customBlendEdgeClass: -1 });
  });

  it('index 0 of blendedTiles and cliffInfo are the null descriptors', async () => {
    const map = await parse(input(8, [0, 0, 0, 0, 0, 0]).input);
    expect(map.blendTiles.blendedTiles[0]).toEqual({ blendNdx: 0, horiz: 0, vert: 0, rightDiagonal: 0, leftDiagonal: 0, inverted: 0, longDiagonal: 0, customBlendEdgeClass: -1 });
    expect(map.blendTiles.cliffInfo[0]).toEqual({ tileIndex: 0, uv: [0, 0, 0, 0, 0, 0, 0, 0], flip: 0, mutant: 0 });
    expect(map.blendTiles.blendedTiles).toHaveLength(3);
  });

  it('v8 with a cliff info count of 0 parses (real maps store 0 when no cliff is mapped)', async () => {
    const base = withBlend({ cliffInfo: [] });
    const map = await parse(base);
    expect(map.blendTiles.cliffInfo).toEqual([{ tileIndex: 0, uv: [0, 0, 0, 0, 0, 0, 0, 0], flip: 0, mutant: 0 }]);
  });

  it('a bad blend-tile terminator is an error', async () => {
    const bytes = buildMapFile(input(8, [0, 0, 0, 0, 0, 0]).input);
    const dv = new DataView(bytes.buffer);
    // find the terminator 0x7ADA0000 and corrupt it
    let at = -1;
    for (let i = 0; i + 4 <= bytes.length; i++) if (dv.getUint32(i, true) === 0x7ada0000) { at = i; break; }
    expect(at).toBeGreaterThan(0);
    dv.setUint32(at, 0x12345678, true);
    await expect(parseRawMap(bytes)).rejects.toThrow(/bad terminator/);
  });

  it('a length that disagrees with the height map is an error', async () => {
    const base = withBlend({});
    const bad = { ...base, blendTiles: { ...base.blendTiles, tileNdx: new Int16Array(15), blendTileNdx: new Int16Array(15), extraBlendTileNdx: new Int16Array(15), cliffInfoNdx: new Int16Array(15) } };
    await expect(parse(bad)).rejects.toThrow(/BlendTileData length 15/);
  });
});

describe('ObjectsList', () => {
  const obj = (over: Partial<RawMapObject>): RawMapObject => ({ x: 10, y: 20, z: 30, angle: 1.5, flags: 3, name: 'Thing', dict: [['owner', { type: 'ascii', value: 'P1' }]], chunkVersion: 3, ...over });

  it('v3: z and dict are kept', async () => {
    const o = obj({});
    const map = await parse({ ...defaultMapInput(), objects: [o] });
    expect(map.objects).toEqual([o]);
    expect(map.droppedObjects).toBe(0);
  });

  it('v2: dict present, z forced to 0', async () => {
    const map = await parse({ ...defaultMapInput(), objects: [obj({ chunkVersion: 2 })] });
    expect(map.objects[0]).toMatchObject({ z: 0, chunkVersion: 2, dict: [['owner', { type: 'ascii', value: 'P1' }]] });
  });

  it('v1: no dict, z forced to 0', async () => {
    const map = await parse({ ...defaultMapInput(), objects: [obj({ chunkVersion: 1, dict: [] })] });
    expect(map.objects[0]).toMatchObject({ z: 0, chunkVersion: 1, dict: [], name: 'Thing', x: 10, y: 20, angle: 1.5, flags: 3 });
  });

  it('drops objects outside [-1000, 1593.75] and keeps the boundary values, in file order', async () => {
    const map = await parse({
      ...defaultMapInput(),
      objects: [obj({ name: 'low', z: -1000.5 }), obj({ name: 'lowOk', z: -1000 }), obj({ name: 'mid', z: 0 }), obj({ name: 'highOk', z: 1593.75 }), obj({ name: 'high', z: 1593.8 })],
    });
    expect(map.objects.map((o) => o.name)).toEqual(['lowOk', 'mid', 'highOk']);
    expect(map.droppedObjects).toBe(2);
  });

  it('an empty list', async () => {
    const map = await parse({ ...defaultMapInput(), objects: [] });
    expect(map.objects).toEqual([]);
  });
});

describe('PolygonTriggers', () => {
  const poly = (over: Partial<RawPolygon>): RawPolygon => ({ name: 'Area', layerName: 'Layer', id: 5, isWater: true, isRiver: false, riverStart: 0, points: [[0, 0, 86], [100, 0, 86], [100, 100, 86]], ...over });

  it('v4 keeps layer name, water and river flags', async () => {
    const p = [poly({}), poly({ name: 'Riv', id: 6, isWater: true, isRiver: true, riverStart: 2, layerName: '' })];
    const map = await parse({ ...defaultMapInput(), polygons: p, versions: { polygons: 4 } });
    expect(map.polygons).toEqual(p);
  });

  it('v3 has no layer name', async () => {
    const map = await parse({ ...defaultMapInput(), polygons: [poly({})], versions: { polygons: 3 } });
    expect(map.polygons).toEqual([poly({ layerName: '' })]);
  });

  it('v2 has water but no river', async () => {
    const map = await parse({ ...defaultMapInput(), polygons: [poly({ isRiver: true, riverStart: 9 })], versions: { polygons: 2 } });
    expect(map.polygons).toEqual([poly({ layerName: '', isRiver: false, riverStart: 0 })]);
  });

  it('v1 adds EA\'s automatic water area, with the highest id seen', async () => {
    const map = await parse({ ...defaultMapInput(), polygons: [poly({ id: 4, isWater: false }), poly({ id: 8, isWater: false })], versions: { polygons: 1 } });
    expect(map.polygons).toHaveLength(3);
    expect(map.polygons[2]).toEqual({ name: 'AutoAddedWaterAreaTrigger', layerName: '', id: 8, isWater: true, isRiver: false, riverStart: 0, points: [[-300, -300, 7], [300, -300, 7], [300, 300, 7], [-300, 300, 7]] });
    expect(map.polygons[0]!.isWater).toBe(false);
  });

  it('polygons with fewer than 2 points are dropped', async () => {
    const map = await parse({ ...defaultMapInput(), polygons: [poly({ name: 'none', points: [] }), poly({ name: 'one', points: [[1, 2, 3]] }), poly({ name: 'two', points: [[1, 2, 3], [4, 5, 6]] })] });
    expect(map.polygons.map((p) => p.name)).toEqual(['two']);
  });
});

describe('GlobalLighting', () => {
  const light = (n: number): RawMap['lighting']['terrain'][number][number] => ({
    ambient: [n + 0.25, n + 0.5, n + 0.75],
    diffuse: [n + 1, n + 2, n + 3],
    lightPos: [n - 1, n - 2, n - 3],
  });
  const lighting = (shadow: number | null): RawMap['lighting'] => ({
    version: 3,
    timeOfDay: 2,
    terrain: [0, 1, 2, 3].map((t) => [light(t * 10), light(t * 10 + 1), light(t * 10 + 2)]),
    objects: [0, 1, 2, 3].map((t) => [light(t * 10 + 5), light(t * 10 + 6), light(t * 10 + 7)]),
    shadowColor: shadow,
  });
  const none = { ambient: [0, 0, 0], diffuse: [0, 0, 0], lightPos: [0, 0, -1] };

  it('v3: three terrain and three object lights per time of day, plus the shadow colour', async () => {
    const l = lighting(0xff102030);
    const map = await parse({ ...defaultMapInput(), lighting: l, versions: { lighting: 3 } });
    expect(map.lighting).toEqual(l);
  });

  it('v3 without a shadow colour reads null', async () => {
    const map = await parse({ ...defaultMapInput(), lighting: lighting(null), versions: { lighting: 3 } });
    expect(map.lighting.shadowColor).toBeNull();
  });

  it('v2: terrain lights 1 and 2 are not on disk and default', async () => {
    const l = lighting(null);
    const map = await parse({ ...defaultMapInput(), lighting: l, versions: { lighting: 2 } });
    expect(map.lighting.version).toBe(2);
    for (let t = 0; t < 4; t++) {
      expect(map.lighting.terrain[t]![0]).toEqual(l.terrain[t]![0]);
      expect(map.lighting.terrain[t]![1]).toEqual(none);
      expect(map.lighting.terrain[t]![2]).toEqual(none);
      expect(map.lighting.objects[t]).toEqual(l.objects[t]);
    }
  });

  it('v1: only light 0 of each kind', async () => {
    const l = lighting(0x01020304);
    const map = await parse({ ...defaultMapInput(), lighting: l, versions: { lighting: 1 } });
    for (let t = 0; t < 4; t++) {
      expect(map.lighting.terrain[t]).toEqual([l.terrain[t]![0], none, none]);
      expect(map.lighting.objects[t]).toEqual([l.objects[t]![0], none, none]);
    }
    expect(map.lighting.shadowColor).toBe(0x01020304);
    expect(map.lighting.timeOfDay).toBe(2);
  });
});

describe('SidesList, teams and waypoints', () => {
  const sides = [
    { dict: [['playerName', { type: 'ascii' as const, value: 'Player_1' }], ['playerIsHuman', { type: 'bool' as const, value: true }]] as RawDict, buildList: [{ buildingName: 'Base', templateName: 'AmericaCommandCenter', x: 100, y: 200, angle: 0.5, initiallyBuilt: true, numRebuilds: 2 }] },
    { dict: [['playerName', { type: 'ascii' as const, value: '' }]] as RawDict, buildList: [] },
  ];
  const teams: RawDict[] = [[['teamName', { type: 'ascii', value: 'teamPlayer_1' }]], []];

  it('v3 round-trips sides, build lists and teams', async () => {
    const map = await parse({ ...defaultMapInput(), sides, teams, scriptsBytes: 7 });
    expect(map.sides).toEqual(sides);
    expect(map.teams).toEqual(teams);
    expect(map.scriptsBytes).toBe(7);
  });

  it('v2 has teams but no per-building extras', async () => {
    const map = await parse({ ...defaultMapInput(), sides, teams, versions: { sides: 2 } });
    expect(map.sides).toEqual(sides);
    expect(map.teams).toEqual(teams);
  });

  it('v1 has no teams', async () => {
    const map = await parse({ ...defaultMapInput(), sides, teams, versions: { sides: 1 } });
    expect(map.sides).toEqual(sides);
    expect(map.teams).toEqual([]);
  });

  it('waypoint links round-trip', async () => {
    const links: Array<[number, number]> = [[1, 2], [2, 3], [10, 1]];
    expect((await parse({ ...defaultMapInput(), waypointLinks: links })).waypointLinks).toEqual(links);
  });

  it('with no scripts the PlayerScriptsList is still a child of size 0', async () => {
    const map = await parse(defaultMapInput());
    expect(map.scriptsBytes).toBe(0);
    expect(map.chunks.find((c) => c.name === 'SidesList')!.children).toEqual([expect.objectContaining({ name: 'PlayerScriptsList', size: 0 })]);
  });
});

describe('texture classes', () => {
  it('keeps names, tile ranges and widths', async () => {
    const map = await parse(defaultMapInput());
    expect(map.blendTiles.textureClasses).toEqual([{ firstTile: 0, numTiles: 4, width: 2, name: 'TestGrass' }]);
    expect(map.blendTiles.numBitmapTiles).toBe(4);
  });
});
