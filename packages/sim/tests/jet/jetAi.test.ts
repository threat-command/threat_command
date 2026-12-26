// ai.jet: what a jet does with orders and with itself. Spec: docs/components/jet-ai.md (the EA states are named there).
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { weaponsOf } from '../../src/combat';
import { jetControlOf } from '../../src/ai/jet';
import { parkingOf } from '../../src/airfield';
import type { ParkingRuntime } from '../../src/airfield';
import { airWorld } from './airWorld';
import type { AirWorld } from './airWorld';

const ev = <T extends SimEvent['type']>(w: AirWorld, type: T): Extract<SimEvent, { type: T }>[] => w.events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const flightState = (o: SimObject): string | null | undefined => jetControlOf(o)?.currentFlightState();

/** A world with an airfield at (500, 500) and `n` jets of `template` parked on it, produced the proper way. */
function parked(template = 'fxb.Raptor', n = 1, at = { x: 500, y: 500 }): { w: AirWorld; af: SimObject; jets: SimObject[]; pp: ParkingRuntime } {
  const w = airWorld();
  w.create('fx.PowerPlant', 1, 300, 300);
  w.create('fx.SupplyCenter', 1, 400, 300);
  const af = w.create('fxb.Airfield', 1, at.x, at.y);
  const pp = parkingOf(af) as ParkingRuntime;
  w.world.enqueue({ type: 'train', player: 1, objects: [af.id], template, count: n });
  w.until(() => ev(w, 'parked').length === n, n * 360 + 200);
  const jets = w.world.objects().filter((o) => o.template.id === template);
  expect(jets).toHaveLength(n);
  return { w, af, jets, pp };
}

describe('orders to a parked jet', () => {
  it('a move order takes the jet off first: the order waits as the pending command, then the jet flies to the spot', () => {
    const { w, jets } = parked();
    const jet = jets[0] as SimObject;
    w.world.enqueue({ type: 'move', player: 1, objects: [jet.id], to: { x: 1500, y: 900 } });
    w.run(2);
    expect(jet.slots.ai!.isIdle()).toBe(false); // an idle jet that has an order waiting is not idle
    expect(jet.pos.z).toBe(0);
    expect(flightState(jet)).not.toBeNull();
    w.run(400);
    expect(ev(w, 'tookOff')).toHaveLength(1);
    expect(Math.hypot(jet.pos.x - 1500, jet.pos.y - 900)).toBeLessThan(150); // it arrived (a jet circles round a spot it was sent to)
    expect(jet.pos.z).toBeGreaterThan(30);
  });

  it('an order given during the take-off roll does not interrupt it: it is the new pending order, run when the take-off ends', () => {
    const { w, jets } = parked();
    const jet = jets[0] as SimObject;
    w.world.enqueue({ type: 'move', player: 1, objects: [jet.id], to: { x: 1500, y: 900 } });
    w.until(() => flightState(jet) === 'takingOff', 400);
    expect(flightState(jet)).toBe('takingOff');
    w.world.enqueue({ type: 'move', player: 1, objects: [jet.id], to: { x: 900, y: 1500 } });
    w.run(1);
    expect(flightState(jet)).toBe('takingOff');
    w.run(300);
    expect(ev(w, 'tookOff')).toHaveLength(1);
    expect(Math.hypot(jet.pos.x - 900, jet.pos.y - 1500)).toBeLessThan(150); // the last order won
  });

  it('a stop given to a jet in the air sends it home to land (EA: idle while airborne returns for landing)', () => {
    const { w, jets } = parked();
    const jet = jets[0] as SimObject;
    w.world.enqueue({ type: 'move', player: 1, objects: [jet.id], to: { x: 1500, y: 900 } });
    w.run(450);
    expect(jet.pos.z).toBeGreaterThan(30);
    w.world.enqueue({ type: 'stop', player: 1, objects: [jet.id] });
    const landed = w.until(() => ev(w, 'landed').length === 1, 900);
    expect(landed.ok).toBe(true);
    expect(w.until(() => ev(w, 'parked').length === 2, 400).ok).toBe(true);
    expect(jet.layer).toBe('ground');
  });

  it('a new order cancels the return: a jet going home that is told to move goes there instead', () => {
    const { w, jets } = parked();
    const jet = jets[0] as SimObject;
    w.world.enqueue({ type: 'move', player: 1, objects: [jet.id], to: { x: 1500, y: 900 } });
    w.run(450);
    w.world.enqueue({ type: 'stop', player: 1, objects: [jet.id] });
    w.run(60);
    expect(flightState(jet)).toBe('returning');
    w.world.enqueue({ type: 'move', player: 1, objects: [jet.id], to: { x: 2200, y: 2200 } });
    w.run(1);
    expect(flightState(jet)).toBeNull();
    w.run(500);
    expect(Math.hypot(jet.pos.x - 2200, jet.pos.y - 2200)).toBeLessThan(100);
    expect(ev(w, 'landed')).toHaveLength(0);
  });

  it('a jet told to idle while it is reloading finishes reloading first', () => {
    const { w, jets } = parked();
    const jet = jets[0] as SimObject;
    weaponsOf(jet)!.setClipPercentFull('primary', 0, true); // empty: reload takes 240 ticks
    jetControlOf(jet)!.startFlight('reload');
    w.run(2);
    expect(flightState(jet)).toBe('reload');
    w.world.enqueue({ type: 'stop', player: 1, objects: [jet.id] });
    w.run(100);
    expect(flightState(jet)).toBe('reload');
    w.run(200);
    expect(weaponsOf(jet)!.ammoOf('primary').remaining).toBe(4);
    expect(flightState(jet)).toBeNull();
  });
});

