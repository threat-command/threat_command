// AI data, derived (docs/plans/maps-2050.md 4.4): the approach paths and perimeters the skirmish AI reads, from the stored lane graph on the CURRENT terrain, so an edit to
// the ground cannot leave a stale path. The route of each lane is found by the sim's own A* (`createPathProbe`: the same grid classification, zones and search the game's
// pathfinder runs), not by a replica; the points are cell centres of that search, so every one is clear ground.
//
// Items an author edited are `locked` and kept as they are (the analyser still checks them). With `ai.auto` false nothing is derived: the lists are used as written.

import { createPathProbe, dmath } from '@threat-command/sim';
import type { MapSource, PathProbe, Vec2 } from '@threat-command/sim';
import type { MapPaletteV0, MapSrcV0, PtV0 } from '@threat-command/packs';
import { startAreaScaleOf } from '../generate/frame';

export interface DerivedAi {
  /** Waypoint paths, far end first; `name` is the label the AI looks up (`Center1`). */
  paths: { name: string; role: string; target: number; points: PtV0[] }[];
  areas: { name: string; points: PtV0[] }[];
  /** Why a lane or area could not be derived exactly (the analyser turns these into findings). */
  issues: string[];
}

/** Spacing of the waypoints on a derived path, world units (the fixture's own paths are 200 apart). */
export const PATH_SPACING = 150;
export const INNER_MARGIN = 40;
export const OUTER_MARGIN = 200;
export const DEFAULT_PAD_RADIUS = 260;

const cap = (s: string): string => (s.length === 0 ? s : s[0]!.toUpperCase() + s.slice(1));
export const labelOf = (palette: MapPaletteV0 | null, role: string): string => {
  const l = palette?.ai.labels as Record<string, string> | undefined;
  return l?.[role] ?? cap(role);
};

/** The clear cell centre nearest to `p` (rings of cells outward), or null when none lies within `maxCells`. */
export function nearestClear(probe: PathProbe, p: Vec2, maxCells = 40): Vec2 | null {
  const g = probe.grid;
  const c0x = g.cellX(p.x);
  const c0y = g.cellY(p.y);
  let best: Vec2 | null = null;
  let bestD = Infinity;
  for (let r = 0; r <= maxCells; r++) {
    if (best !== null && (r - 1) * 10 > Math.sqrt(bestD)) break;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const cx = c0x + dx;
        const cy = c0y + dy;
        if (!g.contains(cx, cy)) continue;
        const idx = g.index(cx, cy);
        const c = probe.centerOf(idx);
        if (!probe.isClear(c.x, c.y)) continue;
        const d = (c.x - p.x) * (c.x - p.x) + (c.y - p.y) * (c.y - p.y);
        if (d < bestD) { bestD = d; best = c; }
      }
    }
  }
  return best;
}

/** A regular polygon of `n` vertices around `c`, trig through the engine's own `dmath` so every engine writes the same numbers. */
export function circlePolygon(c: PtV0, radius: number, n = 16): PtV0[] {
  const out: PtV0[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k * dmath.TWO_PI) / n;
    out.push([Math.round((c[0] + radius * dmath.cos(a)) * 1000) / 1000, Math.round((c[1] + radius * dmath.sin(a)) * 1000) / 1000]);
  }
  return out;
}

/** True when the straight segment a-b stays on clear ground with one cell of room each side (so a vehicle can drive it without the pathfinder's help). */
function lineClear(probe: PathProbe, a: Vec2, b: Vec2): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.sqrt(dx * dx + dy * dy);
  const steps = Math.max(1, Math.ceil(l / 5));
  const nx = l === 0 ? 0 : -dy / l;
  const ny = l === 0 ? 0 : dx / l;
  for (let k = 0; k <= steps; k++) {
    const x = a.x + (dx * k) / steps;
    const y = a.y + (dy * k) / steps;
    if (!probe.isClear(x, y) || !probe.isClear(x + nx * 10, y + ny * 10) || !probe.isClear(x - nx * 10, y - ny * 10)) return false;
  }
  return true;
}

/**
 * Picks waypoints from the A* chain: from each chosen point, the farthest chain point within about `spacing` that the AI can drive to in a straight line over clear ground.
 * A bend is therefore a waypoint, and consecutive points are never joined across a corner of a cliff (the analyser's bar is a path no longer than 1.4 times the distance).
 */
function resample(probe: PathProbe, chain: readonly Vec2[], spacing: number): PtV0[] {
  if (chain.length === 0) return [];
  const d = (a: Vec2, b: Vec2): number => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
  const out: PtV0[] = [[chain[0]!.x, chain[0]!.y]];
  let i = 0;
  while (i < chain.length - 1) {
    let best = i + 1;
    for (let j = i + 2; j < chain.length; j++) {
      if (d(chain[i] as Vec2, chain[j] as Vec2) > spacing) break;
      if (lineClear(probe, chain[i] as Vec2, chain[j] as Vec2)) best = j;
    }
    out.push([chain[best]!.x, chain[best]!.y]);
    i = best;
  }
  return out;
}

