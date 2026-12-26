// The skirmish AI compiler (Milestone 6 plan 7.3 item 4, WP-C acceptance 2 and 5): a golden test over synthetic `.scb` bytes built in the test (no EA
// data) that covers every parameter kind the stock scripts use, the six comparisons, the folding of object lists and attack priorities, the group flags,
// the timers' float32 arithmetic and the unsupported ledger. Mutation 21 (the compiler swaps comparison operands, `ge` as `gt`) fails the comparison
// table, the credits flip and the wave-timing vector below.
import { describe, expect, it } from 'vitest';
import { parseScb } from '@threat-command/formats';
import type { ScbCall, ScbParam, ScbScript } from '@threat-command/formats';
import { buildScb, scbParam } from '@threat-command/formats/testing';
import { AI_DATA_INI_SYNTAX } from '../../../src/ini/iniFiles';
import type { SkirmishSourceCollector } from '../../../src/rules/contracts';
import { buildSkirmishAi } from '../../../src/rules/map/skirmishAi';
import { compileList } from '../../../src/rules/map/skirmishAi/scripts';
import type { ScriptDiag } from '../../../src/rules/map/skirmishAi/scripts';
import { secondsToTicks } from '../../../src/rules/map/skirmishAi/vocabulary';
import { compileTeam } from '../../../src/rules/map/skirmishAi/teams';
import { MAPPERS } from '../../../src/rules/map/index';
import { createTestCursor, entryFrom, makeCtx } from './helpers';

// EA parameter type ids (Scripts.h), written out by hand
const P = {
  INT: 0, REAL: 1, SCRIPT: 2, TEAM: 3, COUNTER: 4, FLAG: 5, COMPARISON: 6, BOOLEAN: 8, TRIGGER_AREA: 9, SIDE: 11, SCRIPT_SUBROUTINE: 13, UNIT: 14,
  OBJECT_TYPE: 15, UPGRADE: 32, COMMANDBUTTON_ABILITY: 33, SURFACES_ALLOWED: 36, ATTACK_PRIORITY_SET: 28, OBJECT_TYPE_LIST: 47, SKIRMISH_WAYPOINT_PATH: 42,
  COMMANDBUTTON_ALL_ABILITIES: 41, FACTION_NAME: 46, SPECIAL_POWER: 30, SCIENCE: 31, AI_MOOD: 20,
} as const;
const prm = {
  int: (n: number): ScbParam => scbParam.int(P.INT, n),
  real: (n: number): ScbParam => scbParam.real(P.REAL, n),
  bool: (b: boolean): ScbParam => scbParam.int(P.BOOLEAN, b ? 1 : 0),
  cmp: (n: number): ScbParam => scbParam.int(P.COMPARISON, n),
  counter: (s: string): ScbParam => scbParam.str(P.COUNTER, s),
  flag: (s: string): ScbParam => scbParam.str(P.FLAG, s),
  side: (s = '<This Player>'): ScbParam => scbParam.str(P.SIDE, s),
  team: (s = '<This Team>'): ScbParam => scbParam.str(P.TEAM, s),
  area: (s: string): ScbParam => scbParam.str(P.TRIGGER_AREA, s),
  obj: (s: string): ScbParam => scbParam.str(P.OBJECT_TYPE, s),
  script: (s: string): ScbParam => scbParam.str(P.SCRIPT, s),
  sub: (s: string): ScbParam => scbParam.str(P.SCRIPT_SUBROUTINE, s),
  str: (type: number, s: string): ScbParam => scbParam.str(type, s),
};
// parse once through the real reader so ScbParam.typeName is filled in the same way as for the game's file
const call = (kind: string, ...params: ScbParam[]): ScbCall => ({ typeId: 1, kind, params });
function script(name: string, over: Partial<ScbScript> = {}): ScbScript {
  return {
    name, comment: '', conditionComment: '', actionComment: '', active: true, oneShot: false, easy: true, normal: true, hard: true, subroutine: false,
    delaySeconds: 0, conditions: [], actions: [], actionsFalse: [], ...over,
  };
}
async function roundTrip(file: Parameters<typeof buildScb>[0]) {
  return parseScb(buildScb(file));
}

const OBJECTS = new Set(['AmericaBarracks', 'AmericaPowerPlant', 'AmericaTankCrusader', 'AmericaInfantryRanger', 'AmericaVehicleHumvee', 'ChinaTankOverlord']);
const UPGRADES = new Set(['Upgrade_AmericaAdvancedControlRods']);
const diags: ScriptDiag[] = [];
const deads: string[] = [];
const env = {
  object: (n: string) => (OBJECTS.has(n) ? `zh.${n}` : undefined),
  upgrade: (n: string) => (UPGRADES.has(n) ? `zh.${n}` : undefined),
  science: (n: string) => (n.startsWith('SCIENCE_') ? `zh.${n}` : undefined),
  specialPower: (n: string) => (n.startsWith('Superweapon') ? `zh.${n}` : undefined),
  faction: (side: string) => (side === 'GLA' ? 'zh.FactionGLA' : undefined),
  dead: (what: string, name: string) => deads.push(`${what}:${name}`),
};
async function compile(scripts: ScbScript[], groups: { name: string; active: boolean; subroutine: boolean; scripts: ScbScript[] }[] = []) {
  diags.length = 0;
  deads.length = 0;
  const f = await roundTrip({ playerNames: ['SkirmishAmerica'], lists: [{ scripts, groups }], teams: [] });
  return compileList(f.lists[0]!, { listName: 'SkirmishAmerica', env, diag: (d) => diags.push(d) });
}
const only = <T,>(xs: readonly T[]): T => {
  expect(xs).toHaveLength(1);
  return xs[0]!;
};

