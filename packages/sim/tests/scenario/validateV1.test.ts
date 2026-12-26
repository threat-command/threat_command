// validateScenario at gen.scenario/1 (Milestone 5 phase 0, decision M5-D8): v0 files stay valid, the v1 additions each have a
// case that makes them fail, and a document that declares /0 may not use them.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SCENARIO_CHECK_KINDS, SCENARIO_COMMAND_TYPES, validateScenario } from '@threat-command/packs/sim';

type Doc = Record<string, any>;
const base = (): Doc => ({
  schema: 'gen.scenario/1',
  id: 'fx.v1',
  description: 'v1 validator fixture',
  ruleset: { pack: 'fixture:base', schema: '^2' },
  seed: 1,
  map: { synthetic: { kind: 'flat', cells: [10, 10], height: 0 } },
  players: [{ id: 'a', faction: 'fx.FactionUsa', money: 500, type: 'human', sciences: ['fx.SCIENCE_Rank1'], rank: 2, upgrades: ['fx.UpgradeSupplyLines'], enemies: ['b'] }, { id: 'b', faction: 'fx.FactionChina', type: 'computer' }],
  objects: [
    { ref: 'cc', template: 'fx.CommandCenter', owner: 'a', pos: [100, 100] },
    { ref: 'site', template: 'fx.PowerPlant', owner: 'a', pos: [150, 100], complete: false, constructionPercent: 25, upgrades: ['fx.UpgradeControlRods'] },
    { ref: 'truck', template: 'fx.Truck', owner: 'a', pos: [160, 100], boxes: 2 },
    { ref: 'dozer', template: 'fx.Dozer', owner: 'a', pos: [170, 100] },
    { ref: 'wf', template: 'fx.WarFactory', owner: 'a', pos: [190, 100] },
    { ref: 'foe', template: 'fx.Tank', owner: 'b', pos: [300, 100] },
  ],
  commands: [
    { tick: 1, player: 'a', type: 'build', objects: ['dozer'], template: 'fx.Barracks', pos: [200, 200], yawDeg: 90 },
    { tick: 2, player: 'a', type: 'train', objects: ['wf'], template: 'fx.Tank', count: 3, as: 'tank' },
    { tick: 3, player: 'a', type: 'setRally', objects: ['wf'], to: [220, 100] },
    { tick: 3, player: 'a', type: 'setRally', objects: ['cc'], to: null },
    { tick: 4, player: 'a', type: 'move', objects: ['tank'], to: [250, 100] },
    { tick: 4, player: 'a', type: 'attackObject', objects: ['tank2'], target: 'foe' },
    { tick: 5, player: 'a', type: 'upgrade', objects: ['cc'], upgrade: 'fx.UpgradeRadar' },
    { tick: 5, player: 'a', type: 'cancel', objects: ['wf'], entry: 2 },
    { tick: 6, player: 'a', type: 'resumeBuild', objects: ['dozer'], target: 'site' },
    { tick: 6, player: 'a', type: 'repair', objects: ['dozer'], target: 'cc' },
    { tick: 7, player: 'a', type: 'dock', objects: ['truck'], target: 'cc' },
    { tick: 7, player: 'a', type: 'enter', objects: ['tank3'], target: 'wf' },
    { tick: 8, player: 'a', type: 'exit', objects: ['wf'], passenger: 'tank' },
    { tick: 8, player: 'a', type: 'cancelBuild', objects: ['site'] },
    { tick: 9, player: 'a', type: 'sell', objects: ['cc'] },
    { tick: 9, player: 'a', type: 'evacuate', objects: ['wf'] },
    { tick: 9, player: 'a', type: 'toggleOvercharge', objects: ['site'] },
    { tick: 10, player: 'a', type: 'debug.giveMoney', amount: 1000, toPlayer: 'b' },
    { tick: 10, player: 'a', type: 'debug.addSkillPoints', amount: 800 },
    { tick: 10, player: 'a', type: 'debug.complete', objects: ['site'] },
    { tick: 11, player: 'a', type: 'debug.setUpgrade', objects: ['cc'], upgrade: 'fx.UpgradeRadar', on: false },
  ],
  run: { maxTicks: 100 },
  expect: [
    { check: 'money', player: 'a', min: 0, max: 5000, atTick: 5 },
    { check: 'money', player: 'a', is: 500 },
    { check: 'player', player: 'a', field: 'brownOut', is: true, atTick: 2 },
    { check: 'player', player: 'a', field: 'energyProduction', min: 5 },
    { check: 'templateCount', owner: 'a', template: 'fx.PowerPlant', complete: true, min: 0, max: 1 },
    { check: 'interval', from: { event: 'constructionBegan', where: { builder: 'dozer' } }, to: { event: 'constructionCompleted' }, min: 290, max: 310 },
    { check: 'object', ref: 'site', field: 'constructionPercent', is: -1, atTick: 50 },
    { check: 'object', ref: 'tank', field: 'contained', is: false },
    { check: 'event', type: 'unitProduced', where: { producer: 'wf', template: 'fx.Tank' }, min: 1 },
  ],
});

