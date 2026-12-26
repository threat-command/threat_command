// Saltreach, the third hero map and the first four-player one (docs/plans/hero-maps.md, map 03). Written to `content/maps/core/saltreach/` by
//   npm run maps:hero -- saltreach
// The layout is concept A, "Four Quays" (solar.io's pick of the concept review): a round harbour with a lighthouse on a rock fills the middle of a 4,800 square map, and four arms of water run from it to the
// four corners. Each arm opens into a dock basin that wraps a headland, and each headland is a base. A base has two causeways across its basin (about 110 degrees apart), each landing on a quay it shares
// with one neighbour: a town square, warehouses, a warehouse pier and a gantry crane. The quays join only by a swing bridge over each arm.
//
// The design is drawn once for P1's quarter (south-west) and the West Quay beside it, in the concept's screen frame, and every field is evaluated at a point and at its three quarter-turn images
// (`rotK`), so the map is four-fold symmetric (`c4`) by construction. World coordinates: x east, y north; the concept's y runs down the page, so `S(x, y)` turns a sketch point into a world point.
// P1 is south-west, P2 north-west, P3 north-east, P4 south-east (clockwise); the k-th start is the first turned k quarter circles clockwise.
//
// Art: the landmarks (map-03 step 4) are the GantryCrane on each quay edge, the Lighthouse on the central rock and the FishingBoats beached on the arm banks (Tripo models, map-props-art.md 4.4), and
// the warehouse pier (two of the kit's warehouses on each pier, no new model). Each carries a name starting `landmark.` (`LANDMARKS`).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { encodeFolder } from '../../../packages/mapkit/src';
import { DecorPlacer, HeroMap, alongPoly, catmull, clamp, dist, distPoly, garrisonCivic, halfTurn, hyp, mix, noise2, moveArmedObjectives, placeObjectives, pointInPoly, polyLength, rngOf, smooth, unit } from './kit';
import type { ObjectiveSite, ObjectiveSymmetry, Pt, Tree } from './kit';

export const SIZE = 4800;
export const MOUTHS_PER_BASE = 2;
const CTR: Pt = [SIZE / 2, SIZE / 2];
const T = (type: string): string => `u2050.terrain.${type}`;
const P = (name: string): string => `u2050.prop.${name}`;
const rad = (d: number): number => (d * Math.PI) / 180;
const r1 = (v: number): number => Math.round(v * 10) / 10;
const rp = (p: Pt): Pt => [r1(p[0]), r1(p[1])];

// ───────────────────────────────────────────────────────────── the frame
/** A sketch point (y down the page) as a world point. */
export const S = (x: number, y: number): Pt => [x, SIZE - y];
/** A point turned `k` quarter circles clockwise about the centre of the map (k = 0 is the point itself). */
export function rotK(p: Pt, k: number): Pt {
  let x = p[0]; let y = p[1];
  for (let i = 0; i < (((k % 4) + 4) % 4); i++) { const dx = x - CTR[0]; const dy = y - CTR[1]; x = CTR[0] + dy; y = CTR[1] - dx; }
  return [x, y];
}
/** The four images of a point, the point first. */
export const orbit = (p: Pt): Pt[] => [p, rotK(p, 1), rotK(p, 2), rotK(p, 3)];
const turnAngle = (a: number, k: number): number => a - (k * Math.PI) / 2;

export const BASE: Pt = S(800, 4000);
export const START_POSITIONS: Pt[] = [0, 1, 2, 3].map((k) => rotK(BASE, k));
/** A point `r` from P1 at a sketch bearing (degrees, 0 east, 90 south on the page, as the concept's `pol`). */
const polar = (deg: number, r: number, o: Pt = BASE): Pt => [o[0] + r * Math.cos(rad(deg)), o[1] - r * Math.sin(rad(deg))];
/** A point on the diagonal from the centre toward P1 (`along`), moved `across` toward P2's side. */
const U: Pt = [-Math.SQRT1_2, -Math.SQRT1_2];
const V: Pt = [-Math.SQRT1_2, Math.SQRT1_2];
const diag = (along: number, across = 0): Pt => [CTR[0] + U[0] * along + V[0] * across, CTR[1] + U[1] * along + V[1] * across];

/** The two supply docks of P1's pocket (the other pockets hold their quarter turns): behind the seawall, between the mouths. */
export const HOME_DOCKS: Pt[] = [polar(290, 400), polar(340, 400)];
export const BASE_H = 60;
export const WATER_LEVEL = 57.5;
const BED = 44;

// ───────────────────────────────────────────────────────────── the harbour
const HARBOUR_R = 640;
const harbourR = (th: number): number => HARBOUR_R + 46 * Math.sin(4 * th + 0.3) + 14 * Math.sin(8 * th + 1.0);
const ARM_HALF = 190;
const NECK_HALF = 98;
const NECK_AT = 1060;
const armHalf = (along: number): number => mix(ARM_HALF, NECK_HALF, 1 - smooth(0, 170, Math.abs(along - NECK_AT)));
const BASIN_R = 720;
const BASIN_HALF = 150;
const wobR = (t: number): number => 14 * Math.sin(rad(t) * 5 + 0.7) + 8 * Math.sin(rad(t) * 9 + 2);
const coastOff = (t: number): number => 310 + 26 * Math.sin(t / 310 + 0.4) + 16 * Math.sin(t / 117 + 1.3) - 60 * (Math.exp(-((t / 600) ** 2)) + Math.exp(-(((SIZE - t) / 600) ** 2)));

/** The sea off the south edge: positive in the water (the other three edges are its images). */
const seaSD = (q: Pt): number => coastOff(q[0]) - q[1];
const harbourSD = (q: Pt): number => harbourR(Math.atan2(q[1] - CTR[1], q[0] - CTR[0])) - hyp(q[0] - CTR[0], q[1] - CTR[1]);
const armSD = (q: Pt): number => {
  const dx = q[0] - CTR[0]; const dy = q[1] - CTR[1];
  const along = dx * U[0] + dy * U[1]; const across = dx * V[0] + dy * V[1];
  if (along < 480 || along > 1620) return -999;
  return armHalf(along) - Math.abs(across);
};
/** The dock basin round P1's headland: an arc from the west round the north and east to the south. */
const basinSD = (q: Pt): number => {
  const dx = q[0] - BASE[0]; const dy = q[1] - BASE[1];
  const r = hyp(dx, dy); if (r < 400 || r > 1000) return -999;
  const th = ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360; // sketch bearing
  if (th > 84 && th < 186) return -999;
  return BASIN_HALF - Math.abs(r - (BASIN_R + wobR(th)));
};
const waterSD = (q: Pt): number => Math.max(seaSD(q), harbourSD(q), armSD(q), basinSD(q));

// the lighthouse rock in the middle of the harbour
const ISLE_R = 180;
const isleSD = (q: Pt): number => ISLE_R + 16 * Math.sin(4 * Math.atan2(q[1] - CTR[1], q[0] - CTR[0]) + 0.2) + 8 * Math.sin(8 * Math.atan2(q[1] - CTR[1], q[0] - CTR[0]) + 1) - hyp(q[0] - CTR[0], q[1] - CTR[1]);

