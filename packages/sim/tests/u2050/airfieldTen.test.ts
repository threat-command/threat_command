// The 2050 airfield's ten-aircraft rule (solar.io, 2026-12-13): a field holds up to 10 aircraft but has only four service pads. The others join a queue and hover until a pad frees;
// repair and rearm are served strictly before idle parking, each first-asked-first (ties by object id), and a fully served parked aircraft gives up its pad only for an aircraft
// that needs service. The Zero Hour airfield still holds one aircraft per pad (every case here uses the committed 2050 rules; `noKey` deletes the 2050 keys).
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { canMakeUnit, inspect } from '../../src';
import { parkingOf } from '../../src/airfield';
import { jetControlOf } from '../../src/ai/jet';
import { u2050World } from '../fixtures/u2050';
import { loadU2050Files } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';
import { ME, PADS, airborne, deckScene, empty, killedBy, lineUp, noKey, pad, served } from '../fixtures/airfieldRefill';
import type { Edit } from '../fixtures/airfieldRefill';

const shrikes = (w: U2050World): SimObject[] => w.world.objects().filter((o) => o.template.id === 'u2050.Shrike' && o.owner === ME);
const shades = (w: U2050World): SimObject[] => w.world.objects().filter((o) => o.template.id === 'u2050.Shade' && o.owner === ME);
const entries = (deck: SimObject): readonly { percent: number }[] => (deck.slots.production as unknown as { entries(): readonly { percent: number }[] }).entries();
const report = (deck: SimObject) => parkingOf(deck)!.parkingReport()!;

/** Orders `n` Shrikes at the deck. */
function orderShrikes(w: U2050World, deck: SimObject, n: number): void {
  for (let i = 0; i < n; i++) w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: 'u2050.Shrike' });
  w.run(1);
}

/** The 2050 capacity set to `n` on every airfield (a small field, for the rehoming test). */
const capacity = (n: number): ((f: RulesFiles) => void) => (f) => {
  for (const o of (f['objects'] as unknown as { entries: { components: { type: string; config: Record<string, unknown> }[] }[] }).entries) {
    for (const c of o.components) if (c.type === 'parkingPlace') c.config['capacity'] = n;
  }
};

/** Every refill field given `pads` pads (the first slot repeated) and no `capacity` key: the optional-key default, exercised off four. */
const padsWithoutCapacity = (pads: number): Edit => (f) => {
  for (const o of (f['objects'] as unknown as { entries: { components: { type: string; config: Record<string, unknown> }[] }[] }).entries) {
    for (const c of o.components) if (c.type === 'parkingPlace') {
      delete c.config['capacity'];
      const slots = c.config['slots'] as unknown[];
      const base = slots.map((s) => JSON.parse(JSON.stringify(s)) as unknown);
      while (slots.length < pads) slots.push(JSON.parse(JSON.stringify(base[slots.length % base.length])));
      slots.length = pads;
      c.config['numRows'] = pads;
      c.config['numCols'] = 1;
    }
  }
};

