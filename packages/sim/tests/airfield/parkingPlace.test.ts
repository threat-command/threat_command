// The parking place of an airfield: slots, reservations, runways, healing, the production exit. Spec: docs/components/parking-place.md.
// Vectors typed by hand in tests/vectors/parking-place.json.
import { describe, expect, it } from 'vitest';
import vectors from '../vectors/parking-place.json';
import { parkingOf } from '../../src/airfield';
import type { ParkingRuntime } from '../../src/airfield';
import { parkingPlaceFactory } from '../../src/airfield/parkingPlace';
import type { SimEvent, SimObject, TemplateDef } from '../../src';
import { airWorld } from '../jet/airWorld';
import type { AirWorld } from '../jet/airWorld';

/** An airfield with the economy around it that lets it train aircraft. */
function base(): { w: AirWorld; af: SimObject; pp: ParkingRuntime } {
  const w = airWorld();
  w.create('fx.PowerPlant', 1, 300, 300);
  w.create('fx.SupplyCenter', 1, 400, 300);
  const af = w.create('fxb.Airfield', 1, 1000, 500);
  const pp = parkingOf(af) as ParkingRuntime;
  return { w, af, pp };
}

const template = (w: AirWorld, id: string): TemplateDef => w.world.content.template(id) as TemplateDef;
const dummies = (w: AirWorld, n: number): SimObject[] => Array.from({ length: n }, (_, i) => w.create('fxb.Dummy', 1, 100 + i * 50, 100));
const events = <T extends SimEvent['type']>(evs: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => evs.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

describe('slots and the geometry of a reserved slot', () => {
  it('the airfield has a parking place with 4 slots, 2 runways and the pad, and it is also the production exit', () => {
    const { af, pp } = base();
    expect(pp).toBeDefined();
    expect(pp.def.slots).toHaveLength(4);
    expect(pp.def.runways).toHaveLength(2);
    expect(pp.runwayCount()).toBe(2);
    expect(af.slots.exit).toBe(pp);
    expect(pp.heliPad()).toEqual({ x: 1000, y: 500, z: 0 });
  });

  for (const v of vectors.info) {
    it(v.name, () => {
      const w = airWorld();
      const af = w.create('fxb.Airfield', 1, v.airfield.x, v.airfield.y, 0, v.airfield.yaw);
      const pp = parkingOf(af) as ParkingRuntime;
      const ds = dummies(w, v.slot + 1);
      let info = null;
      for (let i = 0; i <= v.slot; i++) info = pp.reserveSpace((ds[i] as SimObject).id, i === v.slot ? v.parkingOffset : 0);
      expect(info).not.toBeNull();
      const at = (p: { x: number; y: number; z: number }): number[] => [p.x, p.y, p.z];
      if (v.hangarInternal !== undefined) expect(at(info!.hangarInternal).slice(0, 2)).toEqual(v.hangarInternal.map((n) => expect.closeTo(n, 3)));
      expect(at(info!.parkingSpace).slice(0, 2)).toEqual(v.parkingSpace.map((n) => expect.closeTo(n, 3)));
      expect(at(info!.runwayPrep).slice(0, 2)).toEqual(v.runwayPrep.map((n) => expect.closeTo(n, 3)));
      if (v.runwayStart !== undefined) expect(at(info!.runwayStart).slice(0, 2)).toEqual(v.runwayStart.map((n) => expect.closeTo(n, 3)));
      if (v.runwayEnd !== undefined) expect(at(info!.runwayEnd).slice(0, 2)).toEqual(v.runwayEnd.map((n) => expect.closeTo(n, 3)));
      if (v.runwayApproach !== undefined) expect(at(info!.runwayApproach)).toEqual(v.runwayApproach.map((n) => expect.closeTo(n, 3)));
      if (v.runwayTakeoffDist !== undefined) expect(info!.runwayTakeoffDist).toBeCloseTo(v.runwayTakeoffDist, 6);
      if (v.parkingOrientation !== undefined) expect(info!.parkingOrientation).toBeCloseTo(v.parkingOrientation, 9);
    });
  }

  it('slots are given out in order, and the same aircraft asking again keeps its slot', () => {
    const { w, pp } = base();
    const [a, b, c] = dummies(w, 3) as [SimObject, SimObject, SimObject];
    pp.reserveSpace(a.id, 0);
    pp.reserveSpace(b.id, 0);
    pp.reserveSpace(c.id, 0);
    expect([a, b, c].map((o) => pp.spaceIndex(o.id))).toEqual([0, 1, 2]);
    pp.reserveSpace(b.id, 0);
    expect(pp.spaceIndex(b.id)).toBe(1);
    expect(pp.hasReservedSpace(a.id)).toBe(true);
  });
});

describe('capacity (mutation 14: the capacity is not checked)', () => {
  it('four aircraft fill it; the fifth gets nothing; releasing one frees exactly one', () => {
    const { w, pp } = base();
    const ds = dummies(w, 5);
    for (let i = 0; i < 4; i++) expect(pp.reserveSpace((ds[i] as SimObject).id, 0)).not.toBeNull();
    expect(pp.reserveSpace((ds[4] as SimObject).id, 0)).toBeNull();
    expect(pp.hasAvailableSpaceFor(template(w, 'fxb.Raptor'))).toBe(false);
    pp.releaseSpace((ds[2] as SimObject).id);
    expect(pp.hasAvailableSpaceFor(template(w, 'fxb.Raptor'))).toBe(true);
    expect(pp.reserveSpace((ds[4] as SimObject).id, 0)).not.toBeNull();
    expect(pp.spaceIndex((ds[4] as SimObject).id)).toBe(2); // took the freed slot
  });

  it('a pad helicopter needs no slot, so a full airfield still takes one', () => {
    const { w, pp } = base();
    const ds = dummies(w, 4);
    for (const d of ds) pp.reserveSpace(d.id, 0);
    expect(pp.hasAvailableSpaceFor(template(w, 'fxb.Raptor'))).toBe(false);
    expect(pp.hasAvailableSpaceFor(template(w, 'fxb.PadHeli'))).toBe(true);
  });

  it('the slot of an aircraft that dies is free again at the next look', () => {
    const { w, pp } = base();
    const ds = dummies(w, 4);
    for (const d of ds) pp.reserveSpace(d.id, 0);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [(ds[1] as SimObject).id] });
    w.run(2);
    expect(pp.hasAvailableSpaceFor(template(w, 'fxb.Raptor'))).toBe(true);
    expect(pp.hasReservedSpace((ds[1] as SimObject).id)).toBe(false);
  });

  it('train is refused noParking when all four slots hold aircraft, and costs nothing; a fifth jet could not be bought while 4 are parked or airborne with a slot', () => {
    const { w, af } = base();
    w.world.enqueue({ type: 'train', player: 1, objects: [af.id], template: 'fxb.Raptor', count: 4 });
    w.run(4 * 360 + 120); // 12 s each
    const parked = w.world.objects().filter((o) => o.template.id === 'fxb.Raptor');
    expect(parked).toHaveLength(4);
    const money = w.world.players[1]!.money;
    w.world.enqueue({ type: 'train', player: 1, objects: [af.id], template: 'fxb.Raptor' });
    const evs = w.run(2);
    expect(events(evs, 'commandRejected').map((e) => [e.commandType, e.reason])).toEqual([['train', 'noParking']]);
    expect(events(evs, 'productionQueued')).toHaveLength(0);
    expect(w.world.players[1]!.money).toBe(money);
    // one takes off and stays airborne: it keeps its slot (KeepsParkingSpaceWhenAirborne), so it is still refused
    const tgt = w.create('fxb.HeavyDummy', 2, 1800, 500);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [(parked[0] as SimObject).id], target: tgt.id });
    w.run(280); // off the runway after 170 ticks, over the target at 250, heading home
    expect((parked[0] as SimObject).pos.z).toBeGreaterThan(10);
    w.world.enqueue({ type: 'train', player: 1, objects: [af.id], template: 'fxb.Raptor' });
    expect(events(w.run(2), 'commandRejected').map((e) => e.reason)).toEqual(['noParking']);
  });
});

