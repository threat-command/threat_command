// Coldwater Basin, the ninth hero map and the second six-player one (docs/plans/hero-maps.md, map 09). Written to `content/maps/core/coldwater/` by
//   npm run maps:hero -- coldwater
// A reservoir of deep, impassable water fills the middle of a 6,000 square. Six green valleys run down from the rim to a beach shelf round the water, one base at the head of each valley. The valley walls
// and the rim are forced-shut ridges. Each base is a round valley head with three mouths (150 wide, about 470 across): two side valleys over the rim, one to each neighbour, and one down-valley to the
// shelf. A side arm of the reservoir runs out along the line halfway between every two valleys and is held back by a dam: the side valley between two bases crosses on the dam crest, and the beach shelf
// round the water crosses each arm on a pair of bridges, so the fights are at the six dams and the six bridges.
//
// Drawn once for P1's sixth in the concept's screen frame (x east, y DOWN the page; P1 at the bottom, P2 to P6 clockwise) like Brightmesa, and every field is evaluated at the point turned into that sixth
// (`canonS`), so the map is six-fold symmetric (`c6`) by construction (exact in the fields, true to the nearest cell in the rasters).
// World coordinates: x east, y north; `S(x, y)` turns a sketch point into a world point; the k-th start is the first turned k sixths clockwise (`rotK`).
//
// Ground: the existing green textures (Meadow, MossyGrass, Loam, Dirt, Path, Gravel, Sand, Rock, Cliff, Clay, Paving). Landmarks (map-09 step 4, `LANDMARKS`): the `TurbineHall` (Tripo) on the shelf
// at the foot of each main valley and again at the foot of each dam; the dam wall and the spillway are the crest's shaped ground with a parapet of decor barriers. The power pylons up each main
// valley are the landmark PowerPylon (map-props-art 4.7); no placeholders are left. The pines are render-only decor.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { encodeFolder } from '../../../packages/mapkit/src';
import { DecorPlacer, HeroMap, catmull, clamp, dist, distPoly, hyp, mix, noise2, polyLength, rngOf, smooth, unit, alongPoly, garrisonCivic, moveArmedObjectives, placeObjectives } from './kit';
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
const bearingS = (q: Pt): number => (Math.atan2(q[1] - CTR[1], q[0] - CTR[0]) * 180) / Math.PI;

export const BASE_S: Pt = pcS(90, 2200);
export const BASE: Pt = flip(BASE_S);
export const START_POSITIONS: Pt[] = [0, 1, 2, 3, 4, 5].map((k) => rotK(BASE, k));
/** A sketch point `d` from P1 at a sketch bearing. */
const lpS = (psi: number, d: number): Pt => [BASE_S[0] + d * Math.cos(rad(psi)), BASE_S[1] + d * Math.sin(rad(psi))];

export const BASE_H = 60;
export const WATER_LEVEL = 57.5;
const BED = 44;
/** How far the ridges stand above the valley floors at the rim (they are lower near the water), and how wide their face is (steep at the foot, flat on the top). */
const FACE_W = 26;
const ridgeRise = (r: number): number => 30 + 22 * smooth(1300, 2900, r);

// ───────────────────────────────────────────────────────────── the valleys (sketch frame, P1's sixth)
const POCKET_C: Pt = [BASE_S[0], BASE_S[1] - 10];
const POCKET_R = 640;
const pocketR = (t: number): number => { const u = t - Math.PI / 2; return POCKET_R * (1 + 0.035 * Math.cos(3 * u) + 0.025 * Math.cos(5 * u)); };
const pocketSD = (q: Pt): number => pocketR(Math.atan2(q[1] - POCKET_C[1], q[0] - POCKET_C[0])) - hyp(q[0] - POCKET_C[0], q[1] - POCKET_C[1]);

export const RING_W = 160;
export const SPOKE_W = 150;
/** The side valley from P1 to P2 (a link): out of P1's pocket, over the rim, across the dam on the line halfway between the two starts, and mirrored into P2's pocket. */
const HALF: Pt[] = [lpS(185, 420), pcS(106, 2285), pcS(110.5, 2200), pcS(115.5, 2225), pcS(120, 2255)];
const LINK: Pt[] = [...HALF, ...HALF.map((p) => rotS(mirrorS(p), 1)).reverse().slice(1)];
const LINK_DENSE: Pt[] = catmull(LINK, 14);
/** The link that arrives at P1 from P6 (the turn of a link by minus one sixth). */
const LINK_PREV: Pt[] = LINK_DENSE.map((p) => rotS(p, -1));
/** The main valley down to the shelf. */
const SPOKE: Pt[] = [lpS(270, 380), pcS(90, 1650), pcS(89.2, 1560), pcS(90.8, 1450), pcS(90.6, 1330), pcS(90, 1200), pcS(90, 1000)];
const SPOKE_DENSE: Pt[] = catmull(SPOKE, 14);
const spokeHalf = (r: number): number => SPOKE_W / 2 + 62 * smooth(1480, 1240, r);
/** The tailwater flat below each dam, where the side valley widens. */
const BAY_C: Pt = pcS(120, 2480);
const bayR = (a: number): number => 370 * (1 + 0.05 * Math.cos(rad(3 * (a - 120))));
const baySD = (q: Pt): number => bayR(bearingS(q)) - hyp(q[0] - BAY_C[0], q[1] - BAY_C[1]);