describe('ten aircraft at one airfield, four on the pads', () => {
  it('builds 10 Shrikes, refuses the 11th with noParking, and the six without a pad wait in the park queue', () => {
    const { w, deck } = deckScene(5);
    orderShrikes(w, deck, 9); // the queue holds 9
    expect(w.until(() => shrikes(w).length === 9 && entries(deck).length === 0, 12_000)).toBe(true);
    orderShrikes(w, deck, 1);
    expect(w.until(() => shrikes(w).length === 10 && entries(deck).length === 0, 4_000)).toBe(true);

    const template = w.world.content.template('u2050.Shrike')!;
    expect(canMakeUnit(w.world, deck, template)).toBe('noParking');
    w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: 'u2050.Shrike' });
    const rejected = w.run(1).filter((e) => e.type === 'commandRejected').map((e) => (e as { reason: string }).reason);
    expect(rejected).toContain('noParking');
    expect(shrikes(w)).toHaveLength(10);

    w.run(600);
    expect(report(deck).assigned).toBe(10);
    expect(report(deck).capacity).toBe(10);
    expect(shrikes(w).filter((s) => pad(deck, s) >= 0)).toHaveLength(PADS);
    const waiting = shrikes(w).filter((s) => pad(deck, s) < 0);
    expect(waiting).toHaveLength(6);
    expect(report(deck).waitingPark).toBe(6); // a finished aircraft that finds every pad taken joins the park queue, not the service one
    expect(report(deck).waitingService).toBe(0);
    for (const s of waiting) {
      expect(jetControlOf(s)!.currentFlightState()).toBe('returning'); // hovering for a pad
      expect(s.pos.z).toBeGreaterThan(20);
    }
    w.run(600); // idle parkers never churn the pads: the four keep them
    expect(shrikes(w).filter((s) => pad(deck, s) >= 0)).toHaveLength(PADS);
    expect(report(deck).waitingPark).toBe(6);
  }, 120_000);

  it('a refill field with no capacity key holds one aircraft per pad: six pads take six, and the seventh is refused while the queue itself fills the count', () => {
    const { w, deck } = deckScene(5, padsWithoutCapacity(6));
    const template = w.world.content.template('u2050.Shrike')!;
    orderShrikes(w, deck, 6);
    expect(entries(deck)).toHaveLength(6); // all six queued, none built yet
    // the assigned count includes the production queue, so the field is full before the first aircraft exists
    expect(canMakeUnit(w.world, deck, template)).toBe('noParking');
    w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: 'u2050.Shrike' });
    const rejected = w.run(1).filter((e) => e.type === 'commandRejected').map((e) => (e as { reason: string }).reason);
    expect(rejected).toContain('noParking');
    expect(entries(deck)).toHaveLength(6);

    expect(w.until(() => shrikes(w).length === 6 && entries(deck).length === 0, 12_000)).toBe(true);
    expect(report(deck).capacity).toBe(6); // the optional key's default is the pad count, not a number in code
    expect(report(deck).assigned).toBe(6);
    expect(parkingOf(deck)!.hasAvailableSpaceFor(template)).toBe(false);
  }, 120_000);

  it('a fifth and sixth Shrike are still built and take off (the old refill behaviour under the new count)', () => {
    const { w, deck } = deckScene(5);
    orderShrikes(w, deck, 6);
    expect(w.until(() => shrikes(w).length === 6 && entries(deck).length === 0, 6_000)).toBe(true);
    w.run(900);
    expect(shrikes(w).filter((s) => s.layer === 'air').length).toBeGreaterThanOrEqual(2);
    expect(shrikes(w).filter((s) => pad(deck, s) >= 0).length).toBeLessThanOrEqual(PADS);
  }, 120_000);
});

describe('the Mantis is never capped (solar.io, 2026-12-18)', () => {
  const mantises = (w: U2050World): SimObject[] => w.world.objects().filter((o) => o.template.id === 'u2050.Mantis' && o.owner === ME);

  it('a full field still builds and launches Mantis, refuses every other aircraft, and the Mantis do not raise the assigned count', () => {
    const { w, deck } = deckScene(5, capacity(2));
    const shrike = w.world.content.template('u2050.Shrike')!;
    const mantis = w.world.content.template('u2050.Mantis')!;
    orderShrikes(w, deck, 2);
    expect(w.until(() => shrikes(w).length === 2 && entries(deck).length === 0, 6_000)).toBe(true);
    expect(report(deck).assigned).toBe(2);
    expect(canMakeUnit(w.world, deck, shrike)).toBe('noParking');
    expect(canMakeUnit(w.world, deck, mantis)).toBeNull();

    // three queued Mantis do not count while queued either
    for (let i = 0; i < 3; i++) w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: 'u2050.Mantis' });
    const rejected = w.run(1).filter((e) => e.type === 'commandRejected');
    expect(rejected).toHaveLength(0);
    expect(entries(deck)).toHaveLength(3);
    expect(report(deck).assigned).toBe(2);
    expect(canMakeUnit(w.world, deck, shrike)).toBe('noParking');

    expect(w.until(() => mantises(w).length === 3 && entries(deck).length === 0, 12_000)).toBe(true); // all three built and left the deck
    w.run(600);
    expect(mantises(w).every((m) => m.producer === deck.id)).toBe(true); // still the field's aircraft, only not counted
    expect(report(deck).assigned).toBe(2);
    expect(canMakeUnit(w.world, deck, shrike)).toBe('noParking');
    expect(canMakeUnit(w.world, deck, mantis)).toBeNull();
  }, 120_000);
});

