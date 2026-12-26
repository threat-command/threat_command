// An idle enemy beside a 2050 unit's route held it at speed 0 for good (Hollow Pines, normal: a Lumen 35 from a Mender of the other player, 60+ s). An ally is asked to step aside; an enemy never does.
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';

describe('2050 held by an idle enemy', () => {
  for (const dy of [14, 20, 26, 32, 38]) {
    it(`a Lumen walking past an idle enemy Mender ${dy} off its line gets by`, () => {
      const w = u2050World(1, undefined, 1200);
      w.make('u2050.Mender', 2, 300, 300 + dy);
      const lumen = w.make('u2050.Lumen', 1, 200, 300);
      w.world.enqueue({ type: 'move', player: 1, objects: [lumen.id], to: { x: 500, y: 300 } });
      w.run(900);
      expect(Math.hypot(lumen.pos.x - 500, lumen.pos.y - 300)).toBeLessThan(10);
    });
  }
});
