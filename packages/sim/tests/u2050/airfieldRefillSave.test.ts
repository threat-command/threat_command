// The 2050 refill station (slice F1) under a save. A checkpoint taken while aircraft wait in line must load into a world that runs on identically (the line, the pads and the
// waiters are saved state). Each case runs twice: with the `refillStation` key (2050) and with the key taken out (the Zero Hour airfield's rules). The loss of the airfield
// is in airfieldRefillLost.test.ts.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';
import { PADS, deckScene, killedBy, lineUp, noKey, pad, served } from '../fixtures/airfieldRefill';
import type { Edit } from '../fixtures/airfieldRefill';

/** Save at a point with a line, load into a fresh identical world, and run both on: the hashes must agree every tick. */
function saveLoad(edit: Edit | undefined, after: number, lose?: (w: U2050World, deck: SimObject) => void): { w: U2050World; b: U2050World; jets: SimObject[]; deck: SimObject; deck2: SimObject | undefined } {
  const { w, deck, deck2 } = deckScene(5, edit, lose !== undefined);
  const jets = lineUp(w, deck);
  if (lose !== undefined) {
    lose(w, deck);
    w.run(40); // the aircraft are leaving: take-offs and returns under way
  }
  const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
  const b = u2050World(5, edit);
  b.world.restore(saved as never);
  expect(b.world.hash()).toBe(w.world.hash());
  for (let i = 0; i < after; i++) {
    w.run(1);
    b.run(1);
    expect(b.world.hash(), `tick ${w.world.tick}`).toBe(w.world.hash());
  }
  return { w, b, jets, deck, deck2 };
}

describe('save with aircraft in line', () => {
  it('2050 refill station: the run after loading matches the run that never saved, tick for tick, and every aircraft is served', () => {
    const { w, b, jets, deck } = saveLoad(undefined, 900);
    expect(b.world.hash()).toBe(w.world.hash());
    const bDeck = b.world.get(deck.id)!;
    const bJets = jets.map((j) => b.world.get(j.id) as SimObject);
    // nobody is stuck: every shade is served, from the restored world's point of view as well
    expect(bJets.every(served)).toBe(true);
    expect(jets.every(served)).toBe(true);
    expect(bJets.map((j) => pad(bDeck, j)).filter((p) => p >= 0).length).toBeLessThanOrEqual(PADS);
  }, 120_000);

  it('no key (Zero Hour rules): a save with aircraft waiting for a pad loads and runs on identically', () => {
    const { w, b, jets } = saveLoad(noKey, 900);
    expect(b.world.hash()).toBe(w.world.hash());
    expect(jets.length).toBe(6);
  }, 120_000);
});

describe('save while the airfield is lost', () => {
  it('2050 refill station: a save taken as the aircraft leave a captured deck loads into a world that runs on identically, and they are all served at the other deck', () => {
    const { w, b, jets, deck2 } = saveLoad(undefined, 1500, (world, deck) => world.world.changeOwner(deck, 0, 'capture'));
    expect(jets.every(served)).toBe(true);
    expect(jets.map((j) => b.world.get(j.id) as SimObject).every(served)).toBe(true);
    expect(jets.map((j) => j.producer)).toEqual(jets.map(() => deck2!.id));
    expect(w.world.hash()).toBe(b.world.hash());
  }, 120_000);
});

describe('edges', () => {
  it('an aircraft that dies while holding a pad frees it for the next in line', () => {
    const { w, deck } = deckScene(5);
    const jets = lineUp(w, deck);
    const holder = jets.find((j) => pad(deck, j) >= 0)!;
    const waiter = jets.find((j) => pad(deck, j) < 0)!;
    w.world.kill(holder.id, killedBy);
    w.run(400);
    expect(w.world.get(waiter.id)).toBeDefined();
    expect(served(waiter), 'the waiter was served once the pad was freed').toBe(true);
  }, 120_000);
});
