// Generator 1.5.0, the streets of a settlement (docs/plans/maps-2050.md 4.10). One lattice does the town, the suburb and the small core; its parameters are the measured ones of
// docs/research/road-patterns.md (block size, the gap between parallel streets, the share of T, 4-way and dead-end nodes, cul-de-sacs in suburbs):
//
//   * main streets run along U at spacing `gv`; cross streets run along V at spacing `gu`, a block between two of them;
//   * each row of cross streets sits half a block over from the row before it (every junction is then a T), or, with chance `p4`, lines up with it (a 4-way);
//   * with chance `pCul` a cross street stops short of the next main street (a cul-de-sac, a dead end under 250 m);
//   * a block belongs to the place when its corners lie inside the place's disc (raggedly), and only the blocks that join up are kept;
//   * a gentle bend (`warp`) turns the straight grid into curving collectors and fanning locals. Every link is still a straight segment: the curve is in the corners.
//
// A farm is one road along an axis, a cross road that meets it in a T and a few farm lanes ending at a farmstead. Both return world-space polylines and the blocks the buildings stand in.

import { latticeValue, valueNoise } from './rng';
import { insidePlace } from './landuse';
import type { LatticeParams, PatchRep } from './landuse';
import { dist, unit } from './netgeom';
import type { Pt } from './netgeom';

/** Which road type a line takes: a paved street or a gravel track. */
export type RoadClass = 'paved' | 'gravel';
export type LineKind = 'lane' | 'street' | 'connector' | 'farm' | 'forest';

export interface RawLine {
  pts: Pt[];
  cls: RoadClass;
  kind: LineKind;
  /** The place the line belongs to (a patch rep id), or -1. */
  rep: number;
  /** The end is meant to meet another road (a T): the assembly snaps it onto the nearest road. */
  attachStart?: boolean;
  attachEnd?: boolean;
}

/** One block of a settlement: four corners (world, in order round the block), its centre. */
export interface Block { corners: [Pt, Pt, Pt, Pt]; c: Pt }
export interface Farmstead { p: Pt; /** Unit vector from the road to the farmstead. */ out: Pt; /** The road point the lane leaves. */ at: Pt }

export interface SettlementStreets { lines: RawLine[]; blocks: Block[]; farmsteads: Farmstead[] }

const key = (p: Pt): string => `${Math.round(p[0] * 4)},${Math.round(p[1] * 4)}`;

