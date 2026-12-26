// The geometry of the map-placed ground decals (map/mapDecals.ts): where a stamp's corners land, that the ground height is followed, a strip's ribbon and its repeats, the quality rung's
// `fine` filter, and reading `decals.json` beside the height image.
import { describe, expect, it } from 'vitest';
import { MAP_DECAL_KINDS, MAX_MAP_DECALS, MAX_STRIP_POINTS, decalKindsDocument, parseDecalKinds } from '@threat-command/packs';
import type { MapSrcDecalV0, PackSource } from '@threat-command/packs';
import { DECAL_LIFT, DECAL_STEP, MAX_MESH_VERTICES, MAX_STRIP_SAMPLES, buildDecalMesh, decalMeshBytes, readMapDecals } from '../../src/map/mapDecals';

const kinds = decalKindsDocument();
const flat = (): number => 7;
const at = (m: ReturnType<typeof buildDecalMesh>, i: number): [number, number, number] => [m.positions[i * 3] as number, m.positions[i * 3 + 1] as number, m.positions[i * 3 + 2] as number];

describe('a stamp', () => {
  const stamp: MapSrcDecalV0 = { uid: 's', kind: 'crater-m', pos: [100, 200], angle: 0, size: [20, 10], alpha: 0.5 };

  it('is a grid over its rectangle: corners at the right place in Babylon space, lifted off the ground, UVs on the kind\'s atlas rectangle', () => {
    const m = buildDecalMesh([stamp], { kinds, heightAt: flat });
    // 20 x 10 at a 5-unit step: 4 x 2 quads, 5 x 3 vertices
    expect(m.alphas.length).toBe(15);
    expect(m.indices.length).toBe(4 * 2 * 6);
    expect(at(m, 0)).toEqual([90, Math.fround(7 + DECAL_LIFT), -195]);   // south-west corner: x = 100 - 10, sim y = 200 - 5 becomes z = -195
    expect(at(m, 4)).toEqual([110, Math.fround(7 + DECAL_LIFT), -195]);  // south-east
    expect(at(m, 14)).toEqual([110, Math.fround(7 + DECAL_LIFT), -205]); // north-east
    const k = MAP_DECAL_KINDS.find((x) => x.id === 'crater-m')!;
    const [aw, ah] = kinds.atlas.size;
    // the image's top row is the north edge: v is the rectangle's first row there, its last row at the south edge
    expect([m.uvs[0], m.uvs[1]]).toEqual([k.rect[0] / aw, (k.rect[1] + k.rect[3]) / ah]);
    expect([m.uvs[28], m.uvs[29]]).toEqual([(k.rect[0] + k.rect[2]) / aw, k.rect[1] / ah]);
    expect(Array.from(m.alphas).every((a) => a === 0.5)).toBe(true);
    expect(m.drawn).toBe(1);
  });

  it('turns by its angle about its centre', () => {
    const m = buildDecalMesh([{ ...stamp, angle: Math.PI / 2 }], { kinds, heightAt: flat });
    const [x, , z] = at(m, 0); // the south-west corner (-10, -5) turned a quarter circle counter-clockwise is (5, -10): sim (105, 190)
    expect(x).toBeCloseTo(105, 5);
    expect(-z).toBeCloseTo(190, 5);
  });

  it('follows the ground: each vertex takes the height under it', () => {
    const slope = (x: number): number => x * 0.1;
    const m = buildDecalMesh([stamp], { kinds, heightAt: slope });
    for (let i = 0; i < m.alphas.length; i++) { const [x, y] = at(m, i); expect(y).toBeCloseTo(x * 0.1 + DECAL_LIFT, 5); }
  });
});

