// QA (generals track, 2050 rules): Talons and a Stratos sharing the Flight Deck refill station. Built slices: F1 (the airfield as a refill station, four pads), U1 (Talon, Stratos hidden).
// The question: do the new aircraft take pads, queue behind a full deck, and come back rearmed or repaired, and does a Stratos (no weapon, no ammo) still use a pad to heal?
import { describe, expect, it } from 'vitest';
import type { SimObject, WeaponSlot } from '../../src';
import { WEAPON_SLOTS } from '../../src/contracts';
import { parkingOf } from '../../src/airfield';
import { jetControlOf } from '../../src/ai/jet';
import { weaponsOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ME = 1;
const PADS = 4;

function deckScene(seed = 5): { w: U2050World; deck: SimObject } {
  const w = u2050World(seed);
  for (const [t, x, y] of [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500], ['FlightDeck', 800, 800]] as const) w.make(`u2050.${t}`, ME, x, y);
  w.run(30);
  return { w, deck: w.world.objects().find((o) => o.template.id === 'u2050.FlightDeck')! };
}

const pad = (deck: SimObject, o: SimObject): number => parkingOf(deck)!.spaceIndex(o.id);

/** An aircraft of the given template already in the air over the deck, as if it had taken off earlier. */
function airborne(w: U2050World, deck: SimObject, template: string, i: number): SimObject {
  const s = w.make(template, ME, 700 + i * 30, 500, 100);
  s.layer = 'air';
  s.producer = deck.id;
  const jc = jetControlOf(s);
  if (jc !== undefined) jc.allowAir = true;
  return s;
}

/** Empties the clip of the weapon whose rounds reload only at a base (as the airfieldRefill tests do). */
const empty = (o: SimObject): void => {
  const slot = WEAPON_SLOTS.find((x: WeaponSlot) => weaponsOf(o)!.reloadRule(x) === 'returnToBase')!;
  weaponsOf(o)!.setClipPercentFull(slot, 0, true);
};
const clipFull = (o: SimObject): boolean => {
  const slot = WEAPON_SLOTS.find((x: WeaponSlot) => weaponsOf(o)!.reloadRule(x) === 'returnToBase')!;
  const a = weaponsOf(o)!.ammoOf(slot);
  return a.remaining === a.clipSize;
};

const hp = (o: SimObject): { health: number; maxHealth: number } => o.slots.body!;

describe('Talons and a Stratos at one Flight Deck', () => {
  it('three empty Talons and two damaged Stratos ordered to land: at most four on pads, the rest queue, and all five end whole', () => {
    const { w, deck } = deckScene();
    const talons = Array.from({ length: 3 }, (_, i) => airborne(w, deck, 'u2050.Talon', i));
    const stratos = Array.from({ length: 2 }, (_, i) => airborne(w, deck, 'u2050.Stratos', 10 + i));
    w.run(2);
    for (const t of talons) empty(t);
    for (const s of stratos) s.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: hp(s).maxHealth * 0.5, weapon: null });
    for (const s of stratos) expect(hp(s).health).toBeLessThan(hp(s).maxHealth);
    w.world.enqueue({ type: 'enter', player: ME, objects: [...talons, ...stratos].map((o) => o.id), target: deck.id });
    let mostOnPads = 0;
    let queued = 0;
    let stratosOnPad = false;
    for (let i = 0; i < 4000; i++) {
      w.run(1);
      const onPads = [...talons, ...stratos].filter((o) => { const p = pad(deck, o); return p >= 0 && p < PADS; });
      expect(onPads.length).toBeLessThanOrEqual(PADS);
      mostOnPads = Math.max(mostOnPads, onPads.length);
      if (stratos.some((s) => onPads.includes(s))) stratosOnPad = true;
      if (onPads.length === PADS && [...talons, ...stratos].some((o) => pad(deck, o) < 0 || pad(deck, o) >= PADS)) queued++;
      if (stratos.every((s) => hp(s).health === hp(s).maxHealth) && stratosOnPad && talons.every(clipFull)) break;
    }
    expect(mostOnPads).toBe(PADS);
    expect(queued).toBeGreaterThan(0);
    expect(stratosOnPad).toBe(true);
    for (const s of stratos) expect(hp(s).health).toBe(hp(s).maxHealth);
    for (const t of talons) expect(clipFull(t)).toBe(true);
  }, 120_000);

  it('a Talon with an empty clip ordered to a deck with a Stratos on a pad rearms and does not take the Stratos pad', () => {
    const { w, deck } = deckScene();
    const t = airborne(w, deck, 'u2050.Talon', 0);
    const s = airborne(w, deck, 'u2050.Stratos', 1);
    w.run(2);
    empty(t);
    s.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: hp(s).maxHealth * 0.5, weapon: null });
    w.world.enqueue({ type: 'enter', player: ME, objects: [s.id], target: deck.id });
    w.run(2);
    w.world.enqueue({ type: 'enter', player: ME, objects: [t.id], target: deck.id });
    let talonPad = -1;
    let stratosPadSeen = -1;
    for (let i = 0; i < 3000; i++) {
      w.run(1);
      if (pad(deck, s) >= 0) stratosPadSeen = pad(deck, s);
      if (pad(deck, t) >= 0 && pad(deck, t) < PADS) talonPad = pad(deck, t);
      if (talonPad >= 0 && stratosPadSeen >= 0 && hp(s).health === hp(s).maxHealth && clipFull(t)) break;
    }
    expect(clipFull(t)).toBe(true);
    expect(stratosPadSeen).toBeGreaterThanOrEqual(0);
    expect(talonPad).toBeGreaterThanOrEqual(0);
    expect(talonPad).not.toBe(stratosPadSeen);
    expect(hp(s).health).toBe(hp(s).maxHealth);
  }, 120_000);
});
