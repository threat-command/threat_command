// Action kinds of the compiled skirmish scripts (docs/components/skirmish-ai.md "Vocabulary"), ported from `ScriptActions.cpp` / `ScriptEngine.cpp`. An action is
// `(ai, args) => void`; it acts on the AI's own state or issues commands. Kinds the engine does not know are inert and reported once (`aiUnsupported`).

import type { AiArg, TeamToken } from '../../contracts';
import { firstArea, firstBool, firstPlayer, firstTeam, nthBool, nthNumber, nthString, nthTeam } from '../args';
import {
  teamApplyAttackPriority, teamAttackArea, teamFollowApproachPath, teamGuardArea, teamHunt, teamMergeInto, teamMoveToApproachPath, teamMoveTowardsNearestObjectType, teamStop,
} from '../behaviours';
import type { TeamRef } from '../behaviours';
import type { AiPlayer } from '../player';
import { isStructure, isUnderConstruction, isV4Ruleset } from '../objects';
import { areaNameOf, resolvePlayerToken } from '../world';
import { fireAtMostCost, fireAtOwn, fireBlackout, fireHack, fireJetPack } from '../powers';
import {
  commandButtonReady, teamCaptureNearestUnownedFactionUnit, teamEnterNamed, teamEnterOwnStructure, teamExitAll, teamGarrisonNearestBuilding, teamUseCommandButton, teamUseCommandButtonOnNearestObjectType,
  buttonNamed,
} from '../teamOrders';
import { commandButtonHuntOf } from '../../ai/commandButtonHunt';
import { registerGlaActions } from '../gla';

export type ActionFn = (ai: AiPlayer, args: readonly AiArg[]) => void;

// persist: immutable - the action table, filled when the module loads
export const ACTIONS = new Map<string, ActionFn>();

function reg(kinds: readonly string[], fn: ActionFn): void {
  for (const k of kinds) ACTIONS.set(k, fn);
}

/** The n-th team argument of an action, resolved against the calling team: `<This Team>`, the default team, or a named team's first instance. */
function teamAt(ai: AiPlayer, args: readonly AiArg[], n: number): TeamRef | null {
  const token = nthTeam(args, n);
  if (token === undefined && n > 0) return null;
  return ai.rules.resolveTeam(token);
}

/** A team prototype named by an action (`BUILD_TEAM`, priorities): a team token's name or a plain string. */
function protoOf(ai: AiPlayer, args: readonly AiArg[]): number {
  const token: TeamToken | undefined = firstTeam(args);
  if (token !== undefined && typeof token === 'object') return ai.teams.protoIndex(token.named);
  if (token === 'this' || token === undefined) {
    const t = ai.rules.resolveTeam(token);
    if (t !== null && t !== 'default') return t.proto;
    const name = nthString(args, 0);
    return name === undefined ? -1 : ai.teams.protoIndex(name);
  }
  return -1;
}

// ---- counters, flags, timers, scripts ------------------------------------------------------------------------------------------------------