describe('conditions', () => {
  it('the six comparisons of COUNTER read "actual <cmp> n" in Scripts.h order: lt le eq ge gt ne', async () => {
    const out = await compile([0, 1, 2, 3, 4, 5].map((n) => script(`c${n}`, { conditions: [[call('COUNTER', prm.counter('_ESCALATION'), prm.cmp(n), prm.int(15))]] })));
    expect(out.scripts.map((s) => s.when[0]![0]!.args[1])).toEqual([{ cmp: 'lt' }, { cmp: 'le' }, { cmp: 'eq' }, { cmp: 'ge' }, { cmp: 'gt' }, { cmp: 'ne' }]);
    expect(out.scripts[3]!.when[0]![0]).toEqual({ kind: 'counter', args: ['_ESCALATION', { cmp: 'ge' }, 15] });
  });

  it('PLAYER_HAS_CREDITS evaluates "n <cmp> money" in EA, so the compiler flips the comparison: money <flipped> n', async () => {
    // COMPARISON 0 is lt: 1200 < money is money > 1200; 1 is le: 2500 <= money is money >= 2500; 3 is ge: 10 >= money is money <= 10; 4 is gt: 10 > money is money < 10
    const out = await compile([[0, 1200], [1, 2500], [3, 10], [4, 10], [2, 7], [5, 7]].map(([c, n]) => script(`m${c}`, { conditions: [[call('PLAYER_HAS_CREDITS', prm.int(n!), prm.cmp(c!), prm.side())]] })));
    expect(out.scripts.map((s) => s.when[0]![0]!.args)).toEqual([
      [{ cmp: 'gt' }, 1200, { player: 'this' }], [{ cmp: 'ge' }, 2500, { player: 'this' }], [{ cmp: 'le' }, 10, { player: 'this' }], [{ cmp: 'lt' }, 10, { player: 'this' }],
      [{ cmp: 'eq' }, 7, { player: 'this' }], [{ cmp: 'ne' }, 7, { player: 'this' }],
    ]);
  });

  it('object conditions put the object first and the player last; BUILT_BY_PLAYER is "at least one"', async () => {
    const out = await compile([script('s', {
      conditions: [[
        call('PLAYER_HAS_OBJECT_COMPARISON', prm.side("<This Player's Enemy>"), prm.cmp(3), prm.int(2), prm.obj('AmericaBarracks')),
        call('BUILT_BY_PLAYER', prm.obj('AmericaPowerPlant'), prm.side()),
      ]],
    })]);
    expect(only(out.scripts).when).toEqual([[
      { kind: 'hasObjectCount', args: ['zh.AmericaBarracks', { cmp: 'ge' }, 2, { player: 'enemy' }] },
      { kind: 'builtByPlayer', args: ['zh.AmericaPowerPlant', { cmp: 'ge' }, 1, { player: 'this' }] },
    ]]);
  });

  it('areas, players, teams and the other kinds', async () => {
    const out = await compile([script('s', {
      conditions: [[
        call('CONDITION_TRUE'),
        call('FLAG', prm.flag('F'), prm.bool(true)),
        call('TIMER_EXPIRED', prm.counter('T')),
        call('PLAYER_POWER_COMPARE_PERCENT', prm.side(), prm.cmp(0), prm.int(110)),
        call('PLAYER_HAS_POWER', prm.side()),
        call('PLAYER_HAS_NO_POWER', prm.side()),
        call('START_POSITION_IS', prm.side(), prm.int(3)),
        call('SKIRMISH_VALUE_IN_AREA', prm.side("<This Player's Enemy>"), prm.cmp(3), prm.int(1600), prm.area('[Skirmish]MyOuterPerimeter')),
        call('PLAYER_HAS_COMPARISON_UNIT_TYPE_IN_TRIGGER_AREA', prm.side("<This Player's Enemy>"), prm.cmp(3), prm.int(3), prm.obj('AmericaTankCrusader'), prm.area('CombatZone')),
        call('TEAM_INSIDE_AREA_PARTIALLY', prm.team(), prm.area('[Skirmish]EnemyInnerPerimeter'), scbParam.int(P.SURFACES_ALLOWED, 3)),
        call('TEAM_OUTSIDE_AREA_ENTIRELY', prm.team('teamSkirmishAmerica'), prm.area('[Skirmish]EnemyOuterPerimeter'), scbParam.int(P.SURFACES_ALLOWED, 3)),
        call('SUPPLY_SOURCE_SAFE', prm.side(), prm.int(25000)),
        call('SKIRMISH_PLAYER_FACTION', prm.side("<This Player's Enemy>"), scbParam.str(P.FACTION_NAME, 'GLA')),
        call('PLAYER_BUILT_UPGRADE', prm.side(), scbParam.str(P.UPGRADE, 'Upgrade_AmericaAdvancedControlRods')),
        call('TEAM_DESTROYED', prm.team('Other Team')),
        call('PLAYER_ALL_DESTROYED', prm.side()),
        call('UNIT_HEALTH', scbParam.str(P.UNIT, '<This Object>'), prm.cmp(0), prm.int(25)),
      ]],
    })]);
    expect(only(out.scripts).when[0]!.map((c) => [c.kind, ...c.args])).toEqual([
      ['always'],
      ['flag', 'F', true],
      ['timerExpired', 'T'],
      ['powerPercent', { cmp: 'lt' }, 110, { player: 'this' }],
      ['hasPower', { player: 'this' }],
      ['noPower', { player: 'this' }],
      ['startPositionIs', 3, { player: 'this' }],
      ['valueInArea', { player: 'enemy' }, { cmp: 'ge' }, 1600, { area: 'myOuter' }],
      ['unitTypeInArea', { player: 'enemy' }, { cmp: 'ge' }, 3, 'zh.AmericaTankCrusader', { area: { map: 'CombatZone' } }],
      ['teamInsideArea', { team: 'this' }, { area: 'enemyInner' }, 3, 'partially'],
      ['teamInsideArea', { team: 'default' }, { area: 'enemyOuter' }, 3, 'outsideEntirely'],
      ['supplySourceSafe', { player: 'this' }, 25000],
      ['playerFaction', { player: 'enemy' }, 'zh.FactionGLA'],
      ['builtUpgrade', { player: 'this' }, 'zh.Upgrade_AmericaAdvancedControlRods'],
      ['teamDestroyed', { team: { named: 'Other Team' } }],
      ['allDestroyed', { player: 'this' }],
      ['unitHealth', '<This Object>', { cmp: 'lt' }, 25],
    ]);
  });

  it('a condition with a wrong parameter list, or that the vocabulary does not know, compiles to a false `unsupported` condition and is reported', async () => {
    const out = await compile([
      script('bad', { conditions: [[call('COUNTER', prm.counter('X'))]] }),
      script('new', { conditions: [[call('SOME_NEW_CONDITION', prm.int(1))]] }),
    ]);
    expect(out.scripts.map((s) => s.when[0]![0])).toEqual([{ kind: 'unsupported', args: ['COUNTER'] }, { kind: 'unsupported', args: ['SOME_NEW_CONDITION'] }]);
    expect(diags.map((d) => d.code)).toEqual(['ai-bad-signature', 'ai-unknown-kind']);
    expect(out.unsupported).toEqual([{ kind: 'SOME_NEW_CONDITION', scripts: 1 }, { kind: 'counter', scripts: 1 }]);
  });

  it('an OrCondition without conditions is skipped (the game goes to the next OR), not true', async () => {
    const out = await compile([script('s', { conditions: [[], [call('CONDITION_TRUE')]] }), script('t', { conditions: [[]] })]);
    expect(out.scripts.map((s) => s.when)).toEqual([[[{ kind: 'always', args: [] }]], []]);
  });
});

