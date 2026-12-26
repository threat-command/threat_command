// The scenario runner at gen.scenario/2 (Milestone 6 phase 0): AI players and controllers, the roster, `run.controllers`, command sources, `#id` refs,
// controller hashes, command-replay equivalence, and a passing and a failing case for each new check kind (the M4 rule: every check kind has one).
import { describe, expect, it } from 'vitest';
import type { ScenarioCheck, ScenarioV2 } from '@threat-command/packs/sim';
import type { Controller, ControllerFactory, EnginePartsProvider, SimContent, VictoryService, VisionService, World } from '../../src';
import { compileContent, createVictoryService, createVisionService, logToScenarioCommands, runScenario, scenarioJson, withRecordedHashes } from '../../src';
import { skirmishRuleset, skirmishSimMap } from '../fixtures/skirmish';
import { skirmishParts } from '../fixtures/skirmishEngine';

const content: SimContent = compileContent(skirmishRuleset());

const sc = (over: Partial<ScenarioV2> = {}): ScenarioV2 => ({
  schema: 'gen.scenario/2',
  id: 'fx.runner-v2',
  description: 'runner v2',
  ruleset: { pack: 'fixture:skirmish', schema: '^3' },
  seed: 7,
  map: { simMap: skirmishSimMap() as never },
  players: [
    { id: 'a', faction: 'fx.FactionUsa', money: 3000, enemies: ['b'] },
    { id: 'b', faction: 'fx.FactionTest', money: 0, ai: { difficulty: 'normal' } },
  ],
  objects: [
    { ref: 'acc', template: 'fx.CommandCenter', owner: 'a', pos: [150, 150] },
    { ref: 'abar', template: 'fx.Barracks', owner: 'a', pos: [250, 150] },
    { ref: 'bcc', template: 'fx.CommandCenter', owner: 'b', pos: [1050, 1050] },
    { ref: 'bbar', template: 'fx.Barracks', owner: 'b', pos: [950, 1050] },
  ],
  commands: [],
  run: { maxTicks: 40 },
  ...over,
});

interface Hooks {
  vision?: (world: () => World) => Partial<VisionService>;
  victory?: (world: () => World) => Partial<VictoryService>;
  controllers?: ControllerFactory | null;
  onTick?: (tick: number, world: World) => void;
}

/** The skirmish parts with scripted vision, victory or controllers. */
function parts(h: Hooks = {}): EnginePartsProvider {
  return (map, c) => {
    const base = skirmishParts(map, c);
    let world: World | null = null;
    const get = (): World => world as World;
    const stub = createVisionService({ map, gameData: c.gameData });
    const stubVictory = createVictoryService({ players: [] });
    return {
      ...base,
      services: {
        ...base.services,
        ...(h.vision === undefined ? {} : { vision: { ...stub, ...h.vision(get) } }),
        ...(h.victory === undefined ? {} : { victory: { ...stubVictory, ...h.victory(get) } }),
      },
      bind(w) {
        world = w;
        base.bind?.(w);
      },
      ...(h.controllers === undefined ? {} : h.controllers === null ? { controllers: undefined } : { controllers: h.controllers }),
    };
  };
}
const run = (s: ScenarioV2, h: Hooks = {}, o: Partial<Parameters<typeof runScenario>[1]> = {}) =>
  runScenario(s, { content, parts: parts(h), ...(h.onTick === undefined ? {} : { onTick: (t, w) => h.onTick?.(t, w) }), ...o });
const failing = (check: ScenarioCheck, h: Hooks = {}, over: Partial<ScenarioV2> = {}): string => {
  const r = run(sc({ ...over, expect: [check] }), h);
  expect(r.ok, JSON.stringify(r.checks)).toBe(false);
  return (r.checks[0] as { detail: string }).detail;
};
const passing = (check: ScenarioCheck, h: Hooks = {}, over: Partial<ScenarioV2> = {}): void => {
  const r = run(sc({ ...over, expect: [check] }), h);
  expect(r.ok, JSON.stringify(r.checks)).toBe(true);
};

/** A controller that emits a flag on and off. */
const flagger: ControllerFactory = (player) => ({
  player,
  update(ctx) {
    if (ctx.tick === 5) ctx.emit({ type: 'aiFlag', player, name: '_LAUNCH_ATTACK', value: true });
    if (ctx.tick === 9) ctx.emit({ type: 'aiFlag', player, name: '_LAUNCH_ATTACK', value: false });
    if (ctx.tick === 7) ctx.emit({ type: 'aiCounter', player, name: '_ESCALATION', value: 4 });
  },
  writeHash: () => undefined,
});