// ───────────────────────────────────────────────────────────── the mouths: a causeway over each basin, a gap in the seawall
const CLEAR = 224;
const MOUTH_DEG = [260, 370];
const WALL_R = 576; // the wall stands on the basin's shore bank, so no beach is left outside it for a unit to walk round the gap
const WALL_W = 64;
const CAUSEWAY: [Pt, Pt][] = MOUTH_DEG.map((d) => [polar(d, 500), polar(d, 960)]);
const CAUSEWAY_HALF = 112;
const gapHalf = (WALL_R: number): number => ((CLEAR + WALL_W) / 2 / WALL_R) * (180 / Math.PI);
/** The seawall arcs round P1, with a gap at each mouth. */
const WALL_ARCS: Pt[][] = (() => {
  const g = gapHalf(WALL_R); const cuts = [222, ...MOUTH_DEG.flatMap((m) => [m - g, m + g]), 408]; const out: Pt[][] = [];
  for (let i = 0; i < cuts.length; i += 2) { const a = cuts[i] as number; const b = cuts[i + 1] as number; const n = Math.max(2, Math.ceil((b - a) / 3)); out.push(Array.from({ length: n + 1 }, (_, j) => { const th = mix(a, b, j / n); return polar(th, WALL_R + wobR(th)); })); }
  return out;
})();
const wallDist = (q: Pt): number => {
  const r = hyp(q[0] - BASE[0], q[1] - BASE[1]); if (r < 440 || r > 700) return Infinity;
  let d = Infinity; for (const a of WALL_ARCS) d = Math.min(d, distPoly(q, a)); return d;
};
const WALL_H = 14;
/** The centre of each of P1's mouths, in the world: the middle of the gap in the seawall. */
export const MOUTH_CENTRES: Pt[] = MOUTH_DEG.map((d) => polar(d, WALL_R + wobR(d)));
const MOUTHS_ALL: Pt[] = START_POSITIONS.flatMap((_, k) => MOUTH_CENTRES.map((c) => rotK(c, k)));

// ───────────────────────────────────────────────────────────── the quay (West Quay, between P1 and P2; the others are its quarter turns)
const WSQ: Pt = S(1260, 2400);
const QUAY_POLY: Pt[] = ([[1130, 2400], [1190, 2120], [1330, 1930], [1530, 1840], [1720, 1990], [1800, 2400], [1720, 2810], [1530, 2960], [1330, 2870], [1190, 2680]] as [number, number][]).map(([x, y]) => S(x, y));
const SQUARE_R = 130;
const PIER: [Pt, Pt] = [S(1700, 2400), S(2070, 2400)];
const PIER_HALF = 62;
/** The supply dock at the harbour end of each pier (c4, one per pier): on the deck's centre line, its back to the head. */
export const PIER_DOCK: Pt = S(2030, 2400);
/** The two supply docks on the central island, a half-turn pair on the west-east axis either side of the lighthouse (neutral; built only with `islandDocks`). */
export const ISLAND_DOCKS: Pt[] = [[CTR[0] - 90, CTR[1]], [CTR[0] + 90, CTR[1]]];
const PIER_DECK = 59.1;
// the swing bridge over P1's arm: two decks, each end on a quay
const BR_REACH = 150;
const BR_B1 = diag(NECK_AT, BR_REACH); // the West Quay end
const BR_B2 = diag(NECK_AT, -BR_REACH); // the South Quay end
const DECK_OFF = 40;
export const SWING_BRIDGES: { from: Pt; to: Pt }[] = [1, -1].map((s) => ({ from: [BR_B1[0] + U[0] * DECK_OFF * s, BR_B1[1] + U[1] * DECK_OFF * s] as Pt, to: [BR_B2[0] + U[0] * DECK_OFF * s, BR_B2[1] + U[1] * DECK_OFF * s] as Pt }));
/** The pier deck: positive on it, falling away at 3 a unit beyond its edge and its head. */
const pierSD = (q: Pt): number => {
  if (q[0] < PIER[0][0] - 30 || q[0] > PIER[1][0] + 30) return -999;
  return Math.min(PIER_HALF - Math.abs(q[1] - PIER[0][1]), q[0] - PIER[0][0], PIER[1][0] - q[0]);
};

