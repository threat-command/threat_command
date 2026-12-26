// The scenario runner at gen.scenario/1 (Milestone 5 phase 0): the player/object fields, every command mapping, `train.as`
// naming, the skirmish call, and a failing case for each new check kind (the M4 rule: every check kind has one).
import { describe, expect, it } from 'vitest';
import type { ScenarioCheck, ScenarioV1 } from '@threat-command/packs/sim';
import type { Command, EnginePartsProvider, ObjectId, World } from '../../src';
import { compileContent, flat, realParts, runScenario } from '../../src';
import { baseRuleset } from '../fixtures/base';

const content = compileContent(baseRuleset());

/** realParts plus a recorder: every M5 command lands in `commands`, and `train` produces a unit (so `train.as` has something to name). */
function recording(commands: { tick: number; command: Command }[], produce = true): EnginePartsProvider {
  return (map, c) => {
    const parts = realParts(map, c);
    return {
      ...parts,
      bind(world: World) {
        parts.bind?.(world);
        for (const type of ['build', 'resumeBuild', 'repair', 'upgrade', 'cancel', 'cancelBuild', 'sell', 'setRally', 'dock', 'enter', 'evacuate', 'exit', 'toggleOvercharge'] as const) {
          world.registerCommandHandler(type, (w, cmd) => void commands.push({ tick: w.tick, command: cmd }));
        }
        world.registerCommandHandler('train', (w, cmd) => {
          commands.push({ tick: w.tick, command: cmd });
          if (produce && cmd.type === 'train') {
            const producer = w.get(cmd.objects[0]);
            const unit = w.create(cmd.template, cmd.player, { x: (producer?.pos.x ?? 0) + 50, y: producer?.pos.y ?? 0, z: 0 }, 0);
            w.emit({ type: 'unitProduced', producer: cmd.objects[0], id: unit.id, template: cmd.template });
          }
        });
      },
    };
  };
}

const sc = (over: Partial<ScenarioV1>): ScenarioV1 => ({
  schema: 'gen.scenario/1',
  id: 'fx.runner-v1',
  description: 'runner v1 fixture',
  ruleset: { pack: 'fixture:base', schema: '^2' },
  seed: 3,
  map: { synthetic: { kind: 'flat', cells: [100, 100], height: 0 } },
  players: [{ id: 'a', faction: 'fx.FactionUsa', money: 500, enemies: ['b'] }, { id: 'b', faction: 'fx.FactionChina', enemies: ['a'] }],
  objects: [],
  commands: [],
  run: { maxTicks: 20 },
  ...over,
});
const run = (s: ScenarioV1, parts: EnginePartsProvider = realParts) => runScenario(s, { content, parts });

describe('player and object fields', () => {
  it('starts the players with their money, type, sciences, rank and upgrades', () => {
    let world: World | undefined;
    const parts: EnginePartsProvider = (map, c) => {
      const p = realParts(map, c);
      return { ...p, bind: (w) => { p.bind?.(w); world = w; } };
    };
    run(sc({ players: [{ id: 'a', faction: 'f', money: 1234, type: 'computer', sciences: ['x.S'], rank: 3, upgrades: ['x.U'] }, { id: 'b', faction: 'g' }] }), parts);
    expect(world?.players[1]).toMatchObject({ money: 1234, type: 'computer', rankLevel: 3, skillPoints: 1500 });
    expect(world?.players[1]?.sciences.has('x.S')).toBe(true);
    expect(world?.players[1]?.upgrades.has('x.U')).toBe(true);
    expect(world?.players[2]).toMatchObject({ money: 0, type: 'human', rankLevel: 1 });
  });

  it('places an object under construction at its percent, builder-less, and completes it on debug.complete', () => {
    const r = run(sc({
      objects: [{ ref: 'site', template: 'fx.PowerPlant', owner: 'a', pos: [100, 100], complete: false, constructionPercent: 40 }],
      commands: [{ tick: 5, player: 'a', type: 'debug.complete', objects: ['site'] }],
      expect: [
        { check: 'object', ref: 'site', field: 'constructionPercent', is: 40, atTick: 4 },
        { check: 'object', ref: 'site', field: 'constructionPercent', is: -1, atTick: 5 },
        { check: 'player', player: 'a', field: 'energyProduction', is: 0, atTick: 4 },
        { check: 'player', player: 'a', field: 'energyProduction', is: 5, atTick: 5 },
      ],
    }));
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
  });

  it('gives object upgrades after the object exists, and refuses `boxes` on an object that holds none', () => {
    const r = run(sc({ objects: [{ ref: 'cc', template: 'fx.CommandCenter', owner: 'a', pos: [100, 100], upgrades: ['fx.UpgradeRadar'] }] }));
    expect(r.ok).toBe(true);
    expect(() => run(sc({ objects: [{ ref: 'cc', template: 'fx.CommandCenter', owner: 'a', pos: [100, 100], boxes: 3 }] }))).toThrow(/has `boxes` but is neither a supply truck nor a warehouse/);
  });
});

