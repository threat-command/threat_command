// The deck goes from under an aircraft (docs/plans/2050-generals-build.md section 7, slice F2; found by the tester: a Flight Deck sold with a Shade parked on it left the Shade hanging at deck
// height over empty ground for good). On the committed 2050 rules: an aircraft standing or rolling on a deck that is removed (sold, scripted away) comes down to the ground under it at once and is an
// ordinary grounded aircraft that takes off and uses another airfield; an airfield captured or merely unpowered keeps its deck; an airfield destroyed kills what stands on it (as before) and leaves the
// flying ones flying; a hovering helicopter is not on the deck at all. No aircraft ends floating at deck height with no deck, below the ground, or unable to fly again.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { overDeck, deckPlane } from '../../src/airfield/deck';
import { jetControlOf } from '../../src/ai/jet';
import { hasStatus } from '../../src/core/status';
import { deckScene, empty, killedBy, lineUp, pad } from '../fixtures/airfieldRefill';
import { u2050World } from '../fixtures/u2050';

type Scene = ReturnType<typeof deckScene>;
const stateOf = (o: SimObject): string | null => jetControlOf(o)?.currentFlightState() ?? null;
const gone = (s: Scene, o: SimObject): boolean => {
  const live = s.w.world.get(o.id);
  return live === undefined || hasStatus(live.status, 'dying') || hasStatus(live.status, 'destroyed');
};

// A pad jet (every 2050 fixed-wing jet on these airfields) never taxis: it is made on its pad (`orient`), rises straight off it (`takingOff`: at deck height for its first ticks, then
// climbing) and comes straight down onto it (`landing`, then `orient` again on the deck). The states a runway jet passed through on the deck are these.
const STATES = ['made', 'parked', 'liftOff', 'takingOff', 'landing', 'landed'] as const;
type State = (typeof STATES)[number];
/** States in which the aircraft stands on the deck (as against climbing out or coming in to land); a lift-off is still on it for its first ticks. */
const ON_DECK = new Set<State>(['made', 'parked', 'liftOff', 'landed']);

/** Two Flight Decks (800, 800 and 1000, 800) on power and a Shade made at the first, driven to `state`: just made, parked, lifting off, climbing out, coming in to land, or just landed. */
function reach(state: State, seed = 5): Scene & { a: SimObject } {
  const sc = deckScene(seed, undefined, true);
  const { w, deck } = sc;
  const plane = deckPlane(deck)!;
  w.world.enqueue({ type: 'train', player: 1, objects: [deck.id], template: 'u2050.Shade' });
  const find = (): SimObject | undefined => w.world.objects().find((o) => o.template.id === 'u2050.Shade' && o.owner === 1);
  let phase = 0;
  for (let i = 0; i < 6000; i++) {
    w.run(1);
    const a = find();
    if (a === undefined) continue;
    const st = stateOf(a);
    if (phase === 0 && state === 'made' && st === 'orient') return { ...sc, a };
    const parked = st === null && a.layer === 'ground' && a.pos.x !== 800;
    if (phase === 0 && parked && state === 'parked') { w.run(100); return { ...sc, a }; }
    if (phase === 0 && parked) { w.run(100); w.world.enqueue({ type: 'move', player: 1, objects: [a.id], to: { x: 1500, y: 1500 } }); phase = 1; }
    if (phase === 1 && state === 'liftOff' && st === 'takingOff' && a.pos.z <= plane + 0.5) return { ...sc, a };
    if (phase === 1 && state === 'takingOff' && st === 'takingOff' && a.pos.z > plane + 10) return { ...sc, a };
    if (phase === 1 && a.layer === 'air' && a.pos.z > 80) { empty(a); phase = 2; }
    if (phase === 2 && state === 'landing' && st === 'landing') return { ...sc, a };
    if (phase === 2 && state === 'landed' && st === 'orient' && a.layer === 'ground') return { ...sc, a };
  }
  throw new Error(`the aircraft never reached ${state}`);
}

/** After the loss: the aircraft is dead, or on the ground (0), or on a deck that stands (the other Flight Deck, once it has landed there), or flying; never anywhere else. */
function whereIs(s: Scene, a: SimObject): 'dead' | 'ground' | 'deck' | 'flying' | 'nowhere' {
  if (gone(s, a)) return 'dead';
  if (Math.abs(a.pos.z) < 1e-6) return 'ground';
  for (const d of s.w.world.objects()) {
    const plane = d.template.parking === undefined ? null : deckPlane(d);
    if (plane !== null && !hasStatus(d.status, 'dying') && !hasStatus(d.status, 'destroyed') && overDeck(d, a.pos.x, a.pos.y) && Math.abs(a.pos.z - plane) < 1e-6) return 'deck';
  }
  return a.pos.z >= 50 ? 'flying' : 'nowhere';
}

