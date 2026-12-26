import { describe, expect, it } from 'vitest';
import { ammoLine, ammoPips } from '../src/ui/ammoModel';

const load = (remaining: number, clipSize: number, rearming = false) => ({ remaining, clipSize, rearming });

describe('ammo pips and line', () => {
  it('one pip a round up to eight; a bigger clip in proportion, never empty with a round left', () => {
    expect(ammoPips(load(1, 4))).toEqual({ count: 4, filled: 1 });
    expect(ammoPips(load(0, 4))).toEqual({ count: 4, filled: 0 });
    expect(ammoPips(load(10, 20))).toEqual({ count: 8, filled: 4 });
    expect(ammoPips(load(1, 20))).toEqual({ count: 8, filled: 1 });
  });

  it('words one aircraft and a flight', () => {
    expect(ammoLine([])).toBeNull();
    expect(ammoLine([load(4, 4)])).toEqual({ text: 'Loaded: 4 of 4', warn: false });
    expect(ammoLine([load(2, 4, true)])).toEqual({ text: 'Reloading: 2 of 4', warn: true });
    expect(ammoLine([load(0, 4)])).toEqual({ text: 'Out of ammo: 0 of 4', warn: true });
    expect(ammoLine([load(1, 1), load(0, 1, true), load(1, 1)])).toEqual({ text: 'Loaded: 2 of 3 aircraft', warn: true });
    expect(ammoLine([load(1, 1), load(1, 1)])).toEqual({ text: 'All 2 aircraft loaded', warn: false });
  });
});
