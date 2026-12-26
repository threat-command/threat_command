// Generator 1.12.0 (docs/plans/gen-routes-1.12.md): the route pass's tower-window start spread must not cost a recipe that asks for a river its river. On a Small 2-player star
// the tower window moved the starts enough that the river found no course (mirror-x 10/12 maps with a river at 1.11.0, 4/12 at 1.12.0), so a river recipe keeps the cannon window.
import { describe, expect, it } from 'vitest';
import { generateChecked } from '../../src';
import { biome2050, palette2050, settingsOf } from '../helpers';

const rivers = (version: string, symmetry: 'mirror-x' | 'mirror-xy'): number => {
  let n = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const r = generateChecked({ settings: settingsOf(seed, { biome: 'u2050.temperate', layout: 'star', players: 2, size: 'S', roads: 'some', water: 'river', symmetry }), palette: palette2050, biome: biome2050, version });
    if (r.folder.doc.water.some((w) => w.flow !== undefined)) n++;
  }
  return n;
};

describe('a river recipe keeps its river at 1.12.0', () => {
  for (const symmetry of ['mirror-x', 'mirror-xy'] as const) {
    it(`Small 2-player star, ${symmetry}, seeds 1-12: at least as many maps get a river as at 1.11.0`, () => {
      expect(rivers('1.12.0', symmetry)).toBeGreaterThanOrEqual(rivers('1.11.0', symmetry));
    }, 600_000);
  }
});
