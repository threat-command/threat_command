// `ai.deliverPayload` and the `deliverPayload` OCL step (EA DeliverPayloadAIUpdate.cpp, ObjectCreationList.cpp:249; docs/components/deliver-payload.md).
// The fixture (tests/fixtures/m6bA.ts): a 2,000 x 2,000 map, the strike aimed at (1000, 1000). `createAtEdgeNearTarget`: the four edge distances tie at 1,000, the first
// (top, y = 0) wins, so the bomber enters at (1000, 0), is moved back 1.5 x DeliveryDistance (450 x 1.5 = 675) along its heading (north, +y) to y = -675, at height 100 (the locomotor's
// preferred height), and flies at 300 per second = 10 per tick. One physics step runs in the tick it is created in, so its y is -665 + 10 (t - F) at the end of tick t, F the fire tick.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../src';
import { deliverPayloadOf } from '../../src';
import { m6bAWorld } from '../fixtures/m6bAWorld';
import type { M6bAWorld } from '../fixtures/m6bAWorld';

const FIRE = 100;

/** A world with the strike fired at tick FIRE from a StrikeCenter (science bought). Returns the world and the fire tick. */
function strike(power: 'strike' | 'paradrop' | 'carpet', extra: { sciences?: string[]; enemy?: { x: number; y: number } } = {}): { w: M6bAWorld; center: number } {
  const w = m6bAWorld({ sciences: extra.sciences ?? ['fxa.SciStrike'] });
  const center = w.spawn(power === 'strike' ? 'fxa.StrikeCenter' : 'fxa.DropCenter', 1, 200, 200);
  if (extra.enemy !== undefined) w.spawn('fxa.Bank', 2, extra.enemy.x, extra.enemy.y);
  w.step(FIRE - 1 - w.world.tick);
  const id = power === 'strike' ? 'fxa.PowerStrike' : power === 'paradrop' ? 'fxa.PowerParadrop' : 'fxa.PowerCarpet';
  w.world.enqueue({ type: 'specialPower', player: 1, objects: [center.id], power: id, pos: { x: 1000, y: 1000 } });
  return { w, center: center.id };
}

const ofType = (events: readonly SimEvent[], type: SimEvent['type']): SimEvent[] => events.filter((e) => e.type === type);

describe('the strike aircraft (DeliverPayloadAIUpdate)', () => {
  it('enters at the map edge, drops one bomb per 7 ticks once within DeliveryDistance of the target, then leaves and is removed', () => {
    const { w } = strike('strike');
    w.step(1);
    expect(w.world.tick).toBe(FIRE);
    const plane = w.world.objects().find((o) => o.template.id === 'fxa.Bomber')!;
    // created at the edge, 675 behind it, at the preferred height, loaded with the three bombs
    expect(plane.pos.x).toBeCloseTo(1000, 3);
    expect(plane.pos.y).toBeCloseTo(-665, 3);
    expect(Math.abs(plane.pos.z - 100)).toBeLessThan(0.5); // the preferred height; gravity and the locomotor's lift settle it within a tick
    expect(plane.slots.contain!.used()).toBe(3);
    expect(deliverPayloadOf(plane)!.state()).toBe('approach');
    w.step(330);
    // within 450 when y >= 550: the first tick that happens is t - F = 122 (y = 555, 445 away); the doors need no time (DoorDelay 0), so the first bomb drops the next tick and then
    // every 7 (DropDelay 200 ms = 6 ticks counted down, the 7th drops)
    const released = ofType(w.events, 'released').filter((e) => e.type === 'released' && e.container === plane.id);
    expect(released.map((e) => e.tick - FIRE)).toEqual([123, 130, 137]);
    // a bomb leaves the aircraft where the aircraft is: 10 per tick, 10 ticks per 7-tick step
    // the delivery ends one drop interval after the last bomb (the payload is empty at the next update)
    const done = ofType(w.events, 'payloadDelivered');
    expect(done).toHaveLength(1);
    expect(done[0]!.tick - FIRE).toBe(144);
    expect(deliverPayloadOf(plane)).toBeDefined();
    // it then flies straight on out of the map and is cleaned up
    const gone = w.events.find((e) => e.type === 'objectDestroyed' && e.id === plane.id);
    expect(gone).toBeDefined();
    expect(w.world.get(plane.id)).toBeUndefined();
  });

  it('a bomb falls from the aircraft and dies 5 above the ground, at the place it was dropped from', () => {
    const { w } = strike('strike');
    w.step(200);
    const died = w.events.filter((e) => e.type === 'objectDied' && e.deathType === 'normal');
    // gravity is 64 per s^2 = 0.07111 per tick^2: from rest at 100, after n ticks it has fallen g n (n + 1) / 2 and heightDie kills it below 5: g n (n + 1) / 2 > 95 first at n = 52
    // (51.2 solves it exactly; the whole tick count that crosses is 52); the first bomb was released at F + 123
    const bomb1 = w.events.find((e) => e.type === 'released')!;
    const id = (bomb1 as Extract<SimEvent, { type: 'released' }>).passenger;
    const death = died.find((e) => e.type === 'objectDied' && e.victim === id)!;
    expect(death.tick - bomb1.tick).toBeGreaterThanOrEqual(51);
    expect(death.tick - bomb1.tick).toBeLessThanOrEqual(53);
  });

  it('death.powerCompletion tells the script engine once: for the first payload object, tagged with the object that fired the power', () => {
    const { w, center } = strike('strike');
    w.step(250);
    const completed = ofType(w.events, 'specialPowerCompleted');
    // the bomber is tagged too (formation 0) but is not killed (it flies off the map and is deleted); the three bombs die, only the first is tagged (formation 0, item 0)
    expect(completed).toHaveLength(1);
    const e = completed[0] as Extract<SimEvent, { type: 'specialPowerCompleted' }>;
    expect(e.power).toBe('fxa.PowerStrike');
    expect(e.creator).toBe(center);
    expect(e.player).toBe(1);
  });
});

