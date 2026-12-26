// Hollowmere, the tenth hero map and the second six-player one (docs/plans/hero-maps.md, map 10). Written to `content/maps/core/hollowmere/` by
//   npm run maps:hero -- hollowmere
// A snowbound lake village on a 6,000 square map. A frozen lake fills the middle (impassable water: the lake is carved below the water level, traced as a water polygon and forced shut), a plain
// of lakeshore runs round it, and six hamlets sit on a ring outside it, one base each. Snowy pine ridges (forced shut, the same way Brightmesa's mesa is) stand between the hamlets and between each
// hamlet and the lake edge behind it. Each base sits in a round hollow with three mouths about 150 wide: a pass over the ridges toward each neighbour (through a village green with a chapel and a
// shared supply dock halfway) and one lakeside road down to the shore, where a road runs round the lake past a ski lodge and a chairlift.
//
// Built on Brightmesa's frame: the design is drawn once for P1's sixth in the concept's screen frame (x east, y DOWN the page; P1 at the bottom, P2 to P6 clockwise) and every field is evaluated at the
// point turned into that sixth (`canonS`), so the map is six-fold symmetric (`c6`) by construction (exact in the fields, true to the nearest cell in the rasters).
// World coordinates: x east, y north; `S(x, y)` turns a sketch point into a world point; the k-th start is the first turned k sixths clockwise (`rotK`).
//
// Ground: Snow (ambientCG Snow001) is the ground and Ice (Ice002) the lake, with Cliff and Rock the crags, Path and Dirt the
// trodden yards. Landmarks (map-10 step 4, `LANDMARKS`): the ski lodge (`SkiLodge`, Tripo), the chapel (the Calder Ford `Church`), the chairlift pylons (`ChairliftPylon`) and the
// snowplough (`Snowplough`, map-props-art 4.7). No placeholders are left.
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
/** How far the pine ridges stand above the valley floors, and how wide their face is (steep at the foot, flat on the top). */
export const RIDGE_RISE = 40;
const FACE_W = 26;
/** The water level of the frozen lake and its bed. */
export const WATER_LEVEL = 57.5;
const BED = 44;

// ───────────────────────────────────────────────────────────── the floor (sketch frame, P1's sixth)
const POCKET_C: Pt = [BASE_S[0], BASE_S[1] - 10];
const POCKET_R = 640;
const pocketR = (t: number): number => { const u = t - Math.PI / 2; return POCKET_R * (1 + 0.035 * Math.cos(3 * u) + 0.025 * Math.cos(5 * u)); };
const pocketSD = (q: Pt): number => pocketR(Math.atan2(q[1] - POCKET_C[1], q[0] - POCKET_C[0])) - hyp(q[0] - POCKET_C[0], q[1] - POCKET_C[1]);

export const RING_W = 150;
export const SPOKE_W = 150;
/** The pass from P1 to P2 (a link): out of P1's hollow, over the ridges, through the village green on the line halfway between the two starts, and mirrored into P2's hollow. */
const HALF: Pt[] = [lpS(185, 420), pcS(106, 2285), pcS(110.5, 2200), pcS(115.5, 2225), pcS(120, 2255)];
const LINK: Pt[] = [...HALF, ...HALF.map((p) => rotS(mirrorS(p), 1)).reverse().slice(1)];
const LINK_DENSE: Pt[] = catmull(LINK, 14);
/** The link that arrives at P1 from P6 (the turn of a link by minus one sixth). */
const LINK_PREV: Pt[] = LINK_DENSE.map((p) => rotS(p, -1));
/** The lakeside road: out of P1's hollow, straight down to the shore. */
const SPOKE: Pt[] = [lpS(270, 380), pcS(90, 1650), pcS(88.6, 1540), pcS(88.4, 1450), pcS(91.2, 1350), pcS(91.4, 1260), pcS(90, 1160), pcS(90, 1060)];
const SPOKE_DENSE: Pt[] = catmull(SPOKE, 14);
const BAY_C: Pt = pcS(120, 2480);
const bayR = (a: number): number => 370 * (1 + 0.05 * Math.cos(rad(3 * (a - 120))));
const baySD = (q: Pt): number => bayR((Math.atan2(q[1] - BAY_C[1], q[0] - BAY_C[0]) * 180) / Math.PI) - hyp(q[0] - BAY_C[0], q[1] - BAY_C[1]);
/** The lakeshore plain: the floor round the lake, out to the ridges. */
const SHORE_R = 1190;
const shoreR = (phi: number): number => SHORE_R + 55 * Math.cos(rad(6 * (phi - 90))) + 18 * Math.cos(rad(18 * (phi - 90)));
const shoreSD = (q: Pt): number => shoreR((Math.atan2(q[1] - CTR[1], q[0] - CTR[0]) * 180) / Math.PI) - hyp(q[0] - CTR[0], q[1] - CTR[1]);
/** The frozen lake, inside the shore plain: positive in the water. */
const LAKE_R = 790;
const lakeR = (phi: number): number => LAKE_R + 30 * Math.cos(rad(6 * (phi - 90))) + 14 * Math.cos(rad(18 * (phi - 90)));
const lakeSD = (q: Pt): number => lakeR((Math.atan2(q[1] - CTR[1], q[0] - CTR[0]) * 180) / Math.PI) - hyp(q[0] - CTR[0], q[1] - CTR[1]);
/** The shore road's radius. */
const ROAD_R = 1010;