/** The streets of a town, a suburb or a core (rep.kind), as 2-point lines (the assembly joins the ones that continue). */
export function latticeStreets(rep: PatchRep): SettlementStreets {
  const L: LatticeParams = rep.lattice;
  const R = rep.r;
  const [cx, cy] = rep.c;
  const U = rep.u;
  const V = rep.v;
  const world = (a: number, b: number): Pt => [cx + a * U[0] + b * V[0], cy + a * U[1] + b * V[1]];
  const unitRand = (i: number, j: number, salt: number): number => (latticeValue((rep.seed ^ salt) | 0, i, j) + 1) / 2;
  // the lattice is laid so that `nx` by `ny` blocks fill the rectangle about the centre
  const phiA = -(rep.nx * L.gu) / 2;
  const phiB = -(rep.ny * L.gv) / 2;
  const jMin = -Math.ceil(R / L.gv) - 2;
  const jMax = Math.ceil(R / L.gv) + 2;
  const iMin = -Math.ceil(R / L.gu) - 2;
  const iMax = Math.ceil(R / L.gu) + 2;
  // the row offsets (fractions of a cross-street spacing): a row lines up with the one before it (4-ways) or sits half a block over (T junctions)
  const off = new Map<number, number>();
  off.set(jMin, 0);
  for (let j = jMin + 1; j <= jMax; j++) {
    const prev = off.get(j - 1) as number;
    off.set(j, unitRand(j, 7, 0x13) < L.p4 ? prev : (prev + 0.5) % 1);
  }
  const aOf = (j: number, i: number): number => phiA + (i + (off.get(j) as number)) * L.gu;
  const bOf = (j: number): number => phiB + j * L.gv;

  // blocks that belong to the place: those whose four corners lie inside its rectangle; the edge is ragged (a block there is left out with chance `rag`); only the blocks that join the
  // centremost one are kept
  const incl = new Map<string, boolean>();
  const bk = (j: number, i: number): string => `${j},${i}`;
  const cornersOf = (j: number, i: number): [Pt, Pt, Pt, Pt] => {
    const a0 = aOf(j, i);
    const a1 = aOf(j, i + 1);
    const b0 = bOf(j);
    const b1 = bOf(j + 1);
    return [world(a0, b0), world(a1, b0), world(a1, b1), world(a0, b1)];
  };
  let nearest: { d: number; j: number; i: number } | null = null;
  for (let j = jMin; j <= jMax; j++) {
    for (let i = iMin; i <= iMax; i++) {
      const cs = cornersOf(j, i);
      incl.set(bk(j, i), cs.every((p) => insidePlace(rep, rep.c, rep.u, p[0], p[1], 14)));
      const dc = dist(world((aOf(j, i) + aOf(j, i + 1)) / 2, (bOf(j) + bOf(j + 1)) / 2), rep.c);
      if (nearest === null || dc < nearest.d) nearest = { d: dc, j, i };
    }
  }
  if (nearest === null) return { lines: [], blocks: [], farmsteads: [] };
  incl.set(bk(nearest.j, nearest.i), true);
  const overlapping = (j: number, i: number, dj: number): number[] => {
    const lo = aOf(j, i);
    const hi = aOf(j, i + 1);
    const out: number[] = [];
    for (let k = iMin; k <= iMax; k++) if (Math.min(hi, aOf(j + dj, k + 1)) - Math.max(lo, aOf(j + dj, k)) > 1) out.push(k);
    return out;
  };
  // the edge: a block with a missing neighbour is on it
  const edge: [number, number][] = [];
  for (let j = jMin; j <= jMax; j++) for (let i = iMin; i <= iMax; i++) {
    if (incl.get(bk(j, i)) !== true || (j === nearest.j && i === nearest.i)) continue;
    const nb = incl.get(bk(j, i - 1)) === true && incl.get(bk(j, i + 1)) === true
      && [-1, 1].every((dj) => overlapping(j, i, dj).every((k) => incl.get(bk(j + dj, k)) === true) && overlapping(j, i, dj).length > 0);
    if (!nb) edge.push([j, i]);
  }
  // a ragged edge only on a place with blocks to spare: at most a fifth of them go
  let spare = Math.floor(rep.nx * rep.ny * 0.2);
  if (rep.nx * rep.ny >= 6) for (const [j, i] of edge) if (spare > 0 && unitRand(j * 57 + i, 9, 0x17) < L.rag) { incl.set(bk(j, i), false); spare--; }
  const kept = new Set<string>();
  const queue: [number, number][] = [[nearest.j, nearest.i]];
  kept.add(bk(nearest.j, nearest.i));
  while (queue.length > 0) {
    const [j, i] = queue.pop() as [number, number];
    const next: [number, number][] = [[j, i - 1], [j, i + 1]];
    for (const dj of [-1, 1]) for (const k of overlapping(j, i, dj)) next.push([j + dj, k]);
    for (const [nj, ni] of next) {
      if (nj < jMin || nj > jMax || ni < iMin || ni > iMax) continue;
      if (incl.get(bk(nj, ni)) !== true || kept.has(bk(nj, ni))) continue;
      kept.add(bk(nj, ni));
      queue.push([nj, ni]);
    }
  }
  const blocks: Block[] = [];
  for (const k of kept) {
    const [j, i] = k.split(',').map(Number) as [number, number];
    const cs = cornersOf(j, i);
    blocks.push({ corners: cs, c: [(cs[0][0] + cs[2][0]) / 2, (cs[0][1] + cs[2][1]) / 2] });
  }
  const has = (j: number, i: number): boolean => kept.has(bk(j, i));
  const blockAt = (j: number, a: number): number => Math.floor((a - phiA) / L.gu - (off.get(j) as number));

  // edges in (a, b)
  interface E { a0: number; b0: number; a1: number; b1: number }
  const edges: E[] = [];
  // main streets: along U at b_j, between the cross streets of the row above and of the row below
  for (let j = jMin; j <= jMax + 1; j++) {
    const xs: number[] = [];
    for (let i = iMin - 1; i <= iMax + 2; i++) {
      if (j <= jMax) xs.push(aOf(j, i));
      if (j - 1 >= jMin) xs.push(aOf(j - 1, i));
    }
    xs.sort((p, q) => p - q);
    const uniq: number[] = [];
    for (const x of xs) if (uniq.length === 0 || x - (uniq[uniq.length - 1] as number) > 1) uniq.push(x);
    for (let q = 0; q + 1 < uniq.length; q++) {
      const x0 = uniq[q] as number;
      const x1 = uniq[q + 1] as number;
      const mid = (x0 + x1) / 2;
      const above = j <= jMax && has(j, blockAt(j, mid));
      const below = j - 1 >= jMin && has(j - 1, blockAt(j - 1, mid));
      if (above || below) edges.push({ a0: x0, b0: bOf(j), a1: x1, b1: bOf(j) });
    }
  }
  // cross streets: along V at a_i of row j, from b_j to b_{j+1}; a boundary one closes its block; an inside one may stop short (a cul-de-sac)
  for (let j = jMin; j <= jMax; j++) {
    for (let i = iMin; i <= iMax + 1; i++) {
      const left = has(j, i - 1);
      const right = has(j, i);
      if (!left && !right) continue;
      const a = aOf(j, i);
      let b0 = bOf(j);
      let b1 = bOf(j + 1);
      if (left && right && unitRand(j * 131 + i, 3, 0x14) < L.pCul) {
        const f = 0.5 + unitRand(j * 131 + i, 4, 0x15) * 0.22;
        if (unitRand(j * 131 + i, 5, 0x16) < 0.5) b1 = b0 + (b1 - b0) * f; else b0 = b1 - (b1 - b0) * f;
      }
      edges.push({ a0: a, b0, a1: a, b1 });
    }
  }
  // the lattice bends a little (collectors curve, locals fan out): a smooth cubic of the position, no trigonometry
  const warpB = (a: number): number => { const q = Math.max(-1, Math.min(1, a / R)); return L.warp * R * q * (1 - q * q); };
  const warpA = (b: number): number => { const q = Math.max(-1, Math.min(1, b / R)); return L.warp * 0.5 * R * q * (1 - q * q); };
  const node = (a: number, b: number): Pt => world(a + warpA(b), b + warpB(a));

  // drop the edges that are not part of the largest connected piece
  const ids = new Map<string, number>();
  const nodes: Pt[] = [];
  const idOf = (p: Pt): number => { const k = key(p); let v = ids.get(k); if (v === undefined) { v = nodes.length; ids.set(k, v); nodes.push(p); } return v; };
  const es: [number, number][] = [];
  for (const e of edges) {
    const p = node(e.a0, e.b0);
    const q = node(e.a1, e.b1);
    if (dist(p, q) < 15) continue;
    es.push([idOf(p), idOf(q)]);
  }
  const comp = nodes.map((_, i) => i);
  const find = (x: number): number => { while (comp[x] !== x) { comp[x] = comp[comp[x] as number] as number; x = comp[x] as number; } return x; };
  for (const [p, q] of es) comp[find(p)] = find(q);
  const sizes = new Map<number, number>();
  for (const [p] of es) sizes.set(find(p), (sizes.get(find(p)) ?? 0) + 1);
  let main = -1;
  let best = -1;
  for (const [k, v] of sizes) if (v > best) { best = v; main = k; }
  // the blocks follow the bend as well
  const warped: Block[] = blocks.map((bl) => {
    const cs = bl.corners.map((p) => {
      // invert the local frame to warp the corner: (a, b) of the world point
      const dx = p[0] - cx;
      const dy = p[1] - cy;
      const det = U[0] * V[1] - U[1] * V[0];
      const a = (dx * V[1] - dy * V[0]) / det;
      const b = (U[0] * dy - U[1] * dx) / det;
      return node(a, b);
    }) as [Pt, Pt, Pt, Pt];
    return { corners: cs, c: [(cs[0][0] + cs[2][0]) / 2, (cs[0][1] + cs[2][1]) / 2] as Pt };
  });
  const lines: RawLine[] = [];
  for (const [p, q] of es) if (find(p) === main) lines.push({ pts: [nodes[p] as Pt, nodes[q] as Pt], cls: 'paved', kind: 'street', rep: rep.id });
  // a diagonal street across a block, now and then (an avenue that cuts a corner)
  if (blocks.length > 0 && unitRand(5, 5, 0x18) < L.pDiag) {
    const n = 1 + (blocks.length >= 6 && unitRand(6, 6, 0x19) < 0.4 ? 1 : 0);
    for (let q = 0; q < n; q++) {
      const bl = blocks[Math.floor(unitRand(7 + q, 7, 0x1a) * blocks.length)] as Block;
      const a = unitRand(8 + q, 8, 0x1b) < 0.5;
      const bw = warped[blocks.indexOf(bl)] as Block;
      const cs = bw.corners;
      lines.push({ pts: a ? [cs[0], cs[2]] : [cs[1], cs[3]], cls: 'paved', kind: 'street', rep: rep.id });
    }
  }
  // spurs: at a corner where two streets meet and end (a node of degree 2), one of them may run on a little past it, a dead end
  const deg2 = new Map<string, { p: Pt; other: Pt[] }>();
  for (const l of lines) for (let e = 0; e < 2; e++) {
    const p = l.pts[e] as Pt;
    const o = l.pts[1 - e] as Pt;
    const k = key(p);
    const cur = deg2.get(k);
    if (cur === undefined) deg2.set(k, { p, other: [o] }); else cur.other.push(o);
  }
  let si = 0;
  for (const [, v] of deg2) {
    si++;
    if (v.other.length !== 2 || unitRand(si, 11, 0x1c) >= L.pSpur) continue;
    const o = v.other[unitRand(si, 12, 0x1d) < 0.5 ? 0 : 1] as Pt;
    const d = unit([v.p[0] - o[0], v.p[1] - o[1]]);
    const len = 0.3 * Math.min(L.gu, L.gv);
    const end: Pt = [v.p[0] + d[0] * len, v.p[1] + d[1] * len];
    if (!insidePlace(rep, rep.c, rep.u, end[0], end[1], 70)) continue;
    lines.push({ pts: [v.p, end], cls: 'paved', kind: 'street', rep: rep.id });
  }
  return { lines, blocks: warped, farmsteads: [] };
}