describe('a strip', () => {
  const strip: MapSrcDecalV0 = { uid: 't', kind: 'tyre-track', points: [[0, 0], [60, 0]], width: 8, alpha: 1 };

  it('is a ribbon the width of the strip on both sides of the line, cut every repeat of the picture', () => {
    const m = buildDecalMesh([strip], { kinds, heightAt: flat });
    const repeat = MAP_DECAL_KINDS.find((x) => x.id === 'tyre-track')!.size[1];
    expect(repeat).toBe(24);
    // 60 long: pieces of 24, 24 and 12; each sampled every <= DECAL_STEP, two vertices a sample
    const samples = [24, 24, 12].map((len) => Math.ceil(len / DECAL_STEP) + 1);
    expect(m.alphas.length).toBe(2 * samples.reduce((a, b) => a + b, 0));
    // along +x the ribbon's sides are at sim y = -4 and +4: z = +4 and -4
    expect(at(m, 0)).toEqual([0, Math.fround(7 + DECAL_LIFT), 4]);
    expect(at(m, 1)).toEqual([0, Math.fround(7 + DECAL_LIFT), -4]);
    const xs = Array.from({ length: m.alphas.length }, (_, i) => at(m, i)[0]);
    expect(Math.min(...xs)).toBeCloseTo(0, 5);
    expect(Math.max(...xs)).toBeCloseTo(60, 5);
  });

  it('starts every repeat at the top of its picture: the first vertex of each piece has the rectangle\'s first row', () => {
    const m = buildDecalMesh([strip], { kinds, heightAt: flat });
    const k = MAP_DECAL_KINDS.find((x) => x.id === 'tyre-track')!;
    const firstOfPiece = [0, 2 * (Math.ceil(24 / DECAL_STEP) + 1), 4 * (Math.ceil(24 / DECAL_STEP) + 1)];
    for (const v of firstOfPiece) expect(m.uvs[v * 2 + 1]).toBeCloseTo(k.rect[1] / kinds.atlas.size[1], 6);
    // and the first piece ends at the bottom of the rectangle
    const lastOfFirst = 2 * Math.ceil(24 / DECAL_STEP);
    expect(m.uvs[lastOfFirst * 2 + 1]).toBeCloseTo((k.rect[1] + k.rect[3]) / kinds.atlas.size[1], 6);
  });

  it('turns a corner without breaking: the ribbon\'s vertices stay half a width from the line', () => {
    const m = buildDecalMesh([{ ...strip, points: [[0, 0], [30, 0], [30, 30]] }], { kinds, heightAt: flat });
    for (let i = 0; i < m.alphas.length; i += 2) {
      const [x0, , z0] = at(m, i); const [x1, , z1] = at(m, i + 1);
      expect(Math.hypot(x1 - x0, z1 - z0)).toBeCloseTo(8, 5);
    }
  });
});

describe('the list', () => {
  it('leaves out a kind the skin does not have, and says how many', () => {
    const m = buildDecalMesh([{ uid: 'a', kind: 'meteor', pos: [10, 10], angle: 0, size: [10, 10], alpha: 1 }, { uid: 'b', kind: 'crater-s', pos: [10, 10], angle: 0, size: [10, 10], alpha: 1 }], { kinds, heightAt: flat });
    expect([m.drawn, m.skipped]).toEqual([1, 1]);
  });

  it('the lowest rung drops the fine kinds and keeps the rest', () => {
    const list: MapSrcDecalV0[] = [
      { uid: 'a', kind: 'oil-stain', pos: [50, 50], angle: 0, size: [14, 14], alpha: 1 },
      { uid: 'b', kind: 'crater-l', pos: [100, 100], angle: 0, size: [60, 60], alpha: 1 },
      { uid: 'c', kind: 'ground-cable', points: [[0, 0], [40, 0]], width: 3, alpha: 1 },
    ];
    const full = buildDecalMesh(list, { kinds, heightAt: flat });
    const low = buildDecalMesh(list, { kinds, heightAt: flat, dropFine: true });
    expect([full.drawn, full.skipped]).toEqual([3, 0]);
    expect([low.drawn, low.skipped]).toEqual([1, 2]);
    expect(decalMeshBytes(low)).toBeLessThan(decalMeshBytes(full));
  });

  it('a decal of the wrong shape for its kind is skipped, not drawn as garbage', () => {
    const m = buildDecalMesh([{ uid: 'a', kind: 'tyre-track', pos: [10, 10], angle: 0, size: [10, 10], alpha: 1 }], { kinds, heightAt: flat });
    expect([m.drawn, m.skipped, m.alphas.length]).toEqual([0, 1, 0]);
  });

  it('1000 decals stay a few hundred thousand vertices at most, and the byte count is the sum of the buffers', () => {
    const list: MapSrcDecalV0[] = Array.from({ length: 1000 }, (_, i) => ({ uid: `u${i}`, kind: i % 2 === 0 ? 'crater-l' : 'crater-m', pos: [i, i], angle: i, size: i % 2 === 0 ? [60, 60] : [32, 32], alpha: 1 }));
    const m = buildDecalMesh(list, { kinds, heightAt: flat });
    expect(m.alphas.length).toBe(500 * 13 * 13 + 500 * 8 * 8);
    expect(decalMeshBytes(m)).toBe(m.positions.byteLength + m.uvs.byteLength + m.alphas.byteLength + m.indices.byteLength);
  });
});