/** The signed distance into the valley floor at a sketch point already in P1's sixth: positive on the floor (the hollow, the passes, the greens, the road down to the shore, the shore plain), negative on the ridges. */
function floorSDc(q: Pt): number {
  let sd = pocketSD(q);
  const ps = shoreSD(q); if (ps > sd) sd = ps;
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
/** The signed distance into the lake at a world point (positive in the water). */
export const lakeAt = (p: Pt): number => lakeSD(canonS(flip(p)));
/** True where the ground is ridge (forced shut), at a world point. */
export const isRidge = (p: Pt): boolean => floorSD(p) < 0;
/** True where a ground unit may never stand: the ridges and the lake. */
export const isShut = (p: Pt): boolean => floorSD(p) < 0 || lakeAt(p) > LAKE_BLOCK;
/** Cells whose centre is this far into the lake are forced shut (the water starts a little inside the shore, where the ground drops below the water level). */
const LAKE_BLOCK = 8;

// the mouths: where each road's centre line leaves P1's hollow
function crossing(dense: readonly Pt[]): Pt {
  for (const q of dense) if (pocketSD(q) < 0) return q;
  throw new Error('a road never leaves the hollow');
}
const MOUTH_S: Pt[] = (() => { const a = crossing(LINK_DENSE); return [a, crossing(SPOKE_DENSE), mirrorS(a)]; })();
/** The centre of each of P1's mouths, in the world: toward P2, down the lakeside road, toward P6. */
export const MOUTH_CENTRES: Pt[] = MOUTH_S.map(flip);
const MOUTH_W = [RING_W, SPOKE_W, RING_W];
const MOUTHS_ALL: Pt[] = START_POSITIONS.flatMap((_, k) => MOUTH_CENTRES.map((c) => rotK(c, k)));

/** The two supply docks of P1's hollow (the other hollows hold their turns): behind the base, either side of its back. */
export const HOME_DOCKS: Pt[] = [flip(lpS(125, 400)), flip(lpS(55, 400))];
/** The shared docks: one on each village green and one on the shore beside the ski lodge, on each line halfway between two starts. */
export const BAY_DOCK: Pt = flip(pcS(120, 2455));
export const LAKE_DOCK: Pt = flip(pcS(120, 1085));
export const BAY_CENTRE: Pt = flip(BAY_C);
export const LODGE: Pt = flip(pcS(120, 905));

// ───────────────────────────────────────────────────────────── the ground
/** The orbit mean of a value noise: smooth across the lines between sixths and the same in every sixth. */
const snoise = (seed: number, p: Pt, scale: number): number => { let t = 0; for (const q of orbit(p)) t += noise2(seed, q[0], q[1], scale); return t / FOLD; };
/** A world point turned into P1's sixth. */
const canonW = (p: Pt): Pt => flip(canonS(flip(p)));

function heightField(p: Pt, sd: number): number {
  if (sd >= 0) {
    const dStart = dist(canonW(p), BASE);
    const ls = lakeSD(canonS(flip(p)));
    // the lake bed shelves away from the shore (the water polygon is traced where the ground falls below the water level)
    if (ls > -30) return Math.min(BASE_H, mix(BASE_H, BED, smooth(-10, 70, ls)));
    return BASE_H + 0.9 * (1.1 * snoise(11, p, 240) + 0.5 * snoise(12, p, 85)) * smooth(180, 300, dStart);
  }
  const t = clamp(-sd / FACE_W, 0, 1);
  return BASE_H + RIDGE_RISE * (1 - (1 - t) * (1 - t)) + 3.2 * t * snoise(13, p, 70);
}

// ───────────────────────────────────────────────────────────── the capturable structures (docs/plans/2050-objectives-build.md section 4)
// Three of each on a six-player map (solar.io: fairness first): a site is given once and placed at its two 120-degree images (`fold: 3`), so each type stands on every other bisector between two bases
// and every start borders one of each. A bisector is the line equally far from the two bases beside it, so every start is the same straight-line distance from its nearest one of each type.
// Two strips of dry ground lie on every bisector. The lakeshore plain is one, but it is only 140 deep (780 to 930 from the centre, the lake behind it and the pine ridge before the hamlets), so it
// holds one structure (the ski lodge stands in it at 905, so the structure is at 800, 105 from the lodge); the village green beyond the ridge (2610 to 2820 from the centre, halfway between the two hamlets, the chapel at 2630 and the shared dock at 2450) is the other. The
// plan's band for the three between-the-bases types is 35 to 60% of the start ring, which only the shore reaches, so the band is widened to the green (35 to 130%). A structure on the green
// stands behind the chapel and its cottages (2800 or 2810 from the centre) so the chapel stays: the cannon and the solar tower on the bisectors at sketch bearings 0, 120 and 240 (the cannon
// on the shore at 800, the solar tower on the green at 2810: 81% of the way to the edge), the drone tower and the war factory on 60, 180 and 300 (the tower on the shore at 800, the factory on the green at 2800).
const bisector = (bearing: number, r: number): Pt => flip(pcS(bearing, r));
const OBJECTIVE_FIELD = { sym: { fold: 3, image: (p: Pt, k: number): Pt => rotK(p, 2 * k) }, starts: START_POSITIONS, band: [0.35, 1.3] as const };
const OBJECTIVE_SITES: ObjectiveSite[] = [
  { role: 'cannon', at: bisector(120, 800) },
  { role: 'solar', at: bisector(120, 2810) },
  { role: 'droneTower', at: bisector(180, 800) },
  { role: 'factory', at: bisector(180, 2775) }, // 25 in from the old 2800: the 108 by 100 box and a cell beyond it need the ground (O4e)
];
/** Two garrison buildings per start: two whole six-fold orbits of civic props. */
const GARRISON_FIELD = { sym: { fold: FOLD, image: rotK }, starts: START_POSITIONS, perStart: 2 };

// ───────────────────────────────────────────────────────────── the build
export function buildHollowmere(): HeroMap {
  const m = new HeroMap({
    id: 'u2050.hollowmere', title: 'Hollowmere', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.temperate', size: SIZE, border: 30, base: BASE_H, seed: 1210,
    description: 'A snowbound lake village. A frozen lake fills the middle and six hamlets ring its shore. Each base sits in a hollow behind snowy pine ridges with three mouths: a pass over the ridges to each neighbour and one lakeside road down to the shore.',
    textures: [
      { type: T('Snow'), tilesAcross: 4 }, { type: T('Ice'), tilesAcross: 4 }, { type: T('Paving'), tilesAcross: 2 }, { type: T('Cliff'), tilesAcross: 4 }, { type: T('Rock'), tilesAcross: 4 },
      { type: T('Path'), tilesAcross: 4 }, { type: T('Dirt'), tilesAcross: 4 }, { type: T('Sand'), tilesAcross: 4 }, { type: T('Clay'), tilesAcross: 4 }, { type: T('Loam'), tilesAcross: 4 },
    ],
  });
  const rng = rngOf(77);

  // ── ground: the height of every sample, then the cells forced shut (every cell whose centre is on a ridge or in the lake)
  const sdS = new Float32Array(m.sx * m.sy);
  m.forSamples((k, x, y) => { const sd = floorSD([x, y]); sdS[k] = sd; m.height[k] = heightField([x, y], sd); });
  m.forCells((k, x, y) => { if (isShut([x, y])) m.block[k] = 1; });
  m.traceWater(WATER_LEVEL, null);

  // ── roads: the ring road (Asphalt, ploughed) through every pass to the next start, the lakeside road down to the shore, and the shore road round the lake, each with its five turns
  const road = (type: string, ctrl: Pt[], steps = 8): void => {
    const a = catmull(ctrl, steps);
    for (let k = 0; k < FOLD; k++) m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type, points: a.map((q) => rp(flip(rotS(q, k)))), tight: false });
  };
  road('u2050.road.Asphalt', [BASE_S, ...LINK, rotS(BASE_S, 1)]);
  road('u2050.road.Gravel', [BASE_S, lpS(270, 300), ...SPOKE.slice(1), pcS(90, ROAD_R)]);
  road('u2050.road.Asphalt', [0, 10, 20, 30, 40, 50, 60].map((a) => pcS(90 + a, ROAD_R)), 6);

  // ── supply: two inside each hollow, one on each village green and one on the shore beside the ski lodge
  for (const d of [...HOME_DOCKS, BAY_DOCK, LAKE_DOCK]) for (let k = 0; k < FOLD; k++) { const q = rotK(d, k); m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: rp(q), z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(q, 50); }
  START_POSITIONS.forEach((s) => m.players.push({ start: s, team: null }));

  // ── the AI's lanes, far end first, for target 1 (P1); target t is the same lane turned t - 1 sixths. The centre lane comes along the shore and up the lakeside road; the flank and backdoor lanes come
  // over the passes from the green on each side.
  const centreLane: Pt[] = [pcS(90, ROAD_R), ...SPOKE.slice(1).reverse().slice(1), lpS(270, 300)].map(flip);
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
    { role: 'cannon', at: [4175, 4985] },
    { role: 'droneTower', at: [5295, 2970] },
  ]);
  return m;
}

