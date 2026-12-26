// Tap missions (FI-5g piece G2; docs/plans/2050-faction-identity.md section 5 and 6, done-when 4). A hacker with a Tap picks an enemy structure it can reach without being covered
// by a gun, walks a route that keeps out of every gun, detector and armed unit it can see, stands still (and so cloaks) when an armed enemy passes, and goes home when the mission
// fails. While it is on a mission it is reserved: no order of the team reaches it (`Abilities.screen`).
//
// What the AI may know: the enemy's structures; enemy units only while they are perceived (`perceives`: not stealthed, or stealthed and detected). A gun counts only if it acquires
// targets by itself, so the Command Hub's Tap Cannon (range 20000, force-fired) does not.
// Determinism: no random draw, and this file takes no `rng`; integer costs, squared distances, id-ordered scans, ties to the lower id or cell index.
// State: `Mission` is plain data, kept by `Abilities` (saved and hashed only while a mission is open). The danger grid is a cache rebuilt from the world.

import type { ObjectId, ObjectView, Vec2 } from '../../contracts';
import { hasStatus } from '../../core/status';
import type { BitWords } from '../../contracts';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import { hostileGunDiscs, isObjectiveGun } from './objectives';
import { perceives } from './threat';

/** A mission that has run this long (2.5 minutes) goes home, whatever it is doing. */
export const MISSION_TICKS = 4500;
/** A waiting hacker plans once in this many ticks, at its own offset (its id). */
export const PLAN_TICKS = 300;
/** A mission is looked at once in this many ticks, at its own offset. */
export const CHECK_TICKS = 15;
const FREEZE_CALM_TICKS = 60;
const FREEZE_MAX_TICKS = 1800;
const SETTLE_MAX_TICKS = 300;
const ENTER_IDLE_TICKS = 60;
const HOME_MAX_TICKS = 1800;
/** A target whose entry was refused or failed is left alone for this long. */
export const TARGET_COOLDOWN_TICKS = 1800;
/** Within this distance of the approach point a detected hacker goes in at once. */
const DASH = 150;
const ARRIVE = 40;
const HOME_ARRIVE = 60;
export const GUN_MARGIN = 40;
const ARMED_MARGIN = 80;
const DETECTOR_MARGIN = 40;
const DETECTOR_WARN = 80;
const APPROACH_GAP = 24;
const MAX_WAYPOINTS = 6;
/** The eight directions round a structure, as constants (no trigonometry: it differs between engines). */
const DIAG = 0.7071067811865476;
const DIRS: readonly Vec2[] = [{ x: 1, y: 0 }, { x: DIAG, y: DIAG }, { x: 0, y: 1 }, { x: -DIAG, y: DIAG }, { x: -1, y: 0 }, { x: -DIAG, y: -DIAG }, { x: 0, y: -1 }, { x: DIAG, y: -DIAG }];
const GRID_CELL = 64;
const GRID_MAX_CELLS_SIDE = 200;
const STATIC_REBUILD_TICKS = 300;
/** A weapon with at least this range is not a defence that acquires targets (in 2050 only the Tap Cannon, which is force-fired by the Hub). */
const MAP_WIDE_RANGE = 5000;
const COST_GUN = 60;
const COST_DETECTOR = 25;
const COST_ARMED = 30;
const BLOCKED = 100000;
const INF = 0x7fffffff;

export type MissionState = 'move' | 'freeze' | 'settle' | 'enter' | 'home';

/** One hacker's mission. Plain data: saved with the doctrine and hashed. */
export interface Mission {
  state: MissionState;
  /** The structure it goes for (0 while it goes home). */
  target: ObjectId;
  /** The tick the mission began, and the tick the state was entered. */
  readonly start: number;
  since: number;
  /** The last tick an armed enemy was near it (a freeze ends once it has been calm for a while). */
  calm: number;
  /** Where it began: where it goes back to. */
  readonly home: Vec2;
  /** The waypoints still to walk, and the point beside the target it ends at. */
  path: Vec2[];
  approach: Vec2;
}

/**
 * One flush mission (section 5 (c)): an own hacker sent to its owner's structure where a known enemy Tap sits, to kill that Tap from within its flush range, then home. Plain data,
 * saved and hashed with the doctrine. The hacker is reserved while the mission is open (`Abilities.screen`).
 */
