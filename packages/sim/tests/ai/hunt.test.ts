// hunt and attackArea (docs/components/hunt.md; EA AIHuntState, AIAttackAreaState) and the attack priority sets (AI::findClosestEnemy), driven through the commands.

import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { assignPriority, chooseSquadVictim, chooseVictim } from '../../src/aiplayer/priority';
import { aiPlanKey } from '../../src/content/skirmishAi';
import { aiWorld } from '../aiplayer/helpers';
import type { AiWorld } from '../aiplayer/helpers';

const world = (): AiWorld => aiWorld({ controllers: false });
const stateOf = (o: SimObject): string => o.slots.ai?.stateName() ?? 'none';
const died = (w: AiWorld): number[] => w.of('objectDied').map((e) => e.victim);

describe('hunt', () => {
  it('the unit finds the nearest enemy it can attack anywhere on the map, kills it, then the next, and goes idle when none are left', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 200, 200);
    const near = w.create('fx.Ranger', 2, 700, 700);
    const far = w.create('fx.Ranger', 2, 1100, 1100);
    w.step();
    w.world.enqueue({ type: 'hunt', player: 1, objects: [tank.id] }, 'ai');
    w.step(2);
    expect(stateOf(tank)).toMatch(/behaviour\.hunt|attack|moveTo/);
    w.step(2500);
    expect(died(w)).toEqual([near.id, far.id]);
    w.step(100);
    expect(stateOf(tank)).toBe('idle');
  });

  it('hunting sees through the fog: an enemy beyond the unit\'s vision is found', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 100, 100);
    const far = w.create('fx.Ranger', 2, 1150, 1150);
    w.step();
    expect(Math.hypot(far.pos.x - tank.pos.x, far.pos.y - tank.pos.y)).toBeGreaterThan(1000);
    w.world.enqueue({ type: 'hunt', player: 1, objects: [tank.id] }, 'ai');
    w.step(3000);
    expect(died(w)).toContain(far.id);
  });

  it('structures that cannot shoot are not hunted: a unit with only those left to find ends the hunt at once', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 200, 200);
    w.create('fx.ChinaCommandCenter', 2, 700, 700);
    w.step();
    w.world.enqueue({ type: 'hunt', player: 1, objects: [tank.id] }, 'ai');
    w.step(100);
    expect(stateOf(tank)).toBe('idle');
    expect(Math.hypot(tank.pos.x - 200, tank.pos.y - 200)).toBeLessThan(5); // it never set off
  });

  it('a computer player\'s units do hunt buildings that cannot shoot (EA PartitionFilterRejectBuildings m_acquireEnemies): the hunt walks to the command centre and destroys it', () => {
    const w = aiWorld({ controllers: false, players: [{ index: 1, faction: 'fx.AiUsa', color: 1, money: 0, type: 'computer', difficulty: 'normal', relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.AiChina', color: 2, money: 0, relations: [{ with: 1, relation: 'enemies' }] }] });
    const tank = w.create('fx.Tank', 1, 200, 200);
    const cc = w.create('fx.ChinaCommandCenter', 2, 700, 700);
    w.step();
    w.world.enqueue({ type: 'hunt', player: 1, objects: [tank.id] }, 'ai');
    w.step(100);
    expect(stateOf(tank)).not.toBe('idle');
    expect(Math.hypot(tank.pos.x - 200, tank.pos.y - 200)).toBeGreaterThan(10);
    w.step(4000);
    expect(died(w)).toContain(cc.id);
  });

  it('structures that can shoot are hunted', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 200, 200);
    const patriot = w.create('fx.Patriot', 2, 600, 600);
    w.step();
    w.world.enqueue({ type: 'hunt', player: 1, objects: [tank.id] }, 'ai');
    w.step(10);
    expect(stateOf(tank)).not.toBe('idle');
    void patriot;
  });

  it('a unit that cannot attack anything has nothing to hunt', () => {
    const w = world();
    const dozer = w.create('fx.Dozer', 1, 200, 200);
    w.create('fx.Ranger', 2, 700, 700);
    w.step();
    w.world.enqueue({ type: 'hunt', player: 1, objects: [dozer.id] }, 'ai');
    w.step(100);
    expect(stateOf(dozer)).toBe('idle');
  });

  it('a new order replaces the hunt', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 200, 200);
    w.create('fx.Ranger', 2, 1100, 1100);
    w.step();
    w.world.enqueue({ type: 'hunt', player: 1, objects: [tank.id] }, 'ai');
    w.step(40);
    w.world.enqueue({ type: 'stop', player: 1, objects: [tank.id] });
    w.step(3);
    expect(stateOf(tank)).toBe('idle');
  });

  it('orders for objects the player does not own are refused by the kernel', () => {
    const w = world();
    const theirs = w.create('fx.Tank', 2, 700, 700);
    w.step();
    w.world.enqueue({ type: 'hunt', player: 1, objects: [theirs.id] }, 'ai');
    w.step(3);
    expect(w.of('commandRejected', { reason: 'notOwner' }).length).toBeGreaterThan(0);
    expect(stateOf(theirs)).not.toMatch(/hunt/);
  });
});

