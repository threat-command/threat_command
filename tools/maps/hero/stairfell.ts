// Stairfell, hero map 11 and the first vertical one (docs/plans/maps-vertical.md). Written to `content/maps/core/stairfell/` by
//   npm run maps:hero -- stairfell
// A 3,600 square, two players. Each base is on a top shelf (130) in a corner (P1 south-east, P2 north-west). Two ramps lead down to a middle terrace (88) and two more from there to the floor (45);
// a table hill (88) stands alone in the middle of the floor with two ramps, to the south-west and north-east. Point-symmetric (`c2`): every shape is listed with its half-turn image.
import { DecorPlacer, HeroMap, garrisonCivic, halfTurn, dist, distPoly, noise2, lerpPt, placeObjectives, rngOf, rp } from './kit';
import type { ObjectiveSite, Pt } from './kit';
import { FLOOR, MAIN_HALF, MIDDLE, TOP, Relief, ascend, cliffScenery, climb, gatesOf, groundCover, keepOpen, paintRelief, road, writeFolder } from './levels';
import type { Plateau, Ramp } from './levels';

export const SIZE = 3600;
export const BASE: Pt = [3000, 600];
export const START_POSITIONS: Pt[] = [BASE, [600, 3000]];
export const CENTRE: Pt = [1800, 1800];
/** The radius of a top shelf and of the terrace under it, each measured from its own corner of the map, and of the table hill. */
export const SHELF_R = 1250;
export const TERRACE_R = 1950;
export const HILL_R = 330;
/** Half a ramp's length along its axis: a 43 climb over 340 is a grade of 0.126. */
const RUN = 170;

const sym = (p: Pt): Pt => [SIZE - p[0], SIZE - p[1]];
const T = (type: string): string => `u2050.terrain.${type}`;
const P = (name: string): string => `u2050.prop.${name}`;
/** A point `r` from P1's corner (south-east) at `deg` from the south edge (0: due west of the corner, 90: due north). */
export const polar = (r: number, deg: number): Pt => [SIZE - r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];

const spoke = (rim: number, deg: number, hi: number, lo: number): Ramp => ({ top: polar(rim - RUN, deg), foot: polar(rim + RUN, deg), hi, lo, half: MAIN_HALF });
const image = (r: Ramp): Ramp => ({ ...r, top: sym(r.top), foot: sym(r.foot) });
const D = Math.SQRT1_2;
/** P1's ramps: shelf to terrace near the two map edges, terrace to floor further in, so a climb is never one straight shot. */
export const SHELF_SOUTH = spoke(SHELF_R, 14, TOP, MIDDLE);
export const SHELF_NORTH = spoke(SHELF_R, 76, TOP, MIDDLE);
export const TERRACE_SOUTH = spoke(TERRACE_R, 32, MIDDLE, FLOOR);
export const TERRACE_NORTH = spoke(TERRACE_R, 58, MIDDLE, FLOOR);
export const HILL_SW: Ramp = { top: [CENTRE[0] - 160 * D, CENTRE[1] - 160 * D], foot: [CENTRE[0] - 500 * D, CENTRE[1] - 500 * D], hi: MIDDLE, lo: FLOOR, half: MAIN_HALF };
export const HILL_NE = image(HILL_SW);
const P1_RAMPS = [SHELF_SOUTH, SHELF_NORTH, TERRACE_SOUTH, TERRACE_NORTH];
export const RAMPS: Ramp[] = [...P1_RAMPS, ...P1_RAMPS.map(image), HILL_SW, HILL_NE];

const corner = (c: Pt, r: number, step: number): Plateau => ({ sd: (p) => dist(p, c) - r, step });
const C1: Pt = [SIZE, 0];
export const PLATEAUS: Plateau[] = [
  ...[C1, sym(C1)].flatMap((c) => [corner(c, SHELF_R, TOP - MIDDLE), corner(c, TERRACE_R, MIDDLE - FLOOR)]),
  corner(CENTRE, HILL_R, MIDDLE - FLOOR),
];
export const RELIEF = new Relief(PLATEAUS, RAMPS);

// ── supply: two behind each base, one on each terrace, two on the table hill either side of its cannon, one out on each floor corner
export const HOME_DOCKS: Pt[] = [[3400, 640], [2960, 200]];
export const TERRACE_DOCK: Pt = polar(1600, 45);
export const HILL_DOCK: Pt = [CENTRE[0] - 150, CENTRE[1] + 150];
export const FLOOR_DOCK: Pt = [720, 450];