// the reservoir, its six side arms (one on every line halfway between two valleys) and the beach shelf round it
const RES_R = (phi: number): number => 800 + 28 * Math.cos(rad(6 * (phi - 90)));
const SHELF_R = (phi: number): number => 1210 + 22 * Math.cos(rad(6 * (phi - 90)));
const ARM_END = 2135;
const armHalf = (t: number): number => 125 - 25 * smooth(900, 2100, t);
/** The signed distance into the arm on the line at bearing 120 (positive in the water; its round end is at `ARM_END`). */
function armSD0(q: Pt): number {
  const dx = q[0] - CTR[0]; const dy = q[1] - CTR[1]; const a = rad(120); const ux = Math.cos(a); const uy = Math.sin(a);
  const t = dx * ux + dy * uy; const perp = Math.abs(-dx * uy + dy * ux);
  if (t < 0) return -999;
  if (t <= ARM_END) return armHalf(t) - perp;
  return armHalf(ARM_END) - hyp(t - ARM_END, perp);
}
/** The signed distance into the water at a point already in P1's sixth: the reservoir and the two arms on its edges (bearings 60 and 120). */
function wetSDc(q: Pt): number {
  const rr = hyp(q[0] - CTR[0], q[1] - CTR[1]);
  let sd = RES_R(bearingS(q)) - rr;
  if (rr > 700) sd = Math.max(sd, armSD0(q), armSD0(rotS(q, 1)));
  return sd;
}
/** The dam crest: a raised bank across the end of the arm, 0 to 1 (the side valley is on it). */
function crestAt(q: Pt): number {
  let best = 0;
  for (const z of [q, rotS(q, 1)]) {
    const dx = z[0] - CTR[0]; const dy = z[1] - CTR[1]; const a = rad(120);
    const t = dx * Math.cos(a) + dy * Math.sin(a); const perp = Math.abs(-dx * Math.sin(a) + dy * Math.cos(a));
    best = Math.max(best, smooth(2150, 2178, t) * (1 - smooth(2335, 2362, t)) * (1 - smooth(200, 270, perp)));
  }
  return best;
}

/** The signed distance into the valley floor at a sketch point already in P1's sixth: positive on the floor (the pocket, the valleys, the tailwater flats, the shelf and the water), negative on the ridge. */
function floorSDc(q: Pt): number {
  let sd = pocketSD(q);
  const rr = hyp(q[0] - CTR[0], q[1] - CTR[1]);
  if (rr < 1500) { const sh = SHELF_R(bearingS(q)) - rr; if (sh > sd) sd = sh; }
  if (rr > 700) { const w = wetSDc(q) + 4; if (w > sd) sd = w; }
  if (rr > 1900) {
    const rd = RING_W / 2 - Math.min(distPoly(q, LINK_DENSE), distPoly(q, LINK_PREV)); if (rd > sd) sd = rd;
    const b1 = baySD(q); if (b1 > sd) sd = b1;
    const b2 = baySD(rotS(q, 1)); if (b2 > sd) sd = b2;
  }
  if (rr < 1760) { const sp = spokeHalf(rr) - distPoly(q, SPOKE_DENSE); if (sp > sd) sd = sp; }
  return sd;
}
/** The signed distance into the floor at a world point. */
export const floorSD = (p: Pt): number => floorSDc(canonS(flip(p)));
/** The signed distance into the water at a world point (positive in it). */
export const wetSD = (p: Pt): number => wetSDc(canonS(flip(p)));
/** True where the ground is ridge (forced shut), at a world point. */
export const isRidge = (p: Pt): boolean => floorSD(p) < 0;

// the mouths: where each valley's centre line leaves P1's pocket
function crossing(dense: readonly Pt[]): Pt {
  for (const q of dense) if (pocketSD(q) < 0) return q;
  throw new Error('a valley never leaves the pocket');
}
const MOUTH_S: Pt[] = (() => { const a = crossing(LINK_DENSE); return [a, crossing(SPOKE_DENSE), mirrorS(a)]; })();
/** The centre of each of P1's mouths, in the world: toward P2, down the valley to the shelf, toward P6. */
export const MOUTH_CENTRES: Pt[] = MOUTH_S.map(flip);
const MOUTH_W = [RING_W, SPOKE_W, RING_W];
const MOUTHS_ALL: Pt[] = START_POSITIONS.flatMap((_, k) => MOUTH_CENTRES.map((c) => rotK(c, k)));

/** The two supply docks of P1's pocket (the other pockets hold their turns): behind the base, either side of its back. */
export const HOME_DOCKS: Pt[] = [flip(lpS(125, 400)), flip(lpS(55, 400))];
/** The shared docks: one in each tailwater flat below a dam and one on the shelf beside the turbine hall. */
export const BAY_DOCK: Pt = flip(pcS(120, 2455));
export const SHORE_DOCK: Pt = flip(pcS(110, 1100));
export const BAY_CENTRE: Pt = flip(BAY_C);
export const TURBINE_HALL: Pt = flip(pcS(99, 1085));