describe('reading decals.json beside the height image', () => {
  const pack = (files: Record<string, string>): PackSource => ({
    has: async (p) => p in files,
    read: async (p) => new TextEncoder().encode(files[p] as string),
  } as unknown as PackSource);
  const doc = { schema: 'gen.map-decals/0', decals: [{ uid: 'a', kind: 'crater-s', pos: [1, 2], angle: 0, size: [3, 4], alpha: 1 }, { uid: 'b', kind: 'tyre-track', points: [[0, 0], [5, 5]], width: 3, alpha: 0.5 }, { nope: true }] };

  it('reads the well formed entries, in order', async () => {
    const got = await readMapDecals(pack({ 'maps/x/decals.json': JSON.stringify(doc) }), 'maps/x/height.png');
    expect(got?.map((d) => d.uid)).toEqual(['a', 'b']);
  });
  it('is null when the file is absent, not a decals file, or not JSON', async () => {
    expect(await readMapDecals(pack({}), 'maps/x/height.png')).toBeNull();
    expect(await readMapDecals(pack({ 'maps/x/decals.json': JSON.stringify({ schema: 'other' }) }), 'maps/x/height.png')).toBeNull();
    expect(await readMapDecals(pack({ 'maps/x/decals.json': '{' }), 'maps/x/height.png')).toBeNull();
  });
  it('the skin\'s kinds document reads back to the catalogue', () => {
    expect(parseDecalKinds(JSON.parse(JSON.stringify(decalKindsDocument())))).toEqual(decalKindsDocument());
    expect(parseDecalKinds({ schema: 'x' })).toBeNull();
  });
});

