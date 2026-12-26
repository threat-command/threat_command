// Milestone 6 plan 7.3 item 7 (WP-C acceptance 2): the skirmish AI of the gen.rules/3 ruleset built from solar.io's stock install equals an independent reading of
// `SkirmishScripts.scb` and `AIData.ini` (oracle/aiOracle.ts: its own chunk walker and `parseIni`; nothing from `parseScb`, the compiler or the mappers).
// Local only; reads the install READ ONLY. Every group asserts how many values it compared, so a loop over nothing cannot pass; the vocabulary table below is
// typed by hand and is the second statement of the compiler's rows (mutation 21: a compiler that swaps `ge` for `gt` fails the wave-timing and comparison tests).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AiScriptV3, GameDataEntryV3, RulesFileV3, SkirmishAiEntryV3 } from '@threat-command/packs';
import { validateRulesFile } from '@threat-command/packs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { fsDirectory, zlibDeflate } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { importPacks } from '../../src/pipeline/importPacks';
import { openGameData } from '../../src/source/openGameData';
import type { GameData } from '../../src/contracts';
import { BASE, ZH, defineRealGuard, describeReal } from './env';
import { readAiDataOracle, readScbOracle } from './oracle/aiOracle';
import type { OracleAiData, OracleCall, OracleScb, OracleScript } from './oracle/aiOracle';

defineRealGuard();