describe('the info panel', () => {
  it('sees the aircraft count, the pads and the waiters; a Zero Hour airfield has no such block', () => {
    const { w, deck } = deckScene(5);
    lineUp(w, deck); // pad jets refill and leave quickly: look as soon as the four hold the pads and two are in line
    const view = inspect(w.world, deck.id)!;
    expect(view.parking).toEqual(report(deck));
    expect(view.parking!.assigned).toBe(6);
    expect(view.parking!.capacity).toBe(10);
    expect(view.parking!.pads).toBe(PADS);
    expect(view.parking!.occupied).toBe(PADS);
    expect(view.parking!.waitingService).toBe(2);
    expect(view.parking!.waitingPark).toBe(0);

    const old = deckScene(5, noKey);
    expect(inspect(old.w.world, old.deck.id)!.parking).toBeUndefined();
    expect(parkingOf(old.deck)!.parkingReport()).toBeNull(); // the absent capacity default is refill-only: a Zero Hour field reports nothing
  }, 120_000);
});

describe('the queue: service strictly before idle parking', () => {
  it('a service waiter takes a freed pad ahead of a park waiter that asked first', () => {
    const { w, deck } = deckScene(5);
    const pp = parkingOf(deck)!;
    const jets = Array.from({ length: 6 }, (_, i) => airborne(w, deck, i));
    for (const j of jets.slice(0, PADS)) expect(pp.reserveSpace(j.id, 0)).not.toBeNull();
    const parkFirst = jets[4]!;
    const service = jets[5]!;
    expect(pp.reserveSpace(parkFirst.id, 0)).toBeNull(); // joins the park queue first, on this tick
    empty(service);
    expect(pp.reserveSpace(service.id, 0)).toBeNull(); // joins the service queue after it, on the same tick
    expect(report(deck).waitingPark).toBe(1);
    expect(report(deck).waitingService).toBe(1);

    pp.releaseSpace(jets[0]!.id);
    expect(pp.reserveSpace(service.id, 0), 'service is ahead of the parker that asked first').not.toBeNull();
    expect(pp.reserveSpace(parkFirst.id, 0)).toBeNull();
  });

  it('the selected aircraft reads its class and place from that same order, and reading adds no saved state', () => {
    const { w, deck } = deckScene(5);
    const pp = parkingOf(deck)!;
    const jets = Array.from({ length: 6 }, (_, i) => airborne(w, deck, i));
    for (const j of jets.slice(0, PADS)) expect(pp.reserveSpace(j.id, 0)).not.toBeNull();
    const parkFirst = jets[4]!;
    const service = jets[5]!;
    expect(pp.reserveSpace(parkFirst.id, 0)).toBeNull(); // park class, asked first
    empty(service);
    expect(pp.reserveSpace(service.id, 0)).toBeNull(); // service class, asked second, still ahead
    const before = w.world.hash();
    expect(inspect(w.world, service.id)!.waiting).toEqual({ state: 'service', position: 1, total: 2 });
    expect(inspect(w.world, parkFirst.id)!.waiting).toEqual({ state: 'park', position: 2, total: 2 });
    expect(inspect(w.world, jets[0]!.id)!.waiting).toBeUndefined();
    expect(w.world.hash()).toBe(before); // a read: no extra wait state is hashed or written
    pp.releaseSpace(jets[0]!.id);
    expect(pp.reserveSpace(service.id, 0)).not.toBeNull();
    expect(inspect(w.world, parkFirst.id)!.waiting).toEqual({ state: 'park', position: 1, total: 1 });
  });

  it('the same arrival tick is ordered by object id, not by who asked first', () => {
    const { w, deck } = deckScene(5);
    const pp = parkingOf(deck)!;
    const jets = Array.from({ length: 6 }, (_, i) => airborne(w, deck, i));
    for (const j of jets.slice(0, PADS)) pp.reserveSpace(j.id, 0);
    for (const j of jets.slice(4)) empty(j);
    const [low, high] = [jets[4]!, jets[5]!];
    expect(pp.reserveSpace(high.id, 0)).toBeNull(); // asks first
    expect(pp.reserveSpace(low.id, 0)).toBeNull(); // joins on the same tick
    expect(inspect(w.world, low.id)!.waiting).toEqual({ state: 'service', position: 1, total: 2 }); // the id tie wins in the panel too
    expect(inspect(w.world, high.id)!.waiting).toEqual({ state: 'service', position: 2, total: 2 });
    pp.releaseSpace(jets[0]!.id);
    expect(pp.reserveSpace(high.id, 0)).toBeNull(); // the lower id is ahead
    expect(pp.reserveSpace(low.id, 0)).not.toBeNull();
  });
});

