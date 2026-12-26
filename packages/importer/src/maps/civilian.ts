// `gen.map/2` names the player that owns a map's neutral and civilian objects (`civilianPlayer`, `docs/formats/maps-v2.md`, decision M6b-D2). A map file does not say
// which of its players is the civilian one: it is the one whose faction template has `Side = Civilian` (FactionCivilian), so the importer passes that test to
// `upgradeMapV1(map, isCivilian)` when it writes the map. The AI and the owner-change kernel use the name to tell the civilian side from a faction.

import type { MapV0 } from '@threat-command/packs';
import type { FactionTable } from './players';

/** The test `upgradeMapV1` takes: the map player is the civilian one. */
export type IsCivilianPlayer = (player: MapV0['players'][number]) => boolean;

/** A player is the civilian one when its faction (a `zh.<PlayerTemplate>` id of the map's players) has the civilian side. */
export function civilianTest(factions: FactionTable): IsCivilianPlayer {
  const sideOf = new Map([...factions.values()].map((f) => [f.id, f.side]));
  return (player) => player.faction !== null && sideOf.get(player.faction) === 'civilian';
}