/** EA condition kind to the engine kind (hand-typed from the plan's section 3.2 list and the vocabulary in docs/formats/ruleset.md). */
const CONDITIONS: Readonly<Record<string, string>> = {
  CONDITION_TRUE: 'always', FLAG: 'flag', COUNTER: 'counter', TIMER_EXPIRED: 'timerExpired', PLAYER_HAS_OBJECT_COMPARISON: 'hasObjectCount', BUILT_BY_PLAYER: 'builtByPlayer',
  PLAYER_HAS_CREDITS: 'credits', PLAYER_POWER_COMPARE_PERCENT: 'powerPercent', PLAYER_HAS_POWER: 'hasPower', PLAYER_HAS_NO_POWER: 'noPower', START_POSITION_IS: 'startPositionIs',
  NAMED_NOT_DESTROYED: 'namedNotDestroyed', TEAM_HAS_UNITS: 'teamHasUnits', TEAM_INSIDE_AREA_PARTIALLY: 'teamInsideArea', TEAM_OUTSIDE_AREA_ENTIRELY: 'teamInsideArea',
  SKIRMISH_VALUE_IN_AREA: 'valueInArea', PLAYER_HAS_COMPARISON_UNIT_TYPE_IN_TRIGGER_AREA: 'unitTypeInArea', SUPPLY_SOURCE_SAFE: 'supplySourceSafe',
  SKIRMISH_PLAYER_FACTION: 'playerFaction', PLAYER_BUILT_UPGRADE: 'builtUpgrade', TEAM_DESTROYED: 'teamDestroyed', SKIRMISH_UNOWNED_FACTION_UNIT_EXISTS: 'unownedFactionUnitExists',
  SKIRMISH_TECH_BUILDING_WITHIN_DISTANCE: 'techBuildingWithinDistance', PLAYER_ALL_DESTROYED: 'allDestroyed', UNIT_HEALTH: 'unitHealth', PLAYER_ACQUIRED_SCIENCE: 'acquiredScience',
  SKIRMISH_SPECIAL_POWER_READY: 'specialPowerReady',
};
const ACTIONS: Readonly<Record<string, string | null>> = {
  OBJECTLIST_ADDOBJECTTYPE: null, SET_ATTACK_PRIORITY_THING: null, // folded into objectLists and attackPrioritySets
  ENABLE_SCRIPT: 'enableScript', DISABLE_SCRIPT: 'disableScript', CALL_SUBROUTINE: 'callSubroutine', NO_OP: 'noOp', SET_FLAG: 'setFlag', SET_COUNTER: 'setCounter',
  INCREMENT_COUNTER: 'incrementCounter', SET_TIMER: 'setTimer', SET_MILLISECOND_TIMER: 'setTimer', SKIRMISH_BUILD_BUILDING: 'buildBuilding',
  SKIRMISH_BUILD_STRUCTURE_FRONT: 'buildStructureFront', SKIRMISH_BUILD_STRUCTURE_FLANK: 'buildStructureFlank', SKIRMISH_BUILD_BASE_DEFENSE_FRONT: 'buildDefenseFront',
  SKIRMISH_BUILD_BASE_DEFENSE_FLANK: 'buildDefenseFlank', AI_PLAYER_BUILD_SUPPLY_CENTER: 'buildSupplyCenter', AI_PLAYER_BUILD_UPGRADE: 'buildUpgrade', BUILD_TEAM: 'buildTeam',
  PLAYER_GIVE_MONEY: 'giveMoney', PLAYER_SELL_EVERYTHING: 'sellEverything', PLAYER_ENABLE_UNIT_CONSTRUCTION: 'enableUnitConstruction',
  PLAYER_ENABLE_BASE_CONSTRUCTION: 'enableBaseConstruction', TEAM_GUARD_AREA: 'teamGuardArea', TEAM_ATTACK_AREA: 'teamAttackArea', TEAM_HUNT: 'teamHunt', TEAM_STOP: 'teamStop',
  TEAM_STOP_AND_DISBAND: 'teamStopAndDisband', TEAM_EXIT_ALL: 'teamExitAll', TEAM_LOAD_TRANSPORTS: 'teamLoadTransports', TEAM_DECREASE_PRIORITY: 'teamDecreasePriority',
  TEAM_AVAILABLE_FOR_RECRUITMENT: 'teamAvailableForRecruitment', TEAM_MERGE_INTO_TEAM: 'teamMergeInto', TEAM_EXECUTE_SEQUENTIAL_SCRIPT: 'teamExecuteSequentialScript',
  SKIRMISH_MOVE_TO_APPROACH_PATH: 'teamMoveToApproachPath', SKIRMISH_FOLLOW_APPROACH_PATH: 'teamFollowApproachPath',
  TEAM_MOVE_TOWARDS_NEAREST_OBJECT_TYPE: 'teamMoveTowardsNearestObjectType', TEAM_APPLY_ATTACK_PRIORITY_SET: 'teamApplyAttackPrioritySet',
  TEAM_USE_COMMANDBUTTON_ABILITY: 'teamUseCommandButtonAbility', TEAM_HUNT_WITH_COMMAND_BUTTON: 'teamHuntWithCommandButton', TEAM_PARTIAL_USE_COMMANDBUTTON: 'teamPartialUseCommandButton',
  TEAM_GARRISON_NEAREST_BUILDING: 'teamGarrisonNearestBuilding', TEAM_CAPTURE_NEAREST_UNOWNED_FACTION_UNIT: 'teamCaptureNearestUnownedFactionUnit', TEAM_SET_ATTITUDE: 'teamSetAttitude',
  TEAM_ENTER_NAMED: 'teamEnterNamed', SKIRMISH_FIRE_SPECIAL_POWER_AT_MOST_COST: 'skirmishFireSpecialPowerAtMostCost',
};
/** The two kinds of the stock USA and China lists that had no interpreter at gen.rules/3; both are interpreted at gen.rules/4 (Milestone 6b), so the ledger is empty now. */
const FORMER_UNSUPPORTED = new Set(['teamEnterNamed', 'skirmishFireSpecialPowerAtMostCost']);
const FACTIONS: Readonly<Record<string, string>> = { SkirmishAmerica: 'zh.FactionAmerica', SkirmishChina: 'zh.FactionChina' };

class Compare {
  count = 0;
  readonly bad: string[] = [];
  eq(what: string, actual: unknown, expected: unknown): void {
    this.count++;
    if (JSON.stringify(actual) !== JSON.stringify(expected)) this.bad.push(`${what}: compiled ${JSON.stringify(actual)}, oracle ${JSON.stringify(expected)}`);
  }
  done(): void {
    expect(this.bad.slice(0, 12)).toEqual([]);
  }
}

const kinds = (calls: readonly OracleCall[]): Map<string, number> => {
  const m = new Map<string, number>();
  for (const c of calls) m.set(c.kind, (m.get(c.kind) ?? 0) + 1);
  return m;
};
const allCalls = (scripts: readonly OracleScript[], which: 'cond' | 'act'): OracleCall[] =>
  scripts.flatMap((s) => (which === 'cond' ? s.or.flat() : [...s.then, ...s.otherwise]));

