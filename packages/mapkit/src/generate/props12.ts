// Generator 1.2.0 props (docs/plans/maps-2050.md 4.7, docs/plans/map-props-art.md 4): scenery with a purpose, from the palette's classes, placed in this order so each kind finds the
// ground the one before it left:
//   villages   small clusters of civilian buildings in rows facing a lane, with a front fence, by preference at the landings of a bridge (a village by the bridge) and otherwise beside
//              the roads; never in a base, never on a lane
//   rocks      clusters (a boulder, mediums, small stones) on rises, at cliff feet and along the shore
//   trees      forests from noise (clumps with ragged edges) plus single trees, three species by a second noise, rare dead trees
//   bushes     at the edge of trees and scattered
//   cars       parked on the verge of a road and wrecks (more of them near the hub), clear of the lane's centre line
// Every item is placed through the symmetry group (drawn once for its orbit's representative, copied by the group), keeps off bases, lane corridors (blocking items further), supply and
// tech sites, water, the river's banks, steep ground and bridges, and keeps the spacing of its class. A palette class this file does not know is placed by the earlier generic
// placement (`props.ts`), so a game's own prop classes still work.

import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import { dmath } from '@threat-command/sim';
import type { Rng } from '@threat-command/sim';
import type { MapSrcBridgeV0 } from '@threat-command/packs';
import { CELL } from './frame';
import type { Frame, ResolvedSettings } from './frame';
import { LANE_HALF, along, lengthOf } from './lanes';
import type { LaneGraph } from './lanes';
import type { ObjectSink } from './objects';
import { placeProps } from './props';
import type { RiverPlan } from './river';
import { fractalNoise, mix32, smoothstep } from './rng';
import { orbitOf, snapFor } from './symmetry';
import type { SymGroup } from './symmetry';
import type { Terrain } from './height';
import type { Starts } from './starts';
import type { WaterResult } from './water';
import { placeAt } from './landuse';
import type { LandUse, PatchKind } from './landuse';
import type { NetResult } from './network';
import { dist as dist2d, nearOnLine, unit } from './netgeom';
import type { Pt } from './netgeom';
import { FOOTPRINTS, SETTLE_CLASSES, boxBounds, boxBoxDist, boxCorners, boxOf, boxPoint, pointBoxDist, segBoxDist } from './footprint';
import type { Box, Footprint } from './footprint';
import { ROAD_HALF } from './roadChecks';
import { blockLots } from './settle';
import type { SettleTemplates, StreetAt } from './settle';

/** The classes this placement knows; any other class of a palette falls back to the generic placement. */
export const PROP_CLASSES = ['tree', 'deadtree', 'bush', 'rock', 'boulder', 'building', 'building-large', 'car', 'wreck', 'fence', 'town-house', 'ranch', 'suburb-house', 'row-shop', 'farmhouse', 'barn'] as const;

export type PropClass = (typeof PROP_CLASSES)[number];

/** Never more than this many props on a map (the analyser's soft object budget is 2,000 with supplies and tech). */
export const PROP_CAP_V12 = 1600;
/**
 * 1.8.0 (docs/plans/maps-quality.md S1, D1): the trees of a map double (Zero Hour's median is 57 per 1,000 x 1,000 units, ours was 30), so the cap rises with them. The analyser's soft
 * object budget is raised to match (`objectsSoft`).
 */
export const PROP_CAP_V18 = 4200;
/** 1.8.0: trees on a map of the default size and density, per `scale` (the 1.2.0 figure was 200). The share that stands in lines along roads and in hedgerows round farms (the rest is forest, framing woods and single trees). */
export const TREES_V18 = 700;
/** 1.8.0: bushes (scrub, which do not block movement) per `scale`, 120 before: solar.io's reference frames (2026-11-13) cover the ground edge to edge, and scrub carries much of that at no cost to pathing. */
export const BUSHES_V18 = 450;
export const TREE_LINE_SHARE = 0.12;
export const HEDGE_SHARE = 0.08;
/** 1.8.0: a tree line stands this far from the road's centre line (the road is 36 wide), a hedgerow's trees this far apart. */
export const TREE_LINE_OFFSET = 42;
export const TREE_LINE_STEP = [30, 44] as const;
export const HEDGE_STEP = 26;
/**
 * 1.5.0 building densities, per hectare of block (docs/plans/map-props-art.md 4; the research's imperviousness is about 11% in a town, 43% in a suburb, 66% in a core): the buildings a
 * generated block holds, and the share of them that are the larger class (a shop, a warehouse, a block). `LOT_*` place a building's centre on the lot line: `LOT_SETBACK` from the street
 * centre line (a road's half width 18 plus a front yard plus the building's half depth), `LOT_FRONTAGE` between neighbours, `LOT_CORNER_GAP` clear of a junction.
 */
export const BUILD_DENSITY = { town: { perHa: 4, large: 0.1 }, suburb: { perHa: 9, large: 0.03 }, core: { perHa: 14, large: 0.35 } } as const;
export const BUILDING_CAP_XL = 300;
export const LOT_SETBACK = 56;
export const LOT_FRONTAGE = 80;
export const LOT_CORNER_GAP = 64;
/** 1.6.0: a farmhouse's centre beyond the end of its lane (its facade is then 42 from the lane's end, the rules ask 24), and the offsets tried when that ground is taken; the barn's centre beside the house, across the yard. */
export const FARM_HOUSE_OUT = [62, 74, 90] as const;
export const FARM_BARN_BESIDE = [80, 92, 108] as const;
export const FARM_BARN_BEHIND = 80;
/** When the way on past the lane's end is closed: the house beside the last stretch of the lane, this far back from its end and this far to the side (facade 38 from the lane's centre line). */
export const FARM_HOUSE_ALONG = [50, 100] as const;
export const FARM_HOUSE_SIDE = 58;
/** Gap kept from a blocking item's lane corridor edge, and the fence segment length (docs/plans/map-props-art.md). */
export const BLOCKING_LANE_GAP = 60;
/** Why a building's footprint was refused, by reason (for tests and tuning; the same idea as `planDiag`). */
export const boxDiag: Record<string, number> = {};
/** The reasons a farmstead got no house (each reason counted once per farmstead that met it). */
export const farmDiag: Record<string, number> = {};
const why = (k: string): false => { boxDiag[k] = (boxDiag[k] ?? 0) + 1; return false; };
/** 1.6.0: the margin a footprint keeps from a road beyond the road's half width (the gate asks for the half width alone). */
const ROAD_MARGIN = 6;
export const FENCE_SEGMENT = 40;
/** A car's least distance from a lane's centre line (the road is 36 wide). */
export const CAR_LANE_MIN = 38;

