// A helicopter produced at the helipad (HeliPark01): no slot, no runway, a vertical take-off, lands beside the airfield, healed on the pad.
// Spec: docs/components/jet-ai.md (the helicopter flows), docs/components/parking-place.md
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { jetControlOf } from '../../src/ai/jet';
import { parkingOf } from '../../src/airfield';
import type { ParkingRuntime } from '../../src/airfield';
import { airWorld } from './airWorld';
import type { AirWorld } from './airWorld';

const ev = <T extends SimEvent['type']>(w: AirWorld, type: T): Extract<SimEvent, { type: T }>[] => w.events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

function padHeli(): { w: AirWorld; af: SimObject; heli: SimObject } {
  const w = airWorld();
  w.create('fx.PowerPlant', 1, 300, 300);
  w.create('fx.SupplyCenter', 1, 400, 300);
  const af = w.create('fxb.Airfield', 1, 500, 500);
  w.world.enqueue({ type: 'train', player: 1, objects: [af.id], template: 'fxb.PadHeli', count: 1 });
  w.until(() => w.world.objects().some((o) => o.template.id === 'fxb.PadHeli'), 600);
  w.run(120);
  const heli = w.world.objects().find((o) => o.template.id === 'fxb.PadHeli') as SimObject;
  return { w, af, heli };
}

describe('a helicopter built at the pad', () => {
  it('appears on the pad at the airfield, takes no parking slot, and rises to its hover height above the pad', () => {
    const { w, af, heli } = padHeli();
    const pp = parkingOf(af) as ParkingRuntime;
    expect(pp.spaceIndex(heli.id)).toBe(-1);
    expect(Math.hypot(heli.pos.x - af.pos.x, heli.pos.y - af.pos.y)).toBeLessThan(2);
    expect(heli.pos.z).toBeCloseTo(50, 0); // HeliLoco preferred height 50
    expect(ev(w, 'parked')).toHaveLength(0); // no slot, so no parked event; and no runway was used
    expect(ev(w, 'tookOff')).toHaveLength(0);
    expect(heli.producer).toBe(af.id);
  });

  it('flies where it is sent and hovers there: a helicopter holds a spot where a jet circles it', () => {
    const { w, heli } = padHeli();
    w.world.enqueue({ type: 'move', player: 1, objects: [heli.id], to: { x: 1400, y: 900 } });
    w.run(500);
    expect(Math.hypot(heli.pos.x - 1400, heli.pos.y - 900)).toBeLessThan(20);
    expect(heli.pos.z).toBeCloseTo(50, 0);
    // it stays put on a stop: a helicopter with nothing to do hovers (only a jet goes home)
    w.world.enqueue({ type: 'stop', player: 1, objects: [heli.id] });
    w.run(300);
    expect(Math.hypot(heli.pos.x - 1400, heli.pos.y - 900)).toBeLessThan(20);
    expect(ev(w, 'landed')).toHaveLength(0);
  });

  it('an enter order on the airfield sends it home to land, reload, and (healthy) take off again at once', () => {
    const { w, af, heli } = padHeli();
    w.world.enqueue({ type: 'move', player: 1, objects: [heli.id], to: { x: 1000, y: 800 } });
    w.run(300);
    w.world.enqueue({ type: 'enter', player: 1, objects: [heli.id], target: af.id });
    w.run(2);
    expect(jetControlOf(heli)?.currentFlightState()).toBe('returning');
    expect(w.until(() => ev(w, 'landed').length === 1, 900).ok).toBe(true);
    expect(Math.hypot(heli.pos.x - af.pos.x, heli.pos.y - af.pos.y)).toBeLessThan(80); // beside the airfield
    expect(heli.pos.z).toBeLessThan(5);
    expect(ev(w, 'landed')[0]).toMatchObject({ airfield: af.id });
    // not damaged: nothing to heal, so it goes up again once it has reloaded
    expect(w.until(() => ev(w, 'tookOff').length === 1, 200).ok).toBe(true);
    w.run(100);
    expect(heli.pos.z).toBeGreaterThan(40);
  });

  it('a damaged helicopter stays on the pad and heals at the airfield rate (10 hp a second) until it is whole, then takes off', () => {
    const { w, af, heli } = padHeli();
    const body = heli.slots.body!;
    w.world.enqueue({ type: 'move', player: 1, objects: [heli.id], to: { x: 1000, y: 800 } });
    w.run(300);
    w.world.damage(heli.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 40, weapon: null });
    const hurt = body.health;
    expect(hurt).toBe(body.maxHealth - 40);
    w.world.enqueue({ type: 'enter', player: 1, objects: [heli.id], target: af.id });
    expect(w.until(() => ev(w, 'landed').length === 1, 900).ok).toBe(true);
    const landedAt = w.world.tick;
    w.run(60);
    expect(heli.pos.z).toBeLessThan(5);
    const gained = body.health - hurt;
    expect(gained).toBeGreaterThan(0); // healing began on the pad ...
    expect(gained).toBeLessThanOrEqual(20); // ... at 10 hp a second (2 hp every 6 ticks), within the second it landed in
    // 40 hp takes 4 s = 120 ticks on the pad; it lifts off after that
    expect(w.until(() => ev(w, 'tookOff').length === 1, 400).ok).toBe(true);
    expect(body.health).toBe(body.maxHealth);
    expect(w.world.tick - landedAt).toBeGreaterThanOrEqual(110);
    expect(w.world.tick - landedAt).toBeLessThanOrEqual(200);
  });
});

describe('a helicopter that no airfield made', () => {
  it('behaves as in Milestone 4: it flies at once on an order, and hovers where it ends up', () => {
    const w = airWorld();
    const heli = w.create('fxb.PadHeli', 1, 600, 600, 0);
    w.world.enqueue({ type: 'move', player: 1, objects: [heli.id], to: { x: 1200, y: 600 } });
    w.run(400);
    expect(Math.hypot(heli.pos.x - 1200, heli.pos.y - 600)).toBeLessThan(20);
    expect(heli.pos.z).toBeGreaterThan(30);
  });
});
