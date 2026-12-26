// Command availability (plan 6.2, decision M5-D1; docs/components/command-availability.md). One function per button type,
// shared by the command handlers (`commands/handlers.ts`) and the control bar's `ui/query.ts`, so the client and the sim
// never disagree: a command is accepted exactly when its button is `active`.
// Ported from EA `ControlBar::getCommandAvailability` (ControlBarCommand.cpp:1017-1420), `BuildAssistant::canMakeUnit` /
// `isPossibleToMakeUnit` (BuildAssistant.cpp:1243-1349), `Player::canBuild` / `canBuildMoreOfType` (Player.cpp:2886-2956) and
// `ProductionPrerequisite::isSatisfied` (ProductionPrerequisite.cpp:155).
//
// Deviation from EA's logic, which does not look at disabled flags when a command arrives (only the control bar does): the
// handlers use the same verdict, so a disabled or underpowered producer refuses commands the bar greys out.

import { disabledBit, lineCapOf, ownTargetsOf, selectionCapOf } from '@threat-command/packs/sim';
import type {
  ButtonState, CommandDef, CommandRejectReason, CommandSetDef, MissingPrerequisite, ObjectId, PlayerIndex, PrerequisiteDef, SimContent, SimObject, TemplateDef, UpgradeDef, World,
} from '../contracts';
import { equivalentDefs } from '../content/equivalent';
import { packedAs } from '../combat/pack';
import { hasStatus } from '../core/status';
import { wouldUpgrade } from '../core/upgradeMux';
import { countCompleted } from '../player/economy';
import { activePurchaseSets, canPurchaseScience } from '../player/science';
import { chinookDropOf } from '../ai/chinookDrop';
import { updateTargetVerdict } from '../power/updateSlot';
import { captureAllowed } from '../specialAbility/captureTarget';
import { productionOf } from '../production/runtime';
import { canAffordScrap, scrapPriceOf } from '../production/scrapPrice';
import { weaponButtonStatus } from './weaponStatus';
import { poweredWeaponModeOf } from '../upkeep/poweredWeaponMode';
import { weaponModeOf } from '../combat/weaponMode';
import type { Exchange } from '../supply/exchange';

export interface ButtonStatus {
  state: ButtonState;
  reason?: CommandRejectReason;
  /** A shortcut with no source: the structures that would fire it. */
  missing?: MissingPrerequisite[];
}

const ACTIVE: ButtonStatus = { state: 'active' };
const hidden = (reason: CommandRejectReason): ButtonStatus => ({ state: 'hidden', reason });
const restricted = (reason: CommandRejectReason): ButtonStatus => ({ state: 'restricted', reason });

/** Ruleset actions that need nothing from the sim: always available, as the fall-through of EA's switch. */
const ALWAYS_AVAILABLE = new Set(['stop', 'guard', 'guardFlyingUnitsOnly', 'guardWithoutPursuit', 'guardZone', 'attackMove', 'none']);
/** The special-power buttons: a disabled or unfinished source refuses them with `sourceDisabled`. */
const POWER_ACTIONS = new Set(['specialPower', 'specialPowerFromShortcut', 'specialPowerConstruct', 'specialPowerConstructFromShortcut']);
/** Actions a disabled object can still use (ControlBarCommand.cpp:1088-1094; `stop` and `switchWeapon` are outside M5). */
const WORKS_WHILE_DISABLED = new Set(['sell', 'evacuate', 'exitContainer', 'setRallyPoint', 'stop', 'switchWeapon']);
/** The starts of a unit's own ability that a silence stops (combat/silence.ts): the tap, the latch, the hijack and the sabotage. */
const SILENCED_ACTIONS: ReadonlySet<string> = new Set(['tapBuilding', 'latchOnto', 'hijackVehicle', 'sabotageBuilding']);

/**
 * Whether a silenced object may not start this command: a unit ability (a power that is an `Ability_` of a unit or building, the 2050 ids; the `Power_` ones are the player's, fired from a
 * building's bar: superweapons and card powers, which a silence does not stop), or one of `SILENCED_ACTIONS`. Weapons, movement, production and the rest are not refused.
 */
export function startsUnitAbility(cmd: CommandDef): boolean {
  if (SILENCED_ACTIONS.has(cmd.action)) return true;
  return POWER_ACTIONS.has(cmd.action) && cmd.specialPower !== null && cmd.specialPower.includes('.Ability_');
}

// ---- the roster filter (Milestone 6, decision M6-D4) ----------------------------------------------------------------------

/**
 * True when no roster is set or `id` is in it. The control bar, the command handlers and the AI (`WorldQueries.inRoster`, the same
 * verdict functions below) all ask this, so a computer player cannot build what a human cannot (docs/components/roster-filter.md).
 */
export function inRoster(content: Pick<SimContent, 'roster'>, kind: 'object' | 'upgrade', id: string): boolean {
  const roster = content.roster;
  if (roster === null) return true;
  return (kind === 'object' ? roster.objects : roster.upgrades).has(id);
}

// ---- command sets ---------------------------------------------------------------------------------------------------

export function commandSetOf(world: World, obj: SimObject): CommandSetDef | undefined {
  return obj.commandSet === null ? undefined : world.content.commandSets.get(obj.commandSet);
}

