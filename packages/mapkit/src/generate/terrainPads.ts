import type { MapArmedRoleV0, PtV0 } from '@threat-command/packs';
import { CELL } from './frame';
import type { Frame } from './frame';
import type { Terrain } from './height';
import { dist } from './netgeom';
import { orbitOf } from './symmetry';
import type { SymGroup } from './symmetry';

export interface ArmedTerrainPad {
  pos: PtV0;
  radius: number;
  /** Compiled ground height on the nearest point of the original route. */
  height: number;
}

export type ArmedPadPlan = Partial<Record<MapArmedRoleV0, ArmedTerrainPad[]>>;
type PadConflict = { reason: 'pad-water-conflict' | 'pad-height-conflict'; detail: string };
export type ArmedPadResult = Partial<Record<MapArmedRoleV0, 'built' | PadConflict>>;

/**
 * The last terrain/water operation: stamp the protected floors on the replayed, eroded and carved field. In particular, do not feed a cleared massif to lake rejection sampling, or size
 * bridges on a different river. The original polygons and spans still describe the water: both the sim and 2050 renderer use ground height to cut dry land out of those polygons.
 */
export function applyArmedTerrainPads(g: SymGroup, f: Frame, t: Terrain, wet: Uint8Array, level: number, plan: ArmedPadPlan): ArmedPadResult {
  const { sx, sy, border } = f;
  const result: ArmedPadResult = {};
  const floors = new Map<number, number>();
  const padMask = new Uint8Array(t.h.length);
  const inside = (p: PtV0, pad: ArmedTerrainPad): boolean => dist(p, pad.pos) <= pad.radius;
  const world = (i: number, j: number): PtV0 => [(i - border) * CELL, (j - border) * CELL];
  const shoreOutside = (i: number, j: number, sites: ArmedTerrainPad[]): PtV0 | undefined => {
    // Changing a vertex can move the shoreline anywhere in one of its four incident cells. Only touch a wet cell if the entire cell is in a marked footprint.
    for (let b = Math.max(border, j - 1); b <= Math.min(j, border + f.cellsY - 1); b++) {
      for (let a = Math.max(border, i - 1); a <= Math.min(i, border + f.cellsX - 1); a++) {
        const k = b * sx + a;
        if (wet[k] !== 1 && wet[k + 1] !== 1 && wet[k + sx] !== 1 && wet[k + sx + 1] !== 1) continue;
        const corners = [world(a, b), world(a + 1, b), world(a, b + 1), world(a + 1, b + 1)];
        if (!sites.some((s) => corners.every((p) => inside(p, s)))) return corners[0];
      }
    }
    return undefined;
  };
  for (const role of ['droneTower', 'cannon'] as const) {
    const sites = plan[role];
    if (sites === undefined) continue;
    const proposed = new Map<number, number>();
    let failure: PadConflict | undefined;
    const orbits: ArmedTerrainPad[] = [];
    for (const site of sites) {
      if (orbits.some((p) => dist(p.pos, site.pos) < 1.5)) continue; // a rounded image belongs to the same pad orbit
      for (const { p } of orbitOf(g, site.pos)) orbits.push({ ...site, pos: p });
    }
    for (const { pos: [x, y], radius, height } of orbits) {
      // A route can cross a bridge: its underlying ground height may be below the water surface. A pad at that height cannot be dry without changing the water plan.
      if (height < level) {
        failure = { reason: 'pad-water-conflict', detail: `floor at (${x},${y}) would be ${height}, below water level ${level}` };
        break;
      }
      for (let j = Math.max(0, Math.ceil((y - radius) / CELL) + border); j <= Math.min(sy - 1, Math.floor((y + radius) / CELL) + border) && failure === undefined; j++) {
        for (let i = Math.max(0, Math.ceil((x - radius) / CELL) + border); i <= Math.min(sx - 1, Math.floor((x + radius) / CELL) + border); i++) {
          const p: PtV0 = [(i - border) * CELL, (j - border) * CELL];
          if (dist(p, [x, y]) > radius) continue;
          const k = j * sx + i;
          const shore = height === t.h[k] ? undefined : shoreOutside(i, j, sites);
          if (shore !== undefined) {
            failure = { reason: 'pad-water-conflict', detail: `pad at (${x},${y}) would change shore cell (${shore.join(',')}) beyond its legal footprint` };
            break;
          }
          const other = proposed.get(k) ?? floors.get(k);
          if (other !== undefined && other !== height) {
            failure = { reason: 'pad-height-conflict', detail: `overlapping pads at sample (${p.join(',')}) require heights ${other} and ${height}` };
            break;
          }
          proposed.set(k, height);
        }
      }
      if (failure !== undefined) break;
    }
    result[role] = failure ?? 'built';
    if (failure === undefined) for (const [k, height] of proposed) floors.set(k, height);
  }
  if (floors.size > 0) {
    for (const [k, height] of floors) {
      t.h[k] = height;
      t.massif[k] = 0;
      t.protect[k] = 1;
      wet[k] = 0;
      padMask[k] = 1;
    }
    t.armedPad = padMask;
  }
  return result;
}