// the bridges over each arm where the shelf road crosses it: two decks 80 apart (a deck is 40 wide), each end on a bank
const A0 = pcS(120, 1000);
const TDIR: Pt = [Math.cos(rad(210)), Math.sin(rad(210))];
const RDIR: Pt = [Math.cos(rad(120)), Math.sin(rad(120))];
const BR_REACH = 175;
const DECK_OFF = 40;
const JB_REACH = BR_REACH + 70;
/** P1's side of the bridge on the line at bearing 120, as sketch pairs (from, to) for the two decks, in the frame of that line. */
const DECKS_S: [Pt, Pt][] = [1, -1].map((s) => [
  [A0[0] - TDIR[0] * BR_REACH + RDIR[0] * DECK_OFF * s, A0[1] - TDIR[1] * BR_REACH + RDIR[1] * DECK_OFF * s],
  [A0[0] + TDIR[0] * BR_REACH + RDIR[0] * DECK_OFF * s, A0[1] + TDIR[1] * BR_REACH + RDIR[1] * DECK_OFF * s],
] as [Pt, Pt]);
const JB_NEAR_S: Pt = [A0[0] - TDIR[0] * JB_REACH, A0[1] - TDIR[1] * JB_REACH];
const JB_FAR_S: Pt = [A0[0] + TDIR[0] * JB_REACH, A0[1] + TDIR[1] * JB_REACH];
const bridgeWorld = (k: number): [Pt, Pt][] => DECKS_S.map(([a, b]) => [rotK(flip(a), k), rotK(flip(b), k)]);
/** The centre of the bridge over the arm at bearing 120 (world). */
export const BRIDGE_CENTRE: Pt = flip(A0);
/** A sketch point on the dam across the arm at bearing 120: `t` out along the arm (the crest runs from 2150 to 2362), `off` across it. */
const crestPt = (t: number, off: number): Pt => { const a = rad(120); return [CTR[0] + Math.cos(a) * t + TDIR[0] * off, CTR[1] + Math.sin(a) * t + TDIR[1] * off]; };
/** The powerhouse at the foot of that dam (world): below the crest, to one side of the side valley, clear of the tailwater dock. */
const DAM_HALL_T = 2400;
const DAM_HALL_OFF = 85;
export const DAM_POWERHOUSE: Pt = flip(crestPt(DAM_HALL_T, -DAM_HALL_OFF));
/** The dam's parapet: concrete barriers (decor) along the water face of the crest, `t` out along the arm, from `-PARAPET_HALF` to `PARAPET_HALF` across it. */
const PARAPET_T = 2184;
const PARAPET_HALF = 150;

// ───────────────────────────────────────────────────────────── the ground
/** The orbit mean of a value noise: smooth across the lines between sixths and the same in every sixth. */
const snoise = (seed: number, p: Pt, scale: number): number => { let t = 0; for (const q of orbit(p)) t += noise2(seed, q[0], q[1], scale); return t / FOLD; };
/** A world point turned into P1's sixth. */
const canonW = (p: Pt): Pt => flip(canonS(flip(p)));

function heightField(p: Pt, q: Pt, sd: number, wet: number): number {
  const rr = hyp(q[0] - CTR[0], q[1] - CTR[1]);
  if (sd >= 0) {
    const dStart = dist(canonW(p), BASE);
    let h = BASE_H + 0.9 * (1.1 * snoise(11, p, 240) + 0.5 * snoise(12, p, 85)) * smooth(180, 300, dStart) * (wet > -30 ? 0.2 : 1);
    h += 3 * crestAt(q);
    if (wet > -10) h = Math.min(h, mix(BASE_H, BED, smooth(-10, 70, wet)));
    return h;
  }
  const t = clamp(-sd / FACE_W, 0, 1);
  return BASE_H + ridgeRise(rr) * (1 - (1 - t) * (1 - t)) + t * (3.2 * snoise(13, p, 70) + 7 * snoise(14, p, 230) + 3 * snoise(15, p, 120));
}

// ───────────────────────────────────────────────────────────── the capturable structures (docs/plans/2050-objectives-build.md section 4)
// Three of each on a six-player map (solar.io: fairness first): a site is given once and placed at its two 120-degree images (`fold: 3`), so each type stands on every other bisector between two bases
// and every start borders one of each. A bisector is the line equally far from the two bases beside it, so every start is the same straight-line distance from its nearest one of each type.
// The plan puts the three between-the-bases types at 35 to 60% of the start ring from the centre, but on this map the reservoir fills that ground: the bisector is the side arm of the water and
// the beach shelf is cut by it, so no dry ground lies on it between 770 and 2500 from the centre except the dam crest's road. The one dry ground on every bisector is the bay on the rim side of
// the dam (2600 to 2820 from the centre, the bay dock at 2440), halfway between the two valleys' bases and about 1250 from each. So the band is widened to the bay (115 to 130% of the ring) and
// every structure stands there: the cannon and the solar tower on the bisectors at sketch bearings 0, 120 and 240, the war factory and the drone tower on 60, 180 and 300, each pair 210 apart
// on its bay (the nearer 2610 out, the farther 2820). Holding a structure means crossing a dam, so it is still a trip away from home. The bay reaches 94% of the way to the edge on the axis, 81% on the others.
const bisector = (bearing: number, r: number): Pt => flip(pcS(bearing, r));
const OBJECTIVE_FIELD = { sym: { fold: 3, image: (p: Pt, k: number): Pt => rotK(p, 2 * k) }, starts: START_POSITIONS, band: [1.15, 1.3] as const };
const OBJECTIVE_SITES: ObjectiveSite[] = [
  { role: 'cannon', at: bisector(120, 2610) },
  // the built solar hull is a 52 by 52 box (was 36 square when the bay was cut): set square to the dam (the bisector is -120 degrees in the world, and a
  // square's footprint at -30 is the same as at -120), so the corner that stood on the bay's cut wall at 0 degrees stays inside the recess. Position and
  // orbit are unchanged, so the starts' fairness is unchanged.
  { role: 'solar', at: bisector(120, 2820), angle: -Math.PI / 6 },
  { role: 'factory', at: bisector(180, 2610) },
  { role: 'droneTower', at: bisector(180, 2820) },
];
/** Two garrison buildings per start: two whole six-fold orbits of civic props. The only civic buildings outside the base pockets are the keepers' cottages in each bay, so the two orbits are the two cottages of the bay (66 apart). */
const GARRISON_FIELD = { sym: { fold: FOLD, image: rotK }, starts: START_POSITIONS, perStart: 2, apart: 50 };

