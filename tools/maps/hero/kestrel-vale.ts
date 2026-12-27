// Kestrel Vale, hero map 12 (docs/plans/maps-vertical.md). Written to `content/maps/core/kestrel-vale/` by
//   npm run maps:hero -- kestrel-vale
// A 4,800 square, four players, made for 2 against 2 (free for all plays too). A valley floor (45) with a shallow river runs east to west between two shoulders (88); P1 and P2 hold the south
// shoulder, P3 and P4 the north one. Three ramps climb each side, none facing a ramp across the valley or one of the river's three crossings. The home docks on a shoulder are safe and few; the
// money is on the floor, under both rims. Point-symmetric (`c2`): the north side is the half turn of the south, so the two teams get the same ground.
import { DecorPlacer, HeroMap, add, dist, distPoly, garrisonCivic, halfTurn, unit, noise2, placeObjectives, rngOf, rp, smooth, mix } from './kit';
import type { ObjectiveSite, Pt } from './kit';
import { FLOOR, MAIN_HALF, MIDDLE, Relief, TOP, along, cliffScenery, climb, gatesOf, groundCover, keepOpen, paintRelief, road, writeFolder } from './levels';
import type { Plateau, Ramp } from './levels';

export const SIZE = 4800;
const MID = SIZE / 2;
export const START_POSITIONS: Pt[] = [[900, 750], [3900, 750], [900, 4050], [3900, 4050]];
const sym = (p: Pt): Pt => [SIZE - p[0], SIZE - p[1]];
const T = (type: string): string => `u2050.terrain.${type}`;
const P = (name: string): string => `u2050.prop.${name}`;

/** The south rim's line: a gentle wave round y = 1650. The north rim is its half turn. */
export const rimS = (x: number): number => 1650 + 70 * Math.sin(x / 520) + 35 * Math.sin(x / 230 + 1);
export const rimN = (x: number): number => SIZE - rimS(SIZE - x);
const RUN = 170;
const southRamp = (x: number): Ramp => ({ top: [x, rimS(x) - RUN], foot: [x, rimS(x) + RUN], hi: MIDDLE, lo: FLOOR, half: MAIN_HALF });
const image = (r: Ramp): Ramp => ({ ...r, top: sym(r.top), foot: sym(r.foot) });
export const SOUTH_RAMPS = [650, 2000, 3900].map(southRamp);
export const RAMPS: Ramp[] = [...SOUTH_RAMPS, ...SOUTH_RAMPS.map(image)];
const [RW, RM, RE] = SOUTH_RAMPS as [Ramp, Ramp, Ramp];
const [IW, IM, IE] = SOUTH_RAMPS.map(image) as [Ramp, Ramp, Ramp]; // IW stands in the north east, IE in the north west

/** A rock knob at the back of each shoulder, between the two allies: nobody stands on it. */
export const KNOB: Pt = [MID, 650];
const KNOB_R = 160;
export const PLATEAUS: Plateau[] = [
  { sd: (p) => p[1] - rimS(p[0]), step: MIDDLE - FLOOR },
  { sd: (p) => rimN(p[0]) - p[1], step: MIDDLE - FLOOR },
  ...[KNOB, sym(KNOB)].map((c): Plateau => ({ sd: (p) => dist(p, c) - KNOB_R, step: TOP - MIDDLE })),
];

// ── the river: a bend through the middle of the floor (its own half turn), carved below the water, left dry at three crossings
export const riverY = (x: number): number => MID + 120 * Math.sin((x - MID) / 640) + 65 * Math.sin((x - MID) / 235);
export const CROSSINGS = [1350, MID, SIZE - 1350];
const WATER = 41;
const BED = 33;
const riverAt = (p: Pt): number => {
  // the banks wander (the same noise at the point and its half-turn image)
  const wander = 22 * (noise2(71, p[0], p[1], 150) + noise2(71, SIZE - p[0], SIZE - p[1], 150));
  const d = Math.abs(p[1] - riverY(p[0])) + wander;
  const ford = Math.min(...CROSSINGS.map((x) => Math.abs(p[0] - x)));
  return (1 - smooth(70, 150, d)) * smooth(80, 150, ford);
};
export const RELIEF = new Relief(PLATEAUS, RAMPS, (p, h) => mix(h, BED, riverAt(p)));

