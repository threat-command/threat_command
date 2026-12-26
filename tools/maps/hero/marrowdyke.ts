// Marrowdyke, the fourth hero map and the second four-player one (docs/plans/hero-maps.md, map 04). Written to `content/maps/core/marrowdyke/` by
//   npm run maps:hero -- marrowdyke
// The layout is concept C, "Salt Pans" (solar.io: "This could be the next 4 player"): a 4,800 square map ringed by sea. Four sea channels run in from the middle of each coast to a pool in the centre
// and cut the flat land into four quarters, one base in each corner. A base stands on a headland inside a belt of salt pans (shallow brine in a grid of banks) that only four narrow dykes cross, each about
// 110 wide; each dyke runs to one of the quarter's four crossings. On each channel the outer crossing is a sea causeway near the coast and the inner one a swing bridge by the pool. Each quarter has a fishing
// harbour on its own bank of one channel, between its two crossings there: a quay, a warehouse pier and a gantry crane.
//
// The design is drawn once for P1's quarter (south-west) in the concept's screen frame, and every field is evaluated at a point and at its three quarter-turn images (`rotK`), so the map is four-fold
// symmetric (`c4`) by construction. World coordinates: x east, y north; the concept's y runs down the page, so `S(x, y)` turns a sketch point into a world point. P1 is south-west, P2 north-west, P3 north-east,
// P4 south-east (clockwise); the k-th start is the first turned k quarter circles clockwise. The sketch's "south channel" lies between P1 and P4; P1's own harbour is on its west bank.
//
// Art: the landmarks (map-04 step 4), each named `landmark.*` (`LANDMARKS`): Saltreach's GantryCrane at the quay edge, Lighthouse on the rock at each channel mouth and FishingBoats on the bank
// (Tripo models, map-props-art.md 4.4); the warehouse pier (two of the kit's warehouses), the pumping mill (the kit's farm wind pump among the pans) and the drying shed (the kit's barn beside the pans) need
// no new model. The salt heaps are render-only decor; the sluice gates are the dyke and channel terrain.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { encodeFolder } from '../../../packages/mapkit/src';
import { DecorPlacer, HeroMap, alongPoly, catmull, clamp, dist, distPoly, garrisonCivic, halfTurn, hyp, mix, noise2, moveArmedObjectives, placeObjectives, pointInPoly, polyLength, rngOf, smooth, unit } from './kit';
import type { ObjectiveSite, ObjectiveSymmetry, Pt, Tree } from './kit';

export const SIZE = 4800;
export const MOUTHS_PER_BASE = 4;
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

/** The two supply docks of P1's pocket (the other pockets hold their quarter turns): inside the pan belt, between the dykes. */
export const HOME_DOCKS: Pt[] = [polar(272, 400), polar(358, 400)];
export const BASE_H = 60;
export const WATER_LEVEL = 57.5;
const BED = 44;
const PAN_BED = 53;
const BANK_H = 61;

// ───────────────────────────────────────────────────────────── the sea, the channels and the pool
const coastOff = (t: number): number => 415 + 26 * Math.sin(t / 310 + 0.4) + 16 * Math.sin(t / 117 + 1.3) - 50 * (Math.exp(-((t / 600) ** 2)) + Math.exp(-(((SIZE - t) / 600) ** 2)));
/** The sea off the south edge: positive in the water (the other three edges are its images). */
const seaSD = (q: Pt): number => coastOff(q[0]) - q[1];

const POOL_R = 470;
const poolR = (th: number): number => POOL_R + 28 * Math.sin(4 * th + 0.8) + 9 * Math.sin(8 * th + 0.1);
const poolSD = (q: Pt): number => poolR(Math.atan2(q[1] - CTR[1], q[0] - CTR[0])) - hyp(q[0] - CTR[0], q[1] - CTR[1]);

/** The south channel runs down the page from the pool to the sea, between P1's quarter and P4's: its axis, in sketch x, at sketch y `s`. */
const chanX = (s: number): number => 2400 + 30 * Math.sin(s / 310 + 0.4) + 16 * Math.sin(s / 117 + 1.3);
export const BRIDGE_S = 3160;
export const CAUSEWAY_S = 4100;
const CHAN_HALF = 165;
const NECK_HALF = 108;
/** Half width of the channel at sketch y `s`: 165, a pinch at the swing bridge, and wider again at the mouth. */
const chanHalf = (s: number): number => mix(CHAN_HALF, NECK_HALF, 1 - smooth(50, 200, Math.abs(s - BRIDGE_S))) + Math.max(0, s - 4300) * 0.3;
const chanSD = (q: Pt): number => {
  const s = SIZE - q[1];
  if (s < 2500) return -999;
  return chanHalf(s) - Math.abs(q[0] - chanX(s));
};
const waterSD = (q: Pt): number => Math.max(seaSD(q), poolSD(q), chanSD(q));

/** The breakwater rock at the mouth of the south channel, on P1's side, with the lighthouse on it. */
const ISLE_C: Pt = S(2330, 4425);
const ISLE_R = 56;
const isleSD = (q: Pt): number => ISLE_R + 7 * Math.sin(4 * Math.atan2(q[1] - ISLE_C[1], q[0] - ISLE_C[0]) + 0.6) - dist(q, ISLE_C);