describe('commands', () => {
  it('maps every M5 command type to the sim command, with refs resolved to ids, yaw to radians, `count`, `to: null` and the debug receiver', () => {
    const log: { tick: number; command: Command }[] = [];
    const ids = ['cc', 'dozer', 'wf', 'site', 'tank'];
    const objects = ids.map((ref, i) => ({ ref, template: ['fx.CommandCenter', 'fx.Dozer', 'fx.WarFactory', 'fx.PowerPlant', 'fx.Tank'][i] as string, owner: 'a', pos: [100 + 50 * i, 100] as [number, number] }));
    const at = (tick: number, c: Record<string, unknown>) => ({ tick, player: 'a', ...c }) as ScenarioV1['commands'][number];
    run(sc({
      objects,
      commands: [
        at(1, { type: 'build', objects: ['dozer'], template: 'fx.Barracks', pos: [300, 300], yawDeg: 90 }),
        at(2, { type: 'resumeBuild', objects: ['dozer'], target: 'site' }),
        at(2, { type: 'repair', objects: ['dozer'], target: 'cc' }),
        at(3, { type: 'train', objects: ['wf'], template: 'fx.Tank', count: 3 }),
        at(3, { type: 'train', objects: ['wf'], template: 'fx.Tank' }),
        at(4, { type: 'upgrade', objects: ['cc'], upgrade: 'fx.UpgradeRadar' }),
        at(4, { type: 'cancel', objects: ['wf'], entry: 2 }),
        at(5, { type: 'cancelBuild', objects: ['site'] }),
        at(5, { type: 'sell', objects: ['cc'] }),
        at(6, { type: 'setRally', objects: ['wf'], to: [220, 105] }),
        at(6, { type: 'setRally', objects: ['cc'], to: null }),
        at(7, { type: 'dock', objects: ['dozer'], target: 'cc' }),
        at(7, { type: 'enter', objects: ['tank'], target: 'wf' }),
        at(8, { type: 'evacuate', objects: ['wf'] }),
        at(8, { type: 'exit', objects: ['wf'], passenger: 'tank' }),
        at(9, { type: 'toggleOvercharge', objects: ['site'] }),
        at(10, { type: 'debug.giveMoney', amount: 700, toPlayer: 'b' }),
        at(10, { type: 'debug.addSkillPoints', amount: 100 }),
      ],
    }), recording(log, false));
    const [cc, dozer, wf, site, tank] = ids.map((_, i) => i + 1) as [ObjectId, ObjectId, ObjectId, ObjectId, ObjectId];
    expect(log.map((l) => [l.tick, l.command])).toEqual([
      [1, { type: 'build', player: 1, objects: [dozer], template: 'fx.Barracks', pos: { x: 300, y: 300 }, yaw: Math.PI / 2 }],
      [2, { type: 'resumeBuild', player: 1, objects: [dozer], target: site }],
      [2, { type: 'repair', player: 1, objects: [dozer], target: cc }],
      [3, { type: 'train', player: 1, objects: [wf], template: 'fx.Tank', count: 3 }],
      [3, { type: 'train', player: 1, objects: [wf], template: 'fx.Tank' }],
      [4, { type: 'upgrade', player: 1, objects: [cc], upgrade: 'fx.UpgradeRadar' }],
      [4, { type: 'cancel', player: 1, objects: [wf], entry: 2 }],
      [5, { type: 'cancelBuild', player: 1, objects: [site] }],
      [5, { type: 'sell', player: 1, objects: [cc] }],
      [6, { type: 'setRally', player: 1, objects: [wf], to: { x: 220, y: 105 } }],
      [6, { type: 'setRally', player: 1, objects: [cc], to: null }],
      [7, { type: 'dock', player: 1, objects: [dozer], target: cc }],
      [7, { type: 'enter', player: 1, objects: [tank], target: wf }],
      [8, { type: 'evacuate', player: 1, objects: [wf] }],
      [8, { type: 'exit', player: 1, objects: [wf], passenger: tank }],
      [9, { type: 'toggleOvercharge', player: 1, objects: [site] }],
    ]);
  });

  it('applies the debug money and skill point commands to the named player', () => {
    const r = run(sc({
      commands: [{ tick: 2, player: 'a', type: 'debug.giveMoney', amount: 700, toPlayer: 'b' }, { tick: 3, player: 'a', type: 'debug.giveMoney', amount: 50 }, { tick: 4, player: 'a', type: 'debug.addSkillPoints', amount: 800 }],
      expect: [
        { check: 'money', player: 'b', is: 700, atTick: 2 },
        { check: 'money', player: 'a', is: 500, atTick: 2 },
        { check: 'money', player: 'a', is: 550, atTick: 3 },
        { check: 'player', player: 'a', field: 'rank', is: 2 },
        { check: 'player', player: 'a', field: 'skillPoints', is: 800 },
      ],
    }));
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
  });

  it('names the units a `train` command produced: `as`, then `as2`, `as3` ..., usable by later commands and checks', () => {
    const log: { tick: number; command: Command }[] = [];
    const r = run(sc({
      objects: [{ ref: 'wf', template: 'fx.WarFactory', owner: 'a', pos: [100, 100] }],
      commands: [
        { tick: 2, player: 'a', type: 'train', objects: ['wf'], template: 'fx.Tank', as: 'tank' },
        { tick: 3, player: 'a', type: 'train', objects: ['wf'], template: 'fx.Tank' },
        { tick: 8, player: 'a', type: 'move', objects: ['tank2'], to: [300, 300] },
      ],
      run: { maxTicks: 60 },
      expect: [
        { check: 'event', type: 'unitProduced', where: { producer: 'wf', template: 'fx.Tank' }, count: 2 },
        { check: 'event', type: 'unitProduced', where: { producer: 'wf', id: 'tank2' }, count: 1 },
        { check: 'templateCount', owner: 'a', template: 'fx.Tank', min: 2, max: 2 },
        { check: 'position', ref: 'tank2', near: [300, 300], within: 200 }, // it started 250 away and was ordered to move at tick 8
        { check: 'position', ref: 'tank', near: [300, 300], within: 260 },
        { check: 'position', ref: 'tank', near: [150, 100], within: 0.5 },
      ],
    }), recording(log));
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
  });

  it('a command naming a ref that does not exist yet fails loudly, with the tick', () => {
    expect(() => run(sc({ commands: [{ tick: 4, player: 'a', type: 'move', objects: ['tank'], to: [1, 1] }].map((c) => c as ScenarioV1['commands'][number]) }))).toThrow(/move command at tick 4 names "tank", which does not exist yet/);
  });
});

