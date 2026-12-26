// Brightmesa, the seventh hero map and the first six-player one (docs/plans/hero-maps.md, map 07). Written to `content/maps/core/brightmesa/` by
//   npm run maps:hero -- brightmesa
// The layout is concept B, "Canyon Ring" (solar.io's pick of the concept review): a high desert plateau on a 6,000 square map, cut by canyons. The playing ground is a disc about 5,800 across; the four corners
// outside it are mesa tableland, impassable. Each of the six bases sits in a round canyon head with three canyon mouths (150 to 160 wide, about 470 across): one along the ring canyon to each neighbour
// (with a bay, a trailer park and a shared supply dock halfway) and one spoke canyon down to the dry lake in the middle, where a solar farm lies in six wedges of rows between the spokes with a substation
// at its heart and a tank farm where each wedge meets the cliff.
//
// The design is drawn once for P1's sixth in the concept's screen frame (x east, y DOWN the page; P1 at the bottom, P2 to P6 clockwise) and every field is evaluated at the point turned into that sixth
// (`canonS`), so the map is six-fold symmetric (`c6`) by construction. A 60 degree turn does not land cells on cells, so the symmetry is exact in the fields and true to the nearest cell in the rasters.
// World coordinates: x east, y north; `S(x, y)` turns a sketch point into a world point; the k-th start is the first turned k sixths clockwise (`rotK`).
//
// Ground: the desert sand and desert rock (DesertSand, DesertRock: ambientCG Ground097 and Rock029) with Clay, Dirt, Gravel, Cliff, Path, Paving, Stubble and Loam. Art: the solar array rows and the trailer
// park's homes are the Tripo landmarks SolarArray and MobileHome (map-props-art 4.5), the substation and the tank farms the landmarks Substation and TankFarm (map-props-art 4.7, `LANDMARKS`);
// the rest are existing props; the scrub is the desert shrub BushDry (decor only: props-desert.json, map-props-art.md 2). No placeholders are left.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { encodeFolder } from '../../../packages/mapkit/src';
import { DecorPlacer, HeroMap, alongPoly, catmull, clamp, dist, distPoly, hyp, mix, noise2, polyLength, rngOf, smooth, unit, garrisonCivic, moveArmedObjectives, placeObjectives } from './kit';
import type { ObjectiveSite, Pt } from './kit';

export const SIZE = 6000;
export const MOUTHS_PER_BASE = 3;
export const FOLD = 6;
const CTR: Pt = [SIZE / 2, SIZE / 2];
const T = (type: string): string => `u2050.terrain.${type}`;
const P = (name: string): string => `u2050.prop.${name}`;
const rad = (d: number): number => (d * Math.PI) / 180;
const r1 = (v: number): number => Math.round(v * 10) / 10;
const rp = (p: Pt): Pt => [r1(p[0]), r1(p[1])];

// ───────────────────────────────────────────────────────────── the frame
/** A sketch point (y down the page) as a world point; the same function takes a world point back to the sketch. */
const flip = (p: Pt): Pt => [p[0], SIZE - p[1]];
export const S = (x: number, y: number): Pt => [x, SIZE - y];
/** A sketch point turned `k` sixths clockwise about the centre (on the page, y down, that is the plain rotation). */
function rotS(p: Pt, k: number): Pt {
  const a = (k * Math.PI) / 3; const c = Math.cos(a); const s = Math.sin(a); const dx = p[0] - CTR[0]; const dy = p[1] - CTR[1];
  return [CTR[0] + dx * c - dy * s, CTR[1] + dx * s + dy * c];
}
/** A world point turned `k` sixths clockwise about the centre (k = 0 is the point itself). */
export const rotK = (p: Pt, k: number): Pt => flip(rotS(flip(p), k));
/** The six images of a world point, the point first. */
export const orbit = (p: Pt): Pt[] => [0, 1, 2, 3, 4, 5].map((k) => (k === 0 ? p : rotK(p, k)));
const turnAngle = (a: number, k: number): number => a - (k * Math.PI) / 3;
/** A sketch point turned into P1's sixth (sketch bearings 60 to 120 from the centre, P1 on 90). */
function canonS(q: Pt): Pt {
  const a = (Math.atan2(q[1] - CTR[1], q[0] - CTR[0]) * 180) / Math.PI;
  const k = Math.floor((((a - 60) % 360) + 360) % 360 / 60);
  return k === 0 ? q : rotS(q, -k);
}
const mirrorS = (p: Pt): Pt => [SIZE - p[0], p[1]];
/** A sketch point at bearing `phi` (degrees, y down) and distance `r` from the centre. */
const pcS = (phi: number, r: number): Pt => [CTR[0] + r * Math.cos(rad(phi)), CTR[1] + r * Math.sin(rad(phi))];

export const BASE_S: Pt = pcS(90, 2200);
export const BASE: Pt = flip(BASE_S);
export const START_POSITIONS: Pt[] = [0, 1, 2, 3, 4, 5].map((k) => rotK(BASE, k));
/** A sketch point `d` from P1 at a sketch bearing. */
const lpS = (psi: number, d: number): Pt => [BASE_S[0] + d * Math.cos(rad(psi)), BASE_S[1] + d * Math.sin(rad(psi))];

export const BASE_H = 60;
/** How far the mesa stands above the canyon floors, and how wide its face is (steep at the foot, flat on the top). */
export const MESA_RISE = 48;
const FACE_W = 26;

// ───────────────────────────────────────────────────────────── the canyons (sketch frame, P1's sixth)
const POCKET_C: Pt = [BASE_S[0], BASE_S[1] - 10];
const POCKET_R = 640;
const pocketR = (t: number): number => { const u = t - Math.PI / 2; return POCKET_R * (1 + 0.035 * Math.cos(3 * u) + 0.025 * Math.cos(5 * u)); };
const pocketSD = (q: Pt): number => pocketR(Math.atan2(q[1] - POCKET_C[1], q[0] - POCKET_C[0])) - hyp(q[0] - POCKET_C[0], q[1] - POCKET_C[1]);

