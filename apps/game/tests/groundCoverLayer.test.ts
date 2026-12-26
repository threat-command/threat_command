// The ground-cover layer's parts that need no GPU: the card art, the wind code, the footprint filter, and the place on the adaptive quality ladder.
import { describe, expect, it } from 'vitest';
import { CHUNK, COVER_KINDS, STRIDE, F, planChunk, type CoverWorld } from '@threat-command/client/map/groundCover';
import { LOOK_SUBSYSTEM_IDS } from '@threat-command/client/look/contracts';
import { QUALITY_LADDER, AdaptiveQuality } from '../src/render/adaptiveQuality';
import { COVER_BUDGET, COVER_VERTEX, coverFragment, cardVertexData, coverPixels, pebbleVertexData, twigVertexData, withoutFootprints } from '../src/render/groundCoverLayer';

const world: CoverWorld = { width: 3200, height: 3200, typeAt: () => 'u2050.terrain.Meadow', heightAt: () => 60, blocked: () => false, starts: [], seed: 9 };

describe('the cards', () => {
  it.each(['tuft', 'dry', 'stubble', 'weed', 'flowerW', 'flowerY', 'flowerV'] as const)('%s has plant pixels rooted at the foot and clear pixels elsewhere', (kind) => {
    const px = coverPixels(kind, 64);
    let opaque = 0, footRow = 0;
    for (let i = 0; i < 64 * 64; i++) if (px[i * 4 + 3] === 255) { opaque++; if (i < 64 * 4) footRow++; }
    expect(opaque).toBeGreaterThan(80);
    expect(opaque).toBeLessThan(64 * 64 * 0.6);
    expect(footRow).toBeGreaterThan(0);
  });
  it('a flower card holds its own head colour, muted (no channel past 235)', () => {
    const heads = (kind: 'flowerW' | 'flowerY' | 'flowerV') => {
      const px = coverPixels(kind, 64); let r = 0, g = 0, b = 0, n = 0, max = 0;
      for (let i = 0; i < 64 * 64; i++) {
        const R = px[i * 4]!, G = px[i * 4 + 1]!, B = px[i * 4 + 2]!;
        if (px[i * 4 + 3] === 255 && R > 130 && (R > G + 20 || (R > 200 && G > 200) || B > G + 20)) { r += R; g += G; b += B; n++; max = Math.max(max, R, G, B); }
      }
      return { n, r: r / n, g: g / n, b: b / n, max };
    };
    const w = heads('flowerW'), y = heads('flowerY'), v = heads('flowerV');
    for (const h of [w, y, v]) { expect(h.n).toBeGreaterThan(8); expect(h.max).toBeLessThanOrEqual(235); }
    expect(y.r).toBeGreaterThan(y.b + 60);   // yellow
    expect(v.b).toBeGreaterThan(v.g + 15);   // violet
    expect(w.g).toBeGreaterThan(190);        // off-white
  });
  it('the meshes sit on the ground (z from 0) and stay low: a card under 6 units, pebbles and twigs under 1', () => {
    const top = (v: { positions?: ArrayLike<number> | null }, stride = 3) => { let lo = 1e9, hi = -1e9; for (let i = 2; i < v.positions!.length; i += stride) { lo = Math.min(lo, v.positions![i]!); hi = Math.max(hi, v.positions![i]!); } return [lo, hi]; };
    expect(top(cardVertexData(7, 5))).toEqual([0, 5]);
    expect(top(pebbleVertexData())[0]).toBeGreaterThanOrEqual(-0.03);
    expect(top(pebbleVertexData())[1]).toBeLessThan(0.7);
    expect(top(twigVertexData())[1]).toBeLessThan(0.3);
  });
});

describe('the shaders', () => {
  it('the vertex shader sways the instance in sim space by the square of its height above the foot, then takes it to the scene by the map root', () => {
    expect(COVER_VERTEX).toContain('float h = max(sim.z - world3.z, 0.0);');
    expect(COVER_VERTEX).toContain('sw * h * h');
    expect(COVER_VERTEX).toContain('gl_Position = viewProjection * world * sim;');
    // the shading inputs are the instance's foot, so a tuft is lit or shadowed whole
    expect(COVER_VERTEX).toContain('vBase = world3.xyz;');
  });
  it('the fragment shader applies the terrain\'s own light terms in the terrain\'s order, alpha tested', () => {
    const f = coverFragment().slice(coverFragment().indexOf('void main()'));
    const order = ['lookPulseLight(vTint, vBase)', 'lookLightmap(', 'lookCloud(', 'lookShadow(', 'lookBake('].map((t) => f.indexOf(t));
    for (const i of order) expect(i).toBeGreaterThan(0);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(f).toContain('discard');
  });
});

describe('a structure built on cover', () => {
  it('takes the instances inside its footprint and a margin, and keeps the rest', () => {
    const chunk = planChunk(world, 10, 10);
    const f = { center: { x: 10.5 * CHUNK, y: 10.5 * CHUNK }, halfX: 8, halfY: 5, yaw: 0 };
    const cut = withoutFootprints(chunk, [f]);
    expect(cut.count).toBeLessThan(chunk.count);
    expect(cut.count).toBeGreaterThan(chunk.count * 0.5);
    for (const kind of COVER_KINDS) {
      const d = cut.kinds[kind];
      if (d === undefined) continue;
      for (let o = 0; o < d.length; o += STRIDE) {
        const inside = Math.abs((d[o + F.x] as number) - f.center.x) <= f.halfX + 3 && Math.abs((d[o + F.y] as number) - f.center.y) <= f.halfY + 3;
        expect(inside).toBe(false);
      }
    }
  });
});

describe('the quality ladder', () => {
  it('starts with all the cover, never gives it back as the rungs fall, and the last rung has none', () => {
    const shares = QUALITY_LADDER.map((l) => l.groundCover ?? 1);
    expect(shares[0]).toBe(1);
    for (let i = 1; i < shares.length; i++) expect(shares[i], QUALITY_LADDER[i]!.name).toBeLessThanOrEqual(shares[i - 1]!);
    expect(shares.at(-1)).toBe(0);
    expect(new Set(shares).size).toBeGreaterThan(4);
  });
  it('is switchable by look id and the budget is the documented one', () => {
    expect(LOOK_SUBSYSTEM_IDS).toContain('groundCover');
    expect(COVER_BUDGET).toBe(36000);
  });
  it('stepping down the ladder tells the layer each new share, and back up tells it back', () => {
    const seen: number[] = [];
    const q = new AdaptiveQuality({ setRenderScale: () => undefined, setSamples: () => undefined, setShadows: () => undefined, setParticleShare: () => undefined, setPost: () => undefined, setGroundCover: (s) => seen.push(s) }, false, { ladder: QUALITY_LADDER });
    const apply = (level: number, now: number): void => (q as unknown as { apply(l: number, n: number): void }).apply(level, now);
    QUALITY_LADDER.forEach((_, i) => apply(i, i));
    expect(seen).toEqual([0.8, 0.6, 0.45, 0.3, 0]);
    apply(QUALITY_LADDER.length - 2, 99);
    expect(seen.at(-1)).toBe(0.3);
  });
});