/** The terrain height at a world point, for the whole map: every feature of P1's quarter evaluated at the point and its three images. */
function heightField(p: Pt): number {
  const imgs = orbit(p);
  // water: the largest signed distance to any of the four copies of the sea, harbour, arms and basins
  let sd = -999; let causeway = Infinity; let wall = Infinity; let pier = -999; let isle = -999;
  for (const q of imgs) {
    sd = Math.max(sd, waterSD(q)); isle = Math.max(isle, isleSD(q)); pier = Math.max(pier, pierSD(q));
    for (const [a, b] of CAUSEWAY) { const d = distSegP(q, a, b); if (d < causeway) causeway = d; }
    wall = Math.min(wall, wallDist(q));
  }
  // land: gentle swell, flat round every start
  const noise = (q: Pt): number => 1.1 * noise2(11, q[0], q[1], 240) + 0.5 * noise2(12, q[0], q[1], 85);
  const ns = imgs.map(noise).sort((a, b) => a - b); const swell = (ns[0] as number) * 0.25 + (ns[1] as number) * 0.25 + (ns[2] as number) * 0.25 + (ns[3] as number) * 0.25;
  const dStart = Math.min(...START_POSITIONS.map((s) => dist(p, s)));
  let h = BASE_H + swell * 1.6 * smooth(180, 300, dStart);
  if (sd > -60) h = Math.min(h, mix(BASE_H, BED, smooth(-10, 70, sd)));
  if (causeway < 140) h = Math.max(h, causeway <= CAUSEWAY_HALF ? BASE_H : mix(BASE_H, BED, smooth(CAUSEWAY_HALF, CAUSEWAY_HALF + 35, causeway)));
  if (pier > -30) h = Math.max(h, PIER_DECK - Math.max(0, -pier) * 3);
  if (isle > -40) h = Math.max(h, mix(BED, BASE_H + 4, smooth(-30, 40, isle)));
  if (wall < 70) h = Math.max(h, BASE_H + WALL_H * (1 - smooth(WALL_W / 2 - 14, WALL_W / 2 + 8, wall)));
  return h;
}
function distSegP(p: Pt, a: Pt, b: Pt): number {
  const vx = b[0] - a[0]; const vy = b[1] - a[1]; const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : clamp(((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2, 0, 1);
  return hyp(p[0] - (a[0] + vx * t), p[1] - (a[1] + vy * t));
}
/** The signed distance into the water at a world point (positive in it). */
const wetAt = (p: Pt): number => Math.max(...orbit(p).map(waterSD));
/** True where the seawall stands (forced impassable). */
export const isWall = (p: Pt): boolean => Math.min(...orbit(p).map(wallDist)) <= WALL_W / 2 + 2;
const onCauseway = (p: Pt): boolean => orbit(p).some((q) => CAUSEWAY.some(([a, b]) => distSegP(q, a, b) <= CAUSEWAY_HALF + 6));
/** The pier deck (positive on it). */
const onPier = (p: Pt): number => Math.max(...orbit(p).map(pierSD));

// ───────────────────────────────────────────────────────────── roads
const JB1: Pt = [BR_B1[0] + V[0] * 70, BR_B1[1] + V[1] * 70];
const JB2: Pt = [BR_B2[0] - V[0] * 70, BR_B2[1] - V[1] * 70];
/** West Quay's ring road: from the south swing bridge round the square to the north one (P2's arm). */
const RING: Pt[] = [JB1, S(1360, 2700), WSQ, S(1360, 2100), rotK(JB2, 1)];
const ROAD_NORTH: Pt[] = [BASE, polar(260, 300), polar(260, 560), polar(260, 950), S(720, 2810), S(980, 2560), WSQ];
const ROAD_EAST: Pt[] = [BASE, polar(370, 300), polar(370, 560), polar(370, 950), S(2010, 4050), S(2240, 3820), rotK(WSQ, 3)];
const MAIN_ST: Pt[] = [WSQ, S(1520, 2400), S(1700, 2400)];
const QUAY_RD: Pt[] = [S(1560, 1960), S(1530, 2200), S(1520, 2400), S(1530, 2600), S(1560, 2840)];

// ───────────────────────────────────────────────────────────── the capturable structures (docs/plans/2050-objectives-build.md sections 3 and 4)
// Two of each, as a half-turn pair on a bisector between two neighbouring bases: a point on the west axis is as far from P1 as from P2, and its image on the east axis is as far from P3 and P4, so
// every start has the same nearest distance to each type (spread 0). The axes are the harbour's middle: the ring road crosses each one, a pier runs along it into the lake with the warehouse pier
// at its tip, and the quay props stand beside it, so the only clear stretch is the outer shore, 1,500 to 2,000 from the centre. The cannon takes the west and east shore at 1,580, the war
// factory the north and south shore at 1,800 (a sector on from the cannon), and the solar towers the west and east edge at 2,020. The drone tower has no room on the shore, so it stands on the
// north and south piers, 710 from the centre and 40 off the axis (spread 3.8%). The plan's 35% to 60% band cannot hold with the lake in the middle of it, so the band here runs from 25% to
// 85% of the start ring. The four-fold group is the garrison picker's (two orbits of four civic buildings: two per start).
const OBJECTIVE_FIELD = { sym: halfTurn(SIZE), starts: START_POSITIONS, band: [0.25, 0.85] as const };
const QUARTER: ObjectiveSymmetry = { fold: 4, image: rotK };
/** A site on the west axis `d` from the centre, turned `k` quarter circles (0 west, 1 north), facing the same way from the centre. */
const onAxis = (role: ObjectiveSite['role'], d: number, k: number): ObjectiveSite => ({ role, at: rotK([CTR[0] - d, CTR[1]], k), angle: turnAngle(0, k) });
const OBJECTIVE_SITES: ObjectiveSite[] = [onAxis('cannon', 1580, 0), onAxis('factory', 1800, 1), onAxis('solar', 2020, 0), { role: 'droneTower', at: rotK([1690, 2440], 1), angle: turnAngle(0, 1) }];

// ───────────────────────────────────────────────────────────── the build
/** The two docks on the central rock are on by default (solar.io, 2026-12-06: the island stays water-locked, hover and air units only). The rock is ringed by water, so they are marked `waterLocked` and the analyser skips `supply-unreachable` for them; `islandDocks: false` leaves them out. */
export function buildSaltreach(opts: { islandDocks?: boolean } = {}): HeroMap {
  const m = new HeroMap({
    id: 'u2050.saltreach', title: 'Saltreach', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.temperate', size: SIZE, border: 30, base: BASE_H, seed: 1203,
    description: 'A harbour town on a rocky coast. A round harbour with a lighthouse fills the middle; four arms of water wrap four headlands, one base on each. Each base has two causeways onto the quays it shares with its neighbours, and the quays meet only at the swing bridges.',
    textures: [
      { type: T('Meadow'), tilesAcross: 4 }, { type: T('MossyGrass'), tilesAcross: 4 }, { type: T('Dirt'), tilesAcross: 4 }, { type: T('Gravel'), tilesAcross: 4 }, { type: T('Sand'), tilesAcross: 4 },
      { type: T('Rock'), tilesAcross: 4 }, { type: T('Cliff'), tilesAcross: 4 }, { type: T('Cobble'), tilesAcross: 2 }, { type: T('Paving'), tilesAcross: 2 }, { type: T('Path'), tilesAcross: 4 },
    ],
  });
  const rng = rngOf(33);

  // ── ground: the height of every sample, then the cells forced shut (the seawall)
  m.forSamples((k, x, y) => { m.height[k] = heightField([x, y]); });
  // the lighthouse rock is a reef: forced shut, so no island of clear ground is left cut off from the starts
  // and the shore bank round each pocket (the strip of land at the water's edge outside the seawall, which a unit could walk round the gap on), except on the causeways and at the mouths
  m.forCells((k, x, y) => {
    const p: Pt = [x, y];
    if (isWall(p) || Math.max(...orbit(p).map(isleSD)) > 0) { m.block[k] = 1; return; }
    if (Math.min(...START_POSITIONS.map((s) => dist(p, s))) < 780 && wetAt(p) > -16 && !onCauseway(p) && MOUTHS_ALL.every((c) => dist(p, c) > 110)) m.block[k] = 1;
  });
  canon4(m.height, m.sx); canon4(m.block, m.sx - 1);
  m.traceWater(WATER_LEVEL, null);

  // ── roads (Asphalt in the towns, Gravel on the causeways), each with its three turns; the swing bridges and their approaches
  const road = (type: string, ctrl: Pt[], steps = 8, turns = [0, 1, 2, 3]): void => {
    const a = catmull(ctrl, steps);
    for (const k of turns) m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type, points: a.map((q) => rp(rotK(q, k))), tight: false });
  };
  road('u2050.road.Gravel', ROAD_NORTH);
  road('u2050.road.Gravel', ROAD_EAST);
  road('u2050.road.Asphalt', RING, 8);
  road('u2050.road.Asphalt', MAIN_ST, 6);
  road('u2050.road.Asphalt', QUAY_RD, 8);
  for (const s of [1, -1]) {
    road('u2050.road.Gravel', [[BR_B1[0] + U[0] * DECK_OFF * s, BR_B1[1] + U[1] * DECK_OFF * s], JB1], 2);
    road('u2050.road.Gravel', [[BR_B2[0] + U[0] * DECK_OFF * s, BR_B2[1] + U[1] * DECK_OFF * s], JB2], 2);
  }
  for (let k = 0; k < 4; k++) SWING_BRIDGES.forEach((b, i) => m.bridges.push({ uid: `b${String(m.bridges.length + 1).padStart(2, '0')}`, template: 'u2050.bridge.Span', from: rp(rotK(b.from, k)), to: rp(rotK(b.to, k)), name: i === 0 ? `swing-bridge.${k + 1}` : null }));

  // ── supply: two inside each pocket (behind the seawall, between the mouths), two on each quay, every one off the roads
  const homeDocks: Pt[] = HOME_DOCKS;
  const quayDocks: Pt[] = [S(1460, 2240), S(1460, 2560)];
  for (const d of [...homeDocks, ...quayDocks, PIER_DOCK]) for (let k = 0; k < 4; k++) { const q = rotK(d, k); m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: rp(q), z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(q, 50); }
  // the island pair is a half-turn pair (two docks cannot be four-fold), so it is the one place the map is only c2
  if (opts.islandDocks !== false) for (const q of ISLAND_DOCKS) { m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: rp(q), z: 0, angle: 0, owner: 'neutral', name: null, waterLocked: true }); m.reserve(q, 50); }
  START_POSITIONS.forEach((s) => m.players.push({ start: s, team: null }));

  // ── the AI's lanes, far end first, for target 1 (P1); target t is the same lane turned t - 1 quarter circles
  const centreLane: Pt[] = [rotK(WSQ, 1), rotK(BR_B1, 1), rotK(BR_B2, 1), S(1360, 2100), WSQ, S(980, 2560), S(720, 2810), polar(260, 950), polar(260, 560), polar(260, 300)];
  const flankLane: Pt[] = [rotK(WSQ, 2), rotK(BR_B2, 3), rotK(BR_B1, 3), rotK(S(1360, 2700), 3), rotK(WSQ, 3), S(2240, 3820), S(2010, 4050), polar(370, 950), polar(370, 560), polar(370, 300)];
  for (let t = 0; t < 4; t++) for (const [role, ctrl] of [['center', centreLane], ['flank', flankLane], ['backdoor', flankLane]] as [string, Pt[]][]) m.lanes.push({ role, target: t + 1, points: ctrl.map((q) => rp(rotK(q, t))) });

  // ── the capturable structures, registered before any prop or decor so those keep clear of them
  placeObjectives(m, OBJECTIVE_FIELD, OBJECTIVE_SITES);

  paintGround(m);
  dress(m, rng);
  addDecals(m);
  paintSurfaces(m);
  canon4(m.paint, m.sx);
  scenery(m);
  garrisonCivic(m, { sym: QUARTER, starts: START_POSITIONS, perStart: 2 });
  moveArmedObjectives(m, OBJECTIVE_FIELD, [
    { role: 'cannon', at: [2365, 900] },
    { role: 'droneTower', at: [820, 2374], angle: -1.571 }, // 36 off the west lane (now run out to x 640) and 75 off the straight shortest route: it covers both
  ]);
  return m;
}