describe('AI players and controllers', () => {
  it('a player with `ai` is a computer player with that difficulty and gets the controller of the engine parts', () => {
    let seen: { type: string; difficulty: string | null } | null = null;
    const r = run(sc(), { onTick: (t, w) => { if (t === 1) seen = { type: w.players[2]?.type as string, difficulty: w.players[2]?.difficulty ?? null }; } });
    expect(seen).toEqual({ type: 'computer', difficulty: 'normal' });
    expect(r.eventCounts.aiCounter).toBe(1); // the demo controller's gift
    expect(r.eventCounts.moneyChanged).toBe(1);
  });

  it('run.controllers "off" (and the run option) builds none; "live" is the default', () => {
    expect(run(sc({ run: { maxTicks: 40, controllers: 'off' } })).eventCounts.aiCounter).toBeUndefined();
    expect(run(sc(), {}, { controllers: 'off' }).eventCounts.aiCounter).toBeUndefined();
    expect(run(sc({ run: { maxTicks: 40, controllers: 'off' } }), {}, { controllers: 'live' }).eventCounts.aiCounter).toBe(1);
  });

  it('an AI player without any controller factory is an error that names the player', () => {
    const noFactory: EnginePartsProvider = (map, c) => {
      const { controllers: _unused, ...rest } = skirmishParts(map, c);
      void _unused;
      return rest;
    };
    expect(() => runScenario(sc(), { content, parts: noFactory })).toThrow(/player "b" is an AI player but the engine parts provide no controller factory/);
  });

  it('a factory that answers null leaves the player without a controller', () => {
    const r = run(sc(), { controllers: () => null });
    expect(r.eventCounts.aiCounter).toBeUndefined();
  });
});

describe('the roster', () => {
  // a war factory for player a, so `fx.Tank` is a real button there (and outside the roster below), not a missing one
  const withFactory = { objects: [...sc().objects, { ref: 'awf', template: 'fx.WarFactory', owner: 'a', pos: [350, 150] as [number, number] }] };
  const trainTank = { tick: 3, player: 'a', type: 'train', objects: ['awf'], template: 'fx.Tank' };
  const refused: ScenarioCheck = { check: 'event', type: 'commandRejected', where: { reason: 'notInRoster', commandType: 'train' }, count: 1 };
  const roster = { objects: ['fx.Ranger'], upgrades: [] };

  it('an inline roster refuses the outside unit notInRoster', () => {
    passing(refused, {}, { ...withFactory, roster, commands: [trainTank] });
    // ... and the same train is queued, with no refusal, when there is no roster
    const open = run(sc({ ...withFactory, commands: [trainTank], expect: [{ check: 'event', type: 'commandRejected', count: 0 }, { check: 'event', type: 'productionQueued', where: { ref: 'fx.Tank' }, count: 1 }] }));
    expect(open.ok, JSON.stringify(open.checks)).toBe(true);
  });

  it('a path roster needs RunOptions.rosters, and a missing one is an error naming it', () => {
    const r = run(sc({ ...withFactory, roster: 'content/rosters/fixture.json', commands: [trainTank], expect: [refused] }), {}, { rosters: { 'content/rosters/fixture.json': roster } });
    expect(r.ok, JSON.stringify(r.checks)).toBe(true);
    expect(() => run(sc({ roster: 'content/rosters/none.json' }))).toThrow(/roster "content\/rosters\/none.json" was not provided/);
  });
});