describe('actions', () => {
  it('counters, flags, timers (frames as written; seconds with EA\'s float32 arithmetic), script control and the build actions', async () => {
    const out = await compile([script('s', {
      actions: [
        call('INCREMENT_COUNTER', prm.int(1), prm.counter('_ESCALATION')),
        call('SET_COUNTER', prm.counter('_ATTACK_WAVE'), prm.int(1)),
        call('SET_FLAG', prm.flag('_LAUNCH_ATTACK'), prm.bool(true)),
        call('SET_TIMER', prm.counter('T1'), prm.int(1)),
        call('SET_MILLISECOND_TIMER', prm.counter('T2'), prm.real(15)),
        call('SET_MILLISECOND_TIMER', prm.counter('T3'), prm.real(8.1)),
        call('ENABLE_SCRIPT', prm.script('other')),
        call('DISABLE_SCRIPT', prm.script('other')),
        call('CALL_SUBROUTINE', prm.sub('other')),
        call('NO_OP'),
        call('SKIRMISH_BUILD_BUILDING', prm.obj('AmericaBarracks')),
        call('SKIRMISH_BUILD_STRUCTURE_FRONT', prm.obj('AmericaBarracks')),
        call('SKIRMISH_BUILD_STRUCTURE_FLANK', prm.obj('AmericaBarracks')),
        call('SKIRMISH_BUILD_BASE_DEFENSE_FRONT'),
        call('SKIRMISH_BUILD_BASE_DEFENSE_FLANK'),
        call('AI_PLAYER_BUILD_SUPPLY_CENTER', prm.side(), prm.obj('AmericaPowerPlant'), prm.int(10000)),
        call('AI_PLAYER_BUILD_UPGRADE', prm.side(), scbParam.str(P.UPGRADE, 'Upgrade_AmericaAdvancedControlRods')),
        call('BUILD_TEAM', prm.team('USA Replace Dozer')),
        call('PLAYER_GIVE_MONEY', prm.side(), prm.int(2200)),
        call('PLAYER_SELL_EVERYTHING', prm.side()),
        call('PLAYER_ENABLE_UNIT_CONSTRUCTION', prm.side()),
        call('PLAYER_ENABLE_BASE_CONSTRUCTION', prm.side()),
      ],
    }), script('other')]);
    expect(out.scripts[0]!.then.map((a) => [a.kind, ...a.args])).toEqual([
      ['incrementCounter', '_ESCALATION', 1],
      ['setCounter', '_ATTACK_WAVE', 1],
      ['setFlag', '_LAUNCH_ATTACK', true],
      ['setTimer', 'T1', 1],
      ['setTimer', 'T2', 450],
      // 8.1 s: 8.1f * 1000 = 8100.0005 (float32), * 0.03f = 243.00002 (float32), rounded up: 244; double arithmetic gives 243
      ['setTimer', 'T3', 244],
      ['enableScript', 'other'],
      ['disableScript', 'other'],
      ['callSubroutine', 'other'],
      ['noOp'],
      ['buildBuilding', 'zh.AmericaBarracks'],
      ['buildStructureFront', 'zh.AmericaBarracks'],
      ['buildStructureFlank', 'zh.AmericaBarracks'],
      ['buildDefenseFront'],
      ['buildDefenseFlank'],
      ['buildSupplyCenter', { player: 'this' }, 'zh.AmericaPowerPlant', 10000],
      ['buildUpgrade', { player: 'this' }, 'zh.Upgrade_AmericaAdvancedControlRods'],
      ['buildTeam', { team: { named: 'USA Replace Dozer' } }],
      ['giveMoney', { player: 'this' }, 2200],
      ['sellEverything', { player: 'this' }],
      ['enableUnitConstruction', { player: 'this' }],
      ['enableBaseConstruction', { player: 'this' }],
    ]);
    expect(diags).toEqual([]);
  });

  it('secondsToTicks: EA\'s float32 ceiling at the values the stock scripts use, and the case where float64 disagrees', () => {
    expect([10, 15, 40, 150, 600, 2, 0.5].map(secondsToTicks)).toEqual([300, 450, 1200, 4500, 18000, 60, 15]);
    expect(secondsToTicks(8.1)).toBe(244);
    expect(Math.ceil(8.1 * 1000 * (30 / 1000))).toBe(243);
  });

  it('team actions: the default team token, approach paths, command buttons (subject team first) and priority sets', async () => {
    const out = await compile([script('s', {
      actions: [
        call('TEAM_GUARD_AREA', prm.team(), prm.area('[Skirmish]MyInnerPerimeter')),
        call('TEAM_ATTACK_AREA', prm.team(), prm.area('[Skirmish]EnemyInnerPerimeter')),
        call('TEAM_HUNT', prm.team()),
        call('TEAM_STOP', prm.team()),
        call('TEAM_STOP_AND_DISBAND', prm.team()),
        call('TEAM_EXIT_ALL', prm.team()),
        call('TEAM_LOAD_TRANSPORTS', prm.team()),
        call('TEAM_DECREASE_PRIORITY', prm.team()),
        call('TEAM_AVAILABLE_FOR_RECRUITMENT', prm.team(), prm.bool(true)),
        call('TEAM_MERGE_INTO_TEAM', prm.team('USA Complimentary Team'), prm.team()),
        call('TEAM_EXECUTE_SEQUENTIAL_SCRIPT', prm.team(), prm.script('other')),
        call('SKIRMISH_MOVE_TO_APPROACH_PATH', prm.team(), scbParam.str(P.SKIRMISH_WAYPOINT_PATH, 'Center')),
        call('SKIRMISH_FOLLOW_APPROACH_PATH', prm.team(), scbParam.str(P.SKIRMISH_WAYPOINT_PATH, 'Flank'), prm.bool(true)),
        call('TEAM_MOVE_TOWARDS_NEAREST_OBJECT_TYPE', prm.team(), prm.obj('AmericaBarracks'), prm.area('[Skirmish]MyOuterPerimeter')),
        call('TEAM_APPLY_ATTACK_PRIORITY_SET', prm.team(), scbParam.str(P.ATTACK_PRIORITY_SET, 'USA Tank Priority')),
        call('TEAM_USE_COMMANDBUTTON_ABILITY', prm.team('teamSkirmishAmerica'), scbParam.str(P.COMMANDBUTTON_ALL_ABILITIES, 'Command_Upgrade')),
        call('TEAM_HUNT_WITH_COMMAND_BUTTON', prm.team(), scbParam.str(P.COMMANDBUTTON_ALL_ABILITIES, 'Command_Laser')),
        call('TEAM_PARTIAL_USE_COMMANDBUTTON', prm.real(25), prm.team(), scbParam.str(P.COMMANDBUTTON_ALL_ABILITIES, 'Command_Drone')),
        call('TEAM_GARRISON_NEAREST_BUILDING', prm.team()),
        call('TEAM_CAPTURE_NEAREST_UNOWNED_FACTION_UNIT', prm.team()),
        call('TEAM_SET_ATTITUDE', prm.team(), scbParam.int(P.AI_MOOD, 2)),
      ],
    }), script('other')]);
    expect(out.scripts[0]!.then.map((a) => [a.kind, ...a.args])).toEqual([
      ['teamGuardArea', { team: 'this' }, { area: 'myInner' }],
      ['teamAttackArea', { team: 'this' }, { area: 'enemyInner' }],
      ['teamHunt', { team: 'this' }],
      ['teamStop', { team: 'this' }],
      ['teamStopAndDisband', { team: 'this' }],
      ['teamExitAll', { team: 'this' }],
      ['teamLoadTransports', { team: 'this' }],
      ['teamDecreasePriority', { team: 'this' }],
      ['teamAvailableForRecruitment', { team: 'this' }, true],
      ['teamMergeInto', { team: { named: 'USA Complimentary Team' } }, { team: 'this' }],
      ['teamExecuteSequentialScript', { team: 'this' }, 'other'],
      ['teamMoveToApproachPath', { team: 'this' }, 'Center'],
      ['teamFollowApproachPath', { team: 'this' }, 'Flank', true],
      ['teamMoveTowardsNearestObjectType', { team: 'this' }, 'zh.AmericaBarracks', { area: 'myOuter' }],
      ['teamApplyAttackPrioritySet', { team: 'this' }, 'USA Tank Priority'],
      ['teamUseCommandButtonAbility', { team: 'default' }, 'Command_Upgrade'],
      ['teamHuntWithCommandButton', { team: 'this' }, 'Command_Laser'],
      ['teamPartialUseCommandButton', { team: 'this' }, 25, 'Command_Drone'],
      ['teamGarrisonNearestBuilding', { team: 'this' }],
      ['teamCaptureNearestUnownedFactionUnit', { team: 'this' }],
      ['teamSetAttitude', { team: 'this' }, 2],
    ]);
    expect(out.unsupported).toEqual([]);
  });

  it('teamEnterNamed and skirmishFireSpecialPowerAtMostCost are interpreted now: they compile and the ledger counts nothing', async () => {
    const out = await compile([
      script('a', { actions: [call('TEAM_ENTER_NAMED', prm.team(), scbParam.str(P.UNIT, 'Player1 Garrison1')), call('TEAM_ENTER_NAMED', prm.team(), scbParam.str(P.UNIT, 'Player1 Garrison2'))] }),
      script('b', { actions: [call('SKIRMISH_FIRE_SPECIAL_POWER_AT_MOST_COST', prm.side(), scbParam.str(P.SPECIAL_POWER, 'SuperweaponDaisyCutter'))] }),
      script('c', { actions: [call('TEAM_ENTER_NAMED', prm.team(), scbParam.str(P.UNIT, 'Player1 Garrison3'))] }),
    ]);
    expect(out.scripts[0]!.then[0]).toEqual({ kind: 'teamEnterNamed', args: [{ team: 'this' }, 'Player1 Garrison1'] });
    expect(out.scripts[1]!.then[0]).toEqual({ kind: 'skirmishFireSpecialPowerAtMostCost', args: [{ player: 'this' }, 'zh.SuperweaponDaisyCutter'] });
    expect(out.unsupported).toEqual([]);
  });

  it('the four kinds the generals\' lists add have rows: stop sequential, recruit, use a button on the nearest object type, wait for a button', async () => {
    const out = await compile([
      script('a', { actions: [
        call('TEAM_STOP_SEQUENTIAL_SCRIPT', prm.team()),
        call('RECRUIT_TEAM', prm.team(), scbParam.real(P.REAL, 150)),
        call('TEAM_ALL_USE_COMMANDBUTTON_ON_NEAREST_OBJECTTYPE', prm.team(), scbParam.str(P.COMMANDBUTTON_ALL_ABILITIES, 'Command_Ping'), scbParam.str(P.OBJECT_TYPE, 'AmericaBarracks')),
        call('SKIRMISH_WAIT_FOR_COMMANDBUTTON_AVAILABLE_ALL', prm.side(), prm.team(), scbParam.str(P.COMMANDBUTTON_ALL_ABILITIES, 'Command_Ping')),
      ] }),
    ]);
    expect(out.unsupported).toEqual([]);
    expect(only(out.scripts).then.map((a) => a.kind)).toEqual(['teamStopSequentialScript', 'recruitTeam', 'teamAllUseCommandButtonOnNearestObjectType', 'skirmishWaitForCommandButtonAvailableAll']);
    expect(only(out.scripts).then[1]!.args).toEqual([{ team: 'this' }, 150]);
    expect(only(out.scripts).then[3]!.args).toEqual([{ team: 'this' }, { player: 'this' }, 'Command_Ping']);
  });

  it('the old one-parameter SKIRMISH_BUILD_BASE_DEFENSE_FRONT meant front (0) or flank (1)', async () => {
    const out = await compile([script('s', { actions: [call('SKIRMISH_BUILD_BASE_DEFENSE_FRONT', prm.int(0)), call('SKIRMISH_BUILD_BASE_DEFENSE_FRONT', prm.int(1))] })]);
    expect(only(out.scripts).then.map((a) => a.kind)).toEqual(['buildDefenseFront', 'buildDefenseFlank']);
  });

  it('a script that enables or calls something the list does not define is reported, a group target is reported as a no-op', async () => {
    await compile([script('s', { actions: [call('ENABLE_SCRIPT', prm.script('nowhere')), call('DISABLE_SCRIPT', prm.script('G'))] })], [{ name: 'G', active: true, subroutine: false, scripts: [script('inner')] }]);
    expect(diags.map((d) => d.code)).toEqual(['ai-dangling-script', 'ai-group-target']);
  });
});

