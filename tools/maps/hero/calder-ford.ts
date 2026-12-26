// Calder Ford, the first hero map (docs: the map-01 build plan, slice S2, the playable blockout). Written to `content/maps/core/calder-ford/` by
//   npm run maps:hero -- calder-ford
// The layout is the concept's (map-01-concepts/src/layouts.py, concept A): a river runs from the north-west to the south-east, a town on both banks meets at Mill Island in the centre,
// two dry fords on the flanks, bases in the south-west and the north-east. The concept is drawn y-down; everything here is world units, y north, so a concept point (x, y) is `S(x, y)`.
//
// Defensibility (solar.io, 2026-12-05): each base sits in a pocket ringed by a low bluff that ground units cannot cross. The bluff has `MOUTHS_PER_BASE` openings (a single parameter), every
// one within about 120 degrees of the others as seen from the base, so no player has to hold a full 180-degree front. The bluff is real: steep faces (a slope cliff on its own) and every cell of its
// footprint forced impassable, so nothing that looks drivable is blocked and nothing that is blocked looks drivable. Props are dressing on it, never the wall.
//
// Art: existing props only. The grain elevator is a stand-in built from warehouses and an apartment block until its own model lands.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { encodeFolder } from '../../../packages/mapkit/src';
import { signalOffset } from '../../../apps/game/src/render/liveTown';
import { DECOR_LEN, DecorPlacer, HeroMap, CELL, alongPoly, catmull, clamp, dist, distBox, distPoly, distSeg, footOf, hyp, lerpPt, lineOf, mix, mouthSet, noise2, pickTree, pointInPoly, polyLength, rectPts, rngOf, ridgeAt, roadHalf, rotAbout, smooth, toLocal, treeMass, unit, garrisonCivic, halfTurn, moveArmedObjectives, placeObjectives } from './kit';
import type { Pt, RidgeSpec, Tree } from './kit';

/** Openings in each base's bluff: a per-map setting (solar.io, 2026-12-05: "it would depend on the map"; three works best here). Two and four are also designed below; another hero map sets its own number and its own sets. */
export const MOUTHS_PER_BASE = 3;

const SIZE = 3200;
const S = (x: number, y: number): Pt => [x, SIZE - y];
const sym = (p: Pt): Pt => [SIZE - p[0], SIZE - p[1]];
const T = (type: string): string => `u2050.terrain.${type}`;
const P = (name: string): string => `u2050.prop.${name}`;

// ───────────────────────────────────────────────────────────── layout
const BASE: Pt = [720, 720];
const STARTS: Pt[] = [BASE, sym(BASE)];
const C: Pt = [SIZE / 2, SIZE / 2];
const BASE_H = 60;
const WATER_LEVEL = 57.5;
const BED = WATER_LEVEL - 12;
const RIVER_W = 124;

// the river: a point-symmetric S curve from the north-west edge to the south-east edge; it starts and ends 120 beyond the 300 border so the channel and the water run off the map
const halfRiver: Pt[] = [S(-420, 440), S(-80, 560), S(420, 740), S(860, 1080), S(1260, 1360)];
const RIVER_CTRL: Pt[] = [...halfRiver, C, ...[...halfRiver].reverse().map(sym)];
const RIVER: Pt[] = catmull(RIVER_CTRL, 16);

// the river's heading at the centre, and the island's frame: a along the river, b across it toward the north-east bank
const A_ANG = Math.atan2(-500, 700);
const A: Pt = [Math.cos(A_ANG), Math.sin(A_ANG)];
const B: Pt = [-A[1], A[0]];
const onB = (k: number): Pt => [C[0] + B[0] * k, C[1] + B[1] * k];
const POOL = { rx: 330, ry: 215 };
const ISLE = { rx: 235, ry: 122 };
// the two town bridges: 200 long (two abutments and three segments), each from the bank to the island's dry ground
const BRIDGE_OUT = 285;
const BRIDGE_IN = 85;

// fords: gravel bars across the river on the flanks (concept: a bar 110 along the river by 190 across)
const FORD_AT: Pt[] = [S(430, 748), sym(S(430, 748))];

// docks
const DOCKS_P1: Pt[] = [S(420, 2800), S(800, 2930), S(300, 1690)];
const DOCKS_FORD: Pt[] = [S(560, 560)];
const DOCKS_ISLAND: Pt[] = [add(C, A, -175), add(C, A, 175)];
function add(p: Pt, v: Pt, k: number): Pt { return [p[0] + v[0] * k, p[1] + v[1] * k]; }

// the bluff of base 1 (the image is base 2's): an arc round the base at bearing-dependent radius, open at the mouths
interface Mouth { bearing: number; radius: number; clear: number }
const MOUTH_SETS: Record<number, Mouth[]> = {
  2: [{ bearing: 78, radius: 610, clear: 170 }, { bearing: -6, radius: 640, clear: 150 }],
  3: [{ bearing: 104, radius: 640, clear: 140 }, { bearing: 45, radius: 575, clear: 160 }, { bearing: -13, radius: 650, clear: 140 }],
  4: [{ bearing: 112, radius: 640, clear: 130 }, { bearing: 70, radius: 600, clear: 130 }, { bearing: 28, radius: 580, clear: 130 }, { bearing: -14, radius: 650, clear: 130 }],
};
const MOUTHS = mouthSet(MOUTH_SETS, MOUTHS_PER_BASE, 'calder-ford') as Mouth[];
const CREST = 14; // half width of the flat top
const FACE = 38; // width of each steep side
const BLUFF_H = 46; // a bluff face about 46 units tall reads from the play camera as a wall, 31 read as a mound
const CAP = CREST + FACE; // the footprint's half width: the round end of a ridge

const deg = (d: number): number => (d * Math.PI) / 180;
const polar = (bearing: number, r: number): Pt => [BASE[0] + r * Math.cos(deg(bearing)), BASE[1] + r * Math.sin(deg(bearing))];
/** Bluff radius at a bearing: anchored at the mouths, wobbling a little between them, so the line is a hill and not a compass circle. */
function bluffRadius(bearing: number): number {
  const anchors = [{ b: 180, r: 600 }, ...MOUTHS.map((m) => ({ b: m.bearing, r: m.radius })), { b: -95, r: 610 }].sort((x, y) => y.b - x.b);
  let r = (anchors[0] as { r: number }).r;
  for (let i = 0; i + 1 < anchors.length; i++) {
    const a = anchors[i] as { b: number; r: number }; const c = anchors[i + 1] as { b: number; r: number };
    if (bearing <= a.b && bearing >= c.b) r = mix(a.r, c.r, smooth(0, 1, (a.b - bearing) / (a.b - c.b)));
  }
  return r + 22 * Math.sin(deg(bearing) * 6 + 0.7) + 14 * Math.sin(deg(bearing) * 11 + 2);
}
/** Half the angle a mouth's gap spans, so the clear opening between the two round ends is `clear` wide. */
const gapHalf = (m: Mouth): number => ((m.clear + 2 * CAP) / 2 / m.radius) * (180 / Math.PI);
function bluffSegments(): Pt[][] {
  const ms = [...MOUTHS].sort((a, b) => b.bearing - a.bearing);
  const spans: [number, number][] = [];
  let from = 178;
  for (const m of ms) { spans.push([from, m.bearing + gapHalf(m)]); from = m.bearing - gapHalf(m); }
  spans.push([from, -92]);
  return spans.map(([a, b]) => {
    const pts: Pt[] = []; const n = Math.max(2, Math.ceil(Math.abs(a - b) / 4));
    for (let i = 0; i <= n; i++) { const th = mix(a, b, i / n); pts.push(polar(th, bluffRadius(th))); }
    // the two end runs reach out through the map edge into the border, so the bluff closes the back of the pocket
    if (a === 178) pts.unshift([-120, BASE[1] + 60]);
    if (b === -92) pts.push([BASE[0] - 40, -120]);
    return pts;
  });
}
const bluff1 = bluffSegments();
const RIDGE: RidgeSpec = { segments: [...bluff1, ...bluff1.map((s) => s.map(sym))].map((pts) => ({ pts, height: BLUFF_H })), crest: CREST, face: FACE };
const mouthCentres = (): Pt[] => MOUTHS.map((m) => polar(m.bearing, m.radius));

// bridges and roads of the town
const BRIDGES: { from: Pt; to: Pt }[] = [{ from: onB(-BRIDGE_OUT), to: onB(-BRIDGE_IN) }, { from: onB(BRIDGE_OUT), to: onB(BRIDGE_IN) }];
const byBearing = [...MOUTHS].sort((a, b) => b.bearing - a.bearing);
const mouthPt = (m: Mouth): Pt => polar(m.bearing, m.radius);
/** The roles of the openings, by where they face: the north mouth takes the west road and the flank lane, the east mouth the south road and the backdoor lane, the middle one Main Street. */
const MOUTH_N = mouthPt(byBearing[0] as Mouth);
const MOUTH_E = mouthPt(byBearing[byBearing.length - 1] as Mouth);
const NE_MOUTH = mouthPt(byBearing.length > 2 ? byBearing.slice(1, -1).reduce((a, b) => (Math.abs(b.bearing - 45) < Math.abs(a.bearing - 45) ? b : a)) : (byBearing[0] as Mouth));
const MAIN: Pt[] = [BASE, S(1000, 2210), NE_MOUTH, S(1290, 1940), BRIDGES[0]!.from];
const WEST: Pt[] = [add(BASE, [0, 1], 60), S(600, 2250), MOUTH_N, S(470, 1600), S(400, 1300), S(420, 980), S(430, 748)];
const SOUTH: Pt[] = [add(BASE, [1, 0], 60), S(1060, 2560), MOUTH_E, S(1600, 2700), S(2200, 2700), S(2620, 2560), S(2770, 2452)];
const FARM: Pt[] = [S(470, 1600), S(280, 1560)];

// the capturable structures: one site each, placed with its 180-degree image (`placeObjectives`)
const OBJECTIVE_FIELD = { sym: halfTurn(SIZE), starts: STARTS };
const OBJECTIVE_SITES: { role: 'cannon' | 'droneTower' | 'factory' | 'solar'; at: Pt }[] = [
  { role: 'cannon', at: [1320, 1940] },
  { role: 'droneTower', at: [1580, 2280] },
  { role: 'factory', at: [1180, 2160] },
  { role: 'solar', at: [220, 2900] },
];

