// The closed vocabulary the skirmish AI's scripts compile to (plan 6.4, decision M6-S1): one row per script condition and action kind
// `SkirmishScripts.scb` uses (27 conditions, 46 actions on USA and China), each naming the engine kind, the parameter types EA's template
// requires (checked: a script whose parameters do not match is reported and compiled to nothing) and how the arguments are laid out.
// The vocabulary is documented in docs/formats/ruleset.md (gen.rules/3, "Skirmish AI vocabulary"); WP-A's interpreter reads it.
//
// Conventions, all stated once here:
//  - a SIDE parameter becomes `{player}` (`<This Player>` -> 'this', `<This Player's Enemy>` -> 'enemy', anything else `{named}`),
//    a TEAM `{team}` (`<This Team>` -> 'this', the list's own `teamSkirmish<Faction>` -> 'default', else `{named}`),
//    a TRIGGER_AREA `{area}` (`[Skirmish]MyInnerPerimeter` -> 'myInner', ... 'enemyOuter', else `{map: name}`),
//    a COMPARISON `{cmp}`; every comparison reads "actual <cmp> n" (EA's PLAYER_HAS_CREDITS reads "n <cmp> money": the compiler flips it);
//  - an OBJECT_TYPE is a template id ('zh.AmericaBarracks') or the name of an object list defined by the list's own scripts;
//  - COUNTER / FLAG / SCRIPT / ATTACK_PRIORITY_SET / WAYPOINT_PATH / COMMANDBUTTON / UNIT parameters are plain strings;
//  - UPGRADE / SCIENCE / SPECIAL_POWER become ruleset ids ('zh.Upgrade_AmericaAdvancedControlRods');
//  - timers are in ticks (EA frames: SET_TIMER already is; SET_MILLISECOND_TIMER's seconds are converted with EA's float32 arithmetic).
import type { AiArgV3 } from '@threat-command/packs';
import type { ScbParam } from '@threat-command/formats';
import { SCB_COMPARISONS } from '@threat-command/formats';
import { toEngineCondition } from '../../../ini/conditions';
import { OBJECT_STATUS } from '../names';

export type Cmp = 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne';
const FLIP: Readonly<Record<Cmp, Cmp>> = { lt: 'gt', le: 'ge', eq: 'eq', ge: 'le', gt: 'lt', ne: 'ne' };

/** What the converters need from the surrounding list. */
export interface ConvEnv {
  /** 'SkirmishAmerica': the player whose list is being compiled. */
  listName: string;
  /** Object list name to its member templates (ids), from the list's own OBJECTLIST_ADDOBJECTTYPE actions. */
  objectLists: ReadonlyMap<string, readonly string[]>;
  /** An object template name to its ruleset id, or undefined when the install has none. */
  object(name: string): string | undefined;
  upgrade(name: string): string | undefined;
  science(name: string): string | undefined;
  specialPower(name: string): string | undefined;
  /** gen.rules/6: a command button's name to its ruleset id (an exact match); absent before schema 6, where a button stays the name the script wrote. */
  command?(name: string): string | undefined;
  faction(side: string): string | undefined;
  /** Reports a reference the install does not have (warning). */
  dead(what: string, name: string): void;
}

export type ConvName =
  | 'int' | 'real' | 'bool' | 'name' | 'cmp' | 'cmpFlip' | 'player' | 'team' | 'area' | 'objects' | 'upgrade' | 'science' | 'specialPower' | 'button' | 'faction' | 'seconds' | 'status';

export function cmpOf(p: ScbParam): Cmp {
  return SCB_COMPARISONS[p.int] ?? 'eq';
}

const AREA = /^\[Skirmish\](My|Enemy)(Inner|Outer)Perimeter$/i;

