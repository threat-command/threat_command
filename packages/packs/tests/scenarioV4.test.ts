// gen.scenario/4 (Milestone 6b phase 0, plan 9.4): object names and `@name` refs, the six new commands and the six new checks. Every earlier document stays valid; a
// document that declares an older schema may not use the additions.
import { describe, expect, it } from 'vitest';
import { SCENARIO_CHECK_KINDS_M6B, SCENARIO_COMMAND_TYPES_M6B, SCENARIO_SCHEMA, SCENARIO_SCHEMA_V4, upgradeScenario, validateScenario } from '../src/simScenario';

type Doc = Record<string, any>;

const base = (schema = 'gen.scenario/4'): Doc => ({
  schema, id: 't', description: '', ruleset: { pack: 'fixture:m6b', schema: '^4' }, seed: 1,
  map: { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } },
  players: [{ id: 'a', faction: 'fx.A' }, { id: 'b', faction: 'fx.B' }],
  objects: [{ ref: 'u', name: 'Hero', template: 'fx.Crusader', owner: 'a', pos: [10, 10] }],
  commands: [],
  run: { maxTicks: 10 },
});

function rejected(d: Doc, path: string, part?: string): void {
  const r = validateScenario(d);
  expect(r.ok, 'expected a rejection').toBe(false);
  const hit = r.errors.find((e) => e.path === path);
  expect(hit, JSON.stringify(r.errors)).toBeDefined();
  if (part !== undefined) expect(hit?.message).toContain(part);
}

const withCommand = (c: Doc): Doc => ({ ...base(), commands: [{ tick: 1, player: 'a', ...c }] });
const withCheck = (c: Doc): Doc => ({ ...base(), expect: [c] });

describe('gen.scenario/4', () => {
  it('is valid, and an earlier schema keeps validating; the GLA milestone moved the schema new files are written with to /5', () => {
    expect(SCENARIO_SCHEMA).toBe('gen.scenario/5');
    expect(SCENARIO_SCHEMA_V4).toBe('gen.scenario/4');
    expect(validateScenario(base()).errors).toEqual([]);
    const v3 = base('gen.scenario/3');
    delete v3.objects[0].name;
    expect(validateScenario(v3).ok).toBe(true);
  });

  it('the names of the new commands and checks are exactly the plan\'s', () => {
    expect([...SCENARIO_COMMAND_TYPES_M6B]).toEqual(['purchaseScience', 'specialPower', 'specialPowerShortcut', 'combatDrop', 'hackInternet', 'battlePlan', 'commandButtonHunt']);
    expect([...SCENARIO_CHECK_KINDS_M6B]).toEqual(['power', 'science', 'rank', 'owner', 'garrison', 'stealth']);
  });

  it('an older document may not use a name, a v4 command or a v4 check', () => {
    rejected(base('gen.scenario/3'), 'objects[0].name');
    const c = withCommand({ type: 'purchaseScience', science: 'fx.S' });
    c.schema = 'gen.scenario/3';
    rejected(c, 'commands[0].type');
    const k = withCheck({ check: 'rank', player: 'a', is: 1 });
    k.schema = 'gen.scenario/3';
    rejected(k, 'expect[0].check');
  });

  it('names must be non-empty strings', () => {
    const d = base();
    d.objects[0].name = '';
    expect(validateScenario(d).ok).toBe(false);
    d.objects[0].name = 3;
    expect(validateScenario(d).ok).toBe(false);
  });

  it('@name refs are valid in v4 commands and checks, and refused in v3', () => {
    expect(validateScenario(withCommand({ type: 'stop', objects: ['@Hero'] })).errors).toEqual([]);
    expect(validateScenario(withCheck({ check: 'owner', ref: '@Hero', is: 'a' })).errors).toEqual([]);
    const v3 = { ...withCommand({ type: 'stop', objects: ['@Hero'] }), schema: 'gen.scenario/3' };
    delete v3.objects[0].name;
    expect(validateScenario(v3).ok).toBe(false);
  });
});

