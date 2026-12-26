// Stage 1, the symmetry group G of a map (docs/plans/maps-2050.md 4.3, 4.2 `symmetry`). Every geometric item of the generator is made once for the representative of its orbit and
// copied by the elements of G, so fairness is exact by construction where the group maps the sample grid onto itself (rotations by 180 and 90 degrees, the four mirrors) and
// measured where it does not (rotations by 120, 72, 60 and 360/7 degrees: the design pass is recorded in docs/components/map-generator.md, "3, 5, 6 and 7 players").
//
// Coordinates here are world units with the playable square [0, w] x [0, h]; transforms act on (u, v) = position - centre. Only IEEE basic arithmetic and `dmath` are used, so
// every engine writes the same elements and the same canonical points.

import { dmath } from '@threat-command/sim';
import type { PtV0 } from '@threat-command/packs';

/** One element of G: (u, v) -> (a u + b v, c u + d v), with how it turns a heading (radians). */
export interface SymElem {
  readonly a: number; readonly b: number; readonly c: number; readonly d: number;
  readonly mirror: boolean;
  /** Rotation about the centre (radians) for a rotation; the angle of the mirror line for a mirror. */
  readonly angle: number;
}

export type GroupName = 'none' | 'c2' | 'c3' | 'c4' | 'c5' | 'c6' | 'c7' | 'd4' | 'mx' | 'my' | 'md' | 'mxy';

export interface SymGroup {
  readonly name: GroupName;
  readonly order: number;
  /** True when every element maps the sample grid onto itself (so a copy is exact, not an interpolation). */
  readonly exact: boolean;
  readonly cx: number;
  readonly cy: number;
  /** Elements, the identity first. */
  readonly elems: readonly SymElem[];
  /** Number of rotations in G (1 for a pure mirror) and the angle of one mirror line (null without mirrors): the data an invariant curve needs. */
  readonly fold: number;
  readonly mirrorAxis: number | null;
  /** The fundamental domain's representative of a point. */
  canon(p: Readonly<PtV0>): PtV0;
  /** The image of a point under element `k`. */
  apply(k: number, p: Readonly<PtV0>): PtV0;
  /** A heading (radians) after element `k`. */
  heading(k: number, h: number): number;
}

const I: SymElem = { a: 1, b: 0, c: 0, d: 1, mirror: false, angle: 0 };

function cyclic(n: number): SymElem[] {
  const out: SymElem[] = [];
  for (let k = 0; k < n; k++) {
    let cs: number;
    let sn: number;
    // exact values where the rotation maps the sample grid onto itself; dmath elsewhere
    if (k === 0) { cs = 1; sn = 0; }
    else if (n === 2) { cs = -1; sn = 0; }
    else if (n === 4) { cs = k === 2 ? -1 : 0; sn = k === 1 ? 1 : k === 3 ? -1 : 0; }
    else { const phi = (k * dmath.TWO_PI) / n; cs = dmath.cos(phi); sn = dmath.sin(phi); }
    out.push({ a: cs, b: -sn, c: sn, d: cs, mirror: false, angle: k === 0 ? 0 : (k * dmath.TWO_PI) / n });
  }
  return out;
}

const MX: SymElem = { a: -1, b: 0, c: 0, d: 1, mirror: true, angle: dmath.HALF_PI };
const MY: SymElem = { a: 1, b: 0, c: 0, d: -1, mirror: true, angle: 0 };
const MD: SymElem = { a: 0, b: 1, c: 1, d: 0, mirror: true, angle: dmath.PI / 4 };
const MA: SymElem = { a: 0, b: -1, c: -1, d: 0, mirror: true, angle: (3 * dmath.PI) / 4 };
const R180: SymElem = { a: -1, b: 0, c: 0, d: -1, mirror: false, angle: dmath.PI };

function elementsOf(name: GroupName): SymElem[] {
  switch (name) {
    case 'none': return [I];
    case 'c2': return cyclic(2);
    case 'c3': return cyclic(3);
    case 'c4': return cyclic(4);
    case 'c5': return cyclic(5);
    case 'c6': return cyclic(6);
    case 'c7': return cyclic(7);
    case 'd4': return [...cyclic(4), MY, MX, MD, MA];
    case 'mx': return [I, MX];
    case 'my': return [I, MY];
    case 'md': return [I, MD];
    case 'mxy': return [I, MX, MY, R180];
  }
}