// ───────────────────────────────────────────────────────────── the salt pans: a belt of brine in a grid of banks round each base, crossed by four dykes
const BELT_IN = 555;
const BELT_MID = 700;
const BELT_OUT = 845;
const BELT_TH0 = 196;
const BELT_TH1 = 434;
const BANK_HALF = 8;
/** The dykes' bearings from P1 (sketch degrees): the four mouths, spread 130 degrees. */
export const MOUTH_DEG = [250, 295, 335, 380];
const RADIALS = [240, 262, 272, 284, 308, 322, 347, 358, 369, 392, 404, 416, 428];
const DYKE_CLEAR = 170; // the open width between a dyke's two banks (the analyser measures about 50 less: the cells beside each bank count as shut)
const DYKE_BANK = DYKE_CLEAR / 2 + 8; // the bank's axis, from the dyke's axis
const DYKE_FROM = 470;
const DYKE_TO = 930;
const dirOf = (deg: number): Pt => [Math.cos(rad(deg)), -Math.sin(rad(deg))];
const DYKES: [Pt, Pt][] = MOUTH_DEG.map((d) => [polar(d, DYKE_FROM), polar(d, DYKE_TO)]);
/** The two bank lines of each dyke, over the stretch that crosses the belt. */
const BANK_LINES: [Pt, Pt][] = MOUTH_DEG.flatMap((d) => {
  const u = dirOf(d); const n: Pt = [-u[1], u[0]];
  return [-1, 1].map((s) => [polar(d, BELT_IN - 17, [BASE[0] + n[0] * s * DYKE_BANK, BASE[1] + n[1] * s * DYKE_BANK]), polar(d, BELT_OUT + 17, [BASE[0] + n[0] * s * DYKE_BANK, BASE[1] + n[1] * s * DYKE_BANK])] as [Pt, Pt]);
});
function distSegP(p: Pt, a: Pt, b: Pt): number {
  const vx = b[0] - a[0]; const vy = b[1] - a[1]; const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : clamp(((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2, 0, 1);
  return hyp(p[0] - (a[0] + vx * t), p[1] - (a[1] + vy * t));
}
/** The sketch polar coordinates of a point about P1: radius and bearing, the bearing counted from the belt's first edge so the belt is one run of angles. */
const skPolar = (q: Pt): { r: number; th: number } => {
  const dx = q[0] - BASE[0]; const dy = q[1] - BASE[1];
  let th = ((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360; if (th < BELT_TH0) th += 360;
  return { r: hyp(dx, dy), th };
};
const dykeDist = (q: Pt): number => { let d = Infinity; for (const [a, b] of DYKES) d = Math.min(d, distSegP(q, a, b)); return d; };
/** The distance to the nearest bank of the pans' grid (a ring bank at the inner, middle and outer edge and a radial bank between the dykes); Infinity outside the belt and on a dyke's road. */
const gridBank = (q: Pt): number => {
  const { r, th } = skPolar(q);
  if (r < BELT_IN - BANK_HALF - 14 || r > BELT_OUT + BANK_HALF + 14 || th > BELT_TH1) return Infinity;
  if (dykeDist(q) < DYKE_CLEAR / 2 + 12) return Infinity;
  let d = Math.min(Math.abs(r - BELT_IN), Math.abs(r - BELT_MID), Math.abs(r - BELT_OUT));
  for (const a of RADIALS) d = Math.min(d, Math.abs(th - a) * (Math.PI / 180) * r);
  return d;
};
const inBelt = (q: Pt): boolean => { const { r, th } = skPolar(q); return r >= BELT_IN - BANK_HALF && r <= BELT_OUT + BANK_HALF && th <= BELT_TH1; };
/** Distance from a dyke's bank line (the raised edge of the road across the belt). */
const dykeBankDist = (q: Pt): number => { let d = Infinity; for (const [a, b] of BANK_LINES) d = Math.min(d, distSegP(q, a, b)); return d; };
/** The pan floor and its banks: the height at a point of the belt, or Infinity outside it and on a dyke's road (the dyke keeps its own ground). */
const panH = (q: Pt): number => {
  if (!inBelt(q) || dykeDist(q) <= DYKE_CLEAR / 2 + 6) return Infinity;
  const d = Math.min(gridBank(q), dykeBankDist(q));
  return mix(BANK_H, PAN_BED, smooth(6, 20, d));
};

// the mouths: the dyke where it leaves the pocket
const MOUTH_AT = BELT_IN - 8;
/** The centre of each of P1's mouths, in the world: the middle of the dyke where it enters the pans. */
export const MOUTH_CENTRES: Pt[] = MOUTH_DEG.map((d) => polar(d, MOUTH_AT));
const MOUTHS_ALL: Pt[] = START_POSITIONS.flatMap((_, k) => MOUTH_CENTRES.map((c) => rotK(c, k)));
const MOUTH_CLEAR = DYKE_CLEAR;

// ───────────────────────────────────────────────────────────── the crossings
const CW_REACH = 230; // the sea causeway's reach either side of the channel axis
const CW_HALF = 85;
/** The sea causeway across the south channel near its mouth: a gravel bank of ground, its ends on P1's bank (west) and P4's (east). */
export const SEA_CAUSEWAY: [Pt, Pt] = [S(chanX(CAUSEWAY_S) - CW_REACH, CAUSEWAY_S), S(chanX(CAUSEWAY_S) + CW_REACH, CAUSEWAY_S)];
const CW_W: Pt = S(chanX(CAUSEWAY_S) - 215, CAUSEWAY_S); // P1's head of it
const CW_E: Pt = S(chanX(CAUSEWAY_S) + 215, CAUSEWAY_S); // P4's head
// the swing bridge by the pool: two decks, each end on a bank
const BR_REACH = 200;
const BR_W: Pt = S(chanX(BRIDGE_S) - BR_REACH, BRIDGE_S); // P1's end
const BR_E: Pt = S(chanX(BRIDGE_S) + BR_REACH, BRIDGE_S); // P4's end
const DECK_OFF = 40;
export const SWING_BRIDGES: { from: Pt; to: Pt }[] = [1, -1].map((s) => ({ from: [BR_W[0], BR_W[1] + DECK_OFF * s] as Pt, to: [BR_E[0], BR_E[1] + DECK_OFF * s] as Pt }));
const JB_W: Pt = [BR_W[0] - 70, BR_W[1]]; // where the roads of P1's side meet the bridge
const JB_E: Pt = [BR_E[0] + 70, BR_E[1]];

// ───────────────────────────────────────────────────────────── the contested ground (docs/plans/2050-objectives-build.md section 4)
// The bisector between two neighbouring bases is the middle of a channel, and a pair of structures is fair to every start only within 45 of it, so the ground is made there, in every channel (the
// terrain is four-fold): a long island on the axis between the swing bridge and the harbour pier, with a causeway across the channel through its middle (a crossing of its own, the third on
// each channel), and a mole running seaward from the sea causeway for the solar tower. The island has two pads, 200 apart; the S and N channels put the cannon on the north pad and the war factory
// on the south one, the W and E channels the drone tower on the north pad (their south pads stand empty, dressed as a landing).
const AXIS_X = 2400;
export const ISLE_S: [number, number] = [3315, 3540]; // the island's two pads, sketch y along the south channel
// The war factory (108 by 100 at 2050's scale, O4e) stands on the south pad with its door to the causeway, so the island is wide enough for the box and a cell beyond it, the pad is far enough
// from the causeway for the box to clear its edge, and the island runs on past the pad (ISLE_END) so the back of the box has ground under it.
const ISLAND_R = 76;
const ISLE_END = ISLE_S[1] + 30;
const ISL_A: Pt = S(AXIS_X, ISLE_S[0]);
const ISL_B: Pt = S(AXIS_X, ISLE_S[1]);
const ISL_END: Pt = S(AXIS_X, ISLE_END);
const islandSD = (q: Pt): number => ISLAND_R + 5 * Math.sin(q[1] / 37 + q[0] / 53) - distSegP(q, ISL_A, ISL_END);
/** The causeway across the channel through the middle of the island, 104 wide, its ends on the banks. */
export const ISLE_CW_S = 3415;
const ICW_HALF = 52;
const ICW_REACH = 205;
export const ISLE_CAUSEWAY: [Pt, Pt] = [S(chanX(ISLE_CW_S) - ICW_REACH, ISLE_CW_S), S(chanX(ISLE_CW_S) + ICW_REACH, ISLE_CW_S)];
/** The mole: a spur of gravel from the sea causeway's seaward edge to a round head where the solar tower stands. */
export const MOLE_S = 4295;
const MOLE_R = 52;
const MOLE_A: Pt = S(AXIS_X, 4150);
const MOLE_B: Pt = S(AXIS_X, MOLE_S);
const moleSD = (q: Pt): number => MOLE_R + 4 * Math.sin(q[1] / 41 + q[0] / 47) - distSegP(q, MOLE_A, MOLE_B);
/** Signed distance into the made ground of one quarter's image (positive on its flat top; the bank slopes away over 30 units outside). */
const madeSD = (q: Pt): number => Math.max(islandSD(q), moleSD(q), ICW_HALF - distSegP(q, ISLE_CAUSEWAY[0], ISLE_CAUSEWAY[1]));

// ───────────────────────────────────────────────────────────── the harbour (on P1's bank of the south channel, between its two crossings)
const QUAY_POLY: Pt[] = ([[1900, 3480], [2080, 3440], [2230, 3480], [2290, 3740], [2230, 4000], [2080, 4040], [1900, 4000], [1850, 3740]] as [number, number][]).map(([x, y]) => S(x, y));
const PIER_S = 3620;
const PIER_HALF = 62;
const PIER_DECK = 59.1;
const PIER: [Pt, Pt] = [S(2170, PIER_S), S(chanX(PIER_S) + 30, PIER_S)];
const pierSD = (q: Pt): number => {
  if (q[0] < PIER[0][0] - 30 || q[0] > PIER[1][0] + 30) return -999;
  return Math.min(PIER_HALF - Math.abs(q[1] - PIER[0][1]), q[0] - PIER[0][0], PIER[1][0] - q[0]);
};
const CRANE_AT: Pt = S(chanX(3880) - chanHalf(3880) - 45, 3880);

/** The terrain height at a world point, for the whole map: every feature of P1's quarter evaluated at the point and its three images. */
function heightField(p: Pt): number {
  const imgs = orbit(p);
  let sd = -999; let pan = Infinity; let cw = Infinity; let dyke = Infinity; let bank = Infinity; let pier = -999; let isle = -999; let made = -999;
  for (const q of imgs) {
    sd = Math.max(sd, waterSD(q)); isle = Math.max(isle, isleSD(q)); pier = Math.max(pier, pierSD(q)); made = Math.max(made, madeSD(q));
    pan = Math.min(pan, panH(q)); cw = Math.min(cw, distSegP(q, SEA_CAUSEWAY[0], SEA_CAUSEWAY[1]));
    dyke = Math.min(dyke, dykeDist(q)); bank = Math.min(bank, dykeBankDist(q));
  }
  const noise = (q: Pt): number => 1.1 * noise2(11, q[0], q[1], 240) + 0.5 * noise2(12, q[0], q[1], 85);
  const ns = imgs.map(noise); const swell = (ns[0] as number + (ns[1] as number) + (ns[2] as number) + (ns[3] as number)) / 4;
  const dStart = Math.min(...START_POSITIONS.map((s) => dist(p, s)));
  let h = BASE_H + swell * 1.6 * smooth(180, 300, dStart);
  if (sd > -60) h = Math.min(h, mix(BASE_H, BED, smooth(-10, 70, sd)));
  if (pan !== Infinity) h = Math.min(h, pan);
  // the dyke across the pans: its road at base height, a raised bank each side
  if (dyke <= DYKE_CLEAR / 2 + 6) h = Math.max(h, BASE_H);
  if (bank < 24) h = Math.max(h, BANK_H + 1 - 9 * smooth(BANK_HALF, 24, bank));
  // the sea causeway across the channel
  if (cw < 130) h = Math.max(h, cw <= CW_HALF ? BASE_H : mix(BASE_H, BED, smooth(CW_HALF, CW_HALF + 35, cw)));
  if (pier > -30) h = Math.max(h, PIER_DECK - Math.max(0, -pier) * 3);
  if (isle > -30) h = Math.max(h, mix(BED, BASE_H + 4, smooth(-24, 24, isle)));
  // the contested ground: the island, its causeway and the mole
  if (made > -34) h = Math.max(h, mix(BED, BASE_H, smooth(-30, 0, made)));
  return h;
}
/** The signed distance into the water at a world point (positive in it): the sea, pool and channels; the pans are `inBelt`. */
const wetAt = (p: Pt): number => Math.max(...orbit(p).map(waterSD));
const onDyke = (p: Pt): boolean => orbit(p).some((q) => dykeDist(q) <= DYKE_CLEAR / 2 + 6);
const onSeaCauseway = (p: Pt): boolean => orbit(p).some((q) => distSegP(q, SEA_CAUSEWAY[0], SEA_CAUSEWAY[1]) <= CW_HALF + 6);
/** True where a bank of the pans stands, forced impassable: the grid's banks, the dykes' edge banks and the breakwater rock. */
export const isBank = (p: Pt): boolean => orbit(p).some((q) => { const g = gridBank(q); return (g < 11 && inBelt(q)) || (dykeBankDist(q) < 11 && inBelt(q)); });
const onPier = (p: Pt): number => Math.max(...orbit(p).map(pierSD));
const dykeLineDist = (p: Pt): number => Math.min(...orbit(p).map(dykeDist));

// ───────────────────────────────────────────────────────────── roads
const R_MID = [S(600, 2860), S(1460, 2860), S(1920, 3330), S(1930, 4190)] as const; // each dyke road's landing curve, one per dyke
const road1: Pt[] = [BASE, polar(250, 300), polar(250, 560), polar(250, 930), R_MID[0], rotK(CW_E, 1)];
const road2: Pt[] = [BASE, polar(295, 300), polar(295, 560), polar(295, 930), R_MID[1], rotK(JB_E, 1)];
const road3: Pt[] = [BASE, polar(335, 300), polar(335, 560), polar(335, 930), R_MID[2], JB_W];
const road4: Pt[] = [BASE, polar(380, 300), polar(380, 560), polar(380, 930), R_MID[3], [CW_W[0] - 30, CW_W[1]]];
/** Round the pool, inside the quarter: from the west channel's swing bridge to the south channel's, so a quarter can be crossed without its base. */
const INNER: Pt[] = [rotK(JB_E, 1), S(1860, 2790), S(2030, 2990), JB_W];
/** The harbour road: from the bridge head south along the bank, past the quay, to the sea causeway's head. */
const BANK_RD: Pt[] = [JB_W, S(2150, 3270), S(2112, 3460), S(2100, 3740), S(2112, 4010), [CW_W[0] - 30, CW_W[1]]];

// ───────────────────────────────────────────────────────────── the capturable structures (docs/plans/2050-objectives-build.md sections 3 and 4)
// Two of each, as a half-turn pair on a bisector between neighbouring bases: the channels are the bisectors, so the structures stand on the made ground of the previous section (the island's two
// pads and the mole), on the axis, where a point is as far from one base as from its neighbour and its half-turn image is as far from the other two (spread 0). The S and N channels carry the
// cannon (north pad) and the war factory (south pad), the W and E channels the drone tower (north pad) and a solar tower on the mole, so every base borders one of each. The four-fold group
// stays the garrison picker's.
const OBJECTIVE_FIELD = { sym: halfTurn(SIZE), starts: START_POSITIONS };
const QUARTER: ObjectiveSymmetry = { fold: 4, image: rotK };
const OBJECTIVE_SITES: ObjectiveSite[] = [
  { role: 'cannon', at: ISL_A, angle: Math.PI / 2 },
  { role: 'factory', at: ISL_B, angle: Math.PI / 2 },
  { role: 'droneTower', at: rotK(ISL_A, 1), angle: turnAngle(Math.PI / 2, 1) },
  { role: 'solar', at: rotK(S(AXIS_X, MOLE_S), 1), angle: turnAngle(Math.PI / 2, 1) },
];

// ───────────────────────────────────────────────────────────── the build
export function buildMarrowdyke(): HeroMap {
  const m = new HeroMap({
    id: 'u2050.marrowdyke', title: 'Marrowdyke', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.temperate', size: SIZE, border: 30, base: BASE_H, seed: 1204,
    description: 'Salt pans on a flat coast. Four sea channels run from the coast to a pool in the middle and cut the land into four quarters, a base in each. Each base is walled in by salt pans and reached only by four narrow dykes; every dyke leads to a crossing, a sea causeway by the coast or a swing bridge by the pool.',
    textures: [
      { type: T('Meadow'), tilesAcross: 4 }, { type: T('MossyGrass'), tilesAcross: 4 }, { type: T('Dirt'), tilesAcross: 4 }, { type: T('Gravel'), tilesAcross: 4 }, { type: T('Sand'), tilesAcross: 4 },
      { type: T('Rock'), tilesAcross: 4 }, { type: T('Cliff'), tilesAcross: 4 }, { type: T('Cobble'), tilesAcross: 2 }, { type: T('Paving'), tilesAcross: 2 }, { type: T('Path'), tilesAcross: 4 },
    ],
  });
  const rng = rngOf(34);

  // ── ground: the height of every sample, then the cells forced shut (the pans' banks and the breakwater rock)
  m.forSamples((k, x, y) => { m.height[k] = heightField([x, y]); });
  m.forCells((k, x, y) => {
    const p: Pt = [x, y];
    if ((isBank(p) && m.heightAt(x, y) > WATER_LEVEL) || Math.max(...orbit(p).map(isleSD)) > 0) m.block[k] = 1;
  });
  canon4(m.height, m.sx); canon4(m.block, m.sx - 1);
  m.traceWater(WATER_LEVEL, null);

  // ── roads (Gravel on the dykes and the inner road, Asphalt in the harbour), each with its three turns; the swing bridges and their approaches
  const road = (type: string, ctrl: Pt[], steps = 8, turns = [0, 1, 2, 3]): void => {
    const a = catmull(ctrl, steps);
    for (const k of turns) m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type, points: a.map((q) => rp(rotK(q, k))), tight: false });
  };
  for (const r of [road1, road2, road3, road4]) road('u2050.road.Gravel', r);
  road('u2050.road.Gravel', INNER, 8);
  road('u2050.road.Asphalt', BANK_RD, 8);
  for (const s of [1, -1]) {
    road('u2050.road.Gravel', [[BR_W[0], BR_W[1] + DECK_OFF * s], JB_W], 2);
    road('u2050.road.Gravel', [[BR_E[0], BR_E[1] + DECK_OFF * s], JB_E], 2);
  }
  road('u2050.road.Gravel', [CW_W, [CW_W[0] - 30, CW_W[1]]], 2);
  road('u2050.road.Gravel', [CW_W, CW_E], 6);
  // the island's causeway: from the harbour road, across the channel and the island, to the far bank
  road('u2050.road.Gravel', [S(2128, ISLE_CW_S), S(AXIS_X, ISLE_CW_S), ISLE_CAUSEWAY[1]], 6);
  for (let k = 0; k < 4; k++) SWING_BRIDGES.forEach((b, i) => m.bridges.push({ uid: `b${String(m.bridges.length + 1).padStart(2, '0')}`, template: 'u2050.bridge.Span', from: rp(rotK(b.from, k)), to: rp(rotK(b.to, k)), name: i === 0 ? `swing-bridge.${k + 1}` : null }));

  // ── supply: two inside each pocket (between the dykes), two on each quarter's quay, every one off the roads
  const quayDocks: Pt[] = [S(1950, 3600), S(1950, 3880)];
  for (const d of [...HOME_DOCKS, ...quayDocks]) for (let k = 0; k < 4; k++) { const q = rotK(d, k); m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: rp(q), z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(q, 50); }
  START_POSITIONS.forEach((s) => m.players.push({ start: s, team: null }));

  // ── the AI's lanes, far end first, for target 1 (P1); target t is the same lane turned t - 1 quarter circles. Centre: the south swing bridge; flank: the south sea causeway; backdoor: the west sea causeway.
  const centreLane: Pt[] = [rotK(polar(295, 900), 3), rotK(R_MID[1], 3), JB_E, JB_W, R_MID[2], polar(335, 900), polar(335, 560), polar(335, 300)];
  const flankLane: Pt[] = [rotK(polar(250, 900), 3), rotK(R_MID[0], 3), CW_E, CW_W, R_MID[3], polar(380, 900), polar(380, 560), polar(380, 300)];
  const backLane: Pt[] = [rotK(polar(380, 900), 1), rotK(R_MID[3], 1), rotK(CW_W, 1), rotK(CW_E, 1), R_MID[0], polar(250, 900), polar(250, 560), polar(250, 300)];
  for (let t = 0; t < 4; t++) for (const [role, ctrl] of [['center', centreLane], ['flank', flankLane], ['backdoor', backLane]] as [string, Pt[]][]) m.lanes.push({ role, target: t + 1, points: ctrl.map((q) => rp(rotK(q, t))) });

  // ── the capturable structures, registered before any prop or decor so those keep clear of them
  placeObjectives(m, OBJECTIVE_FIELD, OBJECTIVE_SITES);

  paintGround(m);
  dress(m, rng);
  addDecals(m);
  paintSurfaces(m);
  canon4(m.paint, m.sx);
  scenery(m);
  garrisonCivic(m, { sym: QUARTER, starts: START_POSITIONS, perStart: 2 });
  // The shortest routes use the outer causeways, beyond the old inland siting band.
  moveArmedObjectives(m, { ...OBJECTIVE_FIELD, band: [0.35, 0.84] }, [
    { role: 'cannon', at: [2400, 580], angle: 1.571 },
    { role: 'droneTower', at: [745, 2400] },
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
/** Which pan a point is in (an index into the belt's grid), so each pan takes its own shade: rings by radius, columns by the radial banks. */
const panCell = (q: Pt): number => {
  const { r, th } = skPolar(q);
  let col = 0; for (const a of RADIALS) if (th > a) col++;
  return col * 2 + (r > BELT_MID ? 1 : 0);
};

function paintGround(m: HeroMap): void {
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y];
    m.paint[k] = snoise(21, p, 200) > 0.22 ? S_MOSS : S_MEADOW;
    // the flats: salt-marsh grass thins to gravel and bare silt in patches
    if (snoise(22, p, 120) > 0.36) m.paint[k] = S_GRAVEL;
    const dBase = Math.min(...START_POSITIONS.map((s) => dist(p, s)));
    const edge = 150 + 26 * noise2(8, x, y, 70);
    if (dBase < edge) m.paint[k] = snoise(14, p, 45) > 0.08 ? S_PATH : S_DIRT;
    if (dBase < 100 + 14 * noise2(10, x, y, 60)) m.paint[k] = S_DIRT;
    if (dBase < 78 + 12 * noise2(9, x, y, 50)) m.paint[k] = snoise(15, p, 38) > -0.12 ? (snoise(16, p, 30) > 0.2 ? S_GRAVEL : S_PATH) : S_DIRT;
    // the coast and the channel banks: sand and shingle, only a thin fringe of rock at the open sea
    const sd = wetAt(p); const sea = Math.max(...orbit(p).map(seaSD));
    if (sd > -70) m.paint[k] = snoise(5, p, 60) > 0.05 ? S_SAND : S_GRAVEL;
    if (sea > -14 && sea < 0 && snoise(6, p, 30) > 0.2) m.paint[k] = S_ROCK;
    if (sd > 0) m.paint[k] = S_SAND;
    // the pans: the floor of each pan in its own shade of pale silt, its banks packed earth
    const belt = orbit(p).find((q) => inBelt(q));
    if (belt !== undefined) {
      const cell = panCell(belt); const tone = Math.imul(cell + 7, 2654435761) >>> 28; // 0..15, per pan
      const h = m.height[k] as number;
      m.paint[k] = h < WATER_LEVEL + 1 ? (tone % 3 === 0 ? S_GRAVEL : S_SAND) : (Math.min(gridBank(belt), dykeBankDist(belt)) < 12 ? S_DIRT : S_SAND);
    }
    // the dykes and the sea causeway: gravel, the bank edges packed earth
    if (onDyke(p) && !(m.height[k] as number < WATER_LEVEL + 0.5)) m.paint[k] = snoise(17, p, 30) > 0 ? S_GRAVEL : S_PATH;
    if (onSeaCauseway(p) && (m.height[k] as number) > WATER_LEVEL + 0.5 && sd > -120) m.paint[k] = snoise(17, p, 30) > -0.35 ? S_GRAVEL : S_PATH;
    if (sd > -30 && sd < 0 && orbit(p).some((q) => { const d = distSegP(q, SEA_CAUSEWAY[0], SEA_CAUSEWAY[1]); return d > CW_HALF - 18 && d < CW_HALF + 40; })) m.paint[k] = S_ROCK;
    // the contested ground: gravel and packed earth on the island, its causeway and the mole, shingle on their banks
    const made = Math.max(...orbit(p).map(madeSD));
    if (made > -34 && (m.height[k] as number) > WATER_LEVEL + 0.5) m.paint[k] = made > 0 ? (snoise(17, p, 30) > -0.2 ? S_GRAVEL : S_PATH) : (snoise(19, p, 22) > -0.1 ? S_ROCK : S_GRAVEL);
    // the harbour: paving, a cobbled edge along the water
    if (inQuay(p) && sd < -20) m.paint[k] = sd > -50 ? S_COBBLE : S_PAVING;
    if (onPier(p) > 0) m.paint[k] = S_PATH;
    // the breakwater rock
    const isle = Math.max(...orbit(p).map(isleSD));
    if (isle > -8) m.paint[k] = snoise(9, p, 40) > 0.1 ? S_CLIFF : S_ROCK;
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
  const aprons: [RegExp, number, number][] = [[/\.(CivWarehouse|CivBlock|Barn)$/, 40, S_GRAVEL], [/\.(CivCottage|TownHouse|SuburbHouse|SuburbRanch|CivHouse)$/, 26, S_PATH], [/\.(CarTruck|CarWreck)$/, 18, S_DIRT]];
  for (const o of m.objects) {
    const rule = aprons.find((a) => a[0].test(o.template)); if (rule === undefined) continue;
    const c = o.pos as Pt; const [, r, surface] = rule;
    window(m, c, r + 8, (k, x, y) => {
      const v = m.paint[k] as number;
      if ((m.height[k] as number) < WATER_LEVEL + 1.8 || v === S_SAND || v === S_ROCK || v === S_CLIFF || v === S_COBBLE) return;
      if (dist([x, y], c) < r * (0.8 + 0.25 * noise2(33, x, y, 24))) m.paint[k] = surface;
    });
  }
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

/** The landmarks (map-04 step 4, map-props-art.md 4.4): each object carries its name (`.1` to `.4` round the quarters). */
export const LANDMARKS: { name: string; template: string; count: number; note: string }[] = [
  { name: 'landmark.gantry-crane', template: 'GantryCrane', count: 4, note: 'at the edge of each quarter\'s quay, its jib over the channel' },
  { name: 'landmark.lighthouse', template: 'Lighthouse', count: 4, note: 'on the breakwater rock at each channel mouth' },
  { name: 'landmark.warehouse-pier', template: 'CivWarehouse', count: 8, note: 'two warehouses on a plank deck over the channel, one pier per quarter' },
  { name: 'landmark.fishing-boat', template: 'FishingBoat', count: 12, note: 'hauled out on the channel bank, three per quarter' },
  { name: 'landmark.pumping-mill', template: 'FarmWindmill', count: 4, note: 'a wind pump on the outer bank of the pans, one per quarter' },
  { name: 'landmark.drying-shed', template: 'Barn', count: 4, note: 'beside the pans, one per quarter' },
];

function dress(m: HeroMap, rng: () => number): void {
  const roadLines = m.roads.map((r) => r.points as Pt[]);
  const lanes = m.lanes.map((l) => l.points);
  const bridgeLines: [Pt, Pt][] = [0, 1, 2, 3].flatMap((k) => SWING_BRIDGES.map((b) => [rotK(b.from, k), rotK(b.to, k)] as [Pt, Pt]));
  m.keepClear('pad', (p, r) => START_POSITIONS.some((s) => dist(p, s) < 290 + r));
  m.keepClear('mouth', (p, r) => MOUTHS_ALL.some((c) => dist(p, c) < MOUTH_CLEAR / 2 + 40 + r));
  m.keepClear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 40 + r));
  m.keepClear('road', (p, r) => roadLines.some((rd) => distPoly(p, rd) < 19 + r));
  m.keepClear('bridge', (p, r) => bridgeLines.some(([a, b]) => distSegP(p, a, b) < 70 + r));
  m.keepClear('pans', (p, r) => orbit(p).some((q) => { const { r: rr, th } = skPolar(q); return rr > BELT_IN - 30 - r && rr < BELT_OUT + 10 + r && th <= BELT_TH1 + 4; }));
  const skipTown = ['lane', 'road'];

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

  // every back lane of the harbour is registered before any building, so the road rule holds for what stands beside it
  for (const [a, b] of [[S(1760, 3490), S(1990, 3490)], [S(1760, 3990), S(1990, 3990)], [S(1700, 3740), S(1850, 3740)]] as [Pt, Pt][]) {
    for (let k = 0; k < 4; k++) m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type: 'u2050.road.Gravel', points: [rp(rotK(a, k)), rp(rotK(b, k))], tight: false });
  }
  // ── landmarks first: the warehouse pier, the gantry crane, the lighthouse, the pumping mill and the drying shed, the boats on the bank
  const pierMid = (t: number): Pt => [mix(PIER[0][0], PIER[1][0], t), PIER[0][1]];
  // the second warehouse stands at 0.2 (it was 0.82): the island's end now runs on toward the pier for the war factory's box (O4e), so it takes the ground the old spot stood on
  for (const t of [0.5, 0.2]) quadPlace(m, P('CivWarehouse'), pierMid(t), 0, { r: 35, rc: 22, gap: 2, skip: skipTown, name: 'landmark.warehouse-pier' });
  quadPlace(m, P('GantryCrane'), CRANE_AT, 0, { r: 15, gap: 0, skip: skipTown, name: 'landmark.gantry-crane' }); // the jib east, over the channel
  quadPlace(m, P('Lighthouse'), ISLE_C, 0, { r: 28, gap: 0, blocking: false, name: 'landmark.lighthouse' });
  quadPlace(m, P('FarmWindmill'), polar(315, 930), rad(40), { r: 14, rc: 12, gap: 6, skip: skipTown, name: 'landmark.pumping-mill' });
  quadPlace(m, P('Barn'), polar(352, 910), rad(-20), { r: 26, rc: 22, gap: 6, skip: skipTown, name: 'landmark.drying-shed' });
  for (const s of [3820, 4010, 3300]) { const x = chanX(s) - chanHalf(s) - 4; quadPlace(m, P('FishingBoat'), S(x - 20, s), rad(90) + 0.2, { r: 18, rc: 9, gap: 2, skip: skipTown, name: 'landmark.fishing-boat' }); }

  // ── the harbour: warehouses on the water side of the bank road, shops and houses on the landward side, fishermen's cottages behind
  const rd = catmull(BANK_RD, 8);
  along(rd.slice(10, -8), [P('CivWarehouse'), P('CivWarehouse'), P('CivBlock'), P('CivShop')], 26, 10, [1], 20, 20);
  along(rd.slice(6, -6), shops, 30, 6, [-1], 20, 20);
  for (const [a, b] of [[S(1760, 3490), S(1990, 3490)], [S(1760, 3990), S(1990, 3990)], [S(1700, 3740), S(1850, 3740)]] as [Pt, Pt][]) along([a, b], houses, 20, 8, [-1, 1], 14, 14);
  // the dyke roads: a few cottages along each as it leaves the pans
  for (const r of [road1, road2, road3, road4]) { const c = catmull(r, 8); along(c.slice(Math.floor(c.length * 0.55), Math.floor(c.length * 0.8)), houses, 30, 40, [-1, 1], 20, 20); }
  // parked cars at the kerbs of the harbour road, a few trucks at the warehouses
  for (let k = 0; k < 8; k++) {
    const l = polyLength(rd); const { p, t } = alongPoly(rd, 120 + rng() * (l - 200)); const side = rng() < 0.5 ? -1 : 1;
    quadPlace(m, rng() < 0.7 ? P('CarSedan') : P('CarTruck'), [p[0] - t[1] * side * 30, p[1] + t[0] * side * 30], Math.atan2(t[1], t[0]), { r: 15, rc: 6, gap: 2, solid: false, skip: skipTown });
  }

  // ── each pocket: stones and scrub on the headland, between the dykes
  const cover = rngOf(64);
  for (let n = 0; n < 160; n++) {
    const p: Pt = [200 + cover() * 2200, 200 + cover() * 2200];
    if (wetAt(p) > -40 || orbit(p).some((q) => inBelt(q)) || inQuay(p)) continue;
    const roll = cover();
    const t: Tree = roll < 0.45 ? { template: P('RockSmall'), r: 6 } : roll < 0.7 ? { template: P('RockMedium'), r: 12 } : roll < 0.82 ? { template: P('Boulder'), r: 20 } : { template: P('BushTall'), r: 7 };
    quadPlace(m, t.template, p, cover() * 6.28, { r: t.r, gap: 8, blocking: t.template !== P('RockSmall') && !t.template.endsWith('BushTall') });
  }
  // the dyke ends: wrecks, bushes and stones at the shoulders of each, where the pans meet the pocket and where they meet the far bank
  const sh = rngOf(89);
  for (const d of MOUTH_DEG) for (const rr of [BELT_IN - 55, BELT_OUT + 70]) {
    const c = polar(d, rr); const u = dirOf(d); const x: Pt = [-u[1], u[0]];
    for (const side of [-1, 1]) {
      const lat = MOUTH_CLEAR / 2 + 40; const at = (a: number, b: number): Pt => [c[0] + u[0] * a + x[0] * side * b, c[1] + u[1] * a + x[1] * side * b];
      quadPlace(m, P('CarWreck'), at(-sh() * 40, lat + 10 + sh() * 30), sh() * 6.28, { r: 13, rc: 8, gap: 2, skip: ['lane', 'pans'] });
      quadPlace(m, P('RockMedium'), at(sh() * 60, lat + 30 + sh() * 20), sh() * 6.28, { r: 12, rc: 8, gap: 2, blocking: false });
    }
  }
}

// ───────────────────────────────────────────────────────────── decals (the fighting ground, in quads)
function addDecals(m: HeroMap): void {
  const rg = rngOf(9052);
  const inMap = (p: Pt): boolean => p[0] > 12 && p[1] > 12 && p[0] < SIZE - 12 && p[1] < SIZE - 12;
  const flat = (p: Pt): boolean => { const h = m.heightAt(p[0], p[1]); return h > WATER_LEVEL + 0.8 && h < BASE_H + 3 && !isBank(p); };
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
  // each dyke: ruts and worn ground at the mouth, rubble and shell holes at both ends of the belt
  for (const d of MOUTH_DEG) {
    const u = dirOf(d);
    for (const rr of [BELT_IN - 50, BELT_OUT + 60]) {
      const c = polar(d, rr);
      stamp('worn-patch', c, MOUTH_CLEAR * 1.3, Math.atan2(u[1], u[0]), 0.9);
      for (let k = 0; k < 3; k++) stamp('rubble-spill', scatter(c, 10, 90), 22 + rg() * 12, rg() * 6.28, 0.9);
      for (let k = 0; k < 2; k++) crater(scatter(c, 20, 110));
    }
  }
  // the harbour: worn ground and oil by the warehouses and the crane, soot on the quay
  const quayC = S(1990, 3740);
  for (let k = 0; k < 6; k++) stamp('worn-patch', scatter(quayC, 20, 240), 50 + rg() * 40, rg() * 6.28, 0.8);
  for (let k = 0; k < 8; k++) stamp('oil-stain', scatter(quayC, 20, 240), 14 + rg() * 6);
  for (let k = 0; k < 4; k++) stamp('scorch-ring', scatter(quayC, 20, 200), 34 + rg() * 12, rg() * 6.28, 0.8);
  // the crossings: craters and rubble at each head
  for (const head of [JB_W, rotK(JB_E, 1), CW_W, rotK(CW_E, 1)]) {
    for (let k = 0; k < 5; k++) crater(scatter(head, 20, 150));
    for (let k = 0; k < 4; k++) stamp('rubble-spill', scatter(head, 20, 130), 24 + rg() * 12, rg() * 6.28, 0.9);
  }
  // the open flats between the dykes' far ends: shell holes and tracks where the fighting is
  for (const c of [S(1250, 3100), S(1480, 3450), S(1450, 3900), S(1080, 3330)]) { for (let k = 0; k < 3; k++) crater(scatter(c, 20, 170)); stamp('worn-patch', c, 160, rg() * 6.28, 0.7); }
}

// ───────────────────────────────────────────────────────────── scenery (decor): clutter on the quay, salt heaps on the pans' banks, reeds and scrub on the flats
const CLUTTER_SEED = 4418;
function scenery(m: HeroMap): void {
  const rng = rngOf(CLUTTER_SEED);
  const dp = new DecorPlacer(m, { minHeight: WATER_LEVEL + 1.5, turn: rotK });
  const lanes = m.lanes.map((l) => l.points);
  dp.clear('mouth', (p, r) => MOUTHS_ALL.some((c) => dist(c, p) < MOUTH_CLEAR / 2 + 30 + r));
  dp.clear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 12 + r));
  dp.clear('yard', (p) => START_POSITIONS.some((s) => dist(p, s) < 215));
  const span = (a: number, b: number): number => a + (b - a) * rng();
  const around = (c: Pt, rMin: number, rMax: number): Pt => { const a = rng() * 6.28; const r = span(rMin, rMax); return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]; };

  // ── the harbour's yard: crates and pallets stacked by the warehouses and along the quay edge, barrels, tyres, rubble; the quay is paved, so it is filled
  const yardC = S(2010, 3740);
  for (let k = 0; k < 40; k++) { const c = around(yardC, 30, 280); for (let j = 0; j < 4; j++) dp.quad(j % 3 === 0 ? 'Crate' : 'Pallet', [c[0] + (j % 2) * 8, c[1] + Math.floor(j / 2) * 6], rng() * 0.6 + 0.4, { scale: 1.9 }); }
  for (let k = 0; k < 50; k++) dp.quad(rng() < 0.5 ? 'Barrel' : 'PropaneTank', around(yardC, 30, 280), rng() * 6.28);
  for (let k = 0; k < 18; k++) dp.quad('Tyre', around(yardC, 40, 260), rng() * 6.28);
  for (let k = 0; k < 14; k++) dp.quad('RubbleHeap', around(yardC, 50, 280), rng() * 6.28);
  for (let k = 0; k < 14; k++) dp.quad('TrashBags', around(yardC, 40, 260), rng() * 6.28);
  for (let k = 0; k < 6; k++) dp.quad('Hydrant', around(yardC, 40, 260), rng() * 6.28);
  // the pier's planks, bollards and nets
  { const [a, b] = PIER; const u = unit(a, b); const len = dist(a, b); const n: Pt = [-u[1], u[0]]; const ang = Math.atan2(u[1], u[0]); const o = { maxSlope: 60, ignore: ['forest'] };
    for (let t = 8; t <= len - 6; t += 11) for (const off of [-50, 50]) dp.quad('Pallet', [a[0] + u[0] * t + n[0] * off, a[1] + u[1] * t + n[1] * off], ang, { ...o, scale: 1.3 });
    dp.quad('Crate', [b[0] - u[0] * 8 + n[0] * 20, b[1] - u[1] * 8 + n[1] * 20], 0.3, { ...o, scale: 1.3 }); dp.quad('Barrel', [b[0] - u[0] * 4 - n[0] * 24, b[1] - u[1] * 4 - n[1] * 24], 0, { ...o, scale: 1.4 }); }
  // houses: a picket fence and a mailbox at each
  for (const o of m.objects.filter((x) => /\.(CivCottage|SuburbHouse|SuburbRanch|CivHouse)$/.test(x.template) && !(x.name ?? '').length)) {
    const c = o.pos as Pt; if (rng() < 0.5 || c[0] >= SIZE / 2 || c[1] >= SIZE / 2) continue;
    dp.quad('PicketFence', [c[0] + 24 * Math.cos(o.angle + 1.57), c[1] + 24 * Math.sin(o.angle + 1.57)], o.angle);
    dp.quad('Mailbox', [c[0] - 26 * Math.cos(o.angle), c[1] - 26 * Math.sin(o.angle)], 0.3);
  }
  // power poles along the dykes' landings and the harbour road
  for (const rd of [catmull(road3, 8).slice(-40), catmull(road4, 8).slice(-40), catmull(BANK_RD, 8)]) for (let s = 100; s < polyLength(rd) - 60; s += 130) { const { p, t } = alongPoly(rd, s); dp.quad('UtilityPole', [p[0] - t[1] * 26, p[1] + t[0] * 26], Math.atan2(t[1], t[0])); }
  // sandbags and barriers at the heads of the swing bridge and the sea causeway
  for (const [head, away] of [[BR_W, -1], [BR_E, 1], [CW_W, -1], [CW_E, 1]] as [Pt, number][]) for (let k = 0; k < 6; k++) { const c: Pt = [head[0] + away * (24 + rng() * 40), head[1] + (rng() - 0.5) * 200]; dp.quad(rng() < 0.5 ? 'Sandbags' : 'ConcreteBarrier', c, Math.PI / 2); }

  // ── the salt works: heaps of salt on the banks of the pans, drying racks by the shed, planters of reed
  const prng = rngOf(7051);
  const ps = (a: number, b: number): number => a + (b - a) * prng();
  const heap = { maxSlope: 60, ignore: ['pans', 'forest'] };
  /** A salt heap: a cluster of three or four mounds (one mound is too small to read from the play camera). */
  const saltHeap = (c: Pt): void => { const n = 3 + Math.floor(prng() * 2); for (let i = 0; i < n; i++) dp.quad(prng() < 0.7 ? 'RubbleHeap' : 'Scree', [c[0] + ps(-9, 9), c[1] + ps(-9, 9)], prng() * 6.28, { ...heap, scale: Math.round(ps(1.4, 2) * 100) / 100 }); };
  for (const rr of [BELT_IN, BELT_MID, BELT_OUT]) for (let th = BELT_TH0 + 6; th < BELT_TH1; th += 60 / (rr / 700)) {
    if (prng() < 0.4) continue;
    saltHeap(polar(th, rr + ps(-3, 3)));
  }
  for (const a of RADIALS) for (let rr = BELT_IN + 40; rr < BELT_OUT - 20; rr += 120) if (prng() < 0.45) saltHeap(polar(a, rr + ps(-8, 8)));
  // riprap along the sea causeway's edges and poles down its middle
  { const [a, b] = SEA_CAUSEWAY; const u = unit(a, b); const len = dist(a, b); const n: Pt = [-u[1], u[0]];
    for (let t = 6; t < len - 6; t += 26) for (const side of [-1, 1]) if (prng() < 0.4) dp.quad(prng() < 0.5 ? 'CliffRock' : 'Scree', [a[0] + u[0] * t + n[0] * side * (CW_HALF - 4 - prng() * 6), a[1] + u[1] * t + n[1] * side * (CW_HALF - 4 - prng() * 6)], prng() * 6.28, { scale: Math.round(ps(0.5, 0.6) * 100) / 100, maxSlope: 60, ignore: ['forest'] });
    for (let t = 60; t < len - 40; t += 90) dp.quad('UtilityPole', [a[0] + u[0] * t + n[0] * 38, a[1] + u[1] * t + n[1] * 38], Math.atan2(u[1], u[0])); }
  // the contested ground: riprap round the island and the mole, stores on each pad (a pad's structure keeps its own footprint clear), riprap and poles along the island's causeway
  { const mg = rngOf(7203);
    const rip = (a: Pt, b: Pt, r: number): void => {
      const len = dist(a, b);
      for (let t = 0; t <= len; t += 22) for (const side of [-1, 1]) if (mg() < 0.45) dp.quad(mg() < 0.5 ? 'CliffRock' : 'Scree', [a[0] + side * (r - 6 - mg() * 6), a[1] + (b[1] - a[1]) * (t / len)], mg() * 6.28, { scale: Math.round(ps(0.5, 0.6) * 100) / 100, maxSlope: 60, ignore: ['forest'] });
      for (const [c, dir] of [[a, -1], [b, 1]] as [Pt, number][]) for (let th = 0; th < 180; th += 26) if (mg() < 0.5) { const an = rad(th) * dir; dp.quad(mg() < 0.5 ? 'CliffRock' : 'Scree', [c[0] + Math.cos(an) * (r - 8), c[1] + Math.sin(an) * (r - 8) * -1], mg() * 6.28, { scale: Math.round(ps(0.5, 0.6) * 100) / 100, maxSlope: 60, ignore: ['forest'] }); }
    };
    rip(ISL_A, ISL_END, ISLAND_R); rip(MOLE_A, MOLE_B, MOLE_R);
    for (const pad of [ISL_A, ISL_B, MOLE_B]) {
      for (let k = 0; k < 5; k++) { const a = mg() * 6.28; const d = 26 + mg() * 18; dp.quad(['Crate', 'Pallet', 'Barrel', 'Sandbags', 'Crate'][k] as string, [pad[0] + Math.cos(a) * d, pad[1] + Math.sin(a) * d], mg() * 6.28, { scale: 1.3, ignore: ['forest'] }); }
    }
    { const [a, b] = ISLE_CAUSEWAY; const u = unit(a, b); const len = dist(a, b); const n: Pt = [-u[1], u[0]];
      for (let t = 40; t < len - 30; t += 90) dp.quad('UtilityPole', [a[0] + u[0] * t + n[0] * 38, a[1] + u[1] * t + n[1] * 38], Math.atan2(u[1], u[0])); } }
  for (let k = 0; k < 30; k++) { const th = ps(BELT_TH0 + 20, BELT_TH1 - 10); dp.quad(prng() < 0.5 ? 'Sandbags' : 'Pallet', polar(th, BELT_OUT + ps(14, 60)), prng() * 6.28, { ...heap, ignore: ['forest'] }); }
  { const shed = polar(352, 910); for (let k = 0; k < 12; k++) dp.quad('Pallet', around(shed, 45, 95), rng() * 6.28, { scale: 1.8 }); for (let k = 0; k < 6; k++) dp.quad('Crate', around(shed, 40, 100), rng() * 6.28, { scale: 1.7 }); for (let k = 0; k < 4; k++) dp.quad('RubbleHeap', around(shed, 60, 130), rng() * 6.28, { scale: 2, ...heap, ignore: ['forest'] }); }
  // reeds and rushes on the channel banks, round the pool and at the coast
  const rr2 = rngOf(7102);
  for (let s = 2900; s < 4400; s += 14) {
    if (rr2() < 0.35) continue;
    const half = chanHalf(s); const x = chanX(s) - half - 4 - rr2() * 22;
    dp.quad(rr2() < 0.6 ? 'BushLow' : 'BushTall', S(x, s + rr2() * 10), rr2() * 6.28, { scale: Math.round((0.7 + 0.5 * rr2()) * 100) / 100, maxSlope: 3.6 });
  }
  for (let a = 0; a < 6.283; a += 0.05) if (rr2() > 0.4) { const r = poolR(a) + 12 + rr2() * 24; dp.quad('BushLow', [CTR[0] + Math.cos(a) * r, CTR[1] + Math.sin(a) * r], rr2() * 6.28, { scale: Math.round((0.7 + 0.5 * rr2()) * 100) / 100, maxSlope: 3.6 }); }
  for (let x = 40; x < SIZE / 2 + 40; x += 16) { const y = coastOff(x) + 14 + rr2() * 34; if (rr2() < 0.45) continue; dp.quad(rr2() < 0.7 ? 'BushLow' : 'Scree', [x + rr2() * 10, y], rr2() * 6.28, { scale: Math.round((0.7 + 0.5 * rr2()) * 100) / 100, maxSlope: 60 }); }
  // the breakwater rock
  for (let k = 0; k < 8; k++) { const a = rr2() * 6.28; dp.quad(rr2() < 0.6 ? 'CliffRock' : 'Scree', [ISLE_C[0] + Math.cos(a) * 30 * rr2(), ISLE_C[1] + Math.sin(a) * 30 * rr2()], a, { scale: Math.round((0.5 + 0.5 * rr2()) * 100) / 100, maxSlope: 60 }); }
  scrub(m, dp);
}