export const RING_W = 160;
export const SPOKE_W = 150;
/** The ring canyon from P1 to P2 (a link): out of P1's pocket, round the rim, through the bay on the line halfway between the two starts, and mirrored into P2's pocket. */
const HALF: Pt[] = [lpS(185, 420), pcS(106, 2285), pcS(110.5, 2200), pcS(115.5, 2225), pcS(120, 2255)];
const LINK: Pt[] = [...HALF, ...HALF.map((p) => rotS(mirrorS(p), 1)).reverse().slice(1)];
const LINK_DENSE: Pt[] = catmull(LINK, 14);
/** The link that arrives at P1 from P6 (the turn of a link by minus one sixth). */
const LINK_PREV: Pt[] = LINK_DENSE.map((p) => rotS(p, -1));
const SPOKE: Pt[] = [lpS(270, 380), pcS(90, 1650), pcS(88.6, 1540), pcS(88.4, 1450), pcS(91.2, 1350), pcS(91.4, 1260), pcS(90, 1160), pcS(90, 1060)];
const SPOKE_DENSE: Pt[] = catmull(SPOKE, 14);
const BAY_C: Pt = pcS(120, 2480);
const bayR = (a: number): number => 370 * (1 + 0.05 * Math.cos(rad(3 * (a - 120))));
const baySD = (q: Pt): number => bayR((Math.atan2(q[1] - BAY_C[1], q[0] - BAY_C[0]) * 180) / Math.PI) - hyp(q[0] - BAY_C[0], q[1] - BAY_C[1]);
const PLAYA_R = 1190;
const playaR = (phi: number): number => PLAYA_R + 55 * Math.cos(rad(6 * (phi - 90))) + 18 * Math.cos(rad(18 * (phi - 90)));
const playaSD = (q: Pt): number => playaR((Math.atan2(q[1] - CTR[1], q[0] - CTR[0]) * 180) / Math.PI) - hyp(q[0] - CTR[0], q[1] - CTR[1]);
/** The solar farm's gravel pad. */
const padR = (phi: number): number => 900 + 30 * Math.cos(rad(6 * (phi - 120)));
const SUB_R = 170;

/** The signed distance into the canyon floor at a sketch point already in P1's sixth: positive on the floor (the pocket, the ring and spoke canyons, the bays, the dry lake), negative on the mesa. */
function floorSDc(q: Pt): number {
  let sd = pocketSD(q);
  const ps = playaSD(q); if (ps > sd) sd = ps;
  // the far features only matter nearby (a quick reject keeps the build fast)
  const rr = hyp(q[0] - CTR[0], q[1] - CTR[1]);
  if (rr > 1900) {
    const rd = RING_W / 2 - Math.min(distPoly(q, LINK_DENSE), distPoly(q, LINK_PREV)); if (rd > sd) sd = rd;
    const b1 = baySD(q); if (b1 > sd) sd = b1;
    const b2 = baySD(rotS(q, 1)); if (b2 > sd) sd = b2;
  }
  if (rr < 1760) { const sp = SPOKE_W / 2 - distPoly(q, SPOKE_DENSE); if (sp > sd) sd = sp; }
  return sd;
}
/** The signed distance into the floor at a world point. */
export const floorSD = (p: Pt): number => floorSDc(canonS(flip(p)));
/** True where the ground is mesa (forced shut), at a world point. */
export const isMesa = (p: Pt): boolean => floorSD(p) < 0;

// the mouths: where each canyon's centre line leaves P1's pocket
function crossing(dense: readonly Pt[]): Pt {
  for (const q of dense) if (pocketSD(q) < 0) return q;
  throw new Error('a canyon never leaves the pocket');
}
const MOUTH_S: Pt[] = (() => { const a = crossing(LINK_DENSE); return [a, crossing(SPOKE_DENSE), mirrorS(a)]; })();
/** The centre of each of P1's mouths, in the world: toward P2, down the spoke to the dry lake, toward P6. */
export const MOUTH_CENTRES: Pt[] = MOUTH_S.map(flip);
const MOUTH_W = [RING_W, SPOKE_W, RING_W];
const MOUTHS_ALL: Pt[] = START_POSITIONS.flatMap((_, k) => MOUTH_CENTRES.map((c) => rotK(c, k)));

/** The two supply docks of P1's pocket (the other pockets hold their turns): behind the base, either side of its back. */
export const HOME_DOCKS: Pt[] = [flip(lpS(125, 400)), flip(lpS(55, 400))];
/** The shared docks: one in each ring bay and one beside the substation on each line halfway between two starts. */
export const BAY_DOCK: Pt = flip(pcS(120, 2455));
export const SUB_DOCK: Pt = flip(pcS(120, 440));
export const BAY_CENTRE: Pt = flip(BAY_C);
export const FARM_CENTRE: Pt = CTR;
export const TANK_FARM: Pt = flip(pcS(120, 960));

// ───────────────────────────────────────────────────────────── the ground
/** The orbit mean of a value noise: smooth across the lines between sixths and the same in every sixth. */
const snoise = (seed: number, p: Pt, scale: number): number => { let t = 0; for (const q of orbit(p)) t += noise2(seed, q[0], q[1], scale); return t / FOLD; };

function heightField(p: Pt, sd: number): number {
  if (sd >= 0) {
    const dStart = Math.min(...[BASE].map((s) => dist(canonW(p), s)));
    const onLake = playaSD(canonS(flip(p))) > 8;
    return BASE_H + (onLake ? 0 : 0.9 * (1.1 * snoise(11, p, 240) + 0.5 * snoise(12, p, 85)) * smooth(180, 300, dStart));
  }
  const t = clamp(-sd / FACE_W, 0, 1);
  return BASE_H + MESA_RISE * (1 - (1 - t) * (1 - t)) + 3.2 * t * snoise(13, p, 70);
}
/** A world point turned into P1's sixth. */
const canonW = (p: Pt): Pt => flip(canonS(flip(p)));