export function convert(name: ConvName, p: ScbParam, env: ConvEnv): AiArgV3 {
  switch (name) {
    case 'int': return p.int;
    case 'real': return p.real;
    case 'bool': return p.int !== 0;
    case 'name': return p.string;
    case 'cmp': return { cmp: cmpOf(p) };
    case 'cmpFlip': return { cmp: FLIP[cmpOf(p)] };
    case 'player': {
      if (p.string === '<This Player>') return { player: 'this' };
      if (p.string === "<This Player's Enemy>") return { player: 'enemy' };
      return { player: { named: p.string } };
    }
    case 'team': {
      if (p.string === '<This Team>') return { team: 'this' };
      if (p.string === `team${env.listName}`) return { team: 'default' };
      return { team: { named: p.string } };
    }
    case 'area': {
      const m = AREA.exec(p.string);
      if (m) return { area: `${m[1]!.toLowerCase()}${m[2]}` as 'myInner' | 'myOuter' | 'enemyInner' | 'enemyOuter' };
      return { area: { map: p.string } };
    }
    case 'objects': {
      if (env.objectLists.has(p.string)) return p.string;
      const id = env.object(p.string);
      if (id === undefined) {
        env.dead('object', p.string);
        return `zh.${p.string}`;
      }
      return id;
    }
    case 'upgrade': {
      const id = env.upgrade(p.string);
      if (id === undefined) env.dead('upgrade', p.string);
      return id ?? `zh.${p.string}`;
    }
    case 'science': {
      const id = env.science(p.string);
      if (id === undefined) env.dead('science', p.string);
      return id ?? `zh.${p.string}`;
    }
    case 'specialPower': {
      const id = env.specialPower(p.string);
      if (id === undefined) env.dead('specialPower', p.string);
      return id ?? `zh.${p.string}`;
    }
    // gen.rules/6: the plan holds the button's ruleset id, so the sim never adds a prefix; a name the install lacks stays as written (the sim finds nothing, as before)
    case 'button': return env.command?.(p.string) ?? p.string;
    case 'faction': return env.faction(p.string) ?? p.string;
    // gen.rules/5: EA seconds as ticks, and an OBJECT_STATUS parameter (`IS_FIRING_WEAPON`) as the engine's status name
    case 'seconds': return secondsToTicks(p.real);
    case 'status': return OBJECT_STATUS.engine(p.string) ?? toEngineCondition(p.string);
  }
}

/** One argument of a compiled step: a converted parameter, or a literal. */
export type ArgSpec = readonly [index: number, conv: ConvName] | { readonly lit: AiArgV3 };

export interface Row {
  /** EA's internal name (the `.scb` name key). */
  ea: string;
  /** The engine kind. */
  kind: string;
  /** The parameter type names EA's template requires, in order. */
  sig: readonly string[];
  args: readonly ArgSpec[];
  /** True for a kind no Milestone 6 interpreter implements: the step is still emitted (the sim reports it once and ignores it), and the ledger counts it. */
  unsupported?: true;
}

const T = (kind: string, ea: string, sig: string[], args: ArgSpec[], unsupported?: true): Row => ({ ea, kind, sig, args, ...(unsupported ? { unsupported } : {}) });
const team = (ea: string, kind: string, extra: string[] = [], args: ArgSpec[] = []): Row => T(kind, ea, ['TEAM', ...extra], [[0, 'team'], ...args]);
const player = (ea: string, kind: string, extra: string[] = [], args: ArgSpec[] = []): Row => T(kind, ea, ['SIDE', ...extra], [[0, 'player'], ...args]);

const OBJECT = ['OBJECT_TYPE'] as const;