// ───────────────────────────────────────────────────────────── the build
export function buildCalderFord(): HeroMap {
  const m = new HeroMap({
    id: 'u2050.calder-ford', title: 'Calder Ford', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.temperate', size: SIZE, border: 30, base: BASE_H, seed: 1201,
    description: 'A river runs from the north-west to the south-east. West Calder and East Calder meet on Mill Island, two dry fords guard the flanks, and each base sits in a bluff pocket with three ways out.',
    textures: [
      { type: T('Meadow'), tilesAcross: 4 }, { type: T('MossyGrass'), tilesAcross: 4 }, { type: T('Dirt'), tilesAcross: 4 }, { type: T('Gravel'), tilesAcross: 4 }, { type: T('Sand'), tilesAcross: 4 },
      { type: T('Rock'), tilesAcross: 4 }, { type: T('Cliff'), tilesAcross: 4 }, { type: T('CropRows'), tilesAcross: 8 }, { type: T('Stubble'), tilesAcross: 8 },
      // town and yard surfaces (ground detail): cobbles are small stones, so their tile spans less ground. The twelve slots are the analyser's soft limit.
      { type: T('Cobble'), tilesAcross: 2 }, { type: T('Paving'), tilesAcross: 2 }, { type: T('Path'), tilesAcross: 4 },
    ],
  });
  const rng = rngOf(7);
  CIVIC = { lots: [], paths: [] };

  // ── ground
  const fordFrames = FORD_AT.map((p) => {
    let best = 0; let bd = Infinity;
    RIVER.forEach((q, i) => { const d = dist(p, q); if (d < bd) { bd = d; best = i; } });
    const a = unit(RIVER[Math.max(0, best - 1)] as Pt, RIVER[Math.min(RIVER.length - 1, best + 1)] as Pt);
    return { at: RIVER[best] as Pt, ang: Math.atan2(a[1], a[0]) };
  });
  const bedAt = (p: Pt): { river: number; pool: number; isle: number; ford: number } => {
    const river = distPoly(p, RIVER);
    const l = toLocal(p, C, A_ANG);
    const pool = hyp(l[0] / POOL.rx, l[1] / POOL.ry);
    const isle = hyp(l[0] / ISLE.rx, l[1] / ISLE.ry);
    let ford = 0;
    for (const f of fordFrames) { const q = toLocal(p, f.at, f.ang); ford = Math.max(ford, (1 - smooth(52, 76, Math.abs(q[0]))) * (1 - smooth(92, 118, Math.abs(q[1])))); }
    return { river, pool, isle, ford };
  };
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y]; const q = sym(p);
    // symmetric by construction: the mean of the field and its image for the smooth parts, the max for the ridge
    const smoothPart = (pp: Pt): number => {
      let h = BASE_H + 1.1 * noise2(11, pp[0], pp[1], 240) + 0.5 * noise2(12, pp[0], pp[1], 85);
      for (const s of STARTS) h = BASE_H + (h - BASE_H) * smooth(180, 300, dist(pp, s)) + (h - BASE_H) * 0; // pads are flat
      return h;
    };
    let h = (smoothPart(p) + smoothPart(q)) / 2;
    const rg = Math.max(ridgeAt(RIDGE, p).h, 0);
    h += rg;
    // water and island: the field is already symmetric
    const w = bedAt(p);
    const rc = 1 - smooth(RIVER_W * 0.25, RIVER_W * 0.5 + 10, Math.min(w.river, bedAt(q).river));
    h = mix(h, BED, rc);
    const pc = 1 - smooth(0.8, 1.12, w.pool);
    h = mix(h, BED, pc);
    const ic = 1 - smooth(0.96, 1.22, w.isle);
    h = Math.max(h, mix(BED, BASE_H + 0.6, ic));
    const fw = Math.max(w.ford, bedAt(q).ford);
    if (h < 58.9) h = mix(h, 58.9, fw);
    m.height[k] = h;
  });

  // the bluff footprint is forced impassable; its steep faces are slope cliffs on their own
  m.forCells((k, x, y) => { if (ridgeAt(RIDGE, [x, y]).d <= CAP + 2) m.block[k] = 1; });

  // ── water, bridges
  m.traceWater(WATER_LEVEL, { centerline: RIVER, width: RIVER_W });
  BRIDGES.forEach((b, i) => m.bridges.push({ uid: `b${String(i + 1).padStart(2, '0')}`, template: 'u2050.bridge.Span', from: b.from.map((v) => Math.round(v * 10) / 10) as Pt, to: b.to.map((v) => Math.round(v * 10) / 10) as Pt, name: null }));

  // ── roads: a road is drawn from its control points through the same Catmull-Rom as the river
  const road = (type: string, ctrl: Pt[], steps = 8): Pt[] => {
    const a = catmull(ctrl, steps); const b = a.map(sym);
    for (const pts of [a, b]) m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type, points: pts.map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10] as Pt), tight: false });
    return a;
  };
  const mainRoad = road('u2050.road.Asphalt', MAIN);
  const westRoad = road('u2050.road.Gravel', WEST);
  const southRoad = road('u2050.road.Gravel', SOUTH);
  const farmRoad = road('u2050.road.Gravel', FARM, 4);
  // the island road, bridge head to bridge head (one road: the two image halves of it are the same line)
  m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type: 'u2050.road.Asphalt', points: [onB(-BRIDGE_IN), C, onB(BRIDGE_IN)].map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10] as Pt), tight: false });

  // ── supply
  const docks: Pt[] = [...DOCKS_P1, ...DOCKS_P1.map(sym), ...DOCKS_FORD, ...DOCKS_FORD.map(sym), ...DOCKS_ISLAND];
  docks.forEach((p) => { m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10], z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(p, 50); });
  STARTS.forEach((s) => m.players.push({ start: s, team: null }));

  // ── the AI's lanes: far end first, to the base they lead to. Each uses a different mouth.
  const laneOf = (role: string, ctrl: Pt[]): void => {
    m.lanes.push({ role, target: 1, points: ctrl });
    m.lanes.push({ role, target: 2, points: ctrl.map(sym) });
  };
  const mouthN = MOUTH_N; const mouthE = MOUTH_E;
  laneOf('center', [C, onB(-310), S(1290, 1940), NE_MOUTH, [880, 880]]);
  // flank: the enemy comes along the north edge, over the north-west ford and down the west road into the north mouth
  laneOf('flank', [sym(mouthE), sym(S(1600, 2700)), sym(S(2200, 2700)), sym(S(2620, 2560)), S(430, 748), S(420, 980), S(400, 1300), S(470, 1600), mouthN, [620, 960]]);
  // backdoor: the enemy comes down the east road, over the south-east ford and along the south edge into the east mouth
  laneOf('backdoor', [sym(mouthN), sym(S(470, 1600)), sym(S(400, 1300)), sym(S(420, 980)), sym(S(430, 748)), S(2620, 2560), S(2200, 2700), S(1600, 2700), mouthE, S(1060, 2560), [960, 700]]);
  // ── the capturable structures (docs/plans/2050-objectives-build.md section 4), registered before any prop or decor so those keep clear of them. The exact centre is the island road (and the
  // docks stand 175 either side of it), so the one cannon cannot stand there: a half-turn pair of cannons takes its place, on the north-west and south-east banks 440 from the centre. The
  // drone tower and the war factory stand on the same two banks, 200 or more from the cannon and each other; the solar towers stand in the north-west and south-east corners.
  placeObjectives(m, OBJECTIVE_FIELD, OBJECTIVE_SITES);
  paintGround(m, rng);
  dress(m, rng);
  paintSurfaces(m);
  mirrorPaint(m);
  scenery(m);
  garrisonCivic(m, { ...OBJECTIVE_FIELD, perStart: 2 });
  moveArmedObjectives(m, OBJECTIVE_FIELD, [
    { role: 'cannon', at: [1620, 1165] },
    { role: 'droneTower', at: [1325, 1200] },
  ]);
  clearTowerYards(m);
  return m;
}

/** The drone towers move into the town after it is dressed: take away the houses and cars round each (the junctions keep their traffic lights), so a capturer finds ground to stand on beside it. */
function clearTowerYards(m: HeroMap): void {
  const towers = m.objects.filter((o) => o.template === 'u2050.obj.DroneTower');
  for (let i = m.objects.length - 1; i >= 0; i--) {
    const o = m.objects[i]!;
    if (o.template.startsWith('u2050.prop.') && o.template !== 'u2050.prop.TrafficLight' && towers.some((t) => dist(o.pos as Pt, t.pos as Pt) < TOWER_YARD)) m.objects.splice(i, 1);
  }
}
const TOWER_YARD = 60;

// ───────────────────────────────────────────────────────────── paint
// texture slots of the map (the order of `textures` above)
const [S_MEADOW, S_MOSS, S_DIRT, S_GRAVEL, S_SAND, S_ROCK, S_CLIFF, , , COBBLE, PAVING, PATH] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
/** Noise that is the same at a point and at its 180-degree image, so paint made from it keeps the map's point symmetry. */
const snoise = (seed: number, p: Pt, scale: number): number => (noise2(seed, p[0], p[1], scale) + noise2(seed, SIZE - p[0], SIZE - p[1], scale)) / 2;
const FIELDS: { c: Pt; w: number; h: number; a: number; tex: string }[] = [
  { c: [330, 1860], w: 440, h: 240, a: 0.1, tex: 'CropRows' },
  { c: S(1560, 2930), w: 520, h: 260, a: -0.06, tex: 'CropRows' }, { c: S(2140, 2980), w: 460, h: 240, a: -0.04, tex: 'CropRows' }, { c: S(1760, 2560), w: 300, h: 200, a: -0.1, tex: 'Stubble' },
  { c: S(2600, 2980), w: 300, h: 220, a: 0, tex: 'Stubble' },
];
function paintGround(m: HeroMap, rng: () => number): void {
  const [mead, moss, dirt, gravel, sand, rock, cliff] = [S_MEADOW, S_MOSS, S_DIRT, S_GRAVEL, S_SAND, S_ROCK, S_CLIFF];
  void rng;
  // meadow with mossy patches
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y]; const q = sym(p);
    const n = (noise2(21, p[0], p[1], 200) + noise2(21, q[0], q[1], 200)) / 2;
    m.paint[k] = n > 0.22 ? moss : mead;
  });
  // fields, with their images
  for (const f of FIELDS) for (const c of [f.c, sym(f.c)]) m.paintPoly(rectPts(c, f.w, f.h, f.a), T(f.tex));
  // base pads: worn ground, a dirt apron with packed-earth patches, and a gravel yard at its heart (hard standing, with dirt worn through it), all with a ragged edge
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y];
    const d = Math.min(...STARTS.map((s) => dist(p, s)));
    const edge = 150 + 26 * noise2(8, x, y, 70);
    if (d < edge) m.paint[k] = snoise(14, p, 45) > 0.08 ? PATH : dirt;
    if (d < 100 + 14 * noise2(10, x, y, 60)) m.paint[k] = dirt;
    if (d < 78 + 12 * noise2(9, x, y, 50)) m.paint[k] = snoise(15, p, 38) > -0.12 ? (snoise(16, p, 30) > 0.2 ? gravel : PATH) : dirt;
  });
  // the river's banks (sand), the fords' gravel, the island
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y]; const w = distPoly(p, RIVER); const l = toLocal(p, C, A_ANG);
    const pool = hyp(l[0] / POOL.rx, l[1] / POOL.ry); const isle = hyp(l[0] / ISLE.rx, l[1] / ISLE.ry);
    if (w < RIVER_W * 0.5 + 38 || pool < 1.16) m.paint[k] = sand;
    if (isle < 0.92) m.paint[k] = moss;
    const h = m.height[k] as number;
    if (h < WATER_LEVEL + 1.5 && (w < RIVER_W * 0.5 + 30 || pool < 1.1) && isle > 1) m.paint[k] = sand;
  });
  for (const at of FORD_AT) m.forSamples((k, x, y) => { if (dist([x, y], at) < 105 && (m.height[k] as number) < 60.2 && distPoly([x, y], RIVER) < 85) m.paint[k] = gravel; });
  // the bluff: dark rock face, a mossy crest
  m.forSamples((k, x, y) => {
    const r = ridgeAt(RIDGE, [x, y]);
    if (r.d <= CAP + 4) m.paint[k] = noise2(5, x, y, 60) > 0.15 ? cliff : rock;
    // scree at the toe, a pale rock lip along the crest edge (the line the eye follows from the play camera), moss only on the flat top
    else if (r.d <= CAP + 16 && noise2(6, x, y, 40) > -0.1) m.paint[k] = rock;
    if (r.d <= CREST + 7) m.paint[k] = rock;
    if (r.d <= CREST - 4) m.paint[k] = moss;
  });
}

/** Makes the paint point-symmetric exactly: the image of each sample in the first half takes that sample's surface. The surface rules are symmetric by construction, but rules that look at what is already painted depend on the order the buildings are visited. */
function mirrorPaint(m: HeroMap): void {
  const n = m.paint.length;
  for (let k = 0; k < Math.floor(n / 2); k++) m.paint[n - 1 - k] = m.paint[k] as number;
}

/**
 * Surfaces laid after the dressing, when the streets and buildings exist (ground detail, solar.io 2026-12-05: the ground of a town is many materials, not one grass):
 * paving kerbs and cobbled aprons along the town's asphalt streets, a cobbled square at each bridgehead, aprons of cobble, gravel, packed earth and paving round the landmarks and farm
 * buildings, a dirt verge along the gravel roads and a packed-earth path to each farm. Roads, pockets, bluffs and water are left as they are. Every rule is applied to a point and its image.
 */
function paintSurfaces(m: HeroMap): void {
  const asphalt = m.roads.filter((r) => r.type.endsWith('Asphalt')).map((r) => r.points as Pt[]);
  const gravelRoads = m.roads.filter((r) => r.type.endsWith('Gravel')).map((r) => r.points as Pt[]);
  const mainLine = catmull(MAIN, 8);
  const heads = [BRIDGES[0]!.from, BRIDGES[1]!.from];
  const isTown = (p: Pt): boolean => dist(p, BASE) > 745 && dist(p, sym(BASE)) > 745;
  const dry = (k: number, p: Pt): boolean => (m.height[k] as number) > WATER_LEVEL + 1.8 && distPoly(p, RIVER) > RIVER_W * 0.5 + 34 && ridgeAt(RIDGE, p).d > CAP + 20;
  const soft = (v: number): boolean => v === S_MEADOW || v === S_MOSS || v === S_DIRT;
  const near = (p: Pt, lines: Pt[][], r: number): number => { let best = Infinity; for (const l of lines) { const d = distPoly(p, l); if (d < best) best = d; if (best < r * 0.2) break; } return best; };
  // streets
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y];
    if (!dry(k, p) || m.paint[k] === S_SAND) return;
    const n = snoise(31, p, 28);
    // a dirt verge along the gravel roads outside the town, ragged
    if (!isTown(p) && soft(m.paint[k] as number)) { const d = near(p, gravelRoads, 30); if (d > 12 && d < 24 + 8 * n) m.paint[k] = PATH; }
    if (!isTown(p)) return;
    if (BRIDGES.some((b) => distSeg(p, b.from, b.to) < 52 || distSeg(p, sym(b.from), sym(b.to)) < 52)) return;
    const d = near(p, asphalt, 50);
    const dm = distPoly(p, mainLine);
    // Main Street: a cobbled frontage out to the shop fronts, a paved kerb next to the road; side streets: a paved pavement with cobble in patches
    if (dm < 41 && d < 41) m.paint[k] = d < 27 ? PAVING : COBBLE;
    else if (d < 29) m.paint[k] = d < 24 || n < 0.1 ? PAVING : COBBLE;
  });
  // the squares: a cobbled plaza at each bridgehead, trodden earth round it
  for (const head of heads) m.forSamples((k, x, y) => {
    const p: Pt = [x, y];
    const d = dist(p, head);
    if (d > 110 || !dry(k, p) || m.paint[k] === S_SAND) return;
    const n = snoise(32, p, 34);
    if (d < 66 + 10 * n) m.paint[k] = COBBLE;
    else if (d < 100 + 10 * n && soft(m.paint[k] as number)) m.paint[k] = PATH;
  });
  // aprons round the buildings that have a yard: [template ending, radius, surface, outer ring]
  const aprons: [RegExp, number, number, number][] = [
    [/\.Church$/, 52, COBBLE, S_GRAVEL], [/\.GasStation$/, 48, PAVING, S_GRAVEL], [/\.(CivWarehouse|Warehouse\w*)$/, 38, S_GRAVEL, PATH],
    [/\.(Farmhouse|Barn|CivCottage)$/, 44, PATH, S_DIRT], [/\.(WaterTower|GrainElevator)$/, 44, S_GRAVEL, PATH],
    [/\.(PoliceStation|FireStation)$/, 34, PAVING, S_GRAVEL], [/\.Hospital$/, 44, PAVING, S_GRAVEL], [/\.PowerPlant$/, 72, S_GRAVEL, PATH], [/\.WaterTreatment$/, 40, S_GRAVEL, PATH], [/\.(FarmWindmill|WindTurbine)$/, 14, PATH, S_DIRT], [/\.(TownHouse|SuburbHouse|SuburbRanch|CivHouse)$/, 26, PATH, S_DIRT],
  ];
  for (const o of m.objects) {
    const rule = aprons.find((a) => a[0].test(o.template));
    if (rule === undefined) continue;
    const [, r, surface, ring] = rule;
    const [cx, cy] = o.pos as Pt;
    m.forSamples((k, x, y) => {
      if (Math.abs(x - cx) > r + 12 || Math.abs(y - cy) > r + 12) return;
      const p: Pt = [x, y];
      if (!dry(k, p) || m.paint[k] === S_SAND || m.paint[k] === COBBLE || m.paint[k] === PAVING) return;
      const d = dist(p, [cx, cy]); const n = snoise(33, p, 24);
      if (d < r * (0.8 + 0.3 * n)) m.paint[k] = surface;
      else if (d < (r + 10) * (0.9 + 0.2 * n) && soft(m.paint[k] as number)) m.paint[k] = ring;
    });
  }
  // a path to each farm: from the farm road's end to the farmhouse door
  for (const c0 of [S(250, 1560), sym(S(250, 1560))]) {
    const end: Pt = c0[0] < SIZE / 2 ? S(470, 1600) : sym(S(470, 1600));
    const line: Pt[] = [c0, lerpPt(c0, end, 0.5), end];
    m.forSamples((k, x, y) => { const p: Pt = [x, y]; if (dry(k, p) && soft(m.paint[k] as number) && distPoly(p, line) < 9 + 4 * snoise(34, p, 20)) m.paint[k] = PATH; });
  }
  // the civic layer: the supermarket's car park is paving (with its drive out to the street), the park's walks are packed earth
  for (const lot of CIVIC.lots) for (const poly of [lot, lot.map(sym)]) m.paintPoly(poly, T('Paving'));
  for (const walk of CIVIC.paths) for (const line of [walk, walk.map(sym)]) m.forSamples((k, x, y) => { const p: Pt = [x, y]; if (dry(k, p) && m.paint[k] !== PAVING && m.paint[k] !== COBBLE && distPoly(p, line) < 4.5 + 1.2 * snoise(35, p, 14)) m.paint[k] = PATH; });
}