// ───────────────────────────────────────────────────────────── the capturable structures (docs/plans/2050-objectives-build.md section 4)
// Three of each on a six-player map (solar.io: fairness first). A site is given once and placed at its two 120-degree images (`fold: 3`), so each type stands on every other bisector between two
// bases and each start borders one of each: the cannon and the solar tower on the bisectors at sketch bearings 0, 120 and 240, the drone tower and the war factory on 60, 180 and 300. Every
// start is the same straight-line distance from its nearest one of each type, since a bisector is the line equally far from the two bases beside it. Two strips of ground are free on every
// bisector. The dry lake takes one structure between 775 and 855 from the centre (the tank farm stands at 960 and the substation's dock and the spoke canyons close the rest), in the middle of
// a wedge of solar rows: the cannon on one set of bisectors, the drone tower on the other (each takes the rows under its yard, 12 of the 108). The plateau's outer ring takes the other, behind
// the trailer park (2620 to 2690 from the centre, so 2790): the solar tower on the cannon's bisectors and the war factory on the tower's. The plan's band for the three types between the bases is
// 35 to 60% of the start ring; the factory stands in a bay of the ring canyon, so the band is widened to 130% for it. The outer ring is 93% of the way to the edge on the axis, 80% on the others.
const bisector = (bearing: number, r: number): Pt => flip(pcS(bearing, r));
const OBJECTIVE_FIELD = { sym: { fold: 3, image: (p: Pt, k: number): Pt => rotK(p, 2 * k) }, starts: START_POSITIONS, band: [0.35, 1.3] as const };
const OBJECTIVE_SITES: ObjectiveSite[] = [
  { role: 'cannon', at: bisector(120, 800) },
  { role: 'solar', at: bisector(120, 2790) },
  { role: 'droneTower', at: bisector(180, 800) },
  { role: 'factory', at: bisector(180, 2775) }, // 15 in from the old 2790: the 108 by 100 box and a cell beyond it need the ground (O4e)
];
/**
 * Two garrison buildings per start: two whole six-fold orbits of civic props. The sheds behind each base (440 to 470 from it) are inside a base's canyon head, so they are not in the picker's
 * contested band; the two orbits are the mine office and the general store on the two shoulders of each ring bay (O9b), one on each side of the bisector, so each start has the bay's office on
 * one side of it and the store on the other: 12 in all. The bay is 1240 from both bases at its heart and 1130 from the nearest at the shoulders.
 */
const GARRISON_FIELD = { sym: { fold: FOLD, image: rotK }, starts: START_POSITIONS, perStart: 2 };
/** The bay's two roadside buildings: the template and the side of the bisector (the sign of the lateral offset). */
const GARRISON_BAYS: readonly (readonly [string, number])[] = [['CivBlock', 1], ['CivShop', -1]];
/** Where they stand in the bay: this far out from its centre along the bisector (toward the rim) and this far to the side of it. */
const GARRISON_BAY_AXIAL = 60;
const GARRISON_BAY_LATERAL = 165;

// ───────────────────────────────────────────────────────────── the build
export function buildBrightmesa(): HeroMap {
  const m = new HeroMap({
    id: 'u2050.brightmesa', title: 'Brightmesa', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.temperate', size: SIZE, border: 30, base: BASE_H, seed: 1207,
    description: 'Desert mesas round a solar farm. A high plateau is cut by canyons: each of six bases sits in a round canyon head with three canyon mouths, one along the ring to each neighbour and one down a spoke to the dry lake in the middle, where the solar farm lies between the spokes.',
    textures: [
      { type: T('DesertSand'), tilesAcross: 4 }, { type: T('Clay'), tilesAcross: 4 }, { type: T('Dirt'), tilesAcross: 4 }, { type: T('Gravel'), tilesAcross: 4 }, { type: T('DesertRock'), tilesAcross: 4 },
      { type: T('Cliff'), tilesAcross: 4 }, { type: T('Path'), tilesAcross: 4 }, { type: T('Paving'), tilesAcross: 2 }, { type: T('Stubble'), tilesAcross: 4 }, { type: T('Loam'), tilesAcross: 4 },
    ],
  });
  const rng = rngOf(77);

  // ── ground: the height of every sample, then the cells forced shut (every cell whose centre is on the mesa)
  const sdS = new Float32Array(m.sx * m.sy);
  m.forSamples((k, x, y) => { const sd = floorSD([x, y]); sdS[k] = sd; m.height[k] = heightField([x, y], sd); });
  m.forCells((k, x, y) => { if (floorSD([x, y]) < 0) m.block[k] = 1; });

  // ── roads (Gravel, each with its five turns): the ring road through every canyon to the next start, and the spoke road down to the substation
  const road = (type: string, ctrl: Pt[], steps = 8): void => {
    const a = catmull(ctrl, steps);
    for (let k = 0; k < FOLD; k++) m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type, points: a.map((q) => rp(flip(rotS(q, k)))), tight: false });
  };
  road('u2050.road.Gravel', [BASE_S, ...LINK, rotS(BASE_S, 1)]);
  road('u2050.road.Gravel', [BASE_S, lpS(270, 300), ...SPOKE.slice(1), pcS(90, SUB_R + 20)]);

  // ── supply: two inside each pocket, one in each bay and one beside the substation on each line halfway between two starts
  for (const d of [...HOME_DOCKS, BAY_DOCK, SUB_DOCK]) for (let k = 0; k < FOLD; k++) { const q = rotK(d, k); m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: rp(q), z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(q, 50); }
  START_POSITIONS.forEach((s) => m.players.push({ start: s, team: null }));

  // ── the AI's lanes, far end first, for target 1 (P1); target t is the same lane turned t - 1 sixths. The centre lane comes up the spoke from the dry lake; the flank and backdoor lanes come
  // along the ring canyon from the bay on each side.
  const centreLane: Pt[] = [pcS(90, 520), pcS(90, 1060), ...SPOKE.slice(1).reverse().slice(1), lpS(270, 300)].map(flip);
  const flankLane: Pt[] = [pcS(120, 2255), pcS(115.5, 2225), pcS(110.5, 2200), pcS(106, 2285), lpS(185, 420), lpS(185, 300)].map(flip);
  const backLane: Pt[] = [pcS(60, 2255), mirrorS(pcS(115.5, 2225)), mirrorS(pcS(110.5, 2200)), mirrorS(pcS(106, 2285)), mirrorS(lpS(185, 420)), mirrorS(lpS(185, 300))].map(flip);
  for (let t = 0; t < FOLD; t++) for (const [role, ctrl] of [['center', centreLane], ['flank', flankLane], ['backdoor', backLane]] as [string, Pt[]][]) m.lanes.push({ role, target: t + 1, points: ctrl.map((q) => rp(rotK(q, t))) });

  // ── the capturable structures, registered before any prop or decor so those keep clear of them
  placeObjectives(m, OBJECTIVE_FIELD, OBJECTIVE_SITES);
  paintGround(m, sdS);
  dress(m, rng);
  addDecals(m);
  paintSurfaces(m);
  scenery(m);
  garrisonCivic(m, GARRISON_FIELD);
  moveArmedObjectives(m, OBJECTIVE_FIELD, [
    { role: 'cannon', at: [4175, 1020] },
    { role: 'droneTower', at: [5295, 2970] },
  ]);
  return m;
}

