// The 2050 airfield as a refill station (docs/plans/2050-generals-build.md section 7, slice F1), on the committed 2050 rules and the real engine parts.
// solar.io: "The game allows more than 4 aircraft to be built, but I don't think they actually get produced ... the airfield [should] essentially be a creation and refill station.
// More than 4 units are possible, but only 4 can refill or heal at the same time."
// Before the change the Flight Deck took the money for a fifth and sixth Shrike and then stalled at 100 percent for ever: a pad was an aircraft's home, held in the air too, so four
// aircraft owned the airfield and no fifth could leave it.
import { describe, expect, it } from 'vitest';
import type { SimObject, WeaponSlot } from '../../src';
import { WEAPON_SLOTS } from '../../src/contracts';
import { parkingOf } from '../../src/airfield';
import { jetControlOf } from '../../src/ai/jet';
import { weaponsOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ME = 1;
const PADS = 4;

function deckScene(seed = 5, edit?: (f: RulesFiles) => void): { w: U2050World; deck: SimObject } {
  const w = u2050World(seed, edit);
  for (const [t, x, y] of [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500], ['FlightDeck', 800, 800]] as const) w.make(`u2050.${t}`, ME, x, y);
  w.run(30);
  return { w, deck: w.world.objects().find((o) => o.template.id === 'u2050.FlightDeck')! };
}

const shrikes = (w: U2050World): SimObject[] => w.world.objects().filter((o) => o.template.id === 'u2050.Shrike' && o.owner === ME);
const entries = (deck: SimObject): readonly { percent: number }[] => (deck.slots.production as unknown as { entries(): readonly { percent: number }[] }).entries();
const money = (w: U2050World): number => w.world.players[ME]!.money;
const pad = (deck: SimObject, o: SimObject): number => parkingOf(deck)!.spaceIndex(o.id);

/** Orders `n` Shrikes at the deck. */
function orderShrikes(w: U2050World, deck: SimObject, n: number): void {
  for (let i = 0; i < n; i++) w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: 'u2050.Shrike' });
  w.run(1);
}

/** A Shade of the deck's (its strike rounds reload only at a base), already in the air over it as if it had taken off earlier. */
function airborne(w: U2050World, deck: SimObject, i: number): SimObject {
  const s = w.make('u2050.Shade', ME, 700 + i * 30, 500, 100);
  s.layer = 'air';
  s.producer = deck.id;
  jetControlOf(s)!.allowAir = true;
  return s;
}

/** The weapon slot whose rounds reload only at a base. */
const baseSlot = (o: SimObject): WeaponSlot => WEAPON_SLOTS.find((slot) => weaponsOf(o)!.reloadRule(slot) === 'returnToBase')!;
const clipOf = (o: SimObject): { remaining: number; clipSize: number } => weaponsOf(o)!.ammoOf(baseSlot(o));
const empty = (o: SimObject): void => weaponsOf(o)!.setClipPercentFull(baseSlot(o), 0, true);