// ───────────────────────────────────────────────────────────── dressing
function dress(m: HeroMap, rng: () => number): void {
  const lanes = m.lanes.map((l) => l.points);
  const roadPts = m.roads.map((r) => ({ pts: r.points, half: r.type.endsWith('Asphalt') ? 18 : 15 }));
  const mouths = mouthCentres();
  const mouthAll = [...mouths, ...mouths.map(sym)];
  m.keepClear('pad', (p, r) => STARTS.some((s) => dist(p, s) < 290 + r));
  m.keepClear('mouth', (p, r) => mouthAll.some((c, i) => dist(p, c) < (MOUTHS[i % MOUTHS.length] as Mouth).clear / 2 + 36 + r));
  m.keepClear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 40 + r));
  m.keepClear('road', (p, r) => roadPts.some((rd) => distPoly(p, rd.pts) < rd.half + 4 + r));
  m.keepClear('bridge', (p, r) => BRIDGES.some((b) => distSeg(p, b.from, b.to) < 46 + r || distSeg(p, sym(b.from), sym(b.to)) < 46 + r));
  m.keepClear('ford', (p, r) => FORD_AT.some((f) => dist(p, f) < 135 + r));
  m.keepClear('isle', (p, r) => { const l = toLocal(p, C, A_ANG); return Math.abs(l[0]) < 36 + r && Math.abs(l[1]) < 135; }); // the island road
  const nearRiver = (p: Pt, d: number): boolean => distPoly(p, RIVER) < d || (() => { const l = toLocal(p, C, A_ANG); return hyp(l[0] / POOL.rx, l[1] / POOL.ry) < 1 + d / 200; })();
  const inBluff = (p: Pt): boolean => ridgeAt(RIDGE, p).d < CAP + 6;
  const dressSkip = (p: Pt): boolean => inBluff(p) || nearRiver(p, 85);

  // woods behind the bases, the far flank corners and between the town and the west flank
  const woods: Pt[][] = [
    [S(0, 2700), S(240, 2760), S(330, 3000), S(520, 3080), S(600, 3200), S(0, 3200)],
    [S(2680, 3200), S(2860, 3060), S(3060, 3020), S(3200, 2860), S(3200, 3200)],
    [S(640, 1240), S(900, 1180), S(1080, 1330), S(1060, 1560), S(900, 1700), S(720, 1620), S(650, 1430)],
    [S(1180, 2380), S(1430, 2330), S(1560, 2440), S(1420, 2560), S(1200, 2520)],
    [S(0, 820), S(120, 880), S(200, 1060), S(130, 1250), S(0, 1260)],
    // copses inside each pocket: cover and a back to the base
    [[110, 540], [250, 570], [290, 700], [170, 780], [60, 660]], [[500, 160], [640, 130], [700, 230], [590, 300], [480, 260]],
  ];
  for (const w of woods) for (const poly of [w, w.map(sym)]) treeMass(m, poly, rng, 31);

  // the bluff: a ragged tree line along the crest, boulders at the shoulders of each mouth
  const boulders: Tree[] = [{ template: P('Boulder'), r: 20 }, { template: P('RockMedium'), r: 12 }];
  for (const seg of RIDGE.segments) {
    lineOf(m, seg.pts, rng, { spacing: 42, templates: [{ template: P('TreeOak'), r: 6 }, { template: P('TreePine'), r: 5 }, { template: P('TreePine'), r: 5 }], blocking: false, jitter: 14, skip: (p) => rng() < 0.28 || p[0] < 8 || p[1] < 8 || p[0] > SIZE - 8 || p[1] > SIZE - 8, gap: 2 });
    for (const end of [seg.pts[0] as Pt, seg.pts[seg.pts.length - 1] as Pt]) {
      if (end[0] < 0 || end[1] < 0 || end[0] > SIZE || end[1] > SIZE) continue;
      const t = boulders[Math.floor(rng() * boulders.length)] as Tree;
      m.place(t.template, end, { r: t.r, angle: rng() * 6.28, blocking: false });
    }
  }

  // river banks: tree lines in clumps, off the bridges, fords and the town
  const bankRng = rngOf(31);
  const half = RIVER.length;
  for (let i = 0; i < half; i += 2) {
    const a = RIVER[i] as Pt; const b = RIVER[Math.min(half - 1, i + 1)] as Pt;
    const t = unit(a, b); const n: Pt = [-t[1], t[0]];
    for (const side of [-1, 1]) {
      const clump = noise2(41, a[0] + side * 300, a[1], 160);
      if (clump < 0.0) continue;
      const off = 100 + bankRng() * 55;
      const p: Pt = [a[0] + n[0] * off * side, a[1] + n[1] * off * side];
      if (dist(p, C) < 480 || FORD_AT.some((f) => dist(p, f) < 190) || inBluff(p)) continue;
      const tr = pickTree(bankRng, [{ template: P('TreeOak'), r: 6 }, { template: P('TreeBirch'), r: 4 }, { template: P('TreeOak'), r: 6 }]);
      for (let k = 0; k < 2; k++) m.place(tr.template, [p[0] + (bankRng() - 0.5) * 30, p[1] + (bankRng() - 0.5) * 30], { r: tr.r, angle: bankRng() * 6.28, gap: 4 });
    }
  }

  // the town: Main Street's shops, side streets of houses, parked cars, wrecks at the bridgeheads
  town(m, rng);

  // farmsteads (expansion sites): farmhouse, barn, cottage, a fenced yard
  for (const c0 of [S(250, 1560), sym(S(250, 1560))]) {
    const sgn = c0[0] < SIZE / 2 ? 1 : -1;
    const at = (dx: number, dy: number): Pt => [c0[0] + sgn * dx, c0[1] + sgn * dy];
    m.place(P('Farmhouse'), at(-12, 0), { r: 30, rc: 20, angle: sgn > 0 ? 0 : Math.PI, gap: 4, skip: ['lane', 'road'] });
    m.place(P('Barn'), at(75, 55), { r: 33, rc: 22, angle: sgn > 0 ? Math.PI / 2 : -Math.PI / 2, gap: 4, skip: ['lane', 'road'] });
    m.place(P('CivCottage'), at(-75, 8), { r: 24, rc: 16, angle: 0, gap: 4, skip: ['lane', 'road'] });
  }
  civicFar(m);
  // hedgerows: bush rows on two sides of every field, with a tree now and then
  for (const f of FIELDS) for (const c of [f.c, sym(f.c)]) {
    const r = rectPts(c, f.w, f.h, f.a);
    for (const [a, b] of [[r[0], r[1]], [r[1], r[2]]] as [Pt, Pt][]) {
      lineOf(m, [a, b], rng, { spacing: 15, templates: [{ template: P('BushTall'), r: 7 }, { template: P('BushLow'), r: 6 }, { template: P('BushTall'), r: 7 }], blocking: false, jitter: 4, skip: (p) => dressSkip(p) || rng() < 0.08 });
      lineOf(m, [a, b], rng, { spacing: 95, templates: [{ template: P('TreeOak'), r: 6 }], blocking: true, jitter: 12, skip: dressSkip, gap: 6 });
    }
  }

  // Mill Island: the grain elevator stand-in (warehouses as the silo block, an apartment block as the head house), wrecks and cover
  elevator(m, rng);

  // loose cover in each pocket and at the flanks: boulders and stones, a few dead trees
  for (let n = 0; n < 60; n++) {
    const p: Pt = [200 + rng() * 2800, 200 + rng() * 2800];
    if (dressSkip(p) || pointInAnyField(p)) continue;
    const roll = rng();
    const t: Tree = roll < 0.45 ? { template: P('RockSmall'), r: 6 } : roll < 0.7 ? { template: P('RockMedium'), r: 12 } : roll < 0.8 ? { template: P('Boulder'), r: 20 } : { template: P('TreeDead'), r: 3 };
    for (const q of [p, sym(p)]) m.place(t.template, q, { r: t.r, angle: rng() * 6.28, blocking: t.template !== P('RockSmall'), gap: 8 });
  }
  pocketAndFront(m);
  void polyLength; void alongPoly; void lerpPt; void clamp; void CELL; void rotAbout; void pointInPoly;
}
// ── the dressing pass (slice S6): what makes the bases read as defended pockets and the fighting ground look fought over. Existing props and the map decal kinds only.
// It runs after everything else, on its own seeded generator, so the earlier layout does not move. Every mark has its 180-degree image.
function pocketAndFront(m: HeroMap): void {
  const rg = rngOf(9051);
  const rp1 = (v: number): number => Math.round(v * 10) / 10;
  const inMap = (p: Pt): boolean => p[0] > 12 && p[1] > 12 && p[0] < SIZE - 12 && p[1] < SIZE - 12;
  const flat = (p: Pt): boolean => { const h = m.heightAt(p[0], p[1]); return h > WATER_LEVEL + 0.8 && h < BASE_H + 4 && ridgeAt(RIDGE, p).d > CAP + 6; };
  const stamp = (kind: string, p: Pt, size: number, angle = rg() * 6.28, alpha = 1, stretch = 1): void => {
    if (!inMap(p) || !flat(p)) return;
    // marks that read at the play camera: the catalogue's own sizes are for a close look, so craters, rubble, soot and mud are drawn larger and fully opaque
    const grow = kind.startsWith('crater') ? 1.7 : kind === 'rubble-spill' ? 1.45 : kind === 'scorch-ring' ? 1.35 : kind === 'mud-apron' ? 1.9 : kind === 'worn-patch' ? 1.3 : 1;
    size *= grow; alpha = Math.min(1, alpha + 0.2);
    for (const [q, turn] of [[p, 0], [sym(p), Math.PI]] as [Pt, number][]) m.decals.push({ uid: `d${m.decals.length + 1}`, kind, pos: [rp1(q[0]), rp1(q[1])], angle: Math.round((angle + turn) * 1000) / 1000, size: [rp1(size), rp1(size * stretch)], alpha });
  };
  const strip = (kind: string, pts: Pt[], width: number, alpha = 1): void => {
    const keep = pts.length > 60 ? Array.from({ length: 60 }, (_, i) => pts[Math.round((i * (pts.length - 1)) / 59)] as Pt) : pts;
    const ok = keep.filter(inMap);
    if (ok.length < 2) return;
    for (const line of [ok, ok.map(sym)]) m.decals.push({ uid: `d${m.decals.length + 1}`, kind, points: line.map((p) => [rp1(p[0]), rp1(p[1])] as Pt), width, alpha });
  };
  /** A curve offset sideways by `off` (left of travel is positive). */
  const offset = (curve: Pt[], off: number): Pt[] => curve.map((p, i) => { const a = curve[Math.max(0, i - 1)] as Pt; const b = curve[Math.min(curve.length - 1, i + 1)] as Pt; const t = unit(a, b); return [p[0] - t[1] * off, p[1] + t[0] * off] as Pt; });
  const scatter = (c: Pt, rMin: number, rMax: number): Pt => { const a = rg() * 6.28; const d = rMin + rg() * (rMax - rMin); return [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d]; };
  const crater = (p: Pt): void => { const roll = rg(); stamp(roll < 0.2 ? 'crater-l' : roll < 0.55 ? 'crater-m' : 'crater-s', p, roll < 0.2 ? 44 : roll < 0.55 ? 28 : 17, rg() * 6.28, 0.6); };
  const mouths = mouthCentres();
  const mouthAll = [...mouths, ...mouths.map(sym)];
  const nearMouth = (p: Pt, extra: number): boolean => mouthAll.some((c, i) => dist(p, c) < (MOUTHS[i % MOUTHS.length] as Mouth).clear / 2 + extra);
  /** A prop and its image, refused where the keep-clear zones (except those in `skip`) say no. */
  const solo = (template: string, r: number, rc: number, skip: string[]) => (p: Pt): void => { for (const q of [p, sym(p)]) m.place(template, q, { r, rc, angle: rg() * 6.28, gap: 5, skip }); };

  // ── the pocket: the yard is worn bare, the roads out of it are rutted, there is wreckage and cable, and a lip of rock along the bluff
  for (let i = 0; i < 5; i++) stamp('worn-patch', scatter(BASE, 60, 150), 70 + rg() * 60, rg() * 6.28, 0.75);
  for (let i = 0; i < 6; i++) stamp('oil-stain', scatter(BASE, 45, 120), 13 + rg() * 8);
  for (let i = 0; i < 7; i++) stamp('rubble-spill', scatter(BASE, 110, 220), 26 + rg() * 12, rg() * 6.28, 0.9);
  for (let i = 0; i < 4; i++) crater(scatter(BASE, 170, 260));
  stamp('scorch-ring', add(BASE, [1, 0.3], 190), 44, 0.5, 0.8);
  // a rutted loop round the yard, so the pad reads as a place vehicles circle in
  const loop: Pt[] = Array.from({ length: 33 }, (_, i) => { const a = deg(-40 + i * 8.5); return [BASE[0] + Math.cos(a) * (118 + 6 * Math.sin(a * 3)), BASE[1] + Math.sin(a) * (112 + 5 * Math.cos(a * 2))] as Pt; });
  strip('tread-rut', loop, 9, 0.9);
  strip('tyre-track', offset(loop, 8), 6, 0.85);
  // tracks from the yard to each mouth: two tyre tracks and a rut along each road
  for (const ctrl of [MAIN, WEST, SOUTH]) {
    const curve = catmull(ctrl, 6);
    const ends = mouths.map((mp) => curve.findIndex((q) => dist(q, mp) < 40)).filter((i) => i > 0);
    const part = curve.slice(0, Math.max(8, Math.min(...ends, curve.length - 1) + 6));
    strip('tyre-track', offset(part, 6.5), 6, 0.9);
    strip('tyre-track', offset(part, -6.5), 6, 0.9);
    strip('tread-rut', offset(part, 0), 9, 0.7);
    // the stretch between the yard and the mouth is the first thing an attacker crosses: worn ground, rubble, shell holes and loose cover along it
    for (let i = 14; i < part.length - 2; i += 2) {
      const q = part[i] as Pt; if (dist(q, BASE) < 215) continue; // the build area round the start stays clear of props
      const t = unit(part[i - 1] as Pt, part[i + 1] as Pt); const side = rg() < 0.5 ? -1 : 1; const at = add(q, [-t[1], t[0]], side * (26 + rg() * 34));
      if (dist(at, BASE) < 240) continue;
      const roll = rg();
      if (roll < 0.35) stamp('worn-patch', at, 50 + rg() * 30, rg() * 6.28, 0.85);
      else if (roll < 0.6) stamp('rubble-spill', at, 24 + rg() * 10, rg() * 6.28, 0.9);
      else if (roll < 0.8) crater(at);
      else stamp('oil-stain', at, 14 + rg() * 6);
      const far = add(q, [-t[1], t[0]], side * (45 + rg() * 30)); if (rg() < 0.35 && dist(far, BASE) > 250) solo(rg() < 0.5 ? P('RockMedium') : P('BushTall'), 9, 7, [])(far);
    }
  }
  // a cable from the yard to the copse behind it, and the stub to a second building site
  strip('ground-cable', [add(BASE, [1, 0], -40), [560, 690], [420, 640], [300, 660]], 3, 1);
  strip('ground-cable', [add(BASE, [0, 1], -40), [690, 560], [650, 420], [610, 300]], 3, 1);
  // props round the yard: wrecks and a truck, a broken stretch of fence across the back, bushes and dead trees
  const ring = (n: number, fn: (p: Pt) => void, rMin: number, rMax: number, from: number, to: number): void => { for (let i = 0; i < n; i++) { const a = deg(from + rg() * (to - from)); const d = rMin + rg() * (rMax - rMin); fn([BASE[0] + Math.cos(a) * d, BASE[1] + Math.sin(a) * d]); } };
  ring(2, solo(P('CarWreck'), 13, 8, ['pad']), 245, 320, -170, 170);
  ring(1, solo(P('CarTruck'), 15, 8, ['pad']), 245, 310, 100, 170);
  ring(1, solo(P('CarSedan'), 15, 8, ['pad']), 245, 310, -150, -90);
  for (let i = 0; i < 9; i++) { // fence along an arc across the back of the yard, with gaps in it
    if (i === 3 || i === 6) continue;
    const a = deg(140 + i * 9); const p: Pt = [BASE[0] + Math.cos(a) * 262, BASE[1] + Math.sin(a) * 262];
    for (const [q, turn] of [[p, 0], [sym(p), Math.PI]] as [Pt, number][]) m.place(P('FenceSegment'), q, { r: 21, rc: 6, angle: a + Math.PI / 2 + turn, gap: 0, skip: ['pad'] });
  }
  ring(10, solo(P('BushTall'), 7, 6, ['pad']), 240, 320, -170, 170);
  ring(4, solo(P('TreeDead'), 3, 3, ['pad']), 245, 320, 120, 200);
  ring(6, solo(P('RockMedium'), 12, 8, ['pad']), 245, 330, -175, 175);
  // the bluff's foot: a loose line of rocks along both sides of every run, thinner at the mouths, so the face has a visible base
  for (const seg of bluff1) {
    const l = polyLength(seg);
    for (let s = 30; s < l - 30; s += 46) {
      const { p, t } = alongPoly(seg, s); const n: Pt = [-t[1], t[0]];
      for (const side of [-1, 1]) {
        if (rg() < 0.4) continue;
        const q: Pt = [p[0] + n[0] * side * (CAP + 8 + rg() * 8), p[1] + n[1] * side * (CAP + 8 + rg() * 8)];
        if (nearMouth(q, 36) || !inMap(q)) continue;
        const big = rg() < 0.22; const tpl = big ? P('Boulder') : rg() < 0.5 ? P('RockMedium') : P('RockSmall');
        for (const z of [q, sym(q)]) m.place(tpl, z, { r: big ? 20 : 8, angle: rg() * 6.28, blocking: false, gap: 2 });
      }
    }
  }

  // ── the mouths: ground worn to a fan, tracks running out, fences, wrecks and bushes pushed to the shoulders (clear of the opening itself)
  MOUTHS.forEach((mo, i) => {
    const c = mouths[i] as Pt; const o: Pt = [Math.cos(deg(mo.bearing)), Math.sin(deg(mo.bearing))]; const x: Pt = [-o[1], o[0]];
    stamp('worn-patch', c, mo.clear * 1.2, deg(mo.bearing), 0.9, 1.3);
    for (let k = 0; k < 3; k++) stamp('rubble-spill', add(add(c, o, 40 + rg() * 90), x, (rg() - 0.5) * mo.clear * 0.8), 22 + rg() * 12, rg() * 6.28, 0.9);
    for (let k = 0; k < 3; k++) crater(add(add(c, o, 70 + rg() * 110), x, (rg() - 0.5) * mo.clear * 1.2));
    stamp('oil-stain', add(c, x, mo.clear * 0.3), 16);
    for (const side of [-1, 1]) {
      const lat = mo.clear / 2 + 62;
      for (let k = 0; k < 3; k++) { const p = add(add(c, o, 30 + k * 40), x, side * lat); for (const q of [p, sym(p)]) m.place(P('FenceSegment'), q, { r: 21, rc: 6, angle: deg(mo.bearing) + (k === 1 ? 0.12 : 0), gap: 0 }); }
      for (let k = 0; k < 4; k++) solo(P('BushTall'), 7, 6, [])(add(add(c, o, 10 + rg() * 130), x, side * (lat + 14 + rg() * 30)));
      solo(P('CarWreck'), 13, 8, [])(add(add(c, o, 60 + rg() * 60), x, side * (lat + 28)));
      solo(P('RockMedium'), 12, 8, [])(add(add(c, o, rg() * 90), x, side * (lat + 40)));
    }
  });

  // ── the fords: mud at both banks, tracks across the gravel, craters on the approaches
  const westCurve = catmull(WEST, 8);
  const fordAt = FORD_AT[0] as Pt;
  const fi = westCurve.reduce((best, q, i) => (dist(q, fordAt) < dist(westCurve[best] as Pt, fordAt) ? i : best), 0);
  const lead = westCurve.slice(Math.max(0, fi - 14), Math.min(westCurve.length, fi + 2));
  strip('tread-rut', offset(lead, 0), 10, 0.9);
  strip('tyre-track', offset(lead, 7), 6, 0.9);
  strip('tyre-track', offset(lead, -7), 6, 0.9);
  for (let k = 0; k < 7; k++) stamp('mud-apron', add(fordAt, [0, 1], -150 + k * 40 + (rg() - 0.5) * 20), 40 + rg() * 20, rg() * 6.28, 0.95);
  for (let k = 0; k < 4; k++) stamp('mud-apron', scatter(fordAt, 60, 100), 28 + rg() * 10, rg() * 6.28, 0.8);
  for (let k = 0; k < 6; k++) crater(scatter(fordAt, 90, 190));
  stamp('scorch-ring', add(fordAt, [1, 0], 125), 40, 0.4, 0.8);
  stamp('rubble-spill', add(fordAt, [-1, 0], 110), 30);
  for (let k = 0; k < 3; k++) solo(P('CarWreck'), 13, 8, ['lane', 'road'])(scatter(fordAt, 150, 200));
  for (let k = 0; k < 6; k++) solo(P('BushTall'), 7, 6, [])(scatter(fordAt, 140, 220));
  for (let k = 0; k < 4; k++) solo(P('RockMedium'), 12, 8, [])(scatter(fordAt, 140, 230));

  // ── the bridgeheads (the town end of each bridge) and the island: craters, soot and rubble round the heads, wrecks and fence in the approaches, tracks along the roads
  const head = BRIDGES[0]!.from; const inner = BRIDGES[0]!.to;
  const offBridge = (p: Pt): boolean => distSeg(p, head, inner) > 44;
  const about = (c: Pt, n: number, rMin: number, rMax: number, fn: (p: Pt) => void): void => { for (let k = 0, tries = 0; k < n && tries < n * 10; tries++) { const p = scatter(c, rMin, rMax); if (offBridge(p)) { fn(p); k++; } } };
  about(head, 12, 40, 150, crater);
  about(head, 3, 50, 110, (p) => stamp('scorch-ring', p, 36 + rg() * 14, rg() * 6.28, 0.8));
  about(head, 5, 40, 120, (p) => stamp('rubble-spill', p, 26 + rg() * 12, rg() * 6.28, 0.9));
  about(head, 4, 50, 130, (p) => stamp('mud-apron', p, 34 + rg() * 12, rg() * 6.28, 0.85));
  about(head, 5, 70, 150, solo(P('CarWreck'), 13, 8, ['road', 'lane']));
  about(head, 2, 70, 150, solo(P('CarTruck'), 15, 8, ['road', 'lane']));
  about(head, 6, 60, 150, solo(P('BushTall'), 7, 6, []));
  about(head, 4, 70, 150, solo(P('RockMedium'), 12, 8, []));
  const bank = unit(add(head, A, -1), add(head, A, 1));
  for (const side of [-1, 1]) for (let k = 0; k < 3; k++) for (const q of [add(head, bank, side * (75 + k * 42)), add(sym(head), bank, side * (75 + k * 42))]) m.place(P('FenceSegment'), q, { r: 21, rc: 6, angle: A_ANG + (k === 1 ? 0.1 : 0), gap: 0 });
  strip('tyre-track', offset(catmull([head, S(1290, 1940), NE_MOUTH].reverse(), 6), 6), 6, 0.9);
  // the island: shell holes either side of the island road, the yard round the stand-in elevator worn to dirt, tracks along the road
  const at = (u: number, v: number): Pt => [C[0] + A[0] * u + B[0] * v, C[1] + A[1] * u + B[1] * v];
  for (const [u, v] of [[-150, 55], [-60, 105], [70, 95], [150, 40], [-170, -50], [-30, -100], [95, -85]] as [number, number][]) crater(at(u, v));
  for (const [u, v] of [[-80, 0], [0, 30], [85, -10], [0, -35]] as [number, number][]) stamp('worn-patch', at(u, v), 70 + rg() * 20, A_ANG, 0.8);
  for (const [u, v] of [[-125, 15], [125, -15], [30, -70]] as [number, number][]) stamp('scorch-ring', at(u, v), 34, rg() * 6.28, 0.8);
  for (const [u, v] of [[-100, -30], [60, 60], [140, 5], [-170, 20]] as [number, number][]) stamp('rubble-spill', at(u, v), 30, rg() * 6.28, 0.9);
  const islandRoad: Pt[] = [onB(-BRIDGE_IN), onB(-45), C, onB(45), onB(BRIDGE_IN)];
  strip('tyre-track', offset(islandRoad, 7), 6, 0.9);
  strip('tyre-track', offset(islandRoad, -7), 6, 0.9);
  strip('tread-rut', islandRoad, 9, 0.7);
  // the bridge decks' own approaches on the town side: ruts into the road
  const deck = [head, onB(-BRIDGE_OUT + 60)];
  strip('tread-rut', deck, 9, 0.6);

  // ── the town: worn patches where the streets meet, oil by the parked cars, rubble in the side streets, tracks down Main Street
  const mainCurve = catmull(MAIN, 6);
  const si = mainCurve.reduce((best, q, i) => (dist(q, NE_MOUTH) < dist(mainCurve[best] as Pt, NE_MOUTH) ? i : best), 0);
  const street = mainCurve.slice(si);
  strip('tyre-track', offset(street, 6), 6, 0.9);
  strip('tyre-track', offset(street, -6), 6, 0.9);
  for (let i = 4; i < street.length - 4; i += 5) { const q = street[i] as Pt; stamp('worn-patch', add(q, [rg() - 0.5, rg() - 0.5], 14), 40 + rg() * 24, rg() * 6.28, 0.7); }
  for (let i = 6; i < street.length - 4; i += 9) { const q = street[i] as Pt; const t = unit(street[i - 1] as Pt, street[i + 1] as Pt); const side = rg() < 0.5 ? -1 : 1; stamp(rg() < 0.5 ? 'oil-stain' : 'rubble-spill', add(q, [-t[1], t[0]], side * (24 + rg() * 12)), 16 + rg() * 10); }
  for (let k = 0; k < 5; k++) crater(add(street[Math.floor(rg() * street.length)] as Pt, [rg() - 0.5, rg() - 0.5], 55 + rg() * 40));
}