/** The aircraft can still fly: told to go to a far point it climbs away from wherever it is and gets there. */
function flies(s: Scene, a: SimObject): boolean {
  s.w.world.enqueue({ type: 'move', player: a.owner, objects: [a.id], to: { x: 1500, y: 1500 } });
  let top = 0;
  for (let i = 0; i < 900; i++) {
    s.w.run(1);
    top = Math.max(top, a.pos.z);
    if (top > 60 && Math.hypot(a.pos.x - 1500, a.pos.y - 1500) < 300) return true;
  }
  return false;
}

describe('the deck goes from under an aircraft', () => {
  it('a Flight Deck sold with a Shade parked on it: the Shade is on the ground within a second of the sale completing, and flies again', () => {
    const { w, deck } = deckScene(5);
    w.world.enqueue({ type: 'train', player: 1, objects: [deck.id], template: 'u2050.Shade' });
    expect(w.until(() => w.world.objects().some((o) => o.template.id === 'u2050.Shade' && jetControlOf(o)!.currentFlightState() === null && o.pos.x !== 800), 3000)).toBe(true);
    w.run(100);
    const a = w.world.objects().find((o) => o.template.id === 'u2050.Shade')!;
    expect(a.pos.z).toBeCloseTo(deckPlane(deck)!, 6);
    w.world.enqueue({ type: 'sell', player: 1, objects: [deck.id] });
    expect(w.until(() => w.world.get(deck.id) === undefined, 600), 'the sale completed').toBe(true);
    w.run(30);
    expect(a.pos.z).toBe(0);
    expect(a.slots.physics!.isAirborne()).toBe(false);
    w.run(1200);
    expect(a.pos.z, 'still on the ground a long time after, not hanging at deck height').toBe(0);
    expect(gone({ w, deck, deck2: undefined }, a)).toBe(false);
    expect(flies({ w, deck, deck2: undefined }, a), 'it takes off from the ground and flies to a far point').toBe(true);
  }, 120_000);

  for (const state of STATES) {
    it(`the airfield is removed (the end of a sale, a script) while the Shade is ${state}: it never ends floating, below ground or unable to fly${ON_DECK.has(state) ? '; it is on the ground at once' : ''}`, () => {
      const s = reach(state);
      const { w, deck, a } = s;
      expect(a.pos.z, 'standing on the deck, or on its way to or from it').toBeGreaterThan(20);
      w.world.destroy(deck.id);
      if (ON_DECK.has(state)) {
        expect(a.pos.z, `${state}: down on the ground at once`).toBe(0);
        expect(a.slots.physics!.isAirborne()).toBe(false);
      }
      w.run(2);
      // a jet in its first ticks of lift-off has the order that sent it up, and rises again from the ground at once: it is not held down
      if (ON_DECK.has(state) && state !== 'liftOff') {
        expect(Math.abs(a.pos.z), `${state}: still on the ground two ticks on`).toBe(0);
        expect(a.slots.physics!.isAirborne()).toBe(false);
      }
      if (state === 'takingOff') expect(a.layer, 'climbing out when the deck went: it is flying, and in the air layer').toBe('air');
      let low = a.pos.z;
      for (let i = 0; i < 1500; i++) { w.run(1); low = Math.min(low, a.pos.z); }
      expect(low, 'never below the ground').toBeGreaterThanOrEqual(0);
      expect(['ground', 'deck', 'flying'], `${state}: ended at z=${a.pos.z} (${whereIs(s, a)})`).toContain(whereIs(s, a));
      expect(flies(s, a), `${state}: still able to take off and fly`).toBe(true);
    }, 180_000);

    it(`the airfield is captured while the Shade is ${state}: the deck stays, the Shade rests on it or is flying, and can fly`, () => {
      const s = reach(state);
      const { w, deck, a } = s;
      w.world.changeOwner(deck, 3, 'capture');
      w.run(900); // 600 caught one still climbing out (z 26) on the pads of the 2026-12-13 look pass: the way to the runway is a little longer
      expect(['deck', 'flying', 'ground'],`${state}: ended at z=${a.pos.z} (${whereIs(s, a)})`).toContain(whereIs(s, a));
      if (whereIs(s, a) === 'deck') expect(Math.abs(a.pos.z - deckPlane(deck)!)).toBeLessThan(1e-6);
      expect(flies(s, a), `${state}: still able to fly`).toBe(true);
    }, 180_000);

    it(`the airfield is destroyed while the Shade is ${state}: what stands or rolls on it is destroyed with it; one that is flying is left flying; none is left floating`, () => {
      const s = reach(state);
      const { w, deck, a } = s;
      w.world.kill(deck.id, killedBy);
      w.run(1500);
      const where = whereIs(s, a);
      if (ON_DECK.has(state) || state === 'takingOff' || state === 'landing') expect(where, `${state}: destroyed with the airfield`).toBe('dead');
      expect(['dead', 'ground', 'deck', 'flying'], `${state}: ended at z=${a.pos.z} (${where})`).toContain(where);
    }, 180_000);
  }

  it('Shades waiting in line over a deck that is removed: none ends floating or below ground, and the ones with no ammo are served at the other deck', () => {
    const s = deckScene(5, undefined, true);
    const { w, deck, deck2 } = s;
    const jets = lineUp(w, deck);
    expect(jets.filter((j) => pad(deck, j) < 0)).toHaveLength(2);
    w.world.destroy(deck.id);
    w.run(2);
    for (const j of jets) {
      if (j.pos.z < 50) expect(j.pos.z, 'one that was on a pad is on the ground').toBe(0);
    }
    for (let i = 0; i < 2500; i++) w.run(1);
    for (const j of jets) {
      const where = whereIs({ ...s }, j);
      expect(['ground', 'deck', 'flying'], `a Shade ended at z=${j.pos.z} (${where})`).toContain(where);
    }
    expect(jets.filter((j) => pad(deck2!, j) >= 0).length, 'the second deck serves the ones that came to it').toBeGreaterThan(0);
  }, 240_000);

  it('an unpowered Flight Deck keeps its deck: the Shade parked on it stays at deck height', () => {
    const s = deckScene(5);
    const { w, deck } = s;
    w.world.enqueue({ type: 'train', player: 1, objects: [deck.id], template: 'u2050.Shade' });
    expect(w.until(() => w.world.objects().some((o) => o.template.id === 'u2050.Shade' && jetControlOf(o)!.currentFlightState() === null && o.pos.x !== 800), 3000)).toBe(true);
    w.run(100);
    const a = w.world.objects().find((o) => o.template.id === 'u2050.Shade')!;
    w.world.setDisabled(deck, 'underpowered', true);
    w.run(300);
    expect(a.pos.z).toBeCloseTo(deckPlane(deck)!, 6);
    w.world.setDisabled(deck, 'hacked', true);
    w.run(300);
    expect(a.pos.z).toBeCloseTo(deckPlane(deck)!, 6);
  }, 60_000);

  it('a Mantis hovers 100 above the ground over its pad: it is not on the deck, clear of it by more than the deck is high, and when the deck is removed it keeps hovering', () => {
    const { w, deck } = deckScene(5, undefined, true);
    w.world.enqueue({ type: 'train', player: 1, objects: [deck.id], template: 'u2050.Mantis' });
    const find = (): SimObject | undefined => w.world.objects().find((o) => o.template.id === 'u2050.Mantis');
    expect(w.until(() => find() !== undefined, 6000)).toBe(true);
    w.run(300);
    const m = find()!;
    const plane = deckPlane(deck)!;
    expect(overDeck(deck, m.pos.x, m.pos.y)).toBe(true);
    expect(m.pos.z).toBeGreaterThan(95);
    expect(m.pos.z).toBeLessThan(105);
    // "well above the deck, not on it": the hover sits clear of the deck by more than the deck's own height above the ground (the old absolute 70 was 100 less a 24.85 deck, less slack)
    expect(m.pos.z - plane).toBeGreaterThan(deck.template.parking!.deckHeight!);
    w.world.destroy(deck.id);
    w.run(300);
    expect(m.pos.z, 'still hovering at its own height').toBeGreaterThan(95);
    expect(m.pos.z).toBeLessThan(105);
  }, 120_000);

  it('a Bison hovers over its pad at the Airstrip in the same way, and when the Airstrip is removed it keeps hovering', () => {
    const w = u2050World(5);
    for (const [t, x, y] of [['FusionFurnace', 300, 300], ['FusionFurnace', 400, 300], ['SupplyYard', 300, 500], ['Airstrip', 800, 800]] as const) w.make(`u2050.${t}`, 2, x, y);
    w.run(30);
    const strip = w.world.objects().find((o) => o.template.id === 'u2050.Airstrip')!;
    w.world.enqueue({ type: 'train', player: 2, objects: [strip.id], template: 'u2050.Bison' });
    const find = (): SimObject | undefined => w.world.objects().find((o) => o.template.id === 'u2050.Bison');
    expect(w.until(() => find() !== undefined, 9000)).toBe(true);
    w.run(300);
    const b = find()!;
    const plane = deckPlane(strip)!;
    expect(b.pos.z - plane, 'hovering well above the deck').toBeGreaterThan(70);
    w.world.destroy(strip.id);
    w.run(300);
    expect(b.pos.z - 0, 'keeps hovering at its own height').toBeGreaterThan(95);
  }, 240_000);
});
