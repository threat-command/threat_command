// Condition kinds of the compiled skirmish scripts (docs/components/skirmish-ai.md "Vocabulary"), ported from `ScriptConditions.cpp` / `ScriptEngine.cpp`.
// A condition is `(ai, args) => boolean`; arguments are found by shape (`args.ts`), so the importer may keep EA's parameter order. Kinds that need powers, tech
// buildings or capture evaluate false in the gate (plan 7.1). Every kind has a vector in tests/aiplayer/conditions.test.ts.

import type { AiArg } from '../../contracts';
import { compare, cmpAndNumber, firstArea, firstBool, firstPlayer, firstTeam, nthNumber, nthString } from '../args';
import { isDying, isDestroyed, isUnit, isV4Ruleset } from '../objects';
import type { AiPlayer } from '../player';
import { areaPolygon, objectsOfPlayer, resolvePlayerToken } from '../world';
import { pointInPolygon } from '../../map/areas';
import { namedNotDestroyed, specialPowerReady, techBuildingWithinDistance, unitHealth, unownedFactionUnitExists } from '../powers';
import { registerGlaConditions } from '../gla';

export type ConditionFn = (ai: AiPlayer, args: readonly AiArg[]) => boolean;

// persist: immutable - the condition table, filled when the module loads
export const CONDITIONS = new Map<string, ConditionFn>();

function reg(kinds: readonly string[], fn: ConditionFn): void {
  for (const k of kinds) CONDITIONS.set(k, fn);
}

// ---- the script engine's own conditions ------------------------------------------------------------------------------------------------------

reg(['always', 'conditionTrue'], () => true);
reg(['conditionFalse'], () => false);

reg(['counter'], (ai, args) => {
  const name = nthString(args, 0);
  const c = cmpAndNumber(args);
  if (name === undefined || c === undefined) return false;
  return compare(ai.rules.getCounter(name), c.cmp, c.n);
});

reg(['flag'], (ai, args) => {
  const name = nthString(args, 0);
  if (name === undefined) return false;
  return ai.rules.getFlag(name) === (firstBool(args) ?? true);
});

reg(['timerExpired'], (ai, args) => {
  const name = nthString(args, 0);
  return name !== undefined && ai.rules.timerExpired(name);
});

// ---- player conditions -----------------------------------------------------------------------------------------------------------------------

/** The template ids a type argument names: an object list of the AI's data, or a single template id. */
export function typeIds(ai: AiPlayer, type: string): readonly string[] {
  return ai.lists.get(type) ?? [type];
}

/** `countObjectsByThingTemplate`: the player's live objects of the type, structures under construction included. */
export function countOf(ai: AiPlayer, player: number, type: string): number {
  const ids = typeIds(ai, type);
  if (player === ai.player) {
    let n = 0;
    for (const id of ids) n += ai.tv.count.get(id) ?? 0;
    return n;
  }
  let n = 0;
  for (const o of objectsOfPlayer(ai, player)) if (ids.includes(o.template.id)) n++;
  return n;
}

reg(['hasObjectCount', 'playerHasObjectComparison'], (ai, args) => {
  const type = nthString(args, 0);
  const c = cmpAndNumber(args);
  if (type === undefined || c === undefined) return false;
  const player = resolvePlayerToken(ai, firstPlayer(args));
  if (player === null) return false;
  return compare(countOf(ai, player, type), c.cmp, c.n);
});

/** EA `BUILT_BY_PLAYER`: the player owns at least one object of the type (despite the name, nothing about building). With a comparison it counts. */
reg(['builtByPlayer'], (ai, args) => {
  const type = nthString(args, 0);
  if (type === undefined) return false;
  const player = resolvePlayerToken(ai, firstPlayer(args));
  if (player === null) return false;
  const n = countOf(ai, player, type);
  const c = cmpAndNumber(args);
  return c === undefined ? n > 0 : compare(n, c.cmp, c.n);
});

/** `PLAYER_HAS_CREDITS`: "N is (comparison) the number of credits possessed by the player", so `N cmp money` when N comes first (EA order), else `money cmp N`. */
reg(['credits', 'playerHasCredits'], (ai, args) => {
  const c = cmpAndNumber(args);
  if (c === undefined) return false;
  const player = resolvePlayerToken(ai, firstPlayer(args));
  if (player === null) return false;
  const money = ai.w.players[player]?.money ?? 0;
  return c.numberFirst ? compare(c.n, c.cmp, money) : compare(money, c.cmp, c.n);
});

const liveHarvesters = (ai: AiPlayer, player: number) => ai.w.objects().filter((o) => o.owner === player && o.slots.supplyTruck !== undefined && !isDying(o) && !isDestroyed(o));

