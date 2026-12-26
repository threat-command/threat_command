// The four-player core maps carry the four capturable structures and eight garrison buildings (docs/plans/2050-objectives-build.md sections 3 and 4, slices O8 and O8b). Judged by the analyser's
// `objectives` section on the committed folders, so a source edit that moves a structure into a base pad, off its symmetry or onto a road fails here. All four maps stand two of each structure, as
// a half-turn pair on a bisector between neighbouring bases, fair to every start within the plan's 5%:
//   redcut, saltreach: on open ground between the bases.
//   ashgrove: on the motorway arms (the bisectors), in service islands where the deck roads part round each structure.
//   marrowdyke: on made ground in the sea channels (the bisectors): an island with a causeway through it, and a mole for the solar towers.
import { describe, expect, it } from 'vitest';
import { checkCoreMap, readCoreIndex } from '../../../packages/mapkit/cli/coreMaps';
import { markDecks } from '../../../packages/mapkit/src/analyze/fields';
import { OBJECTIVE_RULES } from '../../../packages/mapkit/src';
import { createPathProbe, fromMapPack } from '../../../packages/sim/src';
import { rotK as ashRot } from '../hero/ashgrove';
import { rotK as marrowRot } from '../hero/marrowdyke';
import { rotK as redRot } from '../hero/redcut';
import { rotK as saltRot } from '../hero/saltreach';
import { HERO_PAD_RADIUS, OBJECTIVE_FOOT, boxRoadGap, dist, roadLines, type ObjectiveRole, type Pt } from '../hero/kit';

const SIZE = 4800;
const ROLES: readonly ObjectiveRole[] = ['cannon', 'droneTower', 'factory', 'solar'];
const BETWEEN: readonly ObjectiveRole[] = ['cannon', 'droneTower', 'factory'];
const MAPS = [
  { slug: 'redcut', rot: redRot, warnings: [] as string[] },
  { slug: 'saltreach', rot: saltRot, warnings: ['choke-spread'] },
  { slug: 'ashgrove', rot: ashRot, warnings: [] as string[] },
  { slug: 'marrowdyke', rot: marrowRot, warnings: [] as string[] },
];
const CARVED = MAPS.filter((m) => m.slug === 'ashgrove' || m.slug === 'marrowdyke');

