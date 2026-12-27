// Razorback, hero map 13 (docs/plans/maps-vertical.md). Written to `content/maps/core/razorback/` by
//   npm run maps:hero -- razorback
// A 4,800 square, four players. Dry badlands: a sand floor (45), and four ridges (88) running in from the middle of each edge toward a central basin. A ridge is a narrow stem with a broad head that
// runs to the map edge, so the only ways to a neighbour are over it (five ramps: the inner end, each side of the stem, each end of the head) or through the floor gap between the inner ramp and the
// rock butte in front of it. P1 is south-west, then clockwise.
// Four-fold symmetric (`c4`): every shape is listed with its three quarter turns.
import { DecorPlacer, HeroMap, dist, distPoly, garrisonCivic, halfTurn, rngOf, rp } from './kit';
import type { ObjectiveSite, ObjectiveSymmetry, Pt } from './kit';
import { placeObjectives } from './kit';
import { FLOOR, MAIN_HALF, MIDDLE, Relief, SIDE_HALF, along, cliffScenery, climb, gatesOf, groundCover, images, keepOpen, paintRelief, road, writeFolder } from './levels';
import type { Plateau, Ramp } from './levels';

export const SIZE = 4800;
const MID = SIZE / 2;
export const BASE: Pt = [900, 900];
export const START_POSITIONS: Pt[] = images(BASE, 4, SIZE);
const T = (type: string): string => `u2050.terrain.${type}`;
const P = (name: string): string => `u2050.prop.${name}`;

/** A point of the south ridge: `d` from the centre toward the south edge, `side` across it (east positive). */
const onRidge = (d: number, side = 0): Pt => [MID + side, MID - d];
/** The ridge: a stem from its inner end, `STEM_HALF` wide each side, and from `HEAD_IN` a broad head that runs off the map edge, so nobody walks round it. */
export const RIDGE_IN = 900;
export const STEM_HALF = 150;
export const HEAD_IN = 1580;
export const HEAD_HALF = 720;
/** The butte in front of each ridge: its distance from the centre and its radius. */
export const BUTTE_AT = 450;
export const BUTTE_R = 130;
/** Where the stem's side ramps and the head's end ramps leave. */
export const SIDE_AT = 1200;
export const END_AT = 1960;
const STEP = MIDDLE - FLOOR;

/** The south ridge's five ramps: its inner end, one down each side of the stem and one off each end of the head. */
export const INNER: Ramp = { top: onRidge(RIDGE_IN + 170), foot: onRidge(RIDGE_IN - 170), hi: MIDDLE, lo: FLOOR, half: MAIN_HALF };
const across = (d: number, from: number, side: 1 | -1, half: number): Ramp => ({ top: onRidge(d, side * from), foot: onRidge(d, side * (from + 340)), hi: MIDDLE, lo: FLOOR, half });
export const EAST_SIDE = across(SIDE_AT, STEM_HALF - 60, 1, SIDE_HALF);
export const WEST_SIDE = across(SIDE_AT, STEM_HALF - 60, -1, SIDE_HALF);
export const EAST_END = across(END_AT, HEAD_HALF - 170, 1, MAIN_HALF);
export const WEST_END = across(END_AT, HEAD_HALF - 170, -1, MAIN_HALF);
const turn = (p: Pt, k: number): Pt => images(p, 4, SIZE)[k] as Pt;
const turned = (r: Ramp, k: number): Ramp => ({ ...r, top: turn(r.top, k), foot: turn(r.foot, k) });
const SOUTH = [INNER, EAST_SIDE, WEST_SIDE, EAST_END, WEST_END];
export const RAMPS: Ramp[] = [0, 1, 2, 3].flatMap((k) => SOUTH.map((r) => turned(r, k)));

/** The south ridge: stem and head together (the head's far side lies off the map). */
const box = (p: Pt, half: number, from: number, to: number): number => Math.max(Math.abs(p[0] - MID) - half, from - (MID - p[1]), (MID - p[1]) - to);
const ridgeSd = (p: Pt): number => Math.min(box(p, STEM_HALF, RIDGE_IN, HEAD_IN + 60), box(p, HEAD_HALF, HEAD_IN, MID + 600));
export const PLATEAUS: Plateau[] = [0, 1, 2, 3].flatMap((k): Plateau[] => [
  { sd: (p) => ridgeSd(turn(p, (4 - k) % 4)), step: STEP },
  { sd: (p) => dist(p, turn(onRidge(BUTTE_AT), k)) - BUTTE_R, step: STEP },
]);
export const RELIEF = new Relief(PLATEAUS, RAMPS);
export const BUTTES: Pt[] = [0, 1, 2, 3].map((k) => turn(onRidge(BUTTE_AT), k));