/** The `unitBuild` or `dozerConstruct` button of the object's command set that builds `template` (BuildAssistant.cpp:1273-1284). */
export function buildButton(world: World, obj: SimObject, template: string): CommandDef | undefined {
  const set = commandSetOf(world, obj);
  if (set === undefined) return undefined;
  let found: CommandDef | undefined;
  for (const { command } of set.slots) {
    const def = world.content.commands.get(command);
    if (def !== undefined && (def.action === 'unitBuild' || def.action === 'dozerConstruct') && def.object === template) found = def;
  }
  return found;
}

/** Any button of the object's command set that names `upgrade` (EA `Object::canProduceUpgrade`). */
export function upgradeButton(world: World, obj: SimObject, upgrade: string): CommandDef | undefined {
  const set = commandSetOf(world, obj);
  if (set === undefined) return undefined;
  for (const { command } of set.slots) {
    const def = world.content.commands.get(command);
    if (def !== undefined && def.upgrade === upgrade && (def.action === 'playerUpgrade' || def.action === 'objectUpgrade')) return def;
  }
  return undefined;
}

export function actionButton(world: World, obj: SimObject, action: string): CommandDef | undefined {
  const set = commandSetOf(world, obj);
  if (set === undefined) return undefined;
  for (const { command } of set.slots) {
    const def = world.content.commands.get(command);
    if (def !== undefined && def.action === action) return def;
  }
  return undefined;
}

// ---- prerequisites, counts, limits ------------------------------------------------------------------------------------

const alive = (o: SimObject): boolean => !hasStatus(o.status, 'destroyed');

/**
 * `ProductionPrerequisite::isSatisfied`: every science owned, and a completed object of each prerequisite group (under construction does not count). 2050 addition:
 * an `{ upgrade }` entry holds while the player owns that player upgrade (`PlayerState.upgrades`; in production does not count), and a `{ withoutUpgrade }` entry holds while the player does not
 * (a 2050 general's upgrade removes the object from its roster).
 */
export function prerequisitesMet(world: World, owner: PlayerIndex, template: TemplateDef): boolean {
  const player = world.players[owner];
  if (player === undefined) return false;
  const ok = (p: PrerequisiteDef): boolean =>
    'science' in p ? player.sciences.has(p.science) : 'upgrade' in p ? player.upgrades.has(p.upgrade) : 'withoutUpgrade' in p ? !player.upgrades.has(p.withoutUpgrade) : p.anyOfObjects.some((id) => countCompleted(world, owner, id) > 0);
  return template.prerequisites.every(ok);
}

/**
 * What `prerequisitesMet` finds unmet, in the template's order, for the bar to name (UI query data only; reads, never writes): a science the player lacks, an object group with
 * no completed member (under construction does not count), a player upgrade not yet owned, a player upgrade owned that the template forbids. Empty exactly when `prerequisitesMet` holds.
 */
export function missingPrerequisites(world: World, owner: PlayerIndex, template: TemplateDef): MissingPrerequisite[] {
  const player = world.players[owner];
  if (player === undefined) return [];
  const out: MissingPrerequisite[] = [];
  for (const p of template.prerequisites) {
    if ('science' in p) { if (!player.sciences.has(p.science)) out.push({ kind: 'science', id: p.science }); }
    else if ('upgrade' in p) { if (!player.upgrades.has(p.upgrade)) out.push({ kind: 'upgrade', id: p.upgrade }); }
    else if ('withoutUpgrade' in p) { if (player.upgrades.has(p.withoutUpgrade)) out.push({ kind: 'withoutUpgrade', id: p.withoutUpgrade }); }
    else if (!p.anyOfObjects.some((id) => countCompleted(world, owner, id) > 0)) out.push({ kind: 'objects', ids: [...p.anyOfObjects] });
  }
  return out;
}

/**
 * `missingPrerequisites` followed down the chain: an unmet object group is preceded by what its first buildable member still needs, and so on, deepest first, so a Hailstorm
 * (Workshop, which needs a Chop Shop, which needs a Cache) reads "Cache, Chop Shop, Workshop" and not just "Workshop". A group that is unmet because the player has none of it and can build
 * none of it (every member `buildable: no` or denied by the mission) stands alone. Each object group appears once. UI query data only.
 */
export function missingPrerequisiteChain(world: World, owner: PlayerIndex, template: TemplateDef): MissingPrerequisite[] {
  const out: MissingPrerequisite[] = [];
  const seen = new Set<string>();
  const walk = (t: TemplateDef, depth: number): void => {
    for (const m of missingPrerequisites(world, owner, t)) {
      if (m.kind !== 'objects') { out.push(m); continue; }
      const key = m.ids.join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      const host = depth < 8 ? m.ids.map((id) => world.content.template(id)).find((h): h is TemplateDef => h !== undefined && h.buildable !== 'no' && !(owner === 1 && world.missionSpec !== undefined && missionDenies(world, h))) : undefined;
      if (host !== undefined) walk(host, depth + 1);
      out.push(m);
    }
  };
  walk(template, 0);
  return out;
}