describe('production at a refill station', () => {
  it('a fifth and sixth Shrike ordered at one Flight Deck are produced and take off, and nothing is paid for that is not built', () => {
    const { w, deck } = deckScene();
    const cost = w.world.services.economy.calcCostToBuild(ME, w.world.content.template('u2050.Shrike')!);
    const before = money(w);
    orderShrikes(w, deck, 6);
    expect(before - money(w)).toBe(6 * cost);
    let stalled = 0;
    let worst = 0;
    for (let i = 0; i < 4500 && (shrikes(w).length < 6 || entries(deck).length > 0); i++) {
      w.run(1);
      stalled = entries(deck)[0]?.percent !== undefined && entries(deck)[0]!.percent >= 100 ? stalled + 1 : 0; // a finished aircraft that cannot get out
      worst = Math.max(worst, stalled);
    }
    expect(shrikes(w)).toHaveLength(6);
    expect(entries(deck)).toHaveLength(0);
    expect(worst).toBeLessThan(5);
    expect(before - money(w)).toBe(6 * cost); // paid once each, nothing refunded, nothing taken twice
    w.run(900);
    // four took the four pads; the fifth and sixth had no pad and are in the air
    const flying = shrikes(w).filter((s) => s.layer === 'air');
    expect(flying.length).toBeGreaterThanOrEqual(2);
    expect(shrikes(w).filter((s) => pad(deck, s) >= 0 && pad(deck, s) < PADS).length).toBeLessThanOrEqual(PADS);
    // a pad jet made with every pad taken is made in the air over the deck (`exitedPad`): it never rises off a pad, so no `tookOff` for it, and the four on pads have not left them
    expect(w.events.filter((e) => e.type === 'tookOff')).toHaveLength(0);
    for (const s of flying) {
      expect(pad(deck, s)).toBe(-1);
      expect(jetControlOf(s)!.currentFlightState()).toBe('returning'); // waiting in the line for a pad
      expect(s.pos.z).toBeGreaterThan(20);
    }
  }, 120_000);

  it('the same orders on an airfield without the refillStation and capacity keys (the old rules) stall on the fifth Shrike: the keys are what changes it', () => {
    const noKey = (f: RulesFiles): void => {
      for (const o of (f['objects'] as unknown as { entries: { components: { type: string; config: Record<string, unknown> }[] }[] }).entries) {
        for (const c of o.components) if (c.type === 'parkingPlace') { delete c.config['refillStation']; delete c.config['capacity']; }
      }
    };
    const { w, deck } = deckScene(5, noKey);
    orderShrikes(w, deck, 6);
    w.run(4500);
    expect(shrikes(w)).toHaveLength(4);
    expect(entries(deck)).toHaveLength(2);
    expect(entries(deck)[0]!.percent).toBeGreaterThan(100);
  }, 120_000);

  it('a produced aircraft keeps a free pad when one is free, and four ordered at once all park as before', () => {
    const { w, deck } = deckScene();
    orderShrikes(w, deck, 4);
    w.until(() => shrikes(w).length === 4, 3000);
    w.run(600);
    expect(shrikes(w).map((s) => pad(deck, s)).sort()).toEqual([0, 1, 2, 3]);
    expect(shrikes(w).every((s) => s.layer === 'ground' && !jetControlOf(s)!.allowAir)).toBe(true);
  }, 120_000);
});

describe('pads are not homes', () => {
  it('four Shrikes in the air hold no pad, so two more ordered meanwhile park on free pads', () => {
    const { w, deck } = deckScene();
    orderShrikes(w, deck, 4);
    w.until(() => shrikes(w).length === 4, 3000);
    w.run(600);
    w.world.enqueue({ type: 'move', player: ME, objects: shrikes(w).map((s) => s.id), to: { x: 1800, y: 1800 } });
    expect(w.until(() => shrikes(w).every((s) => s.layer === 'air'), 1500)).toBe(true);
    w.run(300);
    expect(shrikes(w).map((s) => pad(deck, s))).toEqual([-1, -1, -1, -1]);
    const four = shrikes(w).map((s) => s.id);
    orderShrikes(w, deck, 2);
    expect(w.until(() => shrikes(w).length === 6, 2000)).toBe(true);
    w.run(600);
    const fresh = shrikes(w).filter((s) => !four.includes(s.id));
    expect(fresh.map((s) => pad(deck, s)).sort()).toEqual([0, 1]);
    expect(fresh.every((s) => s.layer === 'ground')).toBe(true);
  }, 120_000);
});

