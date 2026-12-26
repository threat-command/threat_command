// The player-level button sets (Milestone 6b WP-D, plan 7): the general's promotion panel (the faction's three science-purchase command sets) and the power shortcut bar (its
// `powerShortcutSet`). Neither belongs to a selected object, so `commandButtons` cannot answer them; the verdicts are the availability ones all the same
// (`scienceStatus`, `shortcutStatus`), so the panel and the `purchaseScience` / `specialPowerShortcut` command handlers never disagree (decision M5-D1).

import type { BattlePlanKind, CommandButtonView, CommandDef, ObjectId, PlayerIndex, World } from '../contracts';
import { scienceStatus, shortcutStatus } from '../commands/availability';
import type { ButtonStatus } from '../commands/availability';
import { activePurchaseSets } from '../player/science';
import { battlePlanOf } from '../battlePlan';
import { hasStatus } from '../core/status';

export interface PurchaseSetView {
  /** The rank the set opens at: 1, 3 or 5 for Zero Hour (EA's `Rank8` set), 1 to 5 for a 2050 ladder. */
  rank: 1 | 2 | 3 | 4 | 5;
  commandSet: string;
  /** Every button of the set, in slot order; a button of a set the player's rank has not reached is `hidden` with the reason `prerequisites`. */
  buttons: CommandButtonView[];
}

export interface PlayerPanelView {
  purchase: PurchaseSetView[];
  /** The buttons of the faction's shortcut set (action `specialPowerFromShortcut`), in slot order. */
  shortcuts: CommandButtonView[];
  /** The player's battle plan (Strategy Center / the 2050 Ops Center doctrines); null while the player has no object with a `battlePlan` module. */
  battlePlan: PlayerBattlePlanView | null;
}

/** What the HUD needs of the player's battle plan: read from the modules, never written (the sim emits no `battlePlanChanged`). */
export interface PlayerBattlePlanView {
  /** The plan counted for the player now (a module `active`), else null. */
  active: BattlePlanKind | null;
  /** The plan chosen and still unpacking, or the one being switched to; null when none is on its way. */
  pending: BattlePlanKind | null;
  /** The objects with a battle-plan module, for a shortcut-bar click to command. */
  sources: ObjectId[];
}

/** The local player's battle plan from its objects' `battlePlan` modules; null without any. */
export function playerBattlePlan(world: World, player: PlayerIndex): PlayerBattlePlanView | null {
  let active: BattlePlanKind | null = null;
  let pending: BattlePlanKind | null = null;
  const sources: ObjectId[] = [];
  for (const o of world.objects()) {
    if (o.owner !== player || hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'underConstruction')) continue;
    const center = battlePlanOf(o);
    if (center === undefined) continue;
    sources.push(o.id);
    const st = center.state();
    const a = center.activePlan();
    if (a !== null && active === null) active = a;
    if (st.desired !== null && st.desired !== a && pending === null) pending = st.desired;
  }
  return sources.length === 0 ? null : { active, pending, sources };
}

function viewOf(slot: number, def: CommandDef, status: ButtonStatus): CommandButtonView {
  const view: CommandButtonView = { slot, command: def.id, action: def.action, state: status.state };
  if (status.state !== 'active' && status.reason !== undefined) view.reason = status.reason;
  if (status.missing !== undefined) view.missing = status.missing;
  return view;
}

/** The promotion panel's and the shortcut bar's buttons for `player` and their sim verdicts; empty for a faction (or a ruleset) without the sets. */
export function playerPanel(world: World, player: PlayerIndex): PlayerPanelView {
  const faction = world.content.factions.get(world.players[player]?.faction ?? '');
  const purchase: PurchaseSetView[] = [];
  for (const set of activePurchaseSets(world, player)) {
    const slots = world.content.commandSets.get(set.commandSet)?.slots ?? [];
    const buttons: CommandButtonView[] = [];
    for (const { slot, command } of slots) {
      const def = world.content.commands.get(command);
      if (def === undefined || def.action !== 'purchaseScience') continue;
      buttons.push(viewOf(slot, def, scienceStatus(world, player, def)));
    }
    purchase.push({ rank: set.rank, commandSet: set.commandSet, buttons });
  }
  const shortcuts: CommandButtonView[] = [];
  const shortcutSet = faction?.powerShortcutSet == null ? undefined : world.content.commandSets.get(faction.powerShortcutSet);
  for (const { slot, command } of shortcutSet?.slots ?? []) {
    const def = world.content.commands.get(command);
    if (def === undefined || def.action !== 'specialPowerFromShortcut') continue;
    shortcuts.push(viewOf(slot, def, shortcutStatus(world, player, def)));
  }
  return { purchase, shortcuts, battlePlan: playerBattlePlan(world, player) };
}