/** The 27 condition kinds of the stock skirmish lists. */
export const CONDITION_ROWS: readonly Row[] = [
  T('always', 'CONDITION_TRUE', [], []),
  T('flag', 'FLAG', ['FLAG', 'BOOLEAN'], [[0, 'name'], [1, 'bool']]),
  T('counter', 'COUNTER', ['COUNTER', 'COMPARISON', 'INT'], [[0, 'name'], [1, 'cmp'], [2, 'int']]),
  T('timerExpired', 'TIMER_EXPIRED', ['COUNTER'], [[0, 'name']]),
  T('hasObjectCount', 'PLAYER_HAS_OBJECT_COMPARISON', ['SIDE', 'COMPARISON', 'INT', ...OBJECT], [[3, 'objects'], [1, 'cmp'], [2, 'int'], [0, 'player']]),
  // BUILT_BY_PLAYER is "the player has at least one object of the type" (ScriptConditions.cpp:881): the same shape as hasObjectCount
  T('builtByPlayer', 'BUILT_BY_PLAYER', [...OBJECT, 'SIDE'], [[0, 'objects'], { lit: { cmp: 'ge' } }, { lit: 1 }, [1, 'player']]),
  // EA evaluates PLAYER_HAS_CREDITS as `n <cmp> money`; compiled as `money <flipped cmp> n`
  T('credits', 'PLAYER_HAS_CREDITS', ['INT', 'COMPARISON', 'SIDE'], [[1, 'cmpFlip'], [0, 'int'], [2, 'player']]),
  T('powerPercent', 'PLAYER_POWER_COMPARE_PERCENT', ['SIDE', 'COMPARISON', 'INT'], [[1, 'cmp'], [2, 'int'], [0, 'player']]),
  player('PLAYER_HAS_POWER', 'hasPower'),
  player('PLAYER_HAS_NO_POWER', 'noPower'),
  T('startPositionIs', 'START_POSITION_IS', ['SIDE', 'INT'], [[1, 'int'], [0, 'player']]),
  T('namedNotDestroyed', 'NAMED_NOT_DESTROYED', ['UNIT'], [[0, 'name']]),
  team('TEAM_HAS_UNITS', 'teamHasUnits'),
  T('teamInsideArea', 'TEAM_INSIDE_AREA_PARTIALLY', ['TEAM', 'TRIGGER_AREA', 'SURFACES_ALLOWED'], [[0, 'team'], [1, 'area'], [2, 'int'], { lit: 'partially' }]),
  T('teamInsideArea', 'TEAM_OUTSIDE_AREA_ENTIRELY', ['TEAM', 'TRIGGER_AREA', 'SURFACES_ALLOWED'], [[0, 'team'], [1, 'area'], [2, 'int'], { lit: 'outsideEntirely' }]),
  T('valueInArea', 'SKIRMISH_VALUE_IN_AREA', ['SIDE', 'COMPARISON', 'INT', 'TRIGGER_AREA'], [[0, 'player'], [1, 'cmp'], [2, 'int'], [3, 'area']]),
  T('unitTypeInArea', 'PLAYER_HAS_COMPARISON_UNIT_TYPE_IN_TRIGGER_AREA', ['SIDE', 'COMPARISON', 'INT', ...OBJECT, 'TRIGGER_AREA'],
    [[0, 'player'], [1, 'cmp'], [2, 'int'], [3, 'objects'], [4, 'area']]),
  T('supplySourceSafe', 'SUPPLY_SOURCE_SAFE', ['SIDE', 'INT'], [[0, 'player'], [1, 'int']]),
  T('playerFaction', 'SKIRMISH_PLAYER_FACTION', ['SIDE', 'FACTION_NAME'], [[0, 'player'], [1, 'faction']]),
  T('builtUpgrade', 'PLAYER_BUILT_UPGRADE', ['SIDE', 'UPGRADE'], [[0, 'player'], [1, 'upgrade']]),
  team('TEAM_DESTROYED', 'teamDestroyed'),
  T('unownedFactionUnitExists', 'SKIRMISH_UNOWNED_FACTION_UNIT_EXISTS', ['SIDE', 'COMPARISON', 'INT'], [[0, 'player'], [1, 'cmp'], [2, 'int']]),
  T('techBuildingWithinDistance', 'SKIRMISH_TECH_BUILDING_WITHIN_DISTANCE', ['SIDE', 'REAL', 'TRIGGER_AREA'], [[0, 'player'], [1, 'real'], [2, 'area']]),
  player('PLAYER_ALL_DESTROYED', 'allDestroyed'),
  T('unitHealth', 'UNIT_HEALTH', ['UNIT', 'COMPARISON', 'INT'], [[0, 'name'], [1, 'cmp'], [2, 'int']]),
  T('acquiredScience', 'PLAYER_ACQUIRED_SCIENCE', ['SIDE', 'SCIENCE'], [[0, 'player'], [1, 'science']]),
  T('specialPowerReady', 'SKIRMISH_SPECIAL_POWER_READY', ['SIDE', 'SPECIAL_POWER'], [[0, 'player'], [1, 'specialPower']]),
];