describe('folding', () => {
  it('OBJECTLIST_ADDOBJECTTYPE fills a list (templates in the order added, a dead template skipped and reported); the scripts keep their other actions', async () => {
    const out = await compile([
      script('Define', {
        conditions: [[call('CONDITION_TRUE')]],
        actions: [
          call('OBJECTLIST_ADDOBJECTTYPE', scbParam.str(P.OBJECT_TYPE_LIST, 'Tanks'), prm.obj('AmericaTankCrusader')),
          call('OBJECTLIST_ADDOBJECTTYPE', scbParam.str(P.OBJECT_TYPE_LIST, 'Tanks'), prm.obj('ChinaTankOverlord')),
          call('OBJECTLIST_ADDOBJECTTYPE', scbParam.str(P.OBJECT_TYPE_LIST, 'Tanks'), prm.obj('Gone')),
          call('OBJECTLIST_ADDOBJECTTYPE', scbParam.str(P.OBJECT_TYPE_LIST, 'Infantry'), prm.obj('AmericaInfantryRanger')),
          call('SET_TIMER', prm.counter('ObjectListsDefined'), prm.int(1)),
        ],
      }),
      // a condition that names the list uses the list name, one that names a template uses its id
      script('Use', { conditions: [[call('PLAYER_HAS_OBJECT_COMPARISON', prm.side("<This Player's Enemy>"), prm.cmp(3), prm.int(15), prm.obj('Tanks'))]] }),
    ]);
    expect(out.objectLists).toEqual([
      { name: 'Infantry', templates: ['zh.AmericaInfantryRanger'] },
      { name: 'Tanks', templates: ['zh.AmericaTankCrusader', 'zh.ChinaTankOverlord'] },
    ]);
    expect(out.scripts[0]!.then).toEqual([{ kind: 'setTimer', args: ['ObjectListsDefined', 1] }]);
    expect(out.scripts[1]!.when[0]![0]!.args[0]).toBe('Tanks');
    expect(deads).toEqual(['object:Gone']);
  });

  it('SET_ATTACK_PRIORITY_THING: a template or a list (expanded), the last write wins, default priority 1, a dead thing allocates no set', async () => {
    const out = await compile([script('Prio', {
      actions: [
        call('OBJECTLIST_ADDOBJECTTYPE', scbParam.str(P.OBJECT_TYPE_LIST, 'Tanks'), prm.obj('AmericaTankCrusader')),
        call('OBJECTLIST_ADDOBJECTTYPE', scbParam.str(P.OBJECT_TYPE_LIST, 'Tanks'), prm.obj('ChinaTankOverlord')),
        call('SET_ATTACK_PRIORITY_THING', scbParam.str(P.ATTACK_PRIORITY_SET, 'USA Tank Priority'), prm.obj('Tanks'), prm.int(30)),
        call('SET_ATTACK_PRIORITY_THING', scbParam.str(P.ATTACK_PRIORITY_SET, 'USA Tank Priority'), prm.obj('ChinaTankOverlord'), prm.int(40)),
        call('SET_ATTACK_PRIORITY_THING', scbParam.str(P.ATTACK_PRIORITY_SET, 'Empty Set'), prm.obj('Gone'), prm.int(5)),
      ],
    })]);
    expect(out.attackPrioritySets).toEqual([
      { name: 'USA Tank Priority', defaultPriority: 1, entries: [{ template: 'zh.AmericaTankCrusader', priority: 30 }, { template: 'zh.ChinaTankOverlord', priority: 40 }] },
    ]);
    expect(only(out.scripts).then).toEqual([]);
  });

  it('group flags fold into the scripts: an inactive group deactivates them, a subroutine group makes them subroutines', async () => {
    const out = await compile(
      [script('loose', { active: true })],
      [
        { name: 'Off', active: false, subroutine: false, scripts: [script('a', { active: true }), script('b', { active: false })] },
        { name: 'Sub', active: true, subroutine: true, scripts: [script('c', { subroutine: false }), script('d', { subroutine: true })] },
      ],
    );
    expect(out.scripts.map((s) => [s.name, s.active, s.subroutine])).toEqual([['loose', true, false], ['a', false, false], ['b', false, false], ['c', true, true], ['d', true, true]]);
  });

  it('difficulty flags become the list of difficulties, delay stays in seconds, one-shot is kept', async () => {
    const out = await compile([script('s', { easy: false, normal: true, hard: true, delaySeconds: 90, oneShot: true })]);
    expect(only(out.scripts)).toMatchObject({ difficulties: ['normal', 'hard'], delaySeconds: 90, oneShot: true });
  });
});