// ───────────────────────────────────────────────────────────── paint
const [S_SAND, S_CLAY, S_DIRT, S_GRAVEL, S_ROCK, S_CLIFF, S_PATH, S_PAVING, S_STUBBLE, S_LOAM] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

function paintGround(m: HeroMap, sdS: Float32Array): void {
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y]; const sd = sdS[k] as number;
    const q = canonS(flip(p)); const dBase = dist(canonW(p), BASE);
    if (sd < 0) {
      // the mesa: clay on the top, the cliff face down to the foot, rock in patches
      const t = -sd;
      m.paint[k] = t < FACE_W + 6 ? (snoise(21, p, 40) > 0.18 ? S_ROCK : S_CLIFF) : snoise(22, p, 160) > 0.3 ? S_ROCK : snoise(23, p, 90) > 0.1 ? S_LOAM : S_DIRT;
      return;
    }
    // the canyon floor: sand, with sagebrush patches and dirt in the base
    m.paint[k] = snoise(24, p, 130) > 0.3 ? S_STUBBLE : snoise(25, p, 200) > 0.35 ? S_DIRT : S_SAND;
    if (sd < 16 + 8 * snoise(26, p, 30)) m.paint[k] = snoise(27, p, 26) > 0.1 ? S_ROCK : S_DIRT; // talus at the cliff foot
    const pk = pocketSD(q);
    if (pk > 0 && dBase < 200 + 20 * snoise(28, p, 60)) m.paint[k] = snoise(29, p, 40) > 0.1 ? S_PATH : S_DIRT;
    if (pk > 0 && dBase < 92 + 12 * snoise(30, p, 50)) m.paint[k] = snoise(31, p, 30) > 0.15 ? S_GRAVEL : S_DIRT;
    // the dry lake: bare clay, the gravel pad of the solar farm, the substation yard
    const ps = playaSD(q);
    if (ps > 6) {
      const rr = hyp(q[0] - CTR[0], q[1] - CTR[1]); const phi = (Math.atan2(q[1] - CTR[1], q[0] - CTR[0]) * 180) / Math.PI;
      m.paint[k] = snoise(32, p, 110) > 0.28 ? S_LOAM : S_CLAY;
      if (ps < 22) m.paint[k] = snoise(27, p, 26) > 0.1 ? S_ROCK : S_DIRT;
      if (rr < padR(phi)) m.paint[k] = snoise(33, p, 50) > 0.1 ? S_GRAVEL : snoise(34, p, 30) > 0.3 ? S_DIRT : S_CLAY;
      if (rr < SUB_R + 6) m.paint[k] = S_PAVING;
    }
  });
}

