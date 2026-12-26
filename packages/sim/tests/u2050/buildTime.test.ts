// Build time on the 2050 ruleset (2026-10-22 audit, root cause 22: "every structure took exactly twice its ruleset time"). The sim's own conversion is EA's
// (`ThingTemplate::calcTimeToBuild`: seconds x 30 frames, divided by the power rate); the audit's base was running on too little power, where EA's rate floor is
// `MinLowEnergyProductionSpeed` 0.5, which is exactly 2x. Finding G-S1 (EA halves the build speed with no power) is not a time-unit error.
import { describe, expect, it } from 'vitest';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

/** Ticks from the first tick the builder has put any progress into `template` until it completes. */
function constructionTicks(w: U2050World, template: string, at: { x: number; y: number }): number {
  const mason = w.make('u2050.Mason', 1, at.x - 50, at.y);
  w.world.enqueue({ type: 'build', player: 1, objects: [mason.id], template, pos: at, yaw: 0 });
  let start = -1;
  for (let i = 0; i < 4000; i++) {
    const evs = w.run(1);
    const o = w.world.objects().find((q) => q.template.id === template);
    if (start < 0 && o !== undefined && o.constructionPercent > 0) start = w.world.tick;
    if (evs.some((e) => e.type === 'constructionCompleted' && o !== undefined && e.id === o.id)) return w.world.tick - start;
  }
  throw new Error(`${template} was not completed`);
}

describe('2050 construction time equals the ruleset', () => {
  it('a Depot (ruleset 22 s) built on a powered base takes 660 ticks', () => {
    const w = u2050World(1);
    w.make('u2050.FusionPlant', 1, 300, 300); // +6 power against the Depot's -1
    expect(w.world.services.economy.supplyRatio(1)).toBeGreaterThanOrEqual(1);
    const seconds = w.world.content.template('u2050.Depot')!.cost.buildTimeSec;
    expect(seconds).toBe(22);
    const ticks = constructionTicks(w, 'u2050.Depot', { x: 450, y: 400 });
    expect(Math.abs(ticks - seconds * 30)).toBeLessThanOrEqual(2);
  });

  it('a Fusion Plant (ruleset 8 s) as the first building, with no power drawn or made, takes the ruleset time: the pack sets zeroPowerFullSpeed', () => {
    const w = u2050World(1);
    expect(w.world.content.gameData.zeroPowerFullSpeed).toBe(true);
    expect(w.world.services.economy.supplyRatio(1)).toBe(1);
    const ticks = constructionTicks(w, 'u2050.FusionPlant', { x: 450, y: 400 });
    expect(Math.abs(ticks - 8 * 30)).toBeLessThanOrEqual(2);
  });

  it('a Fray structure (Fray has no power at all; Chop Shop, ruleset 18 s) takes 540 ticks, not twice that (2050 audit re-run: 11 Fray structures took 200 to 210 percent)', () => {
    const w = u2050World(1);
    const shop = w.world.content.template('u2050.ChopShop')!;
    expect(shop.cost.buildTimeSec).toBe(18);
    // the Fray player has no energy object, so its ratio is 0 / 0
    expect(w.world.services.economy.supplyRatio(3)).toBe(1);
    expect(w.world.services.economy.calcTimeToBuild(3, shop)).toBe(540);
  });

  it('a real shortage still slows a build: a Depot drawing power with no plant is at ratio 0 and its successor takes 2x', () => {
    const w = u2050World(1);
    w.make('u2050.Depot', 1, 300, 300); // -1 power, nothing produced
    expect(w.world.services.economy.supplyRatio(1)).toBe(0);
    const depot = w.world.content.template('u2050.Depot')!;
    expect(w.world.services.economy.calcTimeToBuild(1, depot)).toBe(2 * 22 * 30);
  });

  it('the conversion is seconds x 30 frames for every buildable 2050 structure at full power', () => {
    const w = u2050World(1);
    w.make('u2050.FusionPlant', 1, 300, 300);
    let checked = 0;
    for (const e of loadU2050Files().objects!.entries as { id: string }[]) {
      const t = w.world.content.template(e.id)!;
      if (!t.kinds.includes('structure') || t.cost.buildTimeSec <= 0) continue;
      expect(w.world.services.economy.calcTimeToBuild(1, t), t.id).toBe(Math.trunc(Math.fround(Math.fround(t.cost.buildTimeSec) * 30)));
      checked++;
    }
    expect(checked).toBeGreaterThan(30);
  });
});