/**
 * The first `{ upgrade }` prerequisite the player lacks, but only when it is the ONLY kind of prerequisite unmet (an unmet science or object group is the plain `prerequisites`
 * refusal, which the bar words generally); null otherwise. This is what makes the refusal `needsUpgrade` and what the bar's `requires` names.
 */
export function missingUpgradePrerequisite(world: World, owner: PlayerIndex, template: TemplateDef): string | null {
  const player = world.players[owner];
  if (player === undefined) return null;
  let missing: string | null = null;
  for (const p of template.prerequisites) {
    if ('upgrade' in p) {
      if (missing === null && !player.upgrades.has(p.upgrade)) missing = p.upgrade;
    } else if (!prerequisitesMet(world, owner, { ...template, prerequisites: [p] })) return null;
  }
  return missing;
}

/** Objects of the player that count against `maxSimultaneousOfType` (EA `countExisting`): same template or link key, plus queued units of that type. */
export function countAgainstLimit(world: World, owner: PlayerIndex, template: TemplateDef, pooled = true): number {
  const isStructure = template.kinds.includes('structure');
  let count = 0;
  for (const o of world.objects()) {
    if (o.owner !== owner || !alive(o) || hasStatus(o.status, 'dying')) continue;
    const t = packedAs(world, o) ?? o.template; // a packed Caravan counts as the structure it will unpack into
    if (t.id === template.id || equivalentDefs(t, template) || (pooled && template.maxSimultaneousLinkKey !== null && t.maxSimultaneousLinkKey === template.maxSimultaneousLinkKey)) count++;
    if (!isStructure) count += productionOf(o)?.countUnitInQueue(template.id) ?? 0;
  }
  return count;
}

/**
 * `Player::canBuildMoreOfType`. A template flagged `maxSimultaneousBySuperweaponRule` (Zero Hour's superweapons) takes its limit from the match's
 * `superweaponRestriction` (EA `getMaxSimultaneousOfType`), and its link key pools the count across the player's superweapons. With no restriction set it keeps
 * its own `maxSimultaneousOfType` (0 for the stock superweapons: unlimited; 1 for the Blackout, whose own limit stands) and counts its own template only. A match created with `noSuperweapons`
 * refuses every such template to every player.
 */
export function canBuildMoreOfType(world: World, owner: PlayerIndex, template: TemplateDef): boolean {
  if (template.maxSimultaneousBySuperweaponRule && world.noSuperweapons) return false; // a "Superweapons: None" match
  const restricted = template.maxSimultaneousBySuperweaponRule && (world.superweaponRestriction ?? 0) > 0;
  const limit = restricted ? (world.superweaponRestriction ?? 0) : template.maxSimultaneousOfType;
  if (limit === 0) return true;
  return countAgainstLimit(world, owner, template, restricted || !template.maxSimultaneousBySuperweaponRule) < limit;
}

const missionDenies = (world: World, template: TemplateDef): boolean => {
  const human = world.missionSpec?.players.find((p) => p.slot === 1);
  return human?.kind === 'human' && (human.deny?.includes(template.id) ?? false);
};

/** `Player::canBuild` (prerequisites, buildable status, limits); money is separate. */
export function canBuild(world: World, owner: PlayerIndex, template: TemplateDef): CommandRejectReason | null {
  // a mission's `deny` (D1): templates the human (slot 1) may not build; every other world and every other slot skips this on the first test
  if (world.missionSpec !== undefined && owner === 1 && missionDenies(world, template)) return 'notBuildable';
  if (template.buildable === 'no') return 'notBuildable';
  if (template.buildable === 'ignorePrerequisites') return null;
  if (template.buildable === 'aiOnly' && world.players[owner]?.type !== 'computer') return 'notBuildable';
  if (!prerequisitesMet(world, owner, template)) return missingUpgradePrerequisite(world, owner, template) !== null ? 'needsUpgrade' : 'prerequisites';
  if (!canBuildMoreOfType(world, owner, template)) return 'maxSimultaneous';
  return null;
}

// ---- the checks behind each command ------------------------------------------------------------------------------------

/** `BuildAssistant::canMakeUnit` for a production building: the refusal reason, or null. */
export function canMakeUnit(world: World, builder: SimObject, template: TemplateDef): CommandRejectReason | null {
  if (!inRoster(world.content, 'object', template.id)) return 'notInRoster';
  if (!canBuildMoreOfType(world, builder.owner, template)) return 'maxSimultaneous';
  if (buildButton(world, builder, template.id) === undefined) return 'notInCommandSet';
  const buildable = canBuild(world, builder.owner, template);
  if (buildable !== null) return buildable;
  const production = productionOf(builder);
  if (production === undefined) return 'invalidTarget';
  if (production.entries().length >= production.maxQueue) return 'queueFull';
  // Milestone 6: an airfield with no free parking slot refuses an aircraft (the slot is WP-B's `parkingPlace`)
  if (builder.slots.parking !== undefined && !builder.slots.parking.hasAvailableSpaceFor(template)) return 'noParking';
  const scrap = scrapPriceOf(template); // 2050 Fray: a scrap-priced unit asks the scrap bank, not money
  if (scrap !== undefined) return canAffordScrap(world, builder.owner, scrap) ? null : 'cannotAfford';
  if (!world.services.economy.canAfford(builder.owner, world.services.economy.calcCostToBuild(builder.owner, template))) return 'cannotAfford';
  return null;
}