// ───────────────────────────────────────────────────────────── the build
export function buildColdwater(): HeroMap {
  const m = new HeroMap({
    id: 'u2050.coldwater', title: 'Coldwater Basin', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.temperate', size: SIZE, border: 30, base: BASE_H, seed: 1209,
    description: 'A reservoir of deep water in the middle and six green valleys running down to it, a base at the head of each. Every base has three mouths: two side valleys over the rim, one to each neighbour, and one down to the shore. A dam holds each side arm of the reservoir and carries the side valley across; the shore road crosses each arm on a bridge.',
    textures: [
      { type: T('Meadow'), tilesAcross: 4 }, { type: T('MossyGrass'), tilesAcross: 4 }, { type: T('Loam'), tilesAcross: 4 }, { type: T('Dirt'), tilesAcross: 4 }, { type: T('Path'), tilesAcross: 4 },
      { type: T('Gravel'), tilesAcross: 4 }, { type: T('Sand'), tilesAcross: 4 }, { type: T('Rock'), tilesAcross: 4 }, { type: T('Cliff'), tilesAcross: 4 }, { type: T('Clay'), tilesAcross: 4 },
      { type: T('Paving'), tilesAcross: 2 },
    ],
  });
  const rng = rngOf(77);

  // ── ground: the height of every sample, then the cells forced shut (every cell whose centre is on the ridge)
  const sdS = new Float32Array(m.sx * m.sy); const wetS = new Float32Array(m.sx * m.sy);
  m.forSamples((k, x, y) => {
    const q = canonS(flip([x, y])); const sd = floorSDc(q); const wet = wetSDc(q);
    sdS[k] = sd; wetS[k] = wet; m.height[k] = heightField([x, y], q, sd, wet);
  });
  m.forCells((k, x, y) => { if (floorSD([x, y]) < 0) m.block[k] = 1; });
  m.traceWater(WATER_LEVEL, null);

  // ── roads (Gravel, each with its five turns): the side valley through every dam to the next start, the main valley down to the shore, and the shore road with its bridges
  const road = (type: string, ctrl: Pt[], steps = 8): void => {
    const a = catmull(ctrl, steps);
    for (let k = 0; k < FOLD; k++) m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type, points: a.map((q) => rp(flip(rotS(q, k)))), tight: false });
  };
  road('u2050.road.Gravel', [BASE_S, ...LINK, rotS(BASE_S, 1)]);
  road('u2050.road.Gravel', [BASE_S, lpS(270, 300), ...SPOKE.slice(1)]);
  const JB_A = rotS(JB_FAR_S, -1);
  road('u2050.road.Gravel', [JB_A, pcS(75, 1000), pcS(90, 1000), pcS(105, 1000), JB_NEAR_S]);
  for (const [a, b] of DECKS_S) {
    for (let k = 0; k < FOLD; k++) {
      m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type: 'u2050.road.Gravel', points: [rp(flip(rotS(a, k))), rp(flip(rotS(JB_NEAR_S, k)))], tight: false });
      m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type: 'u2050.road.Gravel', points: [rp(flip(rotS(b, k))), rp(flip(rotS(JB_FAR_S, k)))], tight: false });
    }
  }
  for (let k = 0; k < FOLD; k++) bridgeWorld(k).forEach(([from, to], i) => m.bridges.push({ uid: `b${String(m.bridges.length + 1).padStart(2, '0')}`, template: 'u2050.bridge.Span', from: rp(from), to: rp(to), name: i === 0 ? `shore-bridge.${k + 1}` : null }));

  // ── supply: two inside each pocket, one in each tailwater flat below a dam and one on the shelf beside the turbine hall
  for (const d of [...HOME_DOCKS, BAY_DOCK, SHORE_DOCK]) for (let k = 0; k < FOLD; k++) { const q = rotK(d, k); m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: rp(q), z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(q, 50); }
  START_POSITIONS.forEach((s) => m.players.push({ start: s, team: null }));

  // ── the AI's lanes, far end first, for target 1 (P1); target t is the same lane turned t - 1 sixths. The centre lane comes up the main valley from the shore; the flank and backdoor lanes come
  // over the dam on each side.
  const centreLane: Pt[] = [pcS(90, 900), pcS(90, 1000), ...SPOKE.slice(1).reverse().slice(1), lpS(270, 300)].map(flip);
  const flankLane: Pt[] = [pcS(120, 2255), pcS(115.5, 2225), pcS(110.5, 2200), pcS(106, 2285), lpS(185, 420), lpS(185, 300)].map(flip);
  const backLane: Pt[] = [pcS(60, 2255), mirrorS(pcS(115.5, 2225)), mirrorS(pcS(110.5, 2200)), mirrorS(pcS(106, 2285)), mirrorS(lpS(185, 420)), mirrorS(lpS(185, 300))].map(flip);
  for (let t = 0; t < FOLD; t++) for (const [role, ctrl] of [['center', centreLane], ['flank', flankLane], ['backdoor', backLane]] as [string, Pt[]][]) m.lanes.push({ role, target: t + 1, points: ctrl.map((q) => rp(rotK(q, t))) });

  // ── the capturable structures, registered before any prop or decor so those keep clear of them
  placeObjectives(m, OBJECTIVE_FIELD, OBJECTIVE_SITES);
  paintGround(m, sdS, wetS);
  dress(m, rng);
  addDecals(m);
  paintSurfaces(m);
  scenery(m);
  garrisonCivic(m, GARRISON_FIELD);
  // The western shore route bends inward from the old outer band.
  moveArmedObjectives(m, { ...OBJECTIVE_FIELD, band: [1.04, 1.3] }, [
    { role: 'cannon', at: [5602, 2964] },
    { role: 'droneTower', at: [4172, 1018] },
  ]);
  return m;
}