// ───────────────────────────────────────────────────────────── paint
// Slot 0 is the Snow texture (ambientCG Snow001), slot 1 the lake Ice (Ice002).
const [S_SNOW, S_ICE, S_PAVING, S_CLIFF, S_ROCK, S_PATH, S_DIRT, S_SAND, S_CLAY, S_LOAM] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
void S_SAND; void S_CLAY;

function paintGround(m: HeroMap, sdS: Float32Array): void {
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y]; const sd = sdS[k] as number;
    const q = canonS(flip(p)); const dBase = dist(canonW(p), BASE);
    if (sd < 0) {
      // the ridge: crags down the face, snow on the top with frozen ground and rock showing through
      const t = -sd;
      m.paint[k] = t < FACE_W + 6 ? (snoise(21, p, 40) > 0.18 ? S_ROCK : S_CLIFF) : snoise(22, p, 160) > 0.45 ? S_ROCK : snoise(23, p, 90) > 0.3 ? S_LOAM : S_SNOW;
      return;
    }
    // the valley floor: snow, with frozen earth showing in patches
    m.paint[k] = snoise(24, p, 130) > 0.38 ? S_LOAM : snoise(25, p, 200) > 0.4 ? S_DIRT : S_SNOW;
    if (sd < 16 + 8 * snoise(26, p, 30)) m.paint[k] = snoise(27, p, 26) > 0.1 ? S_ROCK : S_DIRT; // scree at the ridge foot
    const pk = pocketSD(q);
    if (pk > 0 && dBase < 200 + 20 * snoise(28, p, 60)) m.paint[k] = snoise(29, p, 40) > 0.1 ? S_PATH : S_DIRT;
    if (pk > 0 && dBase < 92 + 12 * snoise(30, p, 50)) m.paint[k] = snoise(31, p, 30) > 0.15 ? S_PAVING : S_DIRT;
    // the lake: ice, with a fringe of ice at the shore
    const ls = lakeSD(q);
    if (ls > -26 + 10 * snoise(32, p, 50)) m.paint[k] = snoise(33, p, 90) > 0.25 && ls > 0 ? S_PAVING : S_ICE;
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

