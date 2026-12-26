// A player's rank table (2050). A faction may state its own (`FactionDef.ranks`); one that states none plays the ruleset's (`gameData.ranks`, all of Zero Hour).
// Everything that turns skill points into a rank, or a rank into points and sciences, reads the table through here.

import type { FactionDef, GameData, RankDef } from '../contracts';

export function rankTableOf(
  content: { readonly gameData: Pick<GameData, 'ranks'>; readonly factions: ReadonlyMap<string, Pick<FactionDef, 'ranks'>> },
  faction: string,
): readonly RankDef[] {
  return content.factions.get(faction)?.ranks ?? content.gameData.ranks;
}