const pointInAnyField = (p: Pt): boolean => FIELDS.some((f) => [f.c, sym(f.c)].some((c) => pointInPoly(p, rectPts(c, f.w + 20, f.h + 20, f.a))));

// ── the town
function town(m: HeroMap, rng: () => number): void {
  const bridgeOut = BRIDGES[0]!.from;
  const mouth = NE_MOUTH;
  const md = unit(mouth, bridgeOut); const mdA = Math.atan2(md[1], md[0]);
  const nrm: Pt = [-md[1], md[0]];
  const len = dist(mouth, bridgeOut);
  const pt = (along: number, across: number): Pt => [mouth[0] + md[0] * along + nrm[0] * across, mouth[1] + md[1] * along + nrm[1] * across];
  const shops = [P('RowShop'), P('RowShop'), P('CivShop'), P('RowShop'), P('CivWarehouse')];
  const houses = [P('TownHouse'), P('SuburbHouse'), P('TownHouse'), P('CivCottage'), P('SuburbRanch'), P('CivHouse')];
  const fp: Record<string, { d: number; f: number; civ: boolean }> = {
    [P('RowShop')]: { d: 19, f: 30, civ: false }, [P('TownHouse')]: { d: 20, f: 16, civ: false }, [P('SuburbHouse')]: { d: 16, f: 24, civ: false }, [P('SuburbRanch')]: { d: 17, f: 29, civ: false },
    [P('CivShop')]: { d: 20, f: 28, civ: true }, [P('CivWarehouse')]: { d: 23, f: 35, civ: true }, [P('CivCottage')]: { d: 15, f: 18, civ: true }, [P('CivHouse')]: { d: 17, f: 23, civ: true },
  };
  // buildings along a straight street: both sides, facing the street
  const along = (street: Pt[], kinds: string[], setback: number, gap: number): void => {
    const l = polyLength(street);
    for (const side of [-1, 1]) {
      let s = 20;
      while (s < l - 20) {
        const kind = kinds[Math.floor(rng() * kinds.length)] as string; const f = fp[kind] as { d: number; f: number; civ: boolean };
        // a settlement building's frontage is across its heading, a civilian one's long side is along it
        const half = f.civ ? f.d : f.f; const deep = f.civ ? f.f : f.d;
        const { p, t: u } = alongPoly(street, s + half); const nn: Pt = [-u[1], u[0]];
        const centre: Pt = [p[0] + nn[0] * side * (setback + deep), p[1] + nn[1] * side * (setback + deep)];
        // the facade faces the street: heading from the building toward the street
        const head = Math.atan2(-nn[1] * side, -nn[0] * side);
        const angle = f.civ ? Math.atan2(u[1], u[0]) : head;
        // a lot a crossing street takes is skipped by a short step, so the frontage resumes on the far side instead of losing a whole building's width
        const wanted = rng() > 0.1;
        s += wanted && !m.place(kind, centre, { r: half, rc: deep, angle, gap: 3, skip: ['lane', 'road'] }) ? 8 : 2 * half + gap;
      }
    }
  };
  // cross streets and parallel streets (west half; the east half is its image)
  const streets: [Pt, Pt][] = []; const built: [Pt, Pt][] = [];
  const mainCurve = catmull(MAIN, 8);
  let from = 0; mainCurve.forEach((q, i) => { if (dist(q, mouth) < dist(mainCurve[from] as Pt, mouth)) from = i; });
  const street = mainCurve.slice(from + 4);
  // one cross street at the middle of Main Street's frontage: more of them leave no block wide enough for a 60 wide row shop between two 44 wide roads
  { const { p, t } = alongPoly(street, polyLength(street) * 0.5); const n: Pt = [-t[1], t[0]]; streets.push([add(p, n, -210), add(p, n, 210)]); }
  for (const off of [-170, 170]) streets.push([pt(len * 0.08, off), pt(len * 0.92, off)]);
  const town = (p: Pt): boolean => dist(p, BASE) > 745 && distPoly(p, RIVER) > 170 && hyp(toLocal(p, C, A_ANG)[0] / (POOL.rx + 70), toLocal(p, C, A_ANG)[1] / (POOL.ry + 90)) > 1;
  for (const [a, b] of streets) {
    // keep only the stretch of the street inside the town's bounds
    const pts: Pt[] = []; const n = Math.ceil(dist(a, b) / 10);
    for (let i = 0; i <= n; i++) { const p = lerpPt(a, b, i / n); if (town(p)) pts.push(p); }
    if (pts.length < 6) continue;
    const s0 = pts[0] as Pt; const s1 = pts[pts.length - 1] as Pt;
    for (const [p0, p1] of [[s0, s1], [sym(s0), sym(s1)]] as [Pt, Pt][]) m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type: 'u2050.road.Asphalt', points: [p0, p1], tight: false });
    built.push([s0, s1]);
  }
  // every street is on the map before any building is placed: the road rule (kit) refuses a building on a road drawn later
  // Main Street's frontage, along the road itself from the mouth to the bridge
  // the landmarks first, so the frontage fills in around them: each one tries its spots in order and stands as a 180-degree pair or not at all
  const facing = (side: number): number => Math.atan2(-nrm[1] * side, -nrm[0] * side); // front toward Main Street
  landmark(m, P('Church'), 36, [0.52, 0.42, 0.62, 0.34].flatMap((t) => [1, -1].map((sd) => ({ p: pt(len * t, sd * 112), angle: facing(sd) }))));
  landmark(m, P('GasStation'), 36, [0.12, 0.2, 0.28, 0.36, 0.7, 0.8].flatMap((t) => [78, 92].flatMap((off) => [1, -1].map((sd) => ({ p: pt(len * t, sd * off), angle: facing(sd) })))));
  landmark(m, P('WaterTower'), 18, [0.4, 0.55, 0.3, 0.68].flatMap((t) => [1, -1].map((sd) => ({ p: pt(len * t, sd * 240), angle: 0 }))));
  landmark(m, P('GrainElevator'), 66, [0.3, 0.45, 0.6, 0.2].flatMap((t) => [-1, 1].map((sd) => ({ p: pt(len * t, sd * 320), angle: mdA }))));
  // the police and fire stations stand on Main Street itself (front to the road, like the shops), each as a pair
  for (const [tpl, r, depth, ts] of [[P('PoliceStation'), 22, 16, [0.62, 0.7, 0.78, 0.86, 0.54]], [P('FireStation'), 19, 13, [0.46, 0.38, 0.3, 0.22]]] as [string, number, number, number[]][]) {
    for (const { p, angle } of ts.flatMap((t) => [1, -1].map((sd) => ({ p: pt(len * t, sd * (40 + depth + 3)), angle: facing(sd) })))) if (pair(m, tpl, p, angle, { r, gap: 6, skip: ['lane', 'road'] })) break;
  }
  along(street, shops, 40, 6);
  along(street.map(sym), shops, 40, 6);
  for (const [s0, s1] of built) { along([s0, s1], houses, 18 + 6, 8); along([sym(s0), sym(s1)], houses, 18 + 6, 8); }
  // parked cars at the kerbs
  const kerbs = [0.18, 0.31, 0.47, 0.62, 0.74];
  for (const t of kerbs) for (const side of [-1, 1]) {
    if (rng() < 0.45) continue;
    const p = pt(len * t, side * 28); const tp = rng() < 0.7 ? P('CarSedan') : P('CarTruck');
    for (const q of [p, sym(p)]) m.place(tp, q, { r: 15, rc: 6, angle: mdA, gap: 2, solid: false, skip: ['lane', 'road'] });
  }
  // wrecks at the bridgeheads and craters' worth of rubble stand-ins (cars)
  for (const [bx, by] of [[0, 0]] as [number, number][]) void bx, void by;
  for (const head of [BRIDGES[0]!.from, BRIDGES[1]!.from]) for (let k = 0; k < 4; k++) {
    const a = rng() * 6.28; const d = 50 + rng() * 40;
    m.place(P('CarWreck'), [head[0] + Math.cos(a) * d, head[1] + Math.sin(a) * d], { r: 13, rc: 8, angle: rng() * 6.28, gap: 4, skip: ['lane', 'road', 'bridge'] });
  }
  civicTown(m, { mouth, md, nrm, len, pt, facing, street, built });
}

