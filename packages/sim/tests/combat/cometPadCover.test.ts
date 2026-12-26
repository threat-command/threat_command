// The Comet's cover through the rebuilt airfields (solar.io, 2026-12-12: "I think it should be able to drop bombs without getting hit. After it drops the bombs it could be hit though."; the airfields of
// 2026-12-14: a jet rises straight up off its pad and comes straight down onto it; docs/components/drop-cover.md). The real Comet, Flight Deck and jet controller on the committed 2050 rules, with an
// enemy Lumen (an anti-air laser, range 230: it can pick only what is on layer `air`) and an enemy Dart (a ground gun) beside the deck, so a hit or a refusal is the game's, not a hand-set layer.
// Run A is one Comet through two sorties; run B is six Comets made at one deck, so the fifth and sixth have no pad and are made in the air, waiting in line. Expected values are written out.
// The cover is for a bombing run and nothing else (solar.io, 2026-12-15; Rule 1, Rule 2 in docs/components/drop-cover.md): the last describe block runs the orders that are not a bombing run, a bombing order
// replaced by one, and a bombing order given again and again past the cap.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { jetControlOf } from '../../src/ai/jet';
import { parkingOf } from '../../src/airfield';
import { COVER_CAP_TICKS, dropCovered } from '../../src/combat/dropCover';
import { weaponsOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the Comet
const FOE = 2;
const FULL = 300;

interface Sample { t: number; layer: string; covered: boolean; shots: number; state: string | null; hp: number; z: number; lumen: boolean; dart: boolean }

/** Run A: one Comet, ordered to bomb a Depot 1,200 away at tick 900 and again at tick 2037; the Lumen and the Dart stand beside the deck and the Dart is told to shoot the Comet whenever it can. */
function runA(): { samples: Sample[]; at: (t: number) => Sample } {
  const w = u2050World(7, undefined, 3000);
  w.make('u2050.FusionPlant', ME, 300, 300);
  w.make('u2050.FusionPlant', ME, 400, 300);
  const deck = w.make('u2050.FlightDeck', ME, 500, 500);
  w.make('u2050.OpsCenter', ME, 300, 500);
  const lumen = w.make('u2050.Lumen', FOE, 560, 640);
  const dart = w.make('u2050.Dart', FOE, 600, 560);
  const depot1 = w.make('u2050.Depot', FOE, 1700, 500);
  const depot2 = w.make('u2050.Depot', FOE, 1700, 540);
  w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: 'u2050.Comet', count: 1 }, 'ai');
  let jet: SimObject | undefined;
  const samples: Sample[] = [];
  for (let t = 1; t <= 3000; t++) {
    const events = w.run(1);
    jet ??= w.world.objects().find((o) => o.template.id === 'u2050.Comet' && o.owner === ME);
    if (jet === undefined) continue;
    if (t === 900) w.world.enqueue({ type: 'attackObject', player: ME, objects: [jet.id], target: depot1.id }, 'ai');
    if (t === 2037) w.world.enqueue({ type: 'attackObject', player: ME, objects: [jet.id], target: depot2.id }, 'ai');
    if (t === 1500) w.world.enqueue({ type: 'debug.kill', player: FOE, objects: [dart.id] }, 'ai'); // the parked Comet heals undisturbed before its second sortie
    if (t >= 600 && t < 1500 && t % 30 === 0 && jet.slots.body !== undefined) w.world.enqueue({ type: 'attackObject', player: FOE, objects: [dart.id], target: jet.id }, 'ai');
    samples.push({
      t, layer: jet.layer, covered: dropCovered(jet), shots: weaponsOf(jet)?.shotsFired ?? 0, state: jetControlOf(jet)?.currentFlightState() ?? null,
      hp: jet.slots.body?.health ?? 0, z: jet.pos.z ?? 0,
      lumen: events.some((e) => e.type === 'weaponFired' && e.source === lumen.id), dart: events.some((e) => e.type === 'weaponFired' && e.source === dart.id),
    });
  }
  return { samples, at: (t) => samples.find((s) => s.t === t)! };
}

const a = runA();
const inWindow = (from: number, to: number): Sample[] => a.samples.filter((s) => s.t >= from && s.t <= to);
/** The first tick of the sortie's first bomb: the Comet's shot count grows. */
const firstDrop = (after: number): number => a.samples.find((s) => s.t > after && s.shots > 0 && s.layer === 'air')!.t;