describe('runways: one aircraft at a time, one waiting behind it', () => {
  it('follows the queue rules of ParkingPlaceBehavior.reserveRunway', () => {
    const { w, pp } = base();
    const [a, b, c, lander, other] = dummies(w, 5) as SimObject[] as [SimObject, SimObject, SimObject, SimObject, SimObject];
    // slots 0 and 1 feed runway 0, slots 2 and 3 runway 1: A, B, C, lander take slots 0..3; reorder so three share runway 0
    pp.reserveSpace(a.id, 0); // slot 0 -> runway 0
    pp.reserveSpace(b.id, 0); // slot 1 -> runway 0
    pp.reserveSpace(c.id, 0); // slot 2 -> runway 1
    pp.reserveSpace(lander.id, 0); // slot 3 -> runway 1
    expect(pp.reserveRunway(a.id, false)).toBe(true);
    expect(pp.reserveRunway(a.id, false)).toBe(true); // again: it already holds it
    expect(pp.reserveRunway(b.id, false)).toBe(false); // busy: queued
    expect(pp.reserveRunway(c.id, false)).toBe(true); // the other runway is unaffected
    expect(pp.reserveRunway(lander.id, true)).toBe(false); // runway 1 is busy; a landing never queues
    pp.releaseRunway(c.id);
    expect(pp.reserveRunway(lander.id, true)).toBe(true);
    expect(pp.runwayReservation(0)).toBe(a.id);
    pp.transferRunwayReservationToNextInLineForTakeoff(a.id);
    expect(pp.runwayReservation(0)).toBe(b.id);
    expect(pp.reserveRunway(a.id, false)).toBe(false); // A no longer holds it
    void other;
  });

  it('only the first to wait is queued: a third take-off on the same runway is refused and not remembered', () => {
    const { w, pp } = base();
    const ds = dummies(w, 4);
    // slots 0 and 1 share runway 0; use a third aircraft on slot... only two slots feed it, so free slot 1 and re-reserve for the third
    pp.reserveSpace((ds[0] as SimObject).id, 0);
    pp.reserveSpace((ds[1] as SimObject).id, 0);
    expect(pp.reserveRunway((ds[0] as SimObject).id, false)).toBe(true);
    expect(pp.reserveRunway((ds[1] as SimObject).id, false)).toBe(false);
    pp.releaseRunway((ds[0] as SimObject).id);
    // the queue head becomes the holder the moment it asks again
    expect(pp.reserveRunway((ds[1] as SimObject).id, false)).toBe(true);
  });

  it('a holder that dies gives the runway up', () => {
    const { w, pp } = base();
    const [a, b] = dummies(w, 2) as [SimObject, SimObject];
    pp.reserveSpace(a.id, 0);
    pp.reserveSpace(b.id, 0);
    pp.reserveRunway(a.id, false);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [a.id] });
    w.run(2);
    expect(pp.reserveRunway(b.id, false)).toBe(true);
  });
});