// ───────────────────────────────────────────────────────────── paint
const [S_MEADOW, S_MOSS, S_LOAM, S_DIRT, S_PATH, S_GRAVEL, S_SAND, S_ROCK, S_CLIFF, S_CLAY, S_PAVING] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

function paintGround(m: HeroMap, sdS: Float32Array, wetS: Float32Array): void {
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y]; const sd = sdS[k] as number; const wet = wetS[k] as number;
    const q = canonS(flip(p)); const dBase = dist(canonW(p), BASE);
    if (sd < 0) {
      // the ridge: rock and cliff down the face, then meadow and moss on the top with patches of loam and rock
      const t = -sd;
      m.paint[k] = t < FACE_W + 6 ? (snoise(21, p, 40) > 0.12 ? S_ROCK : S_CLIFF) : snoise(22, p, 160) > 0.42 ? S_ROCK : snoise(23, p, 90) > 0.12 ? S_MOSS : snoise(35, p, 200) > 0.3 ? S_LOAM : S_MEADOW;
      return;
    }
    // the valley floor: meadow with moss and dirt patches
    m.paint[k] = snoise(24, p, 130) > 0.3 ? S_MOSS : snoise(25, p, 200) > 0.4 ? S_LOAM : S_MEADOW;
    if (sd < 16 + 8 * snoise(26, p, 30)) m.paint[k] = snoise(27, p, 26) > 0.1 ? S_ROCK : S_DIRT; // talus at the foot of the ridge
    const pk = pocketSD(q);
    if (pk > 0 && dBase < 200 + 20 * snoise(28, p, 60)) m.paint[k] = snoise(29, p, 40) > 0.1 ? S_PATH : S_DIRT;
    if (pk > 0 && dBase < 92 + 12 * snoise(30, p, 50)) m.paint[k] = snoise(31, p, 30) > 0.15 ? S_GRAVEL : S_DIRT;
    // the shore: a beach of sand and gravel, the bed of clay and gravel under the water
    if (wet > -70) m.paint[k] = wet > 12 ? (snoise(32, p, 90) > 0.2 ? S_CLAY : S_GRAVEL) : wet > -22 + 8 * snoise(36, p, 40) ? (snoise(37, p, 30) > 0 ? S_GRAVEL : S_SAND) : snoise(38, p, 50) > -0.1 ? S_SAND : S_MEADOW;
    // the dam crest: gravel
    if (crestAt(q) > 0.5) m.paint[k] = snoise(39, p, 30) > -0.2 ? S_GRAVEL : S_DIRT;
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