describe('the Comet through its first sortie off a pad', () => {
  const lift = a.samples.find((s) => s.state === 'takingOff')!.t; // the pad rise starts
  const air = a.samples.find((s) => s.layer === 'air')!.t; // the jet controller puts it on layer air
  const drop = firstDrop(0);
  const landed = a.samples.find((s) => s.t > drop && s.layer === 'ground')!.t;

  it('the sequence is the one these checks assume: rise at 901, layer air from 915, first bomb at 1070, landed at 1453', () => {
    expect([lift, air, drop, landed]).toEqual([901, 915, 1070, 1453]);
  });

  it('parked it is an ordinary target: not covered, and the Dart hurts it', () => {
    const parked = inWindow(700, 890);
    expect(parked.every((s) => s.layer === 'ground' && !s.covered)).toBe(true);
    expect(parked.some((s) => s.dart), 'the Dart fired at it').toBe(true);
    expect(Math.min(...parked.map((s) => s.hp))).toBeLessThan(FULL);
  });

  it('from the moment it is in the air until its first bomb leaves it is covered: the Lumen beside the deck is silent and it loses no health', () => {
    const covered = inWindow(air, drop - 1);
    expect(covered.length).toBe(155);
    expect(covered.every((s) => s.covered)).toBe(true);
    expect(covered.some((s) => s.lumen)).toBe(false);
    expect(covered[0]!.hp).toBe(covered[covered.length - 1]!.hp);
  });

  it('the pad rise is part of the sortie: from its first tick (layer still ground, 33 to 50 high) it is covered and the Dart, which hit it twice there before the fix, does not', () => {
    const rise = inWindow(lift, air - 1);
    expect(rise.length).toBe(14);
    expect(rise.every((s) => s.covered)).toBe(true);
    expect(rise[0]!.hp).toBe(rise[rise.length - 1]!.hp);
    expect(inWindow(lift - 1, lift - 1)[0]!.covered, 'parked on the tick before').toBe(false);
  });

  it('from its first bomb until it has landed it is an ordinary target: not covered, the Lumen fires at it and it loses health', () => {
    const exposed = inWindow(drop, landed - 1);
    expect(exposed.every((s) => !s.covered)).toBe(true);
    expect(exposed.some((s) => s.lumen)).toBe(true);
    expect(Math.min(...exposed.map((s) => s.hp))).toBeLessThan(FULL);
  });

  it('parked again after the landing it is not covered', () => {
    const parked = inWindow(landed, 2030);
    expect(parked.every((s) => s.layer === 'ground' && !s.covered)).toBe(true);
  });

  it('on its next sortie it is covered again from the air to the second bomb, with the Lumen silent and no health lost', () => {
    const air2 = a.samples.find((s) => s.t > 2037 && s.layer === 'air')!.t;
    const drop2 = a.samples.find((s) => s.t > 2037 && s.shots > 1 && s.layer === 'air')!.t;
    expect(air2).toBeLessThan(drop2);
    const covered = inWindow(air2, drop2 - 1);
    expect(covered.every((s) => s.covered)).toBe(true);
    expect(covered.some((s) => s.lumen)).toBe(false);
    expect(covered[0]!.hp).toBe(FULL);
    expect(covered[covered.length - 1]!.hp).toBe(FULL);
  });
});

