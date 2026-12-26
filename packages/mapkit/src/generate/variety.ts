// How alike generated maps look (docs/plans/maps-2050.md 4.8, "layout variety"). solar.io, 2026-10-26: "almost every map is in a star configuration". A star is bases on a ring with every lane
// meeting at one hub; this measures that, and how far apart a set of maps are in the features that make a layout read as one picture. Pure functions of source documents, so a test can
// compare the generator before and after a change and the CLI (`npm run map -- variety`) can print it.

import { dmath } from '@threat-command/sim';
import type { MapSrcV0, PtV0 } from '@threat-command/packs';

export interface LayoutSignature {
  players: number;
  /** Spread of the bases' distances from their own centroid (0 = all on one circle), as a fraction of the mean. */
  ringCv: number;
  /** Spread of the angular gaps between neighbouring bases about the centroid (0 = evenly spaced). */
  gapCv: number;
  /** The largest share of the centre lanes whose far ends meet at one point (1 = every lane through one hub). */
  hub: number;
  /** 0 none, 1 a closed ring, 2 a line across the map. */
  river: 0 | 1 | 2;
  /** Mean distance of the bases from the map edge, as a fraction of the map's side. */
  edge: number;
  /** How far the bases' centroid is from the map centre, as a fraction of the side. */
  skew: number;
  /** Walls of cliff as a share of the playable cells that the layout's own walls and massifs make impassable (from the passability raster). */
  walls: number;
}

const dist = (a: PtV0, b: PtV0): number => dmath.hypot(a[0] - b[0], a[1] - b[1]);
const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const cv = (xs: readonly number[]): number => { const m = mean(xs); return m === 0 ? 0 : Math.sqrt(mean(xs.map((x) => (x - m) * (x - m)))) / m; };

export function layoutSignature(doc: MapSrcV0, passability?: Uint8Array): LayoutSignature {
  const side = (doc.grid.samplesX - 1 - 2 * doc.grid.border) * 10;
  const starts = doc.players.map((p) => p.start);
  const n = starts.length;
  const c: PtV0 = [mean(starts.map((p) => p[0])), mean(starts.map((p) => p[1]))];
  const ang = starts.map((p) => dmath.atan2(p[1] - c[1], p[0] - c[0])).sort((a, b) => a - b);
  const gaps = ang.map((a, i) => (i + 1 < n ? (ang[i + 1] as number) - a : (ang[0] as number) + 2 * Math.PI - a));
  // the far ends of the centre lanes (the lanes are stored far end first): how many meet within 150 units of the most common one
  const ends = doc.ai.lanes.filter((l) => l.role === 'center').map((l) => l.points[0] as PtV0);
  let hub = 0;
  for (const e of ends) hub = Math.max(hub, ends.filter((o) => dist(o, e) < 150).length / Math.max(1, ends.length));
  const flows = doc.water.filter((w) => w.flow !== undefined);
  const river: 0 | 1 | 2 = flows.length === 0 ? 0 : (flows[0] as { flow: { closed: boolean } }).flow.closed ? 1 : 2;
  const edge = mean(starts.map((p) => Math.min(p[0], p[1], side - p[0], side - p[1]) / side));
  const skew = dist(c, [side / 2, side / 2]) / side;
  let walls = 0;
  if (passability !== undefined && passability.length > 0) {
    let blocked = 0;
    for (const v of passability) if (v === 1) blocked++;
    walls = blocked / passability.length;
  }
  return { players: n, ringCv: cv(starts.map((p) => dist(p, c))), gapCv: cv(gaps), hub, river, edge, skew, walls };
}

/** The picture of 1.2.0: bases on one ring, evenly spaced, every centre lane through one hub. */
export const starLike = (s: LayoutSignature): boolean => s.ringCv < 0.1 && s.gapCv < 0.35 && s.hub >= 0.99;

/** The features as a vector, each scaled to about 0..1, so a distance between two maps weighs them alike. */
const vector = (s: LayoutSignature): number[] => [Math.min(1, s.ringCv * 3), Math.min(1, s.gapCv), s.hub, s.river / 2, Math.min(1, s.edge * 4), Math.min(1, s.skew * 4), Math.min(1, s.walls * 8)];

/** Mean distance between every pair of maps' feature vectors: 0 for maps that are all one picture. */
export function varietyOf(sigs: readonly LayoutSignature[]): number {
  let sum = 0;
  let pairs = 0;
  for (let i = 0; i < sigs.length; i++) for (let j = i + 1; j < sigs.length; j++) {
    const a = vector(sigs[i] as LayoutSignature);
    const b = vector(sigs[j] as LayoutSignature);
    sum += Math.sqrt(a.reduce((t, x, k) => t + (x - (b[k] as number)) * (x - (b[k] as number)), 0));
    pairs++;
  }
  return pairs === 0 ? 0 : sum / pairs;
}