describe('the caps (a shared .tcmap and a hand-edited decals.json are untrusted)', () => {
  const pack = (files: Record<string, string>): PackSource => ({ has: async (p) => p in files, read: async (p) => new TextEncoder().encode(files[p] as string) } as unknown as PackSource);
  const stamp = (i: number): MapSrcDecalV0 => ({ uid: `u${i}`, kind: 'oil-stain', pos: [i % 1000, 50], angle: 0, size: [14, 14], alpha: 1 });

  it('the reader keeps at most MAX_MAP_DECALS decals of a file that has more, without throwing', async () => {
    const doc = { schema: 'gen.map-decals/0', decals: Array.from({ length: MAX_MAP_DECALS + 500 }, (_, i) => stamp(i)) };
    const got = await readMapDecals(pack({ 'maps/x/decals.json': JSON.stringify(doc) }), 'maps/x/height.png');
    expect(got).toHaveLength(MAX_MAP_DECALS);
    expect(got?.[MAX_MAP_DECALS - 1]?.uid).toBe(`u${MAX_MAP_DECALS - 1}`);
  });

  it('the reader cuts a strip to MAX_STRIP_POINTS points', async () => {
    const points = Array.from({ length: 5000 }, (_, i) => [i % 900, (i * 7) % 900]);
    const doc = { schema: 'gen.map-decals/0', decals: [{ uid: 's', kind: 'tyre-track', points, width: 8, alpha: 1 }] };
    const got = await readMapDecals(pack({ 'maps/x/decals.json': JSON.stringify(doc) }), 'maps/x/height.png');
    expect((got?.[0] as { points: unknown[] }).points).toHaveLength(MAX_STRIP_POINTS);
  });

  it('the builder skips decals past MAX_MAP_DECALS even when handed a longer list', () => {
    const m = buildDecalMesh(Array.from({ length: MAX_MAP_DECALS + 100 }, (_, i) => stamp(i)), { kinds, heightAt: flat });
    expect([m.drawn, m.skipped]).toEqual([MAX_MAP_DECALS, 100]);
  });

  it('the builder cuts a strip at MAX_STRIP_SAMPLES samples however long it is and however many points it has', () => {
    const points = Array.from({ length: 500 }, (_, i) => [i * 400, (i % 2) * 400] as [number, number]); // 200,000 units of zigzag
    const t0 = performance.now();
    const m = buildDecalMesh([{ uid: 's', kind: 'tyre-track', points, width: 8, alpha: 1 }], { kinds, heightAt: flat });
    const repeat = MAP_DECAL_KINDS.find((x) => x.id === 'tyre-track')!.size[1];
    const pieces = Math.ceil((MAX_STRIP_SAMPLES * DECAL_STEP) / repeat);
    expect(m.alphas.length).toBeLessThanOrEqual(2 * (MAX_STRIP_SAMPLES + 2 * pieces));
    expect(m.alphas.length).toBeGreaterThan(MAX_STRIP_SAMPLES);
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it('the builder stops adding decals once the mesh holds MAX_MESH_VERTICES vertices', () => {
    const big: MapSrcDecalV0[] = Array.from({ length: MAX_MAP_DECALS }, (_, i) => ({ uid: `b${i}`, kind: 'crater-l', pos: [i % 900, 500], angle: 0, size: [60, 60], alpha: 1 }));
    const m = buildDecalMesh(big, { kinds, heightAt: flat });
    expect(m.alphas.length).toBeLessThan(MAX_MESH_VERTICES + 13 * 13);
    expect(m.skipped).toBeGreaterThan(0);
    expect(m.drawn + m.skipped).toBe(MAX_MAP_DECALS);
  });

  it('a strip with many points still follows its line: every ribbon centre is on the polyline (the cursor moves forward and back correctly)', () => {
    const points: [number, number][] = [[0, 0], [100, 0], [100, 3], [140, 3], [140, 90], [20, 90], [20, 95], [200, 95]];
    const m = buildDecalMesh([{ uid: 's', kind: 'ground-cable', points, width: 4, alpha: 1 }], { kinds, heightAt: flat });
    const distToLine = (x: number, y: number): number => {
      let best = Infinity;
      for (let i = 1; i < points.length; i++) {
        const [ax, ay] = points[i - 1] as [number, number]; const [bx, by] = points[i] as [number, number];
        const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
        const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2));
        best = Math.min(best, Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay))));
      }
      return best;
    };
    expect(m.alphas.length).toBeGreaterThan(60);
    for (let i = 0; i < m.alphas.length; i += 2) {
      const cx = ((m.positions[i * 3] as number) + (m.positions[(i + 1) * 3] as number)) / 2;
      const cy = -((m.positions[i * 3 + 2] as number) + (m.positions[(i + 1) * 3 + 2] as number)) / 2;
      expect(distToLine(cx, cy)).toBeLessThan(2.6); // half the width, at a corner the mitre-free ribbon is off the line by up to that
    }
  });
});
