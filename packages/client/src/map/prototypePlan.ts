// Grouping a map's placements into prototypes. Pure; no Babylon.
// A prototype is one drawable shape: (object id, the conditions the map puts on it, house colour). Every placement of the same prototype
// becomes a thin instance of the same merged meshes.
import type { MapLookV0, MapObjectV0, MapV0 } from '@threat-command/packs';
import { parseHouseColor, type HouseColor } from '../render/houseColor';
import { mapConditions } from './stateForMap';

export interface PrototypeKey {
  objectId: string;
  snow: boolean;
  night: boolean;
  /** House colour of the placement's owner; null when it has no owner or no colour (EA then applies none). */
  color: HouseColor | null;
}

export const keyString = (k: PrototypeKey): string => `${k.objectId}|${k.snow ? 's' : '-'}${k.night ? 'n' : '-'}|${k.color === null ? 'none' : (k.color & 0xffffff).toString(16).padStart(6, '0')}`;
/** The key of the same shape whatever the colour: used once a prototype turns out to have no colour-sensitive parts. */
export const colorlessKeyString = (k: PrototypeKey): string => keyString({ ...k, color: null });

export interface PlacedObject { index: number; object: MapObjectV0; key: PrototypeKey }

/** The house colour of the player owning a placement: team -> player -> `look.playerColors`. */
export function ownerColor(map: Pick<MapV0, 'teams'>, look: Pick<MapLookV0, 'playerColors'>, team: number | null): HouseColor | null {
  if (team === null) return null;
  const player = map.teams[team]?.player;
  if (player === undefined) return null;
  return parseHouseColor(look.playerColors[player] ?? null);
}

/** One entry per placeable object, in file order, with the prototype it belongs to. */
export function planPlacements(map: Pick<MapV0, 'objects' | 'teams' | 'weather'>, look: Pick<MapLookV0, 'playerColors' | 'timeOfDay'>): PlacedObject[] {
  return map.objects.map((object, index) => {
    const conds = mapConditions({ weather: map.weather, timeOfDay: look.timeOfDay, objectSnow: object.snowModels, objectNight: object.nightModels });
    return {
      index, object,
      key: { objectId: object.object, snow: conds.has('snow'), night: conds.has('night'), color: ownerColor(map, look, object.team) },
    };
  });
}

/** Distinct (object, conditions, colour) groups in first-seen order, with the placement indices of each. */
export function groupByPrototype(placed: readonly PlacedObject[]): Array<{ key: PrototypeKey; placements: PlacedObject[] }> {
  const groups = new Map<string, { key: PrototypeKey; placements: PlacedObject[] }>();
  for (const p of placed) {
    const s = keyString(p.key);
    let g = groups.get(s);
    if (!g) { g = { key: p.key, placements: [] }; groups.set(s, g); }
    g.placements.push(p);
  }
  return [...groups.values()];
}