/** A farm: one straight road along U, maybe a second a gap away, a cross road that meets one or both in a T, and farm lanes to farmsteads. */
export function farmRoads(rep: PatchRep): SettlementStreets {
  const hu = rep.hu;
  const hv = rep.hv;
  const U = rep.u;
  const W: Pt = [-rep.u[1], rep.u[0]];
  const [cx, cy] = rep.c;
  const world = (a: number, b: number): Pt => [cx + a * U[0] + b * W[0], cy + a * U[1] + b * W[1]];
  const rand = (i: number, salt: number): number => (latticeValue((rep.seed ^ salt) | 0, i, 99) + 1) / 2;
  const gap = rep.lattice.gu;
  const lines: RawLine[] = [];
  const farmsteads: Farmstead[] = [];
  // the main farm road, off the centre by up to a quarter of the gap; a second one a gap away when the rectangle holds it
  const b0 = (rand(0, 1) - 0.5) * Math.min(gap, hv) * 0.5;
  const rows: number[] = [b0];
  if (rand(1, 2) < 0.55) {
    const second = b0 + (rand(2, 3) < 0.5 ? -gap : gap);
    if (Math.abs(second) < hv * 0.9) rows.push(second);
  }
  rows.sort((p, q) => p - q);
  for (const b of rows) lines.push({ pts: [world(-hu * 0.92, b), world(hu * 0.92, b)], cls: 'gravel', kind: 'farm', rep: rep.id, attachStart: true, attachEnd: true });
  // a cross road: between the two roads (a T at each), or out from the only one
  const aCross = (rand(3, 4) - 0.5) * hu * 0.7;
  if (rows.length === 2) {
    if (rand(4, 5) < 0.6) lines.push({ pts: [world(aCross, rows[0] as number), world(aCross, rows[1] as number)], cls: 'gravel', kind: 'farm', rep: rep.id });
  } else if (rand(5, 6) < 0.5) {
    const sgn = rand(6, 7) < 0.5 ? -1 : 1;
    const len = Math.min(hv * 0.95 - sgn * b0, (0.55 + rand(7, 8) * 0.4) * hv * 1.6);
    if (len > 300) lines.push({ pts: [world(aCross, b0), world(aCross, b0 + sgn * len)], cls: 'gravel', kind: 'farm', rep: rep.id });
  }
  // farm lanes: 100 to 300 m, dead ends at a farmstead, off the roads, never closer than 320 units to each other
  const lanes = 1 + Math.floor(rand(8, 9) * 2.99);
  const used: Pt[] = [];
  for (let n = 0; n < lanes * 8 && used.length < lanes; n++) {
    const b = rows[Math.floor(rand(10 + n, 10) * rows.length)] as number;
    const a = (rand(20 + n, 11) * 2 - 1) * hu * 0.8;
    const side = rand(30 + n, 12) < 0.5 ? -1 : 1;
    const len = 450 + rand(40 + n, 13) * 900;
    if (Math.abs(b + side * len) > hv * 0.97) continue;
    const from = world(a, b);
    if (used.some((p) => dist(p, from) < 320)) continue;
    const to = world(a, b + side * len);
    used.push(from);
    lines.push({ pts: [from, to], cls: 'gravel', kind: 'farm', rep: rep.id });
    farmsteads.push({ p: to, out: unit([to[0] - from[0], to[1] - from[1]]), at: from });
  }
  return { lines, blocks: [], farmsteads };
}
