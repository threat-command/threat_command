// The lookbook's measures (docs/plans/maps-quality.md section 3): what a generated map looks like in numbers, read from its source folder alone, so the same function measures a
// map of any generator version and a hand-made one. Units are world units; "km2" is 1,000 x 1,000 units (the plan's and the Zero Hour survey's unit).

import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import { dmath } from '@threat-command/sim';
import type { MapSrcFolder } from '../source/folder';
import { CELL, START_AREA_SCALE } from '../generate/frame';
import { padRadiusOf } from '../generate/starts';
import { nearOnLine } from '../generate/netgeom';

/** The classes of a palette that count as a tree, a building, or a small prop. */
export const TREE_CLASSES = ['tree', 'deadtree'] as const;
export const BUILDING_CLASSES = ['building', 'building-large', 'town-house', 'ranch', 'suburb-house', 'row-shop', 'farmhouse', 'barn'] as const;
export const SMALL_PROP_CLASSES = ['fence', 'car', 'wreck', 'bush'] as const;

export interface MapMeasures {
  /** Playable area in km2 (1,000 x 1,000 units), and the dry part of it. */
  areaKm2: number; dryKm2: number;
  trees: number;
  /** Trees per km2 of dry playable ground. */
  treesPerKm2: number;
  buildings: number;
  /** Buildings within 1,000 of a lane. */
  buildingsNearLane: number;
  smallProps: number;
  /** Share of playable samples painted with the worn-ground slot (the biome's dirt). */
  dirtShare: number;
  /** Total road length, and the share of it more than 1,400 from every base and every lane. */
  roadLength: number;
  roadFarShare: number;
  /** Share of the playable area within 1,000 of a base or of a lane. */
  coverage: number;
  /** The least distance from a base's centre to the map's edge, less its pad radius: the ground behind the base. */
  backRoom: number;
  objects: number;
}

const WORN = 2;

export function measureMap(folder: MapSrcFolder, palette: MapPaletteV0): MapMeasures {
  const doc = folder.doc;
  const { samplesX: sx, samplesY: sy, border } = doc.grid;
  const w = (sx - 1 - 2 * border) * CELL;
  const h = (sy - 1 - 2 * border) * CELL;
  const classOf = new Map<string, string>();
  for (const cls of palette.props[doc.meta.biome] ?? []) for (const t of cls.templates) classOf.set(t, cls.class);
  const countOf = (names: readonly string[]): PtV0[] => doc.objects.filter((o) => names.includes(classOf.get(o.template) ?? '')).map((o) => o.pos);
  const trees = countOf(TREE_CLASSES).length;
  const buildings = countOf(BUILDING_CLASSES);
  const smallProps = countOf(SMALL_PROP_CLASSES).length;
  const lanes = doc.ai.lanes.map((l) => l.points as PtV0[]);
  const starts = doc.players.map((p) => p.start);
  const nearLane = (p: PtV0): number => { let d = Infinity; for (const l of lanes) d = Math.min(d, nearOnLine(p, l).d); return d; };
  const nearBase = (p: PtV0): number => { let d = Infinity; for (const s of starts) d = Math.min(d, dmath.hypot(p[0] - s[0], p[1] - s[1])); return d; };
  const nearBoth = (p: PtV0): number => Math.min(nearLane(p), nearBase(p));

  // coverage and the dry area, on a 100-unit lattice
  let covered = 0; let total = 0; let wet = 0;
  const water = doc.water.map((wt) => wt.points);
  const inWater = (p: PtV0): boolean => {
    for (const poly of water) {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i] as PtV0; const b = poly[j] as PtV0;
        if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
      }
      if (inside) return true;
    }
    return false;
  };
  for (let y = 50; y < h; y += 100) for (let x = 50; x < w; x += 100) {
    total++;
    if (nearBoth([x, y]) <= 1000) covered++;
    if (inWater([x, y])) wet++;
  }
  // dirt: the worn slot's share of the playable samples (every second one)
  let worn = 0; let samples = 0;
  const cells = sx - 1 - 2 * border;
  for (let j = border; j < border + cells; j += 2) for (let i = border; i < border + cells; i += 2) { samples++; if (folder.paint[j * sx + i] === WORN) worn++; }
  void sy;

  let roadLength = 0; let far = 0;
  for (const r of doc.roads) {
    const pts = r.points;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i] as PtV0; const b = pts[i + 1] as PtV0;
      const l = dmath.hypot(b[0] - a[0], b[1] - a[1]);
      roadLength += l;
      const m: PtV0 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (nearBoth(m) > 1400) far += l;
    }
  }
  const pad = padRadiusOf(palette, START_AREA_SCALE);
  let backRoom = Infinity;
  for (const s of starts) backRoom = Math.min(backRoom, Math.min(s[0], s[1], w - s[0], h - s[1]) - pad);
  const areaKm2 = (w * h) / 1e6;
  const dryKm2 = areaKm2 * (1 - (total === 0 ? 0 : wet / total));
  return {
    areaKm2, dryKm2, trees, treesPerKm2: dryKm2 === 0 ? 0 : trees / dryKm2,
    buildings: buildings.length, buildingsNearLane: buildings.filter((p) => nearLane(p) <= 1000).length, smallProps,
    dirtShare: samples === 0 ? 0 : worn / samples, roadLength, roadFarShare: roadLength === 0 ? 0 : far / roadLength,
    coverage: total === 0 ? 0 : covered / total, backRoom, objects: doc.objects.length,
  };
}

