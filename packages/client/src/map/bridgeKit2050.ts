// The 2050 bridge kit, modelled in code (docs/plans/map-props-art.md 3; the decision in its section 6): the pieces of `u2050.bridge.Span` and the destructible `u2050.bridge.SpanTowers`
// in every damage state, and the one texture sheet they share. Pure: no Babylon, so the shapes are tested against the sim's walkable deck (`bridgeKitArt.ts` makes the materials).
//
// Pieces run along +Z with the pivot on the centre line at the road surface (the deck top, y = 0), each centred on its own length (the frame of `kitPieces` / `kitPoint`):
//   AbutmentFrom (25 long, its bank face at z = -12.5), AbutmentTo (its mirror), Segment (50 long; variant 0 plain, variant 1 a lamp pair) and Pier (at a segment joint, from the deck
//   underside down to the river bed; the layer places one where the water under the joint is deeper than 6).
// 60 wide: a 36-wide road (u2050.road.Asphalt, the road's own asphalt picture), kerbs, paved footpaths, a concrete upstand with a steel railing 8 high and the fascia, all of it that
// stands up from the deck inside the outer 4 units of each side (|x| 26..30), which the sim leaves unwalkable. The deck is a box girder 4 deep with cantilevered wings.
// The 2050 look: precast concrete weathered by rain and river, dark painted steel, no lettering or markings. Vertex colour multiplies the sheet (baked shade, soot, wet).
// Damage: `damaged` (soot, cracks, a broken railing bay, chipped parapets), `reallyDamaged` (a parapet breach with exposed rebar, a crater, a bent lamp, spalled fascia), `broken`
// (every segment has dropped at mid-span: the two halves hang from their supports into the river). The abutments, piers and towers stand in every state.

export type KitDamage = 'pristine' | 'damaged' | 'reallyDamaged' | 'broken';
/** `solid`: the opaque sheet material; `cutout`: the same sheet alpha-tested (railing bars, soot, cracks); `lamp`: an unlit lens in its vertex colour. */
export type KitSurface = 'solid' | 'cutout' | 'lamp';

export interface KitPart { surface: KitSurface; positions: number[]; normals: number[]; uvs: number[]; colors: number[]; indices: number[] }
export interface KitGeometry { from: KitPart[]; to: KitPart[]; segments: KitPart[][]; pier: KitPart[] }

/** The cross-section (world units, x across from the centre line, y up from the road surface). */
export const KIT_X = {
  half: 30, road: 18, kerb: 18.6, walk: 26.5, upstand: 28.5,
  /** the walkable band the sim leaves clear: the deck minus its outer 4 units each side */
  walkable: 26,
  footpathY: 0.5, upstandY: 2.6, railTop: 8, railX: 27.5, depth: 4, wingY: -1.4,
} as const;
export const KIT_ABUTMENT_LENGTH = 25;
export const KIT_SEGMENT_LENGTH = 50;
/** How far down a pier reaches below the road surface: past any river bed the generator cuts (14.75 below the deck), buried below it. */
export const KIT_PIER_DEPTH = 60;
/** A tower of `u2050.bridge.SpanTowers` (its sim object `u2050.bridge.Tower` has this major radius): centred on the bridge's end line, this far outside the deck edge. */
export const KIT_TOWER_RADIUS = 3.5;
export const KIT_TOWER_HEIGHT = 16;

// ── the texture sheet ───────────────────────────────────────────────────────────────────────────

export const SHEET_SIZE = 1024;
type Region = 'road' | 'walk' | 'conc' | 'old' | 'steel' | 'scorch' | 'rail' | 'crack' | 'joint' | 'grate';
/** Pixel rectangles [x, y, w, h] of the sheet; row y of the data is v = y / SHEET_SIZE. */
export const SHEET_REGIONS: Readonly<Record<Region, readonly [number, number, number, number]>> = {
  road: [0, 0, 512, 384], walk: [0, 384, 512, 128], conc: [512, 0, 512, 512], old: [512, 512, 512, 512],
  steel: [0, 512, 256, 256], scorch: [256, 512, 256, 256], rail: [0, 768, 512, 128], crack: [0, 896, 256, 128], joint: [256, 896, 128, 128], grate: [384, 896, 128, 128],
};
/** Texels kept clear of a region's edge, so the filter does not pull in the neighbour. */
const INSET = 3;

function regionUv(r: Region, u: number, v: number): [number, number] {
  const [x, y, w, h] = SHEET_REGIONS[r];
  const cu = Math.min(1, Math.max(0, u)); const cv = Math.min(1, Math.max(0, v));
  return [(x + INSET + cu * (w - 2 * INSET)) / SHEET_SIZE, (y + INSET + cv * (h - 2 * INSET)) / SHEET_SIZE];
}

/** The sources the sheet is painted from: the road's own asphalt atlas and the paving tile of the 2050 world pack (CC0, ambientCG); null paints the stand-in colour. */
export interface SheetSources {
  asphalt: { width: number; height: number; rgba: Uint8Array } | null;
  paving: { width: number; height: number; rgba: Uint8Array } | null;
}

/** A pure hash to [0, 1). */
function h2(x: number, y: number, s: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x: number, y: number, s: number): number {
  const xi = Math.floor(x); const yi = Math.floor(y); const xf = x - xi; const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf); const v = yf * yf * (3 - 2 * yf);
  const a = h2(xi, yi, s); const b = h2(xi + 1, yi, s); const c = h2(xi, yi + 1, s); const d = h2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, s: number, oct = 4): number {
  let sum = 0; let amp = 0.5; let f = 1;
  for (let i = 0; i < oct; i++) { sum += amp * vnoise(x * f, y * f, s + i * 17); amp *= 0.5; f *= 2.03; }
  return sum / (1 - Math.pow(0.5, oct));
}

/**
 * The sheet: colour (RGBA, the alpha is the cut-out of the railing bars, soot and cracks) and ORM (R occlusion, G roughness, B metallic), both `SHEET_SIZE` square, row 0 at v = 0.
 * Deterministic. The asphalt is sampled at the road strip's own mapping (`straightStrip`: 144 units a picture along, the strip centred on row 85), so the deck reads as the road it carries.
 */
