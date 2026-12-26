// Trains on a waypoint track (Milestone 3b): the locomotive, its two cars, the stops at stations and what a train does to what is on its rails. Arithmetic is on the fixture:
// track T1 (100,100) - T2 (400,100) - T3Station (700,100) - T4 (1000,100), the locomotive 20 long (radius 20), its cars radius 15, speed limit 3 a tick, acceleration 1.03.
// The conductor point starts at 0 and moves `s` a tick with s = (s + 0.02) * 1.03 until it reaches 3; the locomotive is `2 * 20` behind it, car 1 a further `2 * 15`, car 2 another 30.

import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { flat, heightField } from '../../src/map/synthetic';
import { railroadOf } from '../../src/train';
import { BRIDGE_TEMPLATES } from '../fixtures/bridge';
import { bridgeWorld } from '../fixtures/bridgeWorld';
import type { BridgeWorld } from '../fixtures/bridgeWorld';

const wp = (name: string, x: number, links: string[]) => ({ name, pos: { x, y: 100, z: 0 }, links });
const line = () => flat(120, 30, 0, { waypoints: [wp('T1', 100, ['T2']), wp('T2', 400, ['T3Station']), wp('T3Station', 700, ['T4']), wp('T4', 1000, [])] });

/** The conductor's distance after n updates, from the recurrence of the sim's own description (no sim code). */
function conductor(n: number): number {
  let s = 0;
  let d = 0;
  for (let i = 0; i < n; i++) {
    s = Math.min((s + 0.02) * 1.03, 3);
    d += s;
  }
  return d;
}

function train(map = line()): { w: BridgeWorld; loco: SimObject; cars: SimObject[] } {
  const w = bridgeWorld({ map });
  const loco = w.place('fx.TrLoco', 1, 110, 100);
  w.run(1);
  const cars = railroadOf(loco)!.carriages();
  return { w, loco, cars };
}

