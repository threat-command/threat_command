// solar.io, 2026-10-26: a 4-player Huge map showed the 2-player map's two start pads under four start markers. The setup screen kept the previous map as "current" for an instant after the
// choice changed and stored its picture under the NEW choice's key. `HeldMap` hands a map back only for the key it was made for.
import { describe, expect, it } from 'vitest';
import { defaultForm } from '../src/editor/ui/generate';
import { HeldMap, mapKey } from '../src/ui/theme2050/setupModel';
import type { MapPick } from '../src/ui/theme2050/setupModel';

const gen = (players: number, size: 'M' | 'L' | 'XL'): MapPick => ({ source: 'generate', form: { ...defaultForm(7, 'u2050.temperate'), players, size } });

describe('the setup keeps the map it made for the choice it was made for', () => {
  it('a map made for 2 players on Medium is not the map of 4 players on Huge', () => {
    const two = gen(2, 'M');
    const four = gen(4, 'XL');
    expect(mapKey(two)).not.toBe(mapKey(four));
    const held = new HeldMap<{ starts: number }>();
    held.set(mapKey(two), { starts: 2 });
    expect(held.get(mapKey(two))).toEqual({ starts: 2 });
    expect(held.get(mapKey(four))).toBeNull();
    held.set(mapKey(four), { starts: 4 });
    expect(held.get(mapKey(four))).toEqual({ starts: 4 });
    expect(held.get(mapKey(two))).toBeNull();
    held.set(mapKey(four), null);
    expect(held.get(mapKey(four))).toBeNull();
  });
});
