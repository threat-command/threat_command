// Shared scenes of the 2050 refill station tests (slice F1): a Flight Deck on power, aircraft out of ammo over it, and the Zero Hour airfield's rules (the same airfield with the key taken out).
import { expect } from 'vitest';
import type { SimObject, WeaponSlot } from '../../src';
import { WEAPON_SLOTS } from '../../src/contracts';
import { parkingOf } from '../../src/airfield';
import { jetControlOf } from '../../src/ai/jet';
import { weaponsOf } from '../../src/combat/slots';
import { u2050World } from './u2050';
import type { RulesFiles, U2050World } from './u2050';

export const ME = 1;
export const PADS = 4;
export type Edit = (f: RulesFiles) => void;

/** The Zero Hour airfield's rules: the same airfield with the 2050 keys (refill station, capacity) taken out. */
export const noKey: Edit = (f) => {
  for (const o of (f['objects'] as unknown as { entries: { components: { type: string; config: Record<string, unknown> }[] }[] }).entries) {
    for (const c of o.components) if (c.type === 'parkingPlace') { delete c.config['refillStation']; delete c.config['capacity']; }
  }
};

/** A Flight Deck (and a second one at `second`) on power, run until built. */
export function deckScene(seed: number, edit?: Edit, second = false): { w: U2050World; deck: SimObject; deck2: SimObject | undefined } {
  const w = u2050World(seed, edit);
  for (const [t, x, y] of [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500], ['FlightDeck', 800, 800]] as const) w.make(`u2050.${t}`, ME, x, y);
  if (second) w.make('u2050.FlightDeck', ME, 1000, 800);
  w.run(30);
  const decks = w.world.objects().filter((o) => o.template.id === 'u2050.FlightDeck');
  return { w, deck: decks[0]!, deck2: decks[1] };
}

export const pad = (deck: SimObject, o: SimObject): number => parkingOf(deck)!.spaceIndex(o.id);

/** A Shade already in the air over the deck, as if it had taken off earlier (it holds no pad). */
export function airborne(w: U2050World, deck: SimObject, i: number): SimObject {
  const s = w.make('u2050.Shade', ME, 700 + i * 30, 500, 100);
  s.layer = 'air';
  s.producer = deck.id;
  jetControlOf(s)!.allowAir = true;
  return s;
}

const baseSlot = (o: SimObject): WeaponSlot => WEAPON_SLOTS.find((slot) => weaponsOf(o)!.reloadRule(slot) === 'returnToBase')!;
export const clipOf = (o: SimObject): { remaining: number; clipSize: number } => weaponsOf(o)!.ammoOf(baseSlot(o));
export const empty = (o: SimObject): void => weaponsOf(o)!.setClipPercentFull(baseSlot(o), 0, true);
export const served = (o: SimObject): boolean => clipOf(o).remaining === clipOf(o).clipSize;
export const killedBy = { damage: { source: null, sourcePlayer: null, damageType: 'unresistable' as const, deathType: 'normal' as const, amount: 1, weapon: null }, killer: null };

/** Six Shades out of ammo over one deck, run until the pads are full and two are in line. */
export function lineUp(w: U2050World, deck: SimObject): SimObject[] {
  const jets = Array.from({ length: 6 }, (_, i) => airborne(w, deck, i));
  w.run(2);
  for (const j of jets) empty(j);
  for (let i = 0; i < 1500; i++) {
    w.run(1);
    if (jets.filter((j) => pad(deck, j) < 0 && !served(j)).length >= 2 && jets.filter((j) => pad(deck, j) >= 0).length === PADS) break;
  }
  expect(jets.filter((j) => pad(deck, j) >= 0)).toHaveLength(PADS);
  expect(jets.filter((j) => pad(deck, j) < 0 && !served(j))).toHaveLength(2);
  return jets;
}
