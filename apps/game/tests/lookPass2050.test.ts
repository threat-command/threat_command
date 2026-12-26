// The 2050 look pass (docs/decisions.md, "2050 look pass"): the render follows the screen's pixel density, shipped 2050 art casts the sun's shadow, the 2050 world is lit like
// the viewer (studio), and infantry are drawn large enough to read at game zoom.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { VisualStatesV1 } from '@threat-command/packs';
import { MAX_PIXEL_RATIO, qualityScalingLevel, windowScalingLevel } from '../src/render/pixelRatio';
import { withSunShadow } from '../src/data/downloadedContent';

const repo = new URL('../../../', import.meta.url);
const json = (path: string): unknown => JSON.parse(readFileSync(new URL(path, repo), 'utf8'));

describe('render resolution', () => {
  it('supersampling is held to the render target limits: 25 million pixels and 8192 a side', () => {
    // a 1280 x 720 window at ratio 2 supersampled 2x is 5120 x 2880 (14.7 million): allowed
    expect(qualityScalingLevel(2, { width: 1280, height: 720 }, 2)).toBe(0.25);
    // a 2560 x 1440 window would be 10240 x 5760 (59 million): held to sqrt(2560 * 1440 / 25e6) = 0.384, 6667 x 3750
    const big = qualityScalingLevel(2, { width: 2560, height: 1440 }, 2);
    expect(big).toBeCloseTo(0.38400, 4);
    // and the governor's lower rungs are not held up by it
    expect(qualityScalingLevel(2, { width: 1280, height: 720 }, 0.55)).toBeCloseTo(0.5 / 0.55, 9);
    expect((2560 / big) * (1440 / big)).toBeLessThanOrEqual(25_000_001);
  });

  it('draws at the device pixel ratio, capped at 2 and never below the CSS size', () => {
    expect(MAX_PIXEL_RATIO).toBe(2);
    expect(windowScalingLevel(2)).toBe(0.5);
    expect(windowScalingLevel(1.5)).toBeCloseTo(1 / 1.5, 9);
    expect(windowScalingLevel(3)).toBe(0.5);
    expect(windowScalingLevel(1)).toBe(1);
    expect(windowScalingLevel(0.5)).toBe(1);
    expect(windowScalingLevel(Number.NaN)).toBe(1);
  });
});

describe('2050 shadows', () => {
  const doc = (type: VisualStatesV1['shadow']['type']): VisualStatesV1 => ({ schema: 'gen.visual-states/1', id: 'u2050.X', parts: [], warnings: [], shadow: { type, size: [0, 0], offset: [0, 0], texture: null } });
  it('a document with no shadow casts the sun shadow; one that names a shadow keeps it; the input is not changed', () => {
    const none = doc('none');
    expect(withSunShadow(none).shadow.type).toBe('volume');
    expect(none.shadow.type).toBe('none');
    expect(withSunShadow(doc('decal')).shadow.type).toBe('decal');
  });
});

describe('2050 world look', () => {
  it('the generic environment the 2050 game reads is lit by the studio light', () => {
    expect((json('content/packs/engine-generic/environment.json') as { lighting: string }).lighting).toBe('studio');
  });
  it('infantry are fitted at Zero Hour\'s 1.24 times their geometry height, measured as skinned, then drawn 20% bigger: a Levy (geometry 12 high, as its counterpart; model 3.299 tall) draws at scale 5.412, about 18 units tall', () => {
    const scale = json('tools/content/art-scale.json') as { ratios: { infantry: number }; growClass: Record<string, number> };
    expect(scale.ratios.infantry).toBe(1.24);
    expect(scale.growClass).toEqual({ infantry: 1.2 });
    const art = json('tools/content/art-index.json') as { extents: Record<string, number[]> };
    expect(art.extents['u2050.Levy']?.[1]).toBe(3.299);
    const b = json('content/packs/u2050-rules/unit-bindings.json') as { bindings: Record<string, { scale: number }> };
    expect(b.bindings['u2050.Levy']?.scale).toBe(5.412);
  });
});

describe('2050 entry points draw the art at its bindings\' scale', () => {
  it('skinsFromRules carries the scale and the wrecks, not only the alias (the main menu drew every model at 1)', async () => {
    const { skinsFromRules } = await import('../src/games/native2050');
    const doc = { schema: 'gen.unit-bindings/0', bindings: { 'u2050.Hub': { art: 'u2050.Hub', scale: 5.481, wreck: 'u2050.HubWreck' } } };
    const pack = { read: async () => new TextEncoder().encode(JSON.stringify(doc)), has: async () => true };
    const s = await skinsFromRules({ label: 'x', load: async () => { throw new Error('unused'); } } as never, pack as never);
    expect(s.alias).toEqual({ 'u2050.Hub': 'u2050.Hub' });
    expect(s.scale).toEqual({ 'u2050.Hub': 5.481 });
    expect(s.wreck).toEqual({ 'u2050.Hub': 'u2050.HubWreck' });
  });
});