const errorsOf = (d: Doc): string[] => validateScenario(d).errors.map((e) => `${e.path}: ${e.message}`);
const mutated = (f: (d: Doc) => void): Doc => {
  const d = base();
  f(d);
  return d;
};

describe('a full gen.scenario/1 document', () => {
  it('validates, including refs created by `train.as` (tank, tank2, tank3) and every new command and check', () => {
    expect(errorsOf(base())).toEqual([]);
    expect(validateScenario(base()).ok).toBe(true);
  });

  it('knows every M5 command type and check kind (the lists the runner and the docs share)', () => {
    expect(SCENARIO_COMMAND_TYPES).toContain('build');
    expect(SCENARIO_COMMAND_TYPES).toContain('debug.setUpgrade');
    expect(SCENARIO_COMMAND_TYPES).toHaveLength(9 + 18 + 10 + 1 + 7 + 3 + 1 + 1 + 2 + 4 + 1 + 1 + 3); // Campaign: the three mission.* commands (gen.scenario/6); ways to win: surrender (gen.scenario/5); FI-6c-5: debug.damage (the Bandit friendly proofs); Fray's Scrap (FI-4): gatherScrap and fitKit, M4, M5, the ten M6 types of gen.scenario/2, the M7 overlay.apply of /3 and the seven M6b types of /4 (WP-D's commandButtonHunt is the seventh) and the three GLA types of /5, then the 2050 patrol and scatter, setRetaliation, and guardZone (the 2050 Guard Area), then the 2050 wreck tow and release
    expect(SCENARIO_CHECK_KINDS).toEqual(expect.arrayContaining(['money', 'player', 'templateCount', 'interval', 'object']));
    // every command type of the document above is one the validator accepts, and the document exercises all 18 additions
    const used = new Set((base().commands as { type: string }[]).map((c) => c.type));
    for (const t of ['build', 'resumeBuild', 'repair', 'train', 'upgrade', 'cancel', 'cancelBuild', 'sell', 'setRally', 'dock', 'enter', 'evacuate', 'exit', 'toggleOvercharge', 'debug.giveMoney', 'debug.addSkillPoints', 'debug.complete', 'debug.setUpgrade']) {
      expect(used.has(t), t).toBe(true);
    }
  });
});

