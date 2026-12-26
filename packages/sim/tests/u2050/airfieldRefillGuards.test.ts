// The 2050 refill station (slice F1): an aircraft may be ordered while all four pads are held. The parking place answers "yes, there is room" because the aircraft leaves whether or not a pad
// is free (`hasAvailableSpaceFor`); the Zero Hour airfield answers `noParking`, and keeps doing so.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { canMakeUnit } from '../../src';
import { ME, deckScene, noKey, pad } from '../fixtures/airfieldRefill';
import type { Edit } from '../fixtures/airfieldRefill';
import type { U2050World } from '../fixtures/u2050';

const shrikes = (w: U2050World): SimObject[] => w.world.objects().filter((o) => o.template.id === 'u2050.Shrike' && o.owner === ME);

/** Four Shrikes built and parked on the four pads; the fifth is then ordered. */
function fifthOrdered(edit: Edit | undefined): { w: U2050World; rejected: string[] } {
  const { w, deck } = deckScene(5, edit);
  for (let i = 0; i < 4; i++) w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: 'u2050.Shrike' });
  w.until(() => shrikes(w).length === 4, 3000);
  w.run(600);
  expect(shrikes(w).map((s) => pad(deck, s)).sort()).toEqual([0, 1, 2, 3]);
  const shrike = w.world.content.template('u2050.Shrike')!;
  const refusal = canMakeUnit(w.world, deck, shrike);
  w.world.enqueue({ type: 'train', player: ME, objects: [deck.id], template: 'u2050.Shrike' });
  const rejected = w.run(1).filter((e): e is Extract<SimEvent, { type: 'commandRejected' }> => e.type === 'commandRejected').map((e) => e.reason);
  return { w, rejected: refusal === null ? rejected : [refusal, ...rejected] };
}

describe('ordering an aircraft while every pad is held', () => {
  it('2050 refill station: the fifth Shrike is accepted and built', () => {
    const { w, rejected } = fifthOrdered(undefined);
    expect(rejected).toEqual([]);
    expect(w.until(() => shrikes(w).length === 5, 3000)).toBe(true);
  }, 120_000);

  it('no key (Zero Hour rules): the fifth Shrike is refused with noParking, as before', () => {
    const { w, rejected } = fifthOrdered(noKey);
    expect(rejected).toContain('noParking');
    w.run(600);
    expect(shrikes(w)).toHaveLength(4);
  }, 120_000);
});