// ── supply: two behind each base (safe and few), and three rich pairs on the floor under each rim
export const HOME_DOCKS: Pt[] = [[650, 450], [1180, 430], [3620, 430], [4150, 450]];
export const FLOOR_DOCKS: Pt[] = [[1080, 2060], [1750, 2020], [3050, 2000], [4350, 2100]];

/** From a ramp's head to a crossing and up the other side: the roads and the lanes use the same three ways. `north` is the image ramp the way leaves by. */
const WAYS: { south: Ramp; north: Ramp; x: number }[] = [{ south: RW, north: IE, x: CROSSINGS[0] as number }, { south: RM, north: IM, x: MID }, { south: RE, north: IW, x: CROSSINGS[2] as number }];
/** Across the river at a crossing: square to the floor, south to north. */
const ford = (x: number): Pt[] => [[x, riverY(x) - 230], [x, riverY(x)], [x, riverY(x) + 230]];
/** South ramp foot to north ramp foot. */
const across = (w: { south: Ramp; north: Ramp; x: number }): Pt[] => [along(w.south, 1.2), ...ford(w.x), along(w.north, 1.2)];

/**
 * The shoulder road from a base to where a ramp's road begins. It stops at that point and is asphalt like the rest: a second road laid over the lead-in, or a gravel one running straight into the
 * asphalt's end, draws as a ribbon flung across the map.
 */
const toHead = (start: Pt, r: Ramp): Pt[] => [start, climb(r)[0] as Pt];

/** The AI's lanes to each target, far end first: centre over the middle crossing, flank and backdoor over the end ones. */
function lanes(): { role: 'center' | 'flank' | 'backdoor'; target: number; points: Pt[] }[] {
  const [west, mid, east] = WAYS as [typeof WAYS[number], typeof WAYS[number], typeof WAYS[number]];
  // down the north ramp, over the river, up the south ramp, to a short way out of P1's or P2's yard (`climb` runs head to foot)
  // a way up at the far end of the shoulder runs along the rim side of the war factory before it turns in to the base
  const south = (w: typeof west, start: Pt): Pt[] => {
    const head = along(w.south, -0.4);
    const far = Math.abs(head[0] - start[0]) > MID;
    const shoulder: Pt[] = far ? [[start[0] < MID ? MID + 650 : MID - 650, 1340], [start[0] < MID ? MID - 650 : MID + 650, 1340]] : [];
    return [...climb(w.north), ...ford(w.x).reverse(), ...climb(w.south).reverse(), ...shoulder, add(start, unit(start, shoulder[shoulder.length - 1] ?? head), 320)];
  };
  const out: { role: 'center' | 'flank' | 'backdoor'; target: number; points: Pt[] }[] = [];
  for (const [target, mirrored, order] of [[1, 4, [mid, west, east]], [2, 3, [mid, east, west]]] as [number, number, typeof WAYS][]) {
    const start = START_POSITIONS[target - 1] as Pt;
    (['center', 'flank', 'backdoor'] as const).forEach((role, i) => {
      const points = south(order[i] as typeof west, start);
      out.push({ role, target, points: points.map(rp) });
      out.push({ role, target: mirrored, points: points.map((q) => rp(sym(q))) });
    });
  }
  return out.sort((a, b) => a.target - b.target);
}

// ── the capturable structures, on the line midway between the two allies: a war factory on each shoulder, a solar tower at each back edge
const SITES: ObjectiveSite[] = [{ role: 'factory', at: [MID, 1070] }, { role: 'solar', at: [MID, 180] }];
/** Farmsteads (garrison candidates) on each shoulder. */
const FARMS: Pt[] = [[1750, 1150], [3050, 1150]];