describe('a jet that has nothing to do goes home after its idle time (ReturnToBaseIdleTime)', () => {
  it('lands 2 s after it stopped flying about, at the airfield it came from', () => {
    const { w, jets } = parked('fxb.IdleRaptor');
    const jet = jets[0] as SimObject;
    w.world.enqueue({ type: 'move', player: 1, objects: [jet.id], to: { x: 1200, y: 800 } });
    w.run(400);
    expect(ev(w, 'landed')).toHaveLength(0);
    const done = w.until(() => ev(w, 'landed').length === 1, 1200);
    expect(done.ok).toBe(true);
    expect(jet.producer).toBe(3);
  });

  it('a jet without an idle time circles where it was sent and stays up', () => {
    const { w, jets } = parked();
    const jet = jets[0] as SimObject;
    w.world.enqueue({ type: 'move', player: 1, objects: [jet.id], to: { x: 1200, y: 800 } });
    w.run(1000);
    expect(ev(w, 'landed')).toHaveLength(0);
    expect(jet.pos.z).toBeGreaterThan(30);
    expect(Math.hypot(jet.pos.x - 1200, jet.pos.y - 800)).toBeLessThan(250);
  });
});

describe('two jets share a runway', () => {
  it('the second takes the runway only when the first hands it over: it rolls after the first, behind it, and never on top of it', () => {
    const { w, jets, pp } = parked('fxb.Raptor', 2);
    const [a, b] = jets as [SimObject, SimObject];
    expect([pp.spaceIndex(a.id), pp.spaceIndex(b.id)]).toEqual([0, 1]); // both feed runway 0 (y = 470)
    w.world.enqueue({ type: 'move', player: 1, objects: [a.id, b.id], to: { x: 1800, y: 900 } });
    let aRolls = 0;
    let bRolls = 0;
    let closest = Infinity;
    let holderWhileBTaxis = -1;
    w.until(() => {
      if (aRolls === 0 && flightState(a) === 'takingOff') aRolls = w.world.tick;
      if (bRolls === 0 && flightState(b) === 'takingOff') bRolls = w.world.tick;
      if (flightState(b) === 'taxiToTakeoff' && holderWhileBTaxis < 0) holderWhileBTaxis = pp.runwayReservation(0);
      if (a.pos.z < 5 && b.pos.z < 5) closest = Math.min(closest, Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y));
      return ev(w, 'tookOff').length === 2;
    }, 1200);
    expect(ev(w, 'tookOff')).toHaveLength(2);
    expect(aRolls).toBeGreaterThan(0);
    expect(bRolls).toBeGreaterThan(aRolls); // B's roll begins after A's
    const [t1, t2] = ev(w, 'tookOff').map((e) => e.tick) as [number, number];
    expect(ev(w, 'tookOff')[0]!.aircraft).toBe(a.id);
    expect(t2 - t1).toBeLessThan(150); // the next in line goes as soon as the first is away, not after it has landed
    expect(closest).toBeGreaterThan(5); // taxiing aircraft pass close to each other (they may path through units), but never share a spot
    // B was queued: while it taxied the runway was held by A or by B itself (handed over), never free-for-all
    expect([a.id, b.id]).toContain(holderWhileBTaxis);
  });
});

