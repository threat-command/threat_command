// m6-b-raptor-sortie (plan section 8): a Raptor is built at an airfield, parks in slot 1, takes off from runway 1, attacks a target 1,500 away with its whole
// clip, flies home, lands, taxis to its slot, parks and reloads. Expectations are arithmetic from the fixture data (tests/fixtures/skirmishB.ts), never read
// from a run: clip 4, 5 ticks between shots, reload 8 s = 240 ticks, climb and landing as the physics gives them within bounds.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { weaponsOf } from '../../src/combat';
import { jetControlOf } from '../../src/ai/jet';
import { parkingOf } from '../../src/airfield';
import type { ParkingRuntime } from '../../src/airfield';
import { airWorld } from './airWorld';
import type { AirWorld } from './airWorld';

const CLIP = 4;
const RELOAD_TICKS = 240;
const AIRFIELD = { x: 500, y: 500 };
const TARGET = { x: 2000, y: 500 }; // 1,500 away

interface Run {
  w: AirWorld;
  af: SimObject;
  jet: SimObject;
  target: SimObject;
  pp: ParkingRuntime;
  /** Tick of the first event of a type at or after `from`. */
  at(type: SimEvent['type'], from?: number): number;
}

function build(): Run {
  const w = airWorld();
  w.create('fx.PowerPlant', 1, 300, 300);
  w.create('fx.SupplyCenter', 1, 400, 300);
  const af = w.create('fxb.Airfield', 1, AIRFIELD.x, AIRFIELD.y);
  const target = w.create('fxb.HeavyDummy', 2, TARGET.x, TARGET.y);
  const pp = parkingOf(af) as ParkingRuntime;
  w.world.enqueue({ type: 'train', player: 1, objects: [af.id], template: 'fxb.Raptor' });
  const first = w.until(() => w.events.some((e) => e.type === 'parked'), 600);
  expect(first.ok).toBe(true);
  const jet = w.world.objects().find((o) => o.template.id === 'fxb.Raptor') as SimObject;
  return {
    w, af, jet, target, pp,
    at: (type, from = 0) => (w.events.find((e) => e.type === type && e.tick >= from) as SimEvent).tick,
  };
}

