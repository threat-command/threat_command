// The weapon looks (2050 audit #2: every weapon drew the same yellow dash): what each look draws, on numbers, and the textures it draws with.
import { describe, expect, it } from 'vitest';
import { BEAM_HOLD, LAYER_SIZE, LOOKS, MISSILE_FLARE, beamFade, expandTracer, flameColor, flameWidth, layerPixels } from '../../src/fx/weaponLook';
import type { LookLayer, LookRibbon } from '../../src/fx/weaponLook';
import type { TracerDraw, TracerLook } from '../../src/fx/types';

/** A tracer segment from the origin 20 units along +x, warm white, nominal width 2, for a given look. */
const seg = (look: TracerLook, over: Partial<TracerDraw> = {}): TracerDraw => ({
  x0: 0, y0: 0, z0: 5, x1: 20, y1: 0, z1: 5, width: 2, r: 1, g: 0.8, b: 0.4, a: 1, look, f0: 0, f1: 1, life: 0, ...over,
});
const layers = (rs: readonly LookRibbon[]): LookLayer[] => rs.map((r) => r.layer);
const widest = (r: LookRibbon): number => Math.max(...r.pts.map((p) => p.w));
const byLayer = (rs: readonly LookRibbon[], l: LookLayer): LookRibbon => rs.find((r) => r.layer === l) as LookRibbon;
const brightness = (p: { r: number; g: number; b: number }): number => p.r + p.g + p.b;

describe('every look draws, and the looks are not the same drawing', () => {
  it('draws at least one ribbon of finite numbers for each look', () => {
    expect(LOOKS.length).toBe(6);
    for (const look of LOOKS) {
      const rs = expandTracer(seg(look, { life: 0.3, f0: 0.2, f1: 0.5 }));
      expect(rs.length, look).toBeGreaterThan(0);
      for (const r of rs) for (const p of r.pts) for (const v of [p.x, p.y, p.z, p.w, p.r, p.g, p.b, p.a]) expect(Number.isFinite(v), look).toBe(true);
    }
  });

  it('gives each look its own set of layers', () => {
    const sets = LOOKS.map((look) => layers(expandTracer(seg(look))).sort().join('+'));
    expect(new Set(sets).size).toBe(LOOKS.length);
  });

  it('additive ribbons carry their alpha in their colour; alpha ribbons carry it in their alpha', () => {
    const half = expandTracer(seg('bolt', { a: 0.5 }));
    const full = expandTracer(seg('bolt', { a: 1 }));
    for (let i = 0; i < half.length; i++) {
      expect(half[i]?.blend).toBe('additive');
      for (let k = 0; k < 2; k++) {
        const h = half[i]?.pts[k] as LookRibbon['pts'][number]; const f = full[i]?.pts[k] as LookRibbon['pts'][number];
        expect(h.a).toBe(1);
        expect(h.r).toBeCloseTo(f.r * 0.5, 9);
      }
    }
    const body = byLayer(expandTracer(seg('missile', { a: 0.5 })), 'body');
    expect(body.blend).toBe('alpha');
    expect(body.pts[0]?.a).toBeCloseTo(0.5, 9);
  });
});

describe('bullets and shells', () => {
  it('a bolt is a streak with a narrower, hotter core: a thin bright line', () => {
    const rs = expandTracer(seg('bolt'));
    expect(layers(rs)).toEqual(['streak', 'core']);
    expect(widest(byLayer(rs, 'core'))).toBeLessThan(widest(byLayer(rs, 'streak')));
    expect(brightness((byLayer(rs, 'core').pts[0] as LookRibbon['pts'][number]))).toBeGreaterThan(brightness(byLayer(rs, 'streak').pts[0] as LookRibbon['pts'][number]));
  });

  it('a shell has a glow around it much wider than its own width', () => {
    const rs = expandTracer(seg('shell'));
    expect(widest(byLayer(rs, 'glow'))).toBeGreaterThan(2 * 2);
    expect(widest(byLayer(rs, 'glow'))).toBeGreaterThan(widest(byLayer(rs, 'streak')) * 2);
  });
});