describe('gen.scenario/0 files stay valid and may not use the additions', () => {
  it('every committed scenario validates, the M4 ones declaring /0 unchanged', () => {
    const root = fileURLToPath(new URL('../../scenarios', import.meta.url));
    let v0 = 0;
    let v1 = 0;
    for (const dir of ['synthetic', 'zh']) {
      for (const f of readdirSync(join(root, dir)).filter((n) => n.endsWith('.json'))) {
        const doc = JSON.parse(readFileSync(join(root, dir, f), 'utf8')) as Doc;
        expect(errorsOf(doc), f).toEqual([]);
        if (doc.schema === 'gen.scenario/0') v0++;
        else v1++;
      }
    }
    expect(v0).toBeGreaterThanOrEqual(9);
    expect(v1).toBeGreaterThanOrEqual(3);
  });

  it('a /0 document using a v1 field is rejected with the field named', () => {
    const v0 = (f: (d: Doc) => void): string[] => errorsOf(mutated((d) => { d.schema = 'gen.scenario/0'; for (const p of d.players) { delete p.money; delete p.type; delete p.sciences; delete p.rank; delete p.upgrades; } d.objects = d.objects.slice(0, 1); d.commands = []; d.expect = []; f(d); }));
    expect(v0(() => {})).toEqual([]); // the stripped document is a valid v0 one
    expect(v0((d) => { d.players[0].money = 5; })).toEqual(['players[0].money: money needs "schema": "gen.scenario/1"']);
    expect(v0((d) => { d.objects[0].complete = false; })).toEqual(['objects[0].complete: complete needs "schema": "gen.scenario/1"']);
    expect(v0((d) => { d.objects[0].upgrades = ['u']; })).toEqual(['objects[0].upgrades: upgrades needs "schema": "gen.scenario/1"']);
    expect(v0((d) => { d.commands = [{ tick: 1, player: 'a', type: 'sell', objects: ['cc'] }]; })).toEqual(['commands[0].type: the "sell" command needs "schema": "gen.scenario/1"']);
    expect(v0((d) => { d.expect = [{ check: 'money', player: 'a', is: 1 }]; })).toEqual(['expect[0].check: the "money" check needs "schema": "gen.scenario/1"']);
    expect(v0((d) => { d.skirmish = { map: 'zh.x', spawnMapObjects: false, players: [] }; })).toContain('skirmish: the skirmish block needs "schema": "gen.scenario/1"');
  });

  it('an unknown schema string is rejected', () => {
    expect(errorsOf(mutated((d) => { d.schema = 'gen.scenario/7'; }))[0]).toMatch(/^schema: expected/);
  });
});

describe('player and object additions', () => {
  it.each([
    ['money below zero', (d: Doc) => { d.players[0].money = -1; }, 'players[0].money: expected an integer >= 0'],
    ['a fractional money', (d: Doc) => { d.players[0].money = 1.5; }, 'players[0].money: expected an integer >= 0'],
    ['an unknown player type', (d: Doc) => { d.players[0].type = 'bot'; }, 'players[0].type: expected "human" or "computer"'],
    ['sciences that are not strings', (d: Doc) => { d.players[0].sciences = [1]; }, 'players[0].sciences: expected an array of ruleset ids'],
    ['a rank of 6', (d: Doc) => { d.players[0].rank = 6; }, 'players[0].rank: expected an integer 1..5'],
    ['a construction percent of 100', (d: Doc) => { d.objects[1].constructionPercent = 100; }, 'objects[1].constructionPercent: expected a number in [0, 100)'],
    ['a construction percent on a complete object', (d: Doc) => { delete d.objects[1].complete; }, 'objects[1].constructionPercent: needs "complete": false'],
    ['a non-boolean complete', (d: Doc) => { d.objects[1].complete = 'no'; }, 'objects[1].complete: expected a boolean'],
    ['negative boxes', (d: Doc) => { d.objects[2].boxes = -1; }, 'objects[2].boxes: expected an integer >= 0'],
    ['object upgrades that are not strings', (d: Doc) => { d.objects[1].upgrades = [3]; }, 'objects[1].upgrades: expected an array of ruleset ids'],
  ])('rejects %s', (_name, f, message) => {
    expect(errorsOf(mutated(f))).toEqual([message]);
  });
});