describe('making way', () => {
  it('four fully served parked aircraft keep their pads while full aircraft wait, and one vacates when an aircraft needs service', () => {
    const { w, deck } = deckScene(5);
    orderShrikes(w, deck, 4);
    expect(w.until(() => shrikes(w).length === 4, 4_000)).toBe(true);
    w.run(600);
    expect(shrikes(w).map((s) => pad(deck, s)).sort()).toEqual([0, 1, 2, 3]);

    const parkedIdle = Array.from({ length: 2 }, () => airborne(w, deck, 0));
    w.run(2);
    w.world.enqueue({ type: 'enter', player: ME, objects: parkedIdle.map((j) => j.id), target: deck.id });
    w.run(400);
    // idle parkers wait: the four full Shrikes are not made to take off for them
    expect(parkedIdle.map((j) => pad(deck, j))).toEqual([-1, -1]);
    expect(shrikes(w).map((s) => pad(deck, s)).sort()).toEqual([0, 1, 2, 3]);
    expect(report(deck).waitingPark).toBe(2);
    expect(report(deck).waitingService).toBe(0);
    expect(shrikes(w).every((s) => s.layer === 'ground' && jetControlOf(s)!.currentFlightState() === null)).toBe(true);

    // one of the waiters now needs rearm: a fully served Shrike gives up its pad for it
    empty(parkedIdle[0]!);
    expect(w.until(() => pad(deck, parkedIdle[0]!) >= 0 && !jetControlOf(parkedIdle[0]!)!.allowAir, 1_500)).toBe(true);
    const stillOut = shrikes(w).filter((s) => pad(deck, s) >= 0);
    expect(stillOut).toHaveLength(PADS - 1);
    // the other waiter (full, park class) still does not churn the remaining pads
    w.run(600);
    expect(pad(deck, parkedIdle[1]!)).toBe(-1);
    expect(shrikes(w).filter((s) => pad(deck, s) >= 0)).toHaveLength(PADS - 1);
  }, 120_000);
});

describe('orders and the line', () => {
  it('an order takes a waiter out of the line at once; it rejoins at the back when it comes home', () => {
    const { w, deck } = deckScene(5);
    const pp = parkingOf(deck)!;
    const jets = Array.from({ length: 7 }, (_, i) => airborne(w, deck, i));
    for (const j of jets.slice(0, PADS)) pp.reserveSpace(j.id, 0);
    const ordered = jets[4]!;
    const ahead = jets[5]!;
    const behind = jets[6]!;
    for (const j of [ordered, ahead, behind]) empty(j);
    expect(pp.reserveSpace(ordered.id, 0)).toBeNull();
    expect(pp.reserveSpace(ahead.id, 0)).toBeNull();
    expect(pp.reserveSpace(behind.id, 0)).toBeNull();

    w.world.enqueue({ type: 'move', player: ME, objects: [ordered.id], to: { x: 1500, y: 1500 } });
    w.run(1); // the order cancels its wait now, not four ticks later
    expect(jetControlOf(ordered)!.currentFlightState()).not.toBe('returning');

    pp.releaseSpace(jets[0]!.id);
    expect(pp.reserveSpace(ahead.id, 0), 'the aircraft behind it in line takes the pad').not.toBeNull();
    pp.releaseSpace(jets[1]!.id);
    // the ordered aircraft asks again: it rejoins behind the aircraft that never left the line
    expect(pp.reserveSpace(ordered.id, 0)).toBeNull();
    expect(pp.reserveSpace(behind.id, 0)).not.toBeNull();
  });
});