/** Makes an `n` x `n` raster exactly four-fold symmetric: the sample (i, j) turned a quarter circle clockwise is (j, n - 1 - i); every sample of an orbit takes the value of the lowest-indexed one. */
function canon4(a: Uint8Array | Float64Array, n: number): void {
  const c = n - 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const at = [[i, j], [j, c - i], [c - i, c - j], [c - j, i]] as const;
    const me = j * n + i; if (at.some(([a2, b2]) => b2 * n + a2 < me)) continue;
    const v = a[me] as number;
    for (const [a2, b2] of at) a[b2 * n + a2] = v;
  }
}

// ───────────────────────────────────────────────────────────── paint
const [S_MEADOW, S_MOSS, S_DIRT, S_GRAVEL, S_SAND, S_ROCK, S_CLIFF, S_COBBLE, S_PAVING, S_PATH] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const snoise = (seed: number, p: Pt, scale: number): number => { const v = orbit(p).map((q) => noise2(seed, q[0], q[1], scale)).sort((a, b) => a - b); return ((v[0] as number) + (v[1] as number) + (v[2] as number) + (v[3] as number)) / 4; };
const inQuay = (p: Pt): boolean => orbit(p).some((q) => pointInPoly(q, QUAY_POLY));
const inSquare = (p: Pt): boolean => orbit(p).some((q) => dist(q, WSQ) < SQUARE_R + 6 * noise2(3, q[0], q[1], 40));

function paintGround(m: HeroMap): void {
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y];
    m.paint[k] = snoise(21, p, 200) > 0.22 ? S_MOSS : S_MEADOW;
    const dBase = Math.min(...START_POSITIONS.map((s) => dist(p, s)));
    const edge = 150 + 26 * noise2(8, x, y, 70);
    if (dBase < edge) m.paint[k] = snoise(14, p, 45) > 0.08 ? S_PATH : S_DIRT;
    if (dBase < 100 + 14 * noise2(10, x, y, 60)) m.paint[k] = S_DIRT;
    if (dBase < 78 + 12 * noise2(9, x, y, 50)) m.paint[k] = snoise(15, p, 38) > -0.12 ? (snoise(16, p, 30) > 0.2 ? S_GRAVEL : S_PATH) : S_DIRT;
    const sd = wetAt(p); const sea = Math.max(...orbit(p).map(seaSD));
    // the coast: a rocky shore on the open sea, shingle and sand on the harbour and basins
    if (sea > -70 && snoise(5, p, 60) > -0.1 - Math.max(0, sea + 70) * 0.004) m.paint[k] = snoise(6, p, 50) > 0.1 ? S_CLIFF : S_ROCK;
    if (sea > -24) m.paint[k] = S_ROCK;
    if (sd > -34 && sea <= -110) m.paint[k] = S_SAND;
    if (sd > 0) m.paint[k] = S_SAND;
    // the quays: paving, a cobbled square, a cobbled edge along the harbour
    if (inQuay(p)) m.paint[k] = S_PAVING;
    if (inSquare(p)) m.paint[k] = S_COBBLE;
    // the seawall and the causeways
    if (isWall(p)) m.paint[k] = snoise(7, p, 40) > 0.1 ? S_CLIFF : S_ROCK;
    if (onCauseway(p) && sd < 0 && sd > -200 && (m.height[k] as number) > WATER_LEVEL + 0.5) m.paint[k] = snoise(17, p, 30) > 0 ? S_GRAVEL : S_PATH;
    if (onPier(p) > 0) m.paint[k] = S_PATH;
    // the lighthouse rock
    const isle = Math.max(...orbit(p).map(isleSD));
    if (isle > -10) m.paint[k] = isle > 60 ? (snoise(8, p, 50) > 0.1 ? S_MOSS : S_ROCK) : snoise(9, p, 40) > 0.2 ? S_CLIFF : S_ROCK;
  });
}

/** Calls `fn` for every sample within the square of half side `r` about a point. */
function window(m: HeroMap, c: Pt, r: number, fn: (k: number, x: number, y: number) => void): void {
  const b = m.spec.border;
  const i0 = Math.max(0, Math.floor((c[0] - r) / 10) + b); const i1 = Math.min(m.sx - 1, Math.ceil((c[0] + r) / 10) + b);
  const j0 = Math.max(0, Math.floor((c[1] - r) / 10) + b); const j1 = Math.min(m.sy - 1, Math.ceil((c[1] + r) / 10) + b);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * m.sx + i, (i - b) * 10, (j - b) * 10);
}