describe('command additions', () => {
  const at = (i: number): string => `commands[${i}]`;
  it.each([
    ['a build with two dozers', (d: Doc) => { d.commands[0].objects = ['dozer', 'cc']; }, `${at(0)}.objects: "build" takes exactly one object`],
    ['a build without a template', (d: Doc) => { delete d.commands[0].template; }, `${at(0)}.template: expected a ruleset object id`],
    ['a build without a position', (d: Doc) => { delete d.commands[0].pos; }, `${at(0)}.pos: expected [x, y]`],
    ['a train count of 0', (d: Doc) => { d.commands[1].count = 0; }, `${at(1)}.count: expected an integer >= 1`],
    ['a train name that is already a ref', (d: Doc) => { d.commands.push({ tick: 12, player: 'a', type: 'train', objects: ['wf'], template: 'fx.Tank', as: 'cc' }); }, `${at(21)}.as: "cc" is already an object ref`],
    ['an unknown ref in a later command', (d: Doc) => { d.commands[4].objects = ['nobody']; }, `${at(4)}.objects[0]: unknown ref "nobody"`],
    ['a setRally that is neither a pair nor null', (d: Doc) => { d.commands[2].to = 'north'; }, `${at(2)}.to: expected [x, y] or null`],
    ['an upgrade without an id', (d: Doc) => { delete d.commands[6].upgrade; }, `${at(6)}.upgrade: expected a ruleset upgrade id`],
    ['a cancel with a negative entry', (d: Doc) => { d.commands[7].entry = -1; }, `${at(7)}.entry: expected an integer >= 0`],
    ['a repair without a target', (d: Doc) => { delete d.commands[9].target; }, `${at(9)}.target: unknown ref "undefined"`],
    ['an exit naming no passenger', (d: Doc) => { d.commands[12].passenger = 'ghost'; }, `${at(12)}.passenger: unknown ref "ghost"`],
    ['a giveMoney that is fractional', (d: Doc) => { d.commands[17].amount = 0.5; }, `${at(17)}.amount: expected an integer`],
    ['a giveMoney to an unknown player', (d: Doc) => { d.commands[17].toPlayer = 'z'; }, `${at(17)}.toPlayer: unknown player "z"`],
    ['a setUpgrade `on` that is not a boolean', (d: Doc) => { d.commands[20].on = 'yes'; }, `${at(20)}.on: expected a boolean`],
    ['a sell with no objects', (d: Doc) => { d.commands[14].objects = []; }, `${at(14)}.objects: expected a non-empty array of object refs`],
  ])('rejects %s', (_name, f, message) => {
    expect(errorsOf(mutated(f))).toEqual([message]);
  });

  it('debug.giveMoney needs no objects, and names its receiver by `toPlayer`', () => {
    const d = mutated((x) => { x.commands = [{ tick: 1, player: 'a', type: 'debug.giveMoney', amount: 5 }]; x.expect = []; });
    expect(errorsOf(d)).toEqual([]);
  });

  it('a name from `train.as` is only a ref when some train command defines it (`tank9` needs `as: "tank"`, the digits are the production order)', () => {
    expect(errorsOf(mutated((d) => { d.commands[4].objects = ['tank9']; }))).toEqual([]);
    expect(errorsOf(mutated((d) => { d.commands[4].objects = ['truck9']; }))).toEqual([`${at(4)}.objects[0]: unknown ref "truck9"`]);
  });
});

describe('check additions', () => {
  const at = (i: number): string => `expect[${i}]`;
  it.each([
    ['a money check with no bound', (d: Doc) => { d.expect[1] = { check: 'money', player: 'a' }; }, `${at(1)}.is: expected is, or min and/or max`],
    ['a money check mixing is and min', (d: Doc) => { d.expect[1] = { check: 'money', player: 'a', is: 1, min: 0 }; }, `${at(1)}.is: is excludes min and max`],
    ['a money check for an unknown player', (d: Doc) => { d.expect[0].player = 'z'; }, `${at(0)}.player: unknown player "z"`],
    ['a money check with a reversed range', (d: Doc) => { d.expect[0].min = 9000; }, `${at(0)}.min: min is greater than max`],
    ['an atTick of 0', (d: Doc) => { d.expect[0].atTick = 0; }, `${at(0)}.atTick: expected an integer >= 1`],
    ['a player check on an unknown field', (d: Doc) => { d.expect[2].field = 'luck'; }, `${at(2)}.field: expected one of energyProduction, energyConsumption, brownOut, radar, rank, skillPoints, brownoutTier, scrap`],
    ['a templateCount without a template', (d: Doc) => { delete d.expect[4].template; }, `${at(4)}.template: expected a ruleset object id`],
    ['a templateCount with `complete` not a boolean', (d: Doc) => { d.expect[4].complete = 1; }, `${at(4)}.complete: expected a boolean`],
    ['an interval whose selector has no event', (d: Doc) => { d.expect[5].from = { where: {} }; }, `${at(5)}.from: expected { event, where? }`],
    ['an interval with a where that holds an object', (d: Doc) => { d.expect[5].to.where = { x: { y: 1 } }; }, `${at(5)}.to.where: expected { field: string | number | boolean }`],
    ['an object check on an unknown field', (d: Doc) => { d.expect[6].field = 'colour'; }, `${at(6)}.field: expected one of constructionPercent, boxes, contained, disabled, health, shield, heat, silenced, faraday`],
    ['an object check for an unknown ref', (d: Doc) => { d.expect[7].ref = 'ghost'; }, `${at(7)}.ref: unknown ref "ghost"`],
    ['an event where that is not a record', (d: Doc) => { d.expect[8].where = [1]; }, `${at(8)}.where: expected { field: string | number | boolean }`],
  ])('rejects %s', (_name, f, message) => {
    expect(errorsOf(mutated(f))).toEqual([message]);
  });
});