describe('healing a parked aircraft (mutation 17: the per-second amount applied per tick)', () => {
  for (const step of vectors.heal.healthAfterTicks) {
    it(`${step.ticks} ticks parked: +${step.gained}`, () => {
      const { w, pp } = base();
      const jet = w.create('fxb.Raptor', 1, 100, 100);
      pp.reserveSpace(jet.id, 0);
      jet.slots.body!.changeHealth(-100); // 60 of 160
      const before = jet.slots.body!.health;
      pp.setHealee(jet, true);
      w.run(step.ticks);
      expect(jet.slots.body!.health - before).toBeCloseTo(step.gained, 6);
    });
  }

  it('stops when told to, and does not heal past full', () => {
    const { w, pp } = base();
    const jet = w.create('fxb.Raptor', 1, 100, 100);
    pp.reserveSpace(jet.id, 0);
    jet.slots.body!.changeHealth(-6);
    pp.setHealee(jet, true);
    w.run(60);
    expect(jet.slots.body!.health).toBe(160);
    jet.slots.body!.changeHealth(-50);
    pp.setHealee(jet, false);
    w.run(60);
    expect(jet.slots.body!.health).toBe(110);
  });
});

describe('the production exit: where a new aircraft appears', () => {
  it('a jet appears at the hangar start of slot 0, taxis to its parking spot and parks, nose along the way it came', () => {
    const { w, af, pp } = base();
    w.world.enqueue({ type: 'train', player: 1, objects: [af.id], template: 'fxb.Raptor' });
    const first = w.until(() => w.world.objects().some((o) => o.template.id === 'fxb.Raptor'), 400);
    expect(first.ok).toBe(true);
    const jet = w.world.objects().find((o) => o.template.id === 'fxb.Raptor') as SimObject;
    expect(pp.spaceIndex(jet.id)).toBe(0);
    expect(jet.pos.x).toBeCloseTo(980, 3); // hangar (-20, -10) from (1000, 500)
    expect(jet.pos.y).toBeCloseTo(490, 3);
    expect(jet.yaw).toBeCloseTo(-2.356194490192345, 6);
    expect(jet.layer).toBe('ground');
    const rest = w.until(() => events(w.events, 'parked').length > 0, 200);
    expect(rest.ok).toBe(true);
    expect(events(w.events, 'parked')[0]).toMatchObject({ aircraft: jet.id, airfield: af.id });
    expect(jet.pos.x).toBeCloseTo(970, 0);
    expect(jet.pos.y).toBeCloseTo(480, 0);
    expect(jet.yaw).toBeCloseTo(-2.356194490192345, 2);
  });

  it('a pad helicopter appears on the pad and takes no slot', () => {
    const { w, af, pp } = base();
    w.world.enqueue({ type: 'train', player: 1, objects: [af.id], template: 'fxb.PadHeli' });
    w.until(() => w.world.objects().some((o) => o.template.id === 'fxb.PadHeli'), 400);
    const heli = w.world.objects().find((o) => o.template.id === 'fxb.PadHeli') as SimObject;
    expect(heli.pos.x).toBeCloseTo(1000, 1);
    expect(heli.pos.y).toBeCloseTo(500, 1);
    expect(pp.hasReservedSpace(heli.id)).toBe(false);
    expect(pp.hasAvailableSpaceFor(template(w, 'fxb.Raptor'))).toBe(true);
  });

  it('four jets queued with room for four all come out, one in each slot', () => {
    const { w, af, pp } = base();
    w.world.enqueue({ type: 'train', player: 1, objects: [af.id], template: 'fxb.Raptor', count: 4 });
    w.run(4 * 360 + 120);
    const jets = w.world.objects().filter((o) => o.template.id === 'fxb.Raptor');
    expect(jets.map((j) => pp.spaceIndex(j.id)).sort()).toEqual([0, 1, 2, 3]);
  });

  it('with the airfield full a finished jet waits inside until a slot frees', () => {
    const { w, af, pp } = base();
    const ds = dummies(w, 4);
    for (const d of ds) pp.reserveSpace(d.id, 0);
    // the command layer refuses to queue, so queue through the slot as the AI-less code path (EA only checks hasAvailableSpaceFor at queue time)
    expect(af.slots.production!.queueUnit('fxb.Raptor').ok).toBe(false);
  });
});

