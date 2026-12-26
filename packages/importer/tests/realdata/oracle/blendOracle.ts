/**
 * An independent re-derivation of the terrain cell layers of a `.map` (plan section 8.2). It shares nothing with
 * `parseRawMap` or with `src/maps`: it walks the chunk container with its own DataView code (only the EA decompression is
 * reused), reads HeightMapData and BlendTileData itself, and carries its own transcription of EA's `getAlphaUVData` /
 * `getExtraAlphaUVData` in a different shape (an alpha array per descriptor, then masks). The test compares every cell of
 * every skirmish map with the cells.png the importer wrote.
 */
import { decompressEa } from '@threat-command/formats';

export interface OracleLayer { slot: number; corners: number; flip: boolean }
export interface OracleCell { base: number; blend: OracleLayer | null; extra: OracleLayer | null }
export interface OracleMap {
  samplesX: number; samplesY: number;
  /** cells in grid order (y * (samplesX - 1) + x) */
  cells: OracleCell[];
  heights: Uint8Array;
  version: number;
  /** cliff bits as stored (v7+), `null` for older versions; rows of (samplesX + 7) >> 3 bytes */
  cliffBits: Uint8Array | null;
  cliffInfoCells: number;
  classNames: string[];
  nonPositional: number;
}

class Cursor {
  readonly v: DataView;
  constructor(readonly b: Uint8Array, public pos = 0) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  i32(): number { const x = this.v.getInt32(this.pos, true); this.pos += 4; return x; }
  u32(): number { const x = this.v.getUint32(this.pos, true); this.pos += 4; return x; }
  u16(): number { const x = this.v.getUint16(this.pos, true); this.pos += 2; return x; }
  u8(): number { return this.b[this.pos++]!; }
  i16s(n: number): Int16Array { const o = new Int16Array(n); for (let i = 0; i < n; i++) { o[i] = this.v.getInt16(this.pos, true); this.pos += 2; } return o; }
  bytes(n: number): Uint8Array { const o = this.b.slice(this.pos, this.pos + n); this.pos += n; return o; }
  str(): string { const n = this.u16(); return String.fromCharCode(...this.bytes(n)); }
}

/** corner alpha array for one descriptor, EA order of statements */
function alphaOf(d: { horiz: number; vert: number; right: number; left: number; inverted: number; long: number; edge: number }): { alpha: number[]; flip: boolean } {
  const alpha = [0, 0, 0, 0];
  let flip = false;
  const inv = (d.inverted & 1) !== 0;
  if (d.horiz) { flip = (d.inverted & 2) !== 0; if (inv) { alpha[0] = alpha[3] = 255; } else { alpha[1] = alpha[2] = 255; } }
  if (d.vert) { flip = (d.inverted & 2) !== 0; if (inv) { alpha[0] = alpha[1] = 255; } else { alpha[2] = alpha[3] = 255; } }
  if (d.right) {
    if (inv) { alpha[1] = 255; if (d.long) { alpha[0] = 255; alpha[2] = 255; } }
    else { flip = true; alpha[2] = 255; if (d.long) { alpha[1] = 255; alpha[3] = 255; } }
  }
  if (d.left) {
    if (inv) { flip = true; alpha[0] = 255; if (d.long) { alpha[1] = 255; alpha[3] = 255; } }
    else { alpha[3] = 255; if (d.long) { alpha[0] = 255; alpha[2] = 255; } }
  }
  if (d.edge >= 0) return { alpha: [0, 0, 0, 0], flip: false };
  return { alpha, flip };
}