// ───────────────────────────────────────────────────────────── civic life (solar.io, 2026-12-05: supermarket, hospital, police and fire stations, street lights, stop lights, parks, power, water, windmills)
// Everything below is placed as a pair: a prop and its 180-degree image (angle + PI), or not at all. The paint it needs is collected in CIVIC and laid in paintSurfaces.
let CIVIC: { lots: Pt[][]; paths: Pt[][] } = { lots: [], paths: [] };

/** The Hospital landmark's own scale (`MapSrcObjectV0.scale`; solar.io, 2026-12-05: it reads small beside a tank). Set at the end of `scenery`, after everything else is laid at the template's size, so no other piece of the map moves (the decor's rng and
 *  piece counter run as they did); only the hospital's own hedge ring and bench ring are laid again, round the scaled footprint. The sim scales the footprint with it. */
const HOSPITAL_SCALE = 1.6;
const HOSPITAL_SEED = 2812;

/** Places a prop and its image, or neither. Returns whether the pair stands. */
function pair(m: HeroMap, template: string, p: Pt, angle: number, o: { r: number; rc?: number; gap?: number; skip?: string[]; blocking?: boolean; solid?: boolean; uid?: [string, string]; scale?: number }): boolean {
  const n = m.objects.length;
  const { uid, ...rest } = o;
  if (!m.place(template, p, { ...rest, angle, ...(uid === undefined ? {} : { uid: uid[0] }) })) return false;
  if (!m.place(template, sym(p), { ...rest, angle: angle + Math.PI, ...(uid === undefined ? {} : { uid: uid[1] }) })) { m.objects.length = n; return false; }
  return true;
}

/** The next uid whose traffic-light half is `half` (0: the cycle starts at once, 1: half a cycle late). A light's phase is a function of its uid (liveTown.signalOffset), so the map picks uids that make a junction's two lights opposite. */
function uidWithHalf(m: HeroMap, half: 0 | 1): string {
  for (let i = 0; i < 64; i++) { const u = m.uid('o'); if ((signalOffset(u) === 0 ? 0 : 1) === half) return u; }
  throw new Error('no uid with the wanted traffic-light half');
}

interface Frame { mouth: Pt; md: Pt; nrm: Pt; len: number; pt: (along: number, across: number) => Pt; facing: (side: number) => number; street: Pt[]; built: [Pt, Pt][] }

/** True when a building's footprint (the kit's table) is within `margin` of the point: a parked car or a lamp post must not stand in a house. */
function overBuilding(m: HeroMap, p: Pt, margin: number): boolean {
  return m.objects.some((o) => { const f = footOf(o.template, o.scale); return f !== undefined && Math.abs((o.pos as Pt)[0] - p[0]) < 70 && Math.abs((o.pos as Pt)[1] - p[1]) < 70 && distBox(p, o.pos as Pt, o.angle, f) < margin; });
}