reg(['incrementCounter'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.addCounter(name, nthNumber(args, 0) ?? 1);
});
reg(['decrementCounter'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.addCounter(name, -(nthNumber(args, 0) ?? 1));
});
reg(['setCounter'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.setCounter(name, nthNumber(args, 0) ?? 0);
});
reg(['setFlag'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.setFlag(name, firstBool(args) ?? true);
});
/** `SET_TIMER`: a countdown in frames. */
reg(['setTimer'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.setTimer(name, nthNumber(args, 0) ?? 0);
});
/** `SET_MILLISECOND_TIMER`: despite the name its argument is in seconds (UI text "Seconds countdown timer"): ceil(seconds x 30) frames. */
reg(['setMillisecondTimer'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.setTimer(name, Math.ceil(Math.fround((nthNumber(args, 0) ?? 0) * 30)));
});
reg(['setRandomTimer'], (ai, args) => {
  const name = nthString(args, 0);
  const lo = nthNumber(args, 0);
  const hi = nthNumber(args, 1);
  if (name !== undefined && lo !== undefined && hi !== undefined) ai.rules.setTimer(name, ai.rng.int(Math.min(lo, hi), Math.max(lo, hi)));
});
reg(['setRandomMillisecondTimer'], (ai, args) => {
  const name = nthString(args, 0);
  const lo = nthNumber(args, 0);
  const hi = nthNumber(args, 1);
  if (name !== undefined && lo !== undefined && hi !== undefined) ai.rules.setTimer(name, Math.ceil(Math.fround(ai.rng.real(Math.min(lo, hi), Math.max(lo, hi)) * 30)));
});
reg(['stopTimer'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.stopTimer(name);
});
reg(['restartTimer'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.restartTimer(name);
});
reg(['addToMsecTimer'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.adjustTimer(name, Math.ceil(Math.fround((nthNumber(args, 0) ?? 0) * 30)));
});
reg(['subFromMsecTimer'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.adjustTimer(name, -Math.ceil(Math.fround((nthNumber(args, 0) ?? 0) * 30)));
});
reg(['enableScript'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.setActive(name, true);
});
reg(['disableScript'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.setActive(name, false);
});
reg(['callSubroutine'], (ai, args) => {
  const name = nthString(args, 0);
  if (name !== undefined) ai.rules.callSubroutine(name);
});
reg(['noOp'], () => {});

// ---- the player AI --------------------------------------------------------------------------------------------------------------------------

reg(['buildBuilding', 'skirmishBuildBuilding'], (ai, args) => {
  const template = nthString(args, 0);
  if (template !== undefined) ai.base.markBuild(template, args[1] === 'save'); // `save` (a 2050 plan's second argument): hold the army back for this structure's price (base/index.ts)
});
reg(['buildStructureFront', 'skirmishBuildStructureFront'], (ai, args) => {
  const template = nthString(args, 0);
  if (template !== undefined) ai.base.buildDefenseStructure(template, false);
});
reg(['buildStructureFlank', 'skirmishBuildStructureFlank'], (ai, args) => {
  const template = nthString(args, 0);
  if (template !== undefined) ai.base.buildDefenseStructure(template, true);
});
reg(['buildWallSegment', 'skirmishBuildWallSegment'], (ai, args) => {
  const template = nthString(args, 0);
  if (template !== undefined) ai.base.buildWallSegment(template);
});
reg(['buildDefenseFront', 'skirmishBuildBaseDefenseFront'], (ai) => ai.base.buildBaseDefense(false));
reg(['buildDefenseFlank', 'skirmishBuildBaseDefenseFlank'], (ai) => ai.base.buildBaseDefense(true));
reg(['buildSupplyCenter', 'aiPlayerBuildSupplyCenter'], (ai, args) => {
  const template = nthString(args, 0);
  if (template !== undefined) ai.base.buildBySupplies(nthNumber(args, 0) ?? 0, template);
});
reg(['buildUpgrade', 'aiPlayerBuildUpgrade'], (ai, args) => {
  const upgrade = nthString(args, 0);
  if (upgrade !== undefined && !ai.doctrine.has('purchases')) ai.econ.buildUpgrade(upgrade, args[1] === 'save'); // with `purchases` on the doctrine chooses the upgrades (doctrine/purchases.ts)
});
reg(['buildTeam'], (ai, args) => {
  const idx = protoOf(ai, args);
  if (idx >= 0) ai.teams.buildSpecificTeam(idx, true);
});
reg(['recruitTeam'], (ai, args) => {
  const idx = protoOf(ai, args);
  if (idx >= 0) ai.teams.recruitSpecificTeam(idx, nthNumber(args, 0) ?? 0);
});
/** `PLAYER_GIVE_MONEY`: EA's cheat. The only player a controller can pay is itself (the command pays the commanding player). */
reg(['giveMoney', 'playerGiveMoney'], (ai, args) => {
  const amount = nthNumber(args, 0);
  if (amount === undefined || amount === 0) return;
  const player = resolvePlayerToken(ai, firstPlayer(args));
  if (player !== ai.player) {
    ai.unsupported('giveMoney:otherPlayer');
    return;
  }
  ai.issue({ type: 'ai.giveMoney', player: ai.player, amount });
});
reg(['sellEverything', 'playerSellEverything'], (ai) => {
  const ids = ai.tv.mine.filter((o) => isStructure(o) && !isUnderConstruction(o)).map((o) => o.id);
  if (ids.length > 0) ai.issue({ type: 'sell', player: ai.player, objects: ids });
});
reg(['enableBaseConstruction', 'playerEnableBaseConstruction'], (ai) => { ai.canBuildBase = true; });
reg(['disableBaseConstruction', 'playerDisableBaseConstruction'], (ai) => { ai.canBuildBase = false; });
reg(['enableUnitConstruction', 'playerEnableUnitConstruction'], (ai) => { ai.canBuildUnits = true; });
reg(['disableUnitConstruction', 'playerDisableUnitConstruction'], (ai) => { ai.canBuildUnits = false; });
reg(['objectListAdd', 'objectListAddObjectType'], (ai, args) => {
  const list = nthString(args, 0);
  const template = nthString(args, 1);
  if (list === undefined || template === undefined) return;
  const cur = ai.lists.get(list) ?? [];
  if (!cur.includes(template)) ai.lists.set(list, [...cur, template]);
});
reg(['objectListRemove', 'objectListRemoveObjectType'], (ai, args) => {
  const list = nthString(args, 0);
  const template = nthString(args, 1);
  if (list === undefined || template === undefined) return;
  const cur = ai.lists.get(list);
  if (cur !== undefined) ai.lists.set(list, cur.filter((t) => t !== template));
});