/** Surfaces laid after the buildings: gravel under the warehouses, trodden earth round the houses, and a worn verge beside every road. */
function paintSurfaces(m: HeroMap): void {
  const aprons: [RegExp, number, number][] = [[/\.(CivWarehouse|CivBlock)$/, 40, S_GRAVEL], [/\.(CivCottage|TownHouse|SuburbHouse|SuburbRanch|CivHouse)$/, 26, S_PATH], [/\.(CarTruck|CarWreck)$/, 18, S_DIRT]];
  for (const o of m.objects) {
    const rule = aprons.find((a) => a[0].test(o.template)); if (rule === undefined) continue;
    const c = o.pos as Pt; const [, r, surface] = rule;
    window(m, c, r + 8, (k, x, y) => {
      const v = m.paint[k] as number;
      if ((m.height[k] as number) < WATER_LEVEL + 1.8 || v === S_SAND || v === S_ROCK || v === S_CLIFF || v === S_COBBLE) return;
      if (dist([x, y], c) < r * (0.8 + 0.25 * noise2(33, x, y, 24))) m.paint[k] = surface;
    });
  }
  // the verge: the distance to the nearest road, by stamping each segment into a grid
  const dRoad = new Float32Array(m.sx * m.sy).fill(1e6);
  for (const rd of m.roads) for (let i = 0; i + 1 < rd.points.length; i++) {
    const a = rd.points[i] as Pt; const b = rd.points[i + 1] as Pt;
    window(m, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dist(a, b) / 2 + 28, (k, x, y) => { const d = distSegP([x, y], a, b); if (d < (dRoad[k] as number)) dRoad[k] = d; });
  }
  const soft = (v: number): boolean => v === S_MEADOW || v === S_MOSS || v === S_DIRT;
  m.forSamples((k, x, y) => {
    if (!soft(m.paint[k] as number) || (m.height[k] as number) < WATER_LEVEL + 1.8) return;
    const d = dRoad[k] as number;
    if (d > 14 && d < 24 + 6 * noise2(31, x, y, 28)) m.paint[k] = S_PATH;
  });
}

// ───────────────────────────────────────────────────────────── dressing
/** A prop and its three quarter-turn images (angle - k PI/2): all four or none. Returns whether the quad stood. */
function quadPlace(m: HeroMap, template: string, p0: Pt, angle: number, o: { r: number; rc?: number; gap?: number; skip?: string[]; blocking?: boolean; name?: string; solid?: boolean }): boolean {
  const p = rp(p0); const n = m.objects.length;
  const { name, ...rest } = o;
  for (let k = 0; k < 4; k++) if (!m.place(template, rp(rotK(p, k)), { ...rest, angle: turnAngle(angle, k) })) { m.objects.length = n; return false; }
  if (name !== undefined) for (let k = 0; k < 4; k++) (m.objects[n + k] as { name: string | null }).name = `${name}.${k + 1}`;
  return true;
}

/** The landmarks (map-03 step 4, map-props-art.md 4.4): each object carries its name (`.1` to `.4` round the quarters, the lighthouse `.1` alone). */
export const LANDMARKS: { name: string; template: string; count: number; note: string }[] = [
  { name: 'landmark.gantry-crane', template: 'GantryCrane', count: 4, note: 'at the edge of each quay, its jib over the harbour' },
  { name: 'landmark.lighthouse', template: 'Lighthouse', count: 1, note: 'on the rock in the middle of the harbour' },
  { name: 'landmark.warehouse-pier', template: 'CivWarehouse', count: 8, note: 'two warehouses on a plank deck over the water, one pier per quay' },
  { name: 'landmark.fishing-boat', template: 'FishingBoat', count: 12, note: 'hauled out on the arm banks, three per quay' },
];

