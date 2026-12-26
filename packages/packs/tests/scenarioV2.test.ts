// gen.scenario/2 (Milestone 6 plan 6.7): AI players, the roster, replay mode, command sources, the M6 command types and the six new
// checks. Every earlier document stays valid; a document that declares an older schema may not use the additions.
import { describe, expect, it } from 'vitest';
import { SCENARIO_CHECK_KINDS_M6, SCENARIO_COMMAND_TYPES_M6, SCENARIO_SCHEMA, validateScenario } from '../src/simScenario';

type Doc = Record<string, any>;
const clone = <T>(v: T): T => structuredClone(v);

const base = (schema = 'gen.scenario/2'): Doc => ({
  schema, id: 't', description: '', ruleset: { pack: 'fixture:skirmish', schema: '^3' }, seed: 1,
  map: { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } },
  players: [{ id: 'a', faction: 'fx.FactionUsa' }, { id: 'b', faction: 'fx.FactionChina', ai: { difficulty: 'normal' } }],
  objects: [{ ref: 'u', template: 'fx.Ranger', owner: 'a', pos: [10, 10] }, { ref: 'v', template: 'fx.RedGuard', owner: 'b', pos: [90, 90] }],
  commands: [],
  run: { maxTicks: 10 },
});

function errorsOf(d: Doc): string[] {
  const r = validateScenario(d);
  return r.errors.map((e) => `${e.path}: ${e.message}`);
}
function rejected(d: Doc, path: string, part?: string): void {
  const r = validateScenario(d);
  expect(r.ok, 'expected a rejection').toBe(false);
  const hit = r.errors.find((e) => e.path === path);
  expect(hit, JSON.stringify(r.errors)).toBeDefined();
  if (part !== undefined) expect(hit?.message).toContain(part);
}

