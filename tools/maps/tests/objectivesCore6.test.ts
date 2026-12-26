// The six-player core maps carry the four capturable structures, three of each, and the garrison buildings (docs/plans/2050-objectives-build.md sections 3 and 4, slice O9). Judged by the
// analyser's `objectives` section on the committed folders, so a source edit that moves a structure into a base pad, off its 120-degree orbit or out of its fairness bar fails here.
import { describe, expect, it } from 'vitest';
import { checkCoreMap, readCoreIndex } from '../../../packages/mapkit/cli/coreMaps';
import { OBJECTIVE_RULES } from '../../../packages/mapkit/src';
import { HERO_PAD_RADIUS, dist, type Pt } from '../hero/kit';
import { rotK as brightmesaRot } from '../hero/brightmesa';
import { rotK as coldwaterRot } from '../hero/coldwater';
import { rotK as hollowmereRot } from '../hero/hollowmere';
import { rotK as ironvaleRot } from '../hero/ironvale';

const ROLES = ['cannon', 'droneTower', 'factory', 'solar'] as const;
// per map: its sixth-turn function, how many garrison buildings it has (2 per start where the map has the civic buildings outside the base pockets), the largest spread of any type, and the warnings it records
const MAPS = {
  brightmesa: { rot: brightmesaRot, garrisons: 12, spread: OBJECTIVE_RULES.spreadBar, warnings: [] as string[] },
  coldwater: { rot: coldwaterRot, garrisons: 12, spread: OBJECTIVE_RULES.spreadBar, warnings: [] as string[] },
  hollowmere: { rot: hollowmereRot, garrisons: 12, spread: OBJECTIVE_RULES.spreadBar, warnings: ['contested-share'] },
  // every bisector is a rail: each structure stands in a bay end facing a level crossing on its bisector (O9c), so the straight-line spreads are about 0 and the walks are under 5%
  ironvale: { rot: ironvaleRot, garrisons: 12, spread: OBJECTIVE_RULES.spreadBar, warnings: [] as string[] },
} as const;

describe.each(Object.keys(MAPS) as (keyof typeof MAPS)[])('%s objectives', (slug) => {
  const index = readCoreIndex();
  const run = checkCoreMap(slug, index.maps[slug]);
  const want = MAPS[slug];

  it('has three of each structure in 120-degree orbits, each type as fair as its map allows, clear of every base pad and of the cannon\'s reach, none of them an analyser error', async () => {
    const { report, compiled } = await run;
    expect(report.errors).toEqual([]);
    const o = report.objectives;
    expect(o).toBeDefined();
    expect(o!.counts).toEqual({ cannon: 3, droneTower: 3, factory: 3, solar: 3 });
    for (const role of ROLES) {
      expect(o!.spread[role], role).toBeLessThanOrEqual(want.spread);
      expect(o!.padGap[role], role).toBeGreaterThanOrEqual(OBJECTIVE_RULES.padMargin);
    }
    // every structure has its two images a third and two thirds of a turn round (two sixth-turn steps)
    for (const i of o!.instances) for (const k of [2, 4]) expect(o!.instances.some((j) => j.role === i.role && dist(j.pos as Pt, want.rot(i.pos as Pt, k)) < 0.3), `${i.role} ${i.pos} turn ${k}`).toBe(true);
    for (const c of o!.instances.filter((i) => i.role === 'cannon')) for (const s of compiled.map.startPositions) expect(dist(c.pos as Pt, [s[0] as number, s[1] as number]) - HERO_PAD_RADIUS, `cannon ${c.pos}`).toBeGreaterThanOrEqual(OBJECTIVE_RULES.cannonReach);
    // the solar towers are in the outskirts
    expect(o!.outskirts).toBeGreaterThanOrEqual(OBJECTIVE_RULES.outskirts);
  });

  it('records the warnings it is meant to have (the index row and the analyser agree)', async () => {
    const { report } = await run;
    expect(report.warnings.map((w) => w.code)).toEqual(want.warnings);
    expect(index.maps[slug]!.warnings).toEqual([...want.warnings].sort());
  });

  it(`has ${want.garrisons} garrison buildings, whole sixth-turn orbits of one civic building each, outside the base pads`, async () => {
    const { folder } = await run;
    const garrisons = folder.doc.objects.filter((o) => o.template.startsWith('u2050.garrison.'));
    expect(garrisons.length).toBe(want.garrisons);
    for (const g of garrisons) {
      for (let k = 1; k < 6; k++) expect(garrisons.some((h) => h !== g && h.template === g.template && dist(h.pos as Pt, want.rot(g.pos as Pt, k)) < 0.3), `${g.uid} turn ${k}`).toBe(true);
      for (const s of folder.doc.players) expect(dist(g.pos as Pt, s.start as Pt), g.uid).toBeGreaterThanOrEqual(HERO_PAD_RADIUS);
    }
  });
});
