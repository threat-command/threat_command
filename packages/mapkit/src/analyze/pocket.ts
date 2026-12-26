// The base pocket (docs/plans/tc-visual/MAP01_BUILD_PLAN.md 2.3; solar.io, 2026-12-05: every player needs somewhere defensible, and "defending a full 180 degrees facing opponents is too difficult").
// A pocket is the ground a start can hold with a short front: the minimum vertex cut, on the sim's own classified grid, between the start's pad disc and every clear cell beyond `farRadius`.
// The cut cells grouped into connected runs are the mouths. Width is the cell count times the cell size, the spread is the arc the mouths' bearings cover.
//
// Ground units step diagonally only past two clear cells (the pathfinder's rule, as in `fields.ts`), so a ground path is a 4-connected walk and a cut is a run of 8-connected cells.
// The cut returned is the one nearest the start (the cells the residual graph still reaches from the source on the near side), so a mouth is measured where the ridge ring opens.

import type { Vec2 } from '@threat-command/sim';
import { dmath } from '@threat-command/sim';
import { PASS_BLOCK, PASS_OPEN } from '../source/folder';
import type { MapSrcFolder } from '../source/folder';
import { cliffBits } from '../compile';

/** The classified ground the cut runs over: `open[c]` is 1 where a ground unit may stand, `centre` the world centre of a cell. */
export interface PocketGrid {
  cols: number;
  rows: number;
  open: Uint8Array;
  centre(cell: number): Vec2;
}

export interface PocketOptions {
  /** The start's pad disc (the source side): the generator's `buildListRadius + PAD_MARGIN`, 390 for Calder Ford. */
  padRadius: number;
  /** Clear cells further than this from the start are the far side (the sink); 1,100 for Calder Ford. */
  farRadius: number;
}

export interface PocketMouth {
  /** Cells in the run. */
  cells: number;
  /** World units across: `cells * cellSize`. */
  width: number;
  /** Degrees counter-clockwise from +x, 0 to 360, from the start to the middle of the run. */
  bearing: number;
  center: [number, number];
}

export interface PocketReport extends PocketOptions {
  /** Sum of the mouths' widths, world units. 0 when the pad is sealed in. */
  front: number;
  mouths: PocketMouth[];
  /** Degrees of the smallest arc, seen from the start, that holds every cell of the front (so one wide mouth counts as wide, 0 for no front). */
  spread: number;
  /** World centres of the cut cells, for overlays. */
  cut: [number, number][];
}

const N4: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** The pad disc: the open cells within `padRadius` of the start that are connected to the cell nearest it (4-connected) through other cells of the disc. Empty when that cell is outside the disc. */
export function padCells(g: PocketGrid, start: Vec2, padRadius: number): Uint8Array {
  const n = g.cols * g.rows;
  const src = new Uint8Array(n);
  const r2 = padRadius * padRadius;
  const d2 = (c: number): number => { const p = g.centre(c); return (p.x - start.x) * (p.x - start.x) + (p.y - start.y) * (p.y - start.y); };
  let best = -1;
  let bd = Infinity;
  for (let c = 0; c < n; c++) {
    if (g.open[c] === 0) continue;
    const d = d2(c);
    if (d < bd) { bd = d; best = c; }
  }
  if (best < 0 || bd > r2) return src;
  const stack = [best];
  src[best] = 1;
  while (stack.length > 0) {
    const c = stack.pop() as number;
    const x = c % g.cols;
    const y = (c - x) / g.cols;
    for (const [dx, dy] of N4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= g.cols || ny >= g.rows) continue;
      const nc = ny * g.cols + nx;
      if (src[nc] === 1 || g.open[nc] === 0 || d2(nc) > r2) continue;
      src[nc] = 1;
      stack.push(nc);
    }
  }
  return src;
}

/**
 * The pocket of one start. `source` is the pad (`padCells`); it is passed in so that a pass with objects placed keeps the pad of the terrain pass (the base's own buildings stand
 * on it and must not seal it). Returns null when the start has no pad (it is not on open ground).
 */
