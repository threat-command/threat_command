// The two-player core maps carry the four capturable structures and four garrison buildings (docs/plans/2050-objectives-build.md sections 3 and 4, slice O7). Judged by the analyser's
// `objectives` section, on the committed folders, so a source edit that moves a structure into a base pad or out of its pair fails here.
import { describe, expect, it } from 'vitest';
import { checkCoreMap, readCoreIndex } from '../../../packages/mapkit/cli/coreMaps';
import { OBJECTIVE_RULES } from '../../../packages/mapkit/src';
import { HERO_PAD_RADIUS, dist, type Pt } from '../hero/kit';

const SIZE = 3200;
describe.each(['calder-ford', 'hollow-pines'])('%s objectives', (slug) => {
  const index = readCoreIndex();
  const run = checkCoreMap(slug, index.maps[slug]);

  it('has two of each structure, fair to both starts, clear of every base pad, none of them an analyser error', async () => {
    const { report } = await run;
    expect(report.errors).toEqual([]);
    const o = report.objectives;
    expect(o).toBeDefined();
    expect(o!.counts).toEqual({ cannon: 2, droneTower: 2, factory: 2, solar: 2 });
    for (const role of ['cannon', 'droneTower', 'factory', 'solar'] as const) {
      expect(o!.spread[role], role).toBeLessThanOrEqual(OBJECTIVE_RULES.spreadBar);
      expect(o!.padGap[role], role).toBeGreaterThanOrEqual(OBJECTIVE_RULES.padMargin);
    }
    // Hollow Pines' armed sites trade exact symmetry for route coverage and a cannon-free detour.
    const paired = slug === 'hollow-pines' ? o!.instances.filter((i) => i.role === 'factory' || i.role === 'solar') : o!.instances;
    for (const i of paired) expect(o!.instances.some((j) => j !== i && j.role === i.role && dist(j.pos as Pt, [SIZE - i.pos[0], SIZE - i.pos[1]]) < 0.3), `${i.role} ${i.pos}`).toBe(true);
    // the cannon's reach (range plus 50) touches no base pad
    for (const c of o!.instances.filter((i) => i.role === 'cannon')) for (const s of (await run).compiled.map.startPositions) expect(dist(c.pos as Pt, [s[0] as number, s[1] as number]) - HERO_PAD_RADIUS, `cannon ${c.pos}`).toBeGreaterThanOrEqual(OBJECTIVE_RULES.cannonReach);
  });

  it('turns four civic props into garrison buildings, two per start, as 180-degree pairs outside the pads', async () => {
    const { folder } = await run;
    const garrisons = folder.doc.objects.filter((o) => o.template.startsWith('u2050.garrison.'));
    expect(garrisons.length).toBe(4);
    for (const g of garrisons) {
      expect(garrisons.some((h) => h !== g && h.template === g.template && dist(h.pos as Pt, [SIZE - g.pos[0], SIZE - g.pos[1]]) < 0.3), g.uid).toBe(true);
      for (const s of folder.doc.players) expect(dist(g.pos as Pt, s.start as Pt), g.uid).toBeGreaterThanOrEqual(HERO_PAD_RADIUS);
    }
  });
});

describe('what each map says about its solar towers', () => {
  it('Calder Ford holds the plan: solar in the outskirts, no warning', async () => {
    const { report } = await checkCoreMap('calder-ford', readCoreIndex().maps['calder-ford']);
    expect(report.warnings).toEqual([]);
    expect(report.objectives!.outskirts).toBeGreaterThanOrEqual(OBJECTIVE_RULES.outskirts);
  });
  it('Hollow Pines retains only the solar outskirts warning', async () => {
    const { report } = await checkCoreMap('hollow-pines', readCoreIndex().maps['hollow-pines']);
    expect(report.warnings.map((w) => w.code)).toEqual(['objective-outskirts']);
    expect(report.objectives!.outskirts).toBeGreaterThan(0.68);
    expect(report.objectives!.outskirts).toBeLessThan(OBJECTIVE_RULES.outskirts);
  });
});