/** Calls `fn` for every sample within the square of half side `r` about a point. */
function window(m: HeroMap, c: Pt, r: number, fn: (k: number, x: number, y: number) => void): void {
  const b = m.spec.border;
  const i0 = Math.max(0, Math.floor((c[0] - r) / 10) + b); const i1 = Math.min(m.sx - 1, Math.ceil((c[0] + r) / 10) + b);
  const j0 = Math.max(0, Math.floor((c[1] - r) / 10) + b); const j1 = Math.min(m.sy - 1, Math.ceil((c[1] + r) / 10) + b);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * m.sx + i, (i - b) * 10, (j - b) * 10);
}
function distSegP(p: Pt, a: Pt, b: Pt): number {
  const vx = b[0] - a[0]; const vy = b[1] - a[1]; const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : clamp(((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2, 0, 1);
  return hyp(p[0] - (a[0] + vx * t), p[1] - (a[1] + vy * t));
}

/** Surfaces laid after the buildings: trodden earth under the trailers and sheds, and a worn verge beside every road. */
function paintSurfaces(m: HeroMap): void {
  const aprons: [RegExp, number, number][] = [[/\.(CivWarehouse|CivBlock|CivShop|Barn)$/, 40, S_GRAVEL], [/\.(SuburbRanch|CivCottage|MobileHome)$/, 30, S_DIRT], [/\.(CarTruck|CarWreck|CarSedan)$/, 16, S_DIRT], [/\.WaterTower$/, 36, S_GRAVEL]];
  for (const o of m.objects) {
    const rule = aprons.find((a) => a[0].test(o.template)); if (rule === undefined) continue;
    const c = o.pos as Pt; const [, r, surface] = rule;
    window(m, c, r + 8, (k, x, y) => {
      const v = m.paint[k] as number;
      if ((m.height[k] as number) > BASE_H + 1.5 || v === S_PAVING) return;
      if (dist([x, y], c) < r * (0.8 + 0.25 * noise2(33, x, y, 24))) m.paint[k] = surface;
    });
  }
  const dRoad = new Float32Array(m.sx * m.sy).fill(1e6);
  for (const rd of m.roads) for (let i = 0; i + 1 < rd.points.length; i++) {
    const a = rd.points[i] as Pt; const b = rd.points[i + 1] as Pt;
    window(m, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dist(a, b) / 2 + 28, (k, x, y) => { const d = distSegP([x, y], a, b); if (d < (dRoad[k] as number)) dRoad[k] = d; });
  }
  m.forSamples((k, x, y) => {
    const v = m.paint[k] as number;
    if ((m.height[k] as number) > BASE_H + 1.5 || (v !== S_SAND && v !== S_STUBBLE && v !== S_DIRT && v !== S_CLAY && v !== S_LOAM)) return;
    const d = dRoad[k] as number;
    if (d > 14 && d < 24 + 6 * noise2(31, x, y, 28)) m.paint[k] = S_PATH;
  });
}

// ───────────────────────────────────────────────────────────── dressing
/** A prop and its five sixth-turn images (angle - k PI/3): all six or none. Returns whether the sextet stood. */
function hexPlace(m: HeroMap, template: string, p0: Pt, angle: number, o: { r: number; rc?: number; gap?: number; skip?: string[]; blocking?: boolean; name?: string; solid?: boolean }): boolean {
  const p = rp(p0); const n = m.objects.length;
  const { name, ...rest } = o;
  for (let k = 0; k < FOLD; k++) if (!m.place(template, rp(rotK(p, k)), { ...rest, angle: turnAngle(angle, k) })) { m.objects.length = n; return false; }
  if (name !== undefined) for (let k = 0; k < FOLD; k++) (m.objects[n + k] as { name: string | null }).name = `${name}.${k + 1}`;
  return true;
}
/** The world heading of a sketch direction. */
const headingOf = (a: Pt, b: Pt): number => { const wa = flip(a); const wb = flip(b); return Math.atan2(wb[1] - wa[1], wb[0] - wa[0]); };

/** The swap points for the Tripo landmark models (map-07 step 4): what stands there now and the model that replaces it. */
export const PLACEHOLDERS: { name: string; model: string; standIn: string }[] = [];
/** The named landmark models in place (map-props-art.md 4.7): the substation in the middle of the dry lake inside its hex fence, and a tank farm where each wedge of the solar farm meets the cliff. */
export const LANDMARKS: { name: string; template: string; count: number }[] = [
  { name: 'substation', template: 'u2050.prop.Substation', count: 1 },
  { name: 'tank-farm', template: 'u2050.prop.TankFarm', count: 6 },
];
/** A solar array section's length along its row (the SolarArray prop is 80 long) and the gap between two sections of a row. */
const SOLAR_LEN = 80;
const SOLAR_GAP = 4;

function dress(m: HeroMap, rng: () => number): void {
  const roadLines = m.roads.map((r) => r.points as Pt[]);
  const lanes = m.lanes.map((l) => l.points);
  m.keepClear('pad', (p, r) => START_POSITIONS.some((s) => dist(p, s) < 290 + r));
  m.keepClear('mouth', (p, r) => MOUTHS_ALL.some((c) => dist(p, c) < 95 + r));
  m.keepClear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 36 + r));
  m.keepClear('road', (p, r) => roadLines.some((rd) => distPoly(p, rd) < 19 + r));
  m.keepClear('dock', (p, r) => [...HOME_DOCKS, BAY_DOCK, SUB_DOCK].some((d) => orbit(d).some((q) => dist(p, q) < 56 + r)));
  m.keepClear('wall', (p, r) => floorSD(p) < 14 + r);
  const skipTown = ['lane', 'road'];

  // ── the solar farm: in each wedge between two spokes, rows of panels run parallel to the line halfway between them, cut by an aisle along each spoke. A row is a line of solar array
  // sections end to end (`SOLAR_LEN` long, `SOLAR_GAP` apart, about 21 wide), with the rows 82 apart, so units drive the aisles between them.
  const u: Pt = [Math.cos(rad(120)), Math.sin(rad(120))]; const nrm: Pt = [-u[1], u[0]];
  const aisleOk = (q: Pt): boolean => [30, 90, 150].every((a) => { const t = rad(a); const dx = q[0] - CTR[0]; const dy = q[1] - CTR[1]; return Math.abs(dx * Math.sin(t) - dy * Math.cos(t)) > 117 || dx * Math.cos(t) + dy * Math.sin(t) < 0; });
  const rowOk = (q: Pt): boolean => { const rr = dist(q, CTR); const a = ((Math.atan2(q[1] - CTR[1], q[0] - CTR[0]) * 180) / Math.PI + 360) % 360; return rr > 540 && rr < 870 && a >= 90 && a < 150 && aisleOk(q); };
  const heading = headingOf([0, 0], u);
  for (let o = -520; o <= 520; o += 82) {
    const pts: Pt[] = [];
    for (let t = 300; t < 1200; t += 20) pts.push([CTR[0] + u[0] * t + nrm[0] * o, CTR[1] + u[1] * t + nrm[1] * o]);
    // runs of consecutive points that are on the pad and clear of the aisles
    const run: Pt[] = [];
    const flush = (): void => {
      if (run.length >= 3) {
        const a = run[0] as Pt; const b = run[run.length - 1] as Pt; const len = dist(a, b);
        // as many whole sections as the run holds, centred in it, so no section reaches past the run's ends into an aisle
        const pitch = SOLAR_LEN + SOLAR_GAP; const n = Math.floor((len + SOLAR_GAP) / pitch); const first = (len - n * pitch + SOLAR_GAP + SOLAR_LEN) / 2;
        for (let i = 0; i < n; i++) {
          const s = first + i * pitch;
          hexPlace(m, P('SolarArray'), flip([a[0] + u[0] * s, a[1] + u[1] * s]), heading, { r: SOLAR_LEN / 2, gap: 0, solid: false, skip: [...skipTown, 'wall'] });
        }
      }
      run.length = 0;
    };
    for (const q of pts) { if (rowOk(q)) run.push(q); else flush(); }
    flush();
  }

  // ── the substation in the middle, a fence round it with a gate at each spoke
  m.place(P('Substation'), CTR, { r: 60, gap: 0, blocking: false, angle: 0, solid: true });
  (m.objects[m.objects.length - 1] as { name: string | null }).name = 'substation.1';
  for (let i = 0; i < FOLD; i++) {
    const v0 = pcS(30 + 60 * i, SUB_R); const v1 = pcS(90 + 60 * i, SUB_R); const L = dist(v0, v1);
    for (let s = 60; s + 60 <= L; s += 40) {
      const c: Pt = [mix(v0[0], v1[0], (s + 20) / L), mix(v0[1], v1[1], (s + 20) / L)];
      m.place(P('FenceSegment'), flip(c), { angle: headingOf(v0, v1), r: 21, rc: 4, gap: 0, solid: false, skip: [...skipTown, 'dock'] });
    }
  }

  // ── the tank farm where each wedge meets the cliff, its pump-house side (+Z) to the solar farm
  hexPlace(m, P('TankFarm'), flip(pcS(120, 960)), headingOf(pcS(120, 960), CTR), { r: 58, rc: 46, gap: 6, skip: skipTown, name: 'tank-farm' });

  // ── the trailer park: two rows of three mobile homes on the outer floor of each bay, long side along the canyon's curve, the door sides facing across the gap between the rows
  const bayOut = unit(flip(CTR), flip(BAY_C)); const bayAcross: Pt = [-bayOut[1], bayOut[0]];
  const bc = flip(BAY_C);
  for (const [row, j] of [[0, 0], [1, 1]] as [number, number][]) for (let i = -1; i <= 1; i++) {
    const c: Pt = [bc[0] + bayOut[0] * (140 + 66 * j) + bayAcross[0] * i * 78, bc[1] + bayOut[1] * (140 + 66 * j) + bayAcross[1] * i * 78];
    void row;
    hexPlace(m, P('MobileHome'), c, Math.atan2(bayOut[1], bayOut[0]) + (j === 0 ? 0 : Math.PI), { r: 28, rc: 14, gap: 6, skip: skipTown });
  }
  // ── the bay's roadside buildings (O9b): a mine office on one shoulder of each bay and a general store on the other, in the open ground between the trailer rows and the ring canyon, 1130 from the
  // nearest base. They are the map's two garrison orbits (`GARRISON_BAYS`); every other civic building stands in a base's canyon head.
  for (const [prop, side] of GARRISON_BAYS) {
    const c: Pt = [bc[0] + bayOut[0] * GARRISON_BAY_AXIAL + bayAcross[0] * side * GARRISON_BAY_LATERAL, bc[1] + bayOut[1] * GARRISON_BAY_AXIAL + bayAcross[1] * side * GARRISON_BAY_LATERAL];
    if (!hexPlace(m, P(prop), c, Math.atan2(bc[1] - c[1], bc[0] - c[0]), { r: 34, rc: 30, gap: 6 })) throw new Error(`brightmesa: the bay ${prop} does not stand`);
  }
  // the trailers' cars and a couple of wrecks along the bay's road
  for (const [dx, dy, ang] of [[-120, -50, 0.3], [130, -30, 2.4]] as [number, number, number][]) hexPlace(m, P('CarWreck'), [bc[0] + bayOut[0] * dy + bayAcross[0] * dx, bc[1] + bayOut[1] * dy + bayAcross[1] * dx], ang, { r: 13, rc: 8, gap: 2, skip: ['lane'] });

  // ── each canyon head: sheds and a fence arc behind the base, wrecks and rocks at the shoulders of every mouth
  const back = (psi: number, d: number): Pt => flip(lpS(psi, d));
  hexPlace(m, P('CivWarehouse'), back(90, 450), headingOf(lpS(90, 450), lpS(90, 460)) + Math.PI / 2, { r: 38, rc: 30, gap: 4, skip: skipTown });
  hexPlace(m, P('Barn'), back(70, 470), 0.3, { r: 30, rc: 20, gap: 4, skip: skipTown });
  hexPlace(m, P('Barn'), back(110, 470), Math.PI - 0.3, { r: 30, rc: 20, gap: 4, skip: skipTown });
  hexPlace(m, P('CivShop'), back(40, 440), 0.9, { r: 30, rc: 20, gap: 4, skip: skipTown });
  hexPlace(m, P('CivShop'), back(140, 440), Math.PI - 0.9, { r: 30, rc: 20, gap: 4, skip: skipTown });
  for (let i = 0; i < 14; i++) {
    const psi = 36 + i * 7.7; const c = back(psi, 330);
    hexPlace(m, P('FenceSegment'), c, -rad(psi) - Math.PI / 2, { r: 21, rc: 6, gap: 0, skip: ['pad'], solid: false });
  }
  const sh = rngOf(88);
  MOUTH_CENTRES.forEach((c, mi) => {
    const o = unit(BASE, c); const x: Pt = [-o[1], o[0]];
    for (const side of [-1, 1]) {
      const lat = (MOUTH_W[mi] as number) / 2 + 52; const at = (a: number, b: number): Pt => [c[0] + o[0] * a + x[0] * side * b, c[1] + o[1] * a + x[1] * side * b];
      hexPlace(m, P('CarWreck'), at(-60 - sh() * 40, lat - 40), sh() * 6.28, { r: 13, rc: 8, gap: 2, skip: ['lane', 'mouth'] });
      hexPlace(m, P('RockMedium'), at(sh() * 40, lat - 20), sh() * 6.28, { r: 12, rc: 8, gap: 2, blocking: false });
    }
  });

  // ── the open floor: stones, boulders and sagebrush
  const cover = rngOf(63);
  for (let n = 0; n < 420; n++) {
    const a = cover() * 360; const r = Math.sqrt(cover()) * 2880;
    const p = flip(pcS(a, r));
    if (floorSD(p) < 60 || dist(canonW(p), BASE) < 330) continue;
    const roll = cover();
    // the last eighth was BushTall, a green bush as an object; the desert scrub is decor now (`scenery`, BushDry). The draw is kept, so the rocks do not move.
    const t = roll < 0.42 ? { template: P('RockSmall'), r: 6 } : roll < 0.66 ? { template: P('RockMedium'), r: 12 } : roll < 0.74 ? { template: P('Boulder'), r: 20 } : null;
    const ang = cover() * 6.28;
    if (t === null) continue;
    hexPlace(m, t.template, p, ang, { r: t.r, gap: 10, blocking: t.template !== P('RockSmall') });
  }
  void rng;
}

