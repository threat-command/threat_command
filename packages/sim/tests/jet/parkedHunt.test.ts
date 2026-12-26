// air-min-height: a jet that is parked or still taxiing must not be sent across the map on its taxi locomotor by a seek order.
// Found in a 2050 computer match: a freshly built Shrike got an attack-move, then the AI's `hunt` one tick later. `hunt` went through `AiSlot.run`, which the jet's slot wrapper did not
// cover, so it replaced the take-off sequence and the Shrike drove 1,700 units over the ground at taxi speed (height 0, never airborne) for a hundred seconds.
// The rule is 2050 only (Zero Hour's recorded computer-player matches replay the old behaviour): the 2050 cases run on a real 2050 jet, the last case on the Zero Hour-like fixture jet.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject, World } from '../../src';
import { jetControlOf } from '../../src/ai/jet';
import { u2050World } from '../fixtures/u2050';
import { airWorld } from './airWorld';

const TAXI_SPEED = 2.5; // the fixture's taxi set is well under this per tick; a Raptor in flight does 6
const LOW = 5;

interface Parked {
  w: { world: World; events: SimEvent[]; run(n: number): unknown };
  until(done: () => boolean, max: number): boolean;
  jet: SimObject;
  owner: number;
}

/** A jet just built at its airfield with an enemy `target` away from it: a real 2050 jet (`u2050.Flint`, the 2050 ruleset), or the Zero Hour-like fixture jet (`fxb.Raptor`). */
function parkedJet(kind: '2050' | 'zeroHour', target = { x: 2000, y: 500 }): Parked {
  if (kind === '2050') {
    const w = u2050World(1);
    w.make('u2050.FusionPlant', 2, 300, 300);
    w.make('u2050.SupplyYard', 2, 400, 300);
    const airfield = w.make('u2050.Airstrip', 2, 500, 500);
    w.make('u2050.Depot', 1, target.x, target.y);
    w.world.enqueue({ type: 'train', player: 2, objects: [airfield.id], template: 'u2050.Flint' });
    expect(w.until(() => w.events.some((e) => e.type === 'parked'), 900)).toBe(true);
    return { w, until: (d, m) => w.until(d, m), jet: w.world.objects().find((o) => o.template.id === 'u2050.Flint') as SimObject, owner: 2 };
  }
  const w = airWorld();
  w.create('fx.PowerPlant', 1, 300, 300);
  w.create('fx.SupplyCenter', 1, 400, 300);
  w.create('fxb.Airfield', 1, 500, 500);
  w.create('fxb.HeavyDummy', 2, target.x, target.y);
  w.world.enqueue({ type: 'train', player: 1, objects: [w.world.objects().find((o) => o.template.id === 'fxb.Airfield')!.id], template: 'fxb.Raptor' });
  expect(w.until(() => w.events.some((e) => e.type === 'parked'), 600).ok).toBe(true);
  return { w, until: (d, m) => w.until(d, m).ok, jet: w.world.objects().find((o) => o.template.id === 'fxb.Raptor') as SimObject, owner: 1 };
}

describe('a seek order to a 2050 jet that is still on the ground', () => {
  it('(attack-move, then hunt a tick later) takes the jet off the runway; it never drives across the ground at speed', () => {
    const { w, jet, owner } = parkedJet('2050', { x: 800, y: 500 }); // an enemy in sight, so the hunt has something to chase
    w.world.enqueue({ type: 'attackMove', player: owner, objects: [jet.id], to: { x: 2000, y: 500 } });
    w.run(1);
    w.world.enqueue({ type: 'hunt', player: owner, objects: [jet.id] });
    w.run(2);
    // the hunt did not replace the take-off: the jet is still taxiing out (or already rolling), allowed to fly only once it is up
    expect(jetControlOf(jet)!.takeoffOrLandingInProgress()).toBe(true);
    expect(jetControlOf(jet)!.currentFlightState()).not.toBeNull();
    let fastLow = 0;
    let lowTravel = 0;
    let airborne = false;
    for (let i = 0; i < 1200; i++) {
      w.run(1);
      const v = jet.slots.physics!.velocity;
      const h = jet.pos.z - w.world.services.terrain.heightAt(jet.pos.x, jet.pos.y);
      if (!airborne && h < LOW) lowTravel = Math.max(lowTravel, Math.hypot(jet.pos.x - 500, jet.pos.y - 500));
      if (!airborne && Math.hypot(v.x, v.y) > TAXI_SPEED && h < LOW) fastLow++;
      if (h > 30) airborne = true;
    }
    expect(w.events.some((e) => e.type === 'tookOff')).toBe(true);
    expect(airborne).toBe(true);
    // before it first leaves the ground it stays on the runway: a take-off roll is fast but short, a hunt on the taxi locomotor covered the map
    expect(lowTravel).toBeLessThan(150);
    expect(fastLow).toBeLessThan(80);
    // the controller is back in a sane state: it either flies or is parked, never "on the ground with permission to roam"
    const c = jetControlOf(jet)!;
    expect(c.allowAir || c.currentFlightState() !== null || !c.hasPending).toBe(true);
  });

  it('a hunt given to a parked jet alone still lifts it off: it does not sit on the pad forever', () => {
    const { w, until, jet, owner } = parkedJet('2050');
    w.world.enqueue({ type: 'hunt', player: owner, objects: [jet.id] });
    expect(until(() => w.events.some((e) => e.type === 'tookOff'), 900)).toBe(true);
  });
});

describe('a seek order to a Zero Hour jet that is still on the ground', () => {
  it('runs at once, replacing the take-off (the behaviour Zero Hour recorded matches replay)', () => {
    const { w, jet, owner } = parkedJet('zeroHour', { x: 800, y: 500 });
    w.world.enqueue({ type: 'attackMove', player: owner, objects: [jet.id], to: { x: 2000, y: 500 } });
    w.run(1);
    w.world.enqueue({ type: 'hunt', player: owner, objects: [jet.id] });
    w.run(2);
    expect(jetControlOf(jet)!.takeoffOrLandingInProgress()).toBe(false); // the 2050 rule would have kept the take-off going
  });
});