describe('commands: sources, #id refs and the M6 types', () => {
  it('ai.giveMoney is accepted from source "ai" and refused (aiOnly) from a player', () => {
    const r = run(sc({
      run: { maxTicks: 6, controllers: 'off' },
      commands: [
        { tick: 2, player: 'a', type: 'ai.giveMoney', amount: 700, source: 'ai' },
        { tick: 3, player: 'a', type: 'ai.giveMoney', amount: 900 },
      ],
      expect: [
        { check: 'money', player: 'a', is: 3700, atTick: 6 },
        { check: 'event', type: 'commandRejected', where: { reason: 'aiOnly', commandType: 'ai.giveMoney' }, count: 1 },
      ],
    }));
    expect(r.ok, JSON.stringify(r.checks)).toBe(true);
  });

  it('#37 names object 37 (a replayed log), and the M6 command types reach the world (the AI commands are WP-A handlers; the weapon commands are WP-B\'s and refuse a command centre notInCommandSet, so nothing is left refused noHandler)', () => {
    const r = run(sc({
      commands: [
        { tick: 2, player: 'a', type: 'hunt', objects: ['acc'] },
        { tick: 2, player: 'a', type: 'guardArea', objects: ['#1'], area: 'InnerPerimeter1' },
        { tick: 2, player: 'a', type: 'attackArea', objects: ['acc'], area: 'CombatZone' },
        { tick: 2, player: 'a', type: 'followPath', objects: ['acc'], path: 'Center1', asGroup: true },
        { tick: 2, player: 'a', type: 'fireWeapon', objects: ['acc'], slot: 'primary', pos: [5, 5] },
        { tick: 2, player: 'a', type: 'switchWeapon', objects: ['acc'], slot: 'secondary' },
        { tick: 2, player: 'a', type: 'setAttackPriority', objects: ['acc'], set: null },
        { tick: 2, player: 'a', type: 'debug.reveal', toPlayer: 'b' },
      ],
      expect: [
        { check: 'event', type: 'commandRejected', where: { reason: 'noHandler' }, count: 0 },
        { check: 'event', type: 'commandRejected', where: { reason: 'notInCommandSet' }, count: 2 },
      ],
    }));
    expect(r.ok, JSON.stringify(r.checks)).toBe(true);
  });
});

describe('replay fidelity of AI team orders and silent commands', () => {
  it('a hunt or attackArea with commonTarget keeps it through the scenario form (a replayed AI team order names its common target)', () => {
    const logs: ReturnType<World['commandLog']>[] = [];
    run(sc({
      commands: [
        { tick: 2, player: 'a', type: 'hunt', objects: ['acc'], commonTarget: true },
        { tick: 2, player: 'a', type: 'attackArea', objects: ['acc'], area: 'CombatZone', commonTarget: true },
        { tick: 2, player: 'a', type: 'hunt', objects: ['acc'] },
      ],
    }), { onTick: (t, w) => { if (t === 5) logs.push(w.commandLog()); } });
    const byType = (type: string) => (logs[0] ?? []).filter((l) => l.command.type === type).map((l) => (l.command as { commonTarget?: boolean }).commonTarget);
    expect(byType('hunt')).toEqual([true, undefined]);
    expect(byType('attackArea')).toEqual([true]);
  });

  it('a silent command runs but is not logged; a plain one is', async () => {
    const { createCommandQueue } = await import('../../src/core/commands');
    const q = createCommandQueue();
    const cmd = { type: 'stop', player: 1, objects: [1] } as never;
    q.push(cmd, 0, 'ai', true);
    q.push(cmd, 0, 'ai');
    expect(q.drain(1)).toHaveLength(2);
    expect(q.log()).toHaveLength(1);
  });
});

describe('controller hashes', () => {
  it('are sampled with the world hashes, recorded by withRecordedHashes, verified on the next run, and a tampered one names the tick', () => {
    const base = sc({ run: { maxTicks: 120 } });
    const first = run(base);
    expect(first.controllerHashes).toHaveLength(first.hashes.values.length);
    expect(first.controllerHashes.some((h) => h !== '00000000')).toBe(true);
    const recorded = withRecordedHashes(base, first);
    expect(recorded.hashes?.controllers).toEqual(first.controllerHashes);
    expect(run(recorded).hashCheck).toMatchObject({ ok: true });
    const tampered = structuredClone(recorded);
    (tampered.hashes as unknown as { controllers: string[] }).controllers[1] = 'deadbeef';
    const bad = run(tampered).hashCheck;
    expect(bad?.ok).toBe(false);
    expect(bad?.detail).toMatch(/controller hash at tick 60 is/);
  });

  it('a scenario without controllers has all-zero controller hashes and records none', () => {
    const noAi = sc({ players: [{ id: 'a', faction: 'fx.FactionUsa' }, { id: 'b', faction: 'fx.FactionTest' }], objects: [] });
    const r = run(noAi);
    expect(r.controllerHashes.every((h) => h === '00000000')).toBe(true);
    expect(withRecordedHashes(noAi, r).hashes).not.toHaveProperty('controllers');
  });

  it('are deterministic: the same scenario twice gives the same world and controller hashes', () => {
    const a = run(sc({ run: { maxTicks: 90 } }));
    const b = run(sc({ run: { maxTicks: 90 } }));
    expect(b.hashes).toEqual(a.hashes);
    expect(b.controllerHashes).toEqual(a.controllerHashes);
    expect(b.finalHash).toBe(a.finalHash);
  });
});