/** `Player::canBuild` then the money: what a structure needs from the player whoever builds it. */
function playerMayBuild(world: World, owner: PlayerIndex, template: TemplateDef): CommandRejectReason | null {
  const buildable = canBuild(world, owner, template);
  if (buildable !== null) return buildable;
  if (!world.services.economy.canAfford(owner, world.services.economy.calcCostToBuild(owner, template))) return 'cannotAfford';
  return null;
}

/**
 * A dozer placing a structure: the button, `Player::canBuild`, the dozer being free and the money. The site itself is the build assistant's.
 * The control bar and the `build` command handler use this verdict (decision M5-D1).
 */
export function canStartBuild(world: World, dozer: SimObject, template: TemplateDef): CommandRejectReason | null {
  if (!inRoster(world.content, 'object', template.id)) return 'notInRoster';
  if (buildButton(world, dozer, template.id) === undefined) return 'notInCommandSet';
  const dozerSlot = dozer.slots.dozer;
  if (dozerSlot === undefined) return 'invalidTarget';
  if (dozerSlot.task() === 'build') return 'busy';
  return playerMayBuild(world, dozer.owner, template);
}

/**
 * The same rules without the busy check, for `DozerSlot.construct` (WP-B): a dozer that is already building may be given a new order
 * through the slot, which replaces its task (EA lets the order through; only the control bar greys the button out).
 */
export function canPlaceBuild(world: World, dozer: SimObject, template: TemplateDef): CommandRejectReason | null {
  if (!inRoster(world.content, 'object', template.id)) return 'notInRoster';
  if (buildButton(world, dozer, template.id) === undefined) return 'notInCommandSet';
  return playerMayBuild(world, dozer.owner, template);
}

/** Sciences a button names must all be owned (ControlBarCommand.cpp:1243-1250, 1279-1286). */
const sciencesOwned = (world: World, owner: PlayerIndex, cmd: CommandDef): boolean => {
  const player = world.players[owner];
  return player !== undefined && cmd.sciences.every((s) => player.sciences.has(s));
};

/** The refusal for researching `upgrade` at `obj`, or null (plan 6.2; `ProductionUpdate::queueUpgrade` and ControlBarCommand.cpp:1228-1288). */
export function canResearch(world: World, obj: SimObject, upgrade: UpgradeDef, cmd: CommandDef | undefined): CommandRejectReason | null {
  if (!inRoster(world.content, 'upgrade', upgrade.id)) return 'notInRoster';
  const button = cmd ?? upgradeButton(world, obj, upgrade.id);
  if (button === undefined) return 'notInCommandSet';
  const production = productionOf(obj);
  if (production === undefined) return 'invalidTarget';
  if (production.entries().length >= production.maxQueue) return 'queueFull';
  const player = world.players[obj.owner];
  if (player === undefined) return 'invalidTarget';
  if (upgrade.type === 'player') {
    if (player.upgrades.has(upgrade.id)) return 'alreadyOwned';
    if (player.upgradesInProduction.has(upgrade.id)) return 'alreadyQueued';
  } else {
    if (obj.upgrades.has(upgrade.id)) return 'alreadyOwned';
    if (production.isUpgradeQueued(upgrade.id)) return 'alreadyQueued';
    // a conflicting upgrade is owned, or no module would take it (EA greys the button). A later stage whose first stage is not bought yet (EMP Mines before Shrapnel Mines) is a missing requirement, not an owned upgrade
    if (!affectedByUpgrade(world, obj, upgrade.id)) return obj.components.some((c) => c.awaitsUpgrade?.(upgrade.id) === true) ? 'prerequisites' : 'alreadyOwned';
  }
  if (!world.services.economy.canAfford(obj.owner, upgrade.cost.money)) return 'cannotAfford';
  if (!sciencesOwned(world, obj.owner, button)) return 'prerequisites';
  return null;
}

/** `Object::affectedByUpgrade`: some upgrade module of the object would fire once this upgrade is owned. */
export function affectedByUpgrade(world: World, obj: SimObject, upgrade: string): boolean {
  const mask = new Set<string>(world.players[obj.owner]?.upgrades ?? []);
  for (const u of obj.upgrades) mask.add(u);
  mask.add(upgrade);
  return obj.components.some((c) => (c.upgrade !== undefined && wouldUpgrade(c.upgrade, mask)) || c.acceptsUpgrade?.(upgrade) === true);
}

export function canSell(world: World, obj: SimObject): CommandRejectReason | null {
  if (actionButton(world, obj, 'sell') === undefined) return 'notInCommandSet';
  if (hasStatus(obj.status, 'underConstruction') || hasStatus(obj.status, 'sold') || obj.constructionPercent !== -1) return 'busy';
  if (((obj.disabled[0] ?? 0) & BIT_SUBDUED) !== 0) return 'busy';
  return null;
}

// ---- special powers and sciences (Milestone 6b) -----------------------------------------------------------------------------