/**
 * The money still in the supply stock a player's harvesters can reach (2050 long-term income, docs/plans/2050-long-term-income.md section 4): the boxes left in every warehouse that is not an
 * enemy's, which lies within the scan distance of one of the player's harvesters, times the value of a box. A pile is counted once.
 */
export function stockInReach(ai: AiPlayer, player: number): number {
  const objs = ai.w.objects();
  const harvesters = liveHarvesters(ai, player);
  if (harvesters.length === 0) return 0;
  let boxes = 0;
  for (const w of objs) {
    const dock = w.slots.dock;
    if (dock?.kind !== 'supplyWarehouse' || isDying(w) || isDestroyed(w) || ai.w.relationship(player, w.owner) === 'enemies') continue;
    const left = dock.boxesStored?.() ?? 0;
    if (left <= 0) continue;
    const near = harvesters.some((h) => {
      const scan = (h.slots.supplyTruck as { warehouseScanDistance?: () => number } | undefined)?.warehouseScanDistance?.() ?? 0;
      const dx = w.pos.x - h.pos.x;
      const dy = w.pos.y - h.pos.y;
      return dx * dx + dy * dy < scan * scan;
    });
    if (near) boxes += left;
  }
  return boxes * ai.w.gameData.valuePerSupplyBox;
}

/**
 * `supplyStock` (2050): the money in the supply stock the player's harvesters can reach, compared with a number (`supplyStock lt 20000`).
 * False while the player has no harvester: nothing is in reach of a harvester that does not exist yet, and reading that as a stock of 0 made `lt 20000` true from tick 1 (the Null Directive bought Grid Lease at 0:31; tuning plan 2.2).
 */
reg(['supplyStock'], (ai, args) => {
  const c = cmpAndNumber(args);
  if (c === undefined) return false;
  const player = resolvePlayerToken(ai, firstPlayer(args));
  if (player === null) return false;
  if (liveHarvesters(ai, player).length === 0) return false;
  const stock = stockInReach(ai, player);
  return c.numberFirst ? compare(c.n, c.cmp, stock) : compare(stock, c.cmp, c.n);
});

reg(['powerPercent', 'playerPowerComparePercent'], (ai, args) => {
  const c = cmpAndNumber(args);
  if (c === undefined) return false;
  const player = resolvePlayerToken(ai, firstPlayer(args));
  if (player === null) return false;
  return compare(ai.w.queries.supplyRatio(player), c.cmp, Math.fround(c.n / 100));
});

reg(['excessPower', 'playerExcessPowerCompareValue'], (ai, args) => {
  const c = cmpAndNumber(args);
  if (c === undefined) return false;
  const player = resolvePlayerToken(ai, firstPlayer(args));
  const p = player === null ? undefined : ai.w.players[player];
  if (p === undefined) return false;
  return compare(p.energyProduction - p.energyConsumption, c.cmp, c.n);
});

const hasPower = (ai: AiPlayer, args: readonly AiArg[]): boolean | null => {
  const player = resolvePlayerToken(ai, firstPlayer(args));
  const p = player === null ? undefined : ai.w.players[player];
  return p === undefined ? null : p.energyProduction >= p.energyConsumption;
};
reg(['hasPower', 'playerHasPower'], (ai, args) => hasPower(ai, args) === true);
reg(['noPower', 'playerHasNoPower'], (ai, args) => {
  const v = hasPower(ai, args);
  return v === null ? false : !v;
});

reg(['startPositionIs'], (ai, args) => {
  const n = nthNumber(args, 0);
  return n !== undefined && ai.base.startIndex + 1 === n;
});

/** `SKIRMISH_PLAYER_FACTION`: the player's faction id, or the side it belongs to, matches (case-insensitively, as a whole name or a suffix). */
reg(['playerFaction', 'skirmishPlayerFaction'], (ai, args) => {
  const want = nthString(args, 0)?.toLowerCase();
  if (want === undefined) return false;
  const faction = ai.def.faction.toLowerCase();
  const side = (ai.w.content.factions.get(ai.def.faction)?.side ?? '').toLowerCase();
  return faction === want || side === want || faction.endsWith(want) || side.endsWith(want);
});

reg(['builtUpgrade', 'playerBuiltUpgrade'], (ai, args) => {
  const upgrade = nthString(args, 0);
  if (upgrade === undefined) return false;
  const p = ai.w.players[ai.player];
  return p !== undefined && p.upgrades.has(upgrade);
});

reg(['acquiredScience', 'playerAcquiredScience'], (ai, args) => {
  const science = nthString(args, 0);
  const p = ai.w.players[ai.player];
  return science !== undefined && p !== undefined && p.sciences.has(science);
});