describe.each(MAPS)('$slug objectives', ({ slug, rot, warnings }) => {
  const run = checkCoreMap(slug, readCoreIndex().maps[slug]);

  it('has two of each structure, fair to all four starts, clear of every base pad and the cannon\'s reach, solar in the outskirts, and only its recorded warnings', async () => {
    const { report, compiled } = await run;
    expect(report.errors).toEqual([]);
    expect(report.warnings.map((w) => w.code)).toEqual(warnings);
    const o = report.objectives;
    expect(o).toBeDefined();
    expect(o!.counts).toEqual({ cannon: 2, droneTower: 2, factory: 2, solar: 2 });
    for (const role of ROLES) {
      expect(o!.spread[role], role).toBeLessThanOrEqual(OBJECTIVE_RULES.spreadBar);
      expect(o!.padGap[role], role).toBeGreaterThanOrEqual(OBJECTIVE_RULES.padMargin);
    }
    expect(o!.outskirts).toBeGreaterThanOrEqual(OBJECTIVE_RULES.outskirts);
    for (const c of o!.instances.filter((i) => i.role === 'cannon')) for (const s of compiled.map.startPositions) expect(dist(c.pos as Pt, [s[0] as number, s[1] as number]) - HERO_PAD_RADIUS, `cannon ${c.pos}`).toBeGreaterThanOrEqual(OBJECTIVE_RULES.cannonReach);
  });

  it('stands every structure at its half-turn image, owned by the neutral player, off every road', async () => {
    const { folder } = await run;
    const objs = folder.doc.objects.filter((o) => o.template.startsWith('u2050.obj.'));
    expect(objs.length).toBe(8);
    const lines = roadLines(folder.doc.roads, folder.doc.bridges ?? []);
    for (const o of objs) {
      expect(o.owner, o.uid).toBe('neutral');
      expect(objs.some((p) => p !== o && p.template === o.template && dist(p.pos as Pt, rot(o.pos as Pt, 2)) < 0.3), `${o.template} ${o.pos} half turn`).toBe(true);
      const role = ROLES.find((r) => o.template.endsWith({ cannon: 'MisfireCannon', droneTower: 'DroneTower', factory: 'WarFactory', solar: 'SolarTower' }[r]));
      expect(role, o.template).toBeDefined();
      expect(boxRoadGap(o.pos as Pt, o.angle, OBJECTIVE_FOOT[role as ObjectiveRole], lines).gap, `${o.template} ${o.pos} road gap`).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('turns eight civic props into garrison buildings, two per start (two whole quarter-turn orbits of one building each), outside the base pads', async () => {
    const { folder } = await run;
    const garrisons = folder.doc.objects.filter((o) => o.template.startsWith('u2050.garrison.'));
    expect(garrisons.length).toBe(8);
    const starts = folder.doc.players.map((p) => p.start as Pt);
    for (const g of garrisons) {
      for (const k of [1, 2, 3]) expect(garrisons.some((h) => h !== g && h.template === g.template && dist(h.pos as Pt, rot(g.pos as Pt, k)) < 0.3), `${g.template} ${g.pos} turn ${k}`).toBe(true);
      expect(Math.min(...starts.map((s) => dist(g.pos as Pt, s))), g.uid).toBeGreaterThanOrEqual(HERO_PAD_RADIUS);
    }
    // two whole orbits of four: a template with exactly four, twice over, so every start has the same two
    const byTemplate = new Map<string, number>();
    for (const g of garrisons) byTemplate.set(g.template, (byTemplate.get(g.template) ?? 0) + 1);
    expect([...byTemplate.values()]).toEqual([4, 4]);
  });
});

// The carved maps put the structures on the bisectors: each between-the-bases structure stands level between its two nearest bases (and far from the third), and every base borders one of each type.
describe.each(CARVED)('$slug: contested ground between the bases', ({ slug }) => {
  const run = checkCoreMap(slug, readCoreIndex().maps[slug]);

  it('stands each between-the-bases structure on the line between its two nearest starts, nearer their midpoint than either, in the band, and gives every start one of each type among its neighbours', async () => {
    const { report, compiled } = await run;
    const starts = compiled.map.startPositions.map((s): Pt => [s[0] as number, s[1] as number]);
    const o = report.objectives!;
    const ring = starts.reduce((a, s) => a + dist(s, [SIZE / 2, SIZE / 2]), 0) / starts.length;
    const bordered = new Map<ObjectiveRole, Set<number>>();
    for (const role of BETWEEN) bordered.set(role, new Set());
    for (const inst of o.instances.filter((i) => BETWEEN.includes(i.role))) {
      const near = starts.map((s, i) => ({ i, d: dist(s, inst.pos as Pt) })).sort((a, b) => a.d - b.d);
      const [a, b, c] = [near[0]!, near[1]!, near[2]!];
      expect(b.d / a.d, `${inst.role} ${inst.pos} two nearest starts`).toBeLessThan(1.01);
      expect(c.d / b.d, `${inst.role} ${inst.pos} third start`).toBeGreaterThan(1.5);
      const mid: Pt = [(starts[a.i]![0] + starts[b.i]![0]) / 2, (starts[a.i]![1] + starts[b.i]![1]) / 2];
      expect(dist(inst.pos as Pt, mid), `${inst.role} ${inst.pos} midpoint`).toBeLessThan(Math.min(dist(starts[a.i]!, mid), dist(starts[b.i]!, mid)));
      const dc = dist(inst.pos as Pt, [SIZE / 2, SIZE / 2]);
      expect(dc, `${inst.role} ${inst.pos} band`).toBeGreaterThanOrEqual(OBJECTIVE_RULES.band[0] * ring - 1);
      // Armed structures cover the outer causeways on Marrowdyke and the shifted underpasses on Ashgrove.
      // Factories on both maps retain the original band.
      const outer = inst.role === 'factory' ? OBJECTIVE_RULES.band[1]
        : slug === 'marrowdyke' ? 0.84 : slug === 'ashgrove' ? 0.66 : OBJECTIVE_RULES.band[1];
      expect(dc, `${inst.role} ${inst.pos} band`).toBeLessThanOrEqual(outer * ring + 1);
      bordered.get(inst.role)!.add(a.i); bordered.get(inst.role)!.add(b.i);
    }
    for (const role of BETWEEN) expect([...bordered.get(role)!].sort(), `${role} borders every start`).toEqual([0, 1, 2, 3]);
  });

  it('is reachable on the ground from every start, and the walking distance to the nearest of each type is within 10% for every start', async () => {
    const { report, compiled } = await run;
    const starts = compiled.map.startPositions.map((s) => ({ x: s[0] as number, y: s[1] as number }));
    const source = fromMapPack({ map: compiled.map, heights: compiled.heights, cliffs: compiled.cliffs, ...(compiled.roads === undefined ? {} : { roads: compiled.roads }) });
    const probe = createPathProbe(source);
    markDecks(probe, source.bridges ?? []);
    for (const role of ROLES) {
      const inst = report.objectives!.instances.filter((i) => i.role === role);
      const walk = starts.map((s) => {
        const nearest = [...inst].sort((p, q) => Math.hypot(p.pos[0] - s.x, p.pos[1] - s.y) - Math.hypot(q.pos[0] - s.x, q.pos[1] - s.y))[0]!;
        const r = probe.search(s, { x: nearest.pos[0], y: nearest.pos[1] });
        expect(r.status, `${role} from ${s.x},${s.y}`).toBe('found');
        return r.points.reduce((acc, p, i) => acc + (i === 0 ? Math.hypot(p.x - s.x, p.y - s.y) : Math.hypot(p.x - r.points[i - 1]!.x, p.y - r.points[i - 1]!.y)), 0);
      });
      expect((Math.max(...walk) - Math.min(...walk)) / Math.min(...walk), `${role} walking distances ${walk.map(Math.round)}`).toBeLessThanOrEqual(0.1);
    }
  }, 120_000);
});

describe('what the four-player maps say about their ground', () => {
  it('every structure stands inside the map', async () => {
    for (const { slug } of MAPS) {
      const { folder } = await checkCoreMap(slug, readCoreIndex().maps[slug]);
      for (const o of folder.doc.objects.filter((x) => x.template.startsWith('u2050.obj.'))) {
        expect(o.pos[0], `${slug} ${o.uid}`).toBeGreaterThan(60); expect(o.pos[0]).toBeLessThan(SIZE - 60);
        expect(o.pos[1], `${slug} ${o.uid}`).toBeGreaterThan(60); expect(o.pos[1]).toBeLessThan(SIZE - 60);
      }
    }
  });
});
