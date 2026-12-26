// Science purchase (Milestone 6b phase 0, decision M6b-D1; docs/components/sciences.md). Ported from EA `Player::isCapableOfPurchasingScience` (Player.cpp:2634) and
// `ScienceStore::playerHasPrereqsForScience` (Science.cpp:281). The same verdict backs the `purchaseScience` command handler, the button states of the promotion panel
// (`commands/availability.ts`) and the AI's skill-set buying, so the client and the sim never disagree (decision M5-D1).

import type { CommandRejectReason, PlayerIndex, PurchaseSetDef, World } from '../contracts';

/**
 * Why `player` cannot buy `science` now, or null when it can. EA's order: an owned science is refused first, then the prerequisites (every one owned, the rank
 * sciences included), then a purchase cost of 0 ("not purchasable"), then the points. An id the ruleset does not define is `notBuildable`.
 *   - `alreadyOwned`   the player has the science;
 *   - `prerequisites`  some prerequisite science is not owned (the rank is one: `SCIENCE_Rank3` is granted at the rank);
 *   - `notBuildable`   unknown science, or one with `purchaseCost` 0 (granted, never bought);
 *   - `noPurchasePoints`  the player has fewer points than the cost;
 *   - `notBuildable`   also: a faction with generals (2050) refuses a science that is on none of the player's active ladder's sets (`activePurchaseSets`), so a general's own cards are the only ones it can buy;
 *   - `excluded`       2050 promotion cards: the player owns a science this one excludes (or one that excludes this one), so the other card was taken. Checked after the prerequisites and
 *                      before the points, so a rival is refused `excluded` even with points to spare. The rules validator requires `excludes` to be symmetric, so one side's list is enough. Zero Hour rows carry no `excludes`, so this never fires there.
 */
export function canPurchaseScience(world: World, player: PlayerIndex, science: string): CommandRejectReason | null {
  const def = world.content.sciences.get(science);
  const p = world.players[player];
  if (def === undefined || p === undefined) return 'notBuildable';
  if (p.sciences.has(science)) return 'alreadyOwned';
  if (!onActiveLadder(world, player, science)) return 'notBuildable';
  if (!def.prerequisites.every((s) => p.sciences.has(s))) return 'prerequisites';
  if (def.purchaseCost === 0) return 'notBuildable';
  for (const x of def.excludes) if (p.sciences.has(x)) return 'excluded';
  if (def.purchaseCost > p.sciencePurchasePoints) return 'noPurchasePoints';
  return null;
}

/**
 * The promotion ladder `player` buys from (2050 generals, docs/plans/2050-generals-build.md section 3): the purchase sets of the general whose upgrade the player owns, else the faction's
 * own sets (Standard, and every faction without generals). Read from the player's owned upgrades, so it adds no state; a player owning two general upgrades follows the first in the
 * faction's list. Empty for a player of no faction.
 */
export function activePurchaseSets(world: World, player: PlayerIndex): readonly PurchaseSetDef[] {
  const p = world.players[player];
  const faction = p === undefined ? undefined : world.content.factions.get(p.faction);
  if (p === undefined || faction === undefined) return [];
  for (const g of faction.generals ?? []) if (p.upgrades.has(g.upgrade)) return g.purchaseScienceSets;
  return faction.purchaseScienceSets;
}

/**
 * Whether `science` is bought from a set of the player's active ladder. True without checking for a faction with no generals (every faction of Zero Hour and today's 2050 ones), so
 * their purchases are exactly what they were; false only for a faction with generals and a science that no set of the active ladder holds.
 */
function onActiveLadder(world: World, player: PlayerIndex, science: string): boolean {
  const p = world.players[player];
  const faction = p === undefined ? undefined : world.content.factions.get(p.faction);
  if (faction === undefined || (faction.generals?.length ?? 0) === 0) return true;
  for (const set of activePurchaseSets(world, player)) {
    for (const { command } of world.content.commandSets.get(set.commandSet)?.slots ?? []) {
      const def = world.content.commands.get(command);
      if (def !== undefined && def.action === 'purchaseScience' && def.sciences[0] === science) return true;
    }
  }
  return false;
}