describe('the skirmish block', () => {
  it('calls the skirmish setup, so a skirmish scenario cannot pass vacuously: a map with no start position is an error', () => {
    const s = sc({
      map: { stockMap: 'zh.tournament-desert' },
      skirmish: { map: 'zh.tournament-desert', spawnMapObjects: false, players: [{ id: 'a', faction: 'fx.FactionUsa', start: 1 }, { id: 'b', faction: 'fx.FactionChina', start: 2 }] },
    });
    expect(() => runScenario(s, { content, parts: realParts, mapBuilder: () => flat(100, 100) })).toThrow(/no start position 1/);
  });

  it('spawns the map objects before the start buildings when asked, and names the start objects', () => {
    let world: World | undefined;
    const parts: EnginePartsProvider = (map, c) => {
      const p = realParts(map, c);
      return { ...p, bind: (w) => { p.bind?.(w); world = w; } };
    };
    const map = { ...flat(100, 100), waypoints: [{ name: 'player1Start', pos: { x: 300, y: 300, z: 0 } }], placements: [{ template: 'fx.SupplyDock', pos: { x: 600, y: 600, z: 0 }, yaw: 0, owner: null }] };
    const s = sc({
      map: { stockMap: 'zh.tournament-desert' },
      skirmish: { map: 'zh.tournament-desert', spawnMapObjects: true, players: [{ id: 'a', faction: 'fx.FactionUsa', start: 1 }] },
      expect: [
        { check: 'templateCount', owner: 'a', template: 'fx.CommandCenter', complete: true, min: 1, max: 1 },
        { check: 'position', ref: 'a.start', near: [300, 300], within: 1 },
        { check: 'alive', ref: 'a.unit1' },
      ],
    });
    const r = runScenario(s, { content, parts, mapBuilder: () => map });
    expect(r.ok).toBe(true);
    expect((world?.objects() ?? []).map((o) => o.template.id)).toEqual(['fx.SupplyDock', 'fx.CommandCenter', 'fx.Dozer']);
    expect(world?.objects().map((o) => o.owner)).toEqual([0, 1, 1]);
  });

  it('the players start with the game data\'s default cash when the scenario names none', () => {
    let money = -1;
    const parts: EnginePartsProvider = (map, c) => {
      const p = realParts(map, c);
      return { ...p, bind: (w) => { p.bind?.(w); money = w.players[1]?.money ?? -1; } };
    };
    const s = sc({ players: [{ id: 'a', faction: 'f' }, { id: 'b', faction: 'g' }], map: { stockMap: 'zh.x' }, skirmish: { map: 'zh.x', spawnMapObjects: false, players: [{ id: 'a', faction: 'f', start: 1 }] } });
    expect(() => runScenario(s, { content, parts, mapBuilder: () => flat(100, 100) })).toThrow();
    expect(money).toBe(10000);
  });
});