describe('attackArea', () => {
  const zone = 'CombatZone'; // (400,400)-(800,800)

  it('only enemies inside the area are attacked, and the order ends when none is left in it', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 500, 500);
    const inside = w.create('fx.Ranger', 2, 700, 700);
    const outside = w.create('fx.Ranger', 2, 1000, 400);
    w.step();
    w.world.enqueue({ type: 'attackArea', player: 1, objects: [tank.id], area: zone }, 'ai');
    w.step(900);
    expect(died(w)).toEqual([inside.id]);
    expect(stateOf(tank)).toBe('idle');
    expect(outside.slots.body?.health).toBeGreaterThan(0);
  });

  it('an unknown area is rejected', () => {
    const w = world();
    const tank = w.create('fx.Tank', 1, 500, 500);
    w.step();
    w.world.enqueue({ type: 'attackArea', player: 1, objects: [tank.id], area: 'Nowhere' }, 'ai');
    w.step(2);
    expect(w.of('commandRejected', { reason: 'invalidTarget' })).toHaveLength(1);
  });
});

describe('attack priority sets (AI::findClosestEnemy, AI.cpp:675-729)', () => {
  // the plan of fx.AiChina: set "Base" has default priority 1, China power plant 3, China barracks 2
  const candidates = (w: AiWorld, unit: SimObject, ...specs: [string, number][]) =>
    specs.map(([t, distance]) => ({ obj: w.create(t, 1, 100 + distance, 100), distance }));
  const setup = () => {
    const w = world();
    const unit = w.create('fx.Tank', 2, 100, 100);
    return { w, unit };
  };

  it('without a set the nearest enemy wins', () => {
    const { w, unit } = setup();
    const c = candidates(w, unit, ['fx.Ranger', 50], ['fx.ChinaPowerPlant', 250]);
    expect(chooseVictim(w.world, unit, c)?.id).toBe(c[0]?.obj.id);
  });

  it('with a set the higher priority is preferred, discounted by one for every 100 units of distance (never below 1)', () => {
    const { w, unit } = setup();
    assignPriority(w.world, unit.id, 'Base');
    // plant 3 at 250: 3 - 2 = 1, ties with the ranger's 1; the tie goes to the higher raw priority
    const near = candidates(w, unit, ['fx.Ranger', 50], ['fx.ChinaPowerPlant', 250]);
    expect(chooseVictim(w.world, unit, near)?.template.id).toBe('fx.ChinaPowerPlant');
    // at 150 the plant keeps 3 - 1 = 2 and wins outright
    const mid = candidates(w, unit, ['fx.Ranger', 50], ['fx.ChinaPowerPlant', 150]);
    expect(chooseVictim(w.world, unit, mid)?.template.id).toBe('fx.ChinaPowerPlant');
    // a far plant is clamped to 1 and ties again
    const far = candidates(w, unit, ['fx.Ranger', 50], ['fx.ChinaPowerPlant', 900]);
    expect(chooseVictim(w.world, unit, far)?.template.id).toBe('fx.ChinaPowerPlant');
  });

  it('the nearer of two equal priorities wins', () => {
    const { w, unit } = setup();
    assignPriority(w.world, unit.id, 'Base');
    const c = candidates(w, unit, ['fx.Ranger', 60], ['fx.RedGuard', 120]);
    expect(chooseVictim(w.world, unit, c)?.template.id).toBe('fx.Ranger');
  });

  it('a set can be cleared with null, and an unknown set is ignored', () => {
    const { w, unit } = setup();
    const c = candidates(w, unit, ['fx.Ranger', 50], ['fx.ChinaPowerPlant', 250]);
    assignPriority(w.world, unit.id, 'Base');
    assignPriority(w.world, unit.id, null);
    expect(chooseVictim(w.world, unit, c)?.id).toBe(c[0]?.obj.id);
    assignPriority(w.world, unit.id, 'NoSuchSet');
    expect(chooseVictim(w.world, unit, c)).toBeNull(); // a set the data does not have gives every target priority 0 here: nothing is chosen
  });

  it('the setAttackPriority command assigns the set to the units of the commanding player', () => {
    const { w, unit } = setup();
    w.step();
    w.world.enqueue({ type: 'setAttackPriority', player: 2, objects: [unit.id], set: 'Base' }, 'ai');
    w.step(2);
    const c = candidates(w, unit, ['fx.Ranger', 50], ['fx.ChinaPowerPlant', 150]);
    expect(chooseVictim(w.world, unit, c)?.template.id).toBe('fx.ChinaPowerPlant');
  });

  it('a player that owns a general\'s upgrade hunts by that general\'s plan\'s set, not the faction\'s', () => {
    const { w, unit } = setup();
    const standard = w.world.content.skirmishAi.get('fx.AiChina')!;
    (w.world.content.factions.get('fx.AiChina') as { generals?: unknown }).generals = [{ key: 'raider', upgrade: 'fx.GeneralRaider' }];
    // the general's plan: the same "Base" set, but the guard ranked 9 and the plant left at the default 1 (the faction's plan: the plant 3, the guard 1)
    w.world.content.skirmishAi.set(aiPlanKey('fx.AiChina', 'fx.GeneralRaider'), { ...standard, attackPrioritySets: [{ name: 'Base', defaultPriority: 1, entries: [{ template: 'fx.RedGuard', priority: 9 }] }] });
    assignPriority(w.world, unit.id, 'Base');
    const c = candidates(w, unit, ['fx.RedGuard', 50], ['fx.ChinaPowerPlant', 150]);
    expect(chooseVictim(w.world, unit, c)?.template.id).toBe('fx.ChinaPowerPlant'); // no general upgrade: the faction's plan, 3 - 1 = 2 over the guard's 1
    w.world.players[2]!.upgrades.add('fx.GeneralRaider');
    expect(chooseVictim(w.world, unit, c)?.template.id).toBe('fx.RedGuard'); // the general's plan: 9 - 0 over the plant's 1
  });

  it('two worlds do not share assignments', () => {
    const a = setup();
    const b = setup();
    assignPriority(a.w.world, a.unit.id, 'Base');
    const cb = candidates(b.w, b.unit, ['fx.Ranger', 50], ['fx.ChinaPowerPlant', 150]);
    expect(chooseVictim(b.w.world, b.unit, cb)?.template.id).toBe('fx.Ranger');
  });
});