describe('helicopters and rally points at a refill station', () => {
  it('six Mantises ordered at one Flight Deck are all produced, and the two without a pad rise and hover', () => {
    const { w, deck } = deckScene();
    for (let i = 0; i < 6; i++) w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: 'u2050.Mantis' });
    const mantises = (): SimObject[] => w.world.objects().filter((o) => o.template.id === 'u2050.Mantis' && o.owner === ME);
    expect(w.until(() => mantises().length === 6 && entries(deck).length === 0, 6000)).toBe(true);
    w.run(900);
    const flying = mantises().filter((m) => m.layer === 'air');
    expect(flying.length).toBeGreaterThanOrEqual(2);
    for (const m of flying) expect(m.pos.z).toBeGreaterThan(20);
    expect(mantises().filter((m) => pad(deck, m) >= 0).length).toBeLessThanOrEqual(PADS);
  }, 120_000);

  it('a Shrike made while every pad is taken goes to the rally point, not just up', () => {
    const { w, deck } = deckScene();
    const rally = { x: 1500, y: 1500 };
    deck.slots.exit!.setRally(rally);
    orderShrikes(w, deck, 5);
    expect(w.until(() => shrikes(w).length === 5, 4000)).toBe(true);
    w.run(1200);
    const last = shrikes(w).find((s) => pad(deck, s) < 0)!;
    expect(last.layer).toBe('air');
    expect(Math.hypot(last.pos.x - rally.x, last.pos.y - rally.y)).toBeLessThan(300);
  }, 120_000);
});

describe('refilling at a refill station', () => {
  it('six Shades out of ammo refill four at a time; the other two wait their turn and are then served', () => {
    const { w, deck } = deckScene();
    const jets = Array.from({ length: 6 }, (_, i) => airborne(w, deck, i));
    w.run(2);
    for (const j of jets) empty(j);
    const served = new Set<number>();
    let mostAtOnce = 0;
    let waitedWhileFull = 0;
    for (let i = 0; i < 3000 && served.size < 6; i++) {
      w.run(1);
      const atPads = jets.filter((j) => pad(deck, j) >= 0);
      const refilling = atPads.filter((j) => jetControlOf(j)!.currentFlightState() === 'reload');
      mostAtOnce = Math.max(mostAtOnce, atPads.length);
      expect(refilling.length).toBeLessThanOrEqual(PADS);
      if (atPads.length === PADS && jets.filter((j) => pad(deck, j) < 0 && clipOf(j).remaining === 0).length === 2) waitedWhileFull++;
      for (const j of jets) if (clipOf(j).remaining === clipOf(j).clipSize) served.add(j.id);
    }
    expect(mostAtOnce).toBe(PADS);
    expect(waitedWhileFull).toBeGreaterThan(10); // four on the pads and two still empty and waiting, for a good while
    expect(served.size).toBe(6);
    for (const j of jets) expect(clipOf(j).remaining).toBe(clipOf(j).clipSize);
  }, 120_000);

  it('a waiting aircraft holds near the deck and does not die or give up', () => {
    const { w, deck } = deckScene();
    const jets = Array.from({ length: 6 }, (_, i) => airborne(w, deck, i));
    w.run(2);
    for (const j of jets) empty(j);
    // pad jets come down onto their pads quickly, and a refilled one takes off at once for a waiter: look from the first tick all four are refilling until a waiter gets a pad
    const refilling = (): SimObject[] => jets.filter((j) => pad(deck, j) >= 0 && jetControlOf(j)!.currentFlightState() === 'reload');
    expect(w.until(() => refilling().length === PADS, 600)).toBe(true);
    const waiting = jets.filter((j) => pad(deck, j) < 0);
    expect(waiting).toHaveLength(2);
    let held = 0;
    while (waiting.every((j) => pad(deck, j) < 0) && held < 400) {
      for (const j of waiting) {
        expect(jetControlOf(j)!.currentFlightState()).toBe('returning');
        expect(Math.hypot(j.pos.x - deck.pos.x, j.pos.y - deck.pos.y)).toBeLessThan(400);
        expect(j.slots.body!.health).toBe(j.slots.body!.maxHealth);
      }
      w.run(1);
      held++;
    }
    expect(held).toBeGreaterThan(20); // held for as long as the four refilled
    expect(held).toBeLessThan(400);
  }, 120_000);

  it('six damaged Shades ordered to land are repaired four at a time, and all six end at full health', () => {
    const { w, deck } = deckScene();
    const jets = Array.from({ length: 6 }, (_, i) => airborne(w, deck, i));
    w.run(2);
    for (const j of jets) j.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: j.slots.body!.maxHealth * 0.6, weapon: null });
    for (const j of jets) expect(j.slots.body!.health).toBeLessThan(j.slots.body!.maxHealth);
    w.world.enqueue({ type: 'enter', player: ME, objects: jets.map((j) => j.id), target: deck.id });
    let mostHealing = 0;
    let waitedWhileFull = 0;
    for (let i = 0; i < 4000 && jets.some((j) => j.slots.body!.health < j.slots.body!.maxHealth); i++) {
      w.run(1);
      const onPads = jets.filter((j) => pad(deck, j) >= 0 && pad(deck, j) < PADS);
      expect(onPads.length).toBeLessThanOrEqual(PADS);
      mostHealing = Math.max(mostHealing, onPads.filter((j) => j.slots.body!.health < j.slots.body!.maxHealth).length);
      if (onPads.length === PADS && jets.filter((j) => pad(deck, j) < 0 && j.slots.body!.health < j.slots.body!.maxHealth).length === 2) waitedWhileFull++;
    }
    for (const j of jets) expect(j.slots.body!.health).toBe(j.slots.body!.maxHealth);
    expect(mostHealing).toBe(PADS);
    expect(waitedWhileFull).toBeGreaterThan(10); // four on the pads, two damaged ones waiting
  }, 120_000);

  it('the line is first come, first served', () => {
    const { w, deck } = deckScene();
    const jets = Array.from({ length: 6 }, (_, i) => airborne(w, deck, i));
    w.run(2);
    for (const j of jets) empty(j);
    const gotPad: number[] = [];
    for (let i = 0; i < 3000 && gotPad.length < 6; i++) {
      w.run(1);
      for (const j of jets) if (pad(deck, j) >= 0 && !gotPad.includes(j.id)) gotPad.push(j.id);
    }
    expect(gotPad).toHaveLength(6);
    // the two that got a pad last are the two that asked last (the jets are made in order, and each asks on its first update)
    expect(new Set(gotPad.slice(4))).toEqual(new Set([jets[4]!.id, jets[5]!.id]));
  }, 120_000);
});