function dress(m: HeroMap, rng: () => number): void {
  const roadLines = m.roads.map((r) => r.points as Pt[]);
  const lanes = m.lanes.map((l) => l.points);
  const bridgeLines: [Pt, Pt][] = [0, 1, 2, 3].flatMap((k) => SWING_BRIDGES.map((b) => [rotK(b.from, k), rotK(b.to, k)] as [Pt, Pt]));
  m.keepClear('pad', (p, r) => START_POSITIONS.some((s) => dist(p, s) < 290 + r));
  m.keepClear('mouth', (p, r) => MOUTHS_ALL.some((c) => dist(p, c) < CLEAR / 2 + 36 + r));
  m.keepClear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 40 + r));
  m.keepClear('road', (p, r) => roadLines.some((rd) => distPoly(p, rd) < 19 + r));
  m.keepClear('bridge', (p, r) => bridgeLines.some(([a, b]) => distSegP(p, a, b) < 70 + r));
  m.keepClear('square', (p, r) => orbit(p).some((q) => dist(q, WSQ) < 46 + r));
  const skipTown = ['lane', 'road'];

  // ── the town: buildings along the streets, facing them. Every street is already on the map, so the kit's road rule refuses a building on one.
  const shops = [P('RowShop'), P('RowShop'), P('CivShop'), P('RowShop'), P('TownHouse')];
  const houses = [P('TownHouse'), P('SuburbHouse'), P('TownHouse'), P('CivCottage'), P('SuburbRanch'), P('CivHouse')];
  const fp: Record<string, { d: number; f: number; civ: boolean }> = {
    [P('RowShop')]: { d: 19, f: 30, civ: false }, [P('TownHouse')]: { d: 20, f: 16, civ: false }, [P('SuburbHouse')]: { d: 16, f: 24, civ: false }, [P('SuburbRanch')]: { d: 17, f: 29, civ: false },
    [P('CivShop')]: { d: 20, f: 28, civ: true }, [P('CivWarehouse')]: { d: 23, f: 35, civ: true }, [P('CivCottage')]: { d: 15, f: 18, civ: true }, [P('CivHouse')]: { d: 17, f: 23, civ: true }, [P('CivBlock')]: { d: 22, f: 22, civ: true },
  };
  const along = (street: Pt[], kinds: string[], setback: number, gap: number, sides: number[] = [-1, 1], from = 20, to = 20): void => {
    const l = polyLength(street);
    for (const side of sides) {
      let s = from;
      while (s < l - to) {
        const kind = kinds[Math.floor(rng() * kinds.length)] as string; const f = fp[kind] as { d: number; f: number; civ: boolean };
        const half = f.civ ? f.d : f.f; const deep = f.civ ? f.f : f.d;
        const { p, t: u } = alongPoly(street, s + half); const nn: Pt = [-u[1], u[0]];
        const centre: Pt = [p[0] + nn[0] * side * (setback + deep), p[1] + nn[1] * side * (setback + deep)];
        const head = Math.atan2(-nn[1] * side, -nn[0] * side);
        const angle = f.civ ? Math.atan2(u[1], u[0]) : head;
        const wanted = rng() > 0.12;
        s += wanted && !quadPlace(m, kind, centre, angle, { r: half, rc: deep, gap: 3, skip: skipTown }) ? 8 : 2 * half + gap;
      }
    }
  };
  // every back lane is registered before any building, so the road rule holds for the ring and main street too
  const backLanes = [[S(1020, 2130), S(1250, 2130)], [S(1020, 2670), S(1250, 2670)], [S(940, 2390), S(1120, 2390)]] as [Pt, Pt][];
  // the west lane runs on out to the open ground (solar.io, 2026-12-14: the drone tower must stand by a road people drive): the shortest route between the western bases is the straight line down
  // x 745, while the ring road bows round the harbour, so a tower beside this lane covers both; the lane and the tower are a half-turn pair (the north and south cannons stand where its other turns would run)
  road2(m, S(640, 2390), S(940, 2390), [0, 2]);
  for (const [a, b] of backLanes) road2(m, a, b); // every lane first, so the road rule holds for the houses of the lane before it
  const ring = catmull([JB1, ...RING.slice(1)], 8);
  const ringTown = ring.slice(6); // the part inside the quay, not the bridge approach
  along(ringTown, shops, 30, 6, [-1, 1], 30, 40);
  along(catmull(MAIN_ST, 6).slice(0, -3), shops, 30, 6, [-1, 1], 50, 20);
  along(catmull(ROAD_NORTH, 8).slice(-34), houses, 24, 8, [-1, 1], 20, 90);
  along(catmull(QUAY_RD, 8), [P('CivWarehouse'), P('CivWarehouse'), P('CivBlock'), P('CivShop')], 26, 10, [1], 20, 20);
  // back streets: gravel lanes of houses west of the ring road
  for (const [a, b] of backLanes) along([a, b], houses, 20, 8, [-1, 1], 14, 14);

  // ── landmarks: the gantry crane at the quay edge (its jib toward the middle of the harbour), the warehouse pier, the fishing boats hauled out on the arm banks
  const craneAt = S(1778, 2204); // the portal at the seaward edge of the quay paving, the jib over the beach toward the harbour
  quadPlace(m, P('GantryCrane'), craneAt, Math.atan2(CTR[1] - craneAt[1], CTR[0] - craneAt[0]), { r: 15, gap: 0, skip: skipTown, name: 'landmark.gantry-crane' });
  const pierMid = (t: number): Pt => [mix(PIER[0][0], PIER[1][0], t), PIER[0][1]];
  for (const [t, ang] of [[0.28, 0], [0.55, 0]] as [number, number][]) quadPlace(m, P('CivWarehouse'), pierMid(t), ang, { r: 35, rc: 22, gap: 2, skip: skipTown, name: 'landmark.warehouse-pier' });
  for (const [along_, across, ang] of [[780, 202, 2.2], [880, 200, 2.4], [1380, -202, 0.7]] as [number, number, number][]) quadPlace(m, P('FishingBoat'), diag(along_, across), ang, { r: 18, rc: 9, gap: 2, skip: skipTown, name: 'landmark.fishing-boat' });
  // the quay's own life: parked cars at the kerbs, a few trucks at the warehouses
  for (let k = 0; k < 14; k++) {
    const l = polyLength(ring); const { p, t } = alongPoly(ring, 120 + rng() * (l - 200)); const side = rng() < 0.5 ? -1 : 1;
    quadPlace(m, rng() < 0.7 ? P('CarSedan') : P('CarTruck'), [p[0] - t[1] * side * 30, p[1] + t[0] * side * 30], Math.atan2(t[1], t[0]), { r: 15, rc: 6, gap: 2, solid: false, skip: skipTown });
  }
  // the lighthouse on its rock (not a quad: one, in the middle)
  m.place(P('Lighthouse'), CTR, { r: 28, gap: 0, blocking: false, angle: 0 });
  (m.objects[m.objects.length - 1] as { name: string | null }).name = 'landmark.lighthouse.1';

  // ── each headland: a fence arc behind the base, scrub and stones on the rocky ground
  for (let i = 0; i < 12; i++) {
    if (i % 4 === 3) continue;
    const a = 118 + i * 7.5; const c = polar(a, 250);
    quadPlace(m, P('FenceSegment'), c, -rad(a) - Math.PI / 2, { r: 21, rc: 6, gap: 0, skip: ['pad'] });
  }
  const cover = rngOf(63);
  for (let n = 0; n < 150; n++) {
    const p: Pt = [200 + cover() * 2200, 200 + cover() * 2200];
    if (wetAt(p) > -40 || isWall(p) || inQuay(p)) continue;
    const roll = cover();
    const t: Tree = roll < 0.45 ? { template: P('RockSmall'), r: 6 } : roll < 0.7 ? { template: P('RockMedium'), r: 12 } : roll < 0.82 ? { template: P('Boulder'), r: 20 } : { template: P('BushTall'), r: 7 };
    quadPlace(m, t.template, p, cover() * 6.28, { r: t.r, gap: 8, blocking: t.template !== P('RockSmall') && !t.template.endsWith('BushTall') });
  }
  // the mouths: wrecks, bushes and stones at the shoulders of each gap in the seawall
  const sh = rngOf(88);
  for (const c of MOUTH_CENTRES) {
    const o = unit(BASE, c); const x: Pt = [-o[1], o[0]];
    for (const side of [-1, 1]) {
      const lat = CLEAR / 2 + 52; const at = (a: number, b: number): Pt => [c[0] + o[0] * a + x[0] * side * b, c[1] + o[1] * a + x[1] * side * b];
      quadPlace(m, P('CarWreck'), at(-60 - sh() * 40, lat + 4), sh() * 6.28, { r: 13, rc: 8, gap: 2, skip: ['lane'] });
      quadPlace(m, P('RockMedium'), at(sh() * 60, lat + 24), sh() * 6.28, { r: 12, rc: 8, gap: 2, blocking: false });
    }
  }
}

/** One short gravel street on the map (a back lane) with its three turns, or only the turns named. */
function road2(m: HeroMap, a: Pt, b: Pt, turns: readonly number[] = [0, 1, 2, 3]): void {
  for (const k of turns) m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type: 'u2050.road.Gravel', points: [rp(rotK(a, k)), rp(rotK(b, k))], tight: false });
}

