// Economy (docs/components/ai-base-building.md "Economy"): supply gatherers (the side's count for the difficulty plus the free one), the dozer queue and replacement,
// factory choice and training, player upgrades. Mutation 12 (no "+1 freebie") is shown in the merge note.

import { describe, expect, it } from 'vitest';
import type { Difficulty, SkirmishAiDef } from '../../src';
import { act, cond, def, harness, script } from './harness';
import type { HarnessOptions } from './harness';

const SUPPLY = 'fx.zAiChinaSupplyCenter';
const listWithSupply: SkirmishAiDef['buildList'] = [
  { template: 'fx.ChinaCommandCenter', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true },
  { template: SUPPLY, pos: { x: -100, y: 0 }, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false },
  { template: 'fx.ChinaPowerPlant', pos: { x: 100, y: 0 }, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false },
];
const BASE: HarnessOptions['objects'] = [
  ['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000], ['fx.ChinaPowerPlant', 2, 1120, 980], ['fx.ChinaPowerPlant', 2, 980, 1120], [SUPPLY, 2, 1100, 1120],
  // EA keeps a supply centre's gatherers only while a supply source that is not ours lies near it (AIPlayer.cpp:285-298): a neutral dock
  ['fx.SupplyDock', 0, 1240, 1120],
];
const trucks = (h: ReturnType<typeof harness>): number => [...h.world.objects()].filter((o) => o.owner === 2 && o.template.id === 'fx.Truck' && o.slots.body !== undefined).length;

describe('supply gatherers: ResourceGatherers<difficulty> + 1 per supply centre (AIPlayer.cpp:190-220)', () => {
  const gatherers = (difficulty: Difficulty): number => {
    const h = harness(def({ buildList: listWithSupply }), { objects: BASE, difficulty, players: [{ index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.AiChina', color: 2, money: 20000, type: 'computer', difficulty }] });
    h.tick(2400);
    return trucks(h);
  };

  it('a supply centre gets the side\'s gatherers for the difficulty, plus one; the free truck found loose counts for nothing (-1 -> 0), so there is one more truck than that: easy 3, normal 4, hard 4', () => {
    // AIPlayer.cpp:364-377: a harvester with no dock that ferries supplies is attached to the first building that wants one, `current + 1` from the -1 of a new centre. The fixture
    // centre is complete at tick 0 and its free truck is out before the planner first looks, which is this path (a truck that comes after the planner's order is matched instead).
    expect(gatherers('easy')).toBe(3); // gatherers.easy = 1, desired 2
    expect(gatherers('normal')).toBe(4); // gatherers.normal = 2, desired 3
    expect(gatherers('hard')).toBe(4);
  });

  it('trucks are trained until the number is reached and then no more', () => {
    const h = harness(def({ buildList: listWithSupply }), { objects: BASE, players: [{ index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.AiChina', color: 2, money: 20000, type: 'computer', difficulty: 'normal' }] });
    h.tick(3000);
    expect(h.commandsOf('train').filter((c) => c.template === 'fx.Truck')).toHaveLength(3); // desired 3: the free truck found loose is not one of them
    h.tick(1000);
    expect(h.commandsOf('train').filter((c) => c.template === 'fx.Truck')).toHaveLength(3);
  });

  it('every gatherer is sent to dock at its supply centre, which is also its preferred dock; a harvester is not counted twice in the tick it was assigned', () => {
    const h = harness(def({ buildList: listWithSupply }), { objects: BASE, players: [{ index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.AiChina', color: 2, money: 20000, type: 'computer', difficulty: 'normal' }] });
    h.tick(2400);
    const centre = [...h.world.objects()].find((o) => o.template.id === SUPPLY);
    const mine = [...h.world.objects()].filter((o) => o.owner === 2 && o.template.id === 'fx.Truck');
    expect(mine).toHaveLength(4);
    for (const t of mine) expect((t.slots.supplyTruck as unknown as { preferredDock: number | null }).preferredDock).toBe(centre?.id);
    const e = h.ai.base.entries.find((x) => x.template === SUPPLY);
    expect(e?.currentGatherers).toBe(4); // the recount (the gatherers are all in place): the harvesters whose preferred dock it is
  });

  it('a truck that stands idle although its dock is this centre is sent back to dock there (AIPlayer.cpp:326-337); this is what the truck\'s own machine never does', () => {
    const h = harness(def({ buildList: listWithSupply }), { objects: BASE, players: [{ index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.AiChina', color: 2, money: 20000, type: 'computer', difficulty: 'normal' }] });
    h.tick(2400);
    const truck = [...h.world.objects()].find((o) => o.owner === 2 && o.template.id === 'fx.Truck');
    expect(truck).toBeDefined();
    // the player's stop order: autopilot off, the truck idles with the centre still its preferred dock
    h.world.enqueue({ type: 'stop', player: 2, objects: [truck?.id ?? 0] });
    h.tick(2);
    expect((truck?.slots.supplyTruck as unknown as { stateName: string }).stateName).not.toBe('docking');
    const docksBefore = h.commandsOf('dock').length;
    h.tick(400);
    expect(h.commandsOf('dock').length).toBeGreaterThan(docksBefore);
    expect((truck?.slots.supplyTruck as unknown as { stateName: string }).stateName).toBe('docking'); // back at work
  });

  it('the supply centre entry carries the figures', () => {
    const h = harness(def({ buildList: listWithSupply }), { objects: BASE });
    h.tick(2);
    const e = h.ai.base.entries.find((x) => x.template === SUPPLY);
    expect(e).toMatchObject({ supply: true, desiredGatherers: 3 });
  });

  it('with no supply centre no truck is trained', () => {
    const h = harness(def({ buildList: listWithSupply }), { objects: BASE.filter((o) => o[0] !== SUPPLY) });
    h.tick(1500);
    expect(h.commandsOf('train').filter((c) => c.template === 'fx.Truck')).toHaveLength(0);
  });

  it('a truck is trained at the factory that can make it, and only when it can be paid for', () => {
    const h = harness(def({ buildList: listWithSupply }), { objects: BASE, players: [{ index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.AiChina', color: 2, money: 300, type: 'computer', difficulty: 'normal' }] });
    h.tick(300);
    expect(h.commandsOf('train')).toHaveLength(0); // a truck costs 600
    h.world.enqueue({ type: 'debug.giveMoney', player: 2, to: 2, amount: 1000 });
    h.tick(200);
    const train = h.commandsOf('train')[0];
    expect(train?.template).toBe('fx.Truck');
    const supplyCentre = [...h.world.objects()].find((o) => o.template.id === SUPPLY);
    expect(train?.objects).toEqual([supplyCentre?.id]);
  });
});

describe('dozers (findDozer, queueDozer: AIPlayer.cpp:3133-3283)', () => {
  const one = (): ReturnType<typeof harness> => harness(def({ buildList: listWithSupply, scripts: [script('Mark', { oneShot: true, delayTicks: 0, when: [[cond('always')]], then: [act('buildBuilding', 'fx.ChinaPowerPlant')] })] }), {
    objects: [['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000]],
  });

  it('a player with no dozer queues one at a factory that makes it, once', () => {
    const h = one();
    h.tick(1);
    const dozer = [...h.world.objects()].find((o) => o.template.id === 'fx.Dozer');
    h.world.enqueue({ type: 'debug.kill', player: 2, objects: [dozer?.id ?? 0] });
    h.tick(200);
    const trains = h.commandsOf('train').filter((c) => c.template === 'fx.Dozer');
    expect(trains).toHaveLength(1);
    expect(trains[0]?.objects).toEqual([[...h.world.objects()].find((o) => o.template.id === 'fx.ChinaCommandCenter')?.id]);
  });

  it('the replacement dozer wakes the planner: the marked building is placed soon after it appears', () => {
    const h = one();
    h.tick(1);
    const dozer = [...h.world.objects()].find((o) => o.template.id === 'fx.Dozer');
    h.world.enqueue({ type: 'debug.kill', player: 2, objects: [dozer?.id ?? 0] });
    h.tick(2000);
    const made = h.w.of('unitProduced', { template: 'fx.Dozer' })[0];
    expect(made).toBeDefined();
    const placed = h.eventsOf('aiBuildChosen')[0];
    expect(placed).toBeDefined();
    expect((placed?.tick ?? 0) - (made?.tick ?? 0)).toBeLessThanOrEqual(5);
  });

  it('a dozer that is building is not given a second building; the planner waits for it', () => {
    const h = harness(def({ buildList: listWithSupply, scripts: [script('Mark', { oneShot: true, when: [[cond('always')]], then: [act('buildBuilding', 'fx.ChinaPowerPlant'), act('buildBuilding', SUPPLY)] })] }), {
      objects: [['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000]],
    });
    h.tick(400);
    expect(h.eventsOf('aiBuildChosen').map((e) => e.template)).toEqual([SUPPLY]); // the first marked entry of the list; the power plant waits for the dozer
  });

  it('the nearest idle dozer is chosen', () => {
    const h = harness(def({ buildList: listWithSupply, scripts: [script('Mark', { oneShot: true, when: [[cond('always')]], then: [act('buildBuilding', 'fx.ChinaPowerPlant')] })] }), {
      objects: [['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 400, 400], ['fx.Dozer', 2, 1000, 1100]],
    });
    h.tick(5);
    const build = h.commandsOf('build')[0];
    const near = [...h.world.objects()].find((o) => o.template.id === 'fx.Dozer' && o.pos.y > 1000);
    expect(build?.objects).toEqual([near?.id]);
  });
});

describe('factories and training', () => {
  it('findFactory prefers an idle factory and takes a busy one only when asked', () => {
    const h = harness(def(), { objects: [['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.PowerPlant', 2, 1100, 1100], ['fx.Barracks', 2, 1000, 1100]] });
    h.tick(1);
    const barracks = h.ai.econ.findFactory('fx.Ranger', false);
    expect(barracks?.template.id).toBe('fx.Barracks');
    h.world.enqueue({ type: 'train', player: 2, objects: [barracks?.id ?? 0], template: 'fx.Ranger' });
    h.tick(1);
    expect(h.ai.econ.findFactory('fx.Ranger', false)).toBeNull();
    expect(h.ai.econ.findFactory('fx.Ranger', true)?.id).toBe(barracks?.id);
  });

  it('a factory that cannot make the unit (no button, no prerequisite) is not a factory for it', () => {
    const h = harness(def(), { objects: [['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Barracks', 2, 1000, 1100]] });
    h.tick(1);
    expect(h.ai.econ.findFactory('fx.HeavyTank', true)).toBeNull(); // needs a war factory
    expect(h.ai.econ.findFactory('fx.Jet', true)).toBeNull();
  });

  it('a factory still being built is no factory', () => {
    const h = harness(def(), { objects: [['fx.ChinaCommandCenter', 2, 1050, 1050]] });
    const b = h.world.create('fx.Barracks', 2, { x: 1000, y: 1100, z: 0 }, 0, { underConstruction: true });
    h.tick(1);
    expect(b.id).toBeGreaterThan(0);
    expect(h.ai.econ.findFactory('fx.Ranger', true)).toBeNull();
  });
});

describe('player upgrades (buildUpgrade: AIPlayer.cpp:1752-1845)', () => {
  const upgradePlan = (): SkirmishAiDef => def({ scripts: [script('Up', { delayTicks: 0, when: [[cond('always')]], then: [act('buildUpgrade', 'fx.UpgradeSupplyLines')] })] });

  it('the upgrade is researched at the structure that has its button, once', () => {
    const h = harness(upgradePlan(), { objects: [['fx.ChinaCommandCenter', 2, 1050, 1050]] });
    h.tick(30);
    const ups = h.commandsOf('upgrade');
    expect(ups).toHaveLength(1);
    expect(ups[0]?.upgrade).toBe('fx.UpgradeSupplyLines');
  });

  it('not when it cannot be paid for, and not again once owned', () => {
    const poor = harness(upgradePlan(), { objects: [['fx.ChinaCommandCenter', 2, 1050, 1050]], players: [{ index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.AiChina', color: 2, money: 700, type: 'computer', difficulty: 'normal' }] });
    poor.tick(30);
    expect(poor.commandsOf('upgrade')).toHaveLength(0);
    const h = harness(upgradePlan(), { objects: [['fx.ChinaCommandCenter', 2, 1050, 1050]] });
    h.tick(1200);
    expect(h.world.players[2]?.upgrades.has('fx.UpgradeSupplyLines')).toBe(true);
    expect(h.commandsOf('upgrade')).toHaveLength(1);
  });

  it('outside the roster the upgrade is not researched', () => {
    const h = harness(upgradePlan(), { objects: [['fx.ChinaCommandCenter', 2, 1050, 1050]], roster: { objects: ['fx.ChinaCommandCenter'], upgrades: [] } });
    h.tick(30);
    expect(h.commandsOf('upgrade')).toHaveLength(0);
  });
});

describe('money', () => {
  it('giveMoney asks for the cheat as an ai.giveMoney command, and a player cannot pay another', () => {
    const h = harness(def({ scripts: [script('Gift', { oneShot: true, when: [[cond('always')]], then: [act('giveMoney', 2200), act('giveMoney', { player: 'enemy' }, 100)] })] }), {});
    h.tick(2);
    expect(h.commandsOf('ai.giveMoney')).toEqual([{ type: 'ai.giveMoney', player: 2, amount: 2200 }]);
    expect(h.world.players[2]?.money).toBe(7200);
  });
});