const BUTTON = 'COMMANDBUTTON_ALL_ABILITIES';

/**
 * The 46 action kinds. OBJECTLIST_ADDOBJECTTYPE and SET_ATTACK_PRIORITY_THING have no row: the compiler folds them into `objectLists` and
 * `attackPrioritySets`. SET_MILLISECOND_TIMER and the one-parameter SKIRMISH_BUILD_BASE_DEFENSE_FRONT are special-cased in scripts.ts.
 */
export const ACTION_ROWS: readonly Row[] = [
  T('enableScript', 'ENABLE_SCRIPT', ['SCRIPT'], [[0, 'name']]),
  T('disableScript', 'DISABLE_SCRIPT', ['SCRIPT'], [[0, 'name']]),
  T('callSubroutine', 'CALL_SUBROUTINE', ['SCRIPT_SUBROUTINE'], [[0, 'name']]),
  T('noOp', 'NO_OP', [], []),
  T('setFlag', 'SET_FLAG', ['FLAG', 'BOOLEAN'], [[0, 'name'], [1, 'bool']]),
  T('setCounter', 'SET_COUNTER', ['COUNTER', 'INT'], [[0, 'name'], [1, 'int']]),
  T('incrementCounter', 'INCREMENT_COUNTER', ['INT', 'COUNTER'], [[1, 'name'], [0, 'int']]),
  T('setTimer', 'SET_TIMER', ['COUNTER', 'INT'], [[0, 'name'], [1, 'int']]),
  T('buildBuilding', 'SKIRMISH_BUILD_BUILDING', [...OBJECT], [[0, 'objects']]),
  T('buildStructureFront', 'SKIRMISH_BUILD_STRUCTURE_FRONT', [...OBJECT], [[0, 'objects']]),
  T('buildStructureFlank', 'SKIRMISH_BUILD_STRUCTURE_FLANK', [...OBJECT], [[0, 'objects']]),
  T('buildDefenseFront', 'SKIRMISH_BUILD_BASE_DEFENSE_FRONT', [], []),
  T('buildDefenseFlank', 'SKIRMISH_BUILD_BASE_DEFENSE_FLANK', [], []),
  T('buildSupplyCenter', 'AI_PLAYER_BUILD_SUPPLY_CENTER', ['SIDE', ...OBJECT, 'INT'], [[0, 'player'], [1, 'objects'], [2, 'int']]),
  T('buildUpgrade', 'AI_PLAYER_BUILD_UPGRADE', ['SIDE', 'UPGRADE'], [[0, 'player'], [1, 'upgrade']]),
  team('BUILD_TEAM', 'buildTeam'),
  T('giveMoney', 'PLAYER_GIVE_MONEY', ['SIDE', 'INT'], [[0, 'player'], [1, 'int']]),
  player('PLAYER_SELL_EVERYTHING', 'sellEverything'),
  player('PLAYER_ENABLE_UNIT_CONSTRUCTION', 'enableUnitConstruction'),
  player('PLAYER_ENABLE_BASE_CONSTRUCTION', 'enableBaseConstruction'),
  team('TEAM_GUARD_AREA', 'teamGuardArea', ['TRIGGER_AREA'], [[1, 'area']]),
  team('TEAM_ATTACK_AREA', 'teamAttackArea', ['TRIGGER_AREA'], [[1, 'area']]),
  team('TEAM_HUNT', 'teamHunt'),
  team('TEAM_STOP', 'teamStop'),
  team('TEAM_STOP_AND_DISBAND', 'teamStopAndDisband'),
  team('TEAM_EXIT_ALL', 'teamExitAll'),
  team('TEAM_LOAD_TRANSPORTS', 'teamLoadTransports'),
  team('TEAM_DECREASE_PRIORITY', 'teamDecreasePriority'),
  team('TEAM_AVAILABLE_FOR_RECRUITMENT', 'teamAvailableForRecruitment', ['BOOLEAN'], [[1, 'bool']]),
  team('TEAM_MERGE_INTO_TEAM', 'teamMergeInto', ['TEAM'], [[1, 'team']]),
  team('TEAM_EXECUTE_SEQUENTIAL_SCRIPT', 'teamExecuteSequentialScript', ['SCRIPT'], [[1, 'name']]),
  team('SKIRMISH_MOVE_TO_APPROACH_PATH', 'teamMoveToApproachPath', ['SKIRMISH_WAYPOINT_PATH'], [[1, 'name']]),
  team('SKIRMISH_FOLLOW_APPROACH_PATH', 'teamFollowApproachPath', ['SKIRMISH_WAYPOINT_PATH', 'BOOLEAN'], [[1, 'name'], [2, 'bool']]),
  team('TEAM_MOVE_TOWARDS_NEAREST_OBJECT_TYPE', 'teamMoveTowardsNearestObjectType', [...OBJECT, 'TRIGGER_AREA'], [[1, 'objects'], [2, 'area']]),
  team('TEAM_APPLY_ATTACK_PRIORITY_SET', 'teamApplyAttackPrioritySet', ['ATTACK_PRIORITY_SET'], [[1, 'name']]),
  team('TEAM_USE_COMMANDBUTTON_ABILITY', 'teamUseCommandButtonAbility', [BUTTON], [[1, 'button']]),
  team('TEAM_HUNT_WITH_COMMAND_BUTTON', 'teamHuntWithCommandButton', [BUTTON], [[1, 'button']]),
  // EA's order is (percent, team, button); the subject team goes first like every other team action
  T('teamPartialUseCommandButton', 'TEAM_PARTIAL_USE_COMMANDBUTTON', ['REAL', 'TEAM', BUTTON], [[1, 'team'], [0, 'real'], [2, 'button']]),
  team('TEAM_GARRISON_NEAREST_BUILDING', 'teamGarrisonNearestBuilding'),
  team('TEAM_CAPTURE_NEAREST_UNOWNED_FACTION_UNIT', 'teamCaptureNearestUnownedFactionUnit'),
  team('TEAM_SET_ATTITUDE', 'teamSetAttitude', ['AI_MOOD'], [[1, 'int']]),
  // Milestone 6b: the named garrison buildings and the special powers are interpreted now, and the four kinds the generals' lists add get their rows
  team('TEAM_ENTER_NAMED', 'teamEnterNamed', ['UNIT'], [[1, 'name']]),
  T('skirmishFireSpecialPowerAtMostCost', 'SKIRMISH_FIRE_SPECIAL_POWER_AT_MOST_COST', ['SIDE', 'SPECIAL_POWER'], [[0, 'player'], [1, 'specialPower']]),
  team('TEAM_STOP_SEQUENTIAL_SCRIPT', 'teamStopSequentialScript'),
  T('recruitTeam', 'RECRUIT_TEAM', ['TEAM', 'REAL'], [[0, 'team'], [1, 'real']]),
  team('TEAM_ALL_USE_COMMANDBUTTON_ON_NEAREST_OBJECTTYPE', 'teamAllUseCommandButtonOnNearestObjectType', [BUTTON, ...OBJECT], [[1, 'button'], [2, 'objects']]),
  T('skirmishWaitForCommandButtonAvailableAll', 'SKIRMISH_WAIT_FOR_COMMANDBUTTON_AVAILABLE_ALL', ['SIDE', 'TEAM', BUTTON], [[1, 'team'], [0, 'player'], [2, 'button']]),
];

