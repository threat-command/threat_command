// Test-only writer for the chunky .map container. Writes any combination of chunk versions from a
// RawMap-shaped input (the on-disk shape, e.g. a v1 height map is given at its stored full size).
// Synthetic data only: nothing here comes from the game.
import type { RawDict, RawLight, RawMap, RawMapObject, RawPolygon, RawSide } from '../map/types';

export interface MapBuildInput {
  heightMap: RawMap['heightMap'];
  blendTiles: RawMap['blendTiles'];
  worldInfo?: RawDict;
  sides?: RawSide[];
  teams?: RawDict[];
  /** Payload size of the PlayerScriptsList child written inside SidesList (filler bytes). */
  scriptsBytes?: number;
  /** Written in order; each carries its own Object chunk version in `chunkVersion`. */
  objects?: RawMapObject[];
  polygons?: RawPolygon[];
  lighting?: RawMap['lighting'];
  waypointLinks?: Array<[number, number]>;
  /** Chunk versions; defaults are the stock ones (WorldInfo 1, SidesList 3, ObjectsList 3, PolygonTriggers 4, GlobalLighting 3, WaypointsList 1). */
  versions?: Partial<Record<'worldInfo' | 'sides' | 'objects' | 'polygons' | 'lighting' | 'waypoints', number>>;
  /** Extra top-level chunks, written after the known ones (for unknown-chunk tests). */
  extraChunks?: Array<{ name: string; version: number; data: Uint8Array }>;
  /** Known top-level chunk names to leave out. */
  omit?: string[];
}

class ByteBuf {
  private bytes = new Uint8Array(256);
  length = 0;
  private ensure(n: number): void {
    if (this.length + n <= this.bytes.length) return;
    let cap = this.bytes.length;
    while (cap < this.length + n) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.bytes.subarray(0, this.length));
    this.bytes = next;
  }
  private view(n: number): DataView {
    this.ensure(n);
    return new DataView(this.bytes.buffer, this.length, n);
  }
  u8(v: number): void { this.view(1).setUint8(0, v); this.length += 1; }
  u16(v: number): void { this.view(2).setUint16(0, v, true); this.length += 2; }
  i16(v: number): void { this.view(2).setInt16(0, v, true); this.length += 2; }
  i32(v: number): void { this.view(4).setInt32(0, v | 0, true); this.length += 4; }
  u32(v: number): void { this.view(4).setUint32(0, v >>> 0, true); this.length += 4; }
  f32(v: number): void { this.view(4).setFloat32(0, v, true); this.length += 4; }
  raw(b: Uint8Array): void { this.ensure(b.length); this.bytes.set(b, this.length); this.length += b.length; }
  patchI32(at: number, v: number): void { new DataView(this.bytes.buffer).setInt32(at, v, true); }
  finish(): Uint8Array { return this.bytes.slice(0, this.length); }
}

class Writer {
  readonly buf = new ByteBuf();
  readonly names = new Map<string, number>();
  private readonly open: number[] = [];

  id(name: string): number {
    let id = this.names.get(name);
    if (id === undefined) {
      id = this.names.size + 1;
      this.names.set(name, id);
    }
    return id;
  }
  begin(name: string, version: number): void {
    this.buf.u32(this.id(name));
    this.buf.u16(version);
    this.open.push(this.buf.length);
    this.buf.i32(0);
  }
  end(): void {
    const at = this.open.pop()!;
    this.buf.patchI32(at, this.buf.length - at - 4);
  }
  ascii(s: string): void {
    this.buf.u16(s.length);
    for (let i = 0; i < s.length; i++) this.buf.u8(s.charCodeAt(i) & 0xff);
  }
  unicode(s: string): void {
    this.buf.u16(s.length);
    for (let i = 0; i < s.length; i++) this.buf.u16(s.charCodeAt(i));
  }
  dict(d: RawDict): void {
    this.buf.u16(d.length);
    for (const [key, v] of d) {
      const type = { bool: 0, int: 1, real: 2, ascii: 3, unicode: 4 }[v.type];
      this.buf.i32((this.id(key) << 8) | type);
      switch (v.type) {
        case 'bool': this.buf.u8(v.value ? 1 : 0); break;
        case 'int': this.buf.i32(v.value); break;
        case 'real': this.buf.f32(v.value); break;
        case 'ascii': this.ascii(v.value); break;
        case 'unicode': this.unicode(v.value); break;
      }
    }
  }
  light(l: RawLight): void {
    for (const v of [...l.ambient, ...l.diffuse, ...l.lightPos]) this.buf.f32(v);
  }
}

const FLAG_VAL = 0x7ada0000;