// ── roads and lanes: the north way (down the north ramps, over the hill) and the south way; each is one half, its image the other
const NORTH_DOWN: Pt[] = [...climb(SHELF_NORTH), ...climb(TERRACE_NORTH)];
const SOUTH_DOWN: Pt[] = [...climb(SHELF_SOUTH), ...climb(TERRACE_SOUTH)];
/** The road over the hill splits round the cannon: one side and its image make the loop. */
const ROUND_CANNON: Pt = [CENTRE[0] - 85, CENTRE[1] + 85];
// both stop at the hill ramp's head, so the loop's two sides and the climb meet at one point; a lead-in past it lays roads over each other and draws as broken squares
const NORTH_ROAD: Pt[] = [BASE, ...NORTH_DOWN, ...ascend(HILL_NE, 60).slice(0, 3), ROUND_CANNON, HILL_SW.top];
const SOUTH_ROAD: Pt[] = [BASE, ...SOUTH_DOWN, ...ascend(HILL_SW, 60).slice(0, 3)];

/** The AI's lanes to P1, far end first. Centre over the table hill; flank and backdoor by the floor past its north-east and south-west feet. */
function lanesToP1(): [string, Pt[]][] {
    // home ends a short way out of the yard, toward the ramp it came up
  const home = (pts: Pt[]): Pt[] => { const up = [...pts].reverse(); const last = up[up.length - 1] as Pt; return [...up, lerpPt(BASE, last, 0.45)]; };
  const away = (pts: Pt[]): Pt[] => pts.map(sym);
  return [
    ['center', [...away(NORTH_DOWN), ...ascend(HILL_SW, 60), sym(ROUND_CANNON), ...climb(HILL_NE, 60), ...home(NORTH_DOWN)]],
    ['flank', [...away(SOUTH_DOWN), ascend(HILL_NE, 90)[0] as Pt, ...home(NORTH_DOWN)]],
    ['backdoor', [...away(NORTH_DOWN), ascend(HILL_SW, 90)[0] as Pt, ...home(SOUTH_DOWN)]],
  ];
}

// ── the capturable structures: the cannon on the table hill; the drone tower, the war factory and a solar tower out on each floor corner
const CANNON: ObjectiveSite[] = [{ role: 'cannon', at: CENTRE }];
const PAIRS: ObjectiveSite[] = [{ role: 'droneTower', at: [1200, 1150] }, { role: 'factory', at: [880, 1480] }, { role: 'solar', at: [260, 260] }];
/** The farmsteads (garrison candidates): two on each terrace and one on the floor. */
const FARMS: Pt[] = [polar(1600, 5), polar(1600, 85), [1420, 560]];

export function buildStairfell(): HeroMap {
  const m = new HeroMap({
    id: 'u2050.stairfell', title: 'Stairfell', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.temperate', season: 'autumn', size: SIZE, border: 30, base: FLOOR, seed: 1301,
    description: 'Green uplands cut into three great steps. Each base holds a high shelf in its corner; two ramps lead down to a middle terrace and two more to the valley floor, where a lone table hill with a cannon stands between the players.',
    textures: ['Grass', 'Meadow', 'Stubble', 'Loam', 'Gravel', 'Path', 'Cliff', 'Dirt', 'Rock', 'Cobble'].map((t) => ({ type: T(t), tilesAcross: 4 })),
  });
  RELIEF.apply(m, 2);

  road(m, 'Asphalt', NORTH_ROAD, 2);
  road(m, 'Asphalt', SOUTH_ROAD, 2);
  for (const d of [...HOME_DOCKS, TERRACE_DOCK, HILL_DOCK, FLOOR_DOCK]) for (const q of [d, sym(d)]) { m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: rp(q), z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(q, 50); }
  START_POSITIONS.forEach((s) => m.players.push({ start: s, team: null }));
  for (const [role, pts] of lanesToP1()) {
    m.lanes.push({ role: role as 'center' | 'flank' | 'backdoor', target: 1, points: pts.map(rp) });
    m.lanes.push({ role: role as 'center' | 'flank' | 'backdoor', target: 2, points: pts.map((q) => rp(sym(q))) });
  }

  const field = { sym: halfTurn(SIZE), starts: START_POSITIONS };
  placeObjectives(m, { ...field, sym: { fold: 1, image: (p) => p } }, CANNON);
  placeObjectives(m, field, PAIRS);

  paint(m);
  dress(m);
  garrisonCivic(m, { sym: halfTurn(SIZE), starts: START_POSITIONS, perStart: 2 });
  return m;
}

const TEX = { grass: 0, meadow: 1, stubble: 2, loam: 3, gravel: 4, path: 5, cliff: 6, dirt: 7, rock: 8, cobble: 9 };