export function buildKestrelVale(): HeroMap {
  const m = new HeroMap({
    id: 'u2050.kestrel-vale', title: 'Kestrel Vale', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.temperate', season: 'winter', size: SIZE, border: 30, base: FLOOR, seed: 1312,
    description: '2 against 2 across a river valley (free for all plays too). Each side holds a high shoulder with three ramps down to the floor, where the river has three crossings and the rich supply docks lie under both rims.',
    textures: ['Grass', 'Meadow', 'Stubble', 'Loam', 'Path', 'Gravel', 'Cliff', 'Dirt', 'Rock', 'Sand'].map((t) => ({ type: T(t), tilesAcross: 4 })),
  });
  RELIEF.apply(m, 2);
  m.forCells((k, x, y) => { if (Math.min(dist([x, y], KNOB), dist([x, y], sym(KNOB))) < KNOB_R) m.block[k] = 1; });
  m.traceWater(WATER, { centerline: Array.from({ length: 27 }, (_, i): Pt => { const x = -300 + i * 207.6923; return [x, riverY(x)]; }), width: 200 });

  // roads: from each base along the shoulder to its three ramps, down, over the river and up the other side
  for (const w of WAYS) road(m, 'Asphalt', [...climb(w.south), ...ford(w.x), ...climb(w.north).reverse()], 2);
  for (const [start, ramps] of [[START_POSITIONS[0] as Pt, [RW, RM]], [START_POSITIONS[1] as Pt, [RE, RM]]] as [Pt, Ramp[]][]) for (const r of ramps) road(m, 'Asphalt', toHead(start, r), 2);
  for (const d of [...HOME_DOCKS, ...FLOOR_DOCKS]) for (const q of [d, sym(d)]) { m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: rp(q), z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(q, 50); }
  START_POSITIONS.forEach((s, i) => m.players.push({ start: s, team: i < 2 ? 1 : 2 }));
  m.lanes.push(...lanes());

  placeObjectives(m, { sym: halfTurn(SIZE), starts: START_POSITIONS }, SITES);
  paint(m);
  dress(m);
  garrisonCivic(m, { sym: halfTurn(SIZE), starts: START_POSITIONS, perStart: 1 });
  return m;
}

const TEX = { grass: 0, meadow: 1, stubble: 2, loam: 3, path: 4, gravel: 5, cliff: 6, dirt: 7, rock: 8, sand: 9 };

/** The floor dark meadow, the shoulders straw-pale, the knobs rock; a worn strip along every rim; sand banks to the river. */
function paint(m: HeroMap): void {
  paintRelief(m, RELIEF, { levels: [{ main: TEX.grass, patch: TEX.meadow, rim: null }, { main: TEX.stubble, patch: TEX.loam, rim: TEX.path }, { main: TEX.rock, patch: TEX.rock, rim: null }], cliff: TEX.cliff, ramp: TEX.dirt }, 2);
  m.forSamples((k, x, y) => {
    const at = [[x, y], sym([x, y])] as Pt[];
    if ((m.height[k] as number) < FLOOR - 1) m.paint[k] = TEX.sand;
    const base = Math.min(...at.flatMap((q) => [dist(q, START_POSITIONS[0] as Pt), dist(q, START_POSITIONS[1] as Pt)]));
    if (base < 180) m.paint[k] = base < 100 ? TEX.dirt : TEX.path;
  });
}