describe('a train on its track', () => {
  it('creates its carriages from the list and keeps them in the wings until the conductor has run far enough', () => {
    const { w, loco, cars } = train();
    expect(cars.map((c) => c.template.id)).toEqual(['fx.TrCar', 'fx.TrCar']);
    expect(railroadOf(loco)!.state().waitingInWings).toBe(true);
    expect(railroadOf(cars[1]!)!.state().waitingInWings).toBe(true);
    w.run(30);
    // after 31 updates the conductor is at about 31 * 0.8: not yet the 40 the locomotive is behind it
    expect(conductor(31)).toBeLessThan(40);
    expect(railroadOf(loco)!.state().waitingInWings).toBe(true);
  });

  it('runs along the rails with the cars one car length behind each other, all facing along the track', () => {
    const { w, loco, cars } = train();
    w.run(99); // 100 updates in all
    const d = conductor(100);
    expect(d).toBeGreaterThan(110);
    // a car sits at its track position plus its radius along the track (east): x = 100 + (conductor - 2 * its radius ... ) + radius
    expect(loco.pos.x).toBeCloseTo(100 + (d - 40) + 20, 6);
    expect(cars[0]!.pos.x).toBeCloseTo(100 + (d - 40 - 30) + 15, 6);
    expect(cars[1]!.pos.x).toBeCloseTo(100 + (d - 40 - 30 - 30) + 15, 6);
    for (const o of [loco, ...cars]) {
      expect(o.pos.y).toBeCloseTo(100, 6);
      expect(o.yaw).toBeCloseTo(0, 6);
      expect(railroadOf(o)!.state().waitingInWings).toBe(false);
    }
  });

  it('brakes to a stop at a station, waits 30 ticks and goes on', () => {
    const { w, loco } = train();
    const rb = railroadOf(loco)!;
    let stopTick = -1;
    let resumeTick = -1;
    for (let t = 0; t < 1200 && resumeTick < 0; t++) {
      w.run(1);
      const c = rb.state().conductor;
      if (c === 'waitAtStation' && stopTick < 0) stopTick = w.world.tick;
      if (c === 'accelerate' && stopTick >= 0) resumeTick = w.world.tick;
    }
    expect(stopTick).toBeGreaterThan(0);
    expect(resumeTick - stopTick).toBe(30);
    // EA reads the station when the LOCOMOTIVE passes it (its track position, 600 along from T1, is x = 700), then brakes at 0.97 a tick from 3 until under 0.1: about
    // 3 * 0.97 / 0.03 = 97 more units (less the tail below 0.1), so it stands about 94 past the station, on its own track position loco.x - 20.
    const past = loco.pos.x - 20 - 700;
    expect(past).toBeGreaterThan(90);
    expect(past).toBeLessThan(98);
    expect(rb.speed()).toBeLessThan(0.1);
    w.run(60);
    expect(rb.speed()).toBeGreaterThan(0.5);
  });

  it('kills a vehicle on the track at speed the instant it touches it, flattens a faction building, leaves a station alone and its own cars alone', () => {
    const { w, loco, cars } = train();
    const victim = w.place('fx.BrTank', 2, 350, 100);
    const plant = w.place('fx.TrPlant', 2, 500, 100);
    const station = w.place('fx.TrStation', 2, 650, 100);
    // the first tick the victim loses a hit point it is already dead: a kill, not the crush damage of speed * 10 that would leave a 300 hit point tank standing
    let victimAtFirstContact = -1;
    let plantAtFirstContact = -1;
    for (let t = 0; t < 260; t++) {
      w.run(1);
      if (victimAtFirstContact < 0 && victim.slots.body!.health < 300) victimAtFirstContact = victim.slots.body!.health;
      if (plantAtFirstContact < 0 && plant.slots.body!.health < 200) plantAtFirstContact = plant.slots.body!.health;
    }
    expect(victimAtFirstContact).toBe(0);
    expect(plantAtFirstContact).toBe(0);
    expect(station.slots.body!.health).toBe(200);
    expect(loco.slots.body!.health).toBe(500);
    for (const c of cars) expect(c.slots.body!.health).toBe(500);
  });

  it('crushes a vehicle it meets below the kill speed for speed * 10 instead of killing it', () => {
    const { w, loco } = train();
    const rb = railroadOf(loco)!;
    // a first run to the station ... and the moment it starts again at 0.05 a tick
    for (let t = 0; t < 1500 && rb.state().conductor !== 'waitAtStation'; t++) w.run(1);
    expect(rb.state().conductor).toBe('waitAtStation');
    for (let t = 0; t < 100 && rb.state().conductor !== 'accelerate'; t++) w.run(1);
    expect(rb.state().conductor).toBe('accelerate');
    const victim = w.place('fx.BrTank', 2, loco.pos.x + 33, 100);
    let hit = -1;
    let speed = 0;
    for (let t = 0; t < 100 && hit < 0; t++) {
      w.run(1);
      if (victim.slots.body!.health < 300) {
        hit = w.world.tick;
        speed = rb.speed();
      }
    }
    expect(hit).toBeGreaterThan(0);
    expect(speed).toBeLessThan(1);
    expect(300 - victim.slots.body!.health).toBeCloseTo(speed * 10, 6);
    expect(victim.slots.body!.health).toBeGreaterThan(290);
  });

  it('a car whose puller dies takes over and coasts to a stop on friction', () => {
    const { w, loco, cars } = train();
    w.run(150);
    const before = railroadOf(cars[0]!)!.speed();
    expect(before).toBeGreaterThan(2);
    w.world.kill(loco.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null });
    w.run(5);
    expect(railroadOf(cars[0]!)!.state().conductor).toBe('coast');
    const later = railroadOf(cars[0]!)!.speed();
    expect(later).toBeLessThan(before);
    w.run(800); // 3 * 0.995^800 is 0.05
    expect(railroadOf(cars[0]!)!.speed()).toBeLessThan(0.1);
  });

  it('a looping track wraps the conductor round', () => {
    const loop = flat(120, 30, 0, { waypoints: [wp('L1', 100, ['L2']), wp('L2', 400, ['L3']), { name: 'L3', pos: { x: 400, y: 200, z: 0 }, links: ['L4'] }, { name: 'L4', pos: { x: 100, y: 200, z: 0 }, links: ['L1'] }] });
    const { w, loco, cars } = train(loop);
    // a car behind the anchor of a loop is at the end of the loop, not in the wings at the map origin: the track wraps
    w.run(10);
    for (const o of [loco, ...cars]) {
      expect(railroadOf(o)!.state().waitingInWings).toBe(false);
      expect(o.pos.y).toBeGreaterThan(90);
    }
    w.run(390);
    // the loop is 300 + 100 + 300 + 100 = 800 long; after 400 ticks at the top speed of 3 the conductor has gone round once
    expect(conductor(400)).toBeGreaterThan(800);
    expect(railroadOf(loco)!.state().waitingInWings).toBe(false);
    expect(loco.pos.x).toBeGreaterThan(90);
    expect(loco.pos.x).toBeLessThan(410);
  });

  it('a train passing under a bridge does not touch what stands on the deck above it', () => {
    // the gully of the bridge tests with a landmark bridge (deck x 150..450 at z 30.25) and a track along the valley floor under it
    const valley = heightField(61, 31, (i) => (i <= 18 || i >= 42 ? 30 : 0), { id: 'synthetic.gully', waypoints: [{ name: 'V1', pos: { x: 200, y: 150, z: 0 }, links: ['V2'] }, { name: 'V2', pos: { x: 400, y: 150, z: 0 }, links: [] }], bridgeTemplates: { ...BRIDGE_TEMPLATES, 'fx.BrLandmark': { ...BRIDGE_TEMPLATES['fx.BrLandmark'] } } });
    const w = bridgeWorld({ map: valley });
    const bridge = w.world.create('fx.BrLandmark', 0, { x: 300, y: 150, z: 30 }, 0);
    w.world.buildComplete(bridge);
    const onDeck = w.place('fx.BrTank', 2, 300, 150);
    onDeck.pathLayer = 1;
    onDeck.pos.z = 30.25 + 2.5;
    const onGround = w.place('fx.BrTank', 2, 330, 150);
    const loco = w.place('fx.TrLoco', 1, 205, 150);
    w.run(1);
    expect(railroadOf(loco)!.carriages()).toHaveLength(2);
    w.run(150);
    // the tank on the ground in the train's way is killed, the one on the deck at the same place is not
    expect(onGround.slots.body!.health).toBe(0);
    expect(onDeck.slots.body!.health).toBe(300);
  });
});