const EXACT: ReadonlySet<GroupName> = new Set<GroupName>(['none', 'c2', 'c4', 'd4', 'mx', 'my', 'md', 'mxy']);

/** Reduces (u, v) into the group's fundamental domain. */
function canonUV(name: GroupName, elems: readonly SymElem[], u: number, v: number): [number, number] {
  switch (name) {
    case 'none': return [u, v];
    case 'mx': return [Math.abs(u), v];
    case 'my': return [u, Math.abs(v)];
    case 'md': return v > u ? [v, u] : [u, v];
    case 'mxy': return [Math.abs(u), Math.abs(v)];
    case 'd4': { const x = Math.abs(u); const y = Math.abs(v); return y > x ? [y, x] : [x, y]; }
    case 'c2': return v < 0 || (v === 0 && u < 0) ? [-u, -v] : [u, v];
    case 'c4': {
      let x = u;
      let y = v;
      for (let i = 0; i < 4 && !(x > 0 && y >= 0) && !(x === 0 && y === 0); i++) { const t = x; x = -y; y = t; }
      return [x, y];
    }
    default: {
      const n = elems.length;
      let th = dmath.atan2(v, u);
      if (th < 0) th += dmath.TWO_PI;
      let sector = Math.floor((th * n) / dmath.TWO_PI);
      if (sector >= n) sector = n - 1;
      const e = elems[(n - sector) % n] as SymElem;
      return [e.a * u + e.b * v, e.c * u + e.d * v];
    }
  }
}

export function makeGroup(name: GroupName, w: number, h: number): SymGroup {
  const elems = elementsOf(name);
  const cx = w / 2;
  const cy = h / 2;
  const rots = elems.filter((e) => !e.mirror).length;
  const mirror = elems.find((e) => e.mirror);
  return {
    name, order: elems.length, exact: EXACT.has(name), cx, cy, elems, fold: rots, mirrorAxis: mirror === undefined ? null : mirror.angle,
    canon(p) { const [u, v] = canonUV(name, elems, p[0] - cx, p[1] - cy); return [cx + u, cy + v]; },
    apply(k, p) {
      const e = elems[k] as SymElem;
      const u = p[0] - cx;
      const v = p[1] - cy;
      return [cx + e.a * u + e.b * v, cy + e.c * u + e.d * v];
    },
    heading(k, hd) { const e = elems[k] as SymElem; return e.mirror ? 2 * e.angle - hd : hd + e.angle; },
  };
}

export interface SymmetrySpec { symmetry: string; players: number }

export const SYMMETRIES = ['auto', 'rotate', 'mirror-x', 'mirror-y', 'mirror-diag', 'mirror-xy', 'none'] as const;

/** The group a (symmetry, players) pair names, or an Error that says which combinations exist. */
export function groupNameOf(symmetry: string, players: number): GroupName {
  if (!Number.isInteger(players) || players < 2 || players > 8) throw new Error(`players must be an integer 2..8 (got ${players})`);
  if (symmetry === 'none') return 'none';
  if (symmetry === 'auto' || symmetry === 'rotate') {
    // 8 players: a 90 degree rotation with two starts per quadrant, mirror images of each other across the quadrant's diagonal (the dihedral group of the square), so all eight
    // starts are equivalent and every rotation is exact
    if (players === 8) return 'd4';
    return (`c${players}`) as GroupName;
  }
  if (symmetry === 'mirror-x' || symmetry === 'mirror-y' || symmetry === 'mirror-diag') {
    if (players !== 2) throw new Error(`symmetry ${symmetry} builds 2-player maps (a start and its mirror image); for ${players} players use rotate, mirror-xy (2 or 4) or none (Wild)`);
    return symmetry === 'mirror-x' ? 'mx' : symmetry === 'mirror-y' ? 'my' : 'md';
  }
  if (symmetry === 'mirror-xy') {
    if (players !== 2 && players !== 4) throw new Error(`symmetry mirror-xy builds 2 or 4 players (got ${players}); for more use rotate or none (Wild)`);
    return 'mxy';
  }
  throw new Error(`unknown symmetry "${symmetry}" (${SYMMETRIES.join(', ')})`);
}

export function groupOf(symmetry: string, players: number, w: number, h: number): SymGroup {
  return makeGroup(groupNameOf(symmetry, players), w, h);
}