export interface PropStats { trees: number; deadTrees: number; bushes: number; rocks: number; buildings: number; fences: number; cars: number; wrecks: number; villages: number; other: number; shops: number; farmsteads: number }

export interface Props12Inputs {
  g: SymGroup; f: Frame; palette: MapPaletteV0; biome: string; s: ResolvedSettings; t: Terrain; w: WaterResult; st: Starts; lg: LaneGraph;
  river: RiverPlan | null; bridges: readonly MapSrcBridgeV0[];
  /** Supply sites and tech buildings. */
  avoid: readonly PtV0[];
  rng: Rng; sink: ObjectSink; seed: number;
  /** 1.5.0: the land-use plan and the road network the props follow. */
  plan?: LandUse; net?: NetResult;
  /** 1.6.0: the settlement buildings (oriented footprints, facades to the street, shops, farmsteads) instead of 1.5.0's circles. */
  settle?: boolean;
  /** 1.8.0: forests, tree lines, hedgerows and framing woods at twice the trees (see `TREES_V18`), under a higher cap. */
  landscape?: boolean;
  /** 1.9.0: a decoration keeps one unit more than the road check needs from a road, because the object list rounds positions to whole units (a prop placed at 16.3 from a road is recorded at 15.8). */
  roadSlack?: boolean;
}

interface Item { x: number; y: number; r: number; hard: boolean; box?: Box }

class Occupancy {
  private readonly cells = new Map<number, Item[]>();
  private readonly order: Item[] = [];
  private readonly size = 64;
  private key(ix: number, iy: number): number { return ix * 100003 + iy; }
  add(x: number, y: number, r: number, hard: boolean, box?: Box): void {
    const k = this.key(Math.floor(x / this.size), Math.floor(y / this.size));
    const b = this.cells.get(k);
    const it: Item = box === undefined ? { x, y, r, hard } : { x, y, r, hard, box };
    if (b === undefined) this.cells.set(k, [it]); else b.push(it);
    this.order.push(it);
  }
  get size_(): number { return this.order.length; }
  /** Takes back everything added after the first `n` items (a village that did not come together). */
  rollback(n: number): void {
    while (this.order.length > n) {
      const it = this.order.pop() as Item;
      const b = this.cells.get(this.key(Math.floor(it.x / this.size), Math.floor(it.y / this.size)));
      const at = b === undefined ? -1 : b.lastIndexOf(it);
      if (b !== undefined && at >= 0) b.splice(at, 1);
    }
  }
  /** Whether a new item of radius `r` overlaps an old one (hard items keep `gap` more; decor only keeps off hard items). */
  conflicts(x: number, y: number, r: number, hard: boolean, gap: number): boolean {
    const reach = Math.ceil((r + gap + 60) / this.size);
    const gx = Math.floor(x / this.size);
    const gy = Math.floor(y / this.size);
    for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
      const b = this.cells.get(this.key(gx + i, gy + j));
      if (b === undefined) continue;
      for (const o of b) {
        if (!hard && !o.hard) continue;
        if (o.box !== undefined) { if (pointBoxDist(o.box, x, y) < r + (hard && o.hard ? gap : 0)) return true; continue; }
        const d = Math.sqrt((o.x - x) * (o.x - x) + (o.y - y) * (o.y - y));
        if (d < o.r + r + (hard && o.hard ? gap : 0)) return true;
      }
    }
    return false;
  }
  /** 1.6.0: whether a new footprint (circumscribed radius `r`) overlaps an old item, or keeps less than `gap` from a hard one. */
  conflictsBox(nb: Box, r: number, hard: boolean, gap: number): boolean {
    const reach = Math.ceil((r + gap + 60) / this.size);
    const gx = Math.floor(nb.x / this.size);
    const gy = Math.floor(nb.y / this.size);
    for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
      const b = this.cells.get(this.key(gx + i, gy + j));
      if (b === undefined) continue;
      for (const o of b) {
        if (!hard && !o.hard) continue;
        const g = hard && o.hard ? gap : 0;
        if (o.box !== undefined) { const d = boxBoxDist(o.box, nb); if (d <= 0 || d < g) return true; continue; }
        if (pointBoxDist(nb, o.x, o.y) < o.r + g) return true;
      }
    }
    return false;
  }
}

const distSeg = (x: number, y: number, a: PtV0, b: PtV0): number => {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - a[0]) * vx + (y - a[1]) * vy) / l2));
  return Math.sqrt((x - a[0] - vx * t) * (x - a[0] - vx * t) + (y - a[1] - vy * t) * (y - a[1] - vy * t));
};

/** The palette's templates of the classes named, with the blocking flag and the clearance radius (12 unless the class says). */
function classOf(palette: MapPaletteV0, biome: string, name: PropClass): { templates: string[]; blocking: boolean; radius: number; share?: number } | null {
  const hits = (palette.props[biome] ?? []).filter((c) => c.class === name);
  if (hits.length === 0) return null;
  return { templates: hits.flatMap((c) => c.templates), blocking: hits.some((c) => c.blocking), radius: Math.max(...hits.map((c) => c.radius ?? 12)), ...(hits[0]?.share === undefined ? {} : { share: hits[0].share }) };
}

