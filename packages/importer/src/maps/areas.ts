// Polygon triggers into `gen.map/1` `areas` (plan 7.3 item 5, decision M6-D3): the skirmish perimeters `InnerPerimeter<n>` / `OuterPerimeter<n>` (one per start
// position, 64 official maps), `CombatZone` (65 of 116), and the water areas. Scripts name them (`[Skirmish]MyInnerPerimeter` is `InnerPerimeter<n>` of the
// player's start position; `CombatZone` is the map's own), and the sim looks a trigger up by name, first match (`ScriptEngine::getQualifiedTriggerAreaByName`),
// so a repeated name keeps the first polygon. EA already deleted polygons of fewer than two points when it read the file (`parsePolygons`); the validator wants
// at least three, so a two-point line is not an area either.
import type { RawMap } from '@threat-command/formats';
import type { MapAreaV1 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { diagInfo } from '../diagnostics';
import { f32 } from './floats';

export interface AreasBuild {
  areas: MapAreaV1[];
  diagnostics: Diagnostic[];
  /** Polygons left out, by reason (for the import report). */
  dropped: { unnamed: number; duplicate: number; fewPoints: number };
}

export function convertAreas(raw: Pick<RawMap, 'polygons'>): AreasBuild {
  const areas: MapAreaV1[] = [];
  const diagnostics: Diagnostic[] = [];
  const dropped = { unnamed: 0, duplicate: 0, fewPoints: 0 };
  const seen = new Set<string>();
  for (const p of raw.polygons) {
    if (p.name === '') { dropped.unnamed++; continue; }
    if (p.points.length < 3) { dropped.fewPoints++; continue; }
    if (seen.has(p.name)) {
      dropped.duplicate++;
      diagnostics.push(diagInfo('area-duplicate', `polygon trigger "${p.name}" is defined more than once; the first is kept, as a script's lookup finds it`));
      continue;
    }
    seen.add(p.name);
    areas.push({ name: p.name, points: p.points.map((q) => [f32(q[0]), f32(q[1])] as [number, number]), water: p.isWater, river: p.isWater && p.isRiver });
  }
  return { areas, diagnostics, dropped };
}