/** Walks the control points of one lane with the real A* and returns the joined cell-centre chain; segments that cannot be searched are reported and bridged straight. */
export function routeLane(probe: PathProbe, control: readonly PtV0[], issues: string[], what: string): Vec2[] {
  const snapped: Vec2[] = [];
  for (const [x, y] of control) {
    const s = nearestClear(probe, { x, y });
    if (s === null) { issues.push(`${what}: control point (${x}, ${y}) has no clear ground within 40 cells`); continue; }
    snapped.push(s);
  }
  const chain: Vec2[] = [];
  for (let i = 0; i + 1 < snapped.length; i++) {
    const a = snapped[i] as Vec2;
    const b = snapped[i + 1] as Vec2;
    const r = probe.search(a, b);
    if (r.status !== 'found') {
      issues.push(`${what}: no path from (${a.x}, ${a.y}) to (${b.x}, ${b.y}) (${r.status})`);
      chain.push(a, b);
      continue;
    }
    for (const pt of r.points) {
      const last = chain[chain.length - 1];
      if (last === undefined || last.x !== pt.x || last.y !== pt.y) chain.push(pt);
    }
  }
  if (chain.length === 0 && snapped.length === 1) chain.push(snapped[0] as Vec2);
  return chain;
}

export function deriveAi(src: MapSrcV0, terrain: MapSource, palette: MapPaletteV0 | null): DerivedAi {
  const issues: string[] = [];
  const paths: DerivedAi['paths'] = [];
  const areas: DerivedAi['areas'] = [];
  const nameOf = (role: string, target: number): string => `${labelOf(palette, role)}${target}`;

  for (const p of src.ai.paths) if (p.locked || !src.ai.auto) paths.push({ name: nameOf(p.label, p.target), role: p.label, target: p.target, points: p.points.map(([x, y]) => [x, y] as PtV0) });
  for (const a of src.ai.areas) if (a.locked || !src.ai.auto) areas.push({ name: a.name, points: a.points.map(([x, y]) => [x, y] as PtV0) });

  if (src.ai.auto) {
    const probe = createPathProbe(terrain);
    for (const lane of src.ai.lanes) {
      if (paths.some((p) => p.role === lane.role && p.target === lane.target)) continue; // locked by hand
      const name = nameOf(lane.role, lane.target);
      const chain = routeLane(probe, lane.points, issues, name);
      if (chain.length === 0) { issues.push(`${name}: the lane produced no points`); continue; }
      paths.push({ name, role: lane.role, target: lane.target, points: resample(probe, chain, PATH_SPACING) });
    }
    // a start with no backdoor lane plays its second flank in that role (the AI's plans never meet a missing path)
    src.players.forEach((_, i) => {
      const t = i + 1;
      if (paths.some((p) => p.role === 'backdoor' && p.target === t)) return;
      const f = paths.find((p) => p.role === 'flank' && p.target === t);
      if (f !== undefined && palette !== null) paths.push({ name: nameOf('backdoor', t), role: 'backdoor', target: t, points: f.points.map(([x, y]) => [x, y] as PtV0) });
    });
    const pad = (palette?.starts.buildListRadius ?? DEFAULT_PAD_RADIUS) * (src.meta.lineage.generator === null ? 1 : startAreaScaleOf(src.meta.lineage.generator.version));
    const extX = (src.grid.samplesX - 1 - 2 * src.grid.border) * 10;
    const extY = (src.grid.samplesY - 1 - 2 * src.grid.border) * 10;
    const clip = (pts: PtV0[]): PtV0[] => pts.map(([x, y]) => [Math.min(extX, Math.max(0, x)), Math.min(extY, Math.max(0, y))] as PtV0);
    src.players.forEach((pl, i) => {
      const t = i + 1;
      if (!areas.some((a) => a.name === `InnerPerimeter${t}`)) areas.push({ name: `InnerPerimeter${t}`, points: circlePolygon(pl.start, pad + INNER_MARGIN) });
      if (!areas.some((a) => a.name === `OuterPerimeter${t}`)) areas.push({ name: `OuterPerimeter${t}`, points: clip(circlePolygon(pl.start, pad + INNER_MARGIN + OUTER_MARGIN)) });
    });
    if (!areas.some((a) => a.name === 'CombatZone')) {
      // the centre node: where the centre lanes begin (their far end)
      const centres = src.ai.lanes.filter((l) => l.role === 'center');
      const cx = centres.length === 0 ? extX / 2 : centres.reduce((s, l) => s + (l.points[0] as PtV0)[0], 0) / centres.length;
      const cy = centres.length === 0 ? extY / 2 : centres.reduce((s, l) => s + (l.points[0] as PtV0)[1], 0) / centres.length;
      areas.push({ name: 'CombatZone', points: clip(circlePolygon([cx, cy], Math.max(200, Math.min(extX, extY) * 0.15), 12)) });
    }
  }
  return { paths, areas, issues };
}