// ───────────────────────────────────────────────────────────── decals (the fighting ground, in sextets)
function addDecals(m: HeroMap): void {
  const rg = rngOf(9051);
  const inMap = (p: Pt): boolean => p[0] > 12 && p[1] > 12 && p[0] < SIZE - 12 && p[1] < SIZE - 12;
  const flat = (p: Pt): boolean => { const h = m.heightAt(p[0], p[1]); return h > BASE_H - 1 && h < BASE_H + 3 && floorSD(p) > 8; };
  const stamp = (kind: string, p: Pt, size: number, angle = rg() * 6.28, alpha = 1): void => {
    if (!inMap(p) || !flat(p)) return;
    const grow = kind.startsWith('crater') ? 1.7 : kind === 'rubble-spill' ? 1.45 : kind === 'mud-apron' ? 1.9 : kind === 'worn-patch' ? 1.3 : 1;
    size *= grow; alpha = Math.min(1, alpha + 0.2);
    for (let k = 0; k < FOLD; k++) { const q = rotK(p, k); m.decals.push({ uid: `d${m.decals.length + 1}`, kind, pos: rp(q), angle: Math.round(turnAngle(angle, k) * 1000) / 1000, size: [r1(size), r1(size)], alpha }); }
  };
  const scatter = (c: Pt, rMin: number, rMax: number): Pt => { const a = rg() * 6.28; const d = rMin + rg() * (rMax - rMin); return [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d]; };
  const crater = (p: Pt): void => { const roll = rg(); stamp(roll < 0.2 ? 'crater-l' : roll < 0.55 ? 'crater-m' : 'crater-s', p, roll < 0.2 ? 44 : roll < 0.55 ? 28 : 17, rg() * 6.28, 0.6); };
  // the base yard
  for (let i = 0; i < 5; i++) stamp('worn-patch', scatter(BASE, 60, 150), 70 + rg() * 60, rg() * 6.28, 0.75);
  for (let i = 0; i < 6; i++) stamp('oil-stain', scatter(BASE, 45, 120), 13 + rg() * 8);
  for (let i = 0; i < 6; i++) stamp('rubble-spill', scatter(BASE, 110, 220), 26 + rg() * 12, rg() * 6.28, 0.9);
  for (let i = 0; i < 3; i++) crater(scatter(BASE, 170, 260));
  // the mouths: worn ground, rubble and shell holes
  for (const c of MOUTH_CENTRES) {
    const o = unit(BASE, c);
    stamp('worn-patch', [c[0] - o[0] * 50, c[1] - o[1] * 50], 190, Math.atan2(o[1], o[0]), 0.9);
    for (let k = 0; k < 3; k++) stamp('rubble-spill', scatter([c[0] - o[0] * 70, c[1] - o[1] * 70], 10, 80), 22 + rg() * 12, rg() * 6.28, 0.9);
    for (let k = 0; k < 2; k++) crater(scatter([c[0] - o[0] * 80, c[1] - o[1] * 80], 20, 100));
  }
  // the bay: worn ground and oil by the trailers, a few craters on the road
  const bc = BAY_CENTRE;
  for (let k = 0; k < 6; k++) stamp('worn-patch', scatter(bc, 20, 240), 50 + rg() * 40, rg() * 6.28, 0.8);
  for (let k = 0; k < 6; k++) stamp('oil-stain', scatter(bc, 20, 240), 14 + rg() * 6);
  for (let k = 0; k < 4; k++) crater(scatter(bc, 20, 250));
  // the dry lake: worn ground round the substation and the tank farm, scorch and craters in the aisles
  for (let k = 0; k < 5; k++) stamp('worn-patch', scatter(CTR, 200, 420), 60 + rg() * 40, rg() * 6.28, 0.7);
  for (let k = 0; k < 4; k++) stamp('oil-stain', scatter(TANK_FARM, 10, 90), 14 + rg() * 6);
  for (let k = 0; k < 4; k++) stamp('worn-patch', scatter(TANK_FARM, 10, 110), 50 + rg() * 30, rg() * 6.28, 0.8);
  for (let k = 0; k < 6; k++) stamp('scorch-ring', scatter(CTR, 260, 600), 34 + rg() * 12, rg() * 6.28, 0.8);
  for (let k = 0; k < 6; k++) crater(scatter(CTR, 240, 560));
}