describe('the bombs hurt what they land on', () => {
  it('a carpet run (DeliveryDistance 120, 5 bombs, 7 ticks = 70 apart) damages the target by 100 for each bomb that falls within its blast radius', () => {
    // the target: an enemy Bank (700 hp, a 25-radius box) on the line of flight at (1000, 1000)
    const { w } = strike('carpet', { enemy: { x: 1000, y: 1000 } });
    const bank = w.world.objects().find((o) => o.template.id === 'fxa.Bank')!;
    // where each bomb is let go: the bomb's place in the tick of its `released` event (a bomb falls straight down, it keeps no sideways speed)
    const landing: { x: number; y: number }[] = [];
    for (let i = 0; i < 300; i++) {
      for (const e of w.step(1)) {
        if (e.type !== 'released') continue;
        const bomb = w.world.get(e.passenger);
        if (bomb !== undefined) landing.push({ x: bomb.pos.x, y: bomb.pos.y });
      }
    }
    // 120 from the target either way is the window; 7 ticks at 10 per tick = 70 apart; the aircraft slows into its stop at the target so the last bombs bunch up: at least 4 fall
    expect(landing.length).toBeGreaterThanOrEqual(4);
    expect(landing.every((p) => Math.abs(1000 - p.y) <= 120 + 10)).toBe(true);
    // a bomb blasts 100 in radius 40 where it dies; the target is a 25-radius box, so its edge circle (25 x sqrt 2) is hit when the bomb is within 40 + 35.4 of its centre
    const reach = 40 + 25 * Math.SQRT2;
    const hits = landing.filter((p) => Math.hypot(p.x - 1000, p.y - 1000) <= reach).length;
    expect(hits).toBeGreaterThanOrEqual(1);
    expect(bank.slots.body!.health).toBe(700 - 100 * hits);
  });
});

describe('the paradrop (container.parachute)', () => {
  it('five Rangers each ride a parachute: freefall until 25 below the drop, open, land on the target, owned by the caster, unhurt', () => {
    const { w } = strike('paradrop');
    w.step(500);
    const rangers = w.world.objects().filter((o) => o.template.id === 'fxa.Ranger');
    expect(rangers).toHaveLength(5);
    for (const r of rangers) {
      expect(r.owner).toBe(1);
      expect(r.containedBy).toBeNull();
      expect(r.slots.body!.health).toBe(100);
      // ParachuteDirectly: they steer to the target (1000, 1000); CloseEnoughDist 10 of the landing override
      expect(Math.hypot(r.pos.x - 1000, r.pos.y - 1000)).toBeLessThan(60);
      expect(r.pos.z).toBeCloseTo(0, 1);
    }
    // the chutes are gone (each died on touching the ground)
    expect(w.world.objects().filter((o) => o.template.id === 'fxa.Chute')).toHaveLength(0);
  });
});

describe('the paradrop with the real shape of the stock data (a zero-slot chute, a plane that lists no chute kind)', () => {
  // zh.AmericaParachute has KindOf PARACHUTE and TransportSlotCount 0; zh.AmericaJetCargoPlane's TransportContain allows INFANTRY VEHICLE DOZER PROJECTILE PARACHUTABLE.
  // EA TransportContain::isValidContainerFor judges the first object INSIDE a special zero-slot container (TransportContain.cpp 171-183), so the plane takes the chute with its Ranger.
  const real = (r: ReturnType<typeof import('../fixtures/m6bEngine').m6bRuleset>) => {
    const clone = structuredClone(r) as ReturnType<typeof import('../fixtures/m6bEngine').m6bRuleset>;
    for (const o of clone.objects ?? []) {
      if (o.id === 'fxa.Chute') o.transportSlots = 0;
      if (o.id === 'fxa.CargoPlane' || o.id === 'fxa.Bomber') for (const c of o.components ?? []) if (c.type === 'container.transport') (c.config as { allowInsideKindOf: string[] }).allowInsideKindOf = ['projectile', 'infantry'];
    }
    return clone;
  };

  it('PD1 the aircraft carries the parachutes and drops the Rangers over the target, not at the place it was made', () => {
    const w = m6bAWorld({ sciences: ['fxa.SciStrike'], extend: real });
    const center = w.spawn('fxa.DropCenter', 1, 200, 200);
    w.step(99 - w.world.tick);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [center.id], power: 'fxa.PowerParadrop', pos: { x: 1000, y: 1000 } });
    w.step(30); // the aircraft is made at the edge at tick 100 (-675 behind it); a payload dropped at once would already be on the ground there
    const rangers = w.world.objects().filter((o) => o.template.id === 'fxa.Ranger');
    expect(rangers).toHaveLength(5);
    for (const r of rangers) {
      expect(r.containedBy).not.toBeNull(); // still inside its chute, the chute inside the aircraft: nobody has been released yet
      expect(r.pos.z).toBeGreaterThan(50);
    }
    expect(w.world.objects().find((o) => o.template.id === 'fxa.Bomber')?.slots.contain?.passengers()).toHaveLength(5); // the five chutes ride in the aircraft
    w.step(500);
    const landed = w.world.objects().filter((o) => o.template.id === 'fxa.Ranger');
    expect(landed).toHaveLength(5); // a chute let go at the edge lands off the map and its Ranger dies there
    for (const r of landed) {
      expect(Math.hypot(r.pos.x - 1000, r.pos.y - 1000)).toBeLessThan(60);
      expect(r.slots.body!.health).toBe(100);
    }
  });
});