describe('a missile', () => {
  it('has a visible body that covers what is behind it, and a flare of exhaust behind its tail pointing back along the flight', () => {
    const rs = expandTracer(seg('missile'));
    const body = byLayer(rs, 'body');
    expect(body.blend).toBe('alpha');
    expect(widest(body)).toBe(2);
    const flare = rs.find((r) => r.layer === 'streak') as LookRibbon;
    // the flare runs from MISSILE_FLARE widths behind the tail to the tail
    expect(flare.pts[0]?.x).toBeCloseTo(0 - 2 * MISSILE_FLARE, 6);
    expect(flare.pts[1]?.x).toBeCloseTo(0, 6);
    expect(flare.pts[0]?.z).toBeCloseTo(5, 6);
    // warm: red above blue
    expect(flare.pts[1]?.r).toBeGreaterThan(flare.pts[1]?.b as number);
  });

  it('only the tail segment of a curving flight has the flare', () => {
    const tail = expandTracer(seg('missile', { f0: 0, f1: 1 / 6 }));
    const mid = expandTracer(seg('missile', { f0: 2 / 6, f1: 3 / 6 }));
    expect(layers(tail)).toContain('streak');
    expect(layers(mid)).not.toContain('streak');
    expect(layers(mid)).toContain('body');
  });
});

describe('a beam', () => {
  it('is a wide glow over a bright core', () => {
    const rs = expandTracer(seg('beam'));
    expect(layers(rs)).toEqual(['glow', 'core', 'glow', 'glow']);
    expect(widest(byLayer(rs, 'glow'))).toBeGreaterThan(widest(byLayer(rs, 'core')) * 2);
  });

  it('holds full strength for the first 40% of its life and is gone at the end (a pulse every 0.3 s then reads as one steady beam)', () => {
    expect(BEAM_HOLD).toBe(0.4);
    expect(beamFade(0)).toBe(1);
    expect(beamFade(0.4)).toBe(1);
    expect(beamFade(0.7)).toBeCloseTo(0.75, 9);
    expect(beamFade(1)).toBeCloseTo(0, 9);
    const at = (life: number): number => brightness(byLayer(expandTracer(seg('beam', { life })), 'core').pts[0] as LookRibbon['pts'][number]);
    expect(at(0.4)).toBeCloseTo(at(0), 9);
    expect(at(0.8)).toBeLessThan(at(0.4) * 0.9);
  });

  it('has a hot spot at the muzzle end and at the target end, on the beam\'s own line', () => {
    const rs = expandTracer(seg('beam', { life: 0 }));
    const spots = rs.filter((r) => r.layer === 'glow').slice(1);
    expect(spots).toHaveLength(2);
    const [muzzle, target] = spots as [LookRibbon, LookRibbon];
    expect(muzzle.pts[0]?.x).toBeCloseTo(0, 9);
    expect(muzzle.pts[1]?.x).toBeGreaterThan(0);
    expect(muzzle.pts[1]?.x).toBeLessThan(10);
    expect(target.pts[1]?.x).toBeCloseTo(20, 9);
    expect(target.pts[0]?.x).toBeGreaterThan(10);
    for (const r of spots) { expect(widest(r)).toBeGreaterThan(widest(byLayer(rs, 'glow'))); for (const p of r.pts) { expect(p.y).toBeCloseTo(0, 9); expect(p.z).toBeCloseTo(5, 9); } }
  });

  it('fades and thins over its life, to nothing at the end', () => {
    const at = (life: number): LookRibbon[] => expandTracer(seg('beam', { life }));
    const [b0, b5, b9] = [at(0), at(0.5), at(0.95)].map((rs) => byLayer(rs, 'core'));
    expect(brightness(b0?.pts[0] as LookRibbon['pts'][number])).toBeGreaterThan(brightness(b5?.pts[0] as LookRibbon['pts'][number]));
    expect(brightness(b5?.pts[0] as LookRibbon['pts'][number])).toBeGreaterThan(brightness(b9?.pts[0] as LookRibbon['pts'][number]));
    expect(widest(b0 as LookRibbon)).toBeGreaterThan(widest(b9 as LookRibbon));
    expect(brightness(byLayer(at(1), 'core').pts[0] as LookRibbon['pts'][number])).toBeCloseTo(0, 9);
  });
});

describe('a flame', () => {
  it('widens from the nozzle outward', () => {
    expect(flameWidth(2, 0)).toBeCloseTo(0.8, 9);
    expect(flameWidth(2, 1)).toBeCloseTo(5.2, 9);
    const near = byLayer(expandTracer(seg('flame', { f0: 0, f1: 0.2 })), 'flame');
    const far = byLayer(expandTracer(seg('flame', { f0: 0.8, f1: 1 })), 'flame');
    expect(widest(far)).toBeGreaterThan(widest(near) * 2);
  });

  it('cools from white-yellow to orange to dark red, and thins towards the tip', () => {
    const hot = flameColor(0); const mid = flameColor(0.35); const cold = flameColor(1);
    expect(hot[2]).toBeGreaterThan(mid[2]); // loses blue first
    expect(mid[1]).toBeGreaterThan(cold[1]); // then green
    expect(hot[0] + hot[1] + hot[2]).toBeGreaterThan(cold[0] + cold[1] + cold[2]);
    const nozzle = byLayer(expandTracer(seg('flame', { f0: 0, f1: 0.2 })), 'flame');
    const tip = byLayer(expandTracer(seg('flame', { f0: 0.8, f1: 1 })), 'flame');
    expect(brightness(nozzle.pts[0] as LookRibbon['pts'][number])).toBeGreaterThan(brightness(tip.pts[1] as LookRibbon['pts'][number]));
  });

  it('thins out over its life', () => {
    const fresh = byLayer(expandTracer(seg('flame', { f0: 0, f1: 0.5, life: 0 })), 'flame');
    const old = byLayer(expandTracer(seg('flame', { f0: 0, f1: 0.5, life: 0.95 })), 'flame');
    expect(brightness(old.pts[0] as LookRibbon['pts'][number])).toBeLessThan(brightness(fresh.pts[0] as LookRibbon['pts'][number]) * 0.3);
  });
});