/** Surfaces laid after the buildings: trodden earth under the cottages and sheds, and a worn verge beside every road. */
function paintSurfaces(m: HeroMap): void {
  const aprons: [RegExp, number, number][] = [[/\.(CivWarehouse|Barn|Church)$/, 40, S_PATH], [/\.(CivCottage|SuburbHouse)$/, 30, S_DIRT], [/\.(CarTruck|CarWreck|CarSedan)$/, 16, S_DIRT]];
  for (const o of m.objects) {
    const rule = aprons.find((a) => a[0].test(o.template)); if (rule === undefined) continue;
    const c = o.pos as Pt; const [, r, surface] = rule;
    window(m, c, r + 8, (k, x, y) => {
      const v = m.paint[k] as number;
      if ((m.height[k] as number) > BASE_H + 1.5 || v === S_PAVING || v === S_ICE) return;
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
    if ((m.height[k] as number) > BASE_H + 1.5 || (v !== S_SNOW && v !== S_DIRT && v !== S_LOAM)) return;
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

/** The swap points still waiting for a Tripo landmark model (map-10 step 4). None are left: the ski lodge (`SkiLodge`, map-props-art.md 4.6), the chairlift pylon and the snowplough
 * (`ChairliftPylon`, `Snowplough`, 4.7) are built, and the chapel is the Calder Ford church (`Church`), a kit piece that already fits. */
export const PLACEHOLDERS: { name: string; model: string; standIn: string }[] = [];
/** The landmark models in place (map-props-art.md 4.6, 4.7 and 4.2), one in each sixth. */
export const LANDMARKS: { name: string; template: string }[] = [
  { name: 'ski-lodge', template: 'u2050.prop.SkiLodge' },
  { name: 'chapel', template: 'u2050.prop.Church' },
  { name: 'snowplough', template: 'u2050.prop.Snowplough' },
];
/** The chairlift behind each lodge: a line of pylons on the shore plain at these bearings (sketch degrees about the centre, at radius `r`), their cross arms square to the line. */
export const CHAIRLIFT = { name: 'chairlift-pylon', template: 'u2050.prop.ChairliftPylon', at: [97, 104, 111], r: 1140 };

function dress(m: HeroMap, rng: () => number): void {
  const roadLines = m.roads.map((r) => r.points as Pt[]);
  const lanes = m.lanes.map((l) => l.points);
  m.keepClear('pad', (p, r) => START_POSITIONS.some((s) => dist(p, s) < 290 + r));
  m.keepClear('mouth', (p, r) => MOUTHS_ALL.some((c) => dist(p, c) < 95 + r));
  m.keepClear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 36 + r));
  m.keepClear('road', (p, r) => roadLines.some((rd) => distPoly(p, rd) < 19 + r));
  m.keepClear('dock', (p, r) => [...HOME_DOCKS, BAY_DOCK, LAKE_DOCK].some((d) => orbit(d).some((q) => dist(p, q) < 56 + r)));
  m.keepClear('wall', (p, r) => floorSD(p) < 14 + r);
  m.keepClear('lake', (p, r) => lakeAt(p) > -(26 + r));
  const skipTown = ['lane', 'road'];

  // ── the shore: a ski lodge beside the lake dock, its glass gable end (+Z) to the lake, a line of chairlift pylons behind it, a snowplough by the road
  hexPlace(m, P('SkiLodge'), LODGE, headingOf(flip(LODGE), CTR), { r: 40, rc: 30, gap: 4, skip: skipTown, name: 'ski-lodge' });
  for (const a of CHAIRLIFT.at) hexPlace(m, P('ChairliftPylon'), flip(pcS(a, CHAIRLIFT.r)), headingOf(pcS(a - 1, CHAIRLIFT.r), pcS(a + 1, CHAIRLIFT.r)), { r: 20, rc: 6, gap: 4, skip: skipTown, name: CHAIRLIFT.name }); // the rope stubs run 20 along the line either way; the keep-clear tests take the column alone
  hexPlace(m, P('Snowplough'), flip(pcS(103, 1055)), rad(20), { r: 20, rc: 8, gap: 2, skip: ['lane'], name: 'snowplough' });

  // ── the village green: a chapel in the middle, two rows of cottages round it
  const bayOut = unit(flip(CTR), flip(BAY_C)); const bayAcross: Pt = [-bayOut[1], bayOut[0]];
  const bc = flip(BAY_C);
  const onGreen = (o: number, a: number): Pt => [bc[0] + bayOut[0] * o + bayAcross[0] * a, bc[1] + bayOut[1] * o + bayAcross[1] * a];
  hexPlace(m, P('Church'), onGreen(150, 0), Math.atan2(bayOut[1], bayOut[0]) + Math.PI, { r: 32, rc: 24, gap: 6, skip: skipTown, name: 'chapel' });
  for (const [o, a] of [[150, -110], [150, 110], [215, -60], [215, 60], [215, -160], [215, 160]] as [number, number][]) hexPlace(m, P('CivCottage'), onGreen(o, a), Math.atan2(bayOut[1], bayOut[0]) + (o > 150 ? Math.PI : 0), { r: 28, rc: 20, gap: 6, skip: skipTown });
  // a few wrecks and a gazebo along the green's road
  for (const [dx, dy, ang] of [[-120, -50, 0.3], [130, -30, 2.4]] as [number, number, number][]) hexPlace(m, P('CarWreck'), [bc[0] + bayOut[0] * dy + bayAcross[0] * dx, bc[1] + bayOut[1] * dy + bayAcross[1] * dx], ang, { r: 13, rc: 8, gap: 2, skip: ['lane'] });

  // ── each hamlet's head: barns and cottages behind the base, a fence arc, wrecks and rocks at the shoulders of every mouth
  const back = (psi: number, d: number): Pt => flip(lpS(psi, d));
  hexPlace(m, P('Barn'), back(90, 450), headingOf(lpS(90, 450), lpS(90, 460)) + Math.PI / 2, { r: 38, rc: 30, gap: 4, skip: skipTown });
  hexPlace(m, P('Barn'), back(70, 470), 0.3, { r: 30, rc: 20, gap: 4, skip: skipTown });
  hexPlace(m, P('CivCottage'), back(110, 470), Math.PI - 0.3, { r: 28, rc: 20, gap: 4, skip: skipTown });
  hexPlace(m, P('CivCottage'), back(40, 440), 0.9, { r: 28, rc: 20, gap: 4, skip: skipTown });
  hexPlace(m, P('SuburbHouse'), back(140, 440), Math.PI - 0.9, { r: 28, rc: 20, gap: 4, skip: skipTown });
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

  // ── the open floor: stones, boulders and scrub
  const cover = rngOf(63);
  for (let n = 0; n < 330; n++) {
    const a = cover() * 360; const r = Math.sqrt(cover()) * 2880;
    const p = flip(pcS(a, r));
    if (floorSD(p) < 60 || lakeAt(p) > -60 || dist(canonW(p), BASE) < 330) continue;
    const roll = cover();
    const t = roll < 0.42 ? { template: P('RockSmall'), r: 6 } : roll < 0.66 ? { template: P('RockMedium'), r: 12 } : roll < 0.74 ? { template: P('Boulder'), r: 20 } : { template: P('BushTall'), r: 7 };
    hexPlace(m, t.template, p, cover() * 6.28, { r: t.r, gap: 10, blocking: t.template !== P('RockSmall') && !t.template.endsWith('BushTall') });
  }
  void rng;
}

// ───────────────────────────────────────────────────────────── decals (the fighting ground, in sextets)
function addDecals(m: HeroMap): void {
  const rg = rngOf(9051);
  const inMap = (p: Pt): boolean => p[0] > 12 && p[1] > 12 && p[0] < SIZE - 12 && p[1] < SIZE - 12;
  const flat = (p: Pt): boolean => { const h = m.heightAt(p[0], p[1]); return h > BASE_H - 1 && h < BASE_H + 3 && floorSD(p) > 8 && lakeAt(p) < -30; };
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
  // the green: worn ground and oil by the cottages, a few craters on the road
  const bc = BAY_CENTRE;
  for (let k = 0; k < 6; k++) stamp('worn-patch', scatter(bc, 20, 240), 50 + rg() * 40, rg() * 6.28, 0.8);
  for (let k = 0; k < 6; k++) stamp('oil-stain', scatter(bc, 20, 240), 14 + rg() * 6);
  for (let k = 0; k < 4; k++) crater(scatter(bc, 20, 250));
  // the shore: worn ground round the lodge and the dock, a few craters on the shore road
  for (let k = 0; k < 5; k++) stamp('worn-patch', scatter(LODGE, 20, 160), 50 + rg() * 30, rg() * 6.28, 0.8);
  for (let k = 0; k < 4; k++) stamp('oil-stain', scatter(LODGE, 10, 90), 14 + rg() * 6);
  for (let k = 0; k < 4; k++) crater(scatter(LODGE, 60, 220));
}

// ───────────────────────────────────────────────────────────── scenery (decor): pines on the ridges, scrub and drifts on the floors
const CLUTTER_SEED = 5521;
function scenery(m: HeroMap): void {
  const rng = rngOf(CLUTTER_SEED);
  const dp = new DecorPlacer(m, { minHeight: BASE_H - 4, turn: rotK, fold: FOLD, maxSlope: 3.2 });
  const lanes = m.lanes.map((l) => l.points);
  dp.clear('mouth', (p, r) => MOUTHS_ALL.some((c) => dist(p, c) < 95 + r));
  dp.clear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 12 + r));
  dp.clear('yard', (p) => START_POSITIONS.some((s) => dist(p, s) < 215));
  dp.clear('lake', (p, r) => lakeAt(p) > -(14 + r));
  const span = (a: number, b: number): number => a + (b - a) * rng();
  const around = (c: Pt, rMin: number, rMax: number): Pt => { const a = rng() * 6.28; const r = span(rMin, rMax); return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]; };

  // the hamlet: crates, barrels and a few tyres in the yard; fences and utility poles along the roads
  for (let k = 0; k < 10; k++) { const c = around(BASE, 230, 420); for (let j = 0; j < 3; j++) dp.quad(j % 3 === 0 ? 'Crate' : 'Pallet', [c[0] + (j % 2) * 8, c[1] + Math.floor(j / 2) * 6], rng() * 0.6 + 0.4, { scale: 1.9 }); }
  for (let k = 0; k < 10; k++) dp.quad(rng() < 0.5 ? 'Barrel' : 'PropaneTank', around(BASE, 240, 440), rng() * 6.28);
  for (let k = 0; k < 4; k++) dp.quad('Tyre', around(BASE, 260, 420), rng() * 6.28);
  // the green and the lodge
  for (let k = 0; k < 8; k++) dp.quad(rng() < 0.5 ? 'Barrel' : 'TrashBags', around(BAY_CENTRE, 40, 250), rng() * 6.28);
  for (let k = 0; k < 4; k++) dp.quad('PicnicTable', around(BAY_CENTRE, 90, 250), rng() * 6.28);
  for (let k = 0; k < 6; k++) dp.quad('PropaneTank', around(LODGE, 30, 110), rng() * 6.28);
  for (let k = 0; k < 6; k++) dp.quad('Bench', around(LODGE, 50, 120), rng() * 6.28);
  for (let k = 0; k < 6; k++) dp.quad('Sandbags', around(LAKE_DOCK, 40, 100), rng() * 6.28);
  const roadsDense = m.roads.map((r) => r.points as Pt[]);
  for (const rd of roadsDense.filter((_, i) => i < 2)) for (let s = 140; s < polyLength(rd) - 60; s += 120) { const { p, t } = alongPoly(rd, s); dp.quad('UtilityPole', [p[0] - t[1] * 26, p[1] + t[0] * 26], Math.atan2(t[1], t[0])); }

  // the crags along every ridge foot: where the floor ends the rock begins
  const rrng = rngOf(9031);
  const rspan = (a: number, b: number): number => a + (b - a) * rrng();
  for (let n = 0; n < 3600; n++) {
    const a = 60 + rrng() * 60; const r = Math.sqrt(rrng()) * 2980;
    const qS = pcS(a, r); const q = flip(qS);
    const sd = floorSDc(qS);
    if (sd < -4 || sd > 44) continue;
    const roll = rrng();
    dp.quad(roll < 0.45 ? 'CliffRock' : roll < 0.8 ? 'Scree' : 'CliffSlab', q, rspan(0, 6.28), { scale: Math.round(rspan(0.5, 1.0) * 100) / 100, maxSlope: 60 });
  }
  // the pine ridges: thin at the edge, thick in the deep, in clumps (each piece is a whole sextet, so a sixth of the attempts stand six times)
  for (let n = 0; n < 9000; n++) {
    const a = 60 + rrng() * 60; const r = Math.sqrt(rrng()) * 4200;
    const qS = pcS(a, r); const sd = floorSDc(qS);
    const dKeep = rrng(); const dKind = rrng(); const dAng = rrng() * 6.28; const dScale = rrng();
    if (sd > -6) continue;
    const q = flip(qS);
    const deep = smooth(0, 110, -sd);
    const clump = 0.75 + 0.25 * smooth(-0.35, 0.25, snoise(61, q, 110));
    if (dKeep > (0.2 + 0.8 * deep) * clump * 0.95) continue;
    const tpl = dKind < 0.06 ? 'BushLow' : dKind < 0.1 ? 'BushTall' : dKind < 0.2 ? 'TreeBirch' : 'TreePine';
    const bush = tpl.startsWith('Bush');
    const scale = Math.round((bush ? 0.9 + 0.5 * dScale : tpl === 'TreeBirch' ? 0.95 + 0.3 * dScale : 0.85 + 0.4 * dScale + 0.3 * deep * dScale) * 100) / 100;
    dp.quad(tpl, q, dAng, { scale, maxSlope: 60, ignore: ['forest'] });
  }
  // a thin stand of pines and scrub on the floors, away from the roads and yards
  for (let n = 0; n < 3200; n++) {
    const a = 60 + rrng() * 60; const r = Math.sqrt(rrng()) * 2900;
    const qS = pcS(a, r); const sd = floorSDc(qS);
    if (sd < 30 || lakeSD(qS) > -70) continue;
    const q = flip(qS);
    if (snoise(62, q, 120) < 0.12) continue;
    dp.quad(rrng() < 0.55 ? 'TreePine' : rrng() < 0.5 ? 'BushLow' : 'BushTall', q, rspan(0, 6.28), { scale: Math.round(rspan(0.8, 1.3) * 100) / 100 });
  }
  if (process.env['HERO_DEBUG'] !== undefined) console.log(`decor ${m.decor.length}`, [...dp.refused].map(([k, v]) => `${k} ${v}`).join(', '));
}

