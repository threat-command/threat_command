// The reader of a map's `decor.json` (Calder Ford clutter plan): well-formed pieces of the clutter kit only, in order, scales clamped, never more than the cap. A shared `.tcmap` is untrusted.
import { describe, expect, it } from 'vitest';
import { MAX_DECOR_SCALE, MAX_MAP_DECOR, MIN_DECOR_SCALE } from '@threat-command/packs';
import type { PackSource } from '@threat-command/packs';
import { readMapDecor } from '../../src/map/mapDecor';

const pack = (files: Record<string, string>): PackSource => ({ has: async (p) => p in files, read: async (p) => new TextEncoder().encode(files[p] as string) } as unknown as PackSource);
const doc = (decor: unknown[]): string => JSON.stringify({ schema: 'gen.map-decor/0', decor });

describe('readMapDecor', () => {
  it('reads the well formed pieces beside the heights file, in order', async () => {
    const got = await readMapDecor(pack({ 'maps/x/decor.json': doc([{ uid: 'a', template: 'Hedge', pos: [1, 2], angle: 0.5, scale: 1 }, { uid: 'b', template: 'Bench', pos: [3, 4], angle: 0 }]) }), 'maps/x/height.png');
    expect(got).toEqual([{ uid: 'a', template: 'Hedge', pos: [1, 2], angle: 0.5, scale: 1 }, { uid: 'b', template: 'Bench', pos: [3, 4], angle: 0 }]);
  });

  it('is null when the file is absent, not a decor file, or not JSON', async () => {
    expect(await readMapDecor(pack({}), 'maps/x/height.png')).toBeNull();
    expect(await readMapDecor(pack({ 'maps/x/decor.json': JSON.stringify({ schema: 'gen.map-decals/0', decor: [] }) }), 'maps/x/height.png')).toBeNull();
    expect(await readMapDecor(pack({ 'maps/x/decor.json': '{' }), 'maps/x/height.png')).toBeNull();
  });

  it('keeps at most MAX_MAP_DECOR pieces of a file that has more, without throwing', async () => {
    const many = Array.from({ length: MAX_MAP_DECOR + 300 }, (_, i) => ({ uid: `u${i}`, template: 'Crate', pos: [i % 900, 50], angle: 0 }));
    const got = await readMapDecor(pack({ 'maps/x/decor.json': doc(many) }), 'maps/x/height.png');
    expect(got).toHaveLength(MAX_MAP_DECOR);
    expect(got?.[MAX_MAP_DECOR - 1]?.uid).toBe(`u${MAX_MAP_DECOR - 1}`);
  });

  it('clamps a scale into range and skips a template that is not clutter, a bad position and a bad angle', async () => {
    const got = await readMapDecor(pack({ 'maps/x/decor.json': doc([
      { uid: 'big', template: 'Barrel', pos: [1, 1], angle: 0, scale: 1000 }, { uid: 'tiny', template: 'Barrel', pos: [1, 1], angle: 0, scale: 0 },
      { uid: 'house', template: 'TownHouse', pos: [1, 1], angle: 0 }, { uid: 'pos', template: 'Crate', pos: ['x', 1], angle: 0 }, { uid: 'ang', template: 'Crate', pos: [1, 1], angle: null },
    ]) }), 'maps/x/height.png');
    expect(got?.map((d) => [d.uid, d.scale])).toEqual([['big', MAX_DECOR_SCALE], ['tiny', MIN_DECOR_SCALE]]);
  });
});