/** Surfaces laid after the buildings: trodden earth under the sheds and cottages, paving round the turbine hall, and a worn verge beside every road. */
function paintSurfaces(m: HeroMap): void {
  const aprons: [RegExp, number, number][] = [[/\.(CivWarehouse|CivBlock|CivShop|Barn)$/, 40, S_GRAVEL], [/\.(SuburbRanch|SuburbHouse|CivCottage)$/, 30, S_DIRT], [/\.(CarTruck|CarWreck|CarSedan)$/, 16, S_DIRT], [/\.(WaterTreatment)$/, 34, S_GRAVEL], [/\.(PowerPlant|TurbineHall)$/, 60, S_PAVING]];
  for (const o of m.objects) {
    const rule = aprons.find((a) => a[0].test(o.template)); if (rule === undefined) continue;
    const c = o.pos as Pt; const [, r, surface] = rule;
    window(m, c, r + 8, (k, x, y) => {
      const v = m.paint[k] as number;
      if ((m.height[k] as number) > BASE_H + 4 || (m.height[k] as number) < WATER_LEVEL + 1.5 || v === S_PAVING) return;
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
    if ((m.height[k] as number) > BASE_H + 1.5 || (m.height[k] as number) < WATER_LEVEL + 1.5 || (v !== S_MEADOW && v !== S_MOSS && v !== S_DIRT && v !== S_CLAY && v !== S_LOAM && v !== S_SAND)) return;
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

/** The swap points still waiting for a Tripo landmark model (map-09 step 4). None are left: the turbine hall (`TurbineHall`, map-props-art.md 4.6) and the power pylon (`PowerPylon`, 4.7) are
 * built; the dam wall and the spillway are the shaped ground of each crest (a raised bank, painted, with a concrete parapet of decor barriers along its water face), so they need no model. */
export const PLACEHOLDERS: { name: string; model: string; standIn: string }[] = [];
/** The landmark models in place, one sextet each: the turbine hall on the shelf at the foot of each main valley, and a second one at the foot of each dam, its penstocks to the dam. */
export const LANDMARKS: { name: string; template: string }[] = [
  { name: 'turbine-hall', template: 'u2050.prop.TurbineHall' },
  { name: 'dam-powerhouse', template: 'u2050.prop.TurbineHall' },
];
/** The power line up each main valley: pylons this far apart beside the road, their cross arms square to the line (map-props-art.md 4.7). */
export const PYLON = { name: 'pylon', template: 'u2050.prop.PowerPylon', spacing: 105, perValley: 3 };

function dress(m: HeroMap, rng: () => number): void {
  const roadLines = m.roads.map((r) => r.points as Pt[]);
  const lanes = m.lanes.map((l) => l.points);
  const decks: [Pt, Pt][] = [0, 1, 2, 3, 4, 5].flatMap((k) => bridgeWorld(k));
  const jbs: Pt[] = [0, 1, 2, 3, 4, 5].flatMap((k) => [rotK(flip(JB_NEAR_S), k), rotK(flip(JB_FAR_S), k)]);
  m.keepClear('pad', (p, r) => START_POSITIONS.some((s) => dist(p, s) < 290 + r));
  m.keepClear('mouth', (p, r) => MOUTHS_ALL.some((c) => dist(p, c) < 95 + r));
  m.keepClear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 36 + r));
  m.keepClear('road', (p, r) => roadLines.some((rd) => distPoly(p, rd) < 19 + r));
  m.keepClear('dock', (p, r) => [...HOME_DOCKS, BAY_DOCK, SHORE_DOCK].some((d) => orbit(d).some((q) => dist(p, q) < 56 + r)));
  m.keepClear('wall', (p, r) => floorSD(p) < 14 + r);
  m.keepClear('shore', (p, r) => wetSD(p) > -30 - r);
  m.keepClear('bridge', (p, r) => decks.some(([a, b]) => distSegP(p, a, b) < 60 + r) || jbs.some((j) => dist(p, j) < 90 + r));
  const skipTown = ['lane', 'road'];

  // ── the turbine hall at the foot of each main valley: on the shelf, its long front with the tailrace arches (+Z) to the water, a paved yard, and the pylons marching up the valley beside the road
  hexPlace(m, P('TurbineHall'), TURBINE_HALL, headingOf(pcS(99, 1085), CTR), { r: 44, rc: 34, gap: 8, skip: skipTown, name: 'turbine-hall' });
  const spokeLen = polyLength(SPOKE_DENSE);
  for (let s = spokeLen - 330; s < spokeLen - 20; s += PYLON.spacing) {
    const { p, t } = alongPoly(SPOKE_DENSE, s);
    hexPlace(m, P('PowerPylon'), flip([p[0] + -t[1] * -78, p[1] + t[0] * -78]), headingOf([0, 0], t), { r: 18, rc: 12, gap: 4, skip: ['lane'], name: PYLON.name });
  }
  // the shore cottages round the dock
  for (const [dx, dy, ang] of [[-70, 60, 0.4], [-20, 80, 0.2], [30, 75, -0.1]] as [number, number, number][]) hexPlace(m, P('CivCottage'), flip(pcS(110, 1100)).map((v, i) => v + (i === 0 ? dx : dy)) as Pt, ang, { r: 22, rc: 16, gap: 6, skip: skipTown });

  // ── the dams: the crest is shaped ground (its parapet is decor, `scenery`); at the foot of each, a powerhouse on one side of the side valley, its tailrace front (+Z) downstream and its
  // penstocks back to the dam, and a water treatment plant on the other
  hexPlace(m, P('TurbineHall'), DAM_POWERHOUSE, headingOf(crestPt(2392, 0), crestPt(2492, 0)), { r: 44, rc: 34, gap: 6, skip: skipTown, name: 'dam-powerhouse' });
  hexPlace(m, P('WaterTreatment'), flip(crestPt(2392, 85)), headingOf(crestPt(2392, -50), crestPt(2392, 50)), { r: 20, rc: 16, gap: 6, skip: skipTown });

  // ── the keepers' cottages and a shed in the tailwater flat below each dam
  const bayOut = unit(flip(CTR), flip(BAY_C)); const bayAcross: Pt = [-bayOut[1], bayOut[0]];
  const bc = flip(BAY_C);
  // The middle of each bay is the bisector, where the war factory and the cannon stand (the capturable structures), so the houses stand either side of it: two to a row, 112 across (100 before the war factory's box grew, O4e), and the shed
  // that used to stand in the middle of the first row is gone.
  for (const [row, j] of [[0, 0], [1, 1]] as [number, number][]) for (const i of [-1, 1]) {
    const c: Pt = [bc[0] + bayOut[0] * (150 + 66 * j) + bayAcross[0] * i * 112, bc[1] + bayOut[1] * (150 + 66 * j) + bayAcross[1] * i * 112];
    void row;
    hexPlace(m, i === 1 ? P('CivCottage') : P('SuburbHouse'), c, Math.atan2(bayOut[1], bayOut[0]) + (j === 0 ? 0 : Math.PI), { r: 28, rc: 20, gap: 6, skip: skipTown });
  }
  for (const [dx, dy, ang] of [[-120, -50, 0.3], [130, -30, 2.4]] as [number, number, number][]) hexPlace(m, P('CarWreck'), [bc[0] + bayOut[0] * dy + bayAcross[0] * dx, bc[1] + bayOut[1] * dy + bayAcross[1] * dx], ang, { r: 13, rc: 8, gap: 2, skip: ['lane'] });

  // ── each valley head: sheds and a fence arc behind the base, wrecks and rocks at the shoulders of every mouth
  const back = (psi: number, d: number): Pt => flip(lpS(psi, d));
  hexPlace(m, P('CivWarehouse'), back(90, 450), headingOf(lpS(90, 450), lpS(90, 460)) + Math.PI / 2, { r: 38, rc: 30, gap: 4, skip: skipTown });
  hexPlace(m, P('Barn'), back(70, 470), 0.3, { r: 30, rc: 20, gap: 4, skip: skipTown });
  hexPlace(m, P('Barn'), back(110, 470), Math.PI - 0.3, { r: 30, rc: 20, gap: 4, skip: skipTown });
  hexPlace(m, P('Farmhouse'), back(40, 440), 0.9, { r: 30, rc: 20, gap: 4, skip: skipTown });
  hexPlace(m, P('Farmhouse'), back(140, 440), Math.PI - 0.9, { r: 30, rc: 20, gap: 4, skip: skipTown });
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

  // ── the open floor: stones, boulders and shrubs
  const cover = rngOf(63);
  for (let n = 0; n < 420; n++) {
    const a = cover() * 360; const r = Math.sqrt(cover()) * 2880;
    const p = flip(pcS(a, r));
    if (floorSD(p) < 60 || wetSD(p) > -60 || dist(canonW(p), BASE) < 330) continue;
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
  const flat = (p: Pt): boolean => { const h = m.heightAt(p[0], p[1]); return h > BASE_H - 1 && h < BASE_H + 3.5 && floorSD(p) > 8 && wetSD(p) < -20; };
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
  // the tailwater flat and the foot of the dam: worn ground and oil by the cottages, craters on the road
  const bc = BAY_CENTRE;
  for (let k = 0; k < 6; k++) stamp('worn-patch', scatter(bc, 20, 240), 50 + rg() * 40, rg() * 6.28, 0.8);
  for (let k = 0; k < 6; k++) stamp('oil-stain', scatter(bc, 20, 240), 14 + rg() * 6);
  for (let k = 0; k < 4; k++) crater(scatter(bc, 20, 250));
  // the shelf: worn ground round the turbine hall and the dock, scorch and craters by the bridge
  for (let k = 0; k < 5; k++) stamp('worn-patch', scatter(TURBINE_HALL, 30, 140), 50 + rg() * 40, rg() * 6.28, 0.8);
  for (let k = 0; k < 4; k++) stamp('oil-stain', scatter(SHORE_DOCK, 10, 90), 14 + rg() * 6);
  for (let k = 0; k < 4; k++) stamp('worn-patch', scatter(BRIDGE_CENTRE, 200, 330), 50 + rg() * 30, rg() * 6.28, 0.8);
  for (let k = 0; k < 6; k++) stamp('scorch-ring', scatter(BRIDGE_CENTRE, 220, 360), 34 + rg() * 12, rg() * 6.28, 0.8);
  for (let k = 0; k < 6; k++) crater(scatter(BRIDGE_CENTRE, 220, 360));
}

// ───────────────────────────────────────────────────────────── scenery (decor): pines on the ridges, rocks on the rim, meadow shrubs and a few pines on the floors
const CLUTTER_SEED = 5521;
function scenery(m: HeroMap): void {
  const rng = rngOf(CLUTTER_SEED);
  const dp = new DecorPlacer(m, { minHeight: WATER_LEVEL + 1.2, turn: rotK, fold: FOLD, maxSlope: 3.2 });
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
  // the tailwater flat, the turbine hall and the shore
  for (let k = 0; k < 8; k++) dp.quad(rng() < 0.5 ? 'Barrel' : 'TrashBags', around(BAY_CENTRE, 40, 250), rng() * 6.28);
  for (let k = 0; k < 4; k++) dp.quad('PicnicTable', around(BAY_CENTRE, 90, 250), rng() * 6.28);
  for (let k = 0; k < 8; k++) dp.quad('UtilityBox', around(TURBINE_HALL, 50, 110), rng() * 6.28);
  for (let k = 0; k < 6; k++) dp.quad('ConcreteBarrier', around(TURBINE_HALL, 60, 120), rng() * 6.28);
  for (let k = 0; k < 4; k++) dp.quad('Bench', around(SHORE_DOCK, 30, 90), rng() * 6.28);
  // the dam (shaped ground, map-09 step 4): concrete barriers along both edges of the crest, the water face's line as its parapet, and rubble where the spillway runs out
  const crestHeading = headingOf(crestPt(2342, -50), crestPt(2342, 50));
  for (let off = -260; off <= 260; off += 20) dp.quad('ConcreteBarrier', flip(crestPt(2342, off)), crestHeading);
  for (let off = -PARAPET_HALF; off <= PARAPET_HALF; off += 17) dp.quad('ConcreteBarrier', flip(crestPt(PARAPET_T, off)), crestHeading);
  for (let k = 0; k < 8; k++) dp.quad('RubbleHeap', around(flip(crestPt(2420, 0)), 20, 140), rng() * 6.28);
  const roadsDense = m.roads.map((r) => r.points as Pt[]);
  for (const rd of roadsDense.filter((_, i) => i < 2)) for (let s = 140; s < polyLength(rd) - 60; s += 120) { const { p, t } = alongPoly(rd, s); dp.quad('UtilityPole', [p[0] - t[1] * 26, p[1] + t[0] * 26], Math.atan2(t[1], t[0])); }

  // the rocks along every valley wall: where the floor ends the ridge begins
  const rrng = rngOf(9031);
  const rspan = (a: number, b: number): number => a + (b - a) * rrng();
  for (let n = 0; n < 3400; n++) {
    const a = 60 + rrng() * 60; const r = Math.sqrt(rrng()) * 2980;
    const qS = pcS(a, r); const q = flip(qS);
    const sd = floorSDc(qS);
    if (sd < -4 || sd > 44 || wetSDc(qS) > -30) continue;
    const roll = rrng();
    dp.quad(roll < 0.55 ? 'CliffRock' : roll < 0.8 ? 'Scree' : 'CliffSlab', q, rspan(0, 6.28), { scale: Math.round(rspan(0.5, 1.0) * 100) / 100, maxSlope: 60 });
  }
  // the pine woods on the ridges: thin at the foot, thick in the deep, in clumps
  for (let n = 0; n < 7600; n++) {
    const a = 60 + rrng() * 60; const r = Math.sqrt(rrng()) * 4200;
    const qS = pcS(a, r); const sd = floorSDc(qS);
    if (sd > -FACE_W + 8) continue;
    const q = flip(qS);
    const deep = smooth(FACE_W - 8, 140, -sd);
    const clump = snoise(61, q, 190);
    if (clump < -0.12 + rrng() * 0.5 - 0.5 * deep) continue;
    const roll = rrng();
    const tpl = roll < 0.74 ? 'TreePine' : roll < 0.88 ? 'TreeBirch' : roll < 0.95 ? 'BushTall' : 'BushLow';
    dp.quad(tpl, q, rspan(0, 6.28), { scale: Math.round(rspan(0.85, 1.35) * 100) / 100, maxSlope: 60, ignore: ['forest'] });
  }
  // the floors: meadow shrubs, with a few pines near the walls
  for (let n = 0; n < 2600; n++) {
    const a = 60 + rrng() * 60; const r = Math.sqrt(rrng()) * 2900;
    const qS = pcS(a, r); const sd = floorSDc(qS);
    if (sd < 24 || wetSDc(qS) > -50) continue;
    const q = flip(qS);
    if (snoise(62, q, 120) < 0.02) continue;
    const roll = rrng();
    dp.quad(sd < 120 && roll < 0.4 ? 'TreePine' : roll < 0.7 ? 'BushLow' : 'BushTall', q, rspan(0, 6.28), { scale: Math.round(rspan(0.8, 1.3) * 100) / 100 });
  }
  if (process.env['HERO_DEBUG'] !== undefined) console.log(`decor ${m.decor.length}`, [...dp.refused].map(([k, v]) => `${k} ${v}`).join(', '));
}

// ───────────────────────────────────────────────────────────── output
export function writeColdwater(outDir: string): { objects: number; folder: string } {
  const m = buildColdwater();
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
export const SPOTS = [
  { id: 'zoomed-out', at: [3000, 3000], zoom: 'max' },
  { id: 'p1-pocket', at: spot(BASE), zoom: 560 },
  { id: 'p1-mouths', at: spot([BASE[0], BASE[1] + 250]), zoom: 1000 },
  { id: 'dam-crest', at: spot(BAY_CENTRE), zoom: 760 },
  { id: 'bay-dock', at: spot(BAY_DOCK), zoom: 420 },
  { id: 'reservoir', at: [3000, 3000], zoom: 1400 },
  { id: 'shore-bridge', at: spot(BRIDGE_CENTRE), zoom: 520 },
  { id: 'turbine-hall', at: spot(TURBINE_HALL), zoom: 420 },
  { id: 'main-valley', at: spot(flip(pcS(90, 1480))), zoom: 520 },
] as const;
void mix; void hyp;
