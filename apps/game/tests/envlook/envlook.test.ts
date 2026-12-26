import { describe, expect, it } from 'vitest';
import { ShadowMask, maskSizeFor, shadowShift } from '../../src/render/envShadowMask';
import { CLEAR_START, planDecor, seedOf, type DecorWorld } from '../../src/render/envDecorPlan';

describe('shadowShift', () => {
  it('is 1.73 ground units per unit of height at 30 degrees, pointing away from the sun', () => {
    const s = shadowShift(30, 155);
    expect(Math.hypot(s.x, s.y)).toBeCloseTo(1.732, 2);
    // the light travels towards the south-west in the 2050 sun, so the shadow falls there (as in the live render)
    expect(s.x).toBeCloseTo(-0.732, 2);
    expect(s.y).toBeCloseTo(-1.570, 2);
  });
  it('shortens as the sun rises', () => {
    expect(Math.hypot(shadowShift(60).x, shadowShift(60).y)).toBeLessThan(Math.hypot(shadowShift(30).x, shadowShift(30).y));
  });
});

describe('ShadowMask', () => {
  it('fills the texels inside a triangle, either winding, and nothing far outside', () => {
    for (const flip of [false, true]) {
      const m = new ShadowMask(64, 0, 0, 1);
      if (flip) m.addTriangle(10, 10, 10, 30, 30, 10); else m.addTriangle(10, 10, 30, 10, 10, 30);
      expect(m.at(14, 14)).toBe(255);
      expect(m.at(40, 40)).toBe(0);
      expect(m.at(28, 28)).toBe(0);
      expect(m.triangles).toBe(1);
    }
  });
  it('keeps a hair-thin triangle visible and clear() empties the mask', () => {
    const m = new ShadowMask(64, 0, 0, 1);
    m.addTriangle(5, 20, 40, 20.2, 5, 20.1);
    expect(m.at(20, 20)).toBe(255);
    m.clear();
    expect(m.at(20, 20)).toBe(0);
  });
  it('sizes the mask to the map, 1024 to 4096', () => {
    expect(maskSizeFor(800)).toBe(1024);
    expect(maskSizeFor(3200)).toBe(4096);
    expect(maskSizeFor(9000)).toBe(4096);
  });
});

const world = (over: Partial<DecorWorld> = {}): DecorWorld => ({
  width: 600, height: 600, typeAt: () => 'u2050.terrain.Grass', heightAt: () => 0, inWater: () => false, roads: [], starts: [[300, 300]], props: [], ...over,
});

describe('planDecor', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    const a = planDecor(world(), 500, seedOf('map-a'));
    expect(planDecor(world(), 500, seedOf('map-a'))).toEqual(a);
    expect(planDecor(world(), 500, seedOf('map-b'))).not.toEqual(a);
    expect(a).toHaveLength(500);
  });
  it('keeps clear of starts, roads, props and water, and off slopes and other terrain', () => {
    const roads = [{ from: [0, 100] as const, to: [600, 100] as const }];
    const plan = planDecor(world({ roads, props: [[450, 450]], inWater: (x) => x > 500 }), 2000, 7);
    expect(plan.length).toBeGreaterThan(500);
    for (const p of plan) {
      expect(Math.hypot(p.x - 300, p.y - 300)).toBeGreaterThanOrEqual(CLEAR_START);
      expect(Math.abs(p.y - 100)).toBeGreaterThanOrEqual(22);
      expect(Math.hypot(p.x - 450, p.y - 450)).toBeGreaterThanOrEqual(5);
      expect(p.x).toBeLessThanOrEqual(500);
    }
    expect(planDecor(world({ heightAt: (x) => x * 2 }), 200, 7)).toHaveLength(0);
    expect(planDecor(world({ typeAt: () => 'u2050.terrain.Water' }), 200, 7)).toHaveLength(0);
    expect(planDecor(world(), 0, 7)).toHaveLength(0);
  });
  it('puts tufts on grass and stones on rock', () => {
    expect(new Set(planDecor(world({ typeAt: () => 'u2050.terrain.Rock' }), 300, 3).map((p) => p.kind))).toEqual(new Set(['stone']));
    const grass = planDecor(world(), 1000, 3);
    expect(grass.filter((p) => p.kind === 'tuft').length).toBeGreaterThan(grass.length * 0.6);
  });
});