export function paintBridgeSheet(src: SheetSources): { color: Uint8Array; orm: Uint8Array } {
  const N = SHEET_SIZE;
  const color = new Uint8Array(N * N * 4);
  const orm = new Uint8Array(N * N * 4);
  const put = (px: number, py: number, r: number, g: number, b: number, a: number, rough: number, metal: number, ao = 1): void => {
    const i = (py * N + px) * 4;
    color[i] = Math.max(0, Math.min(255, Math.round(r * 255))); color[i + 1] = Math.max(0, Math.min(255, Math.round(g * 255))); color[i + 2] = Math.max(0, Math.min(255, Math.round(b * 255))); color[i + 3] = Math.round(a * 255);
    orm[i] = Math.round(ao * 255); orm[i + 1] = Math.round(rough * 255); orm[i + 2] = Math.round(metal * 255); orm[i + 3] = 255;
  };
  const each = (r: Region, f: (u: number, v: number, px: number, py: number) => void): void => {
    const [x0, y0, w, h] = SHEET_REGIONS[r];
    for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) f((px + 0.5) / w, (py + 0.5) / h, x0 + px, y0 + py);
  };
  const sample = (img: SheetSources['asphalt'], fx: number, fy: number): [number, number, number] => {
    if (img === null) return [0.3, 0.3, 0.31];
    const x = ((Math.floor(fx) % img.width) + img.width) % img.width; const y = Math.max(0, Math.min(img.height - 1, Math.floor(fy)));
    const i = (y * img.width + x) * 4;
    return [(img.rgba[i] as number) / 255, (img.rgba[i + 1] as number) / 255, (img.rgba[i + 2] as number) / 255];
  };
  // the road: u along (50 units), v across (-18 .. 18)
  each('road', (u, v, px, py) => {
    const a = u * 50; const b = v * 36 - 18;
    const row = 85 - (b * 512) / 144;
    let [r, g, bl] = src.asphalt === null ? [0.29, 0.29, 0.3] : sample(src.asphalt, (a / 144) * src.asphalt.width, Math.max(30, Math.min(140, row)) * (src.asphalt.height / 512));
    // the gutters by the kerbs, the wheel paths of two lanes, a few sealed cracks and repair patches
    const edge = Math.min(1, (18 - Math.abs(b)) / 1.4);
    let k = 0.82 + 0.18 * edge;
    for (const lane of [-9, 9]) for (const w of [-3.4, 3.4]) k *= 1 - 0.07 * Math.exp(-Math.pow((b - lane - w) / 0.9, 2));
    const patch = fbm(a * 0.08, b * 0.08, 41);
    if (patch > 0.7) k *= 0.94;
    const seal = Math.abs(fbm(a * 0.25, b * 0.25, 7) - 0.5) < 0.008 ? 0.8 : 1;
    k *= seal * (0.94 + 0.12 * fbm(a * 0.6, b * 0.6, 3));
    r *= k; g *= k; bl *= k;
    put(px, py, r, g, bl, 1, 0.93, 0);
  });
  // the footpaths: the paving tile, a slab about 2.5 by 1.25, dirt against the parapet; v across from the kerb (0) to the upstand (1)
  each('walk', (u, v, px, py) => {
    const a = u * 50; const c = v * 8.5;
    let [r, g, b] = src.paving === null ? [0.6, 0.6, 0.58] : sample(src.paving, (a / 7.5) * src.paving.width, ((c / 7.5) * src.paving.height) % src.paving.height);
    const dirt = 1 - 0.25 * Math.max(0, (v - 0.8) / 0.2) - 0.06 * fbm(a * 0.4, c * 0.4, 11);
    const k = 0.86 * dirt;
    r *= k; g *= k; b *= k * 0.98;
    put(px, py, r, g, b, 1, 0.86, 0);
  });
  // precast concrete: u along (50 units), v up (50 units); formwork panel lines, pits, faint rain streaks below every edge
  const concrete = (u: number, v: number, base: readonly [number, number, number], streak: number, wet: boolean, seed: number): [number, number, number] => {
    const a = u * 50; const y = v * 50;
    let k = 0.9 + 0.16 * fbm(a * 0.35, y * 0.35, seed) + 0.05 * (vnoise(a * 3, y * 3, seed + 5) - 0.5);
    if (Math.abs(((a + 0.05) % 2.5) - 1.25) > 1.2) k *= 0.93;   // panel joints every 2.5
    if (vnoise(a * 9, y * 9, seed + 9) > 0.93) k *= 0.8;       // pits
    const col = Math.floor(a * 7);
    const run = h2(col, seed, 3);
    if (run < streak) { const len = 0.25 + 0.6 * h2(col, seed, 4); const top = 1 - 0.1 * h2(col, seed, 6); const d = (top - v) / len; if (d > 0 && d < 1) k *= 1 - 0.22 * (1 - d) * (0.6 + 0.4 * vnoise(a * 2, y * 0.3, seed)); }
    let r = base[0] * k; let g = base[1] * k; let b = base[2] * k;
    if (wet) {
      // the lower part darker and green-brown, where the river wets it; a lighter efflorescence line at the top of the wet
      const w = Math.min(1, Math.max(0, (0.56 - v) / 0.1));
      const moss = Math.max(0, Math.min(1, (0.5 - v) / 0.2)) * (0.5 + 0.5 * fbm(a * 0.5, y * 0.5, seed + 3));
      r *= 1 - 0.38 * w - 0.12 * moss; g *= 1 - 0.3 * w; b *= 1 - 0.42 * w - 0.2 * moss;
      if (Math.abs(v - 0.565) < 0.006) { r *= 1.12; g *= 1.12; b *= 1.1; }
    }
    return [r, g, b];
  };
  each('conc', (u, v, px, py) => { const [r, g, b] = concrete(u, v, [0.7, 0.69, 0.66], 0.35, false, 21); put(px, py, r, g, b, 1, 0.88, 0); });
  each('old', (u, v, px, py) => { const [r, g, b] = concrete(u, v, [0.6, 0.59, 0.56], 0.55, true, 33); put(px, py, r, g, b, 1, 0.92, 0, 0.95); });
  // painted steel: a dark grey-green, worn at random, a few rust spots
  each('steel', (u, v, px, py) => {
    const n = fbm(u * 12, v * 12, 51);
    let r = 0.25 + 0.06 * n; let g = 0.27 + 0.06 * n; let b = 0.27 + 0.05 * n;
    if (vnoise(u * 40, v * 40, 53) > 0.86) { r = 0.36; g = 0.24; b = 0.17; }
    put(px, py, r, g, b, 1, 0.48, 0.65);
  });
  // soot: a blot with a ragged edge, darkest at its heart (the cut-out keeps alpha above a half)
  each('scorch', (u, v, px, py) => {
    const dx = u - 0.5; const dy = v - 0.5; const d = Math.hypot(dx, dy) * 2;
    const edge = d + 0.45 * (fbm(u * 6, v * 6, 61) - 0.5) + 0.15 * (vnoise(u * 24, v * 24, 63) - 0.5);
    const a = edge < 0.85 ? 1 : 0;
    const k = 0.03 + 0.12 * Math.min(1, edge);
    put(px, py, k, k * 0.95, k * 0.9, a, 0.97, 0);
  });
  // the railing infill: vertical bars every 0.6, 25 units along the region, a flat bar along the top and the bottom
  each('rail', (u, v, px, py) => {
    const a = u * 25;
    const bar = (a % 0.6) < 0.13 || v < 0.05 || v > 0.95;
    const n = 0.26 + 0.04 * vnoise(a * 4, v * 8, 71);
    put(px, py, n, n * 1.04, n * 1.03, bar ? 1 : 0, 0.5, 0.65);
  });
  // cracks: a few wandering lines across the region (alpha 1 on the line)
  {
    const [x0, y0, w, h] = SHEET_REGIONS.crack;
    for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) put(x0 + px, y0 + py, 0.08, 0.08, 0.08, 0, 0.95, 0);
    for (let c = 0; c < 7; c++) {
      let x = h2(c, 1, 81) * w; let y = h2(c, 2, 81) * h; let ang = h2(c, 3, 81) * Math.PI * 2;
      for (let s = 0; s < 260; s++) {
        ang += (h2(c, s, 83) - 0.5) * 0.9;
        x += Math.cos(ang) * 0.9; y += Math.sin(ang) * 0.9;
        if (x < 1 || y < 1 || x > w - 2 || y > h - 2) break;
        const wd = s < 200 ? 1 : 0;
        for (let oy = 0; oy <= wd; oy++) for (let ox = 0; ox <= wd; ox++) put(x0 + Math.floor(x) + ox, y0 + Math.floor(y) + oy, 0.06, 0.06, 0.06, 1, 0.95, 0);
      }
    }
  }
  // the expansion joint: a steel finger plate; the drain: a grate of slots
  each('joint', (u, v, px, py) => { const f = (Math.floor(u * 20) % 2 === 0) !== (v > 0.5) ? 0.4 : 0.33; put(px, py, f, f, f * 1.03, 1, 0.55, 0.4); });
  each('grate', (u, v, px, py) => { const slot = (u * 8) % 1 > 0.35; const f = slot ? 0.04 : 0.22; put(px, py, f, f, f, 1, 0.55, slot ? 0 : 0.7); });
  return { color, orm };
}

