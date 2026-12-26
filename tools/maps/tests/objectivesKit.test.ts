// The hero kit's objective helper (docs/plans/2050-objectives-build.md sections 3 and 4): a site is placed at every image of the map's rotation group, owned by the neutral player, its footprint is
// registered before props (so they keep clear), a site that breaks a rule fails the build, and the garrison pass swaps whole orbits of civic props. Run on a synthetic four-fold map so the helper is
// shown to serve the four- and six-player maps unchanged, not only the half turn of the two-player ones.
import { describe, expect, it } from 'vitest';
import { HERO_PAD_RADIUS, HeroMap, OBJECTIVE_RULES, chooseGarrisons, dist, garrisonCivic, halfTurn, objectiveProblems, placeObjectives } from '../hero/kit';
import type { ObjectiveField, ObjectiveSymmetry, Pt } from '../hero/kit';

const SIZE = 2000;
const C: Pt = [SIZE / 2, SIZE / 2];
/** The k-th image of a point turned k quarter circles clockwise about the centre. */
const quarter: ObjectiveSymmetry = {
  fold: 4,
  image: (p, k) => { let x = p[0]; let y = p[1]; for (let i = 0; i < k; i++) { const dx = x - C[0]; const dy = y - C[1]; x = C[0] + dy; y = C[1] - dx; } return [x, y]; },
};
const STARTS4: Pt[] = [0, 1, 2, 3].map((k) => quarter.image([300, 1000], k));

function blank(starts: Pt[]): HeroMap {
  const m = new HeroMap({ id: 'u2050.kit-test', title: 'Kit test', author: 'test', description: 'a flat square', palette: 'u2050', game: 'u2050', biome: 'u2050.temperate', size: SIZE, border: 4, base: 60, seed: 1, textures: [] });
  for (const s of starts) m.players.push({ start: s, team: null });
  return m;
}
const field4: ObjectiveField = { sym: quarter, starts: STARTS4, padRadius: 100 };

describe('placeObjectives', () => {
  it('places a site at every image of a four-fold map, neutral, with the heading turned with the group', () => {
    const m = blank(STARTS4);
    const placed = placeObjectives(m, field4, [{ role: 'factory', at: [1000 - 300, 1000 - 100], angle: 0 }]);
    expect(placed.length).toBe(4);
    const objs = m.objects.filter((o) => o.template === 'u2050.obj.WarFactory');
    expect(objs.length).toBe(4);
    expect(objs.every((o) => o.owner === 'neutral')).toBe(true);
    expect(objs.map((o) => o.pos)).toEqual([[700, 900], [900, 1300], [1300, 1100], [1100, 700]]);
    expect(objs.map((o) => o.angle)).toEqual([0, -1.571, -3.142, -4.712]);
    // four images of one site are equally far from the start they sit between: the helper's whole fairness guarantee
    const near = STARTS4.map((s) => Math.min(...objs.map((o) => dist(s, o.pos as Pt))));
    expect(Math.max(...near) - Math.min(...near)).toBeLessThan(0.2);
  });

  it('registers the footprint before props: a prop that would stand on a structure is refused, one beyond the yard is not', () => {
    const m = blank(STARTS4);
    placeObjectives(m, field4, [{ role: 'droneTower', at: [700, 900] }]);
    expect(m.place('u2050.prop.TreeOak', [705, 905], { r: 6 })).toBe(false);
    expect(m.place('u2050.prop.TreeOak', [700 + OBJECTIVE_RULES.radius.droneTower + 14 + 8, 900], { r: 6 })).toBe(true);
    // a blocking prop is refused by the keep-clear zone too, even when it is not solid
    expect(m.place('u2050.prop.TreeOak', [715, 900], { r: 6, solid: false })).toBe(false);
  });

  it('fails the build, naming the rule, for a structure that breaks one', () => {
    const m = blank(STARTS4);
    // beside a start: inside the pad margin
    expect(() => placeObjectives(m, field4, [{ role: 'factory', at: [340, 1000] }])).toThrow(/outside a base pad, needs 250/);
    // a cannon whose range reaches a base pad
    expect(() => placeObjectives(blank(STARTS4), field4, [{ role: 'cannon', at: [800, 1000] }])).toThrow(/touches a base pad|outside a base pad/);
    // solar short of the outskirts
    expect(() => placeObjectives(blank(STARTS4), field4, [{ role: 'solar', at: [700, 900] }])).toThrow(/solar only \d+% of the way to the edge/);
    // two structures closer than 200
    expect(() => placeObjectives(blank(STARTS4), field4, [{ role: 'factory', at: [700, 900] }, { role: 'droneTower', at: [700, 1000] }])).toThrow(/needs 200/);
    // on a supply dock's doorstep
    const docked = blank(STARTS4);
    docked.objects.push({ uid: 'd1', template: 'u2050.SupplyDock', pos: [700, 960], z: 0, angle: 0, owner: 'neutral', name: null });
    expect(() => placeObjectives(docked, field4, [{ role: 'factory', at: [700, 900] }])).toThrow(/supply dock d1/);
    // on a road: no blocking structure stands on one
    const roaded = blank(STARTS4);
    roaded.roads.push({ uid: 'r1', type: 'u2050.road.Gravel', points: [[600, 900], [800, 900]], tight: false });
    expect(() => placeObjectives(roaded, field4, [{ role: 'droneTower', at: [700, 905] }])).toThrow(/on the road r1/);
  });

  it('puts a solar tower in the outskirts, and the band and outskirts of a field can be set for a map whose ground is narrow', () => {
    const m = blank(STARTS4);
    expect(() => placeObjectives(m, field4, [{ role: 'solar', at: [200, 700] }])).not.toThrow();
    const wide: ObjectiveField = { ...field4, band: [0.1, 0.99], outskirts: 0.25 };
    expect(objectiveProblems(blank(STARTS4), field4, [], 'solar', [700, 700])).not.toEqual([]);
    expect(objectiveProblems(blank(STARTS4), wide, [], 'solar', [700, 700])).toEqual([]);
  });

  it('serves the half turn of a two-player map: a pair, each start the same distance from its nearest', () => {
    const starts: Pt[] = [[360, 360], [SIZE - 360, SIZE - 360]];
    const m = blank(starts);
    const placed = placeObjectives(m, { sym: halfTurn(SIZE), starts, padRadius: 100 }, [{ role: 'droneTower', at: [800, 1250] }]);
    expect(placed.map((p) => p.pos)).toEqual([[800, 1250], [1200, 750]]);
    expect(dist(starts[0] as Pt, placed[0]!.pos)).toBeCloseTo(dist(starts[1] as Pt, placed[1]!.pos), 6);
  });

  it('the pad radius of a hero map is the pocket pad of the core index: 390', () => {
    expect(HERO_PAD_RADIUS).toBe(390);
  });
});

