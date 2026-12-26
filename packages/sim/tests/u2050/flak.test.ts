// solar.io's report 20261103-200452 ("the flak units never fire"): the Fray Flak Nest's rockets were airborne-only, so it stood silent
// against the ground units attacking it, while its own description says it fires at air and ground.
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const FRAY = 3;

describe('the Flak Nest fires on its own at air and ground', () => {
  for (const [enemy, z] of [['Mantis', 100], ['Sabre', undefined]] as const) {
    it(`an idle nest fires at an enemy ${enemy} in range`, () => {
      const w = u2050World(1);
      const nest = w.make('u2050.FlakNest', FRAY, 700, 1000);
      w.make(`u2050.${enemy}`, ARGENT, 760, 1000, z);
      const shots = w.run(300).filter((e) => e.type === 'weaponFired' && e.source === nest.id).length;
      expect(shots).toBeGreaterThan(0);
    });
  }
});
