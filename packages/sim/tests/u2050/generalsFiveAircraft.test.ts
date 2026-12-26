// Group test 3 check 1 (tester, 2026-12-13): Skyward general, one Flight Deck, five aircraft mixing Talons and Shrikes, on the committed 2050 rules and the real engine parts.
// Five are produced; four hold pads, the others are in the air or waiting for one; after every aircraft is put out of ammo they all rearm and none is stuck away from the deck.
import { describe, expect, it } from 'vitest';
import type { SimObject, WeaponSlot } from '../../src';
import { WEAPON_SLOTS } from '../../src/contracts';
import { parkingOf } from '../../src/airfield';
import { weaponsOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ME = 1;
const PADS = 4;
const SKYWARD = 'u2050.Upgrade_GeneralSkyward';

function scene(): { w: U2050World; deck: SimObject } {
  const w = u2050World(7);
  w.world.services.economy.addPlayerUpgrade(ME, SKYWARD);
  for (const [t, x, y] of [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500], ['FlightDeck', 800, 800]] as const) w.make(`u2050.${t}`, ME, x, y);
  w.run(30);
  return { w, deck: w.world.objects().find((o) => o.template.id === 'u2050.FlightDeck')! };
}

const fleet = (w: U2050World): SimObject[] => w.world.objects().filter((o) => o.owner === ME && (o.template.id === 'u2050.Talon' || o.template.id === 'u2050.Shrike'));
const entries = (deck: SimObject): readonly unknown[] => (deck.slots.production as unknown as { entries(): readonly unknown[] }).entries();
const pad = (deck: SimObject, o: SimObject): number => parkingOf(deck)!.spaceIndex(o.id);
const dist = (a: SimObject, b: SimObject): number => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);

/** The weapon slot whose rounds reload only at a base. */
const baseSlot = (o: SimObject): WeaponSlot => WEAPON_SLOTS.find((slot) => weaponsOf(o)!.reloadRule(slot) === 'returnToBase')!;
const clipOf = (o: SimObject): { remaining: number; clipSize: number } => weaponsOf(o)!.ammoOf(baseSlot(o));
const empty = (o: SimObject): void => weaponsOf(o)!.setClipPercentFull(baseSlot(o), 0, true);

/** Orders the given aircraft one at a time at the deck and runs until all of them exist. */
function produce(w: U2050World, deck: SimObject, templates: string[]): void {
  for (const t of templates) w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: t });
  w.run(1);
  w.until(() => fleet(w).length === templates.length, 4500);
  expect(fleet(w)).toHaveLength(templates.length);
  expect(entries(deck)).toHaveLength(0);
}

/** Pads in use by aircraft on the ground: each on its own pad, at most four. */
function checkPads(w: U2050World, deck: SimObject): number[] {
  const onPads = fleet(w).filter((s) => s.layer === 'ground' && pad(deck, s) >= 0 && pad(deck, s) < PADS);
  const pads = onPads.map((s) => pad(deck, s));
  expect(new Set(pads).size).toBe(pads.length); // no two aircraft on one pad
  expect(onPads.length).toBeLessThanOrEqual(PADS);
  return pads;
}

describe('Skyward: five aircraft at one Flight Deck', () => {
  it('three Talons and two Shrikes are all produced; no two share a pad; the rest fly', () => {
    const { w, deck } = scene();
    produce(w, deck, ['u2050.Talon', 'u2050.Talon', 'u2050.Talon', 'u2050.Shrike', 'u2050.Shrike']);
    w.run(900);
    const pads = checkPads(w, deck);
    expect(pads.length).toBe(PADS); // four are on the ground at pads ...
    expect(fleet(w).filter((s) => s.layer === 'air')).toHaveLength(1); // ... and the fifth is in the air waiting for one
  }, 120_000);

  it('five Talons: all produced; sent to fire until out of ammo, each rearms at the deck and none is stuck away from it', () => {
    const { w, deck } = scene();
    produce(w, deck, ['u2050.Talon', 'u2050.Talon', 'u2050.Talon', 'u2050.Talon', 'u2050.Talon']);
    w.run(900);
    checkPads(w, deck);
    // two unarmed Kiln Bisons (485 health each) 500 away: five Talons of two missiles of 48 empty their clips on them
    const bisons = [w.make('u2050.Bison', 2, 1100, 600), w.make('u2050.Bison', 2, 1100, 700)];
    const ids = fleet(w).map((s) => s.id);
    w.world.enqueue({ type: 'attackObject', player: ME, objects: ids, target: bisons[0]!.id });
    w.run(1);
    const emptied = w.until(() => fleet(w).every((s) => clipOf(s).remaining === 0), 3000);
    expect(emptied).toBe(true);
    // each lands and rearms at the deck: full clips again, and every aircraft back within 400 of the deck
    const rearmed = w.until(() => fleet(w).every((s) => clipOf(s).remaining === clipOf(s).clipSize), 6000);
    expect(rearmed).toBe(true);
    w.run(300);
    for (const s of fleet(w)) expect(dist(s, deck)).toBeLessThan(400); // none stuck away from the deck
    checkPads(w, deck);
    // the fifth aircraft needs ammo while all four pads are taken: it holds near the deck, then takes a pad when the four sortie and a pad frees
    const fifth = fleet(w).find((s) => s.layer === 'air')!;
    const onPads = fleet(w).filter((s) => s.id !== fifth.id);
    empty(fifth);
    w.run(200);
    expect(dist(fifth, deck)).toBeLessThan(400);
    const third = w.make('u2050.Bison', 2, 1100, 800);
    w.world.enqueue({ type: 'attackObject', player: ME, objects: onPads.map((s) => s.id), target: third.id });
    w.run(1);
    const landed = w.until(() => fifth.layer === 'ground' && pad(deck, fifth) >= 0 && pad(deck, fifth) < PADS, 6000);
    expect(landed).toBe(true);
    checkPads(w, deck);
  }, 120_000);
});
