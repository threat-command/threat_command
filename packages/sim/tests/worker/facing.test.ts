// The GLA Worker builds and repairs facing its work, like the dozer (they share the dozer controller; see tests/dozer/facing.test.ts).

import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { angleDiff, yawTo } from '../../src';
import { glaAWorld } from '../fixtures/glaAWorld';

const SITE = { x: 600, y: 300 };
const TOLERANCE = (5 * Math.PI) / 180;
const SIDES = [
  { name: 'west', dx: -150, dy: 0 },
  { name: 'east', dx: 150, dy: 0 },
  { name: 'south', dx: 0, dy: -150 },
  { name: 'north', dx: 0, dy: 150 },
];
const off = (w: SimObject, s: SimObject): number => Math.abs(angleDiff(w.yaw, yawTo(w.pos.x, w.pos.y, s.pos.x, s.pos.y)));

describe('the GLA Worker faces its work', () => {
  for (const side of SIDES) {
    it(`building, from the ${side.name}: every tick of progress is made facing the site`, () => {
      const g = glaAWorld();
      const w = g.spawn('fxg.WorkerA', 1, SITE.x + side.dx, SITE.y + side.dy);
      w.yaw = yawTo(SITE.x, SITE.y, w.pos.x, w.pos.y); // looking away
      g.world.enqueue({ type: 'build', player: 1, objects: [w.id], template: 'fxg.BarracksV', pos: SITE, yaw: 0 });
      let worked = 0;
      let worst = 0;
      let last = -1;
      for (let t = 0; t < 900 && worked < 100; t++) {
        g.step(1);
        const s = g.world.objects().find((o) => o.template.id === 'fxg.BarracksV');
        if (s === undefined) continue;
        if (last >= 0 && s.constructionPercent > last) {
          worked++;
          worst = Math.max(worst, off(w, s));
        }
        last = s.constructionPercent;
      }
      expect(worked).toBe(100);
      expect(worst).toBeLessThanOrEqual(TOLERANCE);
    });
  }
});