describe('the new commands', () => {
  it('purchaseScience needs a science and names no object', () => {
    expect(validateScenario(withCommand({ type: 'purchaseScience', science: 'fx.S' })).errors).toEqual([]);
    rejected(withCommand({ type: 'purchaseScience' }), 'commands[0].science');
  });

  it('specialPower needs objects and a power, and a target, a position or neither', () => {
    expect(validateScenario(withCommand({ type: 'specialPower', objects: ['u'], power: 'fx.P', pos: [1, 2] })).errors).toEqual([]);
    expect(validateScenario(withCommand({ type: 'specialPower', objects: ['u'], power: 'fx.P', target: 'u' })).errors).toEqual([]);
    expect(validateScenario(withCommand({ type: 'specialPower', objects: ['u'], power: 'fx.P' })).errors).toEqual([]);
    rejected(withCommand({ type: 'specialPower', objects: ['u'] }), 'commands[0].power');
    rejected(withCommand({ type: 'specialPower', objects: ['nobody'], power: 'fx.P' }), 'commands[0].objects[0]');
  });

  it('specialPowerShortcut needs a power and no objects', () => {
    expect(validateScenario(withCommand({ type: 'specialPowerShortcut', power: 'fx.P', pos: [1, 2] })).errors).toEqual([]);
    rejected(withCommand({ type: 'specialPowerShortcut' }), 'commands[0].power');
  });

  it('battlePlan takes one of the three plans', () => {
    for (const plan of ['bombardment', 'holdTheLine', 'searchAndDestroy']) expect(validateScenario(withCommand({ type: 'battlePlan', objects: ['u'], plan })).errors, plan).toEqual([]);
    rejected(withCommand({ type: 'battlePlan', objects: ['u'], plan: 'retreat' }), 'commands[0].plan');
    rejected(withCommand({ type: 'battlePlan', objects: ['u'] }), 'commands[0].plan');
  });

  it('combatDrop and hackInternet take objects', () => {
    expect(validateScenario(withCommand({ type: 'combatDrop', objects: ['u'], pos: [3, 4] })).errors).toEqual([]);
    expect(validateScenario(withCommand({ type: 'hackInternet', objects: ['u'] })).errors).toEqual([]);
    rejected(withCommand({ type: 'hackInternet', objects: [] }), 'commands[0].objects');
  });
});

describe('the new checks', () => {
  it('power takes exactly one of ready, readyAtTick and fired; after only with readyAtTick', () => {
    expect(validateScenario(withCheck({ check: 'power', player: 'a', power: 'fx.P', ready: true, atTick: 5 })).errors).toEqual([]);
    expect(validateScenario(withCheck({ check: 'power', player: 'a', power: 'fx.P', readyAtTick: 7, after: 3 })).errors).toEqual([]);
    expect(validateScenario(withCheck({ check: 'power', player: 'a', power: 'fx.P', fired: 2 })).errors).toEqual([]);
    rejected(withCheck({ check: 'power', player: 'a', power: 'fx.P' }), 'expect[0].ready', 'exactly one');
    rejected(withCheck({ check: 'power', player: 'a', power: 'fx.P', ready: true, fired: 1 }), 'expect[0].ready', 'exactly one');
    rejected(withCheck({ check: 'power', player: 'a', power: 'fx.P', ready: true, after: 3 }), 'expect[0].after');
    rejected(withCheck({ check: 'power', player: 'a', power: 'fx.P', readyAtTick: 7, atTick: 7 }), 'expect[0].atTick');
    rejected(withCheck({ check: 'power', player: 'zzz', power: 'fx.P', ready: true }), 'expect[0].player');
  });

  it('science, rank, owner, garrison and stealth', () => {
    expect(validateScenario(withCheck({ check: 'science', player: 'a', science: 'fx.S', owns: false, atTick: 3 })).errors).toEqual([]);
    expect(validateScenario(withCheck({ check: 'rank', player: 'a', field: 'purchasePoints', min: 1 })).errors).toEqual([]);
    expect(validateScenario(withCheck({ check: 'owner', ref: 'u', is: 'neutral' })).errors).toEqual([]);
    expect(validateScenario(withCheck({ check: 'garrison', ref: 'u', count: 2 })).errors).toEqual([]);
    expect(validateScenario(withCheck({ check: 'stealth', viewer: 'b', ref: 'u', is: 'detected', atTick: 4 })).errors).toEqual([]);
    rejected(withCheck({ check: 'rank', player: 'a', field: 'gold', is: 1 }), 'expect[0].field');
    rejected(withCheck({ check: 'owner', ref: 'u', is: 'nobody' }), 'expect[0].is');
    rejected(withCheck({ check: 'garrison', ref: 'u', count: -1 }), 'expect[0].count');
    rejected(withCheck({ check: 'stealth', viewer: 'b', ref: 'u', is: 'hidden', atTick: 4 }), 'expect[0].is');
  });
});

describe('upgradeScenario', () => {
  it('moves an older document to /5 unchanged otherwise, and the result validates', () => {
    const v3 = base('gen.scenario/3');
    delete v3.objects[0].name;
    const up = upgradeScenario(v3 as never) as Doc;
    expect(up.schema).toBe('gen.scenario/5');
    expect(up.objects).toEqual(v3.objects);
    expect(validateScenario(up).errors).toEqual([]);
  });
});