// ── the geometry builder ────────────────────────────────────────────────────────────────────────

type V3 = readonly [number, number, number];
type RGB = readonly [number, number, number];
const WHITE: RGB = [1, 1, 1];

/** A pure hash to [0, 1) of a key and a number: the damage of a piece never comes from a random stream. */
function hk(key: string, n: number): number {
  let h = 2166136261 ^ n;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

class Builder {
  readonly parts: Record<KitSurface, KitPart> = {
    solid: { surface: 'solid', positions: [], normals: [], uvs: [], colors: [], indices: [] },
    cutout: { surface: 'cutout', positions: [], normals: [], uvs: [], colors: [], indices: [] },
    lamp: { surface: 'lamp', positions: [], normals: [], uvs: [], colors: [], indices: [] },
  };

  /** A flat polygon (3 or 4 points, convex) facing `n`; uv per point in the region's [0, 1]. */
  poly(pts: readonly V3[], n: V3, region: Region, uv: readonly (readonly [number, number])[], c: RGB = WHITE, surface: KitSurface = 'solid'): void {
    const g = this.parts[surface];
    let p = pts; let t = uv;
    const [a, b, d] = p as [V3, V3, V3];
    const cx = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]);
    const cy = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]);
    const cz = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    if (cx * n[0] + cy * n[1] + cz * n[2] < 0) { p = [...p].reverse(); t = [...t].reverse(); }
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    const base = g.positions.length / 3;
    p.forEach((q, i) => {
      g.positions.push(q[0], q[1], q[2]); g.normals.push(n[0] / l, n[1] / l, n[2] / l);
      const [u, v] = regionUv(region, (t[i] as readonly [number, number])[0], (t[i] as readonly [number, number])[1]);
      g.uvs.push(u, v); g.colors.push(c[0], c[1], c[2], 1);
    });
    for (let i = 1; i + 1 < p.length; i++) g.indices.push(base, base + i, base + i + 1);
  }

  /** A flat polygon with planar UVs from its own points: `ua`/`va` pick the axes (0 x, 1 y, 2 z) and `span` the units a region covers, measured from `o`. */
  planar(pts: readonly V3[], n: V3, region: Region, ua: 0 | 1 | 2, va: 0 | 1 | 2, span: readonly [number, number], o: readonly [number, number], c: RGB = WHITE, surface: KitSurface = 'solid'): void {
    this.poly(pts, n, region, pts.map((q) => [(q[ua] - o[0]) / span[0], (q[va] - o[1]) / span[1]] as const), c, surface);
  }

  /** An axis-aligned box: faces normal to x map (z, y), to y map (z, x), to z map (x, y), every one at world scale into the region (`span` units, from -25 along and -30 up/across). */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, region: Region, c: RGB = WHITE, faces = 'xXyYzZ', span = 50, cBottom?: RGB): void {
    const S: [number, number] = [span, span];
    const zy = (x: number): V3[] => [[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]];
    if (faces.includes('x')) this.planar(zy(x0), [-1, 0, 0], region, 2, 1, S, [-25, -30], c);
    if (faces.includes('X')) this.planar(zy(x1), [1, 0, 0], region, 2, 1, S, [-25, -30], c);
    const zx = (y: number): V3[] => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]];
    if (faces.includes('y')) this.planar(zx(y0), [0, -1, 0], region, 2, 0, S, [-25, -30], cBottom ?? scale(c, 0.6));
    if (faces.includes('Y')) this.planar(zx(y1), [0, 1, 0], region, 2, 0, S, [-25, -30], c);
    const xy = (z: number): V3[] => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
    if (faces.includes('z')) this.planar(xy(z0), [0, 0, -1], region, 0, 1, S, [-30, -30], c);
    if (faces.includes('Z')) this.planar(xy(z1), [0, 0, 1], region, 0, 1, S, [-30, -30], c);
  }

  /** A closed hexahedron from eight points (0..3 one end, 4..7 the other, matching), each face turned outward; planar UVs in the region. */
  solid(p: readonly V3[], region: Region, c: RGB = WHITE): void {
    const mid = [0, 1, 2].map((k) => p.reduce((a, q) => a + (q[k] as number), 0) / 8) as [number, number, number];
    for (const q of [[0, 1, 2, 3], [7, 6, 5, 4], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]) {
      const pts = q.map((i) => p[i] as V3);
      const [a, b, d] = pts as [V3, V3, V3];
      let n: V3 = [(b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])];
      const fc = pts.reduce((s, x) => [s[0] + x[0] / 4, s[1] + x[1] / 4, s[2] + x[2] / 4] as V3, [0, 0, 0] as V3);
      if (n[0] * (fc[0] - mid[0]) + n[1] * (fc[1] - mid[1]) + n[2] * (fc[2] - mid[2]) < 0) n = [-n[0], -n[1], -n[2]];
      if (Math.hypot(n[0], n[1], n[2]) < 1e-9) continue;
      const ax = Math.abs(n[0]) > Math.abs(n[1]) && Math.abs(n[0]) > Math.abs(n[2]) ? 0 : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
      const [ua, va]: [0 | 1 | 2, 0 | 1 | 2] = ax === 0 ? [2, 1] : ax === 1 ? [2, 0] : [0, 1];
      this.planar(pts, n, region, ua, va, [50, 50], [-25, -30], n[1] < -0.5 ? scale(c, 0.6) : c);
    }
  }

  /** A square rod of side `w` from `a` to `b` (rebar, a bent post, a lamp arm). */
  rod(a: V3, b: V3, w: number, region: Region, c: RGB = WHITE): void {
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    const dn: V3 = [d[0] / l, d[1] / l, d[2] / l];
    const up: V3 = Math.abs(dn[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u: V3 = [dn[1] * up[2] - dn[2] * up[1], dn[2] * up[0] - dn[0] * up[2], dn[0] * up[1] - dn[1] * up[0]];
    const ul = Math.hypot(u[0], u[1], u[2]) || 1; u = [u[0] / ul, u[1] / ul, u[2] / ul];
    const v: V3 = [dn[1] * u[2] - dn[2] * u[1], dn[2] * u[0] - dn[0] * u[2], dn[0] * u[1] - dn[1] * u[0]];
    const h = w / 2;
    const ring = (o: V3): V3[] => ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).map(([i, j]) => [o[0] + (u[0] * i + v[0] * j) * h, o[1] + (u[1] * i + v[1] * j) * h, o[2] + (u[2] * i + v[2] * j) * h] as V3);
    this.solid([...ring(a), ...ring(b)], region, c);
  }

  /** A rough chunk of broken concrete: a box with its corners pushed about by the key, resting on y = `y0`. */
  chunk(x: number, y0: number, z: number, s: number, key: string, n: number, region: Region = 'conc', c: RGB = WHITE): void {
    const j = (k: number): number => (hk(key, n * 31 + k) - 0.5) * s * 0.5;
    const hy = s * (0.35 + 0.3 * hk(key, n * 31 + 99));
    const p: V3[] = [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1], [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]].map(([a, b, d], k) => [x + (a as number) * s * 0.5 + j(k * 3), y0 + (b as number) * hy + (b === 0 ? 0 : j(k * 3 + 1) * 0.3), z + (d as number) * s * 0.5 + j(k * 3 + 2)] as V3);
    this.solid([p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7]] as V3[], region, c);
  }

  /** The vertex count of each part now, to transform what is added after it (`transformSince`). */
  mark(): Record<KitSurface, number> { return { solid: this.parts.solid.positions.length, cutout: this.parts.cutout.positions.length, lamp: this.parts.lamp.positions.length }; }

  /** Applies a rigid transform (rotation matrix rows `m`, then `t`) to the vertices added since `m0`. */
  transformSince(m0: Record<KitSurface, number>, f: (p: V3) => V3, fn: (n: V3) => V3): void {
    for (const s of ['solid', 'cutout', 'lamp'] as const) {
      const g = this.parts[s];
      for (let i = m0[s]; i < g.positions.length; i += 3) {
        const p = f([g.positions[i] as number, g.positions[i + 1] as number, g.positions[i + 2] as number]);
        g.positions[i] = p[0]; g.positions[i + 1] = p[1]; g.positions[i + 2] = p[2];
        const n = fn([g.normals[i] as number, g.normals[i + 1] as number, g.normals[i + 2] as number]);
        g.normals[i] = n[0]; g.normals[i + 1] = n[1]; g.normals[i + 2] = n[2];
      }
    }
  }

  out(): KitPart[] { return (['solid', 'cutout', 'lamp'] as const).map((s) => this.parts[s]).filter((p) => p.indices.length > 0); }
}

