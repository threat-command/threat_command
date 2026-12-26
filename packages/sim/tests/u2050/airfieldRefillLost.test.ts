// The 2050 refill station (slice F1) when its airfield is lost. A refill station is not a home: an aircraft that needs ammo or repair and has lost its airfield goes to another airfield of
// its side and joins the line there (destroyed, captured or sold). The trigger found by a tester: the four aircraft that held pads were still coming in to land when the deck died, flew on to the
// dead deck's spot, landed there and sat idle and empty for ever, because nothing looks for an airfield for an aircraft that stands on the ground. (Aircraft already parked on the ground when a
// deck is destroyed die with it, as at every airfield: that is the Zero Hour rule and is not changed.) Each case runs again with the `refillStation` key taken out (the Zero Hour airfield's
// rules), which behaves as it did before this slice.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { jetControlOf } from '../../src/ai/jet';
import { hasStatus } from '../../src/core/status';
import { ME, airborne, deckScene, empty, killedBy, lineUp, noKey, pad, served } from '../fixtures/airfieldRefill';
import type { Edit } from '../fixtures/airfieldRefill';
import type { U2050World } from '../fixtures/u2050';

const isDead = (o: SimObject | undefined): boolean => o === undefined || hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');
const state = (w: U2050World, jets: SimObject[], deck: SimObject): string =>
  JSON.stringify(jets.map((j) => ({ id: j.id, dead: isDead(j), served: served(j), pad: pad(deck, j), flight: jetControlOf(j)?.currentFlightState() ?? null, producer: j.producer, z: Math.round(j.pos.z) })));

const alive = (w: U2050World, jets: SimObject[]): SimObject[] => jets.map((j) => w.world.get(j.id)).filter((j): j is SimObject => j !== undefined && !isDead(j));

/** Runs until every aircraft in `jets` is served, or `max` ticks pass; the tick count, or null. */
function untilServed(w: U2050World, jets: SimObject[], max: number): number | null {
  for (let i = 0; i < max; i++) {
    if (jets.every(served)) return i;
    w.run(1);
  }
  return jets.every(served) ? max : null;
}

describe('the airfield is destroyed', () => {
  it('2050 refill station, a second Flight Deck of the side: the four that held pads (coming in to land) and the two in line all go to it and are served', () => {
    const { w, deck, deck2 } = deckScene(5, undefined, true);
    const jets = lineUp(w, deck);
    w.world.kill(deck.id, killedBy);
    expect(untilServed(w, jets, 2500), state(w, jets, deck)).not.toBeNull();
    expect(jets.map((j) => j.producer)).toEqual(jets.map(() => deck2!.id));
    expect(alive(w, jets)).toHaveLength(6);
  }, 120_000);

  it('no key (Zero Hour rules), the same loss: the four that held pads stay as they were (home at a dead airfield, empty), the two in line go to the other deck', () => {
    const { w, deck, deck2 } = deckScene(5, noKey, true);
    const jets = lineUp(w, deck);
    w.world.kill(deck.id, killedBy);
    w.run(2500);
    expect(jets.map(served), state(w, jets, deck)).toEqual([false, false, false, false, true, true]);
    expect(jets.map((j) => j.producer)).toEqual([deck.id, deck.id, deck.id, deck.id, deck2!.id, deck2!.id]);
  }, 120_000);

  it('2050 refill station, no other airfield: nothing crashes and nothing is left waiting for a pad; a new deck then serves them all', () => {
    const { w, deck } = deckScene(5);
    const jets = lineUp(w, deck);
    w.world.kill(deck.id, killedBy);
    w.run(900);
    expect(jets.filter((j) => jetControlOf(j)!.currentFlightState() === 'returning')).toEqual([]);
    expect(jets.some((j) => !served(j))).toBe(true); // nowhere to be served yet
    const later = w.make('u2050.FlightDeck', ME, 1000, 800);
    expect(untilServed(w, jets, 3000), state(w, jets, deck)).not.toBeNull();
    expect(jets.map((j) => j.producer)).toEqual(jets.map(() => later.id));
  }, 120_000);
});

describe('aircraft parked on the pads when the airfield is destroyed', () => {
  it('die with it, as at every airfield (Zero Hour rule, unchanged), key or no key', () => {
    for (const edit of [undefined, noKey]) {
      const { w, deck } = deckScene(5, edit, true);
      const jets = Array.from({ length: 4 }, (_, i) => airborne(w, deck, i));
      w.run(2);
      for (const j of jets) empty(j);
      expect(untilServed(w, jets, 2500)).not.toBeNull();
      w.run(300);
      expect(jets.map((j) => pad(deck, j) >= 0)).toEqual([true, true, true, true]);
      w.world.kill(deck.id, killedBy);
      w.run(5);
      expect(jets.map((j) => isDead(w.world.get(j.id)))).toEqual([true, true, true, true]);
    }
  }, 120_000);
});

