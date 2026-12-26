// The map-placed decal atlas of the engine-generic skin (`textures/map-decals.png` and `decals.json`): the catalogue the validator knows is the one the skin ships, every kind has a
// drawn rectangle inside the picture, the marks fade to nothing at their edges (the layer multiplies them into the ground, so a hard edge would show), and a strip joins its next repeat.
// The committed files equal what the generator writes: tests/engine/genericLook.test.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodePng } from '@threat-command/formats';
import { MAP_DECAL_ATLAS, MAP_DECAL_KINDS, MAP_DECAL_KIND_IDS, decalKindsDocument, parseDecalKinds } from '@threat-command/packs';

const PACK = join(fileURLToPath(new URL('../../', import.meta.url)), 'content/packs/engine-generic');

describe('the decal catalogue and the skin', () => {
  it('the skin ships decals.json equal to the catalogue the validator uses', () => {
    const shipped = JSON.parse(readFileSync(join(PACK, 'decals.json'), 'utf8')) as unknown;
    expect(shipped).toEqual(decalKindsDocument());
    expect(parseDecalKinds(shipped)?.kinds.map((k) => k.id)).toEqual([...MAP_DECAL_KIND_IDS]);
    expect(MAP_DECAL_KINDS).toHaveLength(11);
  });

  it('kind ids are unique and the fine kinds are the small ones, never the story marks', () => {
    expect(new Set(MAP_DECAL_KINDS.map((k) => k.id)).size).toBe(MAP_DECAL_KINDS.length);
    expect(MAP_DECAL_KINDS.filter((k) => k.fine).map((k) => k.id).sort()).toEqual(['ground-cable', 'oil-stain', 'worn-patch']);
  });

  it('rectangles are inside the atlas, apart from each other, and a strip is a tall narrow repeat', () => {
    const [aw, ah] = MAP_DECAL_ATLAS.size;
    for (const k of MAP_DECAL_KINDS) {
      const [x, y, w, h] = k.rect;
      expect(x >= 4 && y >= 4 && x + w <= aw - 4 && y + h <= ah - 4, k.id).toBe(true);
      if (k.shape === 'strip') expect(h, k.id).toBeGreaterThan(w * 1.5);
    }
    for (const a of MAP_DECAL_KINDS) for (const b of MAP_DECAL_KINDS) {
      if (a.id >= b.id) continue;
      const apart = a.rect[0] + a.rect[2] + 4 <= b.rect[0] || b.rect[0] + b.rect[2] + 4 <= a.rect[0] || a.rect[1] + a.rect[3] + 4 <= b.rect[1] || b.rect[1] + b.rect[3] + 4 <= a.rect[1];
      expect(apart, `${a.id} and ${b.id}`).toBe(true);
    }
  });
});

describe('the atlas picture', async () => {
  const img = await decodePng(new Uint8Array(readFileSync(join(PACK, MAP_DECAL_ATLAS.texture))));
  const data = img.data as Uint8Array;
  const alpha = (x: number, y: number): number => data[(y * img.width + x) * 4 + 3] as number;

  it('is the size the catalogue says, RGBA', () => {
    expect([img.width, img.height, img.channels, img.bitDepth]).toEqual([MAP_DECAL_ATLAS.size[0], MAP_DECAL_ATLAS.size[1], 4, 8]);
  });

  for (const k of MAP_DECAL_KINDS) {
    it(`${k.id} is drawn: a strong centre, nothing at the side edges, nothing outside its rectangle's gutter`, () => {
      const [rx, ry, rw, rh] = k.rect;
      let peak = 0;
      for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) peak = Math.max(peak, alpha(x, y));
      expect(peak, 'strongest alpha').toBeGreaterThan(90); // the worn patch is faint by design
      for (let y = ry; y < ry + rh; y++) { expect(alpha(rx, y), `left edge row ${y}`).toBeLessThan(8); expect(alpha(rx + rw - 1, y), `right edge row ${y}`).toBeLessThan(8); }
      if (k.shape === 'stamp') for (let x = rx; x < rx + rw; x++) { expect(alpha(x, ry), `top edge col ${x}`).toBeLessThan(8); expect(alpha(x, ry + rh - 1), `bottom edge col ${x}`).toBeLessThan(8); }
      // the 4 px gutter all round carries no alpha: a bilinear sample at the rectangle's edge never reaches a neighbour's picture
      for (let y = ry - 4; y < ry + rh + 4; y++) for (const x of [rx - 4, rx - 1, rx + rw, rx + rw + 3]) expect(alpha(x, y), `gutter ${x},${y}`).toBe(0);
    });
  }

  it('a strip joins its next repeat: the last row is the first row\'s neighbour, no jump in the alpha across the seam', () => {
    for (const k of MAP_DECAL_KINDS.filter((x) => x.shape === 'strip')) {
      const [rx, ry, rw, rh] = k.rect;
      let jump = 0;
      for (let x = rx; x < rx + rw; x++) jump = Math.max(jump, Math.abs(alpha(x, ry) - alpha(x, ry + rh - 1)));
      let step = 0; // the largest change between two neighbouring rows anywhere in the picture, to compare the seam against
      for (let y = ry; y < ry + rh - 1; y++) for (let x = rx; x < rx + rw; x++) step = Math.max(step, Math.abs(alpha(x, y) - alpha(x, y + 1)));
      expect(jump, k.id).toBeLessThanOrEqual(step);
    }
  });
});