// ───────────────────────────────────────────────────────────── scenery (decor): rocks on the rim and the mesa tops, scrub on the floors
const CLUTTER_SEED = 5521;
function scenery(m: HeroMap): void {
  const rng = rngOf(CLUTTER_SEED);
  const dp = new DecorPlacer(m, { minHeight: BASE_H - 4, turn: rotK, fold: FOLD, maxSlope: 3.2 });
  const lanes = m.lanes.map((l) => l.points);
  dp.clear('mouth', (p, r) => MOUTHS_ALL.some((c) => dist(p, c) < 95 + r));
  dp.clear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 12 + r));
  dp.clear('yard', (p) => START_POSITIONS.some((s) => dist(p, s) < 215));
  const span = (a: number, b: number): number => a + (b - a) * rng();
  const around = (c: Pt, rMin: number, rMax: number): Pt => { const a = rng() * 6.28; const r = span(rMin, rMax); return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]; };

  // the base: crates, barrels and a few tyres in the yard; power poles along the roads
  for (let k = 0; k < 10; k++) { const c = around(BASE, 230, 420); for (let j = 0; j < 3; j++) dp.quad(j % 3 === 0 ? 'Crate' : 'Pallet', [c[0] + (j % 2) * 8, c[1] + Math.floor(j / 2) * 6], rng() * 0.6 + 0.4, { scale: 1.9 }); }
  for (let k = 0; k < 10; k++) dp.quad(rng() < 0.5 ? 'Barrel' : 'PropaneTank', around(BASE, 240, 440), rng() * 6.28);
  for (let k = 0; k < 4; k++) dp.quad('Tyre', around(BASE, 260, 420), rng() * 6.28);
  // the bay and the tank farm
  for (let k = 0; k < 8; k++) dp.quad(rng() < 0.5 ? 'Barrel' : 'TrashBags', around(BAY_CENTRE, 40, 250), rng() * 6.28);
  for (let k = 0; k < 4; k++) dp.quad('PicnicTable', around(BAY_CENTRE, 90, 250), rng() * 6.28);
  for (let k = 0; k < 6; k++) dp.quad('PropaneTank', around(TANK_FARM, 20, 100), rng() * 6.28);
  for (let k = 0; k < 6; k++) dp.quad('ConcreteBarrier', around(TANK_FARM, 40, 110), rng() * 6.28);
  // the substation's fence line: utility boxes and poles
  for (let k = 0; k < 12; k++) dp.quad('UtilityBox', around(CTR, SUB_R + 12, SUB_R + 70), rng() * 6.28);
  const roadsDense = m.roads.map((r) => r.points as Pt[]);
  for (const rd of roadsDense.filter((_, i) => i < 2)) for (let s = 140; s < polyLength(rd) - 60; s += 120) { const { p, t } = alongPoly(rd, s); dp.quad('UtilityPole', [p[0] - t[1] * 26, p[1] + t[0] * 26], Math.atan2(t[1], t[0])); }

  // the cliff rocks along every canyon wall: where the floor ends the rock begins
  const rrng = rngOf(9031);
  const rspan = (a: number, b: number): number => a + (b - a) * rrng();
  const ring = (() => { const out: Pt[] = []; for (const q of [...LINK_DENSE]) out.push(flip(q)); return out; })();
  void ring;
  // sample the wall by the floor's own signed distance, on the sextant's canonical points, so each sextet is one placement
  for (let n = 0; n < 5200; n++) {
    const a = 60 + rrng() * 60; const r = Math.sqrt(rrng()) * 2980;
    const qS = pcS(a, r); const q = flip(qS);
    const sd = floorSDc(qS);
    if (sd < -4 || sd > 44) continue;
    const roll = rrng();
    dp.quad(roll < 0.55 ? 'CliffRock' : roll < 0.8 ? 'Scree' : 'CliffSlab', q, rspan(0, 6.28), { scale: Math.round(rspan(0.5, 1.1) * 100) / 100, maxSlope: 60 });
  }
  // the mesa tops: scrub and stones, in clumps
  for (let n = 0; n < 14000; n++) {
    const a = 60 + rrng() * 60; const r = Math.sqrt(rrng()) * 4200;
    const qS = pcS(a, r); const sd = floorSDc(qS);
    if (sd > -FACE_W - 18) continue;
    const q = flip(qS);
    const clump = snoise(61, q, 160);
    if (clump < -0.05 + rrng() * 0.5) continue;
    const roll = rrng();
    dp.quad(roll < 0.72 ? 'BushDry' : roll < 0.9 ? 'Scree' : 'CliffRock', q, rspan(0, 6.28), { scale: Math.round(rspan(0.7, 1.3) * 100) / 100, maxSlope: 60, ignore: ['forest'] });
  }
  // sagebrush on the floors
  for (let n = 0; n < 5000; n++) {
    const a = 60 + rrng() * 60; const r = Math.sqrt(rrng()) * 2900;
    const qS = pcS(a, r); const sd = floorSDc(qS);
    if (sd < 30 || playaSD(qS) > -6 && playaSD(qS) < 120) continue;
    const q = flip(qS);
    if (snoise(62, q, 120) < 0.05) continue;
    rrng(); // the draw the old BushLow/BushTall pick took: the placements after it keep their sequence
    dp.quad('BushDry', q, rspan(0, 6.28), { scale: Math.round(rspan(0.8, 1.3) * 100) / 100 });
  }
  if (process.env['HERO_DEBUG'] !== undefined) console.log(`decor ${m.decor.length}`, [...dp.refused].map(([k, v]) => `${k} ${v}`).join(', '));
}