// ───────────────────────────────────────────────────────────── decals (the fighting ground, in quads)
function addDecals(m: HeroMap): void {
  const rg = rngOf(9051);
  const inMap = (p: Pt): boolean => p[0] > 12 && p[1] > 12 && p[0] < SIZE - 12 && p[1] < SIZE - 12;
  const flat = (p: Pt): boolean => { const h = m.heightAt(p[0], p[1]); return h > WATER_LEVEL + 0.8 && h < BASE_H + 3 && !isWall(p); };
  const stamp = (kind: string, p: Pt, size: number, angle = rg() * 6.28, alpha = 1): void => {
    if (!inMap(p) || !flat(p)) return;
    const grow = kind.startsWith('crater') ? 1.7 : kind === 'rubble-spill' ? 1.45 : kind === 'mud-apron' ? 1.9 : kind === 'worn-patch' ? 1.3 : 1;
    size *= grow; alpha = Math.min(1, alpha + 0.2);
    for (let k = 0; k < 4; k++) { const q = rotK(p, k); m.decals.push({ uid: `d${m.decals.length + 1}`, kind, pos: rp(q), angle: Math.round(turnAngle(angle, k) * 1000) / 1000, size: [r1(size), r1(size)], alpha }); }
  };
  const scatter = (c: Pt, rMin: number, rMax: number): Pt => { const a = rg() * 6.28; const d = rMin + rg() * (rMax - rMin); return [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d]; };
  const crater = (p: Pt): void => { const roll = rg(); stamp(roll < 0.2 ? 'crater-l' : roll < 0.55 ? 'crater-m' : 'crater-s', p, roll < 0.2 ? 44 : roll < 0.55 ? 28 : 17, rg() * 6.28, 0.6); };
  // the base yard: worn bare, oil, rubble, shell holes
  for (let i = 0; i < 5; i++) stamp('worn-patch', scatter(BASE, 60, 150), 70 + rg() * 60, rg() * 6.28, 0.75);
  for (let i = 0; i < 6; i++) stamp('oil-stain', scatter(BASE, 45, 120), 13 + rg() * 8);
  for (let i = 0; i < 6; i++) stamp('rubble-spill', scatter(BASE, 110, 220), 26 + rg() * 12, rg() * 6.28, 0.9);
  for (let i = 0; i < 3; i++) crater(scatter(BASE, 170, 260));
  // the mouths: worn ground, rubble and shell holes where the causeways meet the base
  for (const c of MOUTH_CENTRES) {
    const o = unit(BASE, c);
    stamp('worn-patch', [c[0] - o[0] * 60, c[1] - o[1] * 60], CLEAR * 1.1, Math.atan2(o[1], o[0]), 0.9);
    for (let k = 0; k < 3; k++) stamp('rubble-spill', scatter([c[0] - o[0] * 80, c[1] - o[1] * 80], 10, 90), 22 + rg() * 12, rg() * 6.28, 0.9);
    for (let k = 0; k < 2; k++) crater(scatter([c[0] - o[0] * 90, c[1] - o[1] * 90], 20, 110));
  }
  // the quay: worn ground and oil by the warehouses, craters and soot at the bridgeheads and the square
  for (let k = 0; k < 6; k++) stamp('worn-patch', scatter(S(1620, 2400), 20, 360), 50 + rg() * 40, rg() * 6.28, 0.8);
  for (let k = 0; k < 8; k++) stamp('oil-stain', scatter(S(1620, 2400), 20, 360), 14 + rg() * 6);
  for (let k = 0; k < 5; k++) stamp('scorch-ring', scatter(WSQ, 20, 160), 34 + rg() * 12, rg() * 6.28, 0.8);
  for (const head of [BR_B1, BR_B2]) {
    for (let k = 0; k < 5; k++) crater(scatter(head, 20, 150));
    for (let k = 0; k < 4; k++) stamp('rubble-spill', scatter(head, 20, 130), 24 + rg() * 12, rg() * 6.28, 0.9);
  }
}

// ───────────────────────────────────────────────────────────── scenery (decor): clutter on the quays, cliff rocks on the coast, scrub and pines on the headlands
const CLUTTER_SEED = 4417;
function scenery(m: HeroMap): void {
  const rng = rngOf(CLUTTER_SEED);
  const dp = new DecorPlacer(m, { minHeight: WATER_LEVEL + 1.5, turn: rotK });
  const lanes = m.lanes.map((l) => l.points);
  dp.clear('mouth', (p, r) => MOUTHS_ALL.some((c) => dist(p, c) < CLEAR / 2 + 36 + r));
  dp.clear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 12 + r));
  dp.clear('yard', (p) => START_POSITIONS.some((s) => dist(p, s) < 215));
  dp.clear('square', (p, r) => orbit(p).some((q) => dist(q, WSQ) < 30 + r));
  const span = (a: number, b: number): number => a + (b - a) * rng();
  const around = (c: Pt, rMin: number, rMax: number): Pt => { const a = rng() * 6.28; const r = span(rMin, rMax); return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]; };

  // ── the warehouses' yards: crates and pallets stacked on the quay edge, barrels, tyres, rubble
  const yardC = S(1610, 2400);
  for (let k = 0; k < 14; k++) { const c = around(yardC, 40, 330); for (let j = 0; j < 4; j++) dp.quad(j % 3 === 0 ? 'Crate' : 'Pallet', [c[0] + (j % 2) * 8, c[1] + Math.floor(j / 2) * 6], rng() * 0.6 + 0.4, { scale: 1.9 }); }
  for (let k = 0; k < 18; k++) dp.quad(rng() < 0.5 ? 'Barrel' : 'PropaneTank', around(yardC, 40, 330), rng() * 6.28);
  for (let k = 0; k < 6; k++) dp.quad('Tyre', around(yardC, 60, 300), rng() * 6.28);
  for (let k = 0; k < 6; k++) dp.quad('RubbleHeap', around(yardC, 70, 330), rng() * 6.28);
  // the pier's planks and bollards, the crane's rail
  { const [a, b] = PIER; const u = unit(a, b); const len = dist(a, b); const n: Pt = [-u[1], u[0]]; const ang = Math.atan2(u[1], u[0]); const o = { maxSlope: 60, ignore: ['forest'] };
    for (let t = 8; t <= len - 6; t += 11) for (const off of [-50, 50]) dp.quad('Pallet', [a[0] + u[0] * t + n[0] * off, a[1] + u[1] * t + n[1] * off], ang, { ...o, scale: 1.3 });
    dp.quad('Crate', [b[0] - u[0] * 8 + n[0] * 20, b[1] - u[1] * 8 + n[1] * 20], 0.3, { ...o, scale: 1.3 }); dp.quad('Barrel', [b[0] - u[0] * 4 - n[0] * 24, b[1] - u[1] * 4 - n[1] * 24], 0, { ...o, scale: 1.4 }); }
  // ── the square: planters, benches, bins, a picnic table, hydrants, mailboxes
  for (let k = 0; k < 6; k++) dp.quad('Planter', around(WSQ, 70, 150), rng() * 6.28);
  for (let k = 0; k < 5; k++) dp.quad('Bench', around(WSQ, 60, 140), rng() * 6.28);
  for (let k = 0; k < 4; k++) dp.quad('TrashBin', around(WSQ, 60, 160), rng() * 6.28);
  for (let k = 0; k < 2; k++) dp.quad('PicnicTable', around(WSQ, 80, 160), rng() * 6.28);
  for (let k = 0; k < 6; k++) dp.quad('Hydrant', around(WSQ, 70, 220), rng() * 6.28);
  // houses: a picket fence and a mailbox at each
  for (const o of m.objects.filter((x) => /\.(CivCottage|SuburbHouse|SuburbRanch|CivHouse)$/.test(x.template) && !(x.name ?? '').length)) {
    const c = o.pos as Pt; if (rng() < 0.5 || c[0] >= SIZE / 2 || c[1] >= SIZE / 2) continue; // one image of each house (the quarter x,y below the centre); quad places the other three
    dp.quad('PicketFence', [c[0] + 24 * Math.cos(o.angle + 1.57), c[1] + 24 * Math.sin(o.angle + 1.57)], o.angle);
    dp.quad('Mailbox', [c[0] - 26 * Math.cos(o.angle), c[1] - 26 * Math.sin(o.angle)], 0.3);
  }
  // power poles along the roads from each base to its quays, and along the quay road
  for (const rd of [catmull(ROAD_NORTH, 8), catmull(ROAD_EAST, 8), catmull(QUAY_RD, 8)]) for (let s = 140; s < polyLength(rd) - 60; s += 130) { const { p, t } = alongPoly(rd, s); dp.quad('UtilityPole', [p[0] - t[1] * 26, p[1] + t[0] * 26], Math.atan2(t[1], t[0])); }
  // sandbags and barriers at the swing bridges' heads
  for (const head of [BR_B1, BR_B2]) { const side = head === BR_B1 ? 1 : -1; for (let k = 0; k < 6; k++) { const c: Pt = [head[0] + V[0] * side * (24 + rng() * 40) + U[0] * (rng() - 0.5) * 220, head[1] + V[1] * side * (24 + rng() * 40) + U[1] * (rng() - 0.5) * 220]; dp.quad(rng() < 0.5 ? 'Sandbags' : 'ConcreteBarrier', c, Math.atan2(U[1], U[0])); } }

  // ── rocks: the coast, the seawall, the central rock
  const rrng = rngOf(9031);
  const rspan = (a: number, b: number): number => a + (b - a) * rrng();
  for (const arc of WALL_ARCS) for (let s = 10; s < polyLength(arc) - 10; s += 17) {
    const { p, t } = alongPoly(arc, s); const n: Pt = [-t[1], t[0]];
    for (const side of [-1, 1]) { if (rrng() < 0.4) continue; const q: Pt = [p[0] + n[0] * side * rspan(18, 40), p[1] + n[1] * side * rspan(18, 40)]; dp.quad(rrng() < 0.8 ? 'CliffRock' : 'CliffSlab', q, Math.atan2(n[1] * side, n[0] * side) + rspan(-0.8, 0.8), { scale: Math.round(rspan(0.5, 0.9) * 100) / 100, maxSlope: 60, ignore: ['forest'] }); }
  }
  // the open coast: rocks along the south shore (the sea's edge), as scree and slabs
  for (let x = 40; x < SIZE / 2 + 40; x += 22) {
    const y = coastOff(x) + 6 + rrng() * 30; if (rrng() < 0.35) continue;
    dp.quad(rrng() < 0.55 ? 'CliffRock' : rrng() < 0.5 ? 'CliffSlab' : 'Scree', [x + rrng() * 10, y], rspan(0, 6.28), { scale: Math.round(rspan(0.7, 1.5) * 100) / 100, maxSlope: 60 });
  }
  for (let k = 0; k < 20; k++) { const a = rrng() * 6.28; dp.quad(rrng() < 0.6 ? 'CliffRock' : 'Scree', [CTR[0] + Math.cos(a) * rspan(100, ISLE_R - 20), CTR[1] + Math.sin(a) * rspan(100, ISLE_R - 20)], a, { scale: Math.round(rspan(0.8, 1.6) * 100) / 100, maxSlope: 60 }); }
  scrub(m, dp);
}