describe('every new check kind has a failing case', () => {
  const failing = (check: ScenarioCheck, over: Partial<ScenarioV1> = {}): string => {
    const r = run(sc({
      objects: [{ ref: 'plant', template: 'fx.PowerPlant', owner: 'a', pos: [100, 100] }, { ref: 'site', template: 'fx.Barracks', owner: 'a', pos: [200, 100], complete: false, constructionPercent: 10 }],
      commands: [{ tick: 3, player: 'a', type: 'debug.giveMoney', amount: 250 }],
      expect: [check],
      ...over,
    }));
    expect(r.checks).toHaveLength(1);
    expect(r.ok).toBe(false);
    return r.checks[0]?.detail ?? '';
  };
  const passing = (check: ScenarioCheck): void => {
    const r = run(sc({
      objects: [{ ref: 'plant', template: 'fx.PowerPlant', owner: 'a', pos: [100, 100] }, { ref: 'site', template: 'fx.Barracks', owner: 'a', pos: [200, 100], complete: false, constructionPercent: 10 }],
      commands: [{ tick: 3, player: 'a', type: 'debug.giveMoney', amount: 250 }],
      expect: [check],
    }));
    expect(r.checks.map((c) => `${c.ok ? 'ok' : 'FAIL'} ${c.detail}`)).toEqual([expect.stringMatching(/^ok /)]);
  };

  it('money', () => {
    expect(failing({ check: 'money', player: 'a', is: 500, atTick: 3 })).toBe('a money 750 at tick 3, expected 500');
    expect(failing({ check: 'money', player: 'a', min: 800 })).toBe('a money 750 at tick 20, expected 800..*');
    expect(failing({ check: 'money', player: 'a', max: 700, atTick: 20 })).toContain('expected *..700');
  });
  it('player', () => {
    expect(failing({ check: 'player', player: 'a', field: 'energyProduction', is: 4 })).toBe('a energyProduction 5 at tick 20, expected 4');
    expect(failing({ check: 'player', player: 'a', field: 'brownOut', is: true })).toBe('a brownOut 0 at tick 20, expected true');
    expect(failing({ check: 'player', player: 'a', field: 'rank', min: 2 })).toContain('a rank 1');
    expect(failing({ check: 'player', player: 'a', field: 'radar', is: true })).toContain('a radar 0');
  });
  it('templateCount', () => {
    expect(failing({ check: 'templateCount', owner: 'a', template: 'fx.Barracks', complete: true, min: 1, max: 1 })).toBe('a has 0 complete fx.Barracks at tick 20, expected 1..1');
    expect(failing({ check: 'templateCount', owner: 'a', template: 'fx.Barracks', complete: false, min: 0, max: 0 })).toBe('a has 1 under construction fx.Barracks at tick 20, expected 0..0');
    expect(failing({ check: 'templateCount', owner: 'b', template: 'fx.PowerPlant', min: 1, max: 5 })).toContain('b has 0 fx.PowerPlant');
  });
  it('object', () => {
    expect(failing({ check: 'object', ref: 'site', field: 'constructionPercent', is: -1 })).toBe('site constructionPercent 10 at tick 20, expected -1');
    expect(failing({ check: 'object', ref: 'plant', field: 'disabled', is: true })).toContain('plant disabled 0');
    expect(failing({ check: 'object', ref: 'plant', field: 'contained', is: true })).toContain('plant contained 0');
    expect(failing({ check: 'object', ref: 'plant', field: 'boxes', min: 1 })).toContain('plant boxes 0');
    expect(failing({ check: 'object', ref: 'plant', field: 'health', max: 100 })).toBe('plant health 600 at tick 20, expected *..100');
  });
  it('event with a where filter', () => {
    expect(failing({ check: 'event', type: 'moneyChanged', where: { reason: 'supply' }, min: 1 })).toBe('0 moneyChanged events where {"reason":"supply"}, expected 1..*');
    expect(failing({ check: 'event', type: 'moneyChanged', where: { reason: 'debug', player: 2 }, count: 1 })).toContain('0 moneyChanged events');
    passing({ check: 'event', type: 'moneyChanged', where: { reason: 'debug', player: 1, delta: 250 }, count: 1 });
  });
  it('interval', () => {
    expect(failing({ check: 'interval', from: { event: 'moneyChanged', where: { reason: 'debug' } }, to: { event: 'constructionCompleted' }, min: 0, max: 5 })).toBe('constructionCompleted never followed moneyChanged (tick 3), expected 0..5 ticks between them');
    expect(failing({ check: 'interval', from: { event: 'neverHappens' }, to: { event: 'moneyChanged' }, min: 0, max: 5 })).toBe('no neverHappens event, expected 0..5 ticks between them');
    passing({ check: 'interval', from: { event: 'moneyChanged', where: { reason: 'debug' } }, to: { event: 'moneyChanged', where: { reason: 'debug' } }, min: 0, max: 0 });
  });
});
