// WP-D: `cropOf` (probe P13, mutation D-2). The crop of a named image is the exact `MappedImage` rectangle; cut out of a synthetic atlas whose pixels encode their own
// coordinates, every pixel shows where it came from, so a rectangle off by one in either axis fails pixel for pixel.
import { describe, expect, it } from 'vitest';
import { cropAtlas } from '../../../src/ui/atlas';
import { cropOf, cropSize, refOf } from '../../../src/ui/wnd/images';
import { expectPixelsEqual } from '../../../src/ui/wnd/probes';
import { codedAtlas, resolver } from '../../fixtures/lookD';

describe('cropOf', () => {
  it('is the image rectangle of the images document, by name in any case', () => {
    expect(cropOf(resolver, 'SACommandCenter')).toEqual({ atlas: 'page0', x: 10, y: 4, width: 12, height: 8, rotated: false });
    expect(cropOf(resolver, 'sacommandcenter')).toEqual(cropOf(resolver, 'SACOMMANDCENTER'));
  });

  it('is null for NoImage, an empty name, a missing name and no resolver', () => {
    expect(cropOf(resolver, 'NoImage')).toBeNull();
    expect(cropOf(resolver, '')).toBeNull();
    expect(cropOf(resolver, null)).toBeNull();
    expect(cropOf(resolver, 'NotInTheDocument')).toBeNull();
    expect(cropOf(null, 'SACommandCenter')).toBeNull();
  });

  it('cuts exactly the rectangle out of the atlas page (P13 relation, pixel equal)', () => {
    const crop = cropOf(resolver, 'SACommandCenter');
    expect(crop).not.toBeNull();
    const got = cropAtlas(codedAtlas(), refOf(crop as NonNullable<typeof crop>));
    // expected by hand: pixel (x, y) of the picture is page pixel (10 + x, 4 + y)
    const want = { width: 12, height: 8, data: new Uint8Array(12 * 8 * 4) };
    for (let y = 0; y < 8; y++) for (let x = 0; x < 12; x++) { const o = (y * 12 + x) * 4; want.data[o] = 10 + x; want.data[o + 1] = 4 + y; want.data[o + 2] = 77; want.data[o + 3] = 255; }
    const v = expectPixelsEqual(got, want);
    expect(v.ok, v.measured).toBe(true);
  });

  it('cuts a cameo reference the book already resolved through the same rule', () => {
    expect(cropOf(null, { atlas: 'page0', rect: [3, 2, 5, 6], rotated: false })).toEqual({ atlas: 'page0', x: 3, y: 2, width: 5, height: 6, rotated: false });
  });

  it('keeps the rotation flag and the picture size of a turned image', () => {
    const c = cropOf(resolver, 'Turned');
    expect(c?.rotated).toBe(true);
    expect(cropSize(c as NonNullable<typeof c>)).toEqual({ width: 3, height: 6 });
  });
});