function writeHeight(w: Writer, hm: RawMap['heightMap']): void {
  const b = w.buf;
  w.begin('HeightMapData', hm.version);
  b.i32(hm.width);
  b.i32(hm.height);
  if (hm.version >= 3) b.i32(hm.border);
  if (hm.version >= 4) {
    b.i32(hm.boundaries.length);
    for (const [x, y] of hm.boundaries) {
      b.i32(x);
      b.i32(y);
    }
  }
  b.i32(hm.data.length);
  b.raw(hm.data);
  w.end();
}

function writeBlend(w: Writer, bt: RawMap['blendTiles'], width: number, height: number): void {
  const b = w.buf;
  const v = bt.version;
  w.begin('BlendTileData', v);
  b.i32(bt.tileNdx.length);
  for (const x of bt.tileNdx) b.i16(x);
  for (const x of bt.blendTileNdx) b.i16(x);
  if (v >= 6) for (const x of bt.extraBlendTileNdx) b.i16(x);
  if (v >= 5) for (const x of bt.cliffInfoNdx) b.i16(x);
  if (v >= 7) {
    const full = (width + 7) >> 3;
    const stored = v === 7 ? (width + 1) >> 3 : full; // v7 stored short rows (a historical bug)
    for (let y = 0; y < height; y++) for (let i = 0; i < stored; i++) b.u8(bt.cliffState[y * full + i] ?? 0);
  }
  b.i32(bt.numBitmapTiles);
  b.i32(bt.numBlendedTiles);
  if (v >= 5) b.i32(bt.cliffInfo.length);
  b.i32(bt.textureClasses.length);
  for (const c of bt.textureClasses) {
    b.i32(c.firstTile);
    b.i32(c.numTiles);
    b.i32(c.width);
    b.i32(0); // legacy
    w.ascii(c.name);
  }
  if (v >= 4) {
    b.i32(bt.numEdgeTiles);
    b.i32(bt.edgeTextureClasses.length);
    for (const c of bt.edgeTextureClasses) {
      b.i32(c.firstTile);
      b.i32(c.numTiles);
      b.i32(c.width);
      w.ascii(c.name);
    }
  }
  for (let i = 1; i < bt.blendedTiles.length; i++) {
    const t = bt.blendedTiles[i]!;
    b.i32(t.blendNdx);
    b.u8(t.horiz);
    b.u8(t.vert);
    b.u8(t.rightDiagonal);
    b.u8(t.leftDiagonal);
    b.u8(t.inverted);
    if (v >= 3) b.u8(t.longDiagonal);
    if (v >= 4) b.i32(t.customBlendEdgeClass);
    b.i32(FLAG_VAL);
  }
  if (v >= 5) {
    for (let i = 1; i < bt.cliffInfo.length; i++) {
      const c = bt.cliffInfo[i]!;
      b.i32(c.tileIndex);
      for (const f of c.uv) b.f32(f);
      b.u8(c.flip);
      b.u8(c.mutant);
    }
  }
  w.end();
}