function civicTown(m: HeroMap, f: Frame): void {
  const rc = rngOf(4417);
  const { pt, nrm, facing } = f;
  const aOf = (p: Pt): number => (p[0] - f.mouth[0]) * f.md[0] + (p[1] - f.mouth[1]) * f.md[1];
  const cOf = (p: Pt): number => (p[0] - f.mouth[0]) * nrm[0] + (p[1] - f.mouth[1]) * nrm[1];

  // ── the supermarket on the south-east edge of the town, its car park between it and the side street: paving, two rows of bays (nose to the store, some empty)
  for (const a of [290, 255, 325, 215, 360]) {
    const cF = -352; const store = pt(a, cF - 26);
    if (!pair(m, P('Supermarket'), store, facing(-1), { r: 34, rc: 30, gap: 6 })) continue;
    const lot = [pt(a - 62, cF - 4), pt(a + 62, cF - 4), pt(a + 62, cF + 90), pt(a - 62, cF + 90)];
    CIVIC.lots.push(lot, [pt(a - 8, cF + 90), pt(a + 8, cF + 90), pt(a + 8, -190), pt(a - 8, -190)]); // the park, and a drive out to the side street
    for (let row = 0; row < 2; row++) for (let k = -3; k <= 3; k++) {
      if (rc() < 0.3) continue;
      const q = pt(a + k * 16, cF + 16 + row * 46);
      if (overBuilding(m, q, 12)) continue;
      const head = Math.atan2(nrm[1], nrm[0]) + (row === 0 ? Math.PI : 0) + (rc() < 0.2 ? Math.PI : 0);
      pair(m, rc() < 0.75 ? P('CarSedan') : P('CarTruck'), q, head, { r: 12, rc: 6, gap: 1, solid: false });
    }
    for (const sa of [-66, 66]) pair(m, P('StreetLight'), pt(a + sa, cF + 46), facing(-1) + Math.PI, { r: 2, blocking: false, gap: 1 });
    break;
  }

  // ── the hospital at the north-west edge of the town, and the park beside it with walks to the cross street
  const cross = f.built[0] as [Pt, Pt];
  const crossEnd = cOf(cross[0]) > cOf(cross[1]) ? cross[0] : cross[1];
  const aJ = aOf(crossEnd);
  hospital: for (const a of [aJ - 140, aJ - 165, aJ - 115]) for (const c of [345, 372]) if (pair(m, P('Hospital'), pt(a, c), facing(1), { r: 36, rc: 30, gap: 6 })) break hospital;
  park: for (const a of [aJ + 110, aJ + 140, aJ + 80]) for (const c of [340, 370]) {
    const g = pt(a, c);
    if (!pair(m, P('ParkGazebo'), g, rc() * 6.28, { r: 14, gap: 8 })) continue;
    const pg = pt(a - 58, c - 12);
    pair(m, P('Playground'), pg, Math.atan2(g[1] - pg[1], g[0] - pg[0]) - Math.PI / 2, { r: 16, gap: 4 });
    // trees round the lawn and a few on it
    for (let k = 0; k < 11; k++) { const th = (k / 11) * Math.PI * 2 + 0.3; const rr = 92 + (k % 3) * 8; const q: Pt = [g[0] + Math.cos(th) * rr - 20, g[1] + Math.sin(th) * rr * 0.8]; pair(m, rc() < 0.6 ? P('TreeOak') : P('TreeBirch'), q, rc() * 6.28, { r: 6, gap: 6, skip: ['lane'] }); }
    for (const [da, dc] of [[26, 30], [24, -34], [-18, 40]] as [number, number][]) pair(m, P('TreeBirch'), pt(a + da, c + dc), rc() * 6.28, { r: 5, gap: 6 });
    const loop: Pt[] = Array.from({ length: 25 }, (_, i) => { const th = (i / 24) * Math.PI * 2; return [g[0] + Math.cos(th) * 40, g[1] + Math.sin(th) * 40] as Pt; });
    CIVIC.paths.push(loop, [pt(a, c - 40), crossEnd], [pt(a - 38, c - 6), pg]);
    break park;
  }

  // ── street lights, staggered along Main Street and the side streets, a little off the carriageway
  const roads = m.roads.map((r) => ({ pts: r.points as Pt[], half: roadHalf(r.type) + 3 }));
  const onRoad = (q: Pt): boolean => roads.some((r) => distPoly(q, r.pts) < r.half);
  const lamp = (street: Pt[], spacing: number, off: number): void => {
    const l = polyLength(street);
    for (let i = 0, s = spacing / 2; s < l - 14; i++, s += spacing / 2) {
      const { p, t } = alongPoly(street, s); const side = i % 2 === 0 ? 1 : -1; const n: Pt = [-t[1], t[0]];
      const q: Pt = [p[0] + n[0] * side * off, p[1] + n[1] * side * off];
      if (onRoad(q) || overBuilding(m, q, off > 24 ? 5 : 2)) continue;
      if (m.objects.some((o) => /Car/.test(o.template) && dist(o.pos as Pt, q) < 13)) continue;
      pair(m, P('StreetLight'), q, Math.atan2(-n[1] * side, -n[0] * side), { r: 2, blocking: false, gap: 0 });
    }
  };
  lamp(f.street, 56, 25);
  for (const [a, b] of f.built) lamp([a, b], 84, 21.5);
  // ── traffic lights at the junction of Main Street and the cross street: two lights on opposite corners facing opposite ways, with opposite signal halves; the other half of the map copies the pair
  const { p: J, t: jt } = alongPoly(f.street, polyLength(f.street) * 0.5); const jn: Pt = [-jt[1], jt[0]];
  for (const off of [22, 23, 25]) {
    const corner = (sa: number, sc: number): Pt => [J[0] + jt[0] * sa * off + jn[0] * sc * off, J[1] + jt[1] * sa * off + jn[1] * sc * off];
    const a = corner(1, 1); const b = corner(-1, -1);
    if (onRoad(a) || onRoad(b) || overBuilding(m, a, 1) || overBuilding(m, b, 1)) continue;
    const ua: [string, string] = [uidWithHalf(m, 0), uidWithHalf(m, 0)];
    const ub: [string, string] = [uidWithHalf(m, 1), uidWithHalf(m, 1)];
    if (pair(m, P('TrafficLight'), a, Math.atan2(J[1] - a[1], J[0] - a[0]), { r: 2, blocking: false, gap: 1, uid: ua }) && pair(m, P('TrafficLight'), b, Math.atan2(J[1] - b[1], J[0] - b[0]), { r: 2, blocking: false, gap: 1, uid: ub })) break;
  }
}

/** The outskirts: the power plant on open ground, the water treatment by the river, a row of wind turbines, a windmill at each farmstead. */
function civicFar(m: HeroMap): void {
  const tryAt = (template: string, spots: [number, number, number][], o: { r: number; rc?: number; gap?: number }): void => { for (const [x, y, a] of spots) if (pair(m, template, [x, y], a, { gap: 10, ...o })) return; };
  tryAt(P('PowerPlant'), [[1800, 870, 0.4], [1850, 930, 0.4], [1760, 960, 0.4], [1900, 860, 0.4], [1700, 1000, 0.4]], { r: 62, rc: 56 });
  // the water treatment on the bank of the upstream river, off the sand: the nearest dry spot 130 to 150 from the river's middle
  const wspots: [number, number, number][] = [];
  for (let i = 2; i < RIVER.length / 2 - 2; i += 2) {
    const a = RIVER[i] as Pt; const t = unit(RIVER[i - 1] as Pt, RIVER[i + 1] as Pt); const n: Pt = [-t[1], t[0]];
    for (const side of [-1, 1]) for (const off of [130, 150]) { const q = add(a, n, side * off); if (dist(q, [900, 2200]) < 500) wspots.push([q[0], q[1], Math.atan2(-n[1] * side, -n[0] * side)]); }
  }
  wspots.sort((x, y) => dist([x[0], x[1]], [900, 2200]) - dist([y[0], y[1]], [900, 2200]));
  tryAt(P('WaterTreatment'), wspots, { r: 26, rc: 24 });
  // a short row of turbines on open ground, well apart
  let n = 0;
  for (const [x, y] of [[1990, 740], [2070, 790], [2150, 840], [2230, 880], [2000, 690]] as [number, number][]) { if (n >= 4) break; if (pair(m, P('WindTurbine'), [x, y], 0.3, { r: 14, rc: 12, gap: 40 })) n++; }
  // a windmill by each farmstead (the image of the first)
  const c0 = S(250, 1560);
  for (const [dx, dy] of [[40, -48], [100, -30], [-40, -52], [20, 70], [-110, 40]] as [number, number][]) if (pair(m, P('FarmWindmill'), [c0[0] + dx, c0[1] + dy], 0.6, { r: 10, rc: 8, gap: 6, skip: ['lane', 'road'] })) break;
}

/** Places a hand-placed landmark and its 180-degree image at the first spot where both fit (the kit's keep-clear, overlap and road rules apply). Returns whether it stood. */
function landmark(m: HeroMap, template: string, r: number, spots: { p: Pt; angle: number }[]): boolean {
  for (const { p, angle } of spots) {
    const n = m.objects.length;
    if (!m.place(template, p, { r, angle, gap: 6 })) continue;
    if (m.place(template, sym(p), { r, angle: angle + Math.PI, gap: 6 })) return true;
    m.objects.length = n; // the image did not fit: take the first back (its reserved disc stays, which only keeps the spot open)
  }
  return false;
}

// ── Mill Island: warehouses and the dock yard
function elevator(m: HeroMap, rng: () => number): void {
  const at = (u: number, v: number): Pt => [C[0] + A[0] * u + B[0] * v, C[1] + A[1] * u + B[1] * v];
  // a silo block: warehouses in a row along the river on the north-east half, the head house (apartment block) tall at the end of the island
  const skip = ['lane', 'road', 'isle', 'bridge'];
  m.place(P('CivWarehouse'), at(-62, 62), { r: 35, rc: 20, angle: A_ANG, gap: 2, skip });
  m.place(P('CivWarehouse'), at(62, 62), { r: 35, rc: 20, angle: A_ANG, gap: 2, skip });
  m.place(P('CivWarehouse'), at(-62, -62), { r: 35, rc: 20, angle: A_ANG, gap: 2, skip });
  m.place(P('CivWarehouse'), at(62, -62), { r: 35, rc: 20, angle: A_ANG, gap: 2, skip });
  m.place(P('CivBlock'), at(125, -70), { r: 22, rc: 20, angle: A_ANG, gap: 2, skip });
  m.place(P('CivBlock'), at(-125, -70), { r: 22, rc: 20, angle: A_ANG, gap: 2, skip });
  for (const [u, v] of [[-195, 40], [195, -40], [-100, -85], [100, 85]] as [number, number][]) m.place(P('CarWreck'), at(u, v), { r: 13, rc: 6, angle: rng() * 6.28, skip, gap: 2 });
  for (const [u, v] of [[-205, 0], [205, 0], [0, 100], [0, -100]] as [number, number][]) m.place(P('BushTall'), at(u, v), { r: 7, blocking: false, skip });
}

// ───────────────────────────────────────────────────────────── output
export function writeCalderFord(outDir: string): { objects: number; folder: string } {
  const m = buildCalderFord();
  const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
  const files = encodeFolder(folder, { deflate: (b: Uint8Array) => new Uint8Array(deflateSync(b, { level: 9 })) });
  mkdirSync(outDir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(outDir, name), bytes);
  if (process.env['HERO_DEBUG'] !== undefined) console.log([...m.refused].filter(([k]) => /Shop|Warehouse|Block|Barn|House|Sedan|Truck|Farm|Cottage|Ranch/.test(k)).map(([k, v]) => k + ' ' + v).join('\n'));
  return { objects: m.objects.length, folder: outDir };
}

/** Where base 1's mouths are: the centre of each opening, its bearing from the base, the clear width between the round ends of the bluff, the unit vectors pointing out of the pocket and across the opening, and the half length of a line that spans it. The tests close and open these. */
export function mouthGates(): { centre: Pt; bearing: number; clear: number; out: Pt; across: Pt; reach: number }[] {
  return MOUTHS.map((m) => {
    const b = deg(m.bearing);
    return { centre: polar(m.bearing, m.radius), bearing: m.bearing, clear: m.clear, out: [Math.cos(b), Math.sin(b)] as Pt, across: [-Math.sin(b), Math.cos(b)] as Pt, reach: m.clear / 2 + CAP + 4 };
  });
}
export { STARTS as START_POSITIONS };

/** The fixed camera spots of the plan (section 5): where the screenshots are taken, so every revision is judged from the same places. */
export const SPOTS = [
  { id: 'p1-pocket', at: [720, 720], zoom: 520 },
  { id: 'p1-main-mouth', at: [1000, 990], zoom: 520 },
  { id: 'bridgehead', at: [1460, 1400], zoom: 520 },
  { id: 'mill-island', at: [1600, 1600], zoom: 760 },
  { id: 'nw-ford', at: [430, 2450], zoom: 760 },
  { id: 'zoomed-out', at: [1600, 1600], zoom: 'max' },
] as const;

// ───────────────────────────────────────────────────────────── scenery (solar.io, 2026-12-05: modern towns carry thousands of small objects)
// Render-only clutter from the kit (docs/plans/map-props-art.md 8), placed after everything else so it dresses what is there: yards, street furniture, farm walls, industrial yards, the fighting
// ground. Sim objects are at their cap, so none of it is an object: it is the map source's `decor` list. Everything is generated for one half of the map and placed as a 180-degree pair
// (`DecorPlacer.pair`), so the map stays point-symmetric. The road rule of the buildings applies to every piece, and nothing stands in a mouth, on a lane, at a ford or in the pockets' yards.
const CLUTTER_SEED = 4417;
const SQ = (p: Pt): boolean => p[0] < SIZE / 2 - 0.01 || (Math.abs(p[0] - SIZE / 2) <= 0.01 && p[1] < SIZE / 2);