// ---- team orders ----------------------------------------------------------------------------------------------------------------------------

reg(['teamGuardArea'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) teamGuardArea(ai, team, areaNameOf(ai, firstArea(args), team));
});
reg(['teamHunt'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) teamHunt(ai, team);
});
/** `doTeamHuntWithCommandButton`: each member with the button hunts with it (WP-C's `commandButtonHunt`); the order is a command so a replay without the controller agrees. */
reg(['teamHuntWithCommandButton'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (!isV4Ruleset(ai.w.content)) { if (team !== null) teamHunt(ai, team); return; } // before gen.rules/4 the button was ignored and the team simply hunted
  const button = buttonNamed(ai, nthString(args, 0));
  if (team === null || button === undefined) return;
  // EA refuses a power button that needs no object target and any button type the hunt cannot serve
  if ((button.action === 'specialPower' || button.action === 'specialPowerFromShortcut') && !button.options.includes('needTargetEnemyObject') && !button.options.includes('needTargetNeutralObject')
    && !button.options.includes('needTargetAllyObject')) return;
  const members = ai.teams.membersOf(team).filter((o) => o.slots.ai !== undefined);
  if (members.length > 0) ai.issue({ type: 'commandButtonHunt', player: ai.player, objects: members.map((o) => o.id), button: button.id });
});
reg(['teamAttackArea'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) teamAttackArea(ai, team, areaNameOf(ai, firstArea(args), team));
});
reg(['teamFollowPath', 'teamFollowApproachPath', 'skirmishFollowApproachPath'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  const label = nthString(args, 0);
  if (team !== null && label !== undefined) teamFollowApproachPath(ai, team, label, nthBool(args, 0) ?? false, nthBool(args, 1) ?? false);
});
reg(['teamMoveToApproachPath', 'skirmishMoveToApproachPath'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  const label = nthString(args, 0);
  if (team !== null && label !== undefined) teamMoveToApproachPath(ai, team, label, firstBool(args) ?? false);
});
reg(['teamStop'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) teamStop(ai, team, false);
});
reg(['teamStopAndDisband'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) teamStop(ai, team, true);
});
reg(['teamMergeInto'], (ai, args) => {
  const src = teamAt(ai, args, 0);
  const dst = teamAt(ai, args, 1);
  if (src !== null && dst !== null) teamMergeInto(ai, src, dst);
});
reg(['teamAvailableForRecruitment'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null && team !== 'default') team.recruitable = firstBool(args) ?? true;
});
reg(['teamIncreasePriority'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null && team !== 'default') ai.teams.increasePriority(team.proto);
});
reg(['teamDecreasePriority'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null && team !== 'default') ai.teams.decreasePriority(team.proto);
});
reg(['teamApplyAttackPrioritySet'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  const set = nthString(args, 0);
  if (team !== null && set !== undefined) teamApplyAttackPriority(ai, team, set);
});
reg(['teamExecuteSequentialScript'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  const script = nthString(args, 0);
  if (team !== null && team !== 'default' && script !== undefined) {
    teamStop(ai, team, false); // starting a sequential script idles the team so that it can begin (ScriptActions.cpp:4780)
    ai.teams.startSequential(team, script, 0);
  }
});
reg(['teamExecuteSequentialScriptLooping'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  const script = nthString(args, 0);
  if (team !== null && team !== 'default' && script !== undefined) {
    teamStop(ai, team, false);
    ai.teams.startSequential(team, script, (nthNumber(args, 0) ?? 1) - 1);
  }
});
reg(['teamStopSequentialScript'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null && team !== 'default') team.sequential.length = 0;
});
reg(['teamMoveTowardsNearestObjectType'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  const type = nthString(args, 0);
  if (team !== null && type !== undefined) teamMoveTowardsNearestObjectType(ai, team, type, firstArea(args));
});