describe('team templates (Team.cpp TeamTemplateInfo)', () => {
  const dict = (rows: Record<string, string | number | boolean>) =>
    Object.entries(rows).map(([k, v]) => [k, typeof v === 'string' ? { type: 'ascii' as const, value: v } : typeof v === 'boolean' ? { type: 'bool' as const, value: v } : { type: 'int' as const, value: v }] as const);
  const tenv = { object: env.object, dead: env.dead };

  it('a unit slot counts only when its type exists and its maximum is above zero; seven slots; generic hooks in order; empty names are null', () => {
    deads.length = 0;
    const t = compileTeam(
      dict({
        teamName: 'USA N 1ST Wave Rangers', teamOwner: 'SkirmishAmerica', teamIsSingleton: false,
        teamUnitType1: 'AmericaInfantryRanger', teamUnitMinCount1: 2, teamUnitMaxCount1: 3,
        teamUnitType2: '<none>', teamUnitMinCount2: 0, teamUnitMaxCount2: 0,
        teamUnitType3: 'AmericaVehicleHumvee', teamUnitMinCount3: 1, teamUnitMaxCount3: 0, // max 0: not counted
        teamUnitType4: 'AmericaTankCrusader', teamUnitMinCount4: 1, teamUnitMaxCount4: 1,
        teamUnitType5: 'NoSuchUnit', teamUnitMinCount5: 1, teamUnitMaxCount5: 1,
        teamProductionPriority: 120, teamProductionPrioritySuccessIncrease: 20, teamProductionPriorityFailureDecrease: 50, teamMaxInstances: 2,
        teamProductionCondition: '_USA_1ST_WAVE_N', teamOnCreateScript: 'USA Guard Base Outer', teamOnDestroyedScript: '',
        teamGenericScriptHook0: 'USA Attack Hunt', teamGenericScriptHook2: 'USA Attack Sequence Center',
        teamInitialIdleFrames: 3000, teamAutoReinforce: true, teamIsAIRecruitable: true, teamExecutesActionsOnCreate: true, teamAggressiveness: 2,
        teamAttackCommonTarget: true,
      }),
      tenv,
    );
    expect(t).toEqual({
      name: 'USA N 1ST Wave Rangers',
      units: [{ template: 'zh.AmericaInfantryRanger', min: 2, max: 3 }, { template: 'zh.AmericaTankCrusader', min: 1, max: 1 }],
      priority: 120, successIncrease: 20, failureDecrease: 50, maxInstances: 2, productionCondition: '_USA_1ST_WAVE_N', onCreate: 'USA Guard Base Outer',
      genericHooks: ['USA Attack Hunt', 'USA Attack Sequence Center'], initialIdleFrames: 3000, autoReinforce: true, recruitable: true, executeActionsOnCreate: true,
      aggressiveness: 2, onDestroyed: null, onIdle: null, enemySighted: null, allClear: null, onUnitDestroyed: null, attackCommonTarget: true, destroyedThreshold: 0, singleton: false,
    });
    expect(deads).toEqual(['object:NoSuchUnit']);
  });

  it('the default team of a player is a singleton with no units; absent keys read as 0 / false / null', () => {
    const t = compileTeam(dict({ teamName: 'teamSkirmishAmerica', teamOwner: 'SkirmishAmerica', teamIsSingleton: true }), tenv);
    expect(t).toMatchObject({ name: 'teamSkirmishAmerica', units: [], singleton: true, maxInstances: 0, productionCondition: null, aggressiveness: 0, recruitable: false });
  });
});