/** `PLAYER_ALL_DESTROYED`: a player with no live object is destroyed; one that does not exist counts as destroyed. */
reg(['allDestroyed', 'playerAllDestroyed'], (ai, args) => {
  const player = resolvePlayerToken(ai, firstPlayer(args));
  if (player === null) return true;
  for (const o of objectsOfPlayer(ai, player)) if (!o.template.kinds.includes('projectile') && !o.template.kinds.includes('inert') && !o.template.kinds.includes('mine')) return false;
  return true;
});

/** `NAMED_NOT_DESTROYED`: map names on a gen.rules/4 ruleset; before it the only names the AI could resolve were the templates it owns. */
reg(['namedNotDestroyed'], (ai, args) => {
  if (isV4Ruleset(ai.w.content)) return namedNotDestroyed(ai, args);
  const name = nthString(args, 0);
  return name !== undefined && (ai.tv.count.get(name) ?? 0) > 0;
});

reg(['supplySourceSafe'], (ai, args) => ai.base.supplySourceSafe(nthNumber(args, 0) ?? 0));
reg(['supplySourceAttacked'], () => false);

// ---- area conditions ---------------------------------------------------------------------------------------------------------------------

/** `SKIRMISH_VALUE_IN_AREA`: the summed build cost of the player's live non-inert objects inside the area, compared to the money. */
reg(['valueInArea', 'skirmishValueInArea'], (ai, args) => {
  const c = cmpAndNumber(args);
  const poly = areaPolygon(ai, firstArea(args));
  if (c === undefined || poly === null) return false;
  const player = resolvePlayerToken(ai, firstPlayer(args));
  if (player === null) return false;
  let total = 0;
  for (const o of objectsOfPlayer(ai, player)) {
    if (o.template.kinds.includes('inert') || isDying(o) || isDestroyed(o)) continue;
    if (pointInPolygon(o.pos, poly)) total += o.template.cost.money;
  }
  return compare(total, c.cmp, c.n);
});

/** `PLAYER_HAS_COMPARISON_UNIT_TYPE_IN_TRIGGER_AREA`: how many of the player's objects of the type stand in the area. */
reg(['unitTypeInArea', 'playerHasUnitTypeInArea'], (ai, args) => {
  const type = nthString(args, 0);
  const c = cmpAndNumber(args);
  const poly = areaPolygon(ai, firstArea(args));
  if (type === undefined || c === undefined || poly === null) return false;
  const player = resolvePlayerToken(ai, firstPlayer(args));
  if (player === null) return false;
  const ids = typeIds(ai, type);
  let n = 0;
  for (const o of objectsOfPlayer(ai, player)) if (ids.includes(o.template.id) && pointInPolygon(o.pos, poly)) n++;
  return compare(n, c.cmp, c.n);
});

/** `SKIRMISH_PLAYER_HAS_UNITS_IN_AREA` and its negation: any live unit of the player in the area. */
reg(['playerHasUnitsInArea', 'skirmishPlayerHasUnitsInArea'], (ai, args) => {
  const poly = areaPolygon(ai, firstArea(args));
  if (poly === null) return false;
  const player = resolvePlayerToken(ai, firstPlayer(args));
  if (player === null) return false;
  for (const o of objectsOfPlayer(ai, player)) if (isUnit(o) && pointInPolygon(o.pos, poly)) return true;
  return false;
});
reg(['playerOutsideArea', 'skirmishPlayerIsOutsideArea'], (ai, args) => {
  const poly = areaPolygon(ai, firstArea(args));
  if (poly === null) return false;
  const player = resolvePlayerToken(ai, firstPlayer(args));
  if (player === null) return false;
  for (const o of objectsOfPlayer(ai, player)) if (isUnit(o) && pointInPolygon(o.pos, poly)) return false;
  return true;
});

// ---- team conditions -----------------------------------------------------------------------------------------------------------------------

type AreaMode = 'partially' | 'entirely' | 'outside';
function teamInArea(ai: AiPlayer, args: readonly AiArg[], mode: AreaMode): boolean {
  const poly = areaPolygon(ai, firstArea(args));
  const team = ai.rules.resolveTeam(firstTeam(args));
  if (poly === null || team === null) return false;
  const members = ai.teams.membersOf(team);
  let considered = 0;
  let inside = 0;
  for (const o of members) {
    if (o.template.kinds.includes('inert')) continue;
    considered++;
    if (pointInPolygon(o.pos, poly)) inside++;
  }
  // `Team::allInside` is false for an empty team; `someInsideSomeOutside` needs members on both sides
  const all = considered > 0 && inside === considered;
  const someSome = inside > 0 && inside < considered;
  if (mode === 'entirely') return all;
  if (mode === 'partially') return someSome || all;
  return !(all || someSome);
}
/** The cost of the units in the AI's formed teams that still wait at home for their attack hook: a team counts once it is active and while a generic hook of it is armed (the attack hook is one-shot, so a team that has marched no longer counts). */
function stagedValueOf(ai: AiPlayer): number {
  let total = 0;
  for (const inst of ai.teams.instances) {
    if (!inst.active || !inst.hookArmed.some((b) => b)) continue;
    for (const o of ai.teams.membersOf(inst)) if (isUnit(o) && !isDying(o) && !isDestroyed(o)) total += o.template.cost.money;
  }
  return total;
}