describe('a pulse', () => {
  it('spreads as it goes and thins as it spreads', () => {
    const near = byLayer(expandTracer(seg('pulse', { f0: 0, f1: 0.25 })), 'pulse');
    const far = byLayer(expandTracer(seg('pulse', { f0: 0.75, f1: 1 })), 'pulse');
    expect(widest(far)).toBeGreaterThan(widest(near) * 2);
    expect(brightness(far.pts[1] as LookRibbon['pts'][number])).toBeLessThan(brightness(near.pts[0] as LookRibbon['pts'][number]));
  });
});

describe('the textures', () => {
  it('have their size and are made the same way every time', () => {
    for (const layer of Object.keys(LAYER_SIZE) as LookLayer[]) {
      const px = layerPixels(layer);
      expect(px.length, layer).toBe(LAYER_SIZE[layer][0] * LAYER_SIZE[layer][1] * 4);
      expect(Buffer.compare(Buffer.from(px), Buffer.from(layerPixels(layer))), layer).toBe(0);
    }
  });

  const at = (layer: LookLayer, u: number, v: number): number[] => {
    const [w, h] = LAYER_SIZE[layer];
    const o = (Math.min(h - 1, Math.floor(v * h)) * w + Math.min(w - 1, Math.floor(u * w))) * 4;
    const px = layerPixels(layer);
    return [px[o] as number, px[o + 1] as number, px[o + 2] as number, px[o + 3] as number];
  };

  it('a streak is brightest at its head on its axis and dark at its tail and edges', () => {
    expect(at('streak', 0.97, 0.5)[0]).toBeGreaterThan(200);
    expect(at('streak', 0.1, 0.5)[0]).toBeLessThan(10);
    expect(at('streak', 0.97, 0.02)[0]).toBeLessThan(at('streak', 0.97, 0.5)[0] as number);
  });

  it('a glow is soft: bright on the axis, nothing at the edge, rounded ends', () => {
    expect(at('glow', 0.5, 0.5)[0]).toBeGreaterThan(150);
    expect(at('glow', 0.5, 0.02)[0]).toBeLessThan(20);
    expect(at('glow', 0.01, 0.5)[0]).toBeLessThan(at('glow', 0.5, 0.5)[0] as number);
  });

  it('a missile body is a silhouette: solid in the middle, closing to a point at the nose, wider at the fins', () => {
    expect(at('body', 0.5, 0.5)[3]).toBe(255);
    expect(at('body', 0.5, 0.02)[3]).toBe(0); // outside the body
    expect(at('body', 0.98, 0.35)[3]).toBe(0); // off the axis at the nose: the nose has closed
    expect(at('body', 0.9, 0.35)[3]).toBe(0); // and is narrowing before that
    expect(at('body', 0.9, 0.5)[3]).toBeGreaterThan(0); // the cone itself, on the axis
    expect(at('body', 0.5, 0.35)[3]).toBeGreaterThan(200); // where the body is still wide
    expect(at('body', 0.05, 0.16)[3]).toBeGreaterThan(200); // the fin reaches out past the body's half width
    expect(at('body', 0.5, 0.12)[3]).toBe(0);
  });

  it('a pulse is bands: it varies along its length', () => {
    const values = [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95].map((u) => at('pulse', u, 0.5)[0] as number);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(100);
  });

  it('a flame is lit on its axis and turbulent (not a flat gradient)', () => {
    const axis = [0.1, 0.3, 0.5, 0.7].map((u) => at('flame', u, 0.5)[0] as number);
    expect(Math.min(...axis)).toBeGreaterThan(40);
    expect(new Set(axis).size).toBeGreaterThan(2);
    expect(at('flame', 0.3, 0.02)[0]).toBeLessThan(20);
  });
});