describe('garrisons', () => {
  const field = { ...field4, perStart: 1 };
  /** A civic prop and its images. */
  const spread = (m: HeroMap, prop: string, at: Pt, extra: { scale?: number } = {}): void => {
    for (let k = 0; k < 4; k++) m.objects.push({ uid: m.uid('o'), template: `u2050.prop.${prop}`, pos: quarter.image(at, k), z: 0, angle: 0, owner: 'neutral', name: null, ...extra });
  };

  it('picks whole orbits of different civic props outside the pads, deterministically, and swaps them for the garrison variant', () => {
    const m = blank(STARTS4);
    spread(m, 'PoliceStation', [650, 800]); // contested ground
    spread(m, 'Church', [330, 1000]); // inside a base pad's margin: never picked
    spread(m, 'TreeOak', [800, 800]); // not a civic prop
    const picks = chooseGarrisons(m, { ...field, perStart: 2 });
    expect(picks.map((p) => p.prop)).toEqual(['PoliceStation', 'PoliceStation', 'PoliceStation', 'PoliceStation']);
    expect(chooseGarrisons(m, { ...field, perStart: 2 })).toEqual(picks);
    expect(garrisonCivic(m, field).length).toBe(4);
    expect(m.objects.filter((o) => o.template === 'u2050.garrison.PoliceStation').length).toBe(4);
    expect(m.objects.filter((o) => o.template === 'u2050.prop.PoliceStation').length).toBe(0);
    expect(m.objects.filter((o) => o.template === 'u2050.prop.Church').length).toBe(4);
  });

  it('prefers a different template for the second building, places fewer when a map cannot give them, and skips a rescaled prop', () => {
    const m = blank(STARTS4);
    spread(m, 'CivCottage', [650, 800]);
    spread(m, 'CivCottage', [600, 650]);
    spread(m, 'Hospital', [520, 760], { scale: 1.4 });
    const picks = chooseGarrisons(m, { ...field4, perStart: 2 });
    expect(new Set(picks.map((p) => p.prop))).toEqual(new Set(['CivCottage']));
    // two orbits of cottages are 190 apart or more, so both are taken (the second as the same template: nothing else is on offer); a map with one orbit gets one, and says so by returning fewer
    const lone = blank(STARTS4);
    spread(lone, 'CivCottage', [650, 800]);
    expect(chooseGarrisons(lone, { ...field4, perStart: 2 }).length).toBe(4);
    expect(chooseGarrisons(blank(STARTS4), { ...field4, perStart: 2 }).length).toBe(0);
  });

  it('never splits an orbit: a prop whose image is missing is left alone', () => {
    const m = blank(STARTS4);
    spread(m, 'PoliceStation', [650, 800]);
    m.objects.pop();
    expect(chooseGarrisons(m, field).length).toBe(0);
  });
});