/** `stagedValue` (the 2050 massed push, FI-8 B3; not in EA): the cost of the units waiting for the attack, compared with a number. Only a compiled 2050 plan that asks for it reads it. */
reg(['stagedValue'], (ai, args) => {
  const c = cmpAndNumber(args);
  return c !== undefined && compare(stagedValueOf(ai), c.cmp, c.n);
});

/** `stagedOverEnemy` (FI-8 B3; not in EA): the units waiting for the attack are worth at least that many percent of the enemy's units (every unit the enemy owns, by cost). An enemy with no units, or none yet, passes at once. */
reg(['stagedOverEnemy'], (ai, args) => {
  const c = cmpAndNumber(args);
  if (c === undefined) return false;
  const enemy = ai.enemy.current();
  let theirs = 0;
  if (enemy !== null) for (const o of objectsOfPlayer(ai, enemy)) if (isUnit(o) && !isDying(o) && !isDestroyed(o)) theirs += o.template.cost.money;
  return compare(stagedValueOf(ai) * 100, c.cmp, c.n * theirs);
});

/** `stolenUnits` (the Ghost Cell attack; not in EA): the number of live units this player holds that an enemy built (taken by Override or Turncoat, `AiPlayer.stolen`), compared with a number. */
reg(['stolenUnits'], (ai, args) => {
  const c = cmpAndNumber(args);
  if (c === undefined) return false;
  let n = 0;
  for (const id of ai.stolen) {
    const o = ai.tv.mineById.get(id);
    if (o !== undefined && isUnit(o) && !isDying(o) && !isDestroyed(o)) n++;
  }
  return compare(n, c.cmp, c.n);
});

reg(['teamInsideArea', 'teamInsideAreaPartially'], (ai, args) => teamInArea(ai, args, 'partially'));
reg(['teamInsideAreaEntirely'], (ai, args) => teamInArea(ai, args, 'entirely'));
reg(['teamOutsideArea', 'teamOutsideAreaEntirely'], (ai, args) => teamInArea(ai, args, 'outside'));

reg(['teamHasUnits'], (ai, args) => {
  const token = firstTeam(args);
  if (token === undefined || token === 'this' || token === 'default') {
    const team = ai.rules.resolveTeam(token);
    return team !== null && ai.teams.hasAnyUnits(team);
  }
  // a named team: the instance being considered when it is one of that name, else any instance with units (ScriptConditions.cpp:377-396)
  const current = ai.rules.resolveTeam('this');
  if (current !== null && current !== 'default' && ai.teams.nameOf(current) === token.named) return ai.teams.hasAnyUnits(current);
  for (const inst of ai.teams.instancesNamed(token.named)) if (ai.teams.hasAnyUnits(inst)) return true;
  return false;
});

reg(['teamDestroyed'], (ai, args) => {
  const team = ai.rules.resolveTeam(firstTeam(args));
  if (team === null) return false;
  return !ai.teams.hasAnyObjects(team);
});

// ---- Milestone 6b: powers, tech buildings, capture and unit health (aiplayer/powers.ts) -----------------------------------------------------

/** The 6b conditions are false on an older ruleset, as they were (it has no powers, tech buildings or capturable units to ask about). */
const reg6b = (kinds: readonly string[], fn: ConditionFn): void => reg(kinds, (ai, args) => isV4Ruleset(ai.w.content) && fn(ai, args));
reg6b(['specialPowerReady', 'skirmishSpecialPowerReady'], specialPowerReady);
reg6b(['techBuildingWithinDistance', 'skirmishTechBuildingWithinDistance'], techBuildingWithinDistance);
reg6b(['unownedFactionUnitExists', 'skirmishUnownedFactionUnitExists'], unownedFactionUnitExists);
reg6b(['unitHealth'], unitHealth);

// ---- GLA milestone (WP-C): the conditions the three generals' lists add (aiplayer/gla.ts) ---------------------------------------------------------

registerGlaConditions(reg);