describe('the Comet queueing in the air for a pad', () => {
  /** Six Comets at one deck: four take the pads, the fifth and sixth are made in the air over it and wait in line (state `returning`). A Lumen 100 from the deck can reach them. */
  function runB() {
    const w = u2050World(5, undefined, 3000);
    for (const [t, x, y] of [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500], ['FlightDeck', 800, 800]] as const) w.make(`u2050.${t}`, ME, x, y);
    const lumen = w.make('u2050.Lumen', FOE, 800, 900);
    w.run(30);
    const deck = w.world.objects().find((o) => o.template.id === 'u2050.FlightDeck')!;
    for (let i = 0; i < 6; i++) w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: 'u2050.Comet' }, 'ai');
    let lumenShots = 0;
    const lowest = new Map<number, number>(); // the lowest health each Comet has had
    for (let t = 0; t < 2900; t++) {
      lumenShots += w.run(1).filter((e) => e.type === 'weaponFired' && e.source === lumen.id).length;
      for (const c of w.world.objects()) if (c.template.id === 'u2050.Comet') lowest.set(c.id, Math.min(lowest.get(c.id) ?? FULL, c.slots.body?.health ?? 0));
    }
    const comets = w.world.objects().filter((o) => o.template.id === 'u2050.Comet' && o.owner === ME);
    const canPick = (c: SimObject): boolean => (weaponsOf(lumen) as unknown as { chooseFor(t: { kind: 'object'; id: number }): string | null }).chooseFor({ kind: 'object', id: c.id }) !== null;
    return { w, deck, comets, lumenShots, lowest, canPick };
  }
  const b = runB();

  it('four Comets are parked on the four pads and none of them is covered', () => {
    const parked = b.comets.filter((c) => c.layer === 'ground');
    expect(parked.length).toBe(4);
    for (const c of parked) {
      expect(parkingOf(b.deck)!.spaceIndex(c.id)).toBeGreaterThanOrEqual(0);
      expect(dropCovered(c)).toBe(false);
    }
  });

  it('the two in the air hold no pad: the sixth, made in the air, is in line (state returning); the fifth rose off its pad to make room (vacated); neither is covered and the Lumen may pick both', () => {
    const waiting = b.comets.filter((c) => c.layer === 'air');
    expect(waiting.length).toBe(2);
    expect(waiting.filter((c) => jetControlOf(c)!.currentFlightState() === 'returning').length).toBe(1);
    expect(waiting.filter((c) => jetControlOf(c)!.isVacated()).length).toBe(1);
    for (const c of waiting) {
      expect(parkingOf(b.deck)!.spaceIndex(c.id)).toBe(-1);
      expect(dropCovered(c)).toBe(false);
      expect(b.canPick(c), 'the Lumen may pick it').toBe(true);
    }
    const vacated = waiting.find((c) => jetControlOf(c)!.isVacated())!;
    expect(b.lowest.get(vacated.id)!, 'the one that has held over the deck for 450 ticks has been hit').toBeLessThan(FULL);
    expect(b.lumenShots).toBeGreaterThan(0);
  });
});

/** The six-Comet deck of the queue test, to tick 2460: the fifth Comet has risen off its pad (vacated) and holds over the deck under the fire of a Lumen 40 from the deck. Then it is given `cmd`. */
function runVacated(cmdOf: (depot: SimObject) => Record<string, unknown>) {
  const w = u2050World(5, undefined, 3000);
  for (const [t, x, y] of [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500], ['FlightDeck', 800, 800]] as const) w.make(`u2050.${t}`, ME, x, y);
  const lumen = w.make('u2050.Lumen', FOE, 800, 900);
  const depot = w.make('u2050.Depot', FOE, 2000, 800);
  w.run(30);
  const deck = w.world.objects().find((o) => o.template.id === 'u2050.FlightDeck')!;
  for (let i = 0; i < 6; i++) w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: 'u2050.Comet' }, 'ai');
  const lumenFired = (events: readonly { type: string; source?: number; target?: { id?: number } }[], at: number): boolean => events.some((e) => e.type === 'weaponFired' && e.source === lumen.id && e.target?.id === at); // at the Comet in question
  for (let t = 0; t < 2460; t++) w.run(1);
  const jet = w.world.objects().find((o) => o.template.id === 'u2050.Comet' && o.layer === 'air' && jetControlOf(o)!.isVacated())!;
  const canPick = (): boolean => (weaponsOf(lumen) as unknown as { chooseFor(t: { kind: 'object'; id: number }): string | null }).chooseFor({ kind: 'object', id: jet.id }) !== null;
  const waiting = { covered: dropCovered(jet), shots: weaponsOf(jet)!.shotsFired, lumenMayPick: canPick() };
  w.world.enqueue({ player: ME, objects: [jet.id], ...cmdOf(depot) } as never, 'ai');
  const samples: { t: number; covered: boolean; shots: number; hp: number; lumen: boolean; mayPick: boolean }[] = [];
  for (let t = 1; t <= 600; t++) {
    const fired = lumenFired(w.run(1), jet.id);
    samples.push({ t, covered: dropCovered(jet), shots: weaponsOf(jet)!.shotsFired, hp: jet.slots.body!.health, lumen: fired, mayPick: canPick() });
  }
  return { waiting, samples };
}