// ───────────────────────────────────────────────────────────── output
export function writeHollowmere(outDir: string): { objects: number; folder: string } {
  const m = buildHollowmere();
  const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
  const files = encodeFolder(folder, { deflate: (b: Uint8Array) => new Uint8Array(deflateSync(b, { level: 9 })) });
  mkdirSync(outDir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(outDir, name), bytes);
  if (process.env['HERO_DEBUG'] !== undefined) console.log([...m.refused].map(([k, v]) => `${k} ${v}`).join('\n'));
  return { objects: m.objects.length, folder: outDir };
}

/** Where base 1's mouths are: the centre of each opening, its bearing from the base (world degrees), the clear width, the unit vectors pointing out of the hollow and across the opening, and the half length of a line that spans it. */
export function mouthGates(): { centre: Pt; bearing: number; clear: number; out: Pt; across: Pt; reach: number }[] {
  return MOUTH_CENTRES.map((c, i) => { const o = unit(BASE, c); const w = MOUTH_W[i] as number; return { centre: c, bearing: (Math.atan2(o[1], o[0]) * 180) / Math.PI, clear: w, out: o, across: [-o[1], o[0]] as Pt, reach: w / 2 + 24 }; });
}

/** The fixed camera spots (hero-maps.md step 3): where the screenshots are taken, so every revision is judged from the same places. */
const spot = (p: Pt): [number, number] => [Math.round(p[0]), Math.round(p[1])];
const between = (a: Pt, b: Pt, t: number): Pt => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
export const SPOTS = [
  { id: 'zoomed-out', at: [3000, 3000], zoom: 'max' },
  { id: 'p1-hollow', at: spot(BASE), zoom: 560 },
  { id: 'p1-mouths', at: spot([BASE[0], BASE[1] + 250]), zoom: 1000 },
  { id: 'village-green', at: spot(BAY_CENTRE), zoom: 760 },
  { id: 'green-dock', at: spot(BAY_DOCK), zoom: 420 },
  { id: 'frozen-lake', at: [3000, 3000], zoom: 1400 },
  { id: 'ski-lodge', at: spot(LODGE), zoom: 420 },
  { id: 'chairlift', at: spot(flip(pcS(106, 1140))), zoom: 520 },
  { id: 'lakeside-road', at: spot(flip(pcS(90, 1480))), zoom: 520 },
] as const;
void between;