export interface LookbookSpotAt { x: number; y: number }

/**
 * The four fixed camera spots of the lookbook's in-game shots, from the map alone: the first base; the lane crossing nearest the middle of the map (the middle itself where the lanes
 * never cross); the outskirts (the dry point farthest from every base and lane, 400 or more from the edge); and the middle of the map for the fully zoomed-out view.
 */
export function spotsOf(folder: MapSrcFolder): Record<'base' | 'lane-crossing' | 'outskirts' | 'zoomed-out', LookbookSpotAt> {
  const doc = folder.doc;
  const { samplesX: sx, border } = doc.grid;
  const w = (sx - 1 - 2 * border) * CELL;
  const h = w;
  const mid: PtV0 = [w / 2, h / 2];
  const start = doc.players[0]?.start ?? mid;
  const lanes = doc.ai.lanes.map((l) => l.points as PtV0[]);
  let cross: PtV0 | null = null; let best = Infinity;
  for (let a = 0; a < lanes.length; a++) for (let b = a + 1; b < lanes.length; b++) {
    const A = lanes[a] as PtV0[]; const B = lanes[b] as PtV0[];
    for (let i = 0; i + 1 < A.length; i++) for (let j = 0; j + 1 < B.length; j++) {
      const p = A[i] as PtV0; const q = A[i + 1] as PtV0; const r = B[j] as PtV0; const s = B[j + 1] as PtV0;
      const d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]);
      if (Math.abs(d) < 1e-9) continue;
      const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d;
      const u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d;
      if (t <= 0.02 || t >= 0.98 || u <= 0.02 || u >= 0.98) continue;
      const x: PtV0 = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
      const dm = dmath.hypot(x[0] - mid[0], x[1] - mid[1]);
      if (dm < best) { best = dm; cross = x; }
    }
  }
  const starts = doc.players.map((p) => p.start);
  const nearAny = (p: PtV0): number => {
    let d = Infinity;
    for (const s of starts) d = Math.min(d, dmath.hypot(p[0] - s[0], p[1] - s[1]));
    for (const l of lanes) d = Math.min(d, nearOnLine(p, l).d);
    return d;
  };
  let out: PtV0 = mid; let far = -1;
  for (let y = 400; y <= h - 400; y += 100) for (let x = 400; x <= w - 400; x += 100) {
    const d = nearAny([x, y]);
    if (d > far) { far = d; out = [x, y]; }
  }
  const at = (p: PtV0): LookbookSpotAt => ({ x: Math.round(p[0]), y: Math.round(p[1]) });
  return { base: at(start), 'lane-crossing': at(cross ?? mid), outskirts: at(out), 'zoomed-out': at(mid) };
}