// ── supply: two behind each base, one up on each ridge head, one in each diagonal mouth of the basin
export const HOME_DOCKS: Pt[] = [[520, 800], [800, 520]];
export const HEAD_DOCK: Pt = [MID - 220, 200];
export const BASIN_DOCK: Pt = [1930, 1930];

// ── lanes: centre from the opposite base through the basin; flank from P2 through the gap under the south ridge; backdoor from P4 over the west ridge by its side ramps
const WEST_RIDGE_NORTH = turned(EAST_SIDE, 1); // the west ridge is the south one turned a quarter: its ramp to the north
const WEST_RIDGE_SOUTH = turned(WEST_SIDE, 1);
const GAP_Y = MID - (RIDGE_IN - 170 - 75);
const GAP_WAY: Pt[] = [[MID + 420, GAP_Y], [MID, GAP_Y], [MID - 420, GAP_Y]];
const HOME: Pt = [BASE[0] + 230, BASE[1] + 230];
const CENTRE_WAY: Pt[] = [[3600, 3600], [2950, 2950], [MID, MID], [1850, 1850], HOME];
const FLANK_WAY: Pt[] = [[3600, 1350], ...GAP_WAY, [1600, 1500], HOME];
const BACK_WAY: Pt[] = [[SIDE_AT, 3600], ...climb(WEST_RIDGE_NORTH).reverse(), ...climb(WEST_RIDGE_SOUTH), [SIDE_AT, 1300], HOME];

const QUARTER: ObjectiveSymmetry = { fold: 4, image: turn };
/** A solar tower behind the road on the west and east ridge heads: taking a ridge pays. */
const SITES: ObjectiveSite[] = [{ role: 'solar', at: turn(onRidge(2230), 1) }];
const FARMS: Pt[] = [[1500, 1350]];

export function buildRazorback(): HeroMap {
  const m = new HeroMap({
    id: 'u2050.razorback', title: 'Razorback', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.arid', size: SIZE, border: 30, base: FLOOR, seed: 1313,
    description: 'Dry badlands cut by four long rock ridges that run in toward a central basin. Each ridge top is high ground with a road of its own and five ramps; go through the narrow gap under a ridge, or take the ridge and come down behind the defence.',
    textures: ['DesertSand', 'Clay', 'DesertRock', 'Rock', 'Gravel', 'Dirt', 'Path', 'Sand'].map((t) => ({ type: T(t), tilesAcross: 4 })),
  });
  RELIEF.apply(m, 4);
  // nobody stands on a butte
  m.forCells((k, x, y) => { if (BUTTES.some((c) => dist([x, y], c) < BUTTE_R)) m.block[k] = 1; });

  // roads: up each ridge's inner end to its head, across the head and down both ends, the way across by the stem's side ramps, and the base's way to the basin and to the gap
  road(m, 'Asphalt', [...climb(INNER).reverse(), onRidge(END_AT)], 4);
  road(m, 'Asphalt', [...climb(EAST_END).reverse(), onRidge(END_AT), ...climb(WEST_END)], 4);
  road(m, 'Asphalt', [...climb(WEST_RIDGE_NORTH).reverse(), ...climb(WEST_RIDGE_SOUTH)], 4);
  road(m, 'Gravel', [BASE, [1600, 1600], [1930, 2060], [MID, MID]], 4);
  road(m, 'Gravel', [BASE, [1600, 1500], ...[...GAP_WAY].reverse(), [MID + 800, 1500]], 4);
  for (const d of [...HOME_DOCKS, HEAD_DOCK, BASIN_DOCK]) for (const q of images(d, 4, SIZE)) { m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: rp(q), z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(q, 50); }
  START_POSITIONS.forEach((s) => m.players.push({ start: s, team: null }));
  for (let t = 0; t < 4; t++) for (const [role, way] of [['center', CENTRE_WAY], ['flank', FLANK_WAY], ['backdoor', BACK_WAY]] as const) m.lanes.push({ role, target: t + 1, points: way.map((q) => rp(turn(q, t))) });

  placeObjectives(m, { sym: halfTurn(SIZE), starts: START_POSITIONS }, SITES);
  paint(m);
  dress(m);
  garrisonCivic(m, { sym: QUARTER, starts: START_POSITIONS, perStart: 1 });
  return m;
}