// ───────────────────────────────────────────────────────────── output
export function writeBrightmesa(outDir: string): { objects: number; folder: string } {
  const m = buildBrightmesa();
  const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
  const files = encodeFolder(folder, { deflate: (b: Uint8Array) => new Uint8Array(deflateSync(b, { level: 9 })) });
  mkdirSync(outDir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(outDir, name), bytes);
  if (process.env['HERO_DEBUG'] !== undefined) console.log([...m.refused].map(([k, v]) => `${k} ${v}`).join('\n'));
  return { objects: m.objects.length, folder: outDir };
}

/** Where base 1's mouths are: the centre of each opening, its bearing from the base (world degrees), the clear width, the unit vectors pointing out of the pocket and across the opening, and the half length of a line that spans it. */
export function mouthGates(): { centre: Pt; bearing: number; clear: number; out: Pt; across: Pt; reach: number }[] {
  return MOUTH_CENTRES.map((c, i) => { const o = unit(BASE, c); const w = MOUTH_W[i] as number; return { centre: c, bearing: (Math.atan2(o[1], o[0]) * 180) / Math.PI, clear: w, out: o, across: [-o[1], o[0]] as Pt, reach: w / 2 + 24 }; });
}

/** The fixed camera spots (hero-maps.md step 3): where the screenshots are taken, so every revision is judged from the same places. */
const spot = (p: Pt): [number, number] => [Math.round(p[0]), Math.round(p[1])];
const between = (a: Pt, b: Pt, t: number): Pt => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
export const SPOTS = [
  { id: 'zoomed-out', at: [3000, 3000], zoom: 'max' },
  { id: 'p1-pocket', at: spot(BASE), zoom: 560 },
  { id: 'p1-mouths', at: spot([BASE[0], BASE[1] + 250]), zoom: 1000 },
  { id: 'ring-bay', at: spot(BAY_CENTRE), zoom: 760 },
  { id: 'bay-dock', at: spot(BAY_DOCK), zoom: 420 },
  { id: 'solar-farm', at: [3000, 3000], zoom: 900 },
  { id: 'substation', at: [3000, 3000], zoom: 420 },
  { id: 'tank-farm', at: spot(TANK_FARM), zoom: 420 },
  { id: 'spoke-canyon', at: spot(flip(pcS(90, 1480))), zoom: 520 },
] as const;
void clamp;
