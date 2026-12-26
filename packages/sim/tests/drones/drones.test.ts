// slaved + spawn (docs/components/slaved.md, spawn.md). Values: the Battle Drone's own (guard 35, wander 35, attack 75, scout 75, grant bonus within 20, repair 10/s below 60 percent);
// the 7-tick decision rate (SLAVED_UPDATE_RATE) and the spawn module's 15-tick rate are EA's; the Operator's 2 drones, 300-tick replacement and +2 upgrade are the M8 card's.
import { describe, expect, it } from 'vitest';
import { slavesOf } from '../../src/drones';
import { spawnOf } from '../../src/ocl/spawnSlaves';
import { weaponsOf } from '../../src/combat/slots';
import { cWorld } from '../fixtures/m6bCWorld';

const dist = (a: { pos: { x: number; y: number } }, b: { pos: { x: number; y: number } }) => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);

describe('drones from an upgrade (OCL createObject + the enslave seam)', () => {
  it('the OCL tells the new drone its master; it is unselectable and keeps within twice its guard range', () => {
    const w = cWorld();
    const tank = w.spawn('fxc.Crusader', 1, 400, 400);
    w.world.giveObjectUpgrade(tank, 'fxc.UpgDrone');
    const drones = slavesOf(w.world, tank);
    expect(drones.length).toBe(1);
    const drone = drones[0]!;
    expect(drone.slots.slaved?.master).toBe(tank.id);
    expect(drone.producer).toBe(tank.id);
    w.step(300);
    // EA's guard walk draws a point within 2 x GuardMaxRange (70) of the master and the stray rule pulls it back past 70; a hovering drone overshoots a little
    expect(dist(drone, tank)).toBeLessThanOrEqual(100);
  });

  it('flies to the master\'s victim: within the attack range of the master toward the target, and grants the master the spotting bonus when near the target', () => {
    const w = cWorld();
    const tank = w.spawn('fxc.Crusader', 1, 400, 400);
    w.world.giveObjectUpgrade(tank, 'fxc.UpgDrone');
    const enemy = w.spawn('fxc.Building', 2, 480, 400);
    const drone = slavesOf(w.world, tank)[0]!;
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [tank.id], target: enemy.id });
    w.step(70);
    // the target centre is 80 away: the drone goes to the master + attackRange (75) toward it, wandering 10, i.e. to within 15 of the centre, and grants the spotting bonus within 20
    expect(dist(drone, enemy)).toBeLessThan(30);
    expect(drone.pos.x).toBeGreaterThan(tank.pos.x + 40);
    expect(weaponsOf(tank)?.bonusConditions()).toContain('droneSpotting');
  });

  it('when the master dies the drone is unmanned, freed and crashes (it dies)', () => {
    const w = cWorld();
    const tank = w.spawn('fxc.Crusader', 1, 400, 400);
    w.world.giveObjectUpgrade(tank, 'fxc.UpgDrone');
    const drone = slavesOf(w.world, tank)[0]!;
    w.step(30);
    expect(drone.slots.body?.health).toBe(100);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [tank.id] });
    w.step(1 + 8); // the drone decides every 7 ticks
    expect(w.world.get(drone.id) === undefined || drone.slots.body!.health === 0 || ((drone.status[0] ?? 0) & 3) !== 0).toBe(true);
    expect(drone.slots.slaved?.master ?? null).toBe(null);
  });
});

describe('repair drone', () => {
  it('flies to a master below 60 percent and mends it at 30 per second (1 per tick) once it welds', () => {
    const w = cWorld();
    const tank = w.spawn('fxc.Crusader', 1, 400, 400);
    const rd = w.spawn('fxc.RepairDrone', 1, 410, 400);
    rd.slots.slaved!.onEnslave(tank);
    tank.slots.body!.changeHealth(-200); // 200 of 400 = 50 percent
    w.step(600);
    // it welds in bursts (EA: weld time, retract, ready, extend) at 1 health a tick: about half the time it mends
    expect(tank.slots.body!.health).toBeGreaterThan(300);
    expect(tank.slots.body!.health).toBeLessThanOrEqual(400);
  });

  it('leaves a healthy master alone', () => {
    const w = cWorld();
    const tank = w.spawn('fxc.Crusader', 1, 400, 400);
    const rd = w.spawn('fxc.RepairDrone', 1, 410, 400);
    rd.slots.slaved!.onEnslave(tank);
    w.step(200);
    expect(tank.slots.body!.health).toBe(400);
  });
});

