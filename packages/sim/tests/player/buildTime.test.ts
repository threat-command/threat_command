// `Economy.calcTimeToBuild` (WP-A; plan 3.2, 6.1, decision M5-D5; docs/components/player-economy.md): the float32 build-time vectors,
// the 0 / 0 quirk (decision S1) and the MultipleFactory step. Expected values come from an independent float32 emulation of EA's
// ThingTemplate::calcTimeToBuild written outside this repository (struct pack/unpack per operation), not from the code under test.
// Mutations 4 (float64 instead of float32 steps) and 5 (0 / 0 read as full power) fail the named vectors below.
import { describe, expect, it } from 'vitest';
import { buildFrames } from '../../src';
import { aWorld } from '../fixtures/baseA';
import type { AWorld } from '../fixtures/baseA';

const SPEED = { penaltyModifier: 1, min: 0.5, max: 0.8 };

describe('buildFrames: seconds and a supply ratio to frames, float32 per step', () => {
  // [seconds, ratio, expected frames]; the ratio is the float32 of production / consumption, 0 for 0 / 0.
  const vectors: readonly [number, number, number, string][] = [
    [10, 5, 300, 'ratio above 1 counts as full power'],
    [10, 1, 300, 'exactly sufficient'],
    [10, 0, 600, '0 / 0 reads as ratio 0: rate 0.5, twice the time (decision S1)'],
    [5, 0, 300, 'the first dozer from a bare command center takes 10 s, not 5'],
    [10, Math.fround(5 / 6), 375, 'ratio 5 / 6: rate is capped at 0.8 (float64 gives 374)'],
    [10, Math.fround(5 / 7), 420, 'ratio 5 / 7: rate 0.71428573 (float64 gives 419)'],
    [5, Math.fround(5 / 7), 210, '5 s at 5 / 7'],
    [20, 0, 1200, 'a long build with no power'],
    [30, 5, 900, 'an upgrade-length time at full power'],
  ];
  for (const [seconds, ratio, frames, why] of vectors) {
    it(`${seconds} s at ratio ${ratio} is ${frames} frames: ${why}`, () => {
      expect(buildFrames(seconds, ratio, SPEED)).toBe(frames);
    });
  }

  it('the global build speed multiplies the frames before the power penalty (the handicap slot)', () => {
    expect(buildFrames(10, 5, SPEED, 0.5)).toBe(150);
    expect(buildFrames(10, 5, SPEED, 0.7)).toBe(210);
  });

  it('a larger penalty modifier lowers the rate toward the minimum; the minimum bounds it', () => {
    // ratio 0.9, modifier 2: rate 1 - 0.1 * 2 = 0.8 (float32 0.79999995 after the subtraction), capped at 0.8 anyway
    expect(buildFrames(10, Math.fround(0.9), { penaltyModifier: 2, min: 0.5, max: 0.8 })).toBe(375);
    // ratio 0.1, modifier 10: rate would be negative; the minimum 0.5 holds
    expect(buildFrames(10, Math.fround(0.1), { penaltyModifier: 10, min: 0.5, max: 0.8 })).toBe(600);
  });
});

describe('Economy.calcTimeToBuild on a live player', () => {
  const frames = (a: AWorld, template: string): number => a.world.services.economy.calcTimeToBuild(1, a.world.content.template(template)!);

  it('reads the player\'s own energy: a plant of 5 against 7 consumed gives 420 for a 10 s item and 210 for a 5 s one', () => {
    const a = aWorld();
    a.world.create('fx.PowerPlant', 1, { x: 300, y: 300, z: 0 }, 0);
    for (const t of ['fx.WarFactory', 'fx.WarFactory', 'fx.SupplyCenter', 'fx.ChinaSupplyCenter']) a.world.create(t, 1, { x: 600, y: 300, z: 0 }, 0);
    a.world.create('fx.Patriot', 1, { x: 800, y: 300, z: 0 }, 0);
    expect(frames(a, 'fx.Dozer')).toBe(210); // a dozer is 5 s in the fixture
    expect(frames(a, 'fx.Barracks')).toBe(420); // 10 s
  });

  it('an upgrade is never slowed by missing power', () => {
    const a = aWorld();
    const radar = a.world.content.upgrades.get('fx.UpgradeRadar')!;
    expect(a.world.services.economy.calcTimeToBuild(1, radar)).toBe(600); // 20 s, with 0 / 0 power
  });

  it('the other player\'s power does not count', () => {
    const a = aWorld();
    a.world.create('fx.PowerPlant', 2, { x: 300, y: 300, z: 0 }, 0);
    expect(frames(a, 'fx.Dozer')).toBe(300);
  });
});

describe('MultipleFactory (ThingTemplate.cpp:1578): every completed facility beyond the first multiplies a rally-point item\'s time', () => {
  const tankFrames = (facilities: number, extra?: (a: AWorld) => void): number => {
    const a = aWorld();
    a.world.create('fx.ChinaPowerPlant', 1, { x: 100, y: 100, z: 0 }, 0); // power 10: five war factories use 5
    for (let i = 0; i < facilities; i++) a.world.create('fx.WarFactory', 1, { x: 300 + 120 * i, y: 300, z: 0 }, 0);
    extra?.(a);
    return a.world.services.economy.calcTimeToBuild(1, a.world.content.template('fx.Tank')!);
  };

  it('the fixture\'s 0.8 gives 300, 240, 192, 153, 122 frames for one to five war factories (each step truncated to an Int)', () => {
    expect([1, 2, 3, 4, 5].map((n) => tankFrames(n))).toEqual([300, 240, 192, 153, 122]);
  });

  it('with no facility the time is the plain one', () => {
    expect(tankFrames(0)).toBe(300); // a plant and no consumer: ratio 10 / 0 is full power, 10 s = 300 frames
  });

  it('a facility under construction does not count', () => {
    const frames = tankFrames(2, (a) => {
      const site = a.world.create('fx.WarFactory', 1, { x: 1200, y: 300, z: 0 }, 0, { underConstruction: true });
      site.constructionPercent = 30;
    });
    expect(frames).toBe(240);
  });

  it('units that do not appear at a rally point are not sped up', () => {
    const a = aWorld();
    a.world.create('fx.ChinaPowerPlant', 1, { x: 100, y: 100, z: 0 }, 0);
    a.world.create('fx.Barracks', 1, { x: 300, y: 300, z: 0 }, 0);
    a.world.create('fx.Barracks', 1, { x: 500, y: 300, z: 0 }, 0);
    expect(a.world.services.economy.calcTimeToBuild(1, a.world.content.template('fx.Ranger')!)).toBe(150);
  });
});
