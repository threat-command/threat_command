// A builder faces the thing it is working on (build, resume and repair; the worker, Mason, Rigger and Tinker share the dozer controller).
// EA's dozer never turns to its site; this is a deliberate addition (docs/decisions.md, "Workers face their work"). The turn runs at the locomotor's turn rate.

import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { angleDiff, yawTo } from '../../src';
import { FACE_THRESHOLD } from '../../src/ai/dozer/controller';
import { bWorld } from '../fixtures/baseBWorld';
import type { BWorld } from '../fixtures/baseBWorld';

const SITE = { x: 600, y: 400 };
/** Approach sides: the dozer starts 150 away on each side (and once right beside the footprint). */
const SIDES: readonly { name: string; dx: number; dy: number }[] = [
  { name: 'west', dx: -150, dy: 0 },
  { name: 'east', dx: 150, dy: 0 },
  { name: 'south', dx: 0, dy: -150 },
  { name: 'north', dx: 0, dy: 150 },
  { name: 'beside the footprint', dx: 32, dy: 0 },
  { name: 'north-west', dx: -110, dy: 110 },
];
/** The bar the issue sets for "facing the site while it works": within 5 degrees (the sim's own threshold is 2). */
const TOLERANCE = (5 * Math.PI) / 180;

const off = (d: SimObject, site: SimObject): number => Math.abs(angleDiff(d.yaw, yawTo(d.pos.x, d.pos.y, site.pos.x, site.pos.y)));

/** Runs until `done`, returning how many working ticks (progress made that tick) were seen and the worst heading error among them. */
function watch(b: BWorld, dozer: SimObject, site: () => SimObject | undefined, progress: (s: SimObject) => number, maxTicks: number, stopAfterWork: number): { worked: number; worst: number } {
  let worked = 0;
  let worst = 0;
  let last = -1;
  for (let t = 0; t < maxTicks && worked < stopAfterWork; t++) {
    b.run(1);
    const s = site();
    if (s === undefined) continue;
    const p = progress(s);
    if (last >= 0 && p > last) {
      worked++;
      worst = Math.max(worst, off(dozer, s));
    }
    last = p;
  }
  return { worked, worst };
}

describe('a builder faces its site while it works', () => {
  for (const side of SIDES) {
    it(`building, from the ${side.name}: every tick of progress is made facing the site`, () => {
      const b = bWorld();
      b.place('fx.PowerPlant', 1, 100, 100);
      const dozer = b.place('fx.BDozer', 1, SITE.x + side.dx, SITE.y + side.dy);
      dozer.yaw = yawTo(SITE.x, SITE.y, dozer.pos.x, dozer.pos.y); // starts looking away from the site
      b.world.enqueue({ type: 'build', player: 1, objects: [dozer.id], template: 'fx.Barracks', pos: SITE, yaw: 0 });
      const { worked, worst } = watch(b, dozer, () => b.world.objects().find((o) => o.template.id === 'fx.Barracks'), (s) => s.constructionPercent, 600, 150);
      expect(worked).toBe(150); // the building really was under way (a guard against a vacuous loop)
      expect(dozer.slots.dozer?.task()).toBe('build');
      expect(worst).toBeLessThanOrEqual(TOLERANCE);
    });

    it(`repairing, from the ${side.name}: every tick of healing is made facing the structure`, () => {
      const b = bWorld();
      const barracks = b.place('fx.Barracks', 1, SITE.x, SITE.y);
      barracks.slots.body?.changeHealth(350 - (barracks.slots.body?.health ?? 0));
      const dozer = b.place('fx.BDozer', 1, SITE.x + side.dx, SITE.y + side.dy);
      dozer.yaw = yawTo(SITE.x, SITE.y, dozer.pos.x, dozer.pos.y);
      b.world.enqueue({ type: 'repair', player: 1, objects: [dozer.id], target: barracks.id });
      const { worked, worst } = watch(b, dozer, () => barracks, (s) => s.slots.body?.health ?? 0, 600, 150);
      expect(worked).toBe(150);
      expect(dozer.slots.dozer?.task()).toBe('repair');
      expect(worst).toBeLessThanOrEqual(TOLERANCE);
    });
  }

  it('turns at the locomotor turn rate rather than snapping: the heading changes over several ticks before the work starts', () => {
    const b = bWorld();
    const barracks = b.place('fx.Barracks', 1, SITE.x, SITE.y);
    barracks.slots.body?.changeHealth(350 - (barracks.slots.body?.health ?? 0));
    const dozer = b.place('fx.BDozer', 1, SITE.x - 60, SITE.y);
    dozer.yaw = Math.PI; // facing directly away
    b.world.enqueue({ type: 'repair', player: 1, objects: [dozer.id], target: barracks.id });
    const headings: number[] = [];
    let healedAt = -1;
    for (let t = 0; t < 300 && healedAt < 0; t++) {
      b.run(1);
      headings.push(off(dozer, barracks));
      if ((barracks.slots.body?.health ?? 0) > 350) healedAt = t;
    }
    expect(healedAt).toBeGreaterThan(0);
    // The first tick of healing comes only once the heading is within the threshold ...
    expect(headings[healedAt] as number).toBeLessThanOrEqual(FACE_THRESHOLD + 1e-6);
    // ... and the turn took more than one tick (no snap): some earlier tick was still turned well away.
    expect(headings.slice(0, healedAt).some((h) => h > 0.5)).toBe(true);
  });
});