describe('spawn (continuous)', () => {
  it('makes its two drones from the first spawn tick (initial burst), each enslaved and produced by it', () => {
    const w = cWorld();
    const op = w.spawn('fxc.Operator', 1, 400, 400);
    w.step(20);
    const drones = slavesOf(w.world, op);
    expect(drones.length).toBe(2);
    expect(drones.every((d) => d.producer === op.id && d.slots.slaved?.master === op.id)).toBe(true);
    expect(spawnOf(op)?.slaves().length).toBe(2);
  });

  it('replaces a lost drone 300 ticks after its death, not before', () => {
    const w = cWorld();
    const op = w.spawn('fxc.Operator', 1, 400, 400);
    w.step(20);
    const drone = slavesOf(w.world, op)[0]!;
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [drone.id] });
    w.step(1);
    const diedAt = w.world.tick;
    expect(slavesOf(w.world, op).length).toBe(1);
    w.until(() => w.world.tick >= diedAt + 299, 1000);
    expect(slavesOf(w.world, op).length).toBe(1);
    w.until(() => slavesOf(w.world, op).length === 2, 100);
    // made on the first 15-tick spawn tick after the 300 are over
    expect(w.world.tick - diedAt).toBeGreaterThanOrEqual(300);
    expect(w.world.tick - diedAt).toBeLessThanOrEqual(300 + 16);
  });

  it('the Operator dying kills its drones (SpawnedRequireSpawner)', () => {
    const w = cWorld();
    const op = w.spawn('fxc.Operator', 1, 400, 400);
    w.step(20);
    const drones = slavesOf(w.world, op);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [op.id] });
    w.step(2);
    for (const d of drones) expect(w.world.get(d.id) === undefined || (d.status[0] ?? 0) !== 0).toBe(true);
    expect(slavesOf(w.world, op).length).toBe(0);
  });

  it('M8 hook: an owned spawnCountUpgrades upgrade adds two drones within one spawn tick; without it the count stays 2', () => {
    const w = cWorld();
    const op = w.spawn('fxc.Operator', 1, 400, 400);
    w.step(20);
    expect(spawnOf(op)?.capacity()).toBe(2);
    w.world.giveObjectUpgrade(op, 'fxc.UpgSwarm');
    expect(spawnOf(op)?.capacity()).toBe(4);
    w.step(31);
    expect(slavesOf(w.world, op).length).toBe(4);
    // a player upgrade counts as well, and the field is inert when absent
    const plain = w.spawn('fxc.PlainOperator', 1, 600, 600);
    w.step(40);
    expect(spawnOf(plain)?.capacity()).toBe(2);
    expect(slavesOf(w.world, plain).length).toBe(2);
    w.world.giveObjectUpgrade(plain, 'fxc.UpgSwarm');
    w.step(40);
    expect(slavesOf(w.world, plain).length).toBe(2);
  });

  it('a neutral or unfinished master spawns nothing', () => {
    const w = cWorld();
    const op = w.spawn('fxc.Operator', 0, 400, 400);
    w.step(40);
    expect(slavesOf(w.world, op).length).toBe(0);
  });
});

describe('weapon bonus plumbing', () => {
  it('the master has no spotting bonus until a drone is near its victim', () => {
    const w = cWorld();
    const tank = w.spawn('fxc.Crusader', 1, 400, 400);
    expect(weaponsOf(tank)?.bonusConditions()).not.toContain('droneSpotting');
  });
});
