// The look of a structure being built, with no Babylon in it. Zero Hour draws a building going up with the art's own construction pictures (AWAITING_CONSTRUCTION,
// PARTIALLY_CONSTRUCTED, ACTIVELY_BEING_CONSTRUCTED, which the model carries as scaffold sub-objects) and lowers the finished model by `-h + h * percent / 100`
// (W3DModelDraw.cpp:2023-2035, `adjustHeightByConstructionPercent`). Art with no such pictures (the 2050 release has none) gets a site of our own: a foundation slab with a hazard rim,
// scaffolding built from the footprint, the model revealed under the scaffold in stages by a height clip, dust and sparks at the reveal line and a flash when it is finished.
// This file is the geometry and the timing; `siteLook.ts` puts it on screen.

/** The construction pictures an art can carry. When a part has a state for one of them the art draws its own construction and the site look stands down. */
export const CONSTRUCTION_STATES = ['awaitingConstruction', 'partiallyConstructed', 'activelyBeingConstructed'] as const;

/** Whether any state of any part asks for a construction condition. */
export function hasConstructionArt(parts: readonly { states: readonly { conditions: readonly (readonly string[])[] }[] }[]): boolean {
  for (const p of parts) for (const s of p.states) for (const alt of s.conditions) for (const c of alt) if ((CONSTRUCTION_STATES as readonly string[]).includes(c)) return true;
  return false;
}

/** The model shows in this many stages: it climbs for the first part of each, then holds while the crew works the next floor. */
export const SITE_STAGES = 6;
const CLIMB_SHARE = 0.55;

/** Fraction of the model's height revealed at a build percent (0..100). 0 at 0, 1 at 100, rising in `SITE_STAGES` smoothed steps. */
export function revealFraction(percent: number): number {
  const p = Math.max(0, Math.min(1, percent / 100));
  const s = p * SITE_STAGES;
  const i = Math.min(SITE_STAGES - 1, Math.floor(s));
  const f = s - i;
  const climb = Math.max(0, Math.min(1, f / CLIMB_SHARE));
  const e = climb * climb * (3 - 2 * climb);
  return (i + e) / SITE_STAGES;
}

/** The scaffold stays up until here; above it the building stands finished and the scaffold comes down when the build ends. */
export const SCAFFOLD_UNTIL = 90;

/** A box of the site: an axis-aligned one, or a beam between two points (a brace). Coordinates are in the footprint's frame: x along the major axis, z along the minor, y up. */
export type SiteBox =
  | { kind: 'box'; min: [number, number, number]; max: [number, number, number]; color: [number, number, number] }
  | { kind: 'beam'; a: [number, number, number]; b: [number, number, number]; t: number; color: [number, number, number] };

export interface Footprint { halfX: number; halfZ: number; round: boolean }

export const STEEL: [number, number, number] = [0.5, 0.54, 0.6];
export const RAIL: [number, number, number] = [0.92, 0.66, 0.16];
export const DECK: [number, number, number] = [0.46, 0.45, 0.42];
export const CONCRETE: [number, number, number] = [0.2, 0.21, 0.22];
export const HAZARD_YELLOW: [number, number, number] = [0.95, 0.75, 0.1];
export const HAZARD_BLACK: [number, number, number] = [0.07, 0.07, 0.08];

/** Distance between scaffold posts along a side. */
export const POST_SPACING = 24;
/** Hard cap on boxes in one scaffold, so a huge footprint cannot ask for an unbounded mesh. */
export const MAX_SCAFFOLD_BOXES = 1800;

/** Height of one scaffold level: a sixth of the building, within a fixed range, so a tower and a shed both read as scaffolded. */
export function levelHeight(height: number): number {
  return Math.max(8, Math.min(18, height / 6));
}

/** How far the scaffold stands outside the footprint. */
export function scaffoldPad(fp: Footprint): number {
  return Math.max(2.5, 0.06 * Math.min(fp.halfX, fp.halfZ));
}