/** The button of `source`'s command set that fires `power` from the object (action `specialPower`). */
export function powerButton(world: World, source: SimObject, power: string, withTarget?: boolean): CommandDef | undefined {
  const set = commandSetOf(world, source);
  if (set === undefined) return undefined;
  let first: CommandDef | undefined;
  for (const { command } of set.slots) {
    const def = world.content.commands.get(command);
    if (def === undefined || def.action !== 'specialPower' || def.specialPower !== power) continue;
    first ??= def;
    // Colonel Burton has two buttons for one power: "plant" (needs a target) and "detonate" (needs none). A command that names a target goes through the first that wants one, a command
    // without goes through the first that wants none; the order of the set otherwise decides (EA picks the button the player clicked, which the sim cannot see).
    if (withTarget === undefined) return def;
    const wantsTarget = lineCapOf(def.options) !== null || ownTargetsOf(def.options) !== null || def.options.some((o) => o === 'needTargetPos' || o === 'needTargetEnemyObject' || o === 'needTargetNeutralObject' || o === 'needTargetAllyObject' || o === 'needTargetEnemyPlayer');
    if (wantsTarget === withTarget) return def;
  }
  return first;
}

/** The shortcut-bar button for `power` in the player's faction shortcut set (action `specialPowerFromShortcut`). */
export function shortcutButton(world: World, player: PlayerIndex, power: string): CommandDef | undefined {
  const faction = world.content.factions.get(world.players[player]?.faction ?? '');
  const set = faction?.powerShortcutSet == null ? undefined : world.content.commandSets.get(faction.powerShortcutSet);
  if (set === undefined) return undefined;
  for (const { command } of set.slots) {
    const def = world.content.commands.get(command);
    if (def !== undefined && def.action === 'specialPowerFromShortcut' && def.specialPower === power) return def;
  }
  return undefined;
}

/**
 * The target half of a power button (`needTargetPos`, `needTargetEnemyObject`, `needTargetNeutralObject`, `needTargetAllyObject`): null when `target` fits, else `invalidTarget`.
 * A button with none of the options takes no target and ignores one. An object target must stand in a relation the options allow (the owner's own objects are allies); a
 * position-capable button takes a position, or an object, whose own position is then used.
 */
export function powerTargetVerdict(world: World, player: PlayerIndex, cmd: CommandDef, target: { obj?: number; pos?: unknown; to?: unknown; objs?: unknown; player?: number }, source?: SimObject): CommandRejectReason | null {
  const base = buttonTargetVerdict(world, player, cmd, target);
  // 2050: the serving module's own condition on the target (range, sight, kind). Asked only when the caller names the source, and only modules that define it (never a Zero Hour one) answer.
  if (base !== null || source === undefined || cmd.specialPower === null) return base;
  const pos = target.pos as { x: number; y: number } | undefined;
  const to = target.to as { x: number; y: number } | undefined;
  return updateTargetVerdict(source, cmd.specialPower, { ...(target.obj === undefined ? {} : { obj: target.obj }), ...(pos === undefined ? {} : { pos }), ...(to === undefined ? {} : { to }), ...(target.objs === undefined ? {} : { objs: target.objs as ObjectId[] }) });
}

/**
 * 2050 line target (FI-6a-10): a button with the option `needTargetLine:<max>` takes a drawn line, `pos` to `to`, and no object. The line must be longer than nothing and at most `max` long (squared
 * distances, no root). Any other button refuses a command that carries `to`, so a Zero Hour button never reads one.
 */
function lineVerdict(target: { obj?: number; pos?: unknown; to?: unknown }, max: number): CommandRejectReason | null {
  const a = target.pos as { x: number; y: number } | undefined;
  const b = target.to as { x: number; y: number } | undefined;
  if (target.obj !== undefined || a === undefined || b === undefined) return 'invalidTarget';
  // a command may come from a replay or the network: both ends must be real, finite numbers (a string, NaN or Infinity is refused before any arithmetic)
  for (const p of [a, b]) if (p === null || typeof p !== 'object' || typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return 'invalidTarget';
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d2 = dx * dx + dy * dy;
  return Number.isFinite(d2) && d2 > 0 && d2 <= max * max ? null : 'invalidTarget';
}

/**
 * 2050 selection target (FI-7 A3): a button with the option `needSelection:<max>` takes a list of object ids, `objs`, and nothing else. The list is untrusted (a replay, the network): it must be an
 * array of 1 to `max` distinct safe non-negative integers, checked before any object is looked up. Whether each id is the caster's to move is the serving module's verdict, asked after this one.
 */
function selectionVerdict(target: { obj?: number; pos?: unknown; to?: unknown; objs?: unknown }, max: number): CommandRejectReason | null {
  const objs = target.objs;
  if (target.obj !== undefined || target.pos !== undefined || target.to !== undefined || !Array.isArray(objs) || objs.length < 1 || objs.length > max) return 'invalidTarget';
  const seen = new Set<number>();
  for (const id of objs as unknown[]) {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0 || seen.has(id)) return 'invalidTarget';
    seen.add(id);
  }
  return null;
}