describe('gen.scenario/2', () => {
  it('is valid and keeps its additions; Milestone 7 moved the schema new files are written with to /3', () => {
    expect(SCENARIO_SCHEMA).toBe('gen.scenario/5');
    expect(validateScenario(base()).ok).toBe(true);
  });

  it('every v0 and v1 document keeps validating', () => {
    const v0 = base('gen.scenario/0');
    v0.players = [{ id: 'a', faction: 'x' }, { id: 'b', faction: 'y' }];
    expect(validateScenario(v0).ok).toBe(true);
    const v1 = base('gen.scenario/1');
    v1.players = [{ id: 'a', faction: 'x', money: 5 }, { id: 'b', faction: 'y', type: 'computer' }];
    v1.commands = [{ tick: 1, player: 'a', type: 'train', objects: ['u'], template: 'fx.Ranger', as: 'r' }];
    expect(validateScenario(v1).ok).toBe(true);
  });

  it('the M6 additions need schema 2', () => {
    for (const schema of ['gen.scenario/0', 'gen.scenario/1']) {
      const ai = base(schema);
      rejected(ai, 'players[1].ai', 'gen.scenario/2');
      const roster = base(schema);
      roster.players = [{ id: 'a', faction: 'x' }, { id: 'b', faction: 'y' }];
      roster.roster = { objects: [], upgrades: [] };
      rejected(roster, 'roster', 'gen.scenario/2');
      const run = base(schema);
      run.players = [{ id: 'a', faction: 'x' }, { id: 'b', faction: 'y' }];
      run.run.controllers = 'off';
      rejected(run, 'run.controllers', 'gen.scenario/2');
      const hunt = base(schema);
      hunt.players = [{ id: 'a', faction: 'x' }, { id: 'b', faction: 'y' }];
      hunt.commands = [{ tick: 1, player: 'a', type: 'hunt', objects: ['u'] }];
      rejected(hunt, 'commands[0].type', 'gen.scenario/2');
      const check = base(schema);
      check.players = [{ id: 'a', faction: 'x' }, { id: 'b', faction: 'y' }];
      check.expect = [{ check: 'victory', winners: ['a'] }];
      rejected(check, 'expect[0].check', 'gen.scenario/2');
      const source = base(schema);
      source.players = [{ id: 'a', faction: 'x' }, { id: 'b', faction: 'y' }];
      source.commands = [{ tick: 1, player: 'a', type: 'stop', objects: ['u'], source: 'ai' }];
      rejected(source, 'commands[0].source', 'gen.scenario/2');
    }
  });

  it('ai players: difficulty is checked, and an ai player cannot be human', () => {
    const bad = base();
    bad.players[1].ai = { difficulty: 'brutal' };
    rejected(bad, 'players[1].ai');
    const human = base();
    human.players[1].type = 'human';
    rejected(human, 'players[1].type', 'computer');
    const skirmish = base();
    skirmish.map = { stockMap: 'zh.tournament-desert' };
    skirmish.skirmish = { map: 'zh.tournament-desert', spawnMapObjects: false, players: [{ id: 'a', faction: 'x', start: 1 }, { id: 'b', faction: 'y', start: 2, ai: { difficulty: 'hard' } }] };
    expect(validateScenario(skirmish).ok, errorsOf(skirmish).join('; ')).toBe(true);
    skirmish.skirmish.players[1].ai = { difficulty: 'x' };
    rejected(skirmish, 'skirmish.players[1].ai');
  });

  it('roster is a path or an inline list', () => {
    const d = base();
    d.roster = 'content/rosters/zh-core-m6.json';
    expect(validateScenario(d).ok).toBe(true);
    d.roster = { objects: ['fx.Ranger'], upgrades: [] };
    expect(validateScenario(d).ok).toBe(true);
    d.roster = { objects: [1], upgrades: [] };
    rejected(d, 'roster');
    d.roster = 3;
    rejected(d, 'roster');
  });

  it('run.controllers is live or off', () => {
    const d = base();
    d.run.controllers = 'off';
    expect(validateScenario(d).ok).toBe(true);
    d.run.controllers = 'paused';
    rejected(d, 'run.controllers');
  });

  it('commands: every M6 type validates its fields', () => {
    expect([...SCENARIO_COMMAND_TYPES_M6].sort()).toEqual(['ai.giveMoney', 'ai.teleport', 'attackArea', 'debug.reveal', 'fireWeapon', 'followPath', 'guardArea', 'hunt', 'setAttackPriority', 'switchWeapon']);
    const good: Doc[] = [
      { tick: 1, player: 'b', type: 'hunt', objects: ['v'] },
      { tick: 2, player: 'b', type: 'guardArea', objects: ['v'], area: 'InnerPerimeter1' },
      { tick: 3, player: 'b', type: 'attackArea', objects: ['v'], area: 'CombatZone' },
      { tick: 4, player: 'b', type: 'followPath', objects: ['v'], path: 'Center1', asGroup: true },
      { tick: 5, player: 'b', type: 'fireWeapon', objects: ['v'], slot: 'secondary', target: 'u' },
      { tick: 6, player: 'b', type: 'fireWeapon', objects: ['v'], slot: 'primary', pos: [5, 5] },
      { tick: 7, player: 'b', type: 'switchWeapon', objects: ['v'], slot: 'tertiary' },
      { tick: 8, player: 'b', type: 'setAttackPriority', objects: ['v'], set: 'Base' },
      { tick: 9, player: 'b', type: 'setAttackPriority', objects: ['v'], set: null },
      { tick: 10, player: 'b', type: 'ai.giveMoney', amount: 2200, source: 'ai' },
      { tick: 11, player: 'b', type: 'ai.teleport', objects: ['v'], to: [3, 3], source: 'ai' },
      { tick: 12, player: 'a', type: 'debug.reveal', toPlayer: 'b' },
    ];
    for (const c of good) {
      const d = base();
      d.commands = [c];
      expect(validateScenario(d).ok, `${c.type}: ${errorsOf(d).join('; ')}`).toBe(true);
    }
    const bad: [Doc, string][] = [
      [{ tick: 1, player: 'b', type: 'guardArea', objects: ['v'] }, 'commands[0].area'],
      [{ tick: 1, player: 'b', type: 'followPath', objects: ['v'], asGroup: true }, 'commands[0].path'],
      [{ tick: 1, player: 'b', type: 'followPath', objects: ['v'], path: 'C', asGroup: 'yes' }, 'commands[0].asGroup'],
      [{ tick: 1, player: 'b', type: 'fireWeapon', objects: ['v'], slot: 'fourth' }, 'commands[0].slot'],
      [{ tick: 1, player: 'b', type: 'fireWeapon', objects: ['v'], slot: 'primary', target: 'u', pos: [1, 1] }, 'commands[0].target'],
      [{ tick: 1, player: 'b', type: 'fireWeapon', objects: ['v'], slot: 'primary', target: 'ghost' }, 'commands[0].target'],
      [{ tick: 1, player: 'b', type: 'setAttackPriority', objects: ['v'], set: 3 }, 'commands[0].set'],
      [{ tick: 1, player: 'b', type: 'ai.giveMoney', amount: 1.5 }, 'commands[0].amount'],
      [{ tick: 1, player: 'b', type: 'ai.teleport', objects: ['v', 'u'], to: [1, 1] }, 'commands[0].objects'],
      [{ tick: 1, player: 'b', type: 'ai.teleport', objects: ['v'] }, 'commands[0].to'],
      [{ tick: 1, player: 'a', type: 'debug.reveal', toPlayer: 'nobody' }, 'commands[0].toPlayer'],
      [{ tick: 1, player: 'a', type: 'stop', objects: ['u'], source: 'robot' }, 'commands[0].source'],
    ];
    for (const [c, path] of bad) {
      const d = base();
      d.commands = [c];
      rejected(d, path);
    }
  });

  it('object ids are refs: #37 names object 37, in v2 documents only', () => {
    const d = base();
    d.commands = [{ tick: 1, player: 'a', type: 'stop', objects: ['#37'] }];
    expect(validateScenario(d).ok).toBe(true);
    d.commands = [{ tick: 1, player: 'a', type: 'stop', objects: ['#0'] }];
    rejected(d, 'commands[0].objects[0]');
    const v1 = base('gen.scenario/1');
    v1.players = [{ id: 'a', faction: 'x' }, { id: 'b', faction: 'y' }];
    v1.commands = [{ tick: 1, player: 'a', type: 'stop', objects: ['#37'] }];
    rejected(v1, 'commands[0].objects[0]');
  });

  describe('checks', () => {
    const withCheck = (c: Doc): Doc => ({ ...base(), expect: [c] });
    it('there are six new kinds', () => {
      expect([...SCENARIO_CHECK_KINDS_M6]).toEqual(['victory', 'aiEvent', 'aiState', 'sight', 'cell', 'order']);
    });

    it('valid forms of each', () => {
      const good: Doc[] = [
        { check: 'victory', winners: ['a'], minTick: 100, maxTick: 900 },
        { check: 'victory', defeated: ['b'] },
        { check: 'aiEvent', player: 'b', type: 'aiBuildChosen', where: { template: 'fx.PowerPlant' }, nth: 1, minTick: 1, maxTick: 61 },
        { check: 'aiState', player: 'b', counter: '_ESCALATION', min: 1, max: 3, atTick: 600 },
        { check: 'aiState', player: 'b', flag: '_LAUNCH_ATTACK', is: true, atTick: 5400 },
        { check: 'sight', viewer: 'a', ref: 'v', is: 'hidden', atTick: 30 },
        { check: 'cell', viewer: 'a', pos: [10, 10], is: 'clear', atTick: 1 },
        { check: 'order', events: [{ event: 'constructionPlaced' }, { event: 'constructionCompleted', where: { builder: 'u' } }] },
      ];
      for (const c of good) expect(validateScenario(withCheck(c)).ok, `${c.check}: ${errorsOf(withCheck(c)).join('; ')}`).toBe(true);
    });

    it('rejections', () => {
      const bad: [Doc, string][] = [
        [{ check: 'victory' }, 'expect[0].winners'],
        [{ check: 'victory', winners: ['nobody'] }, 'expect[0].winners[0]'],
        [{ check: 'victory', winners: ['a'], minTick: 9, maxTick: 3 }, 'expect[0].minTick'],
        [{ check: 'aiEvent', player: 'zzz', type: 'aiScript' }, 'expect[0].player'],
        [{ check: 'aiEvent', player: 'b', type: 'aiScript', nth: 0 }, 'expect[0].nth'],
        [{ check: 'aiEvent', player: 'b', type: 'aiScript', minTick: 5, maxTick: 1 }, 'expect[0].minTick'],
        [{ check: 'aiState', player: 'b', atTick: 3, min: 1 }, 'expect[0].counter'],
        [{ check: 'aiState', player: 'b', counter: 'c', flag: 'f', atTick: 3, min: 1 }, 'expect[0].counter'],
        [{ check: 'aiState', player: 'b', flag: 'f', atTick: 3 }, 'expect[0].is'],
        [{ check: 'aiState', player: 'b', counter: 'c', min: 1 }, 'expect[0].atTick'],
        [{ check: 'sight', viewer: 'a', ref: 'v', is: 'seen', atTick: 1 }, 'expect[0].is'],
        [{ check: 'sight', viewer: 'a', ref: 'ghost', is: 'visible', atTick: 1 }, 'expect[0].ref'],
        [{ check: 'sight', viewer: 'x', ref: 'v', is: 'visible', atTick: 1 }, 'expect[0].viewer'],
        [{ check: 'cell', viewer: 'a', pos: [1], is: 'clear', atTick: 1 }, 'expect[0].pos'],
        [{ check: 'cell', viewer: 'a', pos: [1, 1], is: 'dark', atTick: 1 }, 'expect[0].is'],
        [{ check: 'order', events: [{ event: 'objectCreated' }] }, 'expect[0].events'],
        [{ check: 'order', events: [{ event: 'objectCreated' }, { where: {} }] }, 'expect[0].events[1]'],
      ];
      for (const [c, path] of bad) rejected(withCheck(c), path);
    });
  });
});