/** The points a perimeter of the footprint (grown by `pad`) is walked at, spaced no more than `spacing` apart, as [x, z, nextX, nextZ] runs. A round footprint is a polygon. */
export function perimeter(fp: Footprint, pad: number, spacing = POST_SPACING): [number, number][] {
  const hx = fp.halfX + pad;
  const hz = fp.halfZ + pad;
  const pts: [number, number][] = [];
  if (fp.round) {
    const n = Math.max(8, Math.ceil((2 * Math.PI * Math.max(hx, hz)) / spacing));
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push([Math.cos(a) * hx, Math.sin(a) * hz]); }
    return pts;
  }
  const corners: [number, number][] = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
  for (let c = 0; c < 4; c++) {
    const [x0, z0] = corners[c] as [number, number];
    const [x1, z1] = corners[(c + 1) % 4] as [number, number];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.ceil(len / spacing));
    for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n]);
  }
  return pts;
}

/**
 * The scaffold of a footprint up to `height`: posts at the corners and every `POST_SPACING`, a rail round the outside at every level, a diagonal brace in each bay of every
 * level (alternating direction) and a walkway deck at every second level. Our own design; the same function serves a 20-unit shed and a 200-unit factory.
 */
export function scaffoldBoxes(fp: Footprint, height: number): SiteBox[] {
  const pad = scaffoldPad(fp);
  const pts = perimeter(fp, pad);
  const level = levelHeight(height);
  const levels = Math.max(1, Math.ceil(height / level));
  const thick = Math.max(0.9, Math.min(1.7, 0.012 * Math.min(fp.halfX, fp.halfZ) * 2));
  const out: SiteBox[] = [];
  const top = levels * level;
  const n = pts.length;
  for (const [x, z] of pts) out.push({ kind: 'box', min: [x - thick / 2, 0, z - thick / 2], max: [x + thick / 2, top, z + thick / 2], color: STEEL });
  for (let k = 1; k <= levels; k++) {
    const y = k * level;
    for (let i = 0; i < n && out.length < MAX_SCAFFOLD_BOXES; i++) {
      const [x0, z0] = pts[i] as [number, number];
      const [x1, z1] = pts[(i + 1) % n] as [number, number];
      const r = thick * 0.45;
      out.push({ kind: 'beam', a: [x0, y, z0], b: [x1, y, z1], t: r * 2, color: RAIL });
      const lo = (k - 1) * level;
      const flip = (i + k) % 2 === 0;
      out.push({ kind: 'beam', a: [flip ? x0 : x1, lo, flip ? z0 : z1], b: [flip ? x1 : x0, y, flip ? z1 : z0], t: r * 1.3, color: STEEL });
      if (k % 2 === 0) {
        // a walkway plank ring: a flat strip along the rail, pushed outward
        const mx = (x0 + x1) / 2;
        const mz = (z0 + z1) / 2;
        const len = Math.hypot(x1 - x0, z1 - z0);
        const nx = len === 0 ? 0 : (z1 - z0) / len;
        const nz = len === 0 ? 0 : -(x1 - x0) / len;
        const out1: [number, number] = [mx + (nx * 1.8), mz + (nz * 1.8)];
        const dir = [(x1 - x0) / (len || 1), (z1 - z0) / (len || 1)];
        out.push({ kind: 'beam', a: [out1[0] - dir[0]! * len / 2, y - 0.3, out1[1] - dir[1]! * len / 2], b: [out1[0] + dir[0]! * len / 2, y - 0.3, out1[1] + dir[1]! * len / 2], t: 3.2, color: DECK });
      }
    }
  }
  return out;
}