/** Pines, birches and low brush on the flats: render-only, in clumps, off the roads, quay, pans and base yards. */
function scrub(m: HeroMap, dp: DecorPlacer): void {
  const rng = rngOf(6074);
  const step = 18;
  const free = (p: Pt): boolean => wetAt(p) < -60 && !orbit(p).some((q) => inBelt(q)) && !inQuay(p);
  const roadPts = m.roads.map((r) => r.points as Pt[]);
  const n0 = m.decor.length;
  for (let y = 14; y <= SIZE / 2 + step; y += step) for (let x = 14; x < SIZE / 2 + step; x += step) {
    const p: Pt = [x + (rng() - 0.5) * step * 0.85, y + (rng() - 0.5) * step * 0.85];
    const dKeep = rng(); const dKind = rng(); const dAng = rng() * 6.283; const dScale = rng();
    if (!free(p)) continue;
    const clump = snoise(61, p, 150); const wood = clamp((clump - 0.0) * 2.8, 0, 1);
    if (dKeep > wood * 0.9) continue;
    if (dist(p, BASE) < 300) continue;
    if (roadPts.some((l) => distPoly(p, l) < 34)) continue;
    const tpl = dKind < 0.25 ? 'BushLow' : dKind < 0.42 ? 'BushTall' : dKind < 0.52 ? 'TreeBirch' : 'TreePine';
    const bush = tpl.startsWith('Bush');
    const scale = Math.round((bush ? 0.9 + 0.5 * dScale : 0.8 + 0.5 * dScale) * 100) / 100;
    dp.quad(tpl, p, dAng, { scale, maxSlope: 3.6 });
  }
  if (process.env['HERO_DEBUG'] !== undefined) console.log(`scrub ${m.decor.length - n0}`, [...dp.refused].map(([k, v]) => `${k} ${v}`).join(', '));
}