function dress(m: HeroMap): void {
  keepOpen(m, RELIEF, START_POSITIONS, 330);
  m.keepClear('river', (p, r) => Math.abs(p[1] - riverY(p[0])) < 170 + r);
  const both = (p: Pt, template: string, angle: number, o: { r: number; rc?: number; gap?: number }): void => {
    const n = m.objects.length;
    if (!m.place(template, p, { ...o, angle }) || !m.place(template, sym(p), { ...o, angle: angle + Math.PI })) m.objects.length = n;
  };
  const rng = rngOf(1313);
  for (const f of FARMS) {
    both([f[0] - 55, f[1]], P('Farmhouse'), 0, { r: 24, rc: 24, gap: 4 });
    both([f[0] + 45, f[1] + 35], P('Barn'), Math.PI / 2, { r: 28, rc: 26, gap: 4 });
    both([f[0] + 30, f[1] - 60], P('CivCottage'), 0, { r: 20, rc: 20, gap: 4 });
    for (let k = 0; k < 12; k++) both([f[0] + (rng() - 0.5) * 340, f[1] + (rng() - 0.5) * 300], P(rng() < 0.7 ? 'TreePine' : 'TreeBirch'), rng() * 6.28, { r: 5, gap: 4 });
  }

  const dp = new DecorPlacer(m, { minHeight: FLOOR - 1 });
  const ways = m.lanes.map((l) => l.points as Pt[]);
  dp.clear('ramp', (p, r) => RELIEF.onRamp(p, 22 + r));
  dp.clear('lane', (p, r) => ways.some((l) => distPoly(p, l) < 16 + r));
  dp.clear('yard', (p) => START_POSITIONS.some((s) => dist(p, s) < 230));
  cliffScenery(m, RELIEF, dp, 2, 40000);
  for (let k = 0; k < 50; k++) { const s = START_POSITIONS[k % 2] as Pt; const a = rng() * 6.28; const r = 240 + rng() * 130; dp.pair(rng() < 0.5 ? 'Crate' : rng() < 0.6 ? 'Barrel' : 'Pallet', [s[0] + Math.cos(a) * r, s[1] + Math.sin(a) * r], rng() * 6.28); }
  // pine and rock on the shoulders, willows and bushes along the river, clumps on the meadow
  groundCover(m, RELIEF, dp, 2, { tries: 5000, templates: ['TreePine', 'TreePine', 'TreePine', 'Scree'], seed: 51, threshold: 0.2, where: (p) => Math.abs(m.heightAt(p[0], p[1]) - MIDDLE) < 8 });
  groundCover(m, RELIEF, dp, 2, { tries: 3600, templates: ['BushLow', 'BushTall', 'TreeBirch'], seed: 52, threshold: 0.25, where: (p) => m.heightAt(p[0], p[1]) < FLOOR + 8 });
  const river = rngOf(53);
  for (let k = 0; k < 700; k++) { const x = river() * SIZE; const side = river() < 0.5 ? -1 : 1; const p: Pt = [x, riverY(x) + side * (150 + river() * 90)]; const angle = river() * 6.28; if (CROSSINGS.every((c) => Math.abs(x - c) > 200) && noise2(54, p[0], p[1], 180) > 0) dp.pair(river() < 0.7 ? 'BushLow' : 'BushTall', p, angle); }
}

export function writeKestrelVale(outDir: string): { objects: number; folder: string } {
  return writeFolder(buildKestrelVale(), outDir);
}

/** The ramps off the south shoulder, P1's and P2's ways down. */
export const mouthGates = (): ReturnType<typeof gatesOf> => gatesOf(SOUTH_RAMPS);

const spot = (p: Pt): [number, number] => [Math.round(p[0]), Math.round(p[1])];
export const SPOTS = [
  { id: 'zoomed-out', at: [MID, MID], zoom: 'max' },
  { id: 'south-rim', at: spot([2000, rimS(2000)]), zoom: 'max' },
  { id: 'north-rim', at: spot(sym([2000, rimS(2000)])), zoom: 'max' },
  { id: 'p1-base', at: spot(START_POSITIONS[0] as Pt), zoom: 620 },
  { id: 'ramp-and-river', at: spot([RM.foot[0], MID - 300]), zoom: 1100 },
] as const;