/**
 * The nine kinds the generals' GLA lists add (gen.rules/5, plan section 6 item 3; the sim's interpreters are `aiplayer/`, the fixed kinds are listed in `docs/formats/ruleset-v5.md`).
 * A gen.rules/4 or earlier build does not know them (they stay `unsupported`, as those packs always had them).
 */
export const CONDITION_ROWS_V5: readonly Row[] = [
  T('playerTriggeredSpecialPower', 'PLAYER_TRIGGERED_SPECIAL_POWER', ['SIDE', 'SPECIAL_POWER'], [[0, 'player'], [1, 'specialPower']]),
  T('playerCompletedSpecialPower', 'PLAYER_COMPLETED_SPECIAL_POWER', ['SIDE', 'SPECIAL_POWER'], [[0, 'player'], [1, 'specialPower']]),
  T('teamEnteredAreaEntirely', 'TEAM_ENTERED_AREA_ENTIRELY', ['TEAM', 'TRIGGER_AREA', 'SURFACES_ALLOWED'], [[0, 'team'], [1, 'area'], [2, 'int']]),
  T('teamSomeHaveObjectStatus', 'TEAM_SOME_HAVE_OBJECT_STATUS', ['TEAM', 'OBJECT_STATUS'], [[0, 'team'], [1, 'status']]),
];