export function pocketOfGrid(g: PocketGrid, source: Uint8Array, start: Vec2, opts: PocketOptions): PocketReport | null {
  if (opts.farRadius <= opts.padRadius) throw new Error('pocket: farRadius must be larger than padRadius');
  const n = g.cols * g.rows;
  if (!source.some((v) => v === 1)) return null;
  const far2 = opts.farRadius * opts.farRadius;
  // classify: source, sink (far side) and internal cells (the nodes the cut may take)
  const internal = new Int32Array(n).fill(-1);
  const sink = new Uint8Array(n);
  const cells: number[] = [];
  for (let c = 0; c < n; c++) {
    if (g.open[c] === 0 || source[c] === 1) continue;
    const p = g.centre(c);
    if ((p.x - start.x) * (p.x - start.x) + (p.y - start.y) * (p.y - start.y) > far2) sink[c] = 1;
    else { internal[c] = cells.length; cells.push(c); }
  }
  const m = cells.length;
  const S = 2 * m;
  const T = 2 * m + 1;
  const nodes = 2 * m + 2;
  const cap = new Int8Array(14 * m + 16);
  const to = new Int32Array(14 * m + 16);
  const nxt = new Int32Array(14 * m + 16);
  const head = new Int32Array(nodes).fill(-1);
  let ne = 0;
  // only a cell's own entry-to-exit edge has capacity 1 (the cell is the cut); every other edge is effectively unlimited, so the cut is always made of cells
  const edge = (a: number, b: number, c = 100): void => {
    to[ne] = b; cap[ne] = c; nxt[ne] = head[a] as number; head[a] = ne++;
    to[ne] = a; cap[ne] = 0; nxt[ne] = head[b] as number; head[b] = ne++;
  };
  for (let i = 0; i < m; i++) {
    const c = cells[i] as number;
    const x = c % g.cols;
    const y = (c - x) / g.cols;
    edge(2 * i, 2 * i + 1, 1);
    let toSource = false;
    let toSink = false;
    for (const [dx, dy] of N4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= g.cols || ny >= g.rows) continue;
      const nc = ny * g.cols + nx;
      if (source[nc] === 1) toSource = true;
      else if (sink[nc] === 1) toSink = true;
      else if ((internal[nc] as number) >= 0) edge(2 * i + 1, 2 * (internal[nc] as number));
    }
    if (toSource) edge(S, 2 * i);
    if (toSink) edge(2 * i + 1, T);
  }
  // Edmonds-Karp on unit capacities: the flow is the width of the front in cells
  const par = new Int32Array(nodes);
  const queue = new Int32Array(nodes);
  for (;;) {
    par.fill(-1);
    par[S] = -2;
    let qh = 0;
    let qt = 0;
    queue[qt++] = S;
    while (qh < qt && par[T] === -1) {
      const u = queue[qh++] as number;
      for (let e = head[u] as number; e >= 0; e = nxt[e] as number) {
        const v = to[e] as number;
        if ((cap[e] as number) > 0 && par[v] === -1) { par[v] = e; queue[qt++] = v; }
      }
    }
    if (par[T] === -1) break;
    for (let v = T; v !== S;) { const e = par[v] as number; cap[e] = (cap[e] as number) - 1; cap[e ^ 1] = (cap[e ^ 1] as number) + 1; v = to[e ^ 1] as number; }
  }
  // the cut nearest the start: cells whose entry node the residual graph still reaches from S and whose exit node it does not
  const reach = new Uint8Array(nodes);
  let qh = 0;
  let qt = 0;
  queue[qt++] = S;
  reach[S] = 1;
  while (qh < qt) {
    const u = queue[qh++] as number;
    for (let e = head[u] as number; e >= 0; e = nxt[e] as number) {
      const v = to[e] as number;
      if ((cap[e] as number) > 0 && reach[v] === 0) { reach[v] = 1; queue[qt++] = v; }
    }
  }
  const cut: number[] = [];
  for (let i = 0; i < m; i++) if (reach[2 * i] === 1 && reach[2 * i + 1] === 0) cut.push(cells[i] as number);
  return reportOf(g, start, opts, cut);
}

function reportOf(g: PocketGrid, start: Vec2, opts: PocketOptions, cut: number[]): PocketReport {
  const size = Math.abs(g.centre(1).x - g.centre(0).x) + Math.abs(g.centre(1).y - g.centre(0).y);
  const group = new Map<number, number>();
  for (const c of cut) group.set(c, -1);
  const mouths: PocketMouth[] = [];
  for (const c0 of cut) {
    if (group.get(c0) !== -1) continue;
    const id = mouths.length;
    const run = [c0];
    group.set(c0, id);
    for (let k = 0; k < run.length; k++) {
      const c = run[k] as number;
      const x = c % g.cols;
      const y = (c - x) / g.cols;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= g.cols || ny >= g.rows) continue;
        const nc = ny * g.cols + nx;
        if (group.get(nc) === -1) { group.set(nc, id); run.push(nc); }
      }
    }
    let sx = 0;
    let sy = 0;
    for (const c of run) { const p = g.centre(c); sx += p.x; sy += p.y; }
    const cx = sx / run.length;
    const cy = sy / run.length;
    const bearing = (dmath.atan2(cy - start.y, cx - start.x) * 180 / Math.PI + 360) % 360;
    mouths.push({ cells: run.length, width: run.length * size, bearing, center: [cx, cy] });
  }
  mouths.sort((a, b) => a.bearing - b.bearing);
  return { ...opts, front: cut.length * size, mouths, spread: spreadOf(cut.map((c) => { const p = g.centre(c); return (dmath.atan2(p.y - start.y, p.x - start.x) * 180 / Math.PI + 360) % 360; })), cut: cut.map((c) => { const p = g.centre(c); return [p.x, p.y] as [number, number]; }) };
}

/** The smallest arc, in degrees, that holds every bearing: 360 less the largest gap between neighbouring bearings. */
export function spreadOf(bearings: readonly number[]): number {
  if (bearings.length < 2) return 0;
  const s = [...bearings].sort((a, b) => a - b);
  let gap = (s[0] as number) + 360 - (s[s.length - 1] as number);
  for (let i = 1; i < s.length; i++) gap = Math.max(gap, (s[i] as number) - (s[i - 1] as number));
  return 360 - gap;
}