export interface FlushMission {
  state: 'move' | 'hold' | 'home';
  /** The structure the Tap sits in (0 once it goes home). */
  target: ObjectId;
  readonly start: number;
  since: number;
  /** Where the hacker began: where it goes back to. */
  readonly home: Vec2;
}

/** A flush hacker that reaches its flush point holds there this long (two flush scans of the sim), then goes home. */
export const FLUSH_HOLD_TICKS = 30;
/** A flush mission that has run this long goes home, whatever it is doing. */
export const FLUSH_MAX_TICKS = 1800;
/** An enemy hacker in view this close to one of the player's structures is a sign that the flush is wanted (world units). */
export const ENEMY_HACKER_NEAR_BASE = 600;

/** A circle on the map. */
export interface Disc { readonly x: number; readonly y: number; readonly r: number }

const d2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const inDisc = (p: Vec2, c: Disc): boolean => (p.x - c.x) * (p.x - c.x) + (p.y - c.y) * (p.y - c.y) <= c.r * c.r;
const bits = (o: ObjectView): BitWords => o.status as unknown as BitWords;

/** The longest range of a weapon of the template that can hit ground and acquires by itself (0: none). */
export function groundRangeOf(ai: AiPlayer, o: ObjectView): number {
  if (!o.template.kinds.includes('canAttack')) return 0;
  let r = 0;
  for (const set of o.template.weaponSets ?? []) {
    for (const w of set.weapons) {
      const def = ai.w.content.weapons?.get(w.ref);
      if (def !== undefined && def.targets.includes('ground') && def.range < MAP_WIDE_RANGE) r = Math.max(r, def.range);
    }
  }
  return r;
}

/** The range an object's detector scans (0: it carries none). */
export function detectorRangeOf(o: ObjectView): number {
  const c = o.template.components.find((x) => x.type === 'stealthDetector');
  if (c === undefined) return 0;
  const cfg = (c as unknown as { config?: { detectionRange?: number } }).config;
  return (cfg?.detectionRange ?? 0) > 0 ? (cfg?.detectionRange as number) : (o.template.visionRange ?? 250);
}

/** The enemy as one mission planning sees it. */
export interface Picture {
  /** Guns of enemy structures that acquire by themselves: range + `GUN_MARGIN`. */
  readonly guns: readonly Disc[];
  /** Detectors of enemy structures, and of perceived enemy units at their positions now: range + `DETECTOR_MARGIN`. */
  readonly structureDetectors: readonly Disc[];
  readonly mobileDetectors: readonly Disc[];
  /** Perceived armed enemy units: ground range + `ARMED_MARGIN`. */
  readonly armed: readonly Disc[];
  /** Enemy structure ids and positions, in id order. */
  readonly structures: readonly ObjectView[];
}

// persist: cache - per AiPlayer and tick, rebuilt from the world on a miss; a load makes a new AiPlayer
const pictureCache = new WeakMap<AiPlayer, { tick: number; pic: Picture }>();
export function pictureOf(ai: AiPlayer, foes: readonly ObjectView[]): Picture {
  const hit = pictureCache.get(ai);
  if (hit !== undefined && hit.tick === ai.tick) return hit.pic;
  const guns: Disc[] = [];
  const structureDetectors: Disc[] = [];
  const mobileDetectors: Disc[] = [];
  const armed: Disc[] = [];
  const structures: ObjectView[] = [];
  for (const o of foes) {
    if (!isAlive(o) || isUnderConstruction(o)) continue;
    if (isStructure(o)) {
      structures.push(o);
      const g = groundRangeOf(ai, o);
      if (g > 0 && !isObjectiveGun(ai, o)) guns.push({ x: o.pos.x, y: o.pos.y, r: g + GUN_MARGIN });
      const dr = detectorRangeOf(o);
      if (dr > 0) structureDetectors.push({ x: o.pos.x, y: o.pos.y, r: dr + DETECTOR_MARGIN });
      continue;
    }
    if (!isUnit(o) || !perceives(o)) continue;
    const g = groundRangeOf(ai, o);
    if (g > 0) armed.push({ x: o.pos.x, y: o.pos.y, r: g + ARMED_MARGIN });
    const dr = detectorRangeOf(o);
    if (dr > 0) mobileDetectors.push({ x: o.pos.x, y: o.pos.y, r: dr + DETECTOR_MARGIN });
  }
  guns.push(...hostileGunDiscs(ai, GUN_MARGIN)); // the structures that fire on this player (unheld ones too), their own radius counted
  const pic: Picture = { guns, structureDetectors, mobileDetectors, armed, structures };
  pictureCache.set(ai, { tick: ai.tick, pic });
  return pic;
}