export async function oracleOfMap(mapBytes: Uint8Array): Promise<OracleMap> {
  const { data } = await decompressEa(mapBytes);
  const c = new Cursor(data);
  if (c.u32() !== 0x704d6b43) throw new Error('oracle: no CkMp');
  const count = c.i32();
  const names = new Map<number, string>();
  for (let i = 0; i < count; i++) { const n = c.u8(); const name = String.fromCharCode(...c.bytes(n)); names.set(c.u32(), name); }

  let height: { w: number; h: number; heights: Uint8Array } | null = null;
  let blendPayload: { version: number; start: number; end: number } | null = null;
  while (c.pos < data.length) {
    const id = c.u32(); const version = c.u16(); const size = c.i32();
    const name = names.get(id);
    if (name === 'HeightMapData') {
      const h = new Cursor(data, c.pos);
      const w = h.i32(); const hh = h.i32();
      if (version >= 3) h.i32();
      if (version >= 4) { const nb = h.i32(); for (let i = 0; i < nb * 2; i++) h.i32(); }
      const n = h.i32();
      if (n !== w * hh) throw new Error('oracle: height data size');
      height = { w, h: hh, heights: h.bytes(n) };
    } else if (name === 'BlendTileData') {
      blendPayload = { version, start: c.pos, end: c.pos + size };
    }
    c.pos += size;
  }
  if (!height || !blendPayload) throw new Error('oracle: missing chunks');
  const { w, h, heights } = height;
  const v = blendPayload.version;
  const b = new Cursor(data, blendPayload.start);
  const n = b.i32();
  if (n !== w * h) throw new Error('oracle: blend data size');
  const tile = b.i16s(n);
  const blend = b.i16s(n);
  const extra = v >= 6 ? b.i16s(n) : new Int16Array(n);
  if (v >= 5) b.i16s(n); // cliff info per cell (not part of the layers)
  let cliffBits: Uint8Array | null = null;
  if (v >= 7) cliffBits = b.bytes(h * (v === 7 ? ((w + 1) >> 3) : ((w + 7) >> 3)));
  b.i32(); // numBitmapTiles
  const numBlended = b.i32();
  const numCliff = v >= 5 ? b.i32() : 1;
  const numClasses = b.i32();
  const classes: { first: number; num: number; width: number; name: string }[] = [];
  for (let i = 0; i < numClasses; i++) { const first = b.i32(); const num = b.i32(); const width = b.i32(); b.i32(); classes.push({ first, num, width, name: b.str() }); }
  if (v >= 4) { b.i32(); const ne = b.i32(); for (let i = 0; i < ne; i++) { b.i32(); b.i32(); b.i32(); b.str(); } }
  const desc: { blend: number; horiz: number; vert: number; right: number; left: number; inverted: number; long: number; edge: number }[] = [{ blend: 0, horiz: 0, vert: 0, right: 0, left: 0, inverted: 0, long: 0, edge: -1 }];
  for (let i = 1; i < numBlended; i++) {
    const blendNdx = b.i32();
    const horiz = b.u8(); const vert = b.u8(); const right = b.u8(); const left = b.u8(); const inverted = b.u8();
    const long = v >= 3 ? b.u8() : 0;
    const edge = v >= 4 ? b.i32() : -1;
    b.i32(); // 0x7ADA0000
    desc.push({ blend: blendNdx, horiz, vert, right, left, inverted, long, edge });
  }
  void numCliff;

  const classOf = (t: number): number => classes.findIndex((k) => k.first >= 0 && t >= k.first && t < k.first + k.num);
  let nonPositional = 0;
  const slotOf = (tileNdx: number, x: number, y: number): number => {
    const k = classOf(tileNdx >> 2);
    if (k < 0) return 255;
    const W = classes[k]!.width;
    const col = (x >> 1) % W; const row = (y >> 1) % W;
    const want = ((classes[k]!.first + col + row * W) * 4) + (x & 1) + 2 * (y & 1);
    if (want !== tileNdx) { nonPositional++; return 255; }
    return k;
  };
  const layer = (di: number, x: number, y: number): OracleLayer | null => {
    if (di === 0) return null;
    const d = desc[di]!;
    const { alpha, flip } = alphaOf(d);
    const corners = (alpha[0]! ? 1 : 0) | (alpha[1]! ? 2 : 0) | (alpha[2]! ? 4 : 0) | (alpha[3]! ? 8 : 0);
    if (corners === 0) return null;
    return { slot: slotOf(d.blend, x, y), corners, flip };
  };

  const cells: OracleCell[] = [];
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x;
      cells.push({ base: slotOf(tile[i]!, x, y), blend: layer(blend[i]!, x, y), extra: layer(extra[i]!, x, y) });
    }
  }
  return { samplesX: w, samplesY: h, cells, heights, version: v, cliffBits, cliffInfoCells: 0, classNames: classes.map((k) => k.name), nonPositional };
}