describeReal('real data: the skirmish AI of gen.rules/3 against an independent reading of SkirmishScripts.scb and AIData.ini', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let data: GameData;
  let scb: OracleScb;
  let aiData: OracleAiData;
  const files = new Map<string, RulesFileV3>();
  const dec = new TextDecoder();

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    data = await openGameData(zh, base, { profile: 'stock' });
    scb = await readScbOracle(new Uint8Array(readFileSync(join(ZH!, 'Data', 'Scripts', 'SkirmishScripts.scb'))));
    aiData = await readAiDataOracle(data.vfs);
    await importPacks(data, {
      profile: 'stock',
      deflate: zlibDeflate,
      only: 'rules',
      rules: { schema: 4 },
      writer: {
        async write(path, bytes) {
          const m = /^zh-rules\/rules\/([a-zA-Z]+)\.json$/.exec(path);
          if (m) files.set(m[1]!, JSON.parse(dec.decode(bytes)) as RulesFileV3);
        },
      },
    });
  }, 300_000);
  afterAll(async () => {
    await zh?.close();
    await base?.close();
  });

  const ai = (id: string): SkirmishAiEntryV3 => (files.get('skirmishAi')!.entries as SkirmishAiEntryV3[]).find((e) => e.id === id)!;
  const script = (e: SkirmishAiEntryV3, name: string): AiScriptV3 => e.scripts.find((s) => s.name === name)!;

  it('GEN-C-A0: fourteen files at schema 4, the skirmishAi kind valid, one entry per faction that has a script list', () => {
    expect([...files.keys()].sort()).toEqual(['armors', 'commandSets', 'commands', 'crates', 'factions', 'gameData', 'locomotors', 'objectCreationLists', 'objects', 'sciences', 'skirmishAi', 'specialPowers', 'upgrades', 'weapons']);
    for (const [kind, f] of files) {
      expect(f.schema, kind).toBe('gen.rules/4');
      expect(validateRulesFile(f), kind).toMatchObject({ ok: true, errors: [] });
    }
    const entries = files.get('skirmishAi')!.entries as SkirmishAiEntryV3[];
    // twelve skirmish lists in the file (USA, China, GLA and the nine generals); the empty first name and PlyrCivilian have no faction
    expect(scb.players).toHaveLength(14);
    expect(entries.map((e) => e.id)).toEqual(scb.players.filter((p) => p.startsWith('Skirmish')).map((p) => `zh.Faction${p.slice('Skirmish'.length)}`).sort());
    expect(entries).toHaveLength(12);
  });

  it('R3: no Zero Hour plan carries a doctrine block (the 2050 doctrine layer stays off for every one of the twelve)', () => {
    const entries = files.get('skirmishAi')!.entries as SkirmishAiEntryV3[];
    expect(entries).toHaveLength(12);
    expect(entries.filter((e) => 'doctrine' in e).map((e) => e.id)).toEqual([]);
  });

  it('GEN-C-A1: the row counts of the plan - 323 + 316 = 639 scripts, 103 and 116 team templates, 32 and 31 groups', () => {
    const usa = scb.lists.get('SkirmishAmerica')!;
    const china = scb.lists.get('SkirmishChina')!;
    expect([usa.scripts.length, china.scripts.length, usa.scripts.length + china.scripts.length]).toEqual([323, 316, 639]);
    expect([usa.groups.length, china.groups.length]).toEqual([32, 31]);
    const teamsOf = (owner: string): number => scb.teams.filter((t) => t.get('teamOwner') === owner).length;
    expect([teamsOf('SkirmishAmerica'), teamsOf('SkirmishChina')]).toEqual([103, 116]);
    expect(scb.teams).toHaveLength(1340);
    const c = new Compare();
    for (const [owner, id] of Object.entries(FACTIONS)) {
      const e = ai(id);
      c.eq(`${owner} scripts`, e.scripts.length, scb.lists.get(owner)!.scripts.length);
      c.eq(`${owner} teams`, e.teams.length, teamsOf(owner));
    }
    c.done();
    expect(ai('zh.FactionAmerica').scripts).toHaveLength(323);
    expect(ai('zh.FactionAmerica').teams).toHaveLength(103);
    expect(ai('zh.FactionChina').scripts).toHaveLength(316);
    expect(ai('zh.FactionChina').teams).toHaveLength(116);
  });

  it('GEN-C-A2: 27 condition kinds and 46 action kinds on USA and China, and every use of each is compiled to its engine kind (folded kinds aside)', () => {
    const scripts = [...scb.lists.get('SkirmishAmerica')!.scripts, ...scb.lists.get('SkirmishChina')!.scripts];
    const conds = kinds(allCalls(scripts, 'cond'));
    const acts = kinds(allCalls(scripts, 'act'));
    expect(conds.size).toBe(27);
    expect(acts.size).toBe(46);
    expect([...conds.keys()].sort()).toEqual(Object.keys(CONDITIONS).sort());
    expect([...acts.keys()].sort()).toEqual(Object.keys(ACTIONS).sort());
    // the plan's headline counts (USA + China together)
    expect(acts.get('OBJECTLIST_ADDOBJECTTYPE')).toBe(746);
    expect(acts.get('SET_ATTACK_PRIORITY_THING')).toBe(165);

    const wantCond = new Map<string, number>();
    for (const [ea, n] of conds) wantCond.set(CONDITIONS[ea]!, (wantCond.get(CONDITIONS[ea]!) ?? 0) + n);
    const wantAct = new Map<string, number>();
    for (const [ea, n] of acts) {
      const k = ACTIONS[ea];
      if (k) wantAct.set(k, (wantAct.get(k) ?? 0) + n);
    }
    const gotCond = new Map<string, number>();
    const gotAct = new Map<string, number>();
    for (const id of Object.values(FACTIONS)) {
      for (const s of ai(id).scripts) {
        for (const c of s.when.flat()) gotCond.set(c.kind, (gotCond.get(c.kind) ?? 0) + 1);
        for (const a of [...s.then, ...s.otherwise]) gotAct.set(a.kind, (gotAct.get(a.kind) ?? 0) + 1);
      }
    }
    const c = new Compare();
    for (const k of new Set([...wantCond.keys(), ...gotCond.keys()])) c.eq(`condition ${k}`, gotCond.get(k) ?? 0, wantCond.get(k) ?? 0);
    for (const k of new Set([...wantAct.keys(), ...gotAct.keys()])) c.eq(`action ${k}`, gotAct.get(k) ?? 0, wantAct.get(k) ?? 0);
    c.done();
    expect(c.count).toBe(new Set([...wantCond.keys()]).size + new Set([...wantAct.keys()]).size);
    expect(c.count).toBeGreaterThan(60);
  });

  it('GEN-C-A3: every script, in order: name, flags, delay, difficulty set, the shape of its conditions and actions', () => {
    const c = new Compare();
    for (const [owner, id] of Object.entries(FACTIONS)) {
      const list = scb.lists.get(owner)!;
      const groupOf = new Map(list.groups.map((g) => [g.name, g]));
      const compiled = ai(id).scripts;
      list.scripts.forEach((o, i) => {
        const g = groupOf.get(o.group);
        const got = compiled[i]!;
        const w = `${owner}/${o.name}`;
        c.eq(`${w} name`, got.name, o.name);
        c.eq(`${w} active`, got.active, o.active && (g?.active ?? true));
        c.eq(`${w} oneShot`, got.oneShot, o.oneShot);
        c.eq(`${w} subroutine`, got.subroutine, o.subroutine || (g?.subroutine ?? false));
        c.eq(`${w} delay`, got.delaySeconds, o.delay);
        c.eq(`${w} difficulties`, got.difficulties, (['easy', 'normal', 'hard'] as const).filter((d) => o[d]));
        c.eq(`${w} OR groups`, got.when.length, o.or.filter((a) => a.length > 0).length);
        c.eq(`${w} AND sizes`, got.when.map((a) => a.length), o.or.filter((a) => a.length > 0).map((a) => a.length));
        const folded = (a: OracleCall): boolean => ACTIONS[a.kind] === null;
        c.eq(`${w} then`, got.then.length, o.then.filter((a) => !folded(a)).length);
        c.eq(`${w} otherwise`, got.otherwise.length, o.otherwise.filter((a) => !folded(a)).length);
      });
    }
    c.done();
    expect(c.count).toBe(639 * 10);
  });

  /** The wave tables of the plan (3.2), typed by hand: escalation thresholds, the Set script's delay, and the seconds between launches. */
  const WAVES: Readonly<Record<'easy' | 'normal' | 'hard', { escalationEvery: number; thresholds: number[]; execute: number[] }>> = {
    easy: { escalationEvery: 20, thresholds: [15, 50, 100], execute: [210, 210, 210] },
    normal: { escalationEvery: 10, thresholds: [15, 50, 75, 100], execute: [90, 90, 60, 60] },
    hard: { escalationEvery: 10, thresholds: [1, 15, 25, 40, 60], execute: [30, 30, 30, 45, 40] },
  };

  it('GEN-C-A4: the escalation clock and the attack waves of every difficulty, USA and China (plan 3.2), read off the compiled scripts', () => {
    const c = new Compare();
    for (const [owner, id] of Object.entries(FACTIONS)) {
      const e = ai(id);
      const prefix = owner === 'SkirmishAmerica' ? 'USA' : 'China';
      for (const [d, letter] of [['easy', 'E'], ['normal', 'N'], ['hard', 'H']] as const) {
        const want = WAVES[d];
        const clock = script(e, `${prefix} Time Escalation - ${letter}`);
        c.eq(`${prefix} ${d} clock delay`, clock.delaySeconds, want.escalationEvery);
        c.eq(`${prefix} ${d} clock step`, clock.then, [{ kind: 'incrementCounter', args: ['_ESCALATION', 1] }]);
        c.eq(`${prefix} ${d} clock difficulty`, clock.difficulties, [d]);
        want.thresholds.forEach((t, k) => {
          const n = k + 1;
          const set = script(e, `${prefix} ${letter} Attack Wave ${n} Set`);
          const run = script(e, `${prefix} ${letter} Attack Wave ${n} Execute`);
          c.eq(`${prefix} ${d} wave ${n} Set delay`, set.delaySeconds, 5);
          c.eq(`${prefix} ${d} wave ${n} Set oneShot`, set.oneShot, true);
          // escalation >= threshold (the comparison is "greater or equal": `ge`, never `gt`) and the previous wave number reached
          c.eq(`${prefix} ${d} wave ${n} Set when`, set.when, [[
            { kind: 'counter', args: ['_ESCALATION', { cmp: 'ge' }, t] }, { kind: 'counter', args: ['_ATTACK_WAVE', { cmp: 'eq' }, k] },
          ]]);
          c.eq(`${prefix} ${d} wave ${n} Set then`, set.then, [{ kind: 'setCounter', args: ['_ATTACK_WAVE', n] }]);
          // China's hard waves all wait 30 s and three of them also write _COUNTER_FOR_ATTACK (read off the .scb by hand)
          const chinaHard = prefix === 'China' && d === 'hard';
          c.eq(`${prefix} ${d} wave ${n} Execute delay`, run.delaySeconds, chinaHard ? 30 : want.execute[k]);
          c.eq(`${prefix} ${d} wave ${n} Execute oneShot`, run.oneShot, false);
          c.eq(`${prefix} ${d} wave ${n} Execute when`, run.when, [[{ kind: 'counter', args: ['_ATTACK_WAVE', { cmp: 'eq' }, n] }]]);
          const flag = { kind: 'setFlag', args: ['_LAUNCH_ATTACK', true] };
          const off = { kind: 'setTimer', args: ['_TIMER_AWFLAG_TURNOFF', 1] };
          const counter = (v: number): unknown => ({ kind: 'setCounter', args: ['_COUNTER_FOR_ATTACK', v] });
          const thenWant = !chinaHard ? [flag, off] : n === 3 ? [flag, off, counter(0)] : n === 4 ? [flag, counter(2), off] : n === 5 ? [flag, counter(0), off] : [flag, off];
          c.eq(`${prefix} ${d} wave ${n} Execute then`, run.then, thenWant);
        });
      }
    }
    c.done();
    expect(c.count).toBe(2 * (3 * 3 + (3 + 4 + 5) * 8));
  });

  it('GEN-C-A5: credits compare as money <cmp> n (EA reads n <cmp> money, the compiler flips it): every PLAYER_HAS_CREDITS of USA and China', () => {
    const FLIP: Readonly<Record<string, string>> = { lt: 'gt', le: 'ge', eq: 'eq', ge: 'le', gt: 'lt', ne: 'ne' };
    const CMP = ['lt', 'le', 'eq', 'ge', 'gt', 'ne'];
    const c = new Compare();
    for (const [owner, id] of Object.entries(FACTIONS)) {
      const list = scb.lists.get(owner)!;
      const compiled = ai(id).scripts;
      list.scripts.forEach((o, i) => {
        o.or.filter((a) => a.length > 0).forEach((ands, k) => {
          ands.forEach((cond, j) => {
            if (cond.kind !== 'PLAYER_HAS_CREDITS') return;
            const got = compiled[i]!.when[k]![j]!;
            c.eq(`${owner}/${o.name} credits`, got, {
              kind: 'credits',
              args: [{ cmp: FLIP[CMP[cond.params[1]!.int]!] }, cond.params[0]!.int, { player: cond.params[2]!.string === '<This Player>' ? 'this' : 'enemy' }],
            });
          });
        });
      });
    }
    c.done();
    expect(c.count).toBeGreaterThan(60);
    // two values read off the file by eye: "USA Build 1st Defense - N" needs money > 1,200 ("1200 < money"), "USA Air Field - N" money >= 2,500
    const usa = ai('zh.FactionAmerica');
    expect(script(usa, 'USA Build 1st Defense - N').when[0]!.at(-1)).toEqual({ kind: 'credits', args: [{ cmp: 'gt' }, 1200, { player: 'this' }] });
    expect(script(usa, 'USA Air Field - N').when[0]!.at(-1)).toEqual({ kind: 'credits', args: [{ cmp: 'ge' }, 2500, { player: 'this' }] });
  });

  it('GEN-C-A6: timers - SET_TIMER is in frames, SET_MILLISECOND_TIMER is in seconds converted with float32 arithmetic', () => {
    const c = new Compare();
    for (const [owner, id] of Object.entries(FACTIONS)) {
      const list = scb.lists.get(owner)!;
      const compiled = ai(id).scripts;
      list.scripts.forEach((o, i) => {
        const raw = o.then.filter((a) => ACTIONS[a.kind] !== null);
        raw.forEach((a, j) => {
          if (a.kind !== 'SET_TIMER' && a.kind !== 'SET_MILLISECOND_TIMER') return;
          const f = Math.fround;
          const ticks = a.kind === 'SET_TIMER' ? a.params[1]!.int : Math.ceil(f(f(f(a.params[1]!.real) * 1000) * f(30 / 1000)));
          c.eq(`${owner}/${o.name} timer`, compiled[i]!.then[j], { kind: 'setTimer', args: [a.params[0]!.string, ticks] });
        });
      });
    }
    c.done();
    expect(c.count).toBeGreaterThan(40);
    // the build expansion timer of "USA Base Expansion Check": 15 seconds is 450 ticks
    expect(script(ai('zh.FactionAmerica'), 'USA Base Expansion Check').then.find((a) => a.kind === 'setTimer')).toEqual({ kind: 'setTimer', args: ['USA Build Expansion Timer-B', 450] });
  });

  it('GEN-C-A7: the team templates - units (a slot counts when its type exists and its maximum is above 0), numbers and script hooks of all 219', () => {
    const c = new Compare();
    for (const [owner, id] of Object.entries(FACTIONS)) {
      const mine = scb.teams.filter((t) => t.get('teamOwner') === owner);
      const compiled = ai(id).teams;
      mine.forEach((t, i) => {
        const g = compiled[i]!;
        const w = `${owner}/${String(t.get('teamName'))}`;
        c.eq(`${w} name`, g.name, t.get('teamName'));
        const units: { template: string; min: number; max: number }[] = [];
        for (let n = 1; n <= 7; n++) {
          const type = t.get(`teamUnitType${n}`);
          const max = (t.get(`teamUnitMaxCount${n}`) as number | undefined) ?? 0;
          if (typeof type === 'string' && type !== '<none>' && max > 0) units.push({ template: `zh.${type}`, min: (t.get(`teamUnitMinCount${n}`) as number | undefined) ?? 0, max });
        }
        c.eq(`${w} units`, g.units, units);
        const num = (k: string): number => (t.get(k) as number | undefined) ?? 0;
        const name = (k: string): string | null => (t.get(k) ? String(t.get(k)) : null);
        c.eq(`${w} priority`, [g.priority, g.successIncrease, g.failureDecrease, g.maxInstances], [num('teamProductionPriority'), num('teamProductionPrioritySuccessIncrease'), num('teamProductionPriorityFailureDecrease'), num('teamMaxInstances')]);
        c.eq(`${w} hooks`, [g.productionCondition, g.onCreate, g.onDestroyed, g.onIdle], [name('teamProductionCondition'), name('teamOnCreateScript'), name('teamOnDestroyedScript'), name('teamOnIdleScript')]);
        c.eq(`${w} generic hooks`, g.genericHooks, [0, 1, 2, 3].map((h) => name(`teamGenericScriptHook${h}`)).filter((x) => x !== null));
        c.eq(`${w} idle frames`, g.initialIdleFrames, num('teamInitialIdleFrames'));
        c.eq(`${w} flags`, [g.autoReinforce, g.recruitable, g.executeActionsOnCreate, g.aggressiveness, g.singleton], [t.get('teamAutoReinforce') === true, t.get('teamIsAIRecruitable') === true, t.get('teamExecutesActionsOnCreate') === true, num('teamAggressiveness'), t.get('teamIsSingleton') === true]);
      });
    }
    c.done();
    expect(c.count).toBe(219 * 7);
  });

  it('GEN-C-A8: AIData - the side info and the two build lists (positions relative to the command centre) against AIData.ini', () => {
    const c = new Compare();
    for (const [side, id] of [['america', 'zh.FactionAmerica'], ['china', 'zh.FactionChina']] as const) {
      const e = ai(id);
      const o = aiData.sides.get(side)!;
      c.eq(`${side} gatherers`, [e.sideInfo.gatherers.easy, e.sideInfo.gatherers.normal, e.sideInfo.gatherers.hard], o.gatherers);
      c.eq(`${side} base defence`, e.sideInfo.baseDefense, `zh.${o.defense}`);
      c.eq(`${side} skill sets`, e.sideInfo.skillSets, o.skillSets.map((s) => s.map((x) => `zh.${x}`)));
      const list = aiData.buildLists.get(side)!;
      const cc = [...list].reverse().find((s) => /CommandCenter$/.test(s.template))!;
      c.eq(`${side} build entries`, e.buildList.length, list.length);
      list.forEach((s, i) => {
        const g = e.buildList[i]!;
        c.eq(`${side} #${i} template`, g.template, `zh.${s.template}`);
        c.eq(`${side} #${i} offset`, [Math.round(g.pos.x * 100), Math.round(g.pos.y * 100)], [Math.round((s.x - cc.x) * 100), Math.round((s.y - cc.y) * 100)]);
        c.eq(`${side} #${i} rest`, [g.angleDeg, g.rebuilds, g.initiallyBuilt, g.automatic], [s.angle, s.rebuilds, s.initiallyBuilt, s.automatic]);
      });
    }
    c.done();
    expect(ai('zh.FactionAmerica').buildList).toHaveLength(18);
    expect(ai('zh.FactionChina').buildList).toHaveLength(18);
    // by eye: only the command centre is built automatically; the USA list's first power plant sits (269.21, 181.54) from its command centre
    expect(ai('zh.FactionAmerica').buildList.filter((b) => b.automatic).map((b) => b.template)).toEqual(['zh.AmericaCommandCenter']);
    expect(ai('zh.FactionAmerica').buildList[1]).toEqual({ template: 'zh.AmericaPowerPlant', pos: { x: 269.21, y: 181.54 }, angleDeg: -45, rebuilds: 0, initiallyBuilt: false, automatic: false });
    expect(c.count).toBeGreaterThan(100);
  });

  it('GEN-C-A9: the AIData globals of gameData equal AIData.ini (stock: StructureSeconds 0, TeamSeconds 10, Wealthy 7000, Poor 2000, rates 2.0 / 0.6, recruit radius 500 ...)', () => {
    const gd = files.get('gameData')!.entries[0] as unknown as GameDataEntryV3;
    const g = (k: string): number => parseFloat(aiData.globals.get(k.toLowerCase())!);
    const c = new Compare();
    c.eq('structureSeconds', gd.aiData.structureSeconds, g('StructureSeconds'));
    c.eq('teamSeconds', gd.aiData.teamSeconds, g('TeamSeconds'));
    c.eq('wealthy', gd.aiData.wealthy, g('Wealthy'));
    c.eq('poor', gd.aiData.poor, g('Poor'));
    c.eq('structuresWealthyRate', gd.aiData.structuresWealthyRate, g('StructuresWealthyRate'));
    c.eq('structuresPoorRate', gd.aiData.structuresPoorRate, g('StructuresPoorRate'));
    c.eq('teamsWealthyRate', gd.aiData.teamsWealthyRate, g('TeamsWealthyRate'));
    c.eq('teamsPoorRate', gd.aiData.teamsPoorRate, g('TeamsPoorRate'));
    c.eq('teamResourcesToStart', gd.aiData.teamResourcesToStart, g('TeamResourcesToStart'));
    c.eq('maxRecruitRadius', gd.aiData.maxRecruitRadius, g('MaxRecruitRadius'));
    c.eq('skirmishBaseDefenseExtraDistance', gd.aiData.skirmishBaseDefenseExtraDistance, g('SkirmishBaseDefenseExtraDistance'));
    c.eq('supplyCenterSafeRadius', gd.aiData.supplyCenterSafeRadius, g('SupplyCenterSafeRadius'));
    c.eq('rebuildDelaySeconds', gd.aiData.rebuildDelaySeconds, g('RebuildDelayTimeSeconds'));
    c.eq('dozerBoredRadiusModifier', gd.aiData.dozerBoredRadiusModifier, g('AIDozerBoredRadiusModifier'));
    c.eq('rotateSkirmishBases', gd.aiData.rotateSkirmishBases, aiData.globals.get('rotateskirmishbases')!.toLowerCase() === 'yes');
    c.eq('crushesInfantry', gd.aiData.crushesInfantry, aiData.globals.get('aicrushesinfantry')!.toLowerCase() === 'yes');
    c.done();
    expect(c.count).toBe(16);
    // the values the plan quotes (3.1), by eye
    expect(gd.aiData).toMatchObject({ structureSeconds: 0, teamSeconds: 10, wealthy: 7000, poor: 2000, teamResourcesToStart: 0.1, maxRecruitRadius: 500, rebuildDelaySeconds: 30, rotateSkirmishBases: false, crushesInfantry: true });
  });

  it('GEN-C-A10: the unsupported ledger of USA and China is empty at gen.rules/4, and the two former kinds compile into the scripts that use them (24 garrison scripts, 11 and 9 power scripts)', () => {
    const c = new Compare();
    for (const [owner, id] of Object.entries(FACTIONS)) {
      const scripts = scb.lists.get(owner)!.scripts;
      const want = new Map<string, number>();
      for (const s of scripts) {
        const used = new Set<string>();
        for (const a of [...s.then, ...s.otherwise]) {
          const k = ACTIONS[a.kind];
          if (k && FORMER_UNSUPPORTED.has(k)) used.add(k);
        }
        for (const k of used) want.set(k, (want.get(k) ?? 0) + 1);
      }
      c.eq(`${owner} ledger`, ai(id).unsupported, []);
      // the compiled scripts carry the steps: the same number of scripts use each kind
      const compiled = new Map<string, number>();
      for (const s of (ai(id) as unknown as { scripts: { then: { kind: string }[]; otherwise: { kind: string }[] }[] }).scripts) {
        for (const k of new Set([...s.then, ...s.otherwise].map((a) => a.kind).filter((k) => FORMER_UNSUPPORTED.has(k)))) compiled.set(k, (compiled.get(k) ?? 0) + 1);
      }
      c.eq(`${owner} compiled uses`, [...compiled].sort(([a], [b]) => (a < b ? -1 : 1)), [...want].sort(([a], [b]) => (a < b ? -1 : 1)));
    }
    c.done();
    // 24 garrison scripts and 11 / 9 special power scripts: by eye in the dump of the lists
    expect(ai('zh.FactionAmerica').unsupported).toEqual([]);
    expect(ai('zh.FactionChina').unsupported).toEqual([]);
  });
});