function scenery(m: HeroMap): void {
  let rng = rngOf(CLUTTER_SEED);
  const pick = <T>(l: readonly T[]): T => l[Math.floor(rng() * l.length)] as T;
  const dp = new DecorPlacer(m, { minHeight: WATER_LEVEL + 1.5 });
  const mouths = mouthCentres();
  const mouthAll = [...mouths, ...mouths.map(sym)];
  const lanes = m.lanes.map((l) => l.points);
  dp.clear('mouth', (p, r) => mouthAll.some((c, i) => dist(p, c) < (MOUTHS[i % MOUTHS.length] as Mouth).clear / 2 + 36 + r));
  dp.clear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 12 + r));
  dp.clear('ford', (p, r) => FORD_AT.some((f) => dist(p, f) < 60 + r));
  dp.clear('yard', (p) => STARTS.some((s) => dist(p, s) < 215));
  dp.clear('bluff', (p, r) => ridgeAt(RIDGE, p).d < CAP + 2 + r * 0.5, { rocksOk: true });
  const loc = (o: { pos: Pt | [number, number]; angle: number }, x: number, y: number): Pt => { const c = Math.cos(o.angle); const s = Math.sin(o.angle); return [o.pos[0] + x * c - y * s, o.pos[1] + x * s + y * c]; };
  const nameOf = (o: { template: string }): string => o.template.split('.').pop() as string;
  const mine = m.objects.filter((o) => SQ(o.pos as Pt));
  const OUT = (a: number): number => a; // headings are placed as they are

  // ── yards: a hedge or picket fence round each house with a gap on the street side, a mailbox at the kerb, bins and planters at the walls
  const HOUSES = /^(TownHouse|SuburbHouse|SuburbRanch|CivCottage|CivHouse|Farmhouse)$/;
  for (const o of mine.filter((x) => HOUSES.test(nameOf(x)))) {
    const [fa, fc] = footOf(o.template, o.scale) as readonly [number, number];
    // the yard: side fences close to the walls (a shared one where two houses stand 8 apart), the back a little further, and the front a short fence with a gate on the path
    const road = dp.nearestRoad(o.pos as Pt, 90);
    const hedge = rng() < 0.55;
    const sides: { a: Pt; b: Pt; gate: boolean }[] = [
      { a: [fa + 3, -(fc + 4.5)], b: [fa + 3, fc + 4.5], gate: true }, { a: [fa + 3, fc + 4.5], b: [-fa - 9, fc + 4.5], gate: false },
      { a: [-fa - 9, fc + 4.5], b: [-fa - 9, -(fc + 4.5)], gate: false }, { a: [-fa - 9, -(fc + 4.5)], b: [fa + 3, -(fc + 4.5)], gate: false },
    ];
    for (const s of sides) {
      const pts = [loc(o as never, s.a[0], s.a[1]), loc(o as never, s.b[0], s.b[1])];
      const len = dist(pts[0] as Pt, pts[1] as Pt);
      const tpl = !hedge && len >= 44 ? 'PicketFence' : 'Hedge';
      const unitLen = tpl === 'PicketFence' ? 40 : 24;
      const lead = 2.5 + Math.max(0, (len - 5) % unitLen) / 2;
      dp.line(tpl, pts, { lead, ...(s.gate ? { gapAt: (_s: number, p: Pt) => dist(p, lerpPt(pts[0] as Pt, pts[1] as Pt, 0.5)) < 11 } : {}) });
    }
    // the mailbox at the kerb, its door to the street
    if (road !== null && dist(road.q, o.pos as Pt) < 110) {
      const tan: Pt = [-road.out[1], road.out[0]];
      mailbox: for (const off of [4.8, 7, 10, 14, 19]) for (const lat of [0, fc + 8, -(fc + 8), fc + 16, -(fc + 16)]) {
        if (dp.pair('Mailbox', add2(add2(road.q, road.out, road.half + 4 + off), tan, lat), Math.atan2(-road.out[1], -road.out[0]))) break mailbox;
      }
    }
    // bins and planters inside the yard, at the sides and the door
    const sideY = (rng() < 0.5 ? 1 : -1) * (fc + 3.5);
    dp.pair(pick(['TrashBin', 'TrashBin', 'TrashBags']), loc(o as never, -fa * 0.4, sideY), rng() * 6.28);
    if (rng() < 0.4) dp.pair(pick(['PropaneTank', 'Crate', 'Barrel']), loc(o as never, -fa - 3, -sideY * 0.5), rng() * 6.28);
    if (!/^Civ|Farm/.test(nameOf(o))) for (const sd of [-1, 1]) if (rng() < 0.8) dp.pair('Planter', loc(o as never, fa + 2.6, sd * 6), o.angle + Math.PI / 2);
  }

  // ── compounds: industry behind picket fence or concrete barriers, the civic buildings in hedges, each with a gate on the side that faces the road
  const compound = (o: { pos: readonly number[]; angle: number; template: string }, tpl: string, e: number): void => {
    const [fa, fc] = footOf(o.template, o.scale) ?? ({ Church: [26, 20], GrainElevator: [38, 38] } as Record<string, readonly [number, number]>)[nameOf(o)] ?? [20, 20];
    const A = fa + e; const B = fc + e;
    const road = dp.nearestRoad(o.pos as Pt, 140);
    const facing = road === null ? 0 : Math.atan2(road.q[1] - o.pos[1], road.q[0] - o.pos[0]) - o.angle;
    const sides: { a: Pt; b: Pt; n: number }[] = [
      { a: [A, -B], b: [A, B], n: 0 }, { a: [A, B], b: [-A, B], n: Math.PI / 2 }, { a: [-A, B], b: [-A, -B], n: Math.PI }, { a: [-A, -B], b: [A, -B], n: -Math.PI / 2 },
    ];
    const gate = sides.reduce((best, sd) => (Math.cos(sd.n - facing) > Math.cos(best.n - facing) ? sd : best), sides[0] as typeof sides[number]);
    for (const sd of sides) {
      const pts = [loc(o as never, sd.a[0], sd.a[1]), loc(o as never, sd.b[0], sd.b[1])];
      const mid = lerpPt(pts[0] as Pt, pts[1] as Pt, 0.5);
      dp.line(tpl, pts, { lead: 2.5, gapAt: (_s: number, p: Pt) => (sd === gate && dist(p, mid) < 16) || rng() < 0.04 });
    }
  };
  for (const o of mine) {
    const nm = nameOf(o);
    if (/^(CivWarehouse|CivBlock)$/.test(nm)) compound(o as never, 'PicketFence', 13);
    else if (nm === 'PowerPlant') compound(o as never, 'ConcreteBarrier', 14);
    else if (/^(WaterTreatment|GrainElevator)$/.test(nm)) compound(o as never, 'PicketFence', 12);
    else if (/^(Hospital|Church|PoliceStation|FireStation|Supermarket)$/.test(nm)) compound(o as never, 'Hedge', 9);
    else if (/^(RowShop|CivShop)$/.test(nm)) compound(o as never, 'PicketFence', 7);
  }

  /** A small group of clutter round a point, as it collects at a wall or a kerb. */
  const cluster = (c: Pt, n: number, kinds: readonly string[], spread: number): void => {
    for (let k = 0; k < n; k++) { const a = rng() * 6.28; const d = rng() * spread; dp.pair(pick(kinds), [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d], rng() * 6.28); }
  };
  // ── streets: poles at a regular spacing, benches, planters, bins and hydrants along the kerbs of the streets that have frontage
  const frontage = (p: Pt): boolean => m.objects.some((o) => footOf(o.template, o.scale) !== undefined && Math.abs((o.pos as Pt)[0] - p[0]) < 60 && Math.abs((o.pos as Pt)[1] - p[1]) < 60);
  const walk = (pts: readonly Pt[], step: number, fn: (p: Pt, t: Pt, n: Pt, i: number, s: number) => void): void => {
    const len = polyLength(pts);
    for (let s = step / 2, i = 0; s < len; s += step, i++) { const { p, t } = alongPoly(pts, s); if (SQ(p)) fn(p, t, [-t[1], t[0]], i, s); }
  };
  const FURN = ['Bench', 'Planter', 'TrashBin', 'Planter', 'Hydrant', 'Bench', 'Planter', 'TrashBags'] as const;
  for (const r of m.roads) {
    const asphalt = r.type.endsWith('Asphalt'); const half = roadHalf(r.type); const pts = r.points as Pt[];
    const kerb = half + 4 + 5.5;
    // poles: both sorts of road, a regular spacing, one side then the other
    walk(pts, asphalt ? 46 : 80, (p, _t, n, i) => { const side = i % 2 === 0 ? 1 : -1; dp.pair('UtilityPole', add2(p, n, side * (half + 4 + 6)), Math.atan2(n[1], n[0]) + (side > 0 ? Math.PI : 0)); });
    if (asphalt) {
      // a front-garden hedge behind the furniture, with a gap now and then for a path
      for (const side of [1, -1]) {
        const edge = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)] as Pt; const b = pts[Math.min(pts.length - 1, i + 1)] as Pt; const t = unit(a, b); return add2(p, [-t[1], t[0]], side * (half + 4 + 10)); });
        dp.line(rng() < 0.5 ? 'Hedge' : 'PicketFence', edge, { lead: 2.5, gapAt: (_s: number, p: Pt) => !frontage(p) || rng() < 0.12 });
      }
      walk(pts, 8, (p, t, n, i) => {
        if (!frontage(p)) return;
        for (const side of [1, -1]) {
          const tpl = FURN[(i * 3 + (side > 0 ? 0 : 5)) % FURN.length] as string;
          if (rng() < 0.2) continue;
          const q = add2(p, n, side * (kerb + (tpl === 'Bench' ? 1 : 0)));
          dp.pair(tpl, q, tpl === 'Bench' || tpl === 'Planter' ? Math.atan2(t[1], t[0]) + (tpl === 'Bench' && side > 0 ? Math.PI : 0) : rng() * 6.28);
        }
      });
      walk(pts, 120, (p, _t, n, i) => { if (frontage(p)) dp.pair('UtilityBox', add2(p, n, (i % 2 === 0 ? 1 : -1) * (kerb + 3)), Math.atan2(n[1], n[0])); });
    } else {
      // rural roads: a hedgerow or a dry stone wall on each side, with a gap at a gate now and then
      for (const side of [1, -1]) {
        const edge = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)] as Pt; const b = pts[Math.min(pts.length - 1, i + 1)] as Pt; const t = unit(a, b); return add2(p, [-t[1], t[0]], side * (half + 4 + 5)); });
        const tpl = rng() < 0.5 ? 'Hedge' : 'StoneWall';
        const gates = [rng() * 90 + 60, rng() * 90 + 300, rng() * 90 + 560, rng() * 90 + 800, rng() * 90 + 1100, rng() * 90 + 1500, rng() * 90 + 1900];
        dp.line(tpl, edge, { lead: 2.5, gapAt: (s: number) => gates.some((g) => Math.abs(s - g) < 15) || rng() < 0.03 });
      }
    }
    // litter on the verges, in small groups: bins, crates, tyres and rubble at the road edge, more of it where there are buildings
    walk(pts, 17, (p, _t, n) => {
      if (rng() > (frontage(p) ? 0.7 : 0.3)) return;
      const side = rng() < 0.5 ? 1 : -1;
      cluster(add2(p, n, side * (half + 4 + 5 + rng() * 8)), 2 + Math.floor(rng() * 3), asphalt ? ['TrashBin', 'TrashBags', 'Crate', 'Barrel', 'Pallet'] : ['Barrel', 'Crate', 'Tyre', 'RubbleHeap', 'Pallet'], 7);
    });
  }

  // ── clusters round buildings: yards of crates, pallets, barrels and propane at the industry and the farms, benches and planters at the civic buildings
  const around = (o: { pos: readonly number[]; angle: number; template: string }, kinds: readonly string[], n: number, off: number): void => {
    const [fa, fc] = footOf(o.template, o.scale) ?? [14, 14];
    const A = fa + off; const B = fc + off; const per = 4 * (A + B);
    for (let k = 0; k < n; k++) {
      let d = ((k + rng() * 0.8) / n) * per; let x: number; let y: number; let out: number;
      if (d < 2 * B) { x = A; y = -B + d; out = 0; } else if ((d -= 2 * B) < 2 * A) { x = A - d; y = B; out = Math.PI / 2; } else if ((d -= 2 * A) < 2 * B) { x = -A; y = B - d; out = Math.PI; } else { d -= 2 * B; x = -A + d; y = -B; out = -Math.PI / 2; }
      const tpl = pick(kinds); const along = o.angle + out + Math.PI / 2;
      dp.pair(tpl, loc({ pos: o.pos as Pt, angle: o.angle }, x + (rng() - 0.5) * 3, y + (rng() - 0.5) * 3), /Bench|Planter|Pallet|Crate|ConcreteBarrier|UtilityBox/.test(tpl) ? along : rng() * 6.28);
    }
  };
  const YARD = ['Crate', 'Pallet', 'Barrel', 'PropaneTank', 'Crate', 'TrashBags', 'Tyre', 'Pallet', 'Barrel'] as const;
  const CLUSTERS: [RegExp, readonly string[], number, number][] = [
    [/^(CivWarehouse|CivBlock)$/, YARD, 16, 5], [/^PowerPlant$/, [...YARD, 'UtilityBox', 'UtilityBox', 'PropaneTank'], 34, 5], [/^WaterTreatment$/, [...YARD, 'UtilityBox'], 14, 5],
    [/^GrainElevator$/, [...YARD, 'Barrel'], 22, 6], [/^GasStation$/, ['PropaneTank', 'TrashBin', 'Crate', 'Tyre', 'Barrel'], 10, 6], [/^Supermarket$/, ['TrashBags', 'Crate', 'Pallet', 'TrashBin', 'Pallet'], 18, 5],
    [/^Hospital$/, ['Bench', 'Planter', 'TrashBin', 'Planter', 'Bench'], 12, 5], [/^Church$/, ['Bench', 'Planter', 'Planter', 'Hydrant'], 10, 5], [/^(PoliceStation|FireStation)$/, ['Planter', 'Hydrant', 'TrashBin', 'ConcreteBarrier'], 8, 4],
    [/^(Barn|Farmhouse)$/, ['Pallet', 'Tyre', 'Barrel', 'Crate', 'TrashBags', 'PropaneTank', 'Pallet', 'Barrel'], 20, 6], [/^WaterTower$/, ['UtilityBox', 'Crate', 'Pallet'], 6, 5],
    [/^ParkGazebo$/, ['PicnicTable', 'Bench', 'TrashBin', 'Bench', 'Planter'], 8, 7], [/^Playground$/, ['Bench', 'TrashBin', 'Planter', 'Bench', 'PicnicTable'], 10, 6],
    [/^(RowShop|CivShop)$/, ['TrashBin', 'TrashBags', 'Crate', 'Planter', 'Pallet'], 8, 4], [/^FarmWindmill$/, ['Pallet', 'Barrel', 'Crate'], 4, 5],
    [/^(TownHouse|SuburbHouse|SuburbRanch|CivCottage|CivHouse)$/, ['Planter', 'TrashBin', 'Barrel', 'Crate', 'TrashBags', 'Pallet', 'PropaneTank'], 9, 3],
  ];
  for (const o of mine) for (const [re, kinds, n, off] of CLUSTERS) if (re.test(nameOf(o))) around(o as never, kinds, n, off);

  // ── farms: a dry stone wall round every field with a gate in each side, and a walled farmyard
  for (const f of FIELDS) for (const c of [f.c, sym(f.c)]) {
    if (!SQ(c)) continue;
    const r = rectPts(c, f.w + 22, f.h + 22, f.a);
    for (let i = 0; i < 4; i++) {
      const a = r[i] as Pt; const b = r[(i + 1) % 4] as Pt; const len = dist(a, b); const gate = len * (0.25 + rng() * 0.5);
      dp.line('StoneWall', [a, b], { lead: 2.5, gapAt: (s: number) => Math.abs(s - gate) < 18 || rng() < 0.05 });
    }
  }
  for (const c0 of [S(250, 1560), sym(S(250, 1560))]) {
    if (!SQ(c0)) continue;
    const yard = rectPts([c0[0] + 25, c0[1] + 25], 250, 200, 0);
    for (let i = 0; i < 4; i++) { const a = yard[i] as Pt; const b = yard[(i + 1) % 4] as Pt; const gate = dist(a, b) * 0.5; dp.line('StoneWall', [a, b], { lead: 2.5, gapAt: (s: number) => Math.abs(s - gate) < 20 }); }
  }

  // ── the fighting ground: sandbag arcs and concrete barriers on the shoulders of the base mouths and at the bridgeheads and fords, rubble round them
  const arc = (c: Pt, r: number, from: number, to: number, tpl: string, tangent = true): void => {
    const len = DECOR_LEN[tpl] as number; const step = len / r;
    for (let a = from; a < to; a += step * 1.04) dp.pair(tpl, [c[0] + Math.cos(a + step / 2) * r, c[1] + Math.sin(a + step / 2) * r], a + step / 2 + (tangent ? Math.PI / 2 : 0));
  };
  const heap = (c: Pt, rMin: number, rMax: number, n: number, kinds: readonly string[]): void => {
    for (let k = 0; k < n; k++) { const a = rng() * 6.28; const d = rMin + rng() * (rMax - rMin); dp.pair(pick(kinds), [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d], rng() * 6.28); }
  };
  const BASE_OF = BASE;
  mouths.forEach((c, i) => {
    const mc = MOUTHS[i] as Mouth; const out = Math.atan2(c[1] - BASE_OF[1], c[0] - BASE_OF[0]); const R = mc.clear / 2 + 36 + 9;
    for (const side of [1, -1]) {
      // a sandbag nest on each shoulder, behind it crates and barrels, and a concrete barrier line
      arc(c, R, out + side * 0.2 - (side < 0 ? 0.55 : 0), out + side * 0.2 + (side > 0 ? 0.55 : 0), 'Sandbags');
      arc(c, R + 24, out + side * 0.5 - (side < 0 ? 0.4 : 0), out + side * 0.5 + (side > 0 ? 0.4 : 0), 'ConcreteBarrier');
      const shoulder: Pt = [c[0] + Math.cos(out + side * 0.5) * (R + 12), c[1] + Math.sin(out + side * 0.5) * (R + 12)];
      heap(shoulder, 4, 26, 7, ['Crate', 'Barrel', 'RubbleHeap', 'Pallet', 'Tyre']);
    }
    heap(c, R + 14, R + 90, 12, ['RubbleHeap', 'RubbleHeap', 'Tyre', 'TrashBags', 'Barrel']);
  });
  for (const b of BRIDGES) for (const [head, other] of [[b.from, b.to], [b.to, b.from]] as [Pt, Pt][]) {
    if (!SQ(head)) continue;
    const ax = Math.atan2(head[1] - other[1], head[0] - other[0]); // from the bridge outwards
    const outer = dist(head, C) > 200;
    for (const side of [1, -1]) {
      arc(head, outer ? 62 : 56, ax + side * 0.55 - (side < 0 ? 0.9 : 0), ax + side * 0.55 + (side > 0 ? 0.9 : 0), 'Sandbags');
      arc(head, outer ? 84 : 76, ax + side * 0.7 - (side < 0 ? 0.7 : 0), ax + side * 0.7 + (side > 0 ? 0.7 : 0), 'ConcreteBarrier');
    }
    heap(head, 34, 130, outer ? 26 : 12, ['RubbleHeap', 'RubbleHeap', 'Crate', 'Barrel', 'Tyre', 'TrashBags', 'Pallet']);
  }
  for (const f of FORD_AT) {
    if (!SQ(f)) continue;
    for (let q = 0; q < 4; q++) arc(f, 84, q * Math.PI / 2 + 0.3, q * Math.PI / 2 + 1.2, 'Sandbags');
    heap(f, 70, 190, 22, ['RubbleHeap', 'Tyre', 'Crate', 'Barrel', 'TrashBags']);
  }
  // each pocket: a few supply dumps inside a sandbag nest (a dump with no nest round it reads as litter in an open field, solar.io 2026-12-05)
  for (let k = 0; k < 14; k++) {
    const a = rng() * 6.28; const d = 235 + rng() * 310; const c: Pt = [BASE_OF[0] + Math.cos(a) * d, BASE_OF[1] + Math.sin(a) * d];
    cluster(c, 3 + Math.floor(rng() * 3), ['Crate', 'Barrel', 'Pallet', 'PropaneTank', 'Crate'], 7);
    const a0 = rng() * 6.28; arc(c, 17, a0, a0 + 3.4, 'Sandbags');
  }
  // the town: groups of small clutter on the verges and by the buildings
  for (let k = 0; k < 9000; k++) {
    const p: Pt = [60 + rng() * (SIZE / 2 + 40), 60 + rng() * (SIZE - 120)];
    if (!SQ(p)) continue;
    // only where people live and work: clutter strewn along country roads and across fields reads as litter
    if (!frontage(p)) continue;
    if (rng() > 0.35) continue;
    cluster(p, 2 + Math.floor(rng() * 4), ['Crate', 'Barrel', 'Pallet', 'Tyre', 'TrashBags', 'RubbleHeap', 'TrashBin', 'Crate'], 8);
  }
  void OUT;
  // ── the hospital at its own scale: its clutter is taken back and laid again round the larger footprint, from an rng of its own
  const hospitals = m.objects.filter((o) => nameOf(o) === 'Hospital');
  const oldFoot = footOf('u2050.prop.Hospital') as readonly [number, number];
  dp.remove((d) => hospitals.some((h) => distBox(d.pos as Pt, h.pos as Pt, h.angle, oldFoot) < 22));
  for (const h of hospitals) { (h as { scale?: number }).scale = HOSPITAL_SCALE; dp.rescale(h); }
  const mainRng = rng; rng = rngOf(HOSPITAL_SEED);
  for (const h of hospitals.filter((x) => SQ(x.pos as Pt))) { compound(h as never, 'Hedge', 9); around(h as never, ['Bench', 'Planter', 'TrashBin', 'Planter', 'Bench'], Math.round(12 * HOSPITAL_SCALE), 5); }
  rng = mainRng;
  bluffRocks(m, dp);
  if (process.env['HERO_DEBUG'] !== undefined) console.log(`decor ${m.decor.length}`, [...dp.refused].map(([k, v]) => `${k} ${v}`).join(', '));
}
// ───────────────────────────────────────────────────────────── bluff rocks (Track R: real rock geometry where the heightmap shows rock)
// Scans of real rock (Poly Haven, CC0; `props-decor.json`) drawn as decor: on the faces of each base's bluff (the steep cells), as a rim along the crest, as outcrops on its top, and as scree at
// its foot. Never on the level ground away from a cliff, never on a road, lane, mouth or ford (the zones of `scenery` still hold), never perched on a small rise. Placed on base 1's bluff and
// mirrored by `pair`, with a generator of their own, so the rest of the decor is the same as it was.
const ROCK_SEED = 9031;
const STEEP = 4; // a ground step of this many units across one cell: the cells the sim calls cliff are steeper still, the texture reads as rock from here
export const ROCK_STEEP = STEEP;
function bluffRocks(m: HeroMap, dp: DecorPlacer): void {
  const rng = rngOf(ROCK_SEED);
  const span = (a: number, b: number): number => a + (b - a) * rng();
  const segs = bluff1.filter((s) => s.length > 1);
  const lens = segs.map((s) => polyLength(s)); const total = lens.reduce((a, b) => a + b, 0);
  /** A point of the bluff line, a given distance to one side of it. */
  const at = (d: number, side: number): { p: Pt; out: Pt } => {
    let s = rng() * total; let k = 0;
    while (k < segs.length - 1 && s > (lens[k] as number)) { s -= lens[k] as number; k++; }
    const { p, t } = alongPoly(segs[k] as Pt[], s);
    const out: Pt = [-t[1] * side, t[0] * side];
    return { p: [p[0] + out[0] * d, p[1] + out[1] * d], out };
  };
  const steepAround = (p: Pt, reach: number): boolean => {
    for (let a = 0; a < 8; a++) for (const k of [0.5, 1]) if (m.slopeAt(p[0] + Math.cos(a * 0.785) * reach * k, p[1] + Math.sin(a * 0.785) * reach * k) >= STEEP) return true;
    return m.slopeAt(p[0], p[1]) >= STEEP;
  };
  // the faces: blocks half buried in the steep cells (a face is 38 wide; a block fills a third to three quarters of it), a slab now and then
  for (let k = 0; k < Math.round(total / 6); k++) {
    const { p, out } = at(span(CREST + 4, CAP - 4), rng() < 0.5 ? 1 : -1);
    if (m.slopeAt(p[0], p[1]) < STEEP) continue;
    dp.pair(rng() < 0.8 ? 'CliffRock' : 'CliffSlab', p, Math.atan2(out[1], out[0]) + span(-0.8, 0.8), { scale: Math.round(span(0.5, 0.85) * 100) / 100 });
  }
  // the crest: a rim of larger blocks along the top edge, and a few outcrops of slab on the top itself, the only high ground of the map
  for (let k = 0; k < Math.round(total / 22); k++) {
    const { p, out } = at(span(CREST - 4, CREST + 3), rng() < 0.5 ? 1 : -1);
    dp.pair(rng() < 0.5 ? 'CliffRock' : 'CliffSlab', p, Math.atan2(out[1], out[0]) + span(-0.6, 0.6), { scale: Math.round(span(0.8, 1.3) * 100) / 100 });
  }
  for (let k = 0; k < Math.round(total / 60); k++) {
    const { p } = at(span(-4, 4), 1);
    dp.pair(rng() < 0.6 ? 'CliffSlab' : 'CliffRock', p, span(0, 6.28), { scale: Math.round(span(1, 1.45) * 100) / 100 });
  }
  // the foot: loose scree where the slope runs out, in small groups
  for (let k = 0; k < Math.round(total / 14); k++) {
    const { p: c } = at(span(CAP - 2, CAP + 26), rng() < 0.5 ? 1 : -1);
    const n = 2 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const q: Pt = [c[0] + span(-16, 16), c[1] + span(-16, 16)];
      if (m.slopeAt(q[0], q[1]) > 3 || !steepAround(q, 46)) continue;
      dp.pair('Scree', q, span(0, 6.28), { scale: Math.round(span(0.9, 1.7) * 100) / 100 });
    }
  }
}
const add2 = (a: Pt, b: Pt, k: number): Pt => [a[0] + b[0] * k, a[1] + b[1] * k];