describe('command-replay equivalence (plan 5.1; mutation 2 folds the controller hash into the world hash and breaks it)', () => {
  it('the command log of a game with a controller, replayed with the controllers off, gives the same world hashes', () => {
    const live = sc({ run: { maxTicks: 240 }, commands: [{ tick: 20, player: 'a', type: 'stop', objects: ['acc'] }] });
    let log: ReturnType<World['commandLog']> = [];
    const first = run(live, { onTick: (t, w) => { if (t === 240) log = w.commandLog(); } });
    expect(log.filter((e) => e.source === 'ai').length).toBeGreaterThanOrEqual(2); // the gift and at least one train
    expect(log.filter((e) => e.source === 'player').length).toBe(1);
    const replayCommands = logToScenarioCommands(log, (i) => (i === 1 ? 'a' : 'b'));
    expect(replayCommands.filter((c) => c.source === 'ai').length).toBe(log.filter((e) => e.source === 'ai').length);
    const replay = run(sc({ run: { maxTicks: 240, controllers: 'off' }, commands: replayCommands }));
    expect(replay.eventCounts.aiCounter).toBeUndefined(); // no controller ran
    expect(replay.hashes.values).toEqual(first.hashes.values);
    expect(replay.finalHash).toBe(first.finalHash);
    expect(replay.controllerHashes.every((h) => h === replay.controllerHashes[0])).toBe(true);
    expect(first.controllerHashes.some((h) => h !== replay.controllerHashes[0])).toBe(true);
  });

  it('a replay scenario round trips through its JSON', () => {
    const json = scenarioJson(sc({ run: { maxTicks: 4, controllers: 'off' }, commands: [{ tick: 2, player: 'b', type: 'ai.giveMoney', amount: 5, source: 'ai' }] }));
    expect(JSON.parse(json).run.controllers).toBe('off');
    expect(JSON.parse(json).commands[0].source).toBe('ai');
  });
});

describe('logToScenarioCommands', () => {
  it('writes objects as #id, positions as pairs, a build yaw as exact radians and players by id', () => {
    const cmds = logToScenarioCommands([
      { tick: 3, command: { type: 'build', player: 1, objects: [7], template: 'fx.PowerPlant', pos: { x: 10, y: 20 }, yaw: 0.1234567890123 }, source: 'player' },
      { tick: 4, command: { type: 'attackObject', player: 2, objects: [8, 9], target: 7 }, source: 'ai' },
      { tick: 5, command: { type: 'setRally', player: 1, objects: [7], to: null }, source: 'player' },
      { tick: 6, command: { type: 'debug.giveMoney', player: 1, to: 2, amount: 50 }, source: 'player' },
      { tick: 7, command: { type: 'ai.teleport', player: 2, objects: [8], to: { x: 1, y: 2 } }, source: 'ai' },
    ], (i) => `p${i}`);
    expect(cmds).toEqual([
      { tick: 3, player: 'p1', type: 'build', objects: ['#7'], template: 'fx.PowerPlant', pos: [10, 20], yawRad: 0.1234567890123 },
      { tick: 4, player: 'p2', type: 'attackObject', objects: ['#8', '#9'], target: '#7', source: 'ai' },
      { tick: 5, player: 'p1', type: 'setRally', objects: ['#7'], to: null },
      { tick: 6, player: 'p1', type: 'debug.giveMoney', toPlayer: 'p2', amount: 50 },
      { tick: 7, player: 'p2', type: 'ai.teleport', objects: ['#8'], to: [1, 2], source: 'ai' },
    ]);
    expect(() => logToScenarioCommands([{ tick: 1, command: { type: 'debug.spawn', player: 1, template: 'x', owner: 1, pos: { x: 0, y: 0, z: 0 }, yaw: 0 }, source: 'player' }], String)).toThrow(/no scenario form/);
    // a patrol loop and a queued move: the points are written as [x, y] pairs (the form the runner reads back), the queue flag as it is
    expect(logToScenarioCommands([
      { tick: 8, command: { type: 'patrol', player: 1, objects: [7], points: [{ x: 3, y: 4 }, { x: 5, y: 6 }] }, source: 'player' },
      { tick: 9, command: { type: 'move', player: 1, objects: [7], to: { x: 8, y: 9 }, queue: true }, source: 'player' },
    ], (i) => `p${i}`)).toEqual([
      { tick: 8, player: 'p1', type: 'patrol', objects: ['#7'], points: [[3, 4], [5, 6]] },
      { tick: 9, player: 'p1', type: 'move', objects: ['#7'], to: [8, 9], queue: true },
    ]);
  });
});