function buttonTargetVerdict(world: World, player: PlayerIndex, cmd: CommandDef, target: { obj?: number; pos?: unknown; to?: unknown; objs?: unknown; player?: number }): CommandRejectReason | null {
  const o = cmd.options;
  const selectionMax = selectionCapOf(o);
  if (selectionMax !== null) return selectionVerdict(target, selectionMax);
  if (target.objs !== undefined) return 'invalidTarget'; // only a selection button takes a list
  const lineMax = lineCapOf(o);
  if (lineMax !== null) return lineVerdict(target, lineMax);
  if (target.to !== undefined) return 'invalidTarget'; // only a line button takes a line
  // FI-7 K2: an own-object button takes one finished object of the caster's own whose template is listed in the option; no position, no other relation
  const ownIds = ownTargetsOf(o);
  if (ownIds !== null) {
    const t = target.obj === undefined ? undefined : world.get(target.obj);
    if (t === undefined || t.owner !== player || hasStatus(t.status, 'destroyed') || hasStatus(t.status, 'underConstruction') || hasStatus(t.status, 'sold')) return 'invalidTarget';
    return ownIds.includes(t.template.id) ? null : 'invalidTarget';
  }
  // Null Directive pilot P4: a hack names an enemy player, not an object
  if (o.includes('needTargetEnemyPlayer')) {
    return target.player !== undefined && target.player !== player && world.players[target.player] !== undefined && world.relationship(player, target.player) === 'enemies' ? null : 'invalidTarget';
  }
  const wantsPos = o.includes('needTargetPos');
  const wantsEnemy = o.includes('needTargetEnemyObject');
  const wantsNeutral = o.includes('needTargetNeutralObject');
  const wantsAlly = o.includes('needTargetAllyObject');
  if (!wantsPos && !wantsEnemy && !wantsNeutral && !wantsAlly) return null;
  if (target.obj !== undefined) {
    const t = world.get(target.obj);
    if (t === undefined || hasStatus(t.status, 'destroyed')) return 'invalidTarget';
    // 2050 infantry capture (objectives O2): the capture rule itself, so a prop, a wreck or a supply dock is never a target, and an enemy's structure only when it is `capturable` (an objective)
    if (o.includes('capture2050')) {
      const rel = t.owner === player ? 'allies' : world.relationship(player, t.owner);
      return captureAllowed(player, rel, t, false, true) && (rel !== 'enemies' || t.template.kinds.includes('capturable')) ? null : 'invalidTarget';
    }
    const relation = t.owner === player ? 'allies' : world.relationship(player, t.owner);
    const allowed = (relation === 'enemies' && wantsEnemy) || (relation === 'neutral' && wantsNeutral) || (relation === 'allies' && wantsAlly);
    return allowed || wantsPos ? null : 'invalidTarget';
  }
  return target.pos !== undefined && wantsPos ? null : 'invalidTarget';
}

/** The exchange toggle of `source` that `power` presses, if it has one (supply/exchange). */
export function exchangeOf(source: SimObject, power: string): Exchange | undefined {
  return source.components.find((c): c is Exchange => c.type === 'exchange' && (c as Exchange).serves(power));
}

/** `specialPower` / `specialPowerFromShortcut` on `source` (ControlBarCommand.cpp:1409): the module, the science, an unfinished source, readiness. */
export function powerStatus(world: World, source: SimObject, cmd: CommandDef): ButtonStatus {
  const def = cmd.specialPower === null ? undefined : world.content.specialPowers.get(cmd.specialPower);
  if (def === undefined) return hidden('noHandler'); // a power the ruleset does not define: nothing handles the button
  const player = world.players[source.owner];
  // "commands that require sciences we don't have are hidden so they never show up" (ControlBarCommand.cpp:353)
  if (cmd.options.includes('needSpecialPowerScience') && def.requiredScience !== null && player?.sciences.has(def.requiredScience) !== true) return hidden('noScience');
  if (hasStatus(source.status, 'underConstruction') || hasStatus(source.status, 'sold') || source.constructionPercent !== -1) return restricted('sourceDisabled');
  const slot = world.powers.slotsOf(source).find((s) => s.def.id === def.id);
  if (slot === undefined) return restricted('invalidTarget'); // "Object %s does not contain special power module": the object cannot do it
  if (!slot.isReady()) return restricted('notReady');
  // an exchange toggle refuses its own press (no upgrade, or as many on as it may): the button says so before the press does
  const refused = exchangeOf(source, def.id)?.refusal();
  if (refused === 'locked') return restricted('prerequisites');
  if (refused === 'limit') return restricted('maxSimultaneous');
  const mode = def.power === 'poweredWeaponMode' ? poweredWeaponModeOf(source) : def.power === 'weaponMode' ? weaponModeOf(source) : undefined;
  return fromReason(mode?.serves(def.id) === true ? mode.verdict() : null);
}

/** The science a purchase button names, and the rank its set unlocks at (the player's active ladder, `activePurchaseSets`; a button in no set is always shown). */
export function scienceStatus(world: World, owner: PlayerIndex, cmd: CommandDef): ButtonStatus {
  const science = cmd.sciences[0];
  const player = world.players[owner];
  if (science === undefined || player === undefined) return hidden('notBuildable');
  const home = activePurchaseSets(world, owner).find((s) => world.content.commandSets.get(s.commandSet)?.slots.some((x) => x.command === cmd.id) === true);
  if (home !== undefined && player.rankLevel < home.rank) return hidden('prerequisites'); // the set opens with the rank (Zero Hour's sets 1, 3 and 5; a 2050 ladder may use 1 to 5)
  const refusal = canPurchaseScience(world, owner, science);
  if (refusal === 'notBuildable') return hidden('notBuildable');
  return fromReason(refusal);
}