describe('the skirmish block', () => {
  const skirmish = (): Doc => ({ map: 'zh.tournament-desert', spawnMapObjects: true, players: [{ id: 'a', faction: 'zh.FactionAmerica', start: 1 }, { id: 'b', faction: 'zh.FactionChina', start: 2 }] });
  const withSkirmish = (f: (d: Doc) => void = () => {}): Doc => mutated((d) => {
    d.map = { stockMap: 'zh.tournament-desert' };
    delete d.objects;
    d.commands = [{ tick: 1, player: 'a', type: 'build', objects: ['a.unit1'], template: 'zh.AmericaPowerPlant', pos: [10, 10] }, { tick: 2, player: 'a', type: 'sell', objects: ['a.start'] }];
    d.expect = [{ check: 'object', ref: 'a.start', field: 'health', min: 1 }, { check: 'money', player: 'a', is: 10000, atTick: 1 }];
    d.skirmish = skirmish();
    f(d);
  });

  it('replaces the objects list, and names the start building and units `<player>.start` and `<player>.unitN`', () => {
    expect(errorsOf(withSkirmish())).toEqual([]);
    expect(validateScenario(withSkirmish()).value?.objects).toEqual([]);
  });

  it.each([
    ['a map other than the scenario\'s stock map', (d: Doc) => { d.skirmish.map = 'zh.other'; }, 'skirmish.map: must equal the scenario\'s map.stockMap (skirmish runs on real maps only)'],
    ['a non-boolean spawnMapObjects', (d: Doc) => { d.skirmish.spawnMapObjects = 1; }, 'skirmish.spawnMapObjects: expected a boolean'],
    ['no players', (d: Doc) => { d.skirmish.players = []; }, 'skirmish.players: expected a non-empty array'],
    ['an unknown player', (d: Doc) => { d.skirmish.players[1].id = 'z'; }, 'skirmish.players[1].id: unknown player "z"'],
    ['a duplicate player', (d: Doc) => { d.skirmish.players[1].id = 'a'; }, 'skirmish.players[1].id: duplicate player "a"'],
    ['a start position of 0', (d: Doc) => { d.skirmish.players[0].start = 0; }, 'skirmish.players[0].start: expected a start position number >= 1'],
    ['a taken start position', (d: Doc) => { d.skirmish.players[1].start = 1; }, 'skirmish.players[1].start: start position 1 is taken'],
  ])('rejects %s', (_name, f, message) => {
    expect(errorsOf(withSkirmish(f))).toContain(message); // other errors may follow: refs of a removed player stop resolving
  });

  it('without a skirmish block the objects list is still required', () => {
    expect(errorsOf(mutated((d) => { delete d.objects; }))).toContain('objects: expected an array');
  });

  it('a ref of another player\'s start is not a ref of a player without a skirmish entry', () => {
    expect(errorsOf(withSkirmish((d) => { d.commands[1].objects = ['zz.start']; }))).toEqual(['commands[1].objects[0]: unknown ref "zz.start"']);
  });
});