export const ACTION_ROWS_V5: readonly Row[] = [
  T('aiBuildTypeNearestTeam', 'AI_PLAYER_BUILD_TYPE_NEAREST_TEAM', ['SIDE', ...OBJECT, 'TEAM'], [[0, 'player'], [1, 'objects'], [2, 'team']]),
  T('setRandomTimer', 'SET_RANDOM_TIMER', ['COUNTER', 'INT', 'INT'], [[0, 'name'], [1, 'int'], [2, 'int']]),
  T('setRandomMsecTimer', 'SET_RANDOM_MSEC_TIMER', ['COUNTER', 'REAL', 'REAL'], [[0, 'name'], [1, 'seconds'], [2, 'seconds']]),
  team('TEAM_GUARD_IN_TUNNEL_NETWORK', 'teamGuardInTunnelNetwork'),
  team('TEAM_INCREASE_PRIORITY', 'teamIncreasePriority'),
];

export const CONDITION_BY_EA: ReadonlyMap<string, Row> = new Map(CONDITION_ROWS.map((r) => [r.ea, r]));
export const ACTION_BY_EA: ReadonlyMap<string, Row> = new Map(ACTION_ROWS.map((r) => [r.ea, r]));
/** The vocabulary of a gen.rules/5 build: the 27 + 46 kinds of the earlier schemas and the nine GLA ones. */
export const CONDITION_BY_EA_V5: ReadonlyMap<string, Row> = new Map([...CONDITION_ROWS, ...CONDITION_ROWS_V5].map((r) => [r.ea, r]));
export const ACTION_BY_EA_V5: ReadonlyMap<string, Row> = new Map([...ACTION_ROWS, ...ACTION_ROWS_V5].map((r) => [r.ea, r]));

/** EA's `ConvertDurationFromMsecsToFrames(seconds * 1000)` rounded up (`REAL_TO_INT_CEIL`), in float32 as the game computes it. */
export function secondsToTicks(seconds: number): number {
  const msec = Math.fround(Math.fround(seconds) * 1000);
  return Math.ceil(Math.fround(msec * Math.fround(30 / 1000)));
}