// ---- the danger grid --------------------------------------------------------------------------------------------------------------------------------------------

interface Grid { readonly lo: Vec2; readonly cell: number; readonly nx: number; readonly ny: number }
function gridOf(ai: AiPlayer): Grid {
  const { lo, hi } = ai.w.map.extent;
  const side = Math.max(hi.x - lo.x, hi.y - lo.y);
  const cell = Math.max(GRID_CELL, Math.ceil(side / GRID_MAX_CELLS_SIDE));
  return { lo, cell, nx: Math.max(1, Math.ceil((hi.x - lo.x) / cell)), ny: Math.max(1, Math.ceil((hi.y - lo.y) / cell)) };
}
const cellOf = (g: Grid, p: Vec2): number => {
  const cx = Math.min(g.nx - 1, Math.max(0, Math.floor((p.x - g.lo.x) / g.cell)));
  const cy = Math.min(g.ny - 1, Math.max(0, Math.floor((p.y - g.lo.y) / g.cell)));
  return cy * g.nx + cx;
};
const centreOf = (g: Grid, i: number): Vec2 => ({ x: g.lo.x + ((i % g.nx) + 0.5) * g.cell, y: g.lo.y + (Math.floor(i / g.nx) + 0.5) * g.cell });

function stamp(g: Grid, cost: Int32Array, c: Disc, v: number): void {
  const x0 = Math.max(0, Math.floor((c.x - c.r - g.lo.x) / g.cell));
  const x1 = Math.min(g.nx - 1, Math.floor((c.x + c.r - g.lo.x) / g.cell));
  const y0 = Math.max(0, Math.floor((c.y - c.r - g.lo.y) / g.cell));
  const y1 = Math.min(g.ny - 1, Math.floor((c.y + c.r - g.lo.y) / g.cell));
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      const i = cy * g.nx + cx;
      if (cost[i] as number >= v) continue;
      if (inDisc({ x: g.lo.x + (cx + 0.5) * g.cell, y: g.lo.y + (cy + 0.5) * g.cell }, c)) cost[i] = v;
    }
  }
}

// persist: cache - the static layer of the danger grid, rebuilt when the enemy's structures change or every STATIC_REBUILD_TICKS
const staticCache = new WeakMap<AiPlayer, { sig: string; at: number; cost: Int32Array }>();
function staticLayer(ai: AiPlayer, g: Grid, pic: Picture): Int32Array {
  const sig = pic.structures.map((o) => o.id).join(',');
  const hit = staticCache.get(ai);
  if (hit !== undefined && hit.sig === sig && ai.tick - hit.at < STATIC_REBUILD_TICKS) return hit.cost;
  const cost = new Int32Array(g.nx * g.ny).fill(1);
  for (const c of pic.structureDetectors) stamp(g, cost, c, COST_DETECTOR);
  for (const c of pic.guns) stamp(g, cost, c, COST_GUN);
  staticCache.set(ai, { sig, at: ai.tick, cost });
  return cost;
}

/** The grid for one plan: the static layer, the perceived armed units and mobile detectors now, and `block` as walls. */
function costGrid(ai: AiPlayer, g: Grid, pic: Picture, block: readonly Disc[]): Int32Array {
  const cost = Int32Array.from(staticLayer(ai, g, pic));
  for (const c of pic.mobileDetectors) stamp(g, cost, c, COST_DETECTOR);
  for (const c of pic.armed) stamp(g, cost, c, COST_ARMED);
  for (const c of block) stamp(g, cost, c, BLOCKED);
  return cost;
}