describe('the airfield is gone', () => {
  it('a jet returning to a destroyed airfield lands at another one and makes it its home', () => {
    const { w, jets, af } = parked();
    const jet = jets[0] as SimObject;
    const second = w.create('fxb.Airfield', 1, 500, 1500);
    const target = w.create('fxb.HeavyDummy', 2, 2000, 500);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [jet.id], target: target.id });
    w.until(() => weaponsOf(jet)!.ammoOf('primary').remaining === 0, 600);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [af.id] });
    const done = w.until(() => ev(w, 'landed').length === 1, 1500);
    expect(done.ok).toBe(true);
    expect(jet.producer).toBe(second.id);
    expect(ev(w, 'landed')[0]).toMatchObject({ aircraft: jet.id, airfield: second.id });
    expect(Math.abs(jet.pos.y - 1470)).toBeLessThan(20); // on the second airfield's runway
  });

  it('with no airfield left an out-of-ammo jet circles the old one and loses 10 % of its health a second', () => {
    const { w, jets, af } = parked('fxb.FuelRaptor');
    const jet = jets[0] as SimObject;
    const target = w.create('fxb.HeavyDummy', 2, 2000, 500);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [jet.id], target: target.id });
    w.until(() => weaponsOf(jet)!.ammoOf('primary').remaining === 0, 600);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [af.id] });
    w.until(() => flightState(jet) === 'circleDead', 600);
    expect(flightState(jet)).toBe('circleDead');
    const hp0 = jet.slots.body!.health;
    w.run(60); // 2 s
    const lost = hp0 - jet.slots.body!.health;
    expect(lost).toBeCloseTo(0.1 * 160 * 2, 0); // 10 % of 160 a second
    expect(jet.pos.z).toBeGreaterThan(30);
    expect(Math.hypot(jet.pos.x - 500, jet.pos.y - 500)).toBeLessThan(500);
  });

  it('a new airfield appearing rescues it: the circling jet finds it within a second and lands', () => {
    const { w, jets, af } = parked('fxb.FuelRaptor');
    const jet = jets[0] as SimObject;
    const target = w.create('fxb.HeavyDummy', 2, 2000, 500);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [jet.id], target: target.id });
    w.until(() => weaponsOf(jet)!.ammoOf('primary').remaining === 0, 600);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [af.id] });
    w.until(() => flightState(jet) === 'circleDead', 600);
    const fresh = w.create('fxb.Airfield', 1, 1200, 500);
    expect(w.until(() => ev(w, 'landed').length === 1, 600).ok).toBe(true);
    expect(jet.producer).toBe(fresh.id);
    expect(jet.slots.body!.health).toBeGreaterThan(0);
  });
});

describe('a jet that was placed in the air, with no airfield', () => {
  it('flies at once: an order needs no take-off', () => {
    const w = airWorld();
    const jet = w.create('fxb.Raptor', 1, 1000, 1000, 60);
    expect(jet.layer).toBe('air');
    jet.slots.physics!.velocity.x = 3;
    w.world.enqueue({ type: 'move', player: 1, objects: [jet.id], to: { x: 1800, y: 1000 } });
    w.run(300);
    expect(ev(w, 'tookOff')).toHaveLength(0);
    expect(Math.hypot(jet.pos.x - 1800, jet.pos.y - 1000)).toBeLessThan(120);
    expect(flightState(jet)).toBeNull();
  });
});

describe('landing on command', () => {
  it('an enter order on an airfield lands the jet there (a second airfield: it moves its home)', () => {
    const { w, jets } = parked();
    const jet = jets[0] as SimObject;
    const other = w.create('fxb.Airfield', 1, 1500, 1500);
    w.world.enqueue({ type: 'move', player: 1, objects: [jet.id], to: { x: 1200, y: 1200 } });
    w.run(450);
    jet.slots.ai!.enter(other.id, 'player');
    expect(w.until(() => ev(w, 'landed').length === 1, 900).ok).toBe(true);
    expect(jet.producer).toBe(other.id);
    expect(ev(w, 'landed')[0]).toMatchObject({ airfield: other.id });
  });
});