describe('buildSkirmishAi over AIData blocks', () => {
  const AIDATA = `AIData
  SideInfo America
    ResourceGatherersEasy = 2
    ResourceGatherersNormal = 3
    ResourceGatherersHard = 4
    BaseDefenseStructure1 = AmericaPatriotBattery
    SkillSet1
      Science = SCIENCE_PaladinTank
      Science = SCIENCE_DaisyCutter
    End
    SkillSet2
      Science = SCIENCE_Pathfinder
    End
  End
  SkirmishBuildList America
    Structure AmericaPowerPlant
      Location = X:770.43 Y:727.79
      Rebuilds = 0
      Angle = -45.00
      InitiallyBuilt = No
      AutomaticallyBuild = No
    END
    Structure AmericaCommandCenter
      Location = X:501.22 Y:546.25
      Rebuilds = 2
      Angle = -135.00
      InitiallyBuilt = No
      RallyPointOffset = X:10 Y:20
    END
    Structure AmericaBarracks
      Location = X:247.52 Y:734.59
      Angle = 45.00
    END
    Structure NoSuchBuilding
      Location = X:1 Y:1
    END
  END
End
`;
  const IDS = {
    object: ['AmericaPowerPlant', 'AmericaCommandCenter', 'AmericaBarracks', 'AmericaPatriotBattery', 'AmericaInfantryRanger', 'AmericaTankCrusader', 'AmericaVehicleHumvee', 'ChinaTankOverlord'],
    science: ['SCIENCE_PaladinTank', 'SCIENCE_DaisyCutter', 'SCIENCE_Pathfinder'],
    upgrade: ['Upgrade_AmericaAdvancedControlRods'],
  };

  async function build(scripts: Parameters<typeof buildScb>[0] | null) {
    const collected: SkirmishSourceCollector = { sideInfo: [], buildLists: [] };
    const c = makeCtx({ rulesSchema: 3, ids: IDS, skirmishSource: collected });
    const t = createTestCursor(entryFrom('gameData', `GameData N\n${AIDATA}End\n`, { syntax: AI_DATA_INI_SYNTAX }));
    MAPPERS.gameData(t.cursor, c.ctx);
    const scb = scripts === null ? null : await roundTrip(scripts);
    const out: Parameters<typeof buildSkirmishAi>[0]['diag'] extends (d: infer D) => void ? D[] : never = [];
    const built = buildSkirmishAi({
      scb,
      collected,
      objects: [{ id: 'zh.AmericaCommandCenter', kinds: ['structure', 'commandCenter'] }, { id: 'zh.AmericaBarracks', kinds: ['structure'] }, { id: 'zh.AmericaPowerPlant', kinds: ['structure'] }],
      factions: [{ id: 'zh.FactionAmerica', side: 'america' }, { id: 'zh.FactionChina', side: 'china' }],
      ids: c.ctx.ids,
      diag: (d) => out.push(d),
    });
    return { built, diags: out, collected, unaccounted: () => t.unaccounted() };
  }
  const list = { playerNames: ['SkirmishAmerica'], lists: [{ scripts: [script('s', { conditions: [[call('CONDITION_TRUE')]], actions: [call('NO_OP')] })], groups: [] }], teams: [] };

  it('side info: gatherers per difficulty, the base defence and the skill sets; the build list is relative to the command centre, in file order, with defaults', async () => {
    const { built, diags: d } = await build(list);
    const e = only(built.entries);
    expect(e.id).toBe('zh.FactionAmerica');
    expect(e.sideInfo).toEqual({
      gatherers: { easy: 2, normal: 3, hard: 4 }, baseDefense: 'zh.AmericaPatriotBattery',
      skillSets: [['zh.SCIENCE_PaladinTank', 'zh.SCIENCE_DaisyCutter'], ['zh.SCIENCE_Pathfinder']],
    });
    // power plant at (770.43, 727.79) and command centre at (501.22, 546.25): the offsets; AutomaticallyBuild defaults to Yes, InitiallyBuilt to No, Rebuilds to 0
    expect(e.buildList).toEqual([
      { template: 'zh.AmericaPowerPlant', pos: { x: 269.21, y: 181.54 }, angleDeg: -45, rebuilds: 0, initiallyBuilt: false, automatic: false },
      { template: 'zh.AmericaCommandCenter', pos: { x: 0, y: 0 }, angleDeg: -135, rebuilds: 2, initiallyBuilt: false, automatic: true },
      { template: 'zh.AmericaBarracks', pos: { x: -253.7, y: 188.34 }, angleDeg: 45, rebuilds: 0, initiallyBuilt: false, automatic: true },
    ]);
    // the line the compiler does not read stays in unmapped, under its block
    expect(e.unmapped).toEqual([{ block: 'Structure AmericaCommandCenter', entries: ['RallyPointOffset X:10 Y:20'] }]);
    expect(d.filter((x) => x.code === 'dead-ref').map((x) => x.message)).toEqual([expect.stringContaining('NoSuchBuilding')]);
  });

  it('the Zero Hour importer never writes a doctrine block (the 2050 doctrine layer is switched on only by a plan that carries one)', async () => {
    const { built } = await build(list);
    expect(built.entries).toHaveLength(1); // not vacuous: an entry was built
    for (const e of built.entries) expect(Object.keys(e)).not.toContain('doctrine');
  });

  it('every AIData line is accounted for, whether or not a faction uses it (China has a SideInfo-less faction here and no list)', async () => {
    const { unaccounted } = await build(list);
    expect(unaccounted()).toEqual([]);
  });

  it('a faction without a script list gets no entry; without a script file there are no entries and a warning', async () => {
    const none = await build(null);
    expect(none.built.entries).toEqual([]);
    expect(none.diags.map((x) => x.code)).toContain('ai-no-scripts');
    const noChina = await build(list);
    expect(noChina.built.entries.map((e) => e.id)).toEqual(['zh.FactionAmerica']);
  });

  it('a team that names a script the list does not define is reported, not rejected (the game treats it as never)', async () => {
    const withTeam = {
      ...list,
      teams: [dictTeam({ teamName: 'T', teamOwner: 'SkirmishAmerica', teamProductionCondition: 'Missing', teamGenericScriptHook0: 'Also missing' })],
    };
    const { built, diags: d } = await build(withTeam);
    expect(only(built.entries).teams.map((t) => t.productionCondition)).toEqual(['Missing']);
    expect(d.filter((x) => x.code === 'ai-dangling-script')).toHaveLength(2);
  });

  it('the ledger row and the provenance entry of a faction', async () => {
    const { built } = await build(list);
    expect(built.ledger).toEqual([{ faction: 'zh.FactionAmerica', scripts: 1, teams: 0, buildEntries: 3, unsupported: [] }]);
    expect(built.provenance.map((p) => [p.kind, p.id])).toEqual([['skirmishAi', 'zh.FactionAmerica']]);
  });
});

function dictTeam(rows: Record<string, string>) {
  return Object.entries(rows).map(([k, v]) => [k, { type: 'ascii' as const, value: v }] as const);
}