/** The pocket grid of a path probe (the sim's classification): `open(cell)` says which cells a ground unit may stand on, `block` closes extra cells (objects, a build list). */
export function pocketGridOf(probe: { grid: { cols: number; rows: number }; centerOf(cell: number): Vec2 }, open: (cell: number) => boolean, block?: Uint8Array): PocketGrid {
  const n = probe.grid.cols * probe.grid.rows;
  const o = new Uint8Array(n);
  for (let c = 0; c < n; c++) o[c] = open(c) && (block === undefined || block[c] === 0) ? 1 : 0;
  return { cols: probe.grid.cols, rows: probe.grid.rows, open: o, centre: (c) => probe.centerOf(c) };
}

// ── the pocket bars of a hero map (`content/maps/core/index.json`)

export interface PocketBars {
  /** Mouths per start, terrain only: [min, max]. */
  mouths: [number, number];
  /** Width of each mouth, terrain only, world units: [min, max]. */
  mouthWidth: [number, number];
  /** Narrowest mouth when objects and the AI's build list are placed. */
  mouthWidthWithObjects: number;
  /** Largest sum of the mouths' widths. */
  front: number;
  /** Largest arc the front may cover seen from the start, degrees (120: never a full 180 degrees facing the enemy). */
  spread: number;
}

export interface StartPocket {
  terrain: PocketReport | null;
  /** The worst case over the AI plans: the plan whose build list narrows the front most. Absent when no host was given. */
  objects?: PocketReport | null;
}

/** The bars a start's pocket misses, as sentences (empty: it holds). A pad with no pocket, or an objects pass that closes a mouth, is a miss. */
export function pocketBarFailures(p: StartPocket | undefined, bars: PocketBars, label: string): string[] {
  const t = p?.terrain;
  if (t === null || t === undefined) return [`${label}: no pocket was measured`];
  const out: string[] = [];
  if (t.mouths.length < bars.mouths[0] || t.mouths.length > bars.mouths[1]) out.push(`${label}: ${t.mouths.length} mouths, wanted ${bars.mouths[0]} to ${bars.mouths[1]}`);
  for (const m of t.mouths) {
    if (m.width < bars.mouthWidth[0] || m.width > bars.mouthWidth[1]) out.push(`${label}: the mouth at ${m.bearing.toFixed(0)} degrees is ${m.width} wide, wanted ${bars.mouthWidth[0]} to ${bars.mouthWidth[1]}`);
  }
  if (t.front > bars.front) out.push(`${label}: front is ${t.front}, at most ${bars.front}`);
  if (t.spread > bars.spread) out.push(`${label}: the mouths cover ${t.spread.toFixed(0)} degrees, at most ${bars.spread}`);
  const o = p?.objects;
  if (o !== undefined) {
    if (o === null) out.push(`${label}: no pocket with objects placed`);
    else {
      if (o.mouths.length < t.mouths.length) out.push(`${label}: objects close a mouth (${t.mouths.length} to ${o.mouths.length})`);
      for (const m of o.mouths) if (m.width < bars.mouthWidthWithObjects) out.push(`${label}: with objects the mouth at ${m.bearing.toFixed(0)} degrees is ${m.width} wide, at least ${bars.mouthWidthWithObjects}`);
    }
  }
  return out;
}

// ── invisible walls

/** Force-blocked cells with no slope cliff and no blocking prop within one cell: ground that looks drivable and is not (plan 2.1). Cells are source cells `j * cx + i`, south-first. */
export interface InvisibleWalls {
  count: number;
  cells: number[];
}

/**
 * Every force-blocked cell (`passability` = 1) further than one cell (Chebyshev) from a cell that is a cliff by slope alone, and from a cell in `propCells` (a mask over the same cells
 * for blocking props' footprints; absent: no props). The slope cliffs are derived with the force-block left out, by the compiler's own `cliffBits`.
 */
export function invisibleWalls(folder: Pick<MapSrcFolder, 'height' | 'passability'>, sx: number, sy: number, propCells?: Uint8Array): InvisibleWalls {
  const cx = sx - 1;
  const cy = sy - 1;
  const derived = new Uint8Array(cx * cy);
  for (let i = 0; i < derived.length; i++) derived[i] = folder.passability[i] === PASS_OPEN ? PASS_OPEN : 0;
  const slope = cliffBits(folder.height, derived, sx, sy);
  const cells: number[] = [];
  for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    if (folder.passability[j * cx + i] !== PASS_BLOCK) continue;
    let near = false;
    for (let dj = -1; dj <= 1 && !near; dj++) for (let di = -1; di <= 1 && !near; di++) {
      const a = i + di;
      const b = j + dj;
      if (a < 0 || b < 0 || a >= cx || b >= cy) continue;
      if (slope[b * sx + a] === 255 || propCells?.[b * cx + a] === 1) near = true;
    }
    if (!near) cells.push(j * cx + i);
  }
  return { count: cells.length, cells };
}