describe('victim choice by difficulty (AIAttackSquadState::chooseVictim, AIStates.cpp:5964-6020)', () => {
  const squad = (w: AiWorld) => [w.create('fx.Ranger', 1, 500, 100), w.create('fx.Ranger', 1, 300, 100), w.create('fx.Ranger', 1, 700, 100)];
  const hunter = (difficulty: 'easy' | 'normal' | 'hard') => {
    const w = aiWorld({ controllers: false, players: [{ index: 1, faction: 'fx.AiUsa', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'fx.AiChina', color: 2, money: 0, type: 'computer', difficulty }] });
    return { w, unit: w.create('fx.Tank', 2, 100, 100) };
  };

  it('easy picks a random member of the squad: the draw is an index', () => {
    const { w, unit } = hunter('easy');
    const s = squad(w);
    for (const i of [0, 1, 2]) expect(chooseSquadVictim(w.world, unit, s, 'ai', () => i)?.id).toBe(s[i]?.id);
  });

  it('normal picks the closest', () => {
    const { w, unit } = hunter('normal');
    const s = squad(w);
    expect(chooseSquadVictim(w.world, unit, s, 'ai', () => 0)?.id).toBe(s[1]?.id); // x = 300
  });

  it('hard has everyone pick the first', () => {
    const { w, unit } = hunter('hard');
    const s = squad(w);
    expect(chooseSquadVictim(w.world, unit, s, 'ai', () => 2)?.id).toBe(s[0]?.id);
  });

  it('an order from a human always uses the hard rule, whatever the difficulty', () => {
    const { w, unit } = hunter('easy');
    const s = squad(w);
    expect(chooseSquadVictim(w.world, unit, s, 'player', () => 2)?.id).toBe(s[0]?.id);
  });

  it('dead members are not chosen, and an empty squad gives nothing', () => {
    const { w, unit } = hunter('hard');
    const s = squad(w);
    w.world.kill(s[0]?.id ?? 0, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1, weapon: null }, killer: null });
    expect(chooseSquadVictim(w.world, unit, s, 'ai', () => 0)?.id).toBe(s[1]?.id);
    expect(chooseSquadVictim(w.world, unit, [], 'ai', () => 0)).toBeNull();
  });
});