/** The foundation: a low slab a little wider than the footprint with a hazard rim of alternating stripes round its edge. */
export function slabBoxes(fp: Footprint): SiteBox[] {
  const pad = scaffoldPad(fp) + 1.5;
  const hx = fp.halfX + pad;
  const hz = fp.halfZ + pad;
  const out: SiteBox[] = [{ kind: 'box', min: [-hx, 0, -hz], max: [hx, 1.1, hz], color: CONCRETE }];
  const rim = 2.2;
  const stripe = 6;
  const run = (len: number, at: (s: number, e: number) => SiteBox, base: number): void => {
    const n = Math.max(1, Math.round(len / stripe));
    for (let i = 0; i < n && out.length < 400 + base; i++) out.push({ ...at((len * i) / n, (len * (i + 1)) / n), color: i % 2 === 0 ? HAZARD_YELLOW : HAZARD_BLACK } as SiteBox);
  };
  const b = out.length;
  run(hx * 2, (s, e) => ({ kind: 'box', min: [-hx + s, 1.1, -hz], max: [-hx + e, 1.5, -hz + rim], color: HAZARD_YELLOW }), b);
  run(hx * 2, (s, e) => ({ kind: 'box', min: [-hx + s, 1.1, hz - rim], max: [-hx + e, 1.5, hz], color: HAZARD_YELLOW }), b);
  run(hz * 2, (s, e) => ({ kind: 'box', min: [-hx, 1.1, -hz + s], max: [-hx + rim, 1.5, -hz + e], color: HAZARD_YELLOW }), b);
  run(hz * 2, (s, e) => ({ kind: 'box', min: [hx - rim, 1.1, -hz + s], max: [hx, 1.5, -hz + e], color: HAZARD_YELLOW }), b);
  return out;
}

/**
 * The working deck at the reveal line: a thin walkway frame round the edge of the cut with two narrow cross planks, so the model below shows through the open middle. A
 * full-footprint slab here read as a flat opaque lid over the scaffold from the game's high camera (2050 audit re-run: the building barely showed until it popped in at 100 percent).
 */
export function deckBoxes(fp: Footprint): SiteBox[] {
  const w = Math.max(2, Math.min(5, 0.06 * Math.min(fp.halfX, fp.halfZ)));
  const t = 0.8;
  const { halfX: hx, halfZ: hz } = fp;
  const out: SiteBox[] = [
    { kind: 'box', min: [-hx, -t / 2, -hz], max: [hx, t / 2, -hz + w], color: DECK },
    { kind: 'box', min: [-hx, -t / 2, hz - w], max: [hx, t / 2, hz], color: DECK },
    { kind: 'box', min: [-hx, -t / 2, -hz + w], max: [-hx + w, t / 2, hz - w], color: DECK },
    { kind: 'box', min: [hx - w, -t / 2, -hz + w], max: [hx, t / 2, hz - w], color: DECK },
  ];
  const c = Math.min(1.5, w * 0.5);
  out.push({ kind: 'box', min: [-hx + w, -t / 2, -c / 2], max: [hx - w, t / 2, c / 2], color: DECK });
  out.push({ kind: 'box', min: [-c / 2, -t / 2, -hz + w], max: [c / 2, t / 2, hz - w], color: DECK });
  return out;
}

/** The share of the footprint's area, seen from above, that the deck covers; the lid this replaced was 1. */
export function deckCoverage(fp: Footprint): number {
  const boxes = deckBoxes(fp);
  const n = 64;
  let hit = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = -fp.halfX + ((i + 0.5) / n) * 2 * fp.halfX;
      const z = -fp.halfZ + ((j + 0.5) / n) * 2 * fp.halfZ;
      if (boxes.some((b) => b.kind === 'box' && x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2])) hit++;
    }
  }
  return hit / (n * n);
}

export interface MeshData { positions: number[]; normals: number[]; indices: number[]; colors: number[] }