/** Pines, birches and low brush on the headlands and the hinterland: render-only, in clumps, off the roads, quays, mouths and base yards. */
function scrub(m: HeroMap, dp: DecorPlacer): void {
  const rng = rngOf(6073);
  const step = 18;
  const free = (p: Pt): boolean => wetAt(p) < -60 && !isWall(p) && !inQuay(p);
  const roadPts = m.roads.map((r) => r.points as Pt[]);
  const n0 = m.decor.length;
  for (let y = 14; y <= SIZE / 2 + step; y += step) for (let x = 14; x < SIZE / 2 + step; x += step) {
    const p: Pt = [x + (rng() - 0.5) * step * 0.85, y + (rng() - 0.5) * step * 0.85];
    const dKeep = rng(); const dKind = rng(); const dAng = rng() * 6.283; const dScale = rng();
    if (!free(p)) continue;
    const clump = snoise(61, p, 150); const wood = clamp((clump - 0.02) * 2.6, 0, 1);
    if (dKeep > wood * 0.9) continue;
    if (dist(p, BASE) < 300) continue;
    if (roadPts.some((l) => distPoly(p, l) < 34)) continue;
    const tpl = dKind < 0.22 ? 'BushLow' : dKind < 0.38 ? 'BushTall' : dKind < 0.5 ? 'TreeBirch' : 'TreePine';
    const bush = tpl.startsWith('Bush');
    const scale = Math.round((bush ? 0.9 + 0.5 * dScale : 0.8 + 0.5 * dScale) * 100) / 100;
    dp.quad(tpl, p, dAng, { scale, maxSlope: 3.6 });
  }
  if (process.env['HERO_DEBUG'] !== undefined) console.log(`scrub ${m.decor.length - n0}`, [...dp.refused].map(([k, v]) => `${k} ${v}`).join(', '));
}

// ───────────────────────────────────────────────────────────── output
export function writeSaltreach(outDir: string): { objects: number; folder: string } {
  const m = buildSaltreach();
  const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
  const files = encodeFolder(folder, { deflate: (b: Uint8Array) => new Uint8Array(deflateSync(b, { level: 9 })) });
  mkdirSync(outDir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(outDir, name), bytes);
  if (process.env['HERO_DEBUG'] !== undefined) console.log([...m.refused].map(([k, v]) => `${k} ${v}`).join('\n'));
  return { objects: m.objects.length, folder: outDir };
}

/** Where base 1's mouths are: the centre of each opening, its bearing from the base (world degrees), the clear width, the unit vectors pointing out of the pocket and across the opening, and the half length of a line that spans it. */
export function mouthGates(): { centre: Pt; bearing: number; clear: number; out: Pt; across: Pt; reach: number }[] {
  return MOUTH_CENTRES.map((c) => { const o = unit(BASE, c); return { centre: c, bearing: (Math.atan2(o[1], o[0]) * 180) / Math.PI, clear: CLEAR, out: o, across: [-o[1], o[0]] as Pt, reach: CLEAR / 2 + WALL_W / 2 + 4 }; });
}
export const QUAY_SQUARE: Pt = WSQ;
export const HARBOUR_ISLAND: Pt = CTR;
export const PIER_ENDS: readonly [Pt, Pt] = PIER;

/** The fixed camera spots (hero-maps.md step 3): where the screenshots are taken, so every revision is judged from the same places. */
const spot = (p: Pt): [number, number] => [Math.round(p[0]), Math.round(p[1])];
export const SPOTS = [
  { id: 'zoomed-out', at: [2400, 2400], zoom: 'max' },
  { id: 'p1-pocket', at: spot(BASE), zoom: 520 },
  { id: 'p1-mouths', at: spot(polar(315, 520)), zoom: 600 },
  { id: 'west-quay', at: spot(S(1380, 2400)), zoom: 760 },
  { id: 'quay-pier', at: spot(S(1850, 2400)), zoom: 420 },
  { id: 'lighthouse-rock', at: spot(CTR), zoom: 560 },
  { id: 'swing-bridge', at: spot(diag(NECK_AT, 0)), zoom: 420 },
] as const;