describe('an airfield lost with room elsewhere', () => {
  it('rehomes to the nearest friendly field while it has room, and the rest stay homeless as before', () => {
    // a field of capacity 5: six aircraft need a home, so one cannot be taken by the second deck
    const { w, deck, deck2 } = deckScene(5, capacity(5), true);
    const jets = Array.from({ length: 6 }, (_, i) => airborne(w, deck, i));
    w.run(2);
    for (const j of jets) empty(j);
    // stop as soon as four hold pads and two are in line: they are still coming in, not parked on the deck that is about to die
    for (let i = 0; i < 1500; i++) {
      w.run(1);
      if (jets.filter((j) => pad(deck, j) >= 0).length === PADS && jets.filter((j) => pad(deck, j) < 0 && !served(j)).length === 2) break;
    }
    expect(jets.filter((j) => pad(deck, j) >= 0)).toHaveLength(PADS);
    expect(jets.filter((j) => pad(deck, j) < 0 && !served(j))).toHaveLength(2);

    w.world.kill(deck.id, killedBy);
    w.run(3_000);
    const rehomed = jets.filter((j) => j.producer === deck2!.id);
    const homeless = jets.filter((j) => j.producer !== deck2!.id);
    expect(rehomed).toHaveLength(5); // the second deck's capacity, no more
    expect(homeless).toHaveLength(1);
    expect(w.world.get(homeless[0]!.id)).toBeDefined();
    expect(jetControlOf(homeless[0]!)!.currentFlightState()).not.toBe('returning');
    expect(rehomed.every((j) => served(j))).toBe(true);
  }, 120_000);
});

describe('a save with a mixed line', () => {
  it('loads into a world that runs on identically, with park and service waiters', () => {
    const build = (): { w: U2050World; deck: SimObject } => {
      const { w, deck } = deckScene(9);
      orderShrikes(w, deck, 4);
      expect(w.until(() => shrikes(w).length === 4, 4_000)).toBe(true);
      w.run(600); // parked and full
      const jets = Array.from({ length: 4 }, (_, i) => airborne(w, deck, i));
      w.run(2);
      empty(jets[0]!);
      empty(jets[1]!);
      w.world.enqueue({ type: 'enter', player: ME, objects: jets.map((j) => j.id), target: deck.id });
      w.run(30); // two need service (a Shrike vacates), two only want to park
      return { w, deck };
    };
    const { w, deck } = build();
    expect(report(deck).waitingService + report(deck).waitingPark).toBeGreaterThan(0);
    // the panel's wait line is read from the saved line, so it comes back the same after a load without its own saved field
    let waitingSeen: { id: number; waiting: unknown } | null = null;
    for (const o of w.world.objects()) {
      const waiting = inspect(w.world, o.id)?.waiting;
      if (waiting !== undefined) { waitingSeen = { id: o.id, waiting }; break; }
    }
    expect(waitingSeen).not.toBeNull();
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<U2050World['world']['checkpoint']>;
    const b = u2050World(9); // a fresh world: the checkpoint rebuilds every object
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(w.world.hash());
    expect(inspect(b.world, waitingSeen!.id)?.waiting).toEqual(waitingSeen!.waiting);
    for (let i = 0; i < 400; i++) {
      w.run(1);
      b.run(1);
      expect(b.world.hash(), `tick ${w.world.tick}`).toBe(w.world.hash());
    }
  }, 120_000);
});

describe('the rest of the 2050 air fleet', () => {
  it('every 2050 jet config does no damage to an aircraft waiting out of ammo', () => {
    const files = loadU2050Files();
    const objects = (files['objects'] as unknown as { entries: { id: string; components: { type: string; config: Record<string, unknown> }[] }[] }).entries;
    const jets = objects.flatMap((o) => o.components.filter((c) => c.type === 'ai.jet').map((c) => ({ id: o.id, config: c.config })));
    expect(jets).toHaveLength(16); // merge: the Kiln track's 13 and the Fray track's 15 (F9: the Gnat, the Buzzard and the Locust Gnat, +3); K10: the Cinder; every 2050 aircraft, drone and gunship
    for (const jet of jets) expect(jet.config['outOfAmmoDamagePerSecondPercent'] ?? 0, jet.id).toBe(0);
  });

  it('Zero Hour airfields are untouched: the 2050 keys taken out leave four slots and no capacity', () => {
    const { w, deck } = deckScene(5, noKey);
    orderShrikes(w, deck, 6);
    w.run(4_500);
    expect(shrikes(w)).toHaveLength(4); // the fifth cannot be built, as before
    expect(entries(deck)).toHaveLength(2);
    expect(entries(deck)[0]!.percent).toBeGreaterThan(100);
  }, 120_000);
});