describe('a Comet that rose only to free its pad and is then given a bombing order', () => {
  const runC = (): ReturnType<typeof runVacated> => runVacated((depot) => ({ type: 'attackObject', target: depot.id }));
  const c = runC();

  it('while it waits it is an ordinary target: not covered, and the Lumen may pick it', () => {
    expect(c.waiting).toEqual({ covered: false, shots: 0, lumenMayPick: true });
  });

  it('from its order until its first bomb leaves it is covered again: the Lumen is silent and it loses no health; after the bomb it is hit as any aircraft', () => {
    const drop = c.samples.find((s) => s.shots > 0)!.t;
    const start = c.samples.find((s) => s.covered)!.t;
    expect(start, 'covered from the tick after the order').toBeLessThanOrEqual(3);
    const covered = c.samples.filter((s) => s.t >= start && s.t < drop);
    expect(covered.length).toBeGreaterThan(100);
    expect(covered.every((s) => s.covered)).toBe(true);
    expect(covered.some((s) => s.lumen || s.mayPick)).toBe(false);
    expect(c.samples.filter((s) => s.t >= drop).some((s) => s.mayPick), 'and may pick it once the bomb has left').toBe(true);
    expect(covered[covered.length - 1]!.hp).toBe(covered[0]!.hp);
    expect(c.samples.filter((s) => s.t >= drop).every((s) => !s.covered)).toBe(true);
  });
});