// ───────────────────────────────────────────────────────────── output
export function writeMarrowdyke(outDir: string): { objects: number; folder: string } {
  const m = buildMarrowdyke();
  const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
  const files = encodeFolder(folder, { deflate: (b: Uint8Array) => new Uint8Array(deflateSync(b, { level: 9 })) });
  mkdirSync(outDir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(outDir, name), bytes);
  if (process.env['HERO_DEBUG'] !== undefined) console.log([...m.refused].map(([k, v]) => `${k} ${v}`).join('\n'));
  return { objects: m.objects.length, folder: outDir };
}

/** Where base 1's mouths are: the centre of each dyke where it enters the pans, its bearing from the base (world degrees), the clear width, the unit vectors pointing out of the pocket and across the dyke, and the half length of a line that spans it. */
export function mouthGates(): { centre: Pt; bearing: number; clear: number; out: Pt; across: Pt; reach: number }[] {
  return MOUTH_CENTRES.map((c) => { const o = unit(BASE, c); return { centre: c, bearing: (Math.atan2(o[1], o[0]) * 180) / Math.PI, clear: MOUTH_CLEAR, out: o, across: [-o[1], o[0]] as Pt, reach: MOUTH_CLEAR / 2 + 20 }; });
}
export const HARBOUR: Pt = S(2000, 3740);
export const PIER_ENDS: readonly [Pt, Pt] = PIER;
export const LIGHTHOUSE_ROCK: Pt = ISLE_C;
export const POOL: Pt = CTR;
/** The head of P1's side of the south swing bridge and of the south sea causeway. */
export const BRIDGE_HEAD: Pt = BR_W;
export const CAUSEWAY_HEAD: Pt = CW_W;
/** Distance of a point to the nearest dyke axis in P1's quarter (a helper for the gates). */
export const dykeDistance = dykeLineDist;

/** The fixed camera spots (hero-maps.md step 3): where the screenshots are taken, so every revision is judged from the same places. */
const spot = (p: Pt): [number, number] => [Math.round(p[0]), Math.round(p[1])];
export const SPOTS = [
  { id: 'zoomed-out', at: [2400, 2400], zoom: 'max' },
  { id: 'p1-pocket', at: spot(BASE), zoom: 520 },
  { id: 'p1-dykes', at: spot(polar(315, 700)), zoom: 760 },
  { id: 'salt-pans', at: spot(polar(272, 700)), zoom: 480 },
  { id: 'swing-bridge', at: spot(S(chanX(BRIDGE_S), BRIDGE_S)), zoom: 480 },
  { id: 'sea-causeway', at: spot(S(chanX(CAUSEWAY_S), CAUSEWAY_S)), zoom: 480 },
  { id: 'harbour', at: spot(HARBOUR), zoom: 700 },
  { id: 'harbour-pier', at: spot(S(2260, PIER_S)), zoom: 420 },
  { id: 'lighthouse-rock', at: spot(S(2330, 4400)), zoom: 480 },
  { id: 'pool', at: spot(CTR), zoom: 760 },
] as const;