const TEX = { sand: 0, clay: 1, face: 2, rock: 3, gravel: 4, dirt: 5, path: 6, pale: 7 };

/** The floor pale sand, the ramps clay, the faces and the ridge tops dark rock with a pale worn strip along each rim. */
function paint(m: HeroMap): void {
  paintRelief(m, RELIEF, { levels: [{ main: TEX.sand, patch: TEX.pale, rim: null }, { main: TEX.rock, patch: TEX.rock, rim: TEX.gravel }], cliff: TEX.face, ramp: TEX.clay }, 4);
  m.forSamples((k, x, y) => {
    if (BUTTES.some((c) => dist([x, y], c) < BUTTE_R - 26)) m.paint[k] = TEX.rock;
    const base = Math.min(...START_POSITIONS.map((s) => dist([x, y], s)));
    if (base < 180) m.paint[k] = base < 100 ? TEX.dirt : TEX.path;
  });
}

function dress(m: HeroMap): void {
  keepOpen(m, RELIEF, START_POSITIONS, 330);
  const four = (p: Pt, template: string, angle: number, o: { r: number; rc?: number; gap?: number }): void => {
    const n = m.objects.length;
    for (let k = 0; k < 4; k++) if (!m.place(template, turn(p, k), { ...o, angle: angle - (k * Math.PI) / 2 })) { m.objects.length = n; return; }
  };
  for (const f of FARMS) {
    four([f[0] - 55, f[1]], P('CivCottage'), 0, { r: 22, rc: 22, gap: 4 });
    four([f[0] + 40, f[1] + 40], P('CivShop'), 0, { r: 28, rc: 24, gap: 4 });
    four([f[0] + 40, f[1] - 60], P('CivHouse'), 0, { r: 24, rc: 22, gap: 4 });
  }

  const dp = new DecorPlacer(m, { minHeight: FLOOR - 2, turn });
  const ways = m.lanes.map((l) => l.points as Pt[]);
  dp.clear('ramp', (p, r) => RELIEF.onRamp(p, 22 + r));
  dp.clear('lane', (p, r) => ways.some((l) => distPoly(p, l) < 16 + r));
  dp.clear('yard', (p) => START_POSITIONS.some((s) => dist(p, s) < 230));
  cliffScenery(m, RELIEF, dp, 4, 40000);
  const rng = rngOf(61);
  for (let k = 0; k < 30; k++) { const a = rng() * 6.28; const r = 240 + rng() * 130; dp.quad(rng() < 0.5 ? 'Crate' : rng() < 0.6 ? 'Barrel' : 'Tyre', [BASE[0] + Math.cos(a) * r, BASE[1] + Math.sin(a) * r], rng() * 6.28); }
  groundCover(m, RELIEF, dp, 4, { tries: 6000, templates: ['BushDry', 'BushDry', 'Scree'], seed: 62, threshold: 0.2, where: (p) => m.heightAt(p[0], p[1]) < FLOOR + 8 });
}

export function writeRazorback(outDir: string): { objects: number; folder: string } {
  return writeFolder(buildRazorback(), outDir);
}

/** The ramps beside P1: up the south ridge and the west one. */
export const mouthGates = (): ReturnType<typeof gatesOf> => gatesOf([WEST_SIDE, WEST_RIDGE_SOUTH, WEST_END]);
export const GAP_POINT: Pt = [MID, GAP_Y];
export const RIDGE_POINT: Pt = along(INNER, -0.6);

const spot = (p: Pt): [number, number] => [Math.round(p[0]), Math.round(p[1])];
export const SPOTS = [
  { id: 'zoomed-out', at: [MID, MID], zoom: 'max' },
  { id: 'south-ridge', at: spot(onRidge(1500)), zoom: 'max' },
  { id: 'west-ridge', at: spot(turn(onRidge(1500), 1)), zoom: 'max' },
  { id: 'p1-base', at: spot(BASE), zoom: 620 },
  { id: 'gap', at: spot([MID, GAP_Y]), zoom: 1100 },
] as const;