describe('the line for a pad', () => {
  it('a pad that frees up is held for the aircraft that asked first, whoever asks next', () => {
    const { w, deck } = deckScene();
    const pp = parkingOf(deck)!;
    const jets = Array.from({ length: 6 }, (_, i) => airborne(w, deck, i));
    for (const j of jets.slice(0, PADS)) expect(pp.reserveSpace(j.id, 0)).not.toBeNull();
    const [first, second] = [jets[4]!, jets[5]!];
    expect(pp.reserveSpace(first.id, 0)).toBeNull(); // every pad is taken: it joins the line
    expect(pp.reserveSpace(second.id, 0)).toBeNull();
    pp.releaseSpace(jets[0]!.id);
    expect(pp.reserveSpace(second.id, 0)).toBeNull(); // the pad is the first one's, though the second asks first this time
    expect(pp.reserveSpace(first.id, 0)).not.toBeNull();
    expect(pp.reserveSpace(second.id, 0)).toBeNull();
  });

  it('an aircraft that stops asking drops out of the line, and one that dies leaves it', () => {
    const { w, deck } = deckScene();
    const pp = parkingOf(deck)!;
    const jets = Array.from({ length: 6 }, (_, i) => airborne(w, deck, i));
    for (const j of jets.slice(0, PADS)) pp.reserveSpace(j.id, 0);
    expect(pp.reserveSpace(jets[4]!.id, 0)).toBeNull();
    w.run(10); // nobody asks again
    expect(pp.reserveSpace(jets[5]!.id, 0)).toBeNull();
    pp.releaseSpace(jets[0]!.id);
    expect(pp.reserveSpace(jets[5]!.id, 0)).not.toBeNull(); // the fifth went quiet: it is not owed the pad
  });
});

describe('the same run twice', () => {
  it('gives the same world hash, with aircraft waiting in line', () => {
    const run = (): number => {
      const { w, deck } = deckScene(9);
      orderShrikes(w, deck, 5);
      const jets = Array.from({ length: 3 }, (_, i) => airborne(w, deck, i));
      w.run(2);
      for (const j of jets) empty(j);
      w.run(1500);
      return w.world.hash();
    };
    expect(run()).toBe(run());
  }, 120_000);
});