/** Serialise to the uncompressed `CkMp` form. Wrap with `refpackWrap` / `eaWrap` for the compressed forms. */
export function buildMapFile(input: MapBuildInput): Uint8Array {
  const w = new Writer();
  const b = w.buf;
  const v = input.versions ?? {};
  const skip = new Set(input.omit ?? []);
  const hm = input.heightMap;

  if (!skip.has('HeightMapData')) writeHeight(w, hm);
  if (!skip.has('BlendTileData')) writeBlend(w, input.blendTiles, hm.width, hm.height);
  if (!skip.has('WorldInfo')) {
    w.begin('WorldInfo', v.worldInfo ?? 1);
    w.dict(input.worldInfo ?? []);
    w.end();
  }
  if (!skip.has('SidesList')) {
    const ver = v.sides ?? 3;
    w.begin('SidesList', ver);
    const sides = input.sides ?? [];
    b.i32(sides.length);
    for (const s of sides) {
      w.dict(s.dict);
      b.i32(s.buildList.length);
      for (const e of s.buildList) {
        w.ascii(e.buildingName);
        w.ascii(e.templateName);
        b.f32(e.x);
        b.f32(e.y);
        b.f32(0);
        b.f32(e.angle);
        b.u8(e.initiallyBuilt ? 1 : 0);
        b.i32(e.numRebuilds);
        if (ver >= 3) {
          w.ascii('');
          b.i32(100);
          b.u8(0);
          b.u8(0);
          b.u8(0);
        }
      }
    }
    if (ver >= 2) {
      const teams = input.teams ?? [];
      b.i32(teams.length);
      for (const t of teams) w.dict(t);
    }
    w.begin('PlayerScriptsList', 1);
    b.raw(new Uint8Array(input.scriptsBytes ?? 0).fill(0x5a));
    w.end();
    w.end();
  }
  if (!skip.has('ObjectsList')) {
    w.begin('ObjectsList', v.objects ?? 3);
    for (const o of input.objects ?? []) {
      w.begin('Object', o.chunkVersion);
      b.f32(o.x);
      b.f32(o.y);
      b.f32(o.z);
      b.f32(o.angle);
      b.i32(o.flags);
      w.ascii(o.name);
      if (o.chunkVersion >= 2) w.dict(o.dict);
      w.end();
    }
    w.end();
  }
  if (!skip.has('PolygonTriggers')) {
    const ver = v.polygons ?? 4;
    w.begin('PolygonTriggers', ver);
    const polys = input.polygons ?? [];
    b.i32(polys.length);
    for (const p of polys) {
      w.ascii(p.name);
      if (ver >= 4) w.ascii(p.layerName);
      b.i32(p.id);
      if (ver >= 2) b.u8(p.isWater ? 1 : 0);
      if (ver >= 3) {
        b.u8(p.isRiver ? 1 : 0);
        b.i32(p.riverStart);
      }
      b.i32(p.points.length);
      for (const [x, y, z] of p.points) {
        b.i32(x);
        b.i32(y);
        b.i32(z);
      }
    }
    w.end();
  }
  if (!skip.has('GlobalLighting')) {
    const ver = v.lighting ?? 3;
    const l = input.lighting;
    w.begin('GlobalLighting', ver);
    b.i32(l?.timeOfDay ?? 1);
    for (let i = 0; i < 4; i++) {
      const none: RawLight = { ambient: [0, 0, 0], diffuse: [0, 0, 0], lightPos: [0, 0, -1] };
      w.light(l?.terrain[i]?.[0] ?? none);
      w.light(l?.objects[i]?.[0] ?? none);
      if (ver >= 2) for (let j = 1; j < 3; j++) w.light(l?.objects[i]?.[j] ?? none);
      if (ver >= 3) for (let j = 1; j < 3; j++) w.light(l?.terrain[i]?.[j] ?? none);
    }
    if (l?.shadowColor !== null && l?.shadowColor !== undefined) b.u32(l.shadowColor);
    w.end();
  }
  if (!skip.has('WaypointsList')) {
    w.begin('WaypointsList', v.waypoints ?? 1);
    const links = input.waypointLinks ?? [];
    b.i32(links.length);
    for (const [a, c] of links) {
      b.i32(a);
      b.i32(c);
    }
    w.end();
  }
  for (const c of input.extraChunks ?? []) {
    w.begin(c.name, c.version);
    b.raw(c.data);
    w.end();
  }

  const body = b.finish();
  const toc = new ByteBuf();
  toc.raw(Uint8Array.of(0x43, 0x6b, 0x4d, 0x70)); // 'CkMp'
  toc.i32(w.names.size);
  for (const [name, id] of w.names) {
    toc.u8(name.length);
    for (let i = 0; i < name.length; i++) toc.u8(name.charCodeAt(i));
    toc.u32(id);
  }
  toc.raw(body);
  return toc.finish();
}

/**
 * A small valid map: 4 x 4 height samples with a 1-cell border, one texture class, v8 blend data,
 * every other chunk at its stock version. Override any part.
 */
export function defaultMapInput(): MapBuildInput {
  const w = 4;
  const h = 4;
  const n = w * h;
  return {
    heightMap: { version: 4, width: w, height: h, border: 1, boundaries: [[2, 2]], data: Uint8Array.from({ length: n }, (_, i) => i * 3) },
    blendTiles: {
      version: 8,
      tileNdx: new Int16Array(n).map((_, i) => i << 2),
      blendTileNdx: new Int16Array(n),
      extraBlendTileNdx: new Int16Array(n),
      cliffInfoNdx: new Int16Array(n),
      cliffState: new Uint8Array(h * ((w + 7) >> 3)),
      numBitmapTiles: 4,
      numBlendedTiles: 1,
      textureClasses: [{ firstTile: 0, numTiles: 4, width: 2, name: 'TestGrass' }],
      edgeTextureClasses: [],
      numEdgeTiles: 0,
      blendedTiles: [{ blendNdx: 0, horiz: 0, vert: 0, rightDiagonal: 0, leftDiagonal: 0, inverted: 0, longDiagonal: 0, customBlendEdgeClass: -1 }],
      cliffInfo: [{ tileIndex: 0, uv: [0, 0, 0, 0, 0, 0, 0, 0], flip: 0, mutant: 0 }],
    },
    worldInfo: [['mapName', { type: 'ascii', value: 'MAP:Test' }]],
  };
}