/** The element of `g` and the index it sends point `p` to: the index in `pts` of the nearest point to the image, within `tol` (else -1). */
export function imageIndex(g: SymGroup, k: number, p: Readonly<PtV0>, pts: readonly PtV0[], tol = 3): number {
  const q = g.apply(k, p);
  let best = -1;
  let bd = tol * tol;
  for (let i = 0; i < pts.length; i++) {
    const r = pts[i] as PtV0;
    const d = (r[0] - q[0]) * (r[0] - q[0]) + (r[1] - q[1]) * (r[1] - q[1]);
    if (d <= bd) { bd = d; best = i; }
  }
  return best;
}

/** The distinct images of a point under G (the orbit), in element order, with the element that made each. */
export function orbitOf(g: SymGroup, p: Readonly<PtV0>, snap: (q: PtV0) => PtV0 = (q) => q): { p: PtV0; k: number }[] {
  const out: { p: PtV0; k: number }[] = [];
  for (let k = 0; k < g.order; k++) {
    const q = snap(g.apply(k, p));
    if (!out.some((o) => Math.abs(o.p[0] - q[0]) < 0.5 && Math.abs(o.p[1] - q[1]) < 0.5)) out.push({ p: q, k });
  }
  return out;
}

/** Rounds to a whole world unit when the group is not grid-exact (an exact group keeps what the arithmetic gave, which is already whole for whole input). */
export const snapFor = (g: SymGroup): ((p: PtV0) => PtV0) => (g.exact ? (p) => p : (p) => [Math.round(p[0]), Math.round(p[1])]);

export interface GridShape { sx: number; sy: number; border: number }

type Field = Float64Array | Float32Array | Uint16Array | Uint8Array;

/**
 * Makes a per-sample field G-invariant: each sample takes the value at its canonical point. Where the group is grid-exact the canonical point is a sample and the copy is exact;
 * otherwise the value is interpolated bilinearly (`nearest` for index fields such as paint). A field is computed on the whole grid first, so the wedge values are the real ones.
 */
export function symmetrize<T extends Field>(g: SymGroup, s: GridShape, field: T, nearest = false): T {
  if (g.name === 'none') return field;
  const { sx, sy, border } = s;
  const out = new (field.constructor as new (n: number) => T)(field.length);
  for (let j = 0; j < sy; j++) {
    for (let i = 0; i < sx; i++) {
      const q = g.canon([(i - border) * 10, (j - border) * 10]);
      let fx = q[0] / 10 + border;
      let fy = q[1] / 10 + border;
      // the canonical point of a corner sample can fall outside the square (a rotation by 72 degrees does not map the square onto itself): such a sample keeps its own value
      if (fx < 0 || fy < 0 || fx > sx - 1 || fy > sy - 1) { out[j * sx + i] = field[j * sx + i] as number; continue; }
      if (g.exact || nearest) { out[j * sx + i] = field[Math.round(fy) * sx + Math.round(fx)] as number; continue; }
      const x0 = Math.min(sx - 2, Math.floor(fx));
      const y0 = Math.min(sy - 2, Math.floor(fy));
      const tx = fx - x0;
      const ty = fy - y0;
      const a = field[y0 * sx + x0] as number;
      const b = field[y0 * sx + x0 + 1] as number;
      const c = field[(y0 + 1) * sx + x0] as number;
      const d = field[(y0 + 1) * sx + x0 + 1] as number;
      const v = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
      out[j * sx + i] = (field instanceof Float64Array || field instanceof Float32Array ? v : Math.round(v)) as number;
    }
  }
  return out;
}

/**
 * The same for a per-cell field (cell (i, j) has its centre at ((i + 0.5 - border) * 10, ...)). Always nearest: cell classes are not interpolated.
 */
export function symmetrizeCells<T extends Uint8Array>(g: SymGroup, s: GridShape, field: T): T {
  if (g.name === 'none') return field;
  const { sx, sy, border } = s;
  const cx = sx - 1;
  const cy = sy - 1;
  const out = new (field.constructor as new (n: number) => T)(field.length);
  for (let j = 0; j < cy; j++) {
    for (let i = 0; i < cx; i++) {
      const q = g.canon([(i + 0.5 - border) * 10, (j + 0.5 - border) * 10]);
      const fx = Math.floor(q[0] / 10 + border);
      const fy = Math.floor(q[1] / 10 + border);
      out[j * cx + i] = (fx < 0 || fy < 0 || fx > cx - 1 || fy > cy - 1 ? field[j * cx + i] : field[fy * cx + fx]) as number;
    }
  }
  return out;
}