describe('the airfield is captured', () => {
  // The captor is the neutral player, so the old owner's jets do not shoot at the deck they are leaving.
  it('2050 refill station: the aircraft on its pads and in line leave for the other deck and are served there', () => {
    const { w, deck, deck2 } = deckScene(5, undefined, true);
    const jets = lineUp(w, deck);
    w.world.changeOwner(deck, 0, 'capture');
    expect(untilServed(w, jets, 2500), state(w, jets, deck)).not.toBeNull();
    expect(jets.map((j) => j.producer)).toEqual(jets.map(() => deck2!.id));
    expect(jets.filter((j) => pad(deck, j) >= 0).map((j) => j.id), state(w, jets, deck)).toEqual([]); // none keeps a pad of the captured deck
  }, 120_000);

  it('no key (Zero Hour rules), the same capture: the aircraft keep the captured deck as their home and are served there, as before', () => {
    const { w, deck, deck2 } = deckScene(5, noKey, true);
    const jets = lineUp(w, deck);
    w.world.changeOwner(deck, 0, 'capture');
    w.run(2500);
    expect(jets.map(served), state(w, jets, deck)).toEqual([true, true, true, true, true, true]);
    expect(jets.map((j) => j.producer)).toEqual([deck.id, deck.id, deck.id, deck.id, deck2!.id, deck2!.id]);
  }, 120_000);
});

describe('an aircraft runs dry after its airfield was captured', () => {
  function dryAfterCapture(edit: Edit | undefined): { w: U2050World; deck: SimObject; deck2: SimObject; jets: SimObject[] } {
    const { w, deck, deck2 } = deckScene(5, edit, true);
    const jets = Array.from({ length: 3 }, (_, i) => airborne(w, deck, i));
    w.run(5); // they are the deck's, with ammo
    w.world.changeOwner(deck, 0, 'capture');
    w.run(5);
    for (const j of jets) empty(j);
    return { w, deck, deck2: deck2!, jets };
  }

  it('2050 refill station: it goes to the other deck and takes no pad of the captured one', () => {
    const { w, deck, deck2, jets } = dryAfterCapture(undefined);
    expect(untilServed(w, jets, 2500), state(w, jets, deck)).not.toBeNull();
    expect(jets.map((j) => j.producer)).toEqual(jets.map(() => deck2.id));
    expect(jets.filter((j) => pad(deck, j) >= 0)).toEqual([]);
  }, 120_000);

  it('no key (Zero Hour rules): it returns to the captured deck and is served there, as before', () => {
    const { w, deck, jets } = dryAfterCapture(noKey);
    expect(untilServed(w, jets, 2500), state(w, jets, deck)).not.toBeNull();
    expect(jets.map((j) => j.producer)).toEqual(jets.map(() => deck.id));
  }, 120_000);
});

describe('an aircraft parked at an airfield that is gone', () => {
  /** Four Shades served and parked on the pads of the deck; one fires its rounds away, then the deck is sold and gone. */
  function parkedThenGone(edit: Edit | undefined): { w: U2050World; deck: SimObject; deck2: SimObject; jets: SimObject[]; spent: SimObject } {
    const { w, deck, deck2 } = deckScene(5, edit, true);
    const jets = Array.from({ length: 4 }, (_, i) => airborne(w, deck, i));
    w.run(2);
    for (const j of jets) empty(j);
    expect(untilServed(w, jets, 2500)).not.toBeNull();
    w.run(300); // parked and idle
    expect(jets.map((j) => jetControlOf(j)!.currentFlightState())).toEqual([null, null, null, null]);
    expect(jets.map((j) => pad(deck, j) >= 0)).toEqual([true, true, true, true]);
    const spent = jets[0]!;
    empty(spent);
    w.world.services.buildAssistant.sell(deck);
    w.run(1600);
    expect(w.world.get(deck.id)).toBeUndefined();
    return { w, deck, deck2: deck2!, jets, spent };
  }

  it('2050 refill station: it takes off, goes to the other deck and is served', () => {
    const { w, deck2, spent } = parkedThenGone(undefined);
    expect(untilServed(w, [spent], 2500), JSON.stringify([spent.layer, spent.producer])).not.toBeNull();
    expect(spent.producer).toBe(deck2.id);
  }, 120_000);

  it('no key (Zero Hour rules): it stays where it is, empty, as before', () => {
    const { w, deck, spent } = parkedThenGone(noKey);
    w.run(2500);
    expect(served(spent)).toBe(false);
    expect(spent.producer).toBe(deck.id);
    expect(spent.layer).toBe('ground');
  }, 120_000);
});

describe('the airfield is sold', () => {
  it('2050 refill station: the aircraft go to the other deck and are served there', () => {
    const { w, deck, deck2 } = deckScene(5, undefined, true);
    const jets = lineUp(w, deck);
    w.world.services.buildAssistant.sell(deck);
    expect(untilServed(w, jets, 2500), state(w, jets, deck)).not.toBeNull();
    expect(jets.map((j) => j.producer)).toEqual(jets.map(() => deck2!.id));
  }, 120_000);

  it('no key (Zero Hour rules), the same sale: the four that held pads stay at the sold airfield, empty, as before', () => {
    const { w, deck, deck2 } = deckScene(5, noKey, true);
    const jets = lineUp(w, deck);
    w.world.services.buildAssistant.sell(deck);
    w.run(2500);
    expect(jets.map(served), state(w, jets, deck)).toEqual([false, false, false, false, true, true]);
    expect(jets.map((j) => j.producer)).toEqual([deck.id, deck.id, deck.id, deck.id, deck2!.id, deck2!.id]);
  }, 120_000);
});