/** Expands boxes into flat-shaded mesh data (one vertex set per face, so each face has its own normal). */
export function boxesToMesh(boxes: readonly SiteBox[]): MeshData {
  const m: MeshData = { positions: [], normals: [], indices: [], colors: [] };
  const face = (p: [number, number, number][], n: [number, number, number], c: [number, number, number]): void => {
    const base = m.positions.length / 3;
    for (const v of p) { m.positions.push(v[0], v[1], v[2]); m.normals.push(n[0], n[1], n[2]); m.colors.push(c[0], c[1], c[2], 1); }
    m.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  for (const b of boxes) {
    let c: [number, number, number][];
    if (b.kind === 'box') {
      const [x0, y0, z0] = b.min; const [x1, y1, z1] = b.max;
      c = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
    } else {
      // a beam: a square section of side `t` swept from a to b, the section's frame built from the beam's direction and the up axis
      const d: [number, number, number] = [b.b[0] - b.a[0], b.b[1] - b.a[1], b.b[2] - b.a[2]];
      const len = Math.hypot(d[0], d[1], d[2]) || 1;
      const u: [number, number, number] = [d[0] / len, d[1] / len, d[2] / len];
      const ref: [number, number, number] = Math.abs(u[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
      const cross = (p: number[], q: number[]): [number, number, number] => [p[1]! * q[2]! - p[2]! * q[1]!, p[2]! * q[0]! - p[0]! * q[2]!, p[0]! * q[1]! - p[1]! * q[0]!];
      let s = cross(u, ref); const sl = Math.hypot(s[0], s[1], s[2]) || 1; s = [s[0] / sl, s[1] / sl, s[2] / sl];
      const w = cross(s, u); // (s, w) turns the same way as an axis-aligned box's (x, z), so the faces below wind outward for both
      const h = b.t / 2;
      const corner = (o: [number, number, number], i: number, j: number): [number, number, number] => [o[0] + s[0] * h * i + w[0] * h * j, o[1] + s[1] * h * i + w[1] * h * j, o[2] + s[2] * h * i + w[2] * h * j];
      c = [corner(b.a, -1, -1), corner(b.a, 1, -1), corner(b.a, 1, 1), corner(b.a, -1, 1), corner(b.b, -1, -1), corner(b.b, 1, -1), corner(b.b, 1, 1), corner(b.b, -1, 1)];
    }
    const col = b.color;
    const v = (i: number): [number, number, number] => c[i] as [number, number, number];
    const nrm = (a: number, b2: number, d: number): [number, number, number] => {
      const p = v(a); const q = v(b2); const r = v(d);
      const e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]; const e2 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const nn = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
      const l = Math.hypot(nn[0]!, nn[1]!, nn[2]!) || 1;
      return [nn[0]! / l, nn[1]! / l, nn[2]! / l];
    };
    // six faces, wound so the normal points out for the axis-aligned box (a beam's frame is right-handed, so it matches)
    const faces: [number, number, number, number][] = [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [3, 2, 6, 7], [0, 3, 7, 4], [1, 5, 6, 2]];
    for (const [a, b2, d, e] of faces) face([v(a), v(b2), v(d), v(e)], nrm(a, b2, d), col);
  }
  return m;
}

/** A point on the reveal line's perimeter for dust and sparks: `u` in 0..1 walks round the footprint's edge. */
export function edgePoint(fp: Footprint, u: number): [number, number] {
  if (fp.round) { const a = u * Math.PI * 2; return [Math.cos(a) * fp.halfX, Math.sin(a) * fp.halfZ]; }
  const per = 4 * (fp.halfX + fp.halfZ);
  let d = (((u % 1) + 1) % 1) * per;
  const sides: [number, number, number, number][] = [[-fp.halfX, -fp.halfZ, fp.halfX, -fp.halfZ], [fp.halfX, -fp.halfZ, fp.halfX, fp.halfZ], [fp.halfX, fp.halfZ, -fp.halfX, fp.halfZ], [-fp.halfX, fp.halfZ, -fp.halfX, -fp.halfZ]];
  for (const [x0, z0, x1, z1] of sides) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (d <= len) return [x0 + ((x1 - x0) * d) / len, z0 + ((z1 - z0) * d) / len];
    d -= len;
  }
  return [-fp.halfX, -fp.halfZ];
}

/** Dust puffs per second while a site is worked: grows with the length of its edge, capped. */
export function siteDustRate(fp: Footprint): number {
  return Math.min(14, 3 + (4 * (fp.halfX + fp.halfZ)) / 40);
}