describe('m6-b-raptor-sortie', () => {
  it('the new Raptor parks in the first slot and is full of ammo', () => {
    const { jet, pp } = build();
    expect(pp.spaceIndex(jet.id)).toBe(0);
    expect(weaponsOf(jet)!.ammoOf('primary')).toEqual({ remaining: CLIP, clipSize: CLIP });
    expect(jet.layer).toBe('ground');
  });

  it('attacks a tank 1,500 away: takes off from runway 1 (y = 470), fires exactly one clip, comes back, lands, parks and is reloaded within the reload time', () => {
    const { w, jet, target } = build();
    const orderTick = w.world.tick;
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [jet.id], target: target.id });
    // take-off: the roll is on the runway of its slot, y = 500 - 30
    let rollY = Number.NaN;
    const done = w.until(() => {
      if (Number.isNaN(rollY) && w.events.some((e) => e.type === 'tookOff')) rollY = jet.pos.y;
      return w.events.filter((e) => e.type === 'parked').length === 2;
    }, 1800);
    expect(done.ok).toBe(true);
    const tookOff = w.events.filter((e) => e.type === 'tookOff');
    const fired = w.events.filter((e) => e.type === 'weaponFired');
    const landed = w.events.filter((e) => e.type === 'landed');
    expect(tookOff).toHaveLength(1);
    expect(tookOff[0]).toMatchObject({ aircraft: jet.id, airfield: 3 });
    expect(Math.abs(rollY - 470)).toBeLessThan(8); // runway 0 of the airfield: local y = -30
    expect(fired).toHaveLength(CLIP); // one clip per sortie
    expect(fired.every((e) => e.type === 'weaponFired' && e.source === jet.id && e.target.kind === 'object' && e.target.id === target.id)).toBe(true);
    // the shots are 5 ticks apart (150 ms), and all happen between take-off and landing
    const ticks = fired.map((e) => e.tick);
    for (let i = 1; i < ticks.length; i++) expect((ticks[i] as number) - (ticks[i - 1] as number)).toBe(5);
    expect(ticks[0]).toBeGreaterThan((tookOff[0] as SimEvent).tick);
    expect(landed).toHaveLength(1);
    expect((landed[0] as SimEvent).tick).toBeGreaterThan(ticks[CLIP - 1] as number);
    // events in order: take-off, shots, landing, parking
    const parkedAgain = w.events.filter((e) => e.type === 'parked')[1] as SimEvent;
    expect(parkedAgain.tick).toBeGreaterThan((landed[0] as SimEvent).tick);
    // 1,500 away at 6 per tick: over the target after about 250 ticks, a sortie is well under 1,800
    expect(ticks[0]).toBeGreaterThan(orderTick + 200);
    // reloaded within the clip reload time of arriving at its slot (an empty clip: the whole 240 ticks)
    expect(weaponsOf(jet)!.ammoOf('primary').remaining).toBeLessThan(CLIP + 1);
    const reloaded = w.until(() => weaponsOf(jet)!.ammoOf('primary').remaining === CLIP, RELOAD_TICKS + 10);
    expect(reloaded.ok).toBe(true);
    expect(w.world.tick - parkedAgain.tick).toBeLessThanOrEqual(RELOAD_TICKS);
    expect(w.world.tick - parkedAgain.tick).toBeGreaterThanOrEqual(RELOAD_TICKS - 5); // and not instantly
    // it is back in the same slot, on the ground, the target took the four hits
    expect(jet.layer).toBe('ground');
    expect(jet.pos.z).toBeCloseTo(0, 3);
    expect(target.slots.body!.health).toBe(100000 - CLIP * 40);
  });

  it('the jet is in the air between take-off and landing (airborne target, layer air) and on the ground otherwise', () => {
    const { w, jet, target } = build();
    expect(jet.pos.z).toBe(0);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [jet.id], target: target.id });
    let sawAir = false;
    let wasAirAfterLanding = false;
    w.until(() => {
      if (jet.layer === 'air' && jet.pos.z > 30 && jet.status !== undefined) sawAir = true;
      if (w.events.some((e) => e.type === 'landed') && jet.layer === 'air') wasAirAfterLanding = true;
      return w.events.filter((e) => e.type === 'parked').length === 2;
    }, 1800);
    expect(sawAir).toBe(true);
    expect(wasAirAfterLanding).toBe(false);
  });

  it('a second sortie from the same slot works the same (the runway and slot reservations are released)', () => {
    const { w, jet, target, pp } = build();
    for (let sortie = 1; sortie <= 2; sortie++) {
      const before = w.events.filter((e) => e.type === 'parked').length;
      w.world.enqueue({ type: 'attackObject', player: 1, objects: [jet.id], target: target.id });
      expect(w.until(() => w.events.filter((e) => e.type === 'parked').length === before + 1, 1800).ok).toBe(true);
      w.run(RELOAD_TICKS + 5);
      expect(weaponsOf(jet)!.ammoOf('primary').remaining).toBe(CLIP);
      expect(pp.spaceIndex(jet.id)).toBe(0);
      expect(pp.runwayReservation(0)).toBe(0);
    }
    expect(w.events.filter((e) => e.type === 'weaponFired')).toHaveLength(2 * CLIP);
  });

  it('is deterministic: two worlds from the same seed fly the same sortie to the same hash', () => {
    const hashOf = (): number => {
      const { w, jet, target } = build();
      w.world.enqueue({ type: 'attackObject', player: 1, objects: [jet.id], target: target.id });
      w.run(1200);
      return w.world.hash();
    };
    expect(hashOf()).toBe(hashOf());
  });

  it('the flight sequence has a name the debug overlay can read', () => {
    const { w, jet, target } = build();
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [jet.id], target: target.id });
    const seen = new Set<string>();
    w.until(() => {
      const s = jetControlOf(jet)?.currentFlightState();
      if (s !== null && s !== undefined) seen.add(s);
      return w.events.filter((e) => e.type === 'parked').length === 2;
    }, 1800);
    // (the wait for a free runway lasts under a tick when the runway is free, so it is not seen between ticks)
    expect([...seen]).toEqual(expect.arrayContaining(['taxiToTakeoff', 'pauseBeforeTakeoff', 'takingOff', 'returning', 'landingAwait', 'landing', 'taxiFromLanding', 'orient', 'reload']));
  });
});