/** A shortcut button's verdict for a player (the `specialPowerFromShortcut` case of `statusAfter`, which needs no object: EA resolves the source itself). */
export function shortcutStatus(world: World, owner: PlayerIndex, cmd: CommandDef): ButtonStatus {
  const source = cmd.specialPower === null ? undefined : world.powers.mostReady(owner, cmd.specialPower)?.object;
  if (source !== undefined) return powerStatus(world, source, cmd);
  // no source yet: a power whose every host structure is out of the player's reach for the whole game (a mission's `deny`, "Superweapons: None") has no tile, not a locked one
  if (cmd.specialPower === null) return restricted('invalidTarget');
  if (neverBuildable(world, owner, cmd.specialPower)) return hidden('notBuildable');
  // the same rule as with a source (`powerStatus`): a power whose card is not taken has no tile. Without this, losing the headquarters filled the bar with "Locked" tiles
  const science = world.content.specialPowers.get(cmd.specialPower)?.requiredScience ?? null;
  if (cmd.options.includes('needSpecialPowerScience') && science !== null && world.players[owner]?.sciences.has(science) !== true) return hidden('noScience');
  const ids = hostsOf(world, cmd.specialPower).filter((t) => t.buildable !== 'no').map((t) => t.id);
  return { ...restricted('invalidTarget'), ...(ids.length === 0 ? {} : { missing: [{ kind: 'objects' as const, ids }] }) };
}

/** The structure templates that carry `power`. */
const hostsOf = (world: World, power: string) =>
  [...world.content.templates].filter((t) => t.kinds.includes('structure') && t.components.some((c) => c.type.startsWith('power.') && (c as { config?: { specialPower?: unknown } }).config?.specialPower === power));

/** True when `power` is carried by at least one structure template and the player can build none of them, ever: refused by the mission's `deny`, `buildable: no`, or a "Superweapons: None" match. */
function neverBuildable(world: World, owner: PlayerIndex, power: string): boolean {
  const hosts = hostsOf(world, power);
  for (const t of hosts) {
    const banned = t.buildable === 'no' || (t.maxSimultaneousBySuperweaponRule && world.noSuperweapons) || (owner === 1 && world.missionSpec !== undefined && missionDenies(world, t));
    if (!banned) return false;
  }
  return hosts.length > 0;
}

// ---- one verdict per button --------------------------------------------------------------------------------------------

const DISABLED_ANY = 0xffffffff;
const BIT_UNDERPOWERED = 1 << disabledBit('underpowered');
const BIT_UNMANNED = 1 << disabledBit('unmanned');
const BIT_SUBDUED = 1 << disabledBit('subdued');
const BIT_SCRIPT = (1 << disabledBit('scriptDisabled')) | (1 << disabledBit('scriptUnderpowered'));

/** Maps a refusal to the button state the bar draws. */
export function stateOf(reason: CommandRejectReason): ButtonState {
  return reason === 'cannotAfford' ? 'cantAfford' : reason === 'alreadyQueued' ? 'queued' : 'restricted';
}

const fromReason = (reason: CommandRejectReason | null): ButtonStatus => (reason === null ? ACTIVE : { state: stateOf(reason), reason });

/** What the bar shows for `cmd` on `obj`, and whether the sim accepts the matching command. */
export function buttonStatus(world: World, obj: SimObject, cmd: CommandDef): ButtonStatus {
  const flags = obj.disabled[0] ?? 0;
  if ((flags & BIT_SCRIPT) !== 0 || (flags & BIT_UNMANNED) !== 0) return hidden('busy');
  if (cmd.options.includes('mustBeStopped') && obj.slots.locomotion?.state() === 'moving') return restricted('busy');
  const exempt = WORKS_WHILE_DISABLED.has(cmd.action);
  if ((flags & DISABLED_ANY) !== 0 && !exempt) {
    const onlyUnderpowered = flags === BIT_UNDERPOWERED;
    if (!(onlyUnderpowered && cmd.options.includes('ignoresUnderpowered'))) {
      return statusAfter(world, obj, cmd).state === 'hidden' ? hidden('busy') : restricted(POWER_ACTIONS.has(cmd.action) ? 'sourceDisabled' : onlyUnderpowered ? 'underpowered' : 'busy');
    }
  }
  // the Hush's pulse (combat/silence.ts): a silenced object starts no unit ability; the button reads as a source that cannot act
  if (hasStatus(obj.status, 'silenced') && startsUnitAbility(cmd)) return restricted('sourceDisabled');
  if (cmd.options.includes('needUpgrade') && cmd.upgrade !== null) {
    const def = world.content.upgrades.get(cmd.upgrade);
    const player = world.players[obj.owner];
    const has = def?.type === 'player' ? player?.upgrades.has(cmd.upgrade) === true : obj.upgrades.has(cmd.upgrade);
    if (!has) return restricted('prerequisites');
  }
  const production = productionOf(obj);
  if (cmd.options.includes('notQueueable') && production !== undefined && production.entries().length > 0) return restricted('busy');
  return statusAfter(world, obj, cmd);
}