/** Floor green, terrace straw, shelf pale: one brightness per level. Faces dark, a pale worn strip along the terrace and hill rims. */
function paint(m: HeroMap): void {
  paintRelief(m, RELIEF, { levels: [{ main: TEX.grass, patch: TEX.meadow, rim: null }, { main: TEX.stubble, patch: TEX.loam, rim: TEX.gravel }, { main: TEX.gravel, patch: TEX.cobble, rim: null }], cliff: TEX.cliff, ramp: TEX.dirt }, 2);
  // trodden ground round each base and under each dock
  m.forSamples((k, x, y) => {
    const at = [[x, y], sym([x, y])] as Pt[];
    const base = Math.min(...at.map((q) => dist(q, BASE)));
    if (base < 190 + 15 * (noise2(8, x, y, 70) + noise2(8, SIZE - x, SIZE - y, 70))) m.paint[k] = base < 110 ? TEX.dirt : TEX.path;
  });
}

function dress(m: HeroMap): void {
  keepOpen(m, RELIEF, START_POSITIONS, 330);
  const both = (p: Pt, template: string, angle: number, o: { r: number; rc?: number; gap?: number; blocking?: boolean }): void => {
    const n = m.objects.length;
    if (!m.place(template, p, { ...o, angle }) || !m.place(template, sym(p), { ...o, angle: angle + Math.PI })) m.objects.length = n;
  };
  const rng = rngOf(1302);
  for (const f of FARMS) {
    both([f[0] - 55, f[1]], P('Farmhouse'), 0, { r: 24, rc: 24, gap: 4 });
    both([f[0] + 45, f[1] + 35], P('Barn'), Math.PI / 2, { r: 28, rc: 26, gap: 4 });
    both([f[0] + 30, f[1] - 55], P('CivCottage'), 0, { r: 20, rc: 20, gap: 4 });
    for (let k = 0; k < 10; k++) both([f[0] + (rng() - 0.5) * 320, f[1] + (rng() - 0.5) * 260], P(rng() < 0.6 ? 'TreeOak' : 'TreeBirch'), rng() * 6.28, { r: 6, gap: 4 });
  }

  const dp = new DecorPlacer(m, { minHeight: FLOOR - 2 });
  const lanes = m.lanes.map((l) => l.points as Pt[]);
  dp.clear('ramp', (p, r) => RELIEF.onRamp(p, 22 + r), { rocksOk: false });
  dp.clear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 16 + r));
  dp.clear('yard', (p) => START_POSITIONS.some((s) => dist(p, s) < 230));
  cliffScenery(m, RELIEF, dp, 2, 26000);
  // behind each base: crates and barrels
  for (let k = 0; k < 30; k++) { const a = rng() * 6.28; const r = 240 + rng() * 130; dp.pair(rng() < 0.5 ? 'Crate' : rng() < 0.6 ? 'Barrel' : 'Pallet', [BASE[0] + Math.cos(a) * r, BASE[1] + Math.sin(a) * r], rng() * 6.28); }
  // woods on the floor, hedged clumps on the terraces, stones on the shelves
  groundCover(m, RELIEF, dp, 2, { tries: 5200, templates: ['TreePine', 'TreePine', 'TreeBirch', 'BushTall'], seed: 41, threshold: 0.22, where: (p) => m.heightAt(p[0], p[1]) < FLOOR + 8 });
  groundCover(m, RELIEF, dp, 2, { tries: 2600, templates: ['BushLow', 'BushTall', 'TreeBirch'], seed: 42, threshold: 0.3, where: (p) => Math.abs(m.heightAt(p[0], p[1]) - MIDDLE) < 8 });
  groundCover(m, RELIEF, dp, 2, { tries: 1400, templates: ['Scree', 'BushLow'], seed: 43, threshold: 0.3, where: (p) => m.heightAt(p[0], p[1]) > TOP - 8 });
}

export function writeStairfell(outDir: string): { objects: number; folder: string } {
  return writeFolder(buildStairfell(), outDir);
}

/** Base 1's two ways off its shelf, and every ramp's mouth. */
export const mouthGates = (): ReturnType<typeof gatesOf> => gatesOf([SHELF_SOUTH, SHELF_NORTH]);

/** The fixed camera spots. */
const spot = (p: Pt): [number, number] => [Math.round(p[0]), Math.round(p[1])];
export const SPOTS = [
  { id: 'zoomed-out', at: spot(CENTRE), zoom: 'max' },
  { id: 'p1-side', at: spot(polar(1500, 45)), zoom: 'max' },
  { id: 'p2-side', at: spot(sym(polar(1500, 45))), zoom: 'max' },
  { id: 'p1-base', at: spot(BASE), zoom: 620 },
  { id: 'north-ramps', at: spot(polar(1600, 67)), zoom: 1100 },
  { id: 'table-hill', at: spot(CENTRE), zoom: 1100 },
] as const;