export function placeProps12(inp: Props12Inputs): PropStats {
  const { g, f, palette, biome, s, t, w, st, lg, river, bridges, avoid, rng, sink, plan, net } = inp;
  const stats: PropStats = { trees: 0, deadTrees: 0, bushes: 0, rocks: 0, buildings: 0, fences: 0, cars: 0, wrecks: 0, villages: 0, other: 0, shops: 0, farmsteads: 0 };
  const classes = palette.props[biome] ?? [];
  if (classes.length === 0 || s.density <= 0) return stats;
  const { sx, border } = f;
  const snap = snapFor(g);
  const occ = new Occupancy();
  const known = new Set<string>(PROP_CLASSES);
  const cls = (n: PropClass): ReturnType<typeof classOf> => classOf(palette, biome, n);
  const area = (f.w * f.h) / (2400 * 2400);
  const densityK = s.density / 100;
  const fk = 0.2 + 1.6 * densityK;
  const scale = dmath.pow(area, 0.8) * fk;
  const cap = (): boolean => sink.list.length >= (inp.landscape === true ? PROP_CAP_V18 : PROP_CAP_V12);
  const noiseSeed = mix32(inp.seed ^ 0x51ed270b);
  const idx = (x: number, y: number): number => (Math.round(y / CELL) + border) * sx + Math.round(x / CELL) + border;
  const inside = (x: number, y: number, m: number): boolean => x >= m && x <= f.w - m && y >= m && y <= f.h - m;
  const wetAt = (x: number, y: number): boolean => w.wet[idx(x, y)] === 1;
  const hAt = (x: number, y: number): number => t.h[idx(x, y)] as number;
  const bridgeEnds: PtV0[] = bridges.flatMap((b) => [b.from, b.to]);

  /** Whether an item of radius `r` may stand at (x, y): the ground rules of every prop. `laneMin` overrides the corridor rule (a car sits on a verge). */
  const groundOk = (x: number, y: number, r: number, blocking: boolean, laneMin?: number): boolean => {
    if (!inside(x, y, 30 + r)) return false;
    const k = idx(x, y);
    if ((t.padDist[k] as number) < st.padRadius + 30 + r) return false;
    const laneNeed = laneMin ?? (blocking ? LANE_HALF + BLOCKING_LANE_GAP + r : LANE_HALF + 10);
    if ((t.laneDist[k] as number) < laneNeed) return false;
    if ((t.massif[k] as number) > 0.05 || (laneMin === undefined && (t.protect[k] as number) > 0.5)) return false;
    if (wetAt(x, y) || wetAt(x + r, y) || wetAt(x - r, y) || wetAt(x, y + r) || wetAt(x, y - r)) return false;
    if (Math.abs(hAt(x + CELL, y) - hAt(x - CELL, y)) > 9 || Math.abs(hAt(x, y + CELL) - hAt(x, y - CELL)) > 9) return false;
    const keep = (blocking ? 80 : 50) + r;
    for (const q of avoid) if ((q[0] - x) * (q[0] - x) + (q[1] - y) * (q[1] - y) < keep * keep) return false;
    if (net !== undefined && laneMin === undefined) { const dr = net.index.distance([x, y], 80); if (dr < (blocking ? 18 + r + 6 : inp.roadSlack === true ? 17 : 16)) return false; }
    if (river !== null && river.dist(x, y) < river.width * 0.5 + 25 + r) return false;
    for (const b of bridges) if (distSeg(x, y, b.from, b.to) < 60 + r) return false;
    if (blocking) for (const q of bridgeEnds) if ((q[0] - x) * (q[0] - x) + (q[1] - y) * (q[1] - y) < 120 * 120) return false;
    return true;
  };

  /**
   * 1.6.0: the ground rules for a building with a footprint. The far, coarse rules (start pads, lane corridor, supply sites, the river, bridges) use the circle round the box; what a
   * circle gets wrong for a building in a lot is measured on the box itself: water under any corner or edge, and the road (the box keeps `ROAD_HALF` and a margin from every road's centre
   * line, the same box the gate measures).
   */
  const groundOkBox = (b: Box, r: number): boolean => {
    const { x, y } = b;
    if (!inside(x, y, 30 + r)) return why('edge');
    const k = idx(x, y);
    if ((t.padDist[k] as number) < st.padRadius + 30 + r) return why('start');
    if ((t.laneDist[k] as number) < LANE_HALF + BLOCKING_LANE_GAP + Math.min(b.hd, b.hf)) return why('lane');
    if ((t.massif[k] as number) > 0.05 || (t.protect[k] as number) > 0.5) return why('protect');
    const spots: PtV0[] = [[x, y], ...boxCorners(b), boxPoint(b, b.hd, 0), boxPoint(b, -b.hd, 0), boxPoint(b, 0, b.hf), boxPoint(b, 0, -b.hf)];
    for (const q of spots) { if (!inside(q[0], q[1], 10)) return why('edge'); if (wetAt(q[0], q[1])) return why('water'); }
    if (Math.abs(hAt(x + CELL, y) - hAt(x - CELL, y)) > 9 || Math.abs(hAt(x, y + CELL) - hAt(x, y - CELL)) > 9) return why('slope');
    for (const q of avoid) if ((q[0] - x) * (q[0] - x) + (q[1] - y) * (q[1] - y) < (80 + r) * (80 + r)) return why('site');
    if (net !== undefined) {
      const bb = boxBounds(b, ROAD_HALF + ROAD_MARGIN);
      for (const sg of net.index.segmentsNear(bb.x0, bb.y0, bb.x1, bb.y1)) if (segBoxDist(b, sg.a, sg.b) < ROAD_HALF + ROAD_MARGIN) return why('road');
    }
    if (river !== null && river.dist(x, y) < river.width * 0.5 + 25 + r) return why('river');
    for (const br of bridges) if (distSeg(x, y, br.from, br.to) < 60 + r) return why('bridge');
    for (const q of bridgeEnds) if ((q[0] - x) * (q[0] - x) + (q[1] - y) * (q[1] - y) < 120 * 120) return why('bridgeEnd');
    return true;
  };

  interface Place { templates: readonly string[]; hard: boolean; blocking: boolean; r: number; gap: number; laneMin?: number; /** 1.6.0: the footprint (half extents), when the item is a box and not a circle of radius `r`. */ box?: Footprint }
  /** Places one item (and its images) when every image fits; returns the positions placed, or an empty list. `exact` keeps the position as given (a place's own geometry), not its image in the fundamental domain. */
  const place = (pl: Place, p0raw: PtV0, ang: number, tpl?: string, exact = false): PtV0[] => {
    if (cap()) return [];
    const p0 = exact ? p0raw : g.canon(p0raw);
    const orb = orbitOf(g, p0, snap);
    for (const o of orb) {
      if (pl.box !== undefined) {
        const bx = boxOf(o.p[0], o.p[1], g.heading(o.k, ang), pl.box);
        if (!groundOkBox(bx, pl.r)) return [];
        if (occ.conflictsBox(bx, pl.r, pl.hard, pl.gap)) { why('overlap'); return []; }
        continue;
      }
      if (!groundOk(o.p[0], o.p[1], pl.r, pl.blocking, pl.laneMin)) return [];
      if (occ.conflicts(o.p[0], o.p[1], pl.r, pl.hard, pl.gap)) return [];
    }
    for (let i = 0; i < orb.length; i++) for (let j = i + 1; j < orb.length; j++) {
      const A = (orb[i] as { p: PtV0 }).p;
      const B = (orb[j] as { p: PtV0 }).p;
      if ((A[0] - B[0]) * (A[0] - B[0]) + (A[1] - B[1]) * (A[1] - B[1]) < (2 * pl.r + pl.gap) * (2 * pl.r + pl.gap)) return [];
    }
    const template = tpl ?? (pl.templates[rng.int(0, pl.templates.length - 1)] as string);
    const placed = sink.addOrbit(template, p0, 'neutral', ang);
    placed.forEach((q, i) => {
      // a box is remembered with the heading the object was written with (the rounded one the gate reads)
      const written = sink.list[sink.list.length - placed.length + i] as { angle: number };
      occ.add(q[0], q[1], pl.r, pl.hard, pl.box === undefined ? undefined : boxOf(q[0], q[1], written.angle, pl.box));
    });
    return placed;
  };
  const rand = (): PtV0 => [rng.real(20, f.w - 20), rng.real(20, f.h - 20)];
  const pickTpl = (c: { templates: string[] }, bias: number): string => {
    // the species follow a second noise; a quarter of the time the pick is random so no region is a monoculture
    const n = c.templates.length;
    if (rng.int(0, 3) === 0) return c.templates[rng.int(0, n - 1)] as string;
    return c.templates[Math.min(n - 1, Math.max(0, Math.floor(((bias + 1) / 2) * n)))] as string;
  };

  // ── villages
  const building = cls('building');
  const large = cls('building-large');
  const fence = cls('fence');
  const villages: PtV0[] = [];
  const villageFree = (p: PtV0): boolean => villages.every((v) => (v[0] - p[0]) * (v[0] - p[0]) + (v[1] - p[1]) * (v[1] - p[1]) > 600 * 600);
  const repRoutes = lg.routes.filter((r) => r.kind === 'center' || r.kind === 'inner');
  const tangentAt = (route: { pts: PtV0[] }, d: number): { p: PtV0; t: PtV0 } => along(route.pts, d);
  const makeVillage = (centre: PtV0, tan: PtV0, side: number): boolean => {
    if (building === null || !villageFree(centre)) return false;
    const nx = -tan[1] * side;
    const ny = tan[0] * side;
    const n = rng.int(4, 9);
    const mark = { occ: occ.size_, list: sink.list.length, buildings: stats.buildings };
    const rowGap = 62;
    const step = 56;
    const baseAng = dmath.atan2(tan[1], tan[0]);
    let count = 0;
    const rowFront: PtV0[] = [];
    for (let i = 0; i < n; i++) {
      const row = i % 2;
      const along1 = (Math.floor(i / 2) - (n / 4)) * step + rng.real(-6, 6);
      const off = row * rowGap + rng.real(-4, 4);
      const p: PtV0 = [centre[0] + tan[0] * along1 + nx * off, centre[1] + tan[1] * along1 + ny * off];
      const big = large !== null && rng.int(0, 5) === 0;
      const c = big ? large : building;
      const r = Math.max(c.radius, 24);
      const ang = baseAng + rng.real(-0.08, 0.08) + (rng.int(0, 7) === 0 ? dmath.HALF_PI : 0);
      const placed = place({ templates: c.templates, hard: true, blocking: true, r, gap: 10 }, p, ang);
      if (placed.length > 0) { count++; stats.buildings += placed.length; if (row === 0) rowFront.push(p); }
    }
    if (count < 3) { occ.rollback(mark.occ); sink.list.length = mark.list; stats.buildings = mark.buildings; return false; }
    villages.push(centre);
    for (const o of orbitOf(g, g.canon(centre), snap)) villages.push(o.p);
    stats.villages++;
    // a fence along the front of the first row, whole segments with the odd gap
    if (fence !== null && rowFront.length >= 2) {
      const frontOff = -34;
      const segs = Math.min(8, Math.max(2, Math.floor(((rowFront.length - 1) * step) / FENCE_SEGMENT)));
      for (let q = 0; q < segs; q++) {
        if (rng.int(0, 5) === 0) continue;
        const along1 = (q - (segs - 1) / 2) * FENCE_SEGMENT;
        const p: PtV0 = [centre[0] + tan[0] * along1 + nx * frontOff, centre[1] + tan[1] * along1 + ny * frontOff];
        const placed = place({ templates: fence.templates, hard: true, blocking: true, r: 6, gap: 0 }, p, baseAng);
        stats.fences += placed.length;
      }
    }
    return true;
  };
  // ── 1.5.0: the buildings of the places, in their blocks and at their farmsteads (the villages of the earlier versions stand beside lanes with no street)
  const settled = net !== undefined && plan !== undefined && net.places.some((p) => p.rep.kind === 'town' || p.rep.kind === 'suburb' || p.rep.kind === 'core' || p.rep.kind === 'farm');
  // ── 1.6.0: the settlement buildings (docs/plans/maps-2050.md 4.11): boxes, facades to the street, a mix per place, a house and a barn at each farmstead
  const sc = SETTLE_CLASSES.map((n) => cls(n));
  const useBoxes = inp.settle === true && settled && net !== undefined && plan !== undefined && sc.every((c) => c !== null && c.templates.every((tp) => FOOTPRINTS[tp] !== undefined));
  if (useBoxes && net !== undefined && plan !== undefined) {
    const [cTown, cRanch, cSub, cShop, cFarm, cBarn] = sc as NonNullable<(typeof sc)[number]>[];
    const names: SettleTemplates = { townHouse: (cTown as NonNullable<typeof cTown>).templates[0] as string, ranch: (cRanch as NonNullable<typeof cRanch>).templates[0] as string, suburbHouse: (cSub as NonNullable<typeof cSub>).templates[0] as string, rowShop: (cShop as NonNullable<typeof cShop>).templates[0] as string };
    const radiusOf = new Map<string, number>();
    for (const c of sc) if (c !== null) for (const tp of c.templates) radiusOf.set(tp, c.radius);
    const buildCap = Math.max(20, Math.round(BUILDING_CAP_XL * (f.w / 4800) * (f.w / 4800)));
    const area2 = (cs: readonly Pt[]): number => { let a = 0; for (let i = 0; i < cs.length; i++) { const p = cs[i] as Pt; const q = cs[(i + 1) % cs.length] as Pt; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
    const copies = (repId: number): number => plan.images.filter((im) => im.rep === repId).length;
    const putBox = (template: string, p: PtV0, heading: number): number => {
      const placed = place({ templates: [template], hard: true, blocking: true, r: radiusOf.get(template) as number, gap: 8, box: FOOTPRINTS[template] as Footprint }, p, heading, template, true);
      if (placed.length > 0 && template === names.rowShop) stats.shops += placed.length;
      return placed.length;
    };
    const streetAt: StreetAt = (x, y) => {
      const h = net.index.nearest([x, y], 7);
      return h === null ? null : unit([h.seg.b[0] - h.seg.a[0], h.seg.b[1] - h.seg.a[1]]);
    };
    // the farmsteads keep their two buildings; the settlements share what is left of the cap, every block thinned by the same factor so that no place is left bare
    let farmDemand = 0;
    for (const pg of net.places) farmDemand += 2 * pg.farmsteads.length * copies(pg.rep.id);
    let demand = 0;
    for (const pg of net.places) {
      if (pg.rep.kind !== 'town' && pg.rep.kind !== 'suburb' && pg.rep.kind !== 'core') continue;
      const perHa = BUILD_DENSITY[pg.rep.kind].perHa;
      for (const bl of pg.blocks) demand += perHa * (area2(bl.corners) / 202500) * 1.025 * copies(pg.rep.id);
    }
    const fill = demand > Math.max(0, buildCap - farmDemand) ? Math.max(0, buildCap - farmDemand) / demand : 1;
    for (const pg of net.places) {
      const kind = pg.rep.kind;
      if (kind !== 'town' && kind !== 'suburb' && kind !== 'core') continue;
      const perHa = BUILD_DENSITY[kind].perHa;
      for (const bl of pg.blocks) {
        if (stats.buildings >= buildCap || cap()) break;
        const want = Math.max(fill < 1 ? 0 : 1, Math.round(perHa * (area2(bl.corners) / 202500) * rng.real(0.8, 1.25) * fill));
        const lots = blockLots(kind, bl.corners, names, rng, streetAt);
        // a shuffled pick of the lots: the block gets `want` buildings
        for (let i = lots.length - 1; i > 0; i--) { const j = rng.int(0, i); const tmp = lots[i] as (typeof lots)[number]; lots[i] = lots[j] as (typeof lots)[number]; lots[j] = tmp; }
        let made = 0;
        for (const lot of lots) {
          if (made >= want || stats.buildings >= buildCap || cap()) break;
          const n = putBox(lot.template, [lot.x, lot.y], lot.heading);
          if (n > 0) { made++; stats.buildings += n; }
        }
      }
    }
    // farmsteads: the house `FARM_HOUSE_OUT` beyond the end of the lane that was built (a little further when that ground is taken; beside the lane's last stretch when the way on is the
    // map's edge or water), facing the lane; the barn beside the house across the yard, its doors toward the house
    const farmhouse = (cFarm as NonNullable<typeof cFarm>).templates[0] as string;
    const barn = (cBarn as NonNullable<typeof cBarn>).templates[0] as string;
    for (const pg of net.places) {
      for (const fs of pg.farmsteads) {
        if (stats.buildings >= buildCap || cap()) break;
        const o = fs.out;
        // the lane as built: the network clipped it at water and at the map's edge, so its end is the last point along it that still has a road
        const full = dist2d(fs.at, fs.p);
        let reach = 0;
        for (let d = 12; d <= full + 6; d += 12) { const q: Pt = [fs.at[0] + o[0] * d, fs.at[1] + o[1] * d]; if (net.index.distance(q, 8) > 4) break; reach = d; }
        if (reach < 120) continue;
        const end: Pt = [fs.at[0] + o[0] * reach, fs.at[1] + o[1] * reach];
        const lat: Pt = [-o[1], o[0]];
        const sd0 = rng.int(0, 1) === 0 ? 1 : -1;
        // where the house may stand and the way its facade faces (to the lane)
        const spots: { p: PtV0; f: Pt }[] = FARM_HOUSE_OUT.map((off) => ({ p: [end[0] + o[0] * off, end[1] + o[1] * off] as PtV0, f: [-o[0], -o[1]] as Pt }));
        for (const sd of [sd0, -sd0]) for (const back of FARM_HOUSE_ALONG) spots.push({ p: [end[0] - o[0] * back + lat[0] * sd * FARM_HOUSE_SIDE, end[1] - o[1] * back + lat[1] * sd * FARM_HOUSE_SIDE] as PtV0, f: [-lat[0] * sd, -lat[1] * sd] as Pt });
        let house: { p: PtV0; f: Pt } | null = null;
        const before = { ...boxDiag };
        for (const sp of spots) {
          const n = putBox(farmhouse, sp.p, dmath.atan2(sp.f[1], sp.f[0]));
          if (n > 0) { house = sp; stats.buildings += n; break; }
        }
        if (house === null) { for (const k of Object.keys(boxDiag)) if ((boxDiag[k] as number) > (before[k] ?? 0)) farmDiag[k] = (farmDiag[k] ?? 0) + 1; continue; }
        stats.villages++;
        stats.farmsteads++;
        const sides = rng.int(0, 1) === 0 ? [1, -1] : [-1, 1];
        const hf = house.f;
        let built = false;
        const beforeBarn = { ...boxDiag };
        for (const sd of sides) {
          const wx = -hf[1] * sd;
          const wy = hf[0] * sd;
          for (const off of FARM_BARN_BESIDE) {
            const n = putBox(barn, [house.p[0] + wx * off, house.p[1] + wy * off], dmath.atan2(-wy, -wx));
            if (n > 0) { stats.buildings += n; built = true; break; }
          }
          if (built) break;
        }
        // last resort: behind the house, the barn's doors toward its back
        if (!built) { const n = putBox(barn, [house.p[0] - hf[0] * FARM_BARN_BEHIND, house.p[1] - hf[1] * FARM_BARN_BEHIND], dmath.atan2(hf[1], hf[0])); if (n > 0) { stats.buildings += n; built = true; } }
        if (!built) for (const k of Object.keys(boxDiag)) if ((boxDiag[k] as number) > (beforeBarn[k] ?? 0)) farmDiag[`barn ${k}`] = (farmDiag[`barn ${k}`] ?? 0) + 1;
      }
    }
  }
  if (settled && !useBoxes && building !== null && net !== undefined) {
    const kindOf = (k: PatchKind): { perHa: number; large: number } => (k === 'core' ? BUILD_DENSITY.core : k === 'suburb' ? BUILD_DENSITY.suburb : BUILD_DENSITY.town);
    const buildCap = Math.max(20, Math.round(BUILDING_CAP_XL * (f.w / 4800) * (f.w / 4800)));
    const area2 = (cs: readonly Pt[]): number => { let a = 0; for (let i = 0; i < cs.length; i++) { const p = cs[i] as Pt; const q = cs[(i + 1) % cs.length] as Pt; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
    const putBuilding = (c: NonNullable<typeof building>, p: PtV0, ang: number): number => {
      const r = Math.max(c.radius, 24);
      const placed = place({ templates: c.templates, hard: true, blocking: true, r, gap: 8 }, p, ang, undefined, true);
      return placed.length;
    };
    for (const pg of net.places) {
      if (pg.rep.kind === 'farm' || pg.rep.kind === 'forest') continue;
      const dens = kindOf(pg.rep.kind);
      for (const bl of pg.blocks) {
        if (stats.buildings >= buildCap || cap()) break;
        const cs = bl.corners;
        const ha = area2(cs) / 202500;
        const want = Math.max(1, Math.round(dens.perHa * ha * rng.real(0.8, 1.25)));
        interface Lot { p: PtV0; ang: number }
        const lots: Lot[] = [];
        for (let k = 0; k < 4; k++) {
          const A = cs[k] as Pt;
          const B = cs[(k + 1) % 4] as Pt;
          const len = dist2d(A, B);
          if (len < 160) continue;
          const t = unit([B[0] - A[0], B[1] - A[1]]);
          let nx = -t[1];
          let ny = t[0];
          if (nx * (bl.c[0] - A[0]) + ny * (bl.c[1] - A[1]) < 0) { nx = -nx; ny = -ny; }
          const usable = len - 2 * LOT_CORNER_GAP;
          const m = Math.floor(usable / LOT_FRONTAGE);
          for (let q = 0; q < m; q++) {
            const d = LOT_CORNER_GAP + ((q + 0.5) * usable) / m;
            lots.push({ p: [A[0] + t[0] * d + nx * LOT_SETBACK, A[1] + t[1] * d + ny * LOT_SETBACK], ang: dmath.atan2(t[1], t[0]) });
          }
        }
        // a shuffled pick of the lots: the block gets `want` buildings, some larger ones in a core
        for (let i = lots.length - 1; i > 0; i--) { const j = rng.int(0, i); const tmp = lots[i] as Lot; lots[i] = lots[j] as Lot; lots[j] = tmp; }
        let made = 0;
        for (const lot of lots) {
          if (made >= want || stats.buildings >= buildCap || cap()) break;
          const big = large !== null && rng.real(0, 1) < dens.large;
          const c = big ? large : building;
          const n = putBuilding(c, lot.p, lot.ang + (rng.int(0, 7) === 0 ? dmath.HALF_PI : 0));
          if (n > 0) { made++; stats.buildings += n; }
        }
      }
    }
    // farmsteads: a house and a barn at the end of a farm lane, turned along it
    for (const pg of net.places) {
      for (const fs of pg.farmsteads) {
        if (stats.buildings >= buildCap || cap()) break;
        const ang = dmath.atan2(fs.out[1], fs.out[0]);
        const n1 = putBuilding(building, [fs.p[0] + fs.out[0] * 40, fs.p[1] + fs.out[1] * 40], ang + dmath.HALF_PI);
        stats.buildings += n1;
        if (n1 > 0 && large !== null) stats.buildings += putBuilding(large, [fs.p[0] - fs.out[1] * 80 + fs.out[0] * 40, fs.p[1] + fs.out[0] * 80 + fs.out[1] * 40], ang);
        if (n1 > 0) stats.villages++;
      }
    }
  }
  if (building !== null && !settled) {
    const target = Math.max(1, Math.round(3 * scale));
    // by the bridges first: one village at the landing of most of them
    for (const b of bridges) {
      if (villages.length >= target * 8 || stats.villages >= target) break;
      if (rng.int(0, 9) >= 7) continue;
      const dx = b.to[0] - b.from[0];
      const dy = b.to[1] - b.from[1];
      const l = Math.sqrt(dx * dx + dy * dy);
      const ux = dx / l;
      const uy = dy / l;
      const end: PtV0 = rng.int(0, 1) === 0 ? b.from : b.to;
      const out = end === b.from ? -1 : 1;
      const side = rng.int(0, 1) === 0 ? 1 : -1;
      // beyond the landing, to one side of the lane that crosses (the lane keeps its corridor)
      const centre: PtV0 = [end[0] - ux * out * 170 + (-uy) * side * (LANE_HALF + 130), end[1] - uy * out * 170 + ux * side * (LANE_HALF + 130)];
      makeVillage(centre, [ux, uy], side);
    }
    for (let a = 0; a < target * 60 && stats.villages < target && !cap(); a++) {
      const r = repRoutes[rng.int(0, repRoutes.length - 1)];
      if (r === undefined) break;
      const len = lengthOf(r.pts);
      const d = rng.real(0.2, 0.85) * len;
      const { p, t: tan } = tangentAt(r, d);
      const side = rng.int(0, 1) === 0 ? 1 : -1;
      const off = LANE_HALF + BLOCKING_LANE_GAP + 50 + rng.real(0, 40);
      makeVillage([p[0] + tan[1] * side * off, p[1] - tan[0] * side * off], tan, -side);
    }
  }

  // ── rocks: clusters on rises, at cliff feet and along the shore
  const rock = cls('rock');
  const boulder = cls('boulder');
  if (rock !== null || boulder !== null) {
    const target = Math.round(50 * scale);
    const centres: PtV0[] = [];
    for (let a = 0; a < target * 12 && stats.rocks < target && !cap(); a++) {
      const c = rand();
      const k = idx(c[0], c[1]);
      if (k < 0 || k >= t.massif.length) continue;
      let want = 0.25;
      const m = t.massif[k] as number;
      if (m > 0.02 && m < 0.9) want += 0.6;
      for (let q = 0; q < 8; q++) if (wetAt(c[0] + 70 * dmath.cos((q * dmath.TWO_PI) / 8), c[1] + 70 * dmath.sin((q * dmath.TWO_PI) / 8))) { want += 0.4; break; }
      if (rng.real(0, 1) > want) continue;
      if (centres.some((q) => (q[0] - c[0]) * (q[0] - c[0]) + (q[1] - c[1]) * (q[1] - c[1]) < 260 * 260)) continue;
      let got = 0;
      const n = rng.int(3, 7);
      for (let i = 0; i < n; i++) {
        const big = boulder !== null && i < 2 && rng.int(0, 2) > 0;
        const c2 = big ? boulder : rock ?? boulder;
        if (c2 === null) continue;
        const ang = rng.real(0, dmath.TWO_PI);
        const d = i === 0 ? 0 : rng.real(20, 60);
        const th = rng.real(0, dmath.TWO_PI);
        const placed = place({ templates: c2.templates, hard: c2.blocking, blocking: c2.blocking, r: Math.max(6, c2.radius), gap: 6 }, [c[0] + d * dmath.cos(th), c[1] + d * dmath.sin(th)], ang);
        got += placed.length;
      }
      if (got > 0) { centres.push(c); stats.rocks += got; }
    }
  }

  // ── trees: forests from noise, single trees, a few dead ones
  const tree = cls('tree');
  const dead = cls('deadtree');
  const treePos: PtV0[] = [];
  if (tree !== null && inp.landscape === true) {
    const target = Math.round(TREES_V18 * scale * (tree.share ?? 1));
    const treeR = Math.max(6, tree.radius);
    const bushC = cls('bush');
    const seedA = noiseSeed;
    const seedEdge = (noiseSeed ^ 0x2545f491) | 0;
    const seedLine = (noiseSeed ^ 0x4cf5ad43) | 0;
    const seedSpecies = (noiseSeed ^ 0x9e3779b1) | 0;
    const seedHedge = (noiseSeed ^ 0x7f4a7c15) | 0;
    const speciesAt = (x: number, y: number): string => pickTpl(tree, fractalNoise(seedSpecies, x, y, 700, 2));
    /** One tree at p (and its images); counted in `stats.trees`. */
    const treeAt = (p: PtV0): number => {
      const tpl = speciesAt(p[0], p[1]);
      const placed = place({ templates: [tpl], hard: true, blocking: true, r: treeR, gap: 10 }, p, rng.real(0, dmath.TWO_PI), tpl);
      if (placed.length > 0) { stats.trees += placed.length; for (const q of placed) treePos.push(q); }
      return placed.length;
    };
    /** Whether p is in the fundamental domain (a line's other images are placed through the group from the one that is). */
    const inDomain = (p: PtV0): boolean => { const q = g.canon(p); return Math.abs(q[0] - p[0]) < 0.5 && Math.abs(q[1] - p[1]) < 0.5; };

    // tree lines: along the roads that join places (not the lane roads, whose corridors stay clear), in stretches, mostly on both sides
    if (net !== undefined) {
      const budget = Math.round(TREE_LINE_SHARE * target);
      let made = 0;
      for (const line of net.lines) {
        if (line.kind === 'lane' || line.kind === 'street') continue;
        const len = lengthOf(line.pts);
        if (len < 250) continue;
        for (let d = rng.real(0, 40); d < len && made < budget && !cap(); d += rng.real(TREE_LINE_STEP[0], TREE_LINE_STEP[1])) {
          const at = along(line.pts, d);
          if (fractalNoise(seedLine, at.p[0], at.p[1], 300, 2) < -0.15) continue;
          for (const side of [1, -1]) {
            if (side === -1 && rng.int(0, 2) === 0) continue;
            const off = TREE_LINE_OFFSET + rng.real(-3, 5);
            const p: PtV0 = [at.p[0] + at.t[1] * side * off, at.p[1] - at.t[0] * side * off];
            if (!inDomain(p)) continue;
            made += treeAt(p);
          }
        }
      }
    }

    // hedgerows: round the fields of a farm (its rectangle and the lines across it), a tree every few bushes, with gaps
    if (plan !== undefined && net !== undefined) {
      const budget = Math.round(HEDGE_SHARE * target);
      let made = 0;
      for (const rep of plan.reps) {
        if (rep.kind !== 'farm') continue;
        const u: PtV0 = [rep.u[0], rep.u[1]];
        const v: PtV0 = [-u[1], u[0]];
        const corner = (a: number, b: number): PtV0 => [rep.c[0] + u[0] * a * rep.hu + v[0] * b * rep.hv, rep.c[1] + u[1] * a * rep.hu + v[1] * b * rep.hv];
        const cut1 = rng.real(-0.3, 0.3);
        const cut2 = rng.real(-0.3, 0.3);
        const edges: [PtV0, PtV0][] = [[corner(-1, -1), corner(1, -1)], [corner(1, -1), corner(1, 1)], [corner(1, 1), corner(-1, 1)], [corner(-1, 1), corner(-1, -1)], [corner(cut1, -1), corner(cut1, 1)], [corner(-1, cut2), corner(1, cut2)]];
        for (const [a, b] of edges) {
          const l = dist2d(a, b);
          const tt = unit([b[0] - a[0], b[1] - a[1]]);
          for (let d = rng.real(0, HEDGE_STEP); d < l && made < budget && !cap(); d += HEDGE_STEP + rng.real(-4, 4)) {
            if (fractalNoise(seedHedge, a[0] + tt[0] * d, a[1] + tt[1] * d, 160, 2) < -0.55) continue;
            if (rng.int(0, 11) === 0) continue;
            const p: PtV0 = [a[0] + tt[0] * d + rng.real(-3, 3), a[1] + tt[1] * d + rng.real(-3, 3)];
            if (rng.int(0, 2) === 0 || bushC === null) { made += treeAt(p); } else {
              const placed = place({ templates: bushC.templates, hard: false, blocking: false, r: Math.max(5, bushC.radius), gap: 0 }, p, rng.real(0, dmath.TWO_PI));
              stats.bushes += placed.length;
            }
          }
        }
      }
    }

    // forests with dense cores and ragged edges, framing woods at the map's edge and on the outskirts, a fringe along the shore, and single trees in the open
    const thr = 0.25 - 0.5 * densityK;
    for (let a = 0; a < target * 50 && stats.trees < target && !cap(); a++) {
      const c = rand();
      const n1 = fractalNoise(seedA, c[0], c[1], 520, 3) + 0.18 * fractalNoise(seedEdge, c[0], c[1], 90, 2);
      let dens = smoothstep(thr, thr + 0.3, n1);
      let zone: PatchKind | null = null;
      if (plan !== undefined && plan.images.length > 0) {
        const z = placeAt(plan, c[0], c[1]);
        zone = z === null ? null : z.kind;
        if (z !== null) dens = z.kind === 'forest' ? Math.max(dens, 0.95) : z.kind === 'farm' ? dens * 0.05 : dens * 0.3;
        else dens *= 0.8;
      }
      const k = idx(c[0], c[1]);
      if (zone !== 'farm' && zone !== 'town' && zone !== 'suburb' && zone !== 'core') {
        const edgeD = Math.min(c[0], c[1], f.w - c[0], f.h - c[1]);
        const frame = 1 - smoothstep(300, 850, edgeD);
        const out = smoothstep(450, 1000, t.laneDist[k] as number) * smoothstep(800, 1400, t.padDist[k] as number);
        dens = Math.max(dens, 0.8 * frame * (0.55 + 0.45 * smoothstep(-0.4, 0.2, n1)), 0.5 * out * smoothstep(-0.3, 0.3, n1));
        for (let q = 0; q < 4; q++) if (wetAt(c[0] + 70 * dmath.cos((q * dmath.TWO_PI) / 4), c[1] + 70 * dmath.sin((q * dmath.TWO_PI) / 4))) { dens = Math.max(dens, 0.5); break; }
      }
      if (rng.real(0, 1) > Math.max(0.03, dens)) continue;
      if (dead !== null && rng.int(0, 24) === 0) {
        const tpl = pickTpl(dead, 0);
        const placed = place({ templates: [tpl], hard: true, blocking: true, r: 6, gap: 10 }, c, rng.real(0, dmath.TWO_PI), tpl);
        stats.deadTrees += placed.length;
        for (const q of placed) treePos.push(q);
        continue;
      }
      treeAt(c);
    }
  } else if (tree !== null) {
    const thr = 0.25 - 0.5 * densityK;
    const target = Math.round(200 * scale * (tree.share ?? 1));
    for (let a = 0; a < target * 50 && stats.trees < target && !cap(); a++) {
      const c = rand();
      const n1 = fractalNoise(noiseSeed, c[0], c[1], 520, 3);
      let dens = smoothstep(thr, thr + 0.35, n1);
      // 1.5.0: the plan decides where the forest is: dense inside a forest place, thin in a field, a few yard trees in a settlement
      if (plan !== undefined && plan.images.length > 0) {
        const z = placeAt(plan, c[0], c[1]);
        if (z !== null) dens = z.kind === 'forest' ? Math.max(dens, 0.9) : z.kind === 'farm' ? dens * 0.1 : dens * 0.35;
        else dens *= 0.7;
      }
      if (rng.real(0, 1) > Math.max(0.025, dens)) continue;
      const n2 = fractalNoise(noiseSeed ^ 0x9e3779b1, c[0], c[1], 700, 2);
      const tpl = dead !== null && rng.int(0, 24) === 0 ? pickTpl(dead, 0) : pickTpl(tree, n2);
      const isDead = dead !== null && dead.templates.includes(tpl);
      const r = isDead ? 6 : Math.max(6, tree.radius);
      const placed = place({ templates: [tpl], hard: true, blocking: true, r, gap: 10 }, c, rng.real(0, dmath.TWO_PI), tpl);
      if (placed.length > 0) {
        if (isDead) stats.deadTrees += placed.length; else stats.trees += placed.length;
        for (const q of placed) treePos.push(q);
      }
    }
  }

  // ── bushes: at the edge of trees and scattered
  const bush = cls('bush');
  if (bush !== null) {
    const target = Math.round((inp.landscape === true ? BUSHES_V18 : 120) * scale);
    for (let a = 0; a < target * 30 && stats.bushes < target && !cap(); a++) {
      let c: PtV0;
      const anchor = treePos.length > 0 && rng.int(0, 2) > 0 ? treePos[rng.int(0, treePos.length - 1)] : undefined;
      if (anchor !== undefined) { const th = rng.real(0, dmath.TWO_PI); const d = rng.real(14, 46); c = [anchor[0] + d * dmath.cos(th), anchor[1] + d * dmath.sin(th)]; } else c = rand();
      const placed = place({ templates: bush.templates, hard: false, blocking: false, r: Math.max(5, bush.radius), gap: 0 }, c, rng.real(0, dmath.TWO_PI));
      stats.bushes += placed.length;
    }
  }

  // ── cars on the verge of a road and wrecks (more near the hub)
  const car = cls('car');
  const wreck = cls('wreck');
  if (car !== null || wreck !== null) {
    const target = Math.round(20 * scale);
    let made = 0;
    // 1.5.0: parked along the streets of the places and the roads between them (a street is three times as likely as a lane road); earlier versions: beside a lane
    const roadsOf = net === undefined ? [] : net.lines.filter((l) => l.pts.length >= 2 && lengthOf(l.pts) > 160);
    const weight = (k: string): number => (k === 'street' ? 3 : 1);
    const wsum = roadsOf.reduce((a, l) => a + weight(l.kind) * lengthOf(l.pts), 0);
    for (let a = 0; a < target * 60 && made < target && !cap(); a++) {
      let p: PtV0;
      let tan: PtV0;
      let laneKind = false;
      if (net !== undefined) {
        if (roadsOf.length === 0) break;
        let pickW = rng.real(0, wsum);
        let line = roadsOf[0] as (typeof roadsOf)[number];
        for (const l of roadsOf) { pickW -= weight(l.kind) * lengthOf(l.pts); if (pickW <= 0) { line = l; break; } }
        const at = along(line.pts, rng.real(0.08, 0.92) * lengthOf(line.pts));
        p = at.p; tan = at.t; laneKind = line.kind === 'lane';
      } else {
        const r = repRoutes[rng.int(0, repRoutes.length - 1)];
        if (r === undefined) break;
        const at = tangentAt(r, rng.real(0.08, 0.92) * lengthOf(r.pts));
        p = at.p; tan = at.t;
      }
      const side = rng.int(0, 1) === 0 ? 1 : -1;
      const off = net !== undefined ? (laneKind ? 44 + rng.real(0, 10) : 25 + rng.real(0, 12)) : CAR_LANE_MIN + 6 + rng.real(0, 14);
      const c: PtV0 = [p[0] + tan[1] * side * off, p[1] - tan[0] * side * off];
      // beside a junction there is no verge: keep clear of any other road
      if (net !== undefined && net.index.distance(c, 60) < 22) continue;
      // the gate measures a car against the lane polylines themselves, not the terrain's coarse lane field
      if (net !== undefined && lg.lanes.some((l) => nearOnLine(c, l.points as Pt[]).d < CAR_LANE_MIN + 4)) continue;
      const toHub = Math.sqrt((c[0] - lg.centre[0]) * (c[0] - lg.centre[0]) + (c[1] - lg.centre[1]) * (c[1] - lg.centre[1]));
      const wantWreck = wreck !== null && (car === null || rng.real(0, 1) < (toHub < 500 ? 0.6 : 0.2));
      const c2 = wantWreck ? (wreck as NonNullable<typeof wreck>) : (car as NonNullable<typeof car>);
      const heading = dmath.atan2(tan[1], tan[0]) + (wantWreck ? rng.real(-0.6, 0.6) : rng.real(-0.05, 0.05) + (rng.int(0, 1) === 0 ? 0 : dmath.PI));
      const placed = place({ templates: c2.templates, hard: true, blocking: true, r: Math.max(8, c2.radius), gap: 24, laneMin: CAR_LANE_MIN }, c, heading);
      if (placed.length > 0) { made += placed.length; if (wantWreck) stats.wrecks += placed.length; else stats.cars += placed.length; }
    }
  }

  // ── classes the palette has that this placement does not know: the generic dart throwing
  const other = classes.filter((c) => !known.has(c.class));
  if (other.length > 0) {
    const sub: MapPaletteV0 = { ...palette, props: { [biome]: other } };
    stats.other = placeProps(g, f, sub, biome, s, t, w, st.padRadius, avoid, rng, sink);
  }
  return stats;
}