interface Routes { readonly dist: Int32Array; readonly parent: Int32Array }
/** Dijkstra from `from` over the 8-neighbour grid; a step costs 10 (14 diagonal) times the cost of the cell entered. Ties go to the lower cell index. */
function routesFrom(g: Grid, cost: Int32Array, from: number): Routes {
  const n = g.nx * g.ny;
  const dist = new Int32Array(n).fill(INF);
  const parent = new Int32Array(n).fill(-1);
  // a binary heap of (distance, cell), ordered by distance then cell
  const hd: number[] = [];
  const hc: number[] = [];
  const less = (a: number, b: number): boolean => (hd[a] as number) < (hd[b] as number) || ((hd[a] as number) === (hd[b] as number) && (hc[a] as number) < (hc[b] as number));
  const swap = (a: number, b: number): void => { [hd[a], hd[b]] = [hd[b] as number, hd[a] as number]; [hc[a], hc[b]] = [hc[b] as number, hc[a] as number]; };
  const push = (d: number, c: number): void => {
    hd.push(d); hc.push(c);
    let i = hd.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (!less(i, p)) break; swap(i, p); i = p; }
  };
  const pop = (): void => {
    const last = hd.length - 1;
    swap(0, last); hd.pop(); hc.pop();
    let i = 0;
    for (;;) {
      const l = 2 * i + 1; const r = l + 1; let m = i;
      if (l < hd.length && less(l, m)) m = l;
      if (r < hd.length && less(r, m)) m = r;
      if (m === i) break;
      swap(i, m); i = m;
    }
  };
  dist[from] = 0;
  push(0, from);
  while (hd.length > 0) {
    const d = hd[0] as number;
    const c = hc[0] as number;
    pop();
    if (d > (dist[c] as number)) continue;
    const cx = c % g.nx;
    const cy = (c - cx) / g.nx;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const x = cx + dx; const y = cy + dy;
        if (x < 0 || y < 0 || x >= g.nx || y >= g.ny) continue;
        const to = y * g.nx + x;
        const nd = d + (dx !== 0 && dy !== 0 ? 14 : 10) * (cost[to] as number);
        if (nd < (dist[to] as number)) { dist[to] = nd; parent[to] = c; push(nd, to); }
      }
    }
  }
  return { dist, parent };
}

/** The cells from `from` (exclusive) to `to`, and whether any of them is a detector or worse (cost at least `COST_DETECTOR`). */
function trace(r: Routes, cost: Int32Array, from: number, to: number): { cells: number[]; touches: boolean } {
  const cells: number[] = [];
  let touches = false;
  for (let c = to; c !== from && c >= 0; c = r.parent[c] as number) {
    cells.push(c);
    if ((cost[c] as number) >= COST_DETECTOR) touches = true;
  }
  return { cells: cells.reverse(), touches };
}

/** At most `MAX_WAYPOINTS` turning points of the cell path, the last one the exact approach point. */
function waypointsOf(g: Grid, cells: readonly number[], approach: Vec2): Vec2[] {
  const turns: Vec2[] = [];
  let prevDir = '';
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i] as number;
    const p = cells[i - 1];
    const dir = p === undefined ? '' : `${Math.sign((c % g.nx) - ((p as number) % g.nx))},${Math.sign(Math.floor(c / g.nx) - Math.floor((p as number) / g.nx))}`;
    if (i > 0 && dir !== prevDir) turns.push(centreOf(g, p as number));
    prevDir = dir;
  }
  let pts = turns;
  while (pts.length > MAX_WAYPOINTS - 1) pts = pts.filter((_, i) => i % 2 === 1 || i === pts.length - 1);
  return [...pts, { x: approach.x, y: approach.y }];
}

// ---- planning ---------------------------------------------------------------------------------------------------------------------------------------------------

export const boundingRadius = (o: ObjectView): number => (o.geometry.shape === 'box' ? Math.sqrt(o.geometry.majorRadius * o.geometry.majorRadius + o.geometry.minorRadius * o.geometry.minorRadius) : o.geometry.majorRadius);

/** The point a flush hacker stands at to reach a Tap inside `b`: on the side of `from`, half its flush range out from the structure's edge. */
export function flushPointOf(b: ObjectView, from: Vec2, flushRange: number): Vec2 {
  const dx = from.x - b.pos.x;
  const dy = from.y - b.pos.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  const r = boundingRadius(b) + flushRange / 2;
  return len > 0 ? { x: Math.round(b.pos.x + (dx / len) * r), y: Math.round(b.pos.y + (dy / len) * r) } : { x: Math.round(b.pos.x + r), y: Math.round(b.pos.y) };
}

/** A route the planner chose: the structure, the point beside it, and the waypoints that lead there. */
export interface Route { readonly target: ObjectId; readonly approach: Vec2; readonly path: Vec2[] }

/**
 * The best Tap target for `h` and the route to it, or null. `rank` gives a candidate's sort key from (structure, whether the route touches danger, route cost) and null for a
 * structure this hacker's faction has no use for; `taken` are structures other missions (or cooldowns) exclude.
 */