const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** What a stretch of deck carries in a damage state. */
interface DeckOptions {
  /** z ranges of each side's railing that are gone (side -1 or 1). */
  railGaps?: { side: -1 | 1; z0: number; z1: number }[];
  /** z ranges where a side's upstand is broken down to a jagged stub, rebar showing. */
  breaches?: { side: -1 | 1; z0: number; z1: number }[];
  /** z range where the railing starts (the abutment's end pillars stand before it). */
  railFrom?: number;
  /** z ranges of each side's fascia and cornice that have spalled. */
  spalls?: { side: -1 | 1; z0: number; z1: number }[];
  /** An expansion joint at the stretch's start (z0): each segment draws its own, the last one is the To abutment's. */
  joints?: boolean;
}

const X = KIT_X;
const CONC: RGB = [1, 1, 1];
const UNDER: RGB = [0.52, 0.52, 0.53];
const STEEL: RGB = [1, 1, 1];

/** The deck from z0 to z1: road, kerbs, footpaths, upstands, railings, cornice, fascia and the box girder under it. */
function deck(B: Builder, z0: number, z1: number, o: DeckOptions = {}, key = 'deck'): void {
  const L = z1 - z0;
  const along = (z: number): number => (z - z0) / 50;
  // the road surface, in one quad per piece (u along, v across)
  B.poly([[-X.road, 0, z0], [X.road, 0, z0], [X.road, 0, z1], [-X.road, 0, z1]], [0, 1, 0], 'road', [[0, 0], [0, 1], [L / 50, 1], [L / 50, 0]]);
  for (const s of [-1, 1] as const) {
    const xr = s * X.road; const xk = s * X.kerb; const xw = s * X.walk; const xu = s * X.upstand; const xh = s * X.half;
    // the kerb: its face and its top (light concrete), then the footpath
    B.planar([[xr, 0, z0], [xr, X.footpathY, z0], [xr, X.footpathY, z1], [xr, 0, z1]], [-s, 0, 0], 'conc', 2, 1, [50, 50], [-25, -30], [0.92, 0.92, 0.9]);
    B.planar([[xr, X.footpathY, z0], [xk, X.footpathY, z0], [xk, X.footpathY, z1], [xr, X.footpathY, z1]], [0, 1, 0], 'conc', 2, 0, [50, 50], [-25, -30], [1.02, 1.02, 1]);
    B.poly([[xk, X.footpathY, z0], [xw, X.footpathY, z0], [xw, X.footpathY, z1], [xk, X.footpathY, z1]], [0, 1, 0], 'walk', [[along(z0), 0], [along(z0), 1], [along(z1), 1], [along(z1), 0]]);
    // drains in the gutter every 12.5
    for (let z = Math.ceil((z0 + 3) / 12.5) * 12.5; z <= z1 - 3; z += 12.5) {
      const gx0 = s * (X.road - 1.1); const gx1 = s * (X.road - 0.15);
      B.poly([[Math.min(gx0, gx1), 0.02, z - 0.8], [Math.max(gx0, gx1), 0.02, z - 0.8], [Math.max(gx0, gx1), 0.02, z + 0.8], [Math.min(gx0, gx1), 0.02, z + 0.8]], [0, 1, 0], 'grate', [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
    // the upstand: whole between breaches; a breach leaves a jagged stub, broken rebar and the edge of the slab
    const cuts = (o.breaches ?? []).filter((b) => b.side === s).sort((a, b) => a.z0 - b.z0);
    const runs: [number, number][] = [];
    let at = z0;
    for (const c of cuts) { if (c.z0 > at) runs.push([at, c.z0]); at = Math.max(at, c.z1); }
    if (at < z1) runs.push([at, z1]);
    const lo = Math.min(xw, xu); const hi = Math.max(xw, xu);
    for (const [a, b] of runs) {
      B.box(lo, hi, X.footpathY, X.upstandY - 0.4, a, b, 'conc', CONC, (s > 0 ? 'x' : 'X') + (a === z0 ? '' : 'z') + (b === z1 ? '' : 'Z'));
      // the chamfered top: a sloped face toward the road and a flat top
      const xi = s > 0 ? lo : hi; const xo = s > 0 ? hi : lo; const xm = xi + s * 0.5;
      B.planar([[xi, X.upstandY - 0.4, a], [xm, X.upstandY, a], [xm, X.upstandY, b], [xi, X.upstandY - 0.4, b]], [-s * 0.6, 0.8, 0], 'conc', 2, 0, [50, 50], [-25, -30], [1.04, 1.04, 1.02]);
      B.planar([[xm, X.upstandY, a], [xo, X.upstandY, a], [xo, X.upstandY, b], [xm, X.upstandY, b]], [0, 1, 0], 'conc', 2, 0, [50, 50], [-25, -30], [1.06, 1.06, 1.04]);
      if (a !== z0) B.planar([[lo, X.footpathY, a], [hi, X.footpathY, a], [hi, X.upstandY, a], [lo, X.upstandY, a]], [0, 0, -1], 'conc', 0, 1, [50, 50], [-30, -30]);
      if (b !== z1) B.planar([[lo, X.footpathY, b], [hi, X.footpathY, b], [hi, X.upstandY, b], [lo, X.upstandY, b]], [0, 0, 1], 'conc', 0, 1, [50, 50], [-30, -30]);
    }
    for (const [i, c] of cuts.entries()) {
      const a = Math.max(z0, c.z0); const b = Math.min(z1, c.z1);
      B.box(lo, hi, X.footpathY, X.footpathY + 0.35, a, b, 'old', [0.62, 0.6, 0.58], 'xXYzZ');
      for (let k = 0; k < 6; k++) {
        const z = a + ((k + 0.5) / 6) * (b - a);
        const tip: V3 = [s * (X.railX + (hk(key, i * 13 + k) - 0.5) * 1.4), X.footpathY + 0.8 + 1.4 * hk(key, i * 13 + k + 50), z + (hk(key, i * 13 + k + 90) - 0.5) * 1.5];
        B.rod([s * X.railX, X.footpathY, z], tip, 0.14, 'steel', [0.55, 0.38, 0.28]);
      }
      for (let k = 0; k < 4; k++) B.chunk(s * (X.walk - 1.2 - 2.2 * hk(key, i * 7 + k)), X.footpathY, a + hk(key, i * 7 + k + 20) * (b - a), 0.7 + 0.5 * hk(key, k + 3), key, i * 10 + k);
    }
    // the cornice ledge outside the upstand and the fascia, spalled in places to the rebar
    const spalls = (o.spalls ?? []).filter((p) => p.side === s);
    const xl = Math.min(xu, xh); const xg = Math.max(xu, xh);
    B.planar([[xl, 1.0, z0], [xg, 1.0, z0], [xg, 1.0, z1], [xl, 1.0, z1]], [0, 1, 0], 'conc', 2, 0, [50, 50], [-25, -30], [0.95, 0.95, 0.93]);
    B.planar([[xu, 1.0, z0], [xu, X.footpathY, z0], [xu, X.footpathY, z1], [xu, 1.0, z1]], [s, 0, 0], 'conc', 2, 1, [50, 50], [-25, -30]);
    B.planar([[xu, 1.0, z0], [xu, X.upstandY - 0.4, z0], [xu, X.upstandY - 0.4, z1], [xu, 1.0, z1]], [s, 0, 0], 'conc', 2, 1, [50, 50], [-25, -30], [0.9, 0.9, 0.88]);
    const fascia = (a: number, b: number, y0: number): void => B.planar([[xh, y0, a], [xh, 1.0, a], [xh, 1.0, b], [xh, y0, b]], [s, 0, 0], 'old', 2, 1, [50, 50], [-25, -30], [0.98, 0.98, 0.96]);
    let fa = z0;
    for (const p of spalls.sort((a, b) => a.z0 - b.z0)) {
      if (p.z0 > fa) fascia(fa, p.z0, X.wingY);
      const xin = xh - s * 0.6;
      B.planar([[xin, X.wingY + 0.3, p.z0], [xin, 0.6, p.z0], [xin, 0.6, p.z1], [xin, X.wingY + 0.3, p.z1]], [s, 0, 0], 'old', 2, 1, [50, 50], [-25, -30], [0.5, 0.48, 0.45]);
      for (let k = 0; k < 4; k++) B.rod([xin, -0.6 + k * 0.4, p.z0 + 0.2], [xin, -0.6 + k * 0.4, p.z1 - 0.2], 0.12, 'steel', [0.5, 0.34, 0.25]);
      fa = p.z1;
    }
    if (fa < z1) fascia(fa, z1, X.wingY);
    // the cantilevered wing's underside slopes down to the girder
    const xb = s * 22;
    B.planar([[xh, X.wingY, z0], [xb, -X.depth, z0], [xb, -X.depth, z1], [xh, X.wingY, z1]], [s * 0.3, -1, 0], 'old', 2, 0, [50, 50], [-25, -30], UNDER);
    // the railing: posts every 2.5, a handrail and a mid rail, and the bar infill (alpha-tested, two-sided by two faces)
    const gaps = (o.railGaps ?? []).filter((g) => g.side === s);
    const inGap = (z: number): boolean => gaps.some((g) => z > g.z0 - 0.3 && z < g.z1 + 0.3) || cuts.some((c) => z > c.z0 - 0.3 && z < c.z1 + 0.3);
    const r0 = o.railFrom ?? z0;
    const xr2 = s * X.railX;
    for (let z = Math.ceil((r0 + 0.3) / 2.5) * 2.5; z <= z1 - 0.3; z += 2.5) {
      if (inGap(z)) continue;
      B.box(xr2 - 0.18, xr2 + 0.18, X.upstandY, X.railTop - 0.1, z - 0.18, z + 0.18, 'steel', STEEL, 'xXzZ');
    }
    const spans: [number, number][] = [];
    let ra = r0;
    const blocked = [...gaps, ...cuts].filter((g) => g.z1 > r0 && g.z0 < z1).sort((a, b) => a.z0 - b.z0);
    for (const g of blocked) { if (g.z0 > ra) spans.push([ra, g.z0]); ra = Math.max(ra, g.z1); }
    if (ra < z1) spans.push([ra, z1]);
    for (const [a, b] of spans) {
      B.box(xr2 - 0.28, xr2 + 0.28, X.railTop - 0.5, X.railTop, a, b, 'steel', STEEL, 'xXyY' + (a === r0 && o.railFrom === undefined ? '' : 'z') + (b === z1 ? '' : 'Z'));
      B.box(xr2 - 0.12, xr2 + 0.12, 5.0, 5.3, a, b, 'steel', STEEL, 'xXyY');
      // the infill in pieces of at most 25 (the region's length), on both faces
      for (let c = a; c < b - 0.01; c += 25) {
        const d = Math.min(b, c + 25);
        for (const f of [-1, 1]) {
          const x = xr2 + f * 0.02;
          B.poly([[x, X.upstandY, c], [x, X.railTop - 0.5, c], [x, X.railTop - 0.5, d], [x, X.upstandY, d]], [f, 0, 0], 'rail', [[0, 0], [0, 1], [(d - c) / 25, 1], [(d - c) / 25, 0]], WHITE, 'cutout');
        }
      }
    }
    // a broken railing bay: two posts bent outward, the handrail stub hanging
    for (const [i, g] of gaps.entries()) {
      const zb = g.z0 + 0.4;
      B.rod([xr2, X.upstandY, zb], [xr2 + s * (1.4 + hk(key, i) * 1.5), X.railTop - 1.4, zb + 0.7], 0.34, 'steel');
      B.rod([xr2, X.railTop - 0.25, g.z0 - 0.2], [xr2 + s * 0.9, X.railTop - 2.2 - hk(key, i + 7) * 2, g.z0 + 2.6], 0.42, 'steel');
    }
  }
  // the box girder: its soffit, and the expansion joints at the ends
  B.planar([[-22, -X.depth, z0], [22, -X.depth, z0], [22, -X.depth, z1], [-22, -X.depth, z1]], [0, -1, 0], 'old', 2, 0, [50, 50], [-25, -30], [0.45, 0.45, 0.46]);
  if (o.joints === true) deckJoint(B, z0);
}

/** An expansion joint from `za` (0.3 along): a steel finger plate across the road and both footpaths, a little lighter than the asphalt, read at close range and not a stripe from afar. */
function deckJoint(B: Builder, za: number): void {
  const zb = za + 0.3;
  for (const s of [-1, 1] as const) B.poly([[s * X.kerb, X.footpathY + 0.01, za], [s * X.walk, X.footpathY + 0.01, za], [s * X.walk, X.footpathY + 0.01, zb], [s * X.kerb, X.footpathY + 0.01, zb]], [0, 1, 0], 'joint', [[0, 0], [1, 0], [1, 0.3], [0, 0.3]]);
  B.poly([[-X.road, 0.015, za], [X.road, 0.015, za], [X.road, 0.015, zb], [-X.road, 0.015, zb]], [0, 1, 0], 'joint', [[0, 0], [1, 0], [1, 0.3], [0, 0.3]]);
}

/** A street lamp on the upstand at side `s`, `z`: a plinth, a slim tapered post, an arm over the road edge and a flat LED head (the lens is unlit, always on). `bend` leans it outward. */
function lamp(B: Builder, s: -1 | 1, z: number, bend = 0, lit = true): void {
  const m0 = B.mark();
  const x = s * X.railX;
  B.box(x - 0.6, x + 0.6, X.upstandY, X.upstandY + 0.9, z - 0.6, z + 0.6, 'steel', STEEL, 'xXzZY');
  const y0 = X.upstandY + 0.9; const y1 = 22;
  for (let i = 0; i < 8; i++) {
    const a0 = (2 * Math.PI * i) / 8; const a1 = (2 * Math.PI * (i + 1)) / 8; const am = (a0 + a1) / 2;
    B.planar([[x + Math.cos(a0) * 0.42, y0, z + Math.sin(a0) * 0.42], [x + Math.cos(a1) * 0.42, y0, z + Math.sin(a1) * 0.42], [x + Math.cos(a1) * 0.24, y1, z + Math.sin(a1) * 0.24], [x + Math.cos(a0) * 0.24, y1, z + Math.sin(a0) * 0.24]],
      [Math.cos(am), 0.01, Math.sin(am)], 'steel', 2, 1, [10, 30], [-5, 0]);
  }
  const xa = s * (X.road + 1.5);
  B.rod([x, y1 - 0.2, z], [xa, y1 + 0.6, z], 0.32, 'steel');
  const lo = Math.min(xa - s * 2.6, xa + s * 0.4); const hi = Math.max(xa - s * 2.6, xa + s * 0.4);
  B.box(lo, hi, y1 + 0.15, y1 + 0.75, z - 0.75, z + 0.75, 'steel', [0.8, 0.8, 0.8]);
  if (lit) B.poly([[lo + 0.15, y1 + 0.13, z - 0.6], [hi - 0.15, y1 + 0.13, z - 0.6], [hi - 0.15, y1 + 0.13, z + 0.6], [lo + 0.15, y1 + 0.13, z + 0.6]], [0, -1, 0], 'steel', [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 0.93, 0.8], 'lamp');
  if (bend !== 0) {
    // knocked over outward, away from the road, about the z axis through the plinth top: it leans over the river, never over the walkable deck
    const c = Math.cos(-bend * s); const sn = Math.sin(-bend * s);
    const px = x; const py = X.upstandY + 0.9;
    B.transformSince(m0, (p) => (p[1] <= py + 1e-6 ? p : [px + (p[0] - px) * c - (p[1] - py) * sn, py + (p[0] - px) * sn + (p[1] - py) * c, p[2]]), (n) => [n[0] * c - n[1] * sn, n[0] * sn + n[1] * c, n[2]]);
  }
}

/** A decal flat on the deck (soot or cracks), centred (x, z), `w` by `l`, turned `ang`; `y` is the surface it lies on. */
function decal(B: Builder, region: 'scorch' | 'crack', x: number, y: number, z: number, w: number, l: number, ang: number): void {
  const c = Math.cos(ang); const s = Math.sin(ang);
  const p = (a: number, b: number): V3 => [x + a * c - b * s, y + 0.03, z + a * s + b * c];
  B.poly([p(-w / 2, -l / 2), p(w / 2, -l / 2), p(w / 2, l / 2), p(-w / 2, l / 2)], [0, 1, 0], region, [[0, 0], [1, 0], [1, 1], [0, 1]], WHITE, 'cutout');
}

/** Soot and cracks of a damaged stretch, kept off the parapets; `n` decals. */
function scorches(B: Builder, z0: number, z1: number, n: number, key: string, big = false): void {
  for (let i = 0; i < n; i++) {
    const x = (hk(key, i * 5) - 0.5) * 2 * (X.road - 3);
    const z = z0 + 4 + hk(key, i * 5 + 1) * (z1 - z0 - 8);
    const s = (big && i === 0 ? 13 : 6) + hk(key, i * 5 + 2) * 5;
    decal(B, 'scorch', x, 0, z, s, s * (0.8 + 0.4 * hk(key, i * 5 + 3)), hk(key, i * 5 + 4) * Math.PI);
    if (i % 2 === 0) decal(B, 'crack', x + 2, 0.005, z - 3, 9, 4.5, hk(key, i * 5 + 6) * Math.PI);
  }
}

/** A crater blown in the road: a dark scorch, a ring of broken slab and rebar. Kept low (the walkable deck stays walkable). */
function crater(B: Builder, x: number, z: number, key: string): void {
  decal(B, 'scorch', x, 0, z, 15, 13, hk(key, 1) * Math.PI);
  decal(B, 'crack', x, 0.006, z, 14, 7, hk(key, 2) * Math.PI);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + hk(key, k) * 0.5; const r = 3.2 + hk(key, k + 20) * 1.6;
    B.chunk(x + Math.cos(a) * r, 0, z + Math.sin(a) * r, 0.9 + 0.6 * hk(key, k + 40), key, k + 60, 'road', [0.7, 0.7, 0.7]);
  }
  for (let k = 0; k < 5; k++) {
    const a = hk(key, k + 70) * Math.PI * 2;
    B.rod([x + Math.cos(a) * 1.5, 0.02, z + Math.sin(a) * 1.5], [x + Math.cos(a) * 2.6, 0.55, z + Math.sin(a) * 2.6], 0.1, 'steel', [0.5, 0.33, 0.24]);
  }
  // the hole itself: a dark pit read from above
  B.poly([[x - 1.8, 0.04, z - 1.6], [x + 1.6, 0.04, z - 1.9], [x + 2, 0.04, z + 1.5], [x - 1.5, 0.04, z + 1.8]], [0, 1, 0], 'grate', [[0.4, 0.4], [0.45, 0.4], [0.45, 0.45], [0.4, 0.45]], [0.15, 0.15, 0.15]);
}

/** One segment (z -25..25) in a state; `lamps` puts the lamp pair at its middle. */
function segment(state: KitDamage, lamps: boolean, key: string): KitPart[] {
  const B = new Builder();
  const k = (n: number): number => hk(key, n);
  if (state === 'broken') {
    // the span has dropped at mid-span: each half hangs from its support (the joint at z = -25 or 25) with its broken end in the river
    for (const end of [-1, 1] as const) {
      const m0 = B.mark();
      const za = end < 0 ? -25 : 1.2; const zb = end < 0 ? -1.2 : 25;
      deck(B, za, zb, { railGaps: [{ side: 1, z0: end < 0 ? -12 : 4, z1: end < 0 ? -2 : 13 }, { side: -1, z0: end < 0 ? -8 : 8, z1: end < 0 ? -1 : 20 }], spalls: [{ side: end < 0 ? 1 : -1, z0: end < 0 ? -9 : 5, z1: end < 0 ? -3 : 11 }], joints: false }, `${key}:${end}`);
      // the broken end: a ragged face across the section, rebar sticking out of it
      const zf = end < 0 ? zb : za;
      for (let i = 0; i < 12; i++) {
        const x0 = -X.half + (i * 2 * X.half) / 12; const x1 = x0 + (2 * X.half) / 12;
        const dz = (k(i + end * 40) - 0.5) * 2.4;
        B.planar([[x0, -X.depth + 0.6, zf + dz], [x1, -X.depth + 0.6, zf + dz], [x1, X.footpathY, zf + dz * 0.6], [x0, X.footpathY, zf + dz * 0.6]], [0, 0, end], 'old', 0, 1, [50, 50], [-30, -30], [0.62, 0.6, 0.57]);
      }
      for (let i = 0; i < 14; i++) {
        const x = -X.half + 2 + (i / 13) * (2 * X.half - 4);
        const y = -X.depth + 1 + k(i + 200 + end) * 3.5;
        B.rod([x, y, zf], [x + (k(i + 300) - 0.5) * 1.6, y + (k(i + 400) - 0.5) * 2.5, zf + end * (1.2 + 2.6 * k(i + 500))], 0.13, 'steel', [0.52, 0.35, 0.26]);
      }
      if (lamps) lamp(B, end < 0 ? 1 : -1, end < 0 ? -4 : 4, 1.1, false);
      scorches(B, za, zb, 2, `${key}:${end}:s`);
      // hinge at the support: rotate about the x axis through (y 0, z = support) so the free end drops about 13
      const hz = end < 0 ? -25 : 25;
      const th = Math.asin(13 / 24) * (end < 0 ? 1 : -1) + (k(end + 7) - 0.5) * 0.08;
      const c = Math.cos(th); const sn = Math.sin(th);
      const tilt = (k(end + 11) - 0.5) * 0.12;   // a little twist about the bridge's axis
      const ct = Math.cos(tilt); const st = Math.sin(tilt);
      B.transformSince(m0,
        (p) => { const y = p[1]; const z = p[2] - hz; const y2 = y * c - z * sn; const z2 = y * sn + z * c; return [p[0] * ct - y2 * st, p[0] * st + y2 * ct, z2 + hz]; },
        (n) => { const y2 = n[1] * c - n[2] * sn; const z2 = n[1] * sn + n[2] * c; return [n[0] * ct - y2 * st, n[0] * st + y2 * ct, z2]; });
    }
    // rubble in the river under the gap: some on the bed, some piled on the fallen halves so it breaks the water (the water is 2.75 below the deck)
    for (let i = 0; i < 10; i++) B.chunk((k(i + 600) - 0.5) * 44, -15 + k(i + 650) * 2.5, (k(i + 700) - 0.5) * 18, 2 + 3 * k(i + 750), key, i + 800, 'old', [0.7, 0.68, 0.65]);
    for (let i = 0; i < 7; i++) B.chunk((k(i + 900) - 0.5) * 40, -4.2 - k(i + 950), (k(i + 990) - 0.5) * 14, 2.5 + 2.5 * k(i + 1030), key, i + 1100, 'conc', [0.82, 0.8, 0.77]);
    return B.out();
  }
  const o: DeckOptions = { joints: true };
  if (state === 'damaged') {
    o.railGaps = [{ side: k(1) < 0.5 ? -1 : 1, z0: -10 + k(2) * 12, z1: -3 + k(2) * 12 }];
    o.breaches = [{ side: k(1) < 0.5 ? 1 : -1, z0: 9 + k(3) * 6, z1: 12 + k(3) * 6 }];
  } else if (state === 'reallyDamaged') {
    const s1 = k(1) < 0.5 ? -1 : 1;
    o.railGaps = [{ side: s1 === 1 ? -1 : 1, z0: -18 + k(2) * 8, z1: -8 + k(2) * 8 }, { side: s1, z0: 14, z1: 21 }];
    o.breaches = [{ side: s1, z0: -9 + k(3) * 8, z1: 1 + k(3) * 8 }];
    o.spalls = [{ side: s1, z0: -12 + k(3) * 8, z1: 4 + k(3) * 8 }, { side: s1 === 1 ? -1 : 1, z0: 6, z1: 15 }];
  }
  deck(B, -25, 25, o, key);
  if (lamps) {
    lamp(B, -1, 0, state === 'reallyDamaged' ? 0.6 : 0, state === 'pristine');
    lamp(B, 1, 0, 0, state !== 'reallyDamaged' && state !== 'damaged' ? true : state === 'damaged');
  }
  if (state === 'damaged') scorches(B, -25, 25, 3, `${key}:s`);
  if (state === 'reallyDamaged') { scorches(B, -25, 25, 4, `${key}:s`, true); crater(B, (k(9) - 0.5) * 14, (k(10) - 0.5) * 22, `${key}:c`); }
  return B.out();
}

/** AbutmentFrom (z -12.5..12.5, the bank face at -12.5): the deck, end pillars (or the towers), the bearing block down into the bank and wing walls flared into it. */
function abutment(state: KitDamage, towers: boolean, key: string, riverJoint: boolean): KitPart[] {
  const B = new Builder();
  const damaged = state !== 'pristine';
  deck(B, -12.5, 12.5, {
    railFrom: -9.5,
    ...(state === 'reallyDamaged' || state === 'broken' ? { railGaps: [{ side: 1 as const, z0: 2, z1: 9 }], spalls: [{ side: -1 as const, z0: 3, z1: 11 }] } : {}),
  }, key);
  // the end pillars at the bank end, inside the parapet line
  for (const s of [-1, 1] as const) {
    const [x0, x1] = [Math.min(s * 26.4, s * 29.6), Math.max(s * 26.4, s * 29.6)];
    B.box(x0, x1, X.footpathY, 9.2, -12.5, -9.5, 'conc', CONC, 'xXzZ');
    B.box(x0 - 0.2, x1 + 0.2, 9.2, 9.8, -12.7, -9.3, 'conc', [1.05, 1.05, 1.03], 'xXzZY');
  }
  // the bank face of the deck and the block under it to the bearing shelf; the shelf faces the river at z = 10
  B.planar([[-X.half, -X.depth, -12.5], [X.half, -X.depth, -12.5], [X.half, 1.0, -12.5], [-X.half, 1.0, -12.5]], [0, 0, -1], 'conc', 0, 1, [50, 50], [-30, -30], [0.85, 0.85, 0.84]);
  B.box(-X.half + 0.5, X.half - 0.5, -24, -X.depth, -12.5, 10, 'old', [0.95, 0.95, 0.94], 'xXZ');
  B.box(-X.half + 0.5, X.half - 0.5, -X.depth - 1.2, -X.depth, 10, 11.2, 'old', [0.8, 0.8, 0.8], 'yYZ');
  // wing walls: from the river face's corners (x 30, z 10) flared back to x 36 at the bank end, the top sinking from the cornice to 9 below; a coping on top
  for (const s of [-1, 1] as const) {
    const pa: [number, number] = [s * 30.2, 10]; const pb: [number, number] = [s * 36, -12.5];
    const t = 1.6; const ya = 1.0; const yb = -9; const ybot = -24;
    const dx = pb[0] - pa[0]; const dz = pb[1] - pa[1]; const l = Math.hypot(dx, dz);
    let nx = dz / l; let nz = -dx / l; if (nx * s < 0) { nx = -nx; nz = -nz; }
    for (const [off, sg] of [[0, -1], [t, 1]] as const) {
      const qa: V3 = [pa[0] + nx * off, 0, pa[1] + nz * off]; const qb: V3 = [pb[0] + nx * off, 0, pb[1] + nz * off];
      B.poly([[qa[0], ybot, qa[2]], [qb[0], ybot, qb[2]], [qb[0], yb, qb[2]], [qa[0], ya, qa[2]]], [nx * sg, 0, nz * sg], 'old', [[0, 0], [l / 50, 0], [l / 50, (yb + 30) / 50], [0, (ya + 30) / 50]], [0.95, 0.95, 0.94]);
    }
    const qa2: V3 = [pa[0] + nx * t, 0, pa[1] + nz * t]; const qb2: V3 = [pb[0] + nx * t, 0, pb[1] + nz * t];
    const up: V3 = [-(yb - ya) * nx * 0, 1, 0];
    B.poly([[pa[0] - nx * 0.2, ya + 0.3, pa[1] - nz * 0.2], [pb[0] - nx * 0.2, yb + 0.3, pb[1] - nz * 0.2], [qb2[0] + nx * 0.2, yb + 0.3, qb2[2] + nz * 0.2], [qa2[0] + nx * 0.2, ya + 0.3, qa2[2] + nz * 0.2]], up, 'conc', [[0, 0], [l / 50, 0], [l / 50, 0.05], [0, 0.05]], [1.02, 1.02, 1]);
    B.poly([[pa[0], ybot, pa[1]], [qa2[0], ybot, qa2[2]], [qa2[0], ya, qa2[2]], [pa[0], ya, pa[1]]], [0, 0, 1], 'old', [[0, 0], [0.04, 0], [0.04, (ya + 30) / 50], [0, (ya + 30) / 50]], [0.9, 0.9, 0.9]);
  }
  if (towers) for (const s of [-1, 1] as const) tower(B, s, -12.5, state);
  // the joint against the last segment (this piece is mirrored into AbutmentTo)
  if (riverJoint) deckJoint(B, 12.5 - 0.3);
  if (damaged) scorches(B, -10, 12.5, state === 'damaged' ? 1 : 2, `${key}:s`);
  return B.out();
}

/** A bridge tower (`u2050.bridge.SpanTowers`) on side `s` at the end line `z`: a square concrete pylon on the wing wall's end, steel bands, a steel cap and an amber beacon. */
function tower(B: Builder, s: -1 | 1, z: number, state: KitDamage): void {
  const cx = s * (X.half + KIT_TOWER_RADIUS); const r = KIT_TOWER_RADIUS - 0.3; const top = KIT_TOWER_HEIGHT - 2.2;
  const soot: RGB = state === 'pristine' ? WHITE : state === 'damaged' ? [0.82, 0.8, 0.78] : [0.62, 0.6, 0.58];
  // a slight batter: the pylon narrows from its foot to its cap
  const pr = (y: number): number => r - 0.5 * ((y + 10) / (top + 10));
  const ring = (y: number): V3[] => [[cx - pr(y), y, z - pr(y)], [cx + pr(y), y, z - pr(y)], [cx + pr(y), y, z + pr(y)], [cx - pr(y), y, z + pr(y)]];
  B.solid([...ring(-10), ...ring(top)], 'conc', soot);
  // recessed vertical slots on each face, steel bands near the top and the base
  for (const y of [1.4, top - 3.2]) B.box(cx - pr(y) - 0.15, cx + pr(y) + 0.15, y, y + 0.8, z - pr(y) - 0.15, z + pr(y) + 0.15, 'steel', STEEL, 'xXzZY');
  B.box(cx - r - 0.2, cx + r + 0.2, top, top + 1.2, z - r - 0.2, z + r + 0.2, 'steel', [0.85, 0.85, 0.85], 'xXzZYy');
  B.box(cx - 0.9, cx + 0.9, top + 1.2, top + 2.0, z - 0.9, z + 0.9, 'steel', STEEL, 'xXzZ');
  if (state !== 'broken') B.box(cx - 0.75, cx + 0.75, top + 2.0, top + 2.2, z - 0.75, z + 0.75, 'steel', [1, 0.62, 0.18], 'Y', 50);
  if (state !== 'broken') {
    const y = top + 2.0;
    for (const [n, pts] of [[[1, 0, 0], [[cx + 0.9, y - 0.7, z - 0.6], [cx + 0.9, y - 0.7, z + 0.6], [cx + 0.9, y - 0.1, z + 0.6], [cx + 0.9, y - 0.1, z - 0.6]]], [[-1, 0, 0], [[cx - 0.9, y - 0.7, z - 0.6], [cx - 0.9, y - 0.7, z + 0.6], [cx - 0.9, y - 0.1, z + 0.6], [cx - 0.9, y - 0.1, z - 0.6]]], [[0, 0, 1], [[cx - 0.6, y - 0.7, z + 0.9], [cx + 0.6, y - 0.7, z + 0.9], [cx + 0.6, y - 0.1, z + 0.9], [cx - 0.6, y - 0.1, z + 0.9]]], [[0, 0, -1], [[cx - 0.6, y - 0.7, z - 0.9], [cx + 0.6, y - 0.7, z - 0.9], [cx + 0.6, y - 0.1, z - 0.9], [cx - 0.6, y - 0.1, z - 0.9]]]] as const) {
      B.poly(pts as unknown as V3[], n as unknown as V3, 'steel', [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 0.62, 0.16], 'lamp');
    }
  }
}

/** A pier under a segment joint (z = 0): a wall pier with rounded noses up- and downstream (along x, the river's flow), a hammerhead cap under the girder. */
function pier(state: KitDamage, key: string): KitPart[] {
  const B = new Builder();
  const soot: RGB = state === 'broken' ? [0.78, 0.76, 0.74] : WHITE;
  const capY0 = -X.depth - 3.4; const capY1 = -X.depth;
  // the cap: wide under the girder, its ends chamfered
  B.solid([[-21, capY1, -2.6], [21, capY1, -2.6], [21, capY1, 2.6], [-21, capY1, 2.6], [-12, capY0, -2.6], [12, capY0, -2.6], [12, capY0, 2.6], [-12, capY0, 2.6]] as V3[], 'conc', soot);
  // bearings
  for (const x of [-16, -6, 6, 16]) B.box(x - 1, x + 1, capY1 - 0.01, capY1 + 0.01, -1.2, 1.2, 'steel', STEEL, 'y');
  // the shaft: a straight middle and two half-round noses, 8 facets each
  const w = 9; const t = 2.3; const y0 = -KIT_PIER_DEPTH; const y1 = capY0;
  B.planar([[-w, y0, t], [w, y0, t], [w, y1, t], [-w, y1, t]], [0, 0, 1], 'old', 0, 1, [50, 50], [-25, -30], soot);
  B.planar([[-w, y0, -t], [w, y0, -t], [w, y1, -t], [-w, y1, -t]], [0, 0, -1], 'old', 0, 1, [50, 50], [-25, -30], soot);
  for (const s of [-1, 1] as const) {
    for (let i = 0; i < 8; i++) {
      const a0 = -Math.PI / 2 + (Math.PI * i) / 8; const a1 = -Math.PI / 2 + (Math.PI * (i + 1)) / 8; const am = (a0 + a1) / 2;
      const p = (a: number, y: number): V3 => [s * (w + Math.cos(a) * t), y, Math.sin(a) * t];
      B.poly([p(a0, y0), p(a1, y0), p(a1, y1), p(a0, y1)], [s * Math.cos(am), 0, Math.sin(am)], 'old', [[(i / 8) * 0.1, (y0 + 30) / 50], [((i + 1) / 8) * 0.1, (y0 + 30) / 50], [((i + 1) / 8) * 0.1, (y1 + 30) / 50], [(i / 8) * 0.1, (y1 + 30) / 50]], soot);
    }
  }
  if (state === 'reallyDamaged' || state === 'broken') for (let i = 0; i < 3; i++) B.chunk((hk(key, i) - 0.5) * 30, capY1 + 0.02, (hk(key, i + 5) - 0.5) * 3, 0.9, key, i + 9, 'conc', soot);
  return B.out();
}

/** Mirrors a piece end for end (z to -z): AbutmentTo from AbutmentFrom. */
function mirrorZ(parts: readonly KitPart[]): KitPart[] {
  return parts.map((p) => {
    const positions = p.positions.map((v, i) => (i % 3 === 2 ? -v : v));
    const normals = p.normals.map((v, i) => (i % 3 === 2 ? -v : v));
    const indices: number[] = [];
    for (let i = 0; i + 2 < p.indices.length; i += 3) indices.push(p.indices[i] as number, p.indices[i + 2] as number, p.indices[i + 1] as number);
    return { surface: p.surface, positions, normals, uvs: [...p.uvs], colors: [...p.colors], indices };
  });
}

/** The whole kit of a template in a damage state: `towers` for `u2050.bridge.SpanTowers`. Deterministic. */
export function bridgeKitGeometry(state: KitDamage, towers: boolean): KitGeometry {
  const from = abutment(state, towers, `from:${state}`, false);
  const to = mirrorZ(abutment(state, towers, `to:${state}`, true));
  return { from, to, segments: [segment(state, false, `seg0:${state}`), segment(state, true, `seg1:${state}`)], pier: pier(state, `pier:${state}`) };
}

/** Triangles of a list of parts. */
export const kitTriangles = (parts: readonly KitPart[]): number => parts.reduce((n, p) => n + p.indices.length / 3, 0);