/** An order that exists only on gen.rules/4 rulesets: on an older one it is inert and reported once, as it was before Milestone 6b. */
function reg6b(kinds: readonly string[], fn: ActionFn): void {
  for (const k of kinds) ACTIONS.set(k, (ai, args) => { if (isV4Ruleset(ai.w.content)) fn(ai, args); else ai.unsupported(k); });
}

// ---- Milestone 6b: powers, garrisons, capture and command-button abilities (aiplayer/powers.ts, teamOrders.ts) ----------------------------------

reg6b(['skirmishFireSpecialPowerAtMostCost'], (ai, args) => { if (!ai.doctrine.has('powers')) fireAtMostCost(ai, args); }); // with `powers` on the doctrine fires the powers (doctrine/powers.ts)
// engine extensions for the 2050 plans (no EA action): a buff fired at the AI's own units, and an object upgrade researched at the AI's own structures
reg6b(['skirmishFireSpecialPowerAtOwn'], (ai, args) => { if (!ai.doctrine.has('powers')) fireAtOwn(ai, args); });
reg6b(['skirmishFireHack'], (ai, args) => { if (!ai.doctrine.has('abilities')) fireHack(ai, args); }); // with the `abilities` feature the doctrine fires it (doctrine/abilities.ts)
reg6b(['skirmishFireBlackout'], (ai, args) => { if (!ai.doctrine.has('abilities')) fireBlackout(ai, args); }); // with the `abilities` feature the doctrine fires it (doctrine/abilities.ts)
// Engine extension (2050 plans): `skirmishRearmWave` arms the attack hook of every team that has been sent and now stands idle or on guard (`Teams.rearmSettled`); the plan runs it late in the game
reg6b(['skirmishRearmWave'], (ai) => { for (const inst of [...ai.teams.instances]) ai.teams.rearmSettled(inst); });
reg6b(['skirmishFireJetPack'], (ai, args) => { if (!ai.doctrine.has('abilities')) fireJetPack(ai, args); }); // with the `abilities` feature the doctrine fires it (doctrine/abilities.ts)
reg6b(['teamEnterOwnStructure'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) teamEnterOwnStructure(ai, ai.teams.membersOf(team), nthString(args, 0));
});
reg6b(['buildObjectUpgrade'], (ai, args) => {
  const upgrade = nthString(args, 0);
  if (upgrade !== undefined && !ai.doctrine.has('purchases')) ai.econ.buildObjectUpgrade(upgrade, nthString(args, 1));
});
reg6b(['teamEnterNamed'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) teamEnterNamed(ai, ai.teams.membersOf(team), nthString(args, 0));
});
reg6b(['teamGarrisonNearestBuilding'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) teamGarrisonNearestBuilding(ai, ai.teams.membersOf(team));
});
reg6b(['teamExitAll'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) teamExitAll(ai, ai.teams.membersOf(team));
});
reg6b(['teamCaptureNearestUnownedFactionUnit'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) teamCaptureNearestUnownedFactionUnit(ai, ai.teams.membersOf(team));
});
reg6b(['teamUseCommandButtonAbility'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) teamUseCommandButton(ai, ai.teams.membersOf(team), nthString(args, 0));
});
reg6b(['teamPartialUseCommandButton'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  const percent = nthNumber(args, 0);
  if (team !== null && percent !== undefined) teamUseCommandButton(ai, ai.teams.membersOf(team), nthString(args, 0), percent / 100);
});
reg6b(['teamAllUseCommandButtonOnNearestObjectType'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) teamUseCommandButtonOnNearestObjectType(ai, ai.teams.membersOf(team), nthString(args, 0), nthString(args, 1));
});
/** `SKIRMISH_WAIT_FOR_COMMANDBUTTON_AVAILABLE_ALL` (sequential scripts only): the instruction waits until every member that has the button can press it. */
reg6b(['skirmishWaitForCommandButtonAvailableAll'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team === null || team === 'default') return;
  if (!commandButtonReady(ai, ai.teams.membersOf(team), nthString(args, 0), true)) {
    const run = team.sequential[0];
    if (run !== undefined) run.hold = true;
  }
});
/** `TEAM_LOAD_TRANSPORTS`: the team's transports take the team's other units, each unit into the first transport with room (EA solves a partition; this is its fast solution's shape). */
function loadTransports(ai: AiPlayer, team: TeamRef): void {
  const members = ai.teams.membersOf(team);
  const transports = members.filter((o) => o.template.kinds.includes('transport') && o.slots.contain !== undefined).map((o) => ({ o, room: (o.slots.contain?.capacity() ?? 0) - (o.slots.contain?.used() ?? 0), take: [] as number[] }));
  for (const u of members) {
    if (u.template.kinds.includes('transport')) continue;
    const slots = Math.max(1, u.template.transportSlots ?? 1);
    const t = transports.find((x) => x.room >= slots);
    if (t === undefined) continue;
    t.room -= slots;
    t.take.push(u.id);
  }
  for (const t of transports) if (t.take.length > 0) ai.issue({ type: 'enter', player: ai.player, objects: t.take, target: t.o.id });
}
reg6b(['teamLoadTransports'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team !== null) loadTransports(ai, team);
});
// Engine extension (2050 plans, the Ark): the same load, but the team counts as ordered this tick, so a sequential script waits for the riders to be aboard before its next step
// marches. Without it the move that follows in the same tick replaces the `enter` and the carrier drives off empty. EA's action is left as it was (Zero Hour scripts hash as before).
reg6b(['teamBoardTransports'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  if (team === null) return;
  loadTransports(ai, team);
  ai.teams.ordered(team);
});
/** `TEAM_SET_ATTITUDE`: kept on the team instance. The sim has no attitude system yet, so nothing reads it (the stock scripts only set it). */
reg6b(['teamSetAttitude'], (ai, args) => {
  const team = teamAt(ai, args, 0);
  const mood = nthNumber(args, 0);
  if (team !== null && team !== 'default' && mood !== undefined) team.attitude = mood;
});

// GLA milestone (WP-C): the kinds the three generals' lists add (aiplayer/gla.ts)
registerGlaActions(reg, teamAt);

// Kinds the engine does not interpret stay unregistered: inert, reported once.
export const KNOWN_UNSUPPORTED_ACTIONS: readonly string[] = [];
void commandButtonHuntOf;