export function planRoute(
  ai: AiPlayer, h: ObjectView, pic: Picture, taken: ReadonlySet<ObjectId>, block: readonly Disc[],
  rank: (o: ObjectView, touches: boolean, inDetector: boolean, routeCost: number) => readonly number[] | null,
): Route | null {
  const g = gridOf(ai);
  const cost = costGrid(ai, g, pic, block);
  const from = cellOf(g, h.pos);
  const routes = routesFrom(g, cost, from);
  const { lo, cell, nx, ny } = g;
  const hi = { x: lo.x + nx * cell, y: lo.y + ny * cell };
  const options: { key: readonly number[]; target: ObjectView; approach: Vec2; cells: number[] }[] = [];
  for (const o of pic.structures) {
    if (taken.has(o.id) || ai.w.queries.enterVerdict(h, o, 'tap') !== null) continue;
    const R = boundingRadius(o) + APPROACH_GAP;
    const inDetector = pic.structureDetectors.some((c) => inDisc(o.pos, c));
    let best: { cost: number; approach: Vec2; cells: number[]; touches: boolean } | null = null;
    for (let k = 0; k < 8; k++) {
      const a = { x: Math.round(o.pos.x + R * (DIRS[k] as Vec2).x), y: Math.round(o.pos.y + R * (DIRS[k] as Vec2).y) };
      if (a.x < lo.x || a.y < lo.y || a.x >= hi.x || a.y >= hi.y) continue;
      if (pic.guns.some((c) => inDisc(a, c))) continue; // a detector's disc (in `block`) may cover the approach point: the hacker dashes the last stretch
      const to = cellOf(g, a);
      const dist = routes.dist[to] as number;
      if (dist >= INF || (best !== null && dist >= best.cost)) continue;
      const t = trace(routes, cost, from, to);
      best = { cost: dist, approach: a, cells: t.cells, touches: t.touches };
    }
    if (best === null) continue;
    const key = rank(o, best.touches, inDetector, best.cost);
    if (key !== null) options.push({ key, target: o, approach: best.approach, cells: best.cells });
  }
  options.sort((a, b) => {
    for (let i = 0; i < Math.max(a.key.length, b.key.length); i++) {
      const x = a.key[i] ?? 0; const y = b.key[i] ?? 0;
      if (x !== y) return x < y ? -1 : 1;
    }
    return a.target.id - b.target.id;
  });
  for (const opt of options.slice(0, 6)) {
    const path = waypointsOf(g, opt.cells, opt.approach);
    let prev: Vec2 = h.pos;
    let ok = true;
    for (const p of path) {
      if (!ai.w.queries.reachable(prev, p, ['ground'])) { ok = false; break; }
      prev = p;
    }
    if (ok) return { target: opt.target.id, approach: opt.approach, path };
  }
  return null;
}

/** Whether `p` is inside a perceived armed enemy's reach (the radius includes `ARMED_MARGIN`). */
export const armedNear = (pic: Picture, p: Vec2): boolean => pic.armed.some((c) => inDisc(p, c));
/** The detectors (structure or mobile) whose scan, widened by `DETECTOR_WARN`, covers `p`. */
export const detectorsNear = (pic: Picture, p: Vec2): Disc[] =>
  [...pic.structureDetectors, ...pic.mobileDetectors].filter((c) => inDisc(p, { x: c.x, y: c.y, r: c.r + DETECTOR_WARN - DETECTOR_MARGIN }));
/** The guns whose reach (a little beyond their range) covers `p`. */
export const gunsNear = (pic: Picture, p: Vec2): Disc[] => pic.guns.filter((c) => inDisc(p, { x: c.x, y: c.y, r: c.r - GUN_MARGIN + 20 }));
/** Whether `p` is inside `c`. */
export const inside = (p: Vec2, c: Disc): boolean => inDisc(p, c);

export const isStealthedAndHidden = (o: ObjectView): boolean => hasStatus(bits(o), 'stealthed') && !hasStatus(bits(o), 'detected');
export const isDetected = (o: ObjectView): boolean => hasStatus(bits(o), 'detected');
export const closeTo = (a: Vec2, b: Vec2, r: number): boolean => d2(a, b) <= r * r;
export const DASH_RANGE = DASH;
export const ARRIVE_RANGE = ARRIVE;
export const HOME_ARRIVE_RANGE = HOME_ARRIVE;
export const LIMITS = { FREEZE_CALM_TICKS, FREEZE_MAX_TICKS, SETTLE_MAX_TICKS, ENTER_IDLE_TICKS, HOME_MAX_TICKS };