describe('check: event in a tick range', () => {
  // the AI gifts player b at tick 2 (the aiEvent cases below), so the range decides: inside it the count is 1, outside it 0
  const gift = (extra: Record<string, number>): ScenarioCheck => ({ check: 'event', type: 'aiCounter', where: { name: '_GIFT' }, ...extra }) as ScenarioCheck;
  it('counts the events inside minTick..maxTick only', () => {
    passing(gift({ min: 1, minTick: 2, maxTick: 2 }));
    passing(gift({ count: 0, minTick: 3 }));
    passing(gift({ count: 0, maxTick: 1 }));
    expect(failing(gift({ count: 0, minTick: 2, maxTick: 2 }))).toContain('in ticks 2..2');
    failing(gift({ min: 1, minTick: 3 }));
  });
  it('works without where', () => {
    passing({ check: 'event', type: 'aiCounter', min: 1, minTick: 60, maxTick: 120 } as ScenarioCheck, {}, { run: { maxTicks: 120 } });
    failing({ check: 'event', type: 'aiCounter', count: 0, minTick: 60, maxTick: 120 } as ScenarioCheck, {}, { run: { maxTicks: 120 } });
  });
});

describe('check: aiEvent', () => {
  const gift: ScenarioCheck = { check: 'aiEvent', player: 'b', type: 'aiCounter', where: { name: '_GIFT' }, minTick: 2, maxTick: 2 };
  it('passes on the nth matching event inside the tick window', () => {
    passing(gift);
    passing({ check: 'aiEvent', player: 'b', type: 'aiCounter', where: { name: '_QUEUED' }, nth: 1, minTick: 60, maxTick: 60 }, {}, { run: { maxTicks: 70 } });
  });
  it('fails outside the window, for the wrong player, for a missing nth, and says which', () => {
    expect(failing({ ...gift, maxTick: 1 })).toMatch(/b aiCounter .* #1 at tick 2, expected 2\.\.1/);
    expect(failing({ ...gift, player: 'a' })).toMatch(/only 0 such events/);
    expect(failing({ ...gift, nth: 2 })).toMatch(/only 1 such events/);
  });
});

describe('check: aiState', () => {
  it('reads a counter and a flag as they were after the tick (absent = 0 / false)', () => {
    const h = { controllers: flagger };
    passing({ check: 'aiState', player: 'b', counter: '_ESCALATION', is: 0, atTick: 6 }, h);
    passing({ check: 'aiState', player: 'b', counter: '_ESCALATION', min: 4, max: 4, atTick: 7 }, h);
    passing({ check: 'aiState', player: 'b', flag: '_LAUNCH_ATTACK', is: false, atTick: 4 }, h);
    passing({ check: 'aiState', player: 'b', flag: '_LAUNCH_ATTACK', is: true, atTick: 8 }, h);
    passing({ check: 'aiState', player: 'b', flag: '_LAUNCH_ATTACK', is: false, atTick: 9 }, h);
  });
  it('fails with the measured value', () => {
    const h = { controllers: flagger };
    expect(failing({ check: 'aiState', player: 'b', counter: '_ESCALATION', is: 4, atTick: 6 }, h)).toMatch(/b _ESCALATION 0 at tick 6, expected 4/);
    expect(failing({ check: 'aiState', player: 'b', flag: '_LAUNCH_ATTACK', is: true, atTick: 4 }, h)).toMatch(/b _LAUNCH_ATTACK false at tick 4, expected true/);
    expect(failing({ check: 'aiState', player: 'b', flag: '_LAUNCH_ATTACK', is: true, atTick: 9 }, h)).toMatch(/false at tick 9/);
  });
});

describe('check: victory', () => {
  const over: Hooks = {
    victory: (world) => ({
      step: () => {
        if (world().tick === 25) {
          world().emit({ type: 'playerDefeated', player: 2 });
          world().emit({ type: 'gameOver', winners: [1] });
        }
      },
    }),
  };
  it('passes on the winners and the defeated of the gameOver and playerDefeated events, inside the tick window', () => {
    passing({ check: 'victory', winners: ['a'], defeated: ['b'], minTick: 25, maxTick: 25 }, over);
    passing({ check: 'victory', defeated: [] });
  });
  it('fails for other winners, the wrong tick, a missing gameOver and a missing defeat', () => {
    expect(failing({ check: 'victory', winners: ['b'] }, over)).toMatch(/gameOver at tick 25 with winners \[a\], expected \[b\]/);
    expect(failing({ check: 'victory', winners: ['a'], maxTick: 24 }, over)).toMatch(/within 0\.\.24/);
    expect(failing({ check: 'victory', winners: ['a'] })).toMatch(/no gameOver event/);
    expect(failing({ check: 'victory', defeated: ['b'] })).toMatch(/defeated \[\], expected \[b\]/);
    expect(failing({ check: 'victory', defeated: [] }, over)).toMatch(/defeated \[b@25\], expected \[\]/);
  });
});

describe('checks: sight and cell', () => {
  const dark: Hooks = {
    vision: (world) => ({
      sightOf: (p, o) => (world().tick < 30 && o.owner !== p ? 'hidden' : 'visible'),
      cell: (_p, cx) => (world().tick < 30 && cx === 0 ? 'shrouded' : world().tick < 60 && cx === 0 ? 'fogged' : 'clear'),
    }),
  };
  it('sight reads the viewer\'s ObjectSight of a ref at a tick', () => {
    passing({ check: 'sight', viewer: 'a', ref: 'bcc', is: 'hidden', atTick: 10 }, dark);
    passing({ check: 'sight', viewer: 'a', ref: 'bcc', is: 'visible', atTick: 35 }, dark);
    passing({ check: 'sight', viewer: 'a', ref: 'acc', is: 'visible', atTick: 10 }, dark);
    expect(failing({ check: 'sight', viewer: 'a', ref: 'bcc', is: 'visible', atTick: 10 }, dark)).toMatch(/a sees bcc as hidden at tick 10, expected visible/);
    expect(failing({ check: 'sight', viewer: 'a', ref: 'bcc', is: 'fogged', atTick: 35 }, dark)).toMatch(/as visible/);
  });
  it('cell reads the viewer\'s shroud of the partition cell holding a position at a tick', () => {
    passing({ check: 'cell', viewer: 'a', pos: [10, 10], is: 'shrouded', atTick: 10 }, dark);
    passing({ check: 'cell', viewer: 'a', pos: [10, 10], is: 'fogged', atTick: 40 }, dark);
    passing({ check: 'cell', viewer: 'a', pos: [10, 10], is: 'clear', atTick: 65 }, dark, { run: { maxTicks: 70 } });
    passing({ check: 'cell', viewer: 'a', pos: [100, 10], is: 'clear', atTick: 10 }, dark); // x = 100 is cell 2 of 40
    expect(failing({ check: 'cell', viewer: 'a', pos: [10, 10], is: 'clear', atTick: 10 }, dark)).toMatch(/cell at \(10, 10\) is shrouded at tick 10, expected clear/);
  });
});

describe('check: order', () => {
  it('passes when the events occur in that order and fails when they do not or one is missing', () => {
    const second = { event: 'productionQueued' };
    const run2 = { run: { maxTicks: 70 } };
    passing({ check: 'order', events: [{ event: 'moneyChanged', where: { reason: 'ai' } }, second] }, {}, run2);
    expect(failing({ check: 'order', events: [second, { event: 'moneyChanged', where: { reason: 'ai' } }] }, {}, run2)).toMatch(/no moneyChanged event after productionQueued \(tick 60\)/);
    expect(failing({ check: 'order', events: [{ event: 'moneyChanged' }, { event: 'gameOver' }] }, {}, run2)).toMatch(/no gameOver event after moneyChanged/);
    expect(failing({ check: 'order', events: [{ event: 'gameOver' }, { event: 'moneyChanged' }] }, {}, run2)).toMatch(/^no gameOver event; expected gameOver then moneyChanged/);
  });
});

describe('purity and guards', () => {
  it('runs the same with the controller\'s view behind the throwing proxy', () => {
    const plain = run(sc({ run: { maxTicks: 130 } }));
    const guarded = run(sc({ run: { maxTicks: 130 } }), {}, { guardControllers: true });
    expect(guarded.hashes.values).toEqual(plain.hashes.values);
    expect(guarded.controllerHashes).toEqual(plain.controllerHashes);
  });

  it('a controller that writes the world through its view is stopped', () => {
    const cheat: ControllerFactory = (player): Controller => ({
      player,
      update(ctx) { (ctx.world.players[player] as { money: number }).money += 1000; },
      writeHash: () => undefined,
    });
    expect(() => run(sc(), { controllers: cheat }, { guardControllers: true })).toThrow(/controller wrote to the world: world.players.2.money/);
  });
});