describe('the cover is for a bombing run and nothing else', () => {
  interface Tick { t: number; layer: string; covered: boolean; shots: number; hp: number; mayPick: boolean }
  type Orders = (t: number, jet: SimObject, w: ReturnType<typeof u2050World>, depots: { east: SimObject; north: SimObject; south: SimObject }) => void;

  /** One Comet off a Flight Deck at (500, 500) with a Lumen (anti-air, range 230) beside the deck; `orders` is called each tick. `mayPick` is whether that Lumen's weapon set would pick the Comet this tick. */
  function runD(orders: Orders, ticks: number): { at: (t: number) => Tick; between: (from: number, to: number) => Tick[]; lift: number } {
    const w = u2050World(7, undefined, 3000);
    w.make('u2050.FusionPlant', ME, 300, 300);
    w.make('u2050.FusionPlant', ME, 400, 300);
    const deck = w.make('u2050.FlightDeck', ME, 500, 500);
    w.make('u2050.OpsCenter', ME, 300, 500);
    const lumen = w.make('u2050.Lumen', FOE, 560, 640);
    const depots = { east: w.make('u2050.Depot', FOE, 1700, 500), north: w.make('u2050.Depot', FOE, 500, 1700), south: w.make('u2050.Depot', FOE, 500, 2600) };
    w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: 'u2050.Comet', count: 1 }, 'ai');
    const chooseFor = (id: number): string | null => (weaponsOf(lumen) as unknown as { chooseFor(t: { kind: 'object'; id: number }): string | null }).chooseFor({ kind: 'object', id });
    const out: Tick[] = [];
    let jet: SimObject | undefined;
    let lift = 0;
    for (let t = 1; t <= ticks; t++) {
      w.run(1);
      jet ??= w.world.objects().find((o) => o.template.id === 'u2050.Comet' && o.owner === ME);
      if (jet === undefined) continue;
      if (lift === 0 && jetControlOf(jet)!.currentFlightState() === 'takingOff') lift = t;
      orders(t, jet, w, depots);
      out.push({ t, layer: jet.layer, covered: dropCovered(jet), shots: weaponsOf(jet)?.shotsFired ?? 0, hp: jet.slots.body?.health ?? 0, mayPick: chooseFor(jet.id) !== null });
    }
    return { at: (t) => out.find((s) => s.t === t)!, between: (from, to) => out.filter((s) => s.t >= from && s.t <= to), lift };
  }
  const order = (w: ReturnType<typeof u2050World>, jet: SimObject, cmd: Record<string, unknown>): void => { w.world.enqueue({ player: ME, objects: [jet.id], ...cmd } as never, 'ai'); };
  const BOMB_AT = 900; // the Comet is parked and ready from about tick 870

  it('a move order from the pad: it rises, flies and waits with no cover, and the Lumen may pick it while it is in range', () => {
    const d = runD((t, jet, w) => { if (t === BOMB_AT) order(w, jet, { type: 'move', to: { x: 2400, y: 500 } }); }, 2400);
    const up = d.between(BOMB_AT, 2400).filter((s) => s.layer === 'air');
    expect(up.length).toBeGreaterThan(1000); // it is aloft for most of the 1,500 ticks
    expect(d.between(BOMB_AT, 2400).some((s) => s.covered), 'covered at any tick').toBe(false);
    expect(up.some((s) => s.mayPick), 'the Lumen may pick it').toBe(true);
  });

  it('one move order and then no more: still not covered 1,500 ticks later and still aloft or on its way home', () => {
    const d = runD((t, jet, w) => { if (t === BOMB_AT) order(w, jet, { type: 'move', to: { x: 1700, y: 1000 } }); }, 3000);
    expect(d.between(BOMB_AT, 3000).some((s) => s.covered)).toBe(false);
    expect(d.at(2400).shots).toBe(0);
  });

  it('a move order given to a bombing Comet in the air ends the cover on the next tick, and it stays ended', () => {
    const d = runD((t, jet, w, depots) => {
      if (t === BOMB_AT) order(w, jet, { type: 'attackObject', target: depots.east.id });
      if (t === BOMB_AT + 80) order(w, jet, { type: 'move', to: { x: 1000, y: 1400 } });
    }, 1700);
    const before = d.between(BOMB_AT + 1, BOMB_AT + 80);
    expect(before.length).toBe(80);
    expect(before.every((s) => s.covered), 'covered from the rise to the move order').toBe(true);
    expect(d.at(BOMB_AT + 80).shots).toBe(0);
    expect(d.between(BOMB_AT + 81, 1700).some((s) => s.covered), 'covered again without a bombing order').toBe(false);
  });

  it('a bombing order replaced by a move and then by a new bombing order: the cover is back at the new order, and ends with the bomb', () => {
    const d = runD((t, jet, w, depots) => {
      if (t === BOMB_AT) order(w, jet, { type: 'attackObject', target: depots.east.id });
      if (t === BOMB_AT + 80) order(w, jet, { type: 'move', to: { x: 800, y: 700 } });
      if (t === BOMB_AT + 200) order(w, jet, { type: 'attackObject', target: depots.east.id });
    }, 1700);
    const gap = d.between(BOMB_AT + 81, BOMB_AT + 200);
    expect(gap.some((s) => s.covered)).toBe(false);
    const drop = d.between(BOMB_AT + 200, 1700).find((s) => s.shots > 0)!.t;
    const back = d.between(BOMB_AT + 201, drop - 1);
    expect(back.length).toBeGreaterThan(50);
    expect(back.every((s) => s.covered)).toBe(true);
    expect(d.between(drop, 1700).some((s) => s.covered)).toBe(false);
  });

  it("the computer's seek orders are bombing orders: a hunt given again every 20 ticks from the pad is covered through the rise and from the first order in the air to the first bomb, and not after", () => {
    // a hunt given to a parked jet is held (`holdSeekOrder`): the jet rises, then the computer gives the hunt again; the rise is covered by the held order, the air from the second order on
    const d = runD((t, jet, w) => { if (t >= BOMB_AT && (t - BOMB_AT) % 20 === 0) order(w, jet, { type: 'hunt' }); }, 1700);
    const drop = d.between(BOMB_AT, 1700).find((s) => s.shots > 0)!.t;
    expect(d.between(d.lift, d.lift + 13).every((s) => s.covered), 'the rise').toBe(true);
    const air = d.between(BOMB_AT, 1700).find((s) => s.layer === 'air' && s.t > BOMB_AT + 20)!.t;
    const run = d.between(air, drop - 1);
    expect(run.length).toBeGreaterThan(100);
    expect(run.every((s) => s.covered)).toBe(true);
    expect(d.between(drop, 1700).some((s) => s.covered)).toBe(false);
  });

  it('a Comet that rose only to free its pad (vacated) and is then given a move order is not covered', () => {
    const d = runVacated(() => ({ type: 'move', to: { x: 1200, y: 800 } }));
    expect(d.waiting).toEqual({ covered: false, shots: 0, lumenMayPick: true });
    expect(d.samples.length).toBe(600);
    expect(d.samples.some((s) => s.covered), 'covered at any tick').toBe(false);
    expect(d.samples.some((s) => s.mayPick), 'the Lumen may pick it').toBe(true);
  });

  it('a bombing order given again and again cannot keep the cover past the cap: it ends COVER_CAP_TICKS after the rise with no bomb dropped', () => {
    const d = runD((t, jet, w, depots) => {
      if (t >= BOMB_AT && (t - BOMB_AT) % 40 === 0) order(w, jet, { type: 'attackObject', target: ((t - BOMB_AT) / 40) % 2 === 0 ? depots.north.id : depots.east.id });
    }, 3000);
    const lift = d.lift;
    expect(COVER_CAP_TICKS).toBe(1000);
    const window = d.between(lift, lift + COVER_CAP_TICKS);
    expect(window.every((s) => s.covered), 'covered to the cap').toBe(true);
    expect(d.at(lift + COVER_CAP_TICKS).shots, 'no bomb dropped yet').toBe(0);
    const past = d.between(lift + COVER_CAP_TICKS + 1, lift + COVER_CAP_TICKS + 200);
    expect(past.every((s) => !s.covered), 'then it is an ordinary target').toBe(true);
    expect(past.every((s) => s.shots === 0)).toBe(true);
  });
});