/** The per-action half of the verdict (the `switch` of ControlBarCommand.cpp:1134). */
function statusAfter(world: World, obj: SimObject, cmd: CommandDef): ButtonStatus {
  const production = productionOf(obj);
  switch (cmd.action) {
    case 'unitBuild': {
      const template = cmd.object === null ? undefined : world.content.template(cmd.object);
      if (template === undefined) return hidden('notBuildable');
      if (template.buildable === 'no' || (template.buildable === 'aiOnly' && world.players[obj.owner]?.type !== 'computer')) return hidden('notBuildable');
      if (!inRoster(world.content, 'object', template.id)) return hidden('notInRoster');
      return fromReason(canMakeUnit(world, obj, template));
    }
    case 'dozerConstruct': {
      const template = cmd.object === null ? undefined : world.content.template(cmd.object);
      if (template === undefined) return hidden('notBuildable');
      if (template.buildable === 'no' || (template.buildable === 'aiOnly' && world.players[obj.owner]?.type !== 'computer')) return hidden('notBuildable');
      if (!inRoster(world.content, 'object', template.id)) return hidden('notInRoster');
      return fromReason(canStartBuild(world, obj, template));
    }
    case 'playerUpgrade':
    case 'objectUpgrade': {
      const upgrade = cmd.upgrade === null ? undefined : world.content.upgrades.get(cmd.upgrade);
      if (upgrade === undefined) return hidden('notBuildable');
      if ((upgrade.type === 'player') !== (cmd.action === 'playerUpgrade')) return hidden('notBuildable');
      if (!inRoster(world.content, 'upgrade', upgrade.id)) return hidden('notInRoster');
      return fromReason(canResearch(world, obj, upgrade, cmd));
    }
    case 'sell':
      return fromReason(canSell(world, obj));
    case 'setRallyPoint':
      return obj.slots.exit === undefined ? restricted('invalidTarget') : ACTIVE;
    case 'evacuate':
      return (obj.slots.contain?.used() ?? 0) > 0 ? ACTIVE : restricted('invalidTarget');
    case 'exitContainer':
      return obj.slots.contain === undefined ? restricted('invalidTarget') : ACTIVE;
    case 'toggleOvercharge':
      return obj.components.some((c) => c.type === 'overcharge') ? ACTIVE : restricted('invalidTarget');
    case 'fireWeapon':
    case 'switchWeapon':
      return fromReason(weaponButtonStatus(obj, cmd).reason);
    case 'cancelUnitBuild':
    case 'cancelUpgrade':
      return production !== undefined && production.entries().length > 0 ? ACTIVE : restricted('invalidTarget');
    case 'dozerConstructCancel':
      return hasStatus(obj.status, 'underConstruction') ? ACTIVE : restricted('invalidTarget');
    case 'specialPower':
    case 'specialPowerConstruct': // GLA milestone: the same module, science and readiness verdict; the placement is the command's (power/construct.ts)
      return powerStatus(world, obj, cmd);
    case 'specialPowerConstructFromShortcut':
    case 'specialPowerFromShortcut':
      // EA resolves the source of a shortcut button itself: the player's most ready module of the power (ControlBarCommand.cpp:1023)
      return shortcutStatus(world, obj.owner, cmd);
    case 'purchaseScience':
      return scienceStatus(world, obj.owner, cmd);
    // GLA milestone: the enter-and-collide buttons are active for a unit that has the module (the target's verdict is `enterCollideVerdict`'s)
    case 'hijackVehicle':
      return obj.slots.infiltrate?.supports('hijack') === true ? ACTIVE : restricted('invalidTarget');
    case 'convertToCarBomb':
      return obj.slots.infiltrate?.supports('carBomb') === true ? ACTIVE : restricted('invalidTarget');
    case 'sabotageBuilding':
      return obj.slots.infiltrate?.supports('sabotage') === true ? ACTIVE : restricted('invalidTarget');
    case 'tapBuilding':
      return obj.slots.infiltrate?.supports('tap') === true ? ACTIVE : restricted('invalidTarget');
    case 'latchOnto':
      return obj.slots.infiltrate?.supports('latch') === true ? ACTIVE : restricted('invalidTarget');
    // EA `Command_ChinaInfantryHackerInternetHack` (okForMultiSelect, no target): the Hacker's own button, active for a unit with the hack module
    case 'hackInternet':
      return obj.components.some((c) => c.type === 'ai.hackInternet') ? ACTIVE : restricted('invalidTarget');
    // EA `Command_CombatDrop` (needs a target: a point or an object): the Combat Chinook's button, active for a Chinook with rope drop fields
    case 'combatDrop':
      return chinookDropOf(obj) !== undefined ? ACTIVE : restricted('invalidTarget');
    default:
      return ALWAYS_AVAILABLE.has(cmd.action) ? ACTIVE : hidden('noHandler');
  }
}