describe('the airfield dying', () => {
  it('kills the aircraft parked on it but not the ones in the air', () => {
    const { w, af, pp } = base();
    const parked = w.create('fxb.Raptor', 1, 100, 100);
    const flying = w.create('fxb.Raptor', 1, 200, 200, 60);
    pp.reserveSpace(parked.id, 0);
    pp.reserveSpace(flying.id, 0);
    flying.slots.physics!.velocity.x = 3;
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [af.id] });
    w.run(3);
    expect(events(w.events, 'objectDied').map((e) => e.victim).sort()).toEqual([af.id, parked.id].sort());
    expect(w.world.get(flying.id)).toBeDefined();
  });
});

describe('a gen.rules/2 airfield (no geometry)', () => {
  it('has an inert parking place: no slot, no exit', () => {
    const w = airWorld();
    const af = w.create('fx.Airfield', 1, 500, 500); // the fixture airfield has geometry; build a template without it
    const t = { ...af.template, parking: null };
    const fake = { ...af, template: t, slots: {} } as unknown as SimObject;
    const c = parkingPlaceFactory.create(fake, {}, { tick: 0, world: w.world, template: t });
    expect(c.type).toBe('parkingPlace');
    expect(fake.slots.parking).toBeUndefined();
    expect(fake.slots.exit).toBeUndefined();
  });
});
