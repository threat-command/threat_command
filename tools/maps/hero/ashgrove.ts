// Ashgrove Interchange, the fifth hero map and the third four-player one (docs/plans/hero-maps.md, map 05). Written to `content/maps/core/ashgrove/` by
//   npm run maps:hero -- ashgrove
// The layout is concept A, "Cloverleaf" (solar.io's pick of the concept review): a motorway cloverleaf fills the middle of a 4,800 square map. Two motorways on embankments cross on an overpass at the centre
// and run out to the middle of every edge, so they cut the map into four suburbs, one per base (P1 south-west, P2 north-west, P3 north-east, P4 south-east, clockwise). In each quarter a loop ramp bends
// round a grass infield; the four infields meet under the central overpass. Each base sits inside a raised bypass ring with three underpasses (its mouths, about 150 wide): one into each neighbour's suburb
// (through that motorway arm's own underpass) and one into its own loop infield. A shared supply dock stands in each infield.
//
// The design is drawn once for P1's quarter in the concept's screen frame (x east, y DOWN the page), and every field is evaluated at a point and at its three quarter-turn images (`rotK`), so the map is
// four-fold symmetric (`c4`) by construction. `S(x, y)` turns a sketch point into a world point (x east, y north). Embankments are raised ground: their flat tops (the motorways, the loop ramps) are open to
// ground units and their slopes are forced shut (the sound walls on the edge of each top are render-only decor), except where a sloped on-ramp climbs onto the top: two from the suburbs onto the arms and one
// from the infield onto the loop in each quarter. The bypass rings stay shut all round (their tops are never reachable). The motorway on top is Asphalt road paint; every gap in a bank is an underpass, a
// passable gap with a bridge deck (`u2050.bridge.Span`) carrying the road across it, so a unit on the top drives over the deck while others pass beneath.
//
// Art: the motel is the Tripo landmark Motel (map-props-art 4.5); the rest are existing props. The overpass section is the bridge kit's decks over every gap and the central crossing, and the truck
// stop is a gas station and a warehouse on a paved lot with trucks parked: both are kit, with no model of their own. The billboards are the Tripo landmark Billboard (map-props-art 4.7), two
// sites per suburb, each facing the motorway beside it; no placeholders are left.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { encodeFolder } from '../../../packages/mapkit/src';
import { DecorPlacer, HeroMap, OBJECTIVE_RULES, alongPoly, catmull, clamp, dist, distPoly, garrisonCivic, halfTurn, hyp, noise2, objectiveProblems, placeObjectives, polyLength, rngOf, smooth, unit } from './kit';
import type { ObjectiveSite, ObjectiveSymmetry, PlacedObjective, Pt } from './kit';

export const SIZE = 4800;
export const MOUTHS_PER_BASE = 3;
const CTR: Pt = [SIZE / 2, SIZE / 2];
const T = (type: string): string => `u2050.terrain.${type}`;
const P = (name: string): string => `u2050.prop.${name}`;
const rad = (d: number): number => (d * Math.PI) / 180;
const r1 = (v: number): number => Math.round(v * 10) / 10;
const rp = (p: Pt): Pt => [r1(p[0]), r1(p[1])];

// ───────────────────────────────────────────────────────────── the frame
/** A sketch point (y down the page) as a world point, and the same turn back. */
export const S = (x: number, y: number): Pt => [x, SIZE - y];
const K = (p: Pt): Pt => [p[0], SIZE - p[1]];
/** A point turned `k` quarter circles clockwise about the centre of the map (k = 0 is the point itself). */
export function rotK(p: Pt, k: number): Pt {
  let x = p[0]; let y = p[1];
  for (let i = 0; i < (((k % 4) + 4) % 4); i++) { const dx = x - CTR[0]; const dy = y - CTR[1]; x = CTR[0] + dy; y = CTR[1] - dx; }
  return [x, y];
}
export const orbit = (p: Pt): Pt[] => [p, rotK(p, 1), rotK(p, 2), rotK(p, 3)];
const turnAngle = (a: number, k: number): number => a - (k * Math.PI) / 2;
/** A sketch point at screen bearing `deg` (0 east, 90 south on the page) and radius `r` about `o`. */
const pol = (o: Pt, deg: number, r: number): Pt => [o[0] + r * Math.cos(rad(deg)), o[1] + r * Math.sin(rad(deg))];
/** The world heading of a sketch direction. */
const headOf = (dx: number, dy: number): number => Math.atan2(-dy, dx);
const W = (pts: readonly Pt[]): Pt[] => pts.map((p) => S(p[0], p[1]));

const P1S: Pt = [800, 4000]; // P1 in the sketch frame
export const BASE: Pt = S(P1S[0], P1S[1]);
export const START_POSITIONS: Pt[] = [0, 1, 2, 3].map((k) => rotK(BASE, k));
export const BASE_H = 60;
const BANK_UP = 18;

// ───────────────────────────────────────────────────────────── the embankments, in the sketch frame
// Each bank is described at a sketch point by `d`, the distance across it from its axis, and `u`, how far along it the point is inside the bank (negative in an opening or off its ends).
interface Bank { d: number; u: number; hw: number; /** half width of the flat top that ground units may drive (0: the bank is a wall, its top is never open) */ top: number }
const HW_ARM = 120; // motorway bank half width (240 across, deck 116)
const HW_RAMP = 100; // ramp bank half width (200 across, deck 74)
const TOP_ARM = 84; // the motorway's drivable top, half width (the bank is full height to 90)
const TOP_RAMP = 58; // the loop ramp's drivable top (full height to 70)
const TOP_U = 28; // the drivable top starts here along a bank (the bridge decks start at 35; the entry cells a half cell beyond)
const BIG = 1e6;
/** The clear length of each kind of opening (the analyser measures a mouth a little less: the cells at each bank end count as shut). */
const ARM_CLEAR = 190;
const LOOP_CLEAR = 190;
const RING_CLEAR = 205;
const TAPER = 35; // the bank's end ramps up over this length; the overpass deck starts where it is full height
const ARM_X = 2400;
const ARM_START = 2730; // each motorway arm starts 330 from the centre
const UNDER_Y = 3900; // the underpass in the south arm
const LOOP_C: Pt = [1950, 2850];
const LOOP_R = 360;
const LOOP_GAP = 135;
const RING_R = 650;
export const MOUTH_DEG = [255, 315, 375];
const angDiff = (a: number, b: number): number => ((((a - b) % 360) + 540) % 360) - 180;
const dseg = (p: Pt, a: Pt, b: Pt): number => {
  const vx = b[0] - a[0]; const vy = b[1] - a[1]; const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : clamp(((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2, 0, 1);
  return hyp(p[0] - (a[0] + vx * t), p[1] - (a[1] + vy * t));
};
const dpoly = (p: Pt, pts: readonly Pt[]): number => { let d = Infinity; for (let i = 0; i + 1 < pts.length; i++) d = Math.min(d, dseg(p, pts[i] as Pt, pts[i + 1] as Pt)); return d; };
const STUB_A: Pt[] = [[2330, 2730], [2318, 2800], [2310, 2850]]; // the loop's start merges into the south arm
const STUB_B: Pt[] = [[1950, 2490], [2040, 2478], [2090, 2470]]; // and its end into the west arm
const CAPS: Pt[][] = [STUB_A, STUB_B];

/** Every bank of P1's quarter at a sketch point. */
function banksAt(q: Pt): Bank[] {
  const out: Bank[] = [];
  // the south arm of the motorway, cut by its underpass
  out.push({ d: Math.abs(q[0] - ARM_X), u: Math.min(q[1] - ARM_START, Math.abs(q[1] - UNDER_Y) - ARM_CLEAR / 2), hw: HW_ARM, top: TOP_ARM });
  // the loop ramp: 270 degrees round the infield, cut at the gap toward P1
  { const dx = q[0] - LOOP_C[0]; const dy = q[1] - LOOP_C[1]; const r = hyp(dx, dy); const th = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    const u = th <= 270 ? Math.abs(angDiff(th, LOOP_GAP)) * (Math.PI / 180) * r - LOOP_CLEAR / 2 : -BIG;
    out.push({ d: Math.abs(r - LOOP_R), u, hw: HW_RAMP, top: TOP_RAMP }); }
  // the bypass ring round P1: a full circle (the ground behind the base is shut in by it), cut at its three mouths
  { const dx = q[0] - P1S[0]; const dy = q[1] - P1S[1]; const r = hyp(dx, dy); const th = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    let u = BIG;
    for (const m of MOUTH_DEG) u = Math.min(u, Math.abs(angDiff(th, m)) * (Math.PI / 180) * r - RING_CLEAR / 2);
    out.push({ d: Math.abs(r - RING_R), u, hw: HW_RAMP, top: 0 }); }
  for (const c of CAPS) out.push({ d: dpoly(q, c), u: BIG, hw: HW_RAMP, top: TOP_RAMP });
  return out;
}
const weight = (b: Bank): number => (1 - smooth(b.hw - 30, b.hw + 30, b.d)) * smooth(0, TAPER, b.u);
const shut = (b: Bank): boolean => b.d < b.hw + 6 && b.u > 8;
const topOpen = (b: Bank): boolean => b.d < b.top && b.u > TOP_U;

// ── the on-ramps (sketch frame): each climbs from the ground at `a` to the deck at `b`, where it meets the flat top of a bank. Two serve the suburb (one onto each motorway arm of the quarter) and one the infield
// (up onto the loop). The strip `RAMP_OPEN` either side of the line is drivable; its flanks are forced shut like any bank slope.
interface Ramp { a: Pt; b: Pt }
const RAMP_OPEN = 48;
const RAMP_FLAT = 54; // full height within this distance of the line
const RAMP_FLANK = 92; // the ramp's footprint
const mirror = (p: Pt): Pt => [CTR[0] - (p[1] - CTR[1]), CTR[1] - (p[0] - CTR[0])]; // the reflection in P1's diagonal
const RAMP_S: Ramp = { a: [2175, 3800], b: [2330, 3420] }; // from the motel's side street up onto the south arm, north of its underpass
const RAMP_W: Ramp = { a: mirror(RAMP_S.a), b: mirror(RAMP_S.b) }; // the same onto the west arm
const RAMP_IN: Ramp = { a: [1915, 3047], b: [2125, 3100] }; // from the infield up onto the loop
export const RAMPS: Ramp[] = [RAMP_S, RAMP_W, RAMP_IN];
interface RampAt { w: number; open: boolean; flank: boolean; sd: number }
/** One ramp at a sketch point: its share of full height, whether the cell is on the drivable strip or on a flank that must stay shut, and the signed distance to its footprint. */
function rampAt(q: Pt, r: Ramp): RampAt {
  const vx = r.b[0] - r.a[0]; const vy = r.b[1] - r.a[1]; const l2 = vx * vx + vy * vy;
  const t = ((q[0] - r.a[0]) * vx + (q[1] - r.a[1]) * vy) / l2;
  const d = dseg(q, r.a, r.b);
  const sd = d - RAMP_FLANK;
  if (t < 0 || t > 1.04) return { w: 0, open: false, flank: false, sd };
  const w = smooth(0, 1, Math.min(t, 1)) * (1 - smooth(RAMP_FLAT, RAMP_FLANK, d));
  return { w, open: d < RAMP_OPEN, flank: d >= RAMP_OPEN && d < RAMP_FLANK && t > 0.05 && w > 0.03, sd };
}
/** The share (0..1) of full bank height at a world point, and whether its cell is shut (a bank's slope, a ramp's flank: not its drivable top or a ramp's strip). */
function bankAt(p: Pt): { w: number; shut: boolean } {
  let w = 0; let s = false; let o = false;
  for (const im of orbit(p)) {
    const q = K(im);
    for (const b of banksAt(q)) { w = Math.max(w, weight(b)); if (shut(b)) s = true; if (topOpen(b)) o = true; }
    for (const r of RAMPS) { const a = rampAt(q, r); w = Math.max(w, a.w); if (a.flank) s = true; if (a.open) o = true; }
  }
  return { w, shut: s && !o };
}
/** The signed distance to the nearest bank or ramp (negative inside), for keep-clear tests. */
const bankSD = (p: Pt): number => { let sd = Infinity; for (const im of orbit(p)) { const q = K(im); for (const b of banksAt(q)) sd = Math.min(sd, Math.max(b.d - b.hw, 20 - b.u)); for (const r of RAMPS) sd = Math.min(sd, rampAt(q, r).sd); } return sd; };
/** Whether a world point is within `m` of a ramp's drivable strip (the sound walls leave a gap there). */
const nearRamp = (p: Pt, m: number): boolean => orbit(p).some((im) => RAMPS.some((r) => dseg(K(im), r.a, r.b) < RAMP_OPEN + m));

// ───────────────────────────────────────────────────────────── the centre: the great overpass, and the plaza under it
const CENTRE_ARM = 330;
const inPlaza = (p: Pt): boolean => Math.abs(p[0] - CTR[0]) < CENTRE_ARM - 10 && Math.abs(p[1] - CTR[1]) < CENTRE_ARM - 10;

// ───────────────────────────────────────────────────────────── the mouths and underpasses (world, P1's)
export const MOUTH_CENTRES: Pt[] = MOUTH_DEG.map((d) => S(...pol(P1S, d, RING_R)));
const GATES_ALL: { c: Pt; clear: number }[] = [
  ...[0, 1, 2, 3].flatMap((k) => MOUTH_CENTRES.map((c) => ({ c: rotK(c, k), clear: RING_CLEAR }))),
  ...[0, 1, 2, 3].map((k) => ({ c: rotK(S(ARM_X, UNDER_Y), k), clear: ARM_CLEAR })),
  ...[0, 1, 2, 3].map((k) => ({ c: rotK(S(...pol(LOOP_C, LOOP_GAP, LOOP_R)), k), clear: LOOP_CLEAR })),
];

/** P1's two supply docks (the others hold their quarter turns) and the infield's shared dock. */
export const HOME_DOCKS: Pt[] = [S(...pol(P1S, 285, 420)), S(...pol(P1S, 345, 420))];
export const INFIELD_DOCK: Pt = S(2066, 2966);

// ───────────────────────────────────────────────────────────── the streets (sketch frame)
const GAP_LOOP = pol(LOOP_C, LOOP_GAP, LOOP_R);
const NORTH: Pt[] = [P1S, pol(P1S, 255, 300), pol(P1S, 255, RING_R), [600, 3050], [850, 2750], [900, 2400]];
const EAST: Pt[] = NORTH.map(mirror);
// Where the two local streets meet under an arm, bow the street and the AI lane outward to clear the island above it.
const KEY_MIDPOINT: Pt = [880, 2400];
const CENTRE_RD: Pt[] = [P1S, pol(P1S, 315, 300), pol(P1S, 315, RING_R), GAP_LOOP, LOOP_C, [2173, 2627], [2400, 2400]];
const STREET: Pt[] = [[600, 3050], [1000, 2950], [1450, 3350], mirror([1000, 2950]), mirror([600, 3050])];
const CULS: Pt[][] = [[[1000, 2950], [1110, 2770]], [[700, 2870], [470, 2800]], [[1450, 3350], [1180, 3150]]];
const CULS_M: Pt[][] = CULS.map((c) => c.map(mirror));
const TRUCK_SPUR: Pt[] = [[1000, 2950], [1180, 2850], [1290, 2775]];
const MOTEL_SPUR: Pt[] = [[1650, 3570], [1850, 3560], [1960, 3560]];
// the streets up to the on-ramps, and each ramp's own road: up the slope and on to the lane of the motorway above
const ACCESS_S: Pt[] = [[1960, 3560], [2030, 3720], RAMP_S.a];
const ACCESS_W: Pt[] = [[1110, 2770], [1070, 2700], RAMP_W.a];
const ROAD_S: Pt[] = [RAMP_S.a, [2262, 3610], RAMP_S.b, [2340, 3330], [ARM_X - 36, 3240]];
const ROAD_W: Pt[] = ROAD_S.map(mirror);
const ROAD_IN: Pt[] = [RAMP_IN.a, [2020, 3072], RAMP_IN.b, [2200, 3078], [2250, 3040]];
const TRUCK_AT: Pt = [1330, 2760];
const MOTEL_AT: Pt = [2040, 3560];
/** Where the motel may stand about its lot, in order of preference: [dx, dy] from the lot's centre and the sketch direction its office front faces. */
const MOTEL_SPOTS: [number, number, number, number][] = [[0, -125, 0, 1], [-20, -125, 0, 1], [20, -130, 0, 1], [0, -140, 0, 1]];
/** The two billboard sites of each suburb (sketch frame) and the sketch direction each picture face (+Z) turns to: the west arm's embankment north of the first, the south arm's east of the second. */
export const BILLBOARDS: { at: Pt; face: Pt }[] = [{ at: [1180, 2710], face: [0, -1] }, { at: [2205, 4255], face: [1, 0] }];

/** The runs of the bypass ring between its openings, as bearings from the first to the second end (each opening `rg` degrees either side of the mouth plus the bank's end ramp). */
const ringRuns = (rg: number): [number, number][] => MOUTH_DEG.map((d, i) => [d + rg, (MOUTH_DEG[(i + 1) % 3] as number) - rg + (i === 2 ? 360 : 0)] as [number, number]);

// ───────────────────────────────────────────────────────────── the capturable structures (docs/plans/2050-objectives-build.md sections 3 and 4)
// Each role is a half-turn pair on the motorway bisectors: factory and cannon on the south/north arms, solar and drone tower on the west/east arms. Only the armed objectives move to the
// underpasses; the service roads, factory island and solar sites keep their authored geometry. The old armed islands still seed the deterministic dressing pass.
interface ArmSite { /** sketch y on the S arm */ y: number; /** half extents of the footprint, along the arm and across it */ along: number; across: number }
const SITE_FACTORY: ArmSite = { y: 3600, along: 54, across: 50 }; // keep the existing service-island dimensions, independent of the ruleset footprint
const SITE_CANNON: ArmSite = { y: 3200, along: 20, across: 20 };
const SITE_DRONE: ArmSite = { y: 3600, along: 15, across: 15 };
const SITE_SOLAR: ArmSite = { y: 4260, along: 15, across: 15 };
/** The service islands of the S and N arms (turns 0 and 2 of the S arm) and of the W and E arms (turns 1 and 3). */
const ARM_SITES: { turns: number[]; sites: ArmSite[] }[] = [{ turns: [0, 2], sites: [SITE_FACTORY, SITE_CANNON] }, { turns: [1, 3], sites: [SITE_DRONE, SITE_SOLAR] }];
const OBJECTIVE_FIELD = { sym: halfTurn(SIZE), starts: START_POSITIONS };
const QUARTER: ObjectiveSymmetry = { fold: 4, image: rotK };
const OBJECTIVE_SITES: ObjectiveSite[] = [
  { role: 'factory', at: S(ARM_X, SITE_FACTORY.y), angle: Math.PI / 2 },
  { role: 'cannon', at: S(ARM_X, SITE_CANNON.y), angle: Math.PI / 2 },
  { role: 'droneTower', at: rotK(S(ARM_X, SITE_DRONE.y), 1), angle: turnAngle(Math.PI / 2, 1) },
  { role: 'solar', at: rotK(S(ARM_X, SITE_SOLAR.y), 1), angle: turnAngle(Math.PI / 2, 1) },
];
/** How far the outer deck roads (36 either side of the axis) stand from it beside a site: the structure's half width, the road's half width (18) and its margin (4), and 3 to spare. */
const sideOffset = (s: ArmSite): number => Math.max(36, 22 + s.across + 3);
/** The share (0..1) of the swing at sketch y `y` beside a site: full along the footprint and 30 beyond, gone 60 further on. */
const swing = (s: ArmSite, y: number): number => 1 - smooth(s.along + 30, s.along + 90, Math.abs(y - s.y));
/** One lane of an arm's motorway, from sketch y `y0` to `y1`, as the polylines it is laid in. An outer lane (`off` 36 either side) swings out beside each site; the centre lane stops short of it. */
function armLanes(off: number, y0: number, y1: number, sites: readonly ArmSite[]): Pt[][] {
  if (off === 0) {
    const cuts = sites.map((s): [number, number] => [s.y - s.along - 30, s.y + s.along + 30]).filter(([a, b]) => b > y0 && a < y1).sort((p, q) => p[0] - q[0]);
    const out: Pt[][] = []; let from = y0;
    for (const [a, b] of cuts) { out.push([[ARM_X, from], [ARM_X, (from + a) / 2], [ARM_X, a]]); from = b; }
    out.push([[ARM_X, from], [ARM_X, (from + y1) / 2], [ARM_X, y1]]);
    return out;
  }
  const sign = Math.sign(off); const pts: Pt[] = [];
  const n = Math.ceil((y1 - y0) / 10);
  for (let i = 0; i <= n; i++) {
    const y = y0 + ((y1 - y0) * i) / n;
    const d = Math.max(...sites.map((s) => swing(s, y) * (sideOffset(s) - 36)), 0);
    pts.push([r1(ARM_X + sign * (36 + d)), r1(y)]);
  }
  return [pts];
}

// ───────────────────────────────────────────────────────────── the build
export function buildAshgrove(): HeroMap {
  const m = new HeroMap({
    id: 'u2050.ashgrove', title: 'Ashgrove Interchange', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.temperate', size: SIZE, border: 30, base: BASE_H, seed: 1205,
    description: 'A cloverleaf motorway junction among suburbs. Two motorways on embankments cross on an overpass in the middle and run to the middle of each edge, cutting the map into four suburbs, a base in each. Each base is walled in by a raised bypass and reached by three underpasses: one into each neighbour\'s suburb and one into its own loop infield; the four infields meet under the central overpass.',
    textures: [
      { type: T('Meadow'), tilesAcross: 4 }, { type: T('MossyGrass'), tilesAcross: 4 }, { type: T('Dirt'), tilesAcross: 4 }, { type: T('Gravel'), tilesAcross: 4 }, { type: T('Sand'), tilesAcross: 4 },
      { type: T('Rock'), tilesAcross: 4 }, { type: T('Cliff'), tilesAcross: 4 }, { type: T('Cobble'), tilesAcross: 2 }, { type: T('Paving'), tilesAcross: 2 }, { type: T('Path'), tilesAcross: 4 },
    ],
  });
  const rng = rngOf(35);

  // ── ground: the height of every sample, then the cells forced shut under the banks
  m.forSamples((k, x, y) => { m.height[k] = heightField([x, y]); });
  m.forCells((k, x, y) => { if (bankAt([x, y]).shut) m.block[k] = 1; });
  canon4(m.height, m.sx); canon4(m.block, m.sx - 1);

  // ── roads, each with its three turns: the streets (Asphalt), the motorway decks and the ramp decks on top of the banks
  const road = (pts: Pt[], steps = 8, smoothIt = true, turns: number[] = [0, 1, 2, 3]) => {
    const a = smoothIt ? catmull(W(pts), steps) : W(pts);
    return turns.map((k) => {
      const entry = { uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type: 'u2050.road.Asphalt', points: a.map((q) => rp(rotK(q, k))), tight: false };
      m.roads.push(entry);
      return entry;
    });
  };
  const northStreets = road(NORTH);
  const eastStreets = road(EAST);
  for (const r of [CENTRE_RD, STREET, TRUCK_SPUR, MOTEL_SPUR, ACCESS_S, ACCESS_W, ROAD_S, ROAD_W, ROAD_IN, ...CULS, ...CULS_M]) road(r);
  // the motorway arm: three Asphalt lines on its bank, from the central overpass to the underpass and from the underpass to the edge
  const armEnds: [number, number][] = [[ARM_START + TAPER, UNDER_Y - ARM_CLEAR / 2 - TAPER], [UNDER_Y + ARM_CLEAR / 2 + TAPER, SIZE - 14]];
  for (const { turns, sites } of ARM_SITES) for (const off of [-36, 0, 36]) for (const [y0, y1] of armEnds) for (const lane of armLanes(off, y0, y1, sites)) road(lane, 1, false, turns);
  // the loop ramp and the bypass ring: two lines each, along the arc, cut at the openings
  const arcLine = (c: Pt, r: number, a0: number, a1: number, step = 4): Pt[] => { const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / step)); return Array.from({ length: n + 1 }, (_, i) => pol(c, a0 + ((a1 - a0) * i) / n, r)); };
  const gdeg = (clear: number, r: number): number => ((clear / 2 + TAPER) / r) * (180 / Math.PI);
  const lg = gdeg(LOOP_CLEAR, LOOP_R); const rg = gdeg(RING_CLEAR, RING_R);
  for (const off of [-18, 18]) {
    const rl = LOOP_R + off;
    road([[STUB_A[0]![0] + off * 0.4, STUB_A[0]![1]], ...arcLine(LOOP_C, rl, 0, LOOP_GAP - lg)], 1, false);
    road([...arcLine(LOOP_C, rl, LOOP_GAP + lg, 270), [STUB_B[2]![0], STUB_B[2]![1] + off * 0.4]], 1, false);
    const rr = RING_R + off;
    for (const [d0, d1] of ringRuns(rg)) road(arcLine(P1S, rr, d0, d1), 1, false);
  }
  // the overpass decks: two strips across each arm's underpass, one across each ramp opening, two crossing strips on each axis at the centre
  let bn = 0;
  const bridge = (a: Pt, b: Pt, name: string | null, turns = [0, 1, 2, 3]): void => {
    for (const k of turns) m.bridges.push({ uid: `b${String(++bn).padStart(2, '0')}`, template: 'u2050.bridge.Span', from: rp(rotK(S(...a), k)), to: rp(rotK(S(...b), k)), name: name === null ? null : `${name}.${k + 1}`, overpass: true });
  };
  const ah = ARM_CLEAR / 2 + TAPER;
  for (const off of [-30, 30]) bridge([ARM_X + off, UNDER_Y - ah], [ARM_X + off, UNDER_Y + ah], off < 0 ? 'placeholder.overpass.arm' : 'placeholder.overpass.arm2');
  const armDecks = [...m.bridges];
  bridge(pol(LOOP_C, LOOP_GAP - lg, LOOP_R), pol(LOOP_C, LOOP_GAP + lg, LOOP_R), 'placeholder.overpass.loop');
  MOUTH_DEG.forEach((d, i) => bridge(pol(P1S, d - rg, RING_R), pol(P1S, d + rg, RING_R), `placeholder.overpass.ring${i + 1}`));
  const ce = CENTRE_ARM + TAPER;
  for (const off of [-30, 30]) bridge([ARM_X + off, CTR[1] + ce], [ARM_X + off, CTR[1] - ce], off < 0 ? 'placeholder.overpass.centre' : 'placeholder.overpass.centre2', [0, 1]);

  // ── supply: two in each pocket, one shared in each infield, every one off the roads
  for (const d of [...HOME_DOCKS, INFIELD_DOCK]) for (let k = 0; k < 4; k++) { const q = rotK(d, k); m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: rp(q), z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(q, 50); }
  START_POSITIONS.forEach((s) => m.players.push({ start: s, team: null }));

  // ── the AI's lanes, far end first, for target 1 (P1); target t is the same lane turned t - 1 quarter circles. Centre: from the opposite suburb through both infields and the centre; flank: from P4
  // through the south arm's underpass; backdoor: from P2 through the west arm's underpass.
  const centreSeq = CENTRE_RD.slice(1);
  const centreLane = [...W(centreSeq).map((q) => rotK(q, 2)), ...W(centreSeq.slice(0, -1).reverse())];
  const flankLane = [...W(NORTH.slice(1)).map((q) => rotK(q, 3)), ...W(EAST.slice(1, -1).reverse())];
  const backLane = [...W(EAST.slice(1)).map((q) => rotK(q, 1)), ...W(NORTH.slice(1, -1).reverse())];
  for (let t = 0; t < 4; t++) for (const [role, ctrl] of [['center', centreLane], ['flank', flankLane], ['backdoor', backLane]] as [string, Pt[]][]) m.lanes.push({ role, target: t + 1, points: ctrl.map((q) => rp(rotK(q, t))) });

  // ── the capturable structures, registered before any prop or decor so those keep clear of them
  const objectives = placeObjectives(m, OBJECTIVE_FIELD, OBJECTIVE_SITES);

  paintGround(m);
  dress(m, rng);
  addDecals(m);
  scenery(m);
  garrisonCivic(m, { sym: QUARTER, starts: START_POSITIONS, perStart: 2 });
  // Apply the underpass edits after seeded dressing so the suburbs keep their existing placements.
  for (const [controls, streets, midpoint] of [[NORTH, northStreets, KEY_MIDPOINT], [EAST, eastStreets, mirror(KEY_MIDPOINT)]] as const) {
    const bent = catmull(W([...controls.slice(0, -1), midpoint]), 8);
    streets.forEach((street, k) => { street.points = bent.map((p) => rp(rotK(p, k))); });
  }
  const oldMidpoints = orbit(S(...NORTH.at(-1)!));
  const newMidpoints = orbit(S(...KEY_MIDPOINT));
  for (const lane of m.lanes) if (lane.role === 'flank' || lane.role === 'backdoor') {
    lane.points = lane.points.map((p) => newMidpoints[oldMidpoints.findIndex(([x, y]) => p[0] === x && p[1] === y)] ?? p);
  }
  // Open a service strip between the decks without changing the cut through the banks below.
  for (const deck of armDecks) {
    const axis = deck.from[0] === deck.to[0] ? 0 : 1;
    const shift = Math.sign(deck.from[axis] - CTR[axis]) * 16;
    for (const end of [deck.from, deck.to]) end[axis] += shift;
  }
  moveArmedObjectivesToUnderpasses(m, objectives);
  paintSurfaces(m);
  canon4(m.paint, m.sx);
  return m;
}

function moveArmedObjectivesToUnderpasses(m: HeroMap, objectives: readonly PlacedObjective[]): void {
  const targets = { cannon: [2400, 943], droneTower: [928, 2400] } satisfies Record<'cannon' | 'droneTower', Pt>;
  const placed = objectives.filter((s) => s.role === 'factory' || s.role === 'solar');
  // Only the armed sites need a band extension to reach the underpasses; the factory keeps the default band.
  const armedField = { ...OBJECTIVE_FIELD, band: [OBJECTIVE_RULES.band[0], 0.66] as const };
  for (const site of objectives) {
    const { role, angle } = site;
    if (role !== 'cannon' && role !== 'droneTower') continue;
    const target = targets[role];
    const turn = role === 'cannon' ? (site.pos[1] < CTR[1] ? 0 : 2) : (site.pos[0] < CTR[0] ? 0 : 2);
    const pos = rotK(target, turn);
    const bad = objectiveProblems(m, armedField, placed, role, pos, angle);
    if (bad.length > 0) throw new Error(`Ashgrove ${role} at (${pos}): ${bad.join('; ')}`);
    m.objects.find((o) => o.uid === site.uid)!.pos = pos;
    placed.push({ ...site, pos });
  }
}

/** The terrain height at a world point: the swell of the ground, the banks and their tapered ends. */
function heightField(p: Pt): number {
  const imgs = orbit(p);
  const noise = (q: Pt): number => 1.1 * noise2(11, q[0], q[1], 240) + 0.5 * noise2(12, q[0], q[1], 85);
  const swell = imgs.map(noise).reduce((a, b) => a + b, 0) / 4;
  const dStart = Math.min(...START_POSITIONS.map((s) => dist(p, s)));
  const { w } = bankAt(p);
  const plaza = imgs.some(inPlaza);
  const ground = plaza ? BASE_H : BASE_H + swell * 1.2 * smooth(180, 300, dStart) * (1 - w);
  return ground + BANK_UP * w;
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
const [S_MEADOW, S_MOSS, S_DIRT, S_GRAVEL, , S_ROCK, S_CLIFF, S_COBBLE, S_PAVING, S_PATH] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const snoise = (seed: number, p: Pt, scale: number): number => { const v = orbit(p).map((q) => noise2(seed, q[0], q[1], scale)); return v.reduce((a, b) => a + b, 0) / 4; };
const LOTS: { c: Pt; r: number }[] = [{ c: TRUCK_AT, r: 120 }, { c: MOTEL_AT, r: 105 }, ...[...CULS, ...CULS_M].map((c) => ({ c: c[c.length - 1] as Pt, r: 56 }))];
const inLot = (p: Pt): boolean => orbit(p).some((q) => { const s = K(q); return LOTS.some((l) => dist(s, l.c) < l.r); });

function paintGround(m: HeroMap): void {
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y];
    m.paint[k] = snoise(21, p, 200) > 0.1 ? S_MOSS : S_MEADOW;
    if (snoise(22, p, 120) > 0.4) m.paint[k] = S_GRAVEL;
    const dBase = Math.min(...START_POSITIONS.map((s) => dist(p, s)));
    const edge = 150 + 26 * noise2(8, x, y, 70);
    if (dBase < edge) m.paint[k] = snoise(14, p, 45) > 0.08 ? S_PATH : S_DIRT;
    if (dBase < 100 + 14 * noise2(10, x, y, 60)) m.paint[k] = S_DIRT;
    if (dBase < 78 + 12 * noise2(9, x, y, 50)) m.paint[k] = snoise(15, p, 38) > -0.12 ? (snoise(16, p, 30) > 0.2 ? S_GRAVEL : S_PATH) : S_DIRT;
    if (inLot(p)) m.paint[k] = S_PAVING;
    if (orbit(p).some(inPlaza)) m.paint[k] = (Math.floor(x / 60) + Math.floor(y / 60)) % 2 === 0 ? S_PAVING : S_COBBLE;
    // the banks: grass on the slopes, paving on the deck, concrete abutments at the ends of every bank
    for (const im of orbit(p)) for (const b of banksAt(K(im))) {
      if (b.u > -TAPER && b.d < b.hw + 26) {
        if (b.d < b.hw - 14 && b.u > 4) m.paint[k] = S_PAVING;
        else if (b.u > 0 && b.u < 24 && b.d < b.hw + 8) m.paint[k] = S_CLIFF;
        else m.paint[k] = snoise(18, p, 40) > 0.3 ? S_MEADOW : S_MOSS;
      }
    }
    // the openings: paved under the deck
    for (const g of GATES_ALL) { const d = dist(p, g.c); if (d < g.clear / 2 + 10 && (m.height[k] as number) < BASE_H + 4) m.paint[k] = d < g.clear / 2 - 20 ? S_PAVING : S_GRAVEL; }
  });
}

/** Calls `fn` for every sample within the square of half side `r` about a point. */
function window(m: HeroMap, c: Pt, r: number, fn: (k: number, x: number, y: number) => void): void {
  const b = m.spec.border;
  const i0 = Math.max(0, Math.floor((c[0] - r) / 10) + b); const i1 = Math.min(m.sx - 1, Math.ceil((c[0] + r) / 10) + b);
  const j0 = Math.max(0, Math.floor((c[1] - r) / 10) + b); const j1 = Math.min(m.sy - 1, Math.ceil((c[1] + r) / 10) + b);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * m.sx + i, (i - b) * 10, (j - b) * 10);
}

/** Surfaces laid after the buildings: paving under the commercial blocks, trodden earth round the houses, and a worn verge beside every street. */
function paintSurfaces(m: HeroMap): void {
  const aprons: [RegExp, number, number][] = [[/\.(CivWarehouse|CivBlock|GasStation)$/, 40, S_PAVING], [/\.(CivCottage|TownHouse|SuburbHouse|SuburbRanch|CivHouse)$/, 26, S_PATH], [/\.(CarTruck|CarWreck)$/, 18, S_DIRT]];
  for (const o of m.objects) {
    const rule = aprons.find((a) => a[0].test(o.template)); if (rule === undefined) continue;
    const c = o.pos as Pt; const [, r, surface] = rule;
    window(m, c, r + 8, (k, x, y) => {
      const v = m.paint[k] as number;
      if (v === S_ROCK || v === S_CLIFF || v === S_COBBLE || (m.height[k] as number) > BASE_H + 2) return;
      if (dist([x, y], c) < r * (0.8 + 0.25 * noise2(33, x, y, 24))) m.paint[k] = surface;
    });
  }
  const dRoad = new Float32Array(m.sx * m.sy).fill(1e6);
  for (const rd of m.roads) for (let i = 0; i + 1 < rd.points.length; i++) {
    const a = rd.points[i] as Pt; const b = rd.points[i + 1] as Pt;
    window(m, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dist(a, b) / 2 + 28, (k, x, y) => { const d = dseg([x, y], a, b); if (d < (dRoad[k] as number)) dRoad[k] = d; });
  }
  const soft = (v: number): boolean => v === S_MEADOW || v === S_MOSS || v === S_DIRT;
  m.forSamples((k, x, y) => {
    if (!soft(m.paint[k] as number) || (m.height[k] as number) > BASE_H + 2) return;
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

/** The swap points for landmark models not built yet (map-05 step 4). None are left: the billboard is built (`Billboard`, map-props-art.md 4.7). */
export const PLACEHOLDERS: { name: string; model: string; standIn: string }[] = [];
/** The named landmark models in place (map-props-art.md 4.7): two billboards in each suburb, so two quartets. */
export const LANDMARKS: { name: string; template: string; count: number }[] = [
  { name: 'billboard', template: 'u2050.prop.Billboard', count: 8 },
];
/** The overpass section is the bridge kit's decks (`u2050.bridge.Span`, no model of its own): two strips over each motorway underpass, one over each ramp opening, two crossing strips on each axis at
 * the centre. The decks carry `overpass: true`, which is what the analyser's deck rule keys on (`deckIndexAt`, packages/mapkit/src/analyze/fields.ts); their names are only labels. */
export const OVERPASS_PLACEHOLDER = 'placeholder.overpass';

const SKIP_TOWN = ['lane', 'road'];
function dress(m: HeroMap, rng: () => number): void {
  const roadLines = m.roads.map((r) => r.points as Pt[]);
  const lanes = m.lanes.map((l) => l.points);
  const bridgeLines: [Pt, Pt][] = m.bridges.map((b) => [b.from as Pt, b.to as Pt]);
  m.keepClear('pad', (p, r) => START_POSITIONS.some((s) => dist(p, s) < 290 + r));
  m.keepClear('mouth', (p, r) => GATES_ALL.some((g) => dist(g.c, p) < g.clear / 2 + 60 + r));
  m.keepClear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 40 + r));
  m.keepClear('road', (p, r) => roadLines.some((rd) => distPoly(p, rd) < 19 + r));
  m.keepClear('bridge', (p, r) => bridgeLines.some(([a, b]) => dseg(p, a, b) < 70 + r));
  m.keepClear('bank', (p, r) => bankSD(p) < r + 30);
  m.keepClear('plaza', (p, r) => orbit(p).some((q) => Math.abs(q[0] - CTR[0]) < CENTRE_ARM + TAPER + r && Math.abs(q[1] - CTR[1]) < CENTRE_ARM + TAPER + r));
  m.keepClear('infield', (p, r) => orbit(p).some((q) => dist(K(q), LOOP_C) < LOOP_R - 60 + r));

  const houses = [P('TownHouse'), P('SuburbHouse'), P('TownHouse'), P('CivCottage'), P('SuburbRanch'), P('CivHouse'), P('SuburbHouse')];
  const fp: Record<string, { d: number; f: number; civ: boolean }> = {
    [P('TownHouse')]: { d: 20, f: 16, civ: false }, [P('SuburbHouse')]: { d: 16, f: 24, civ: false }, [P('SuburbRanch')]: { d: 17, f: 29, civ: false },
    [P('CivCottage')]: { d: 15, f: 18, civ: true }, [P('CivHouse')]: { d: 17, f: 23, civ: true },
  };
  const along = (street: Pt[], setback: number, gap: number, sides: number[] = [-1, 1], from = 20, to = 20, keep = 0.8): void => {
    const l = polyLength(street);
    for (const side of sides) {
      let s = from;
      while (s < l - to) {
        const kind = houses[Math.floor(rng() * houses.length)] as string; const f = fp[kind] as { d: number; f: number; civ: boolean };
        const half = f.civ ? f.d : f.f; const deep = f.civ ? f.f : f.d;
        const { p, t: u } = alongPoly(street, s + half); const nn: Pt = [-u[1], u[0]];
        const centre: Pt = [p[0] + nn[0] * side * (setback + deep), p[1] + nn[1] * side * (setback + deep)];
        const head = Math.atan2(-nn[1] * side, -nn[0] * side);
        const angle = f.civ ? Math.atan2(u[1], u[0]) : head;
        const wanted = rng() < keep;
        s += wanted && !quadPlace(m, kind, centre, angle, { r: half, rc: deep, gap: 3, skip: SKIP_TOWN }) ? 8 : 2 * half + gap;
      }
    }
  };
  // the landmarks first: the truck stop (a gas station and a warehouse on its lot), the motel (on the north side of its lot, the office front facing the lot), the billboards
  quadPlace(m, P('GasStation'), S(TRUCK_AT[0] + 20, TRUCK_AT[1] - 75), headOf(0, 1), { r: 32, rc: 28, gap: 6, skip: SKIP_TOWN });
  quadPlace(m, P('CivWarehouse'), S(TRUCK_AT[0] + 25, TRUCK_AT[1] + 85), 0, { r: 38, rc: 30, gap: 6, skip: SKIP_TOWN });
  // the first spot where the whole motel and its three quarter-turn images stand (the bank and ramp keep-clears close in on the lot's east side)
  MOTEL_SPOTS.some(([dx, dy, fx, fy]) => quadPlace(m, P('Motel'), S(MOTEL_AT[0] + dx, MOTEL_AT[1] + dy), headOf(fx, fy), { r: 54, rc: 30, gap: 4, skip: SKIP_TOWN }));
  for (const b of BILLBOARDS) quadPlace(m, P('Billboard'), S(b.at[0], b.at[1]), headOf(b.face[0], b.face[1]), { r: 21, rc: 11, gap: 2, skip: SKIP_TOWN, name: 'billboard' });

  // the suburb: houses along the two roads where they leave the bypass, the main street and the cul-de-sacs
  const beyond = (pts: Pt[]): Pt[] => catmull(W(pts), 8).filter((q) => dist(q, BASE) > RING_R + 80);
  along(beyond(NORTH), 34, 14, [-1, 1], 20, 20, 0.85);
  along(beyond(EAST), 34, 14, [-1, 1], 20, 20, 0.85);
  along(catmull(W(STREET), 8), 34, 14, [-1, 1], 20, 20, 0.85);
  for (const c of [...CULS, ...CULS_M]) along(catmull(W(c), 8), 30, 10, [-1, 1], 14, 70, 0.9);
  // parked cars at the kerbs of the main street and the roads, trucks on the truck stop's lot, cars on the motel's
  const kerb = catmull(W(STREET), 8);
  for (let k = 0; k < 10; k++) { const { p, t } = alongPoly(kerb, 60 + rng() * (polyLength(kerb) - 120)); const side = rng() < 0.5 ? -1 : 1; quadPlace(m, rng() < 0.75 ? P('CarSedan') : P('CarTruck'), [p[0] - t[1] * side * 30, p[1] + t[0] * side * 30], Math.atan2(t[1], t[0]), { r: 15, rc: 6, gap: 2, solid: false, skip: SKIP_TOWN }); }
  for (let k = 0; k < 6; k++) quadPlace(m, P('CarTruck'), S(TRUCK_AT[0] - 40 + (k % 3) * 36, TRUCK_AT[1] - 15 + Math.floor(k / 3) * 34), headOf(1, 0) + (k % 2) * 0.05, { r: 16, rc: 8, gap: 2, solid: false, skip: SKIP_TOWN });
  for (let k = 0; k < 6; k++) quadPlace(m, rng() < 0.7 ? P('CarSedan') : P('CarTruck'), S(MOTEL_AT[0] - 10 + (k % 3) * 34, MOTEL_AT[1] - 28 + Math.floor(k / 3) * 56), headOf(0, 1), { r: 15, rc: 6, gap: 2, solid: false, skip: SKIP_TOWN });
  // the wrecks and stones at the openings, where the fighting is
  const sh = rngOf(89);
  for (const g of [...MOUTH_CENTRES.map((c) => ({ c, clear: RING_CLEAR })), { c: S(ARM_X, UNDER_Y), clear: ARM_CLEAR }, { c: S(...GAP_LOOP), clear: LOOP_CLEAR }]) for (const side of [-1, 1]) for (const out of [-1, 1]) {
    const o = unit(BASE, g.c); const x: Pt = [-o[1], o[0]]; const lat = g.clear / 2 + 55 + sh() * 25; const al = out * (60 + sh() * 50);
    const at: Pt = [g.c[0] + x[0] * side * lat + o[0] * al, g.c[1] + x[1] * side * lat + o[1] * al];
    if (sh() < 0.5) quadPlace(m, P('CarWreck'), at, sh() * 6.28, { r: 13, rc: 8, gap: 2, skip: ['lane'] });
    else quadPlace(m, P('RockMedium'), at, sh() * 6.28, { r: 12, rc: 8, gap: 2, blocking: false });
  }
  void bridgeLines;
}

// ───────────────────────────────────────────────────────────── decals (the fighting ground, in quads)
function addDecals(m: HeroMap): void {
  const rg = rngOf(9052);
  const inMap = (p: Pt): boolean => p[0] > 12 && p[1] > 12 && p[0] < SIZE - 12 && p[1] < SIZE - 12;
  const flat = (p: Pt): boolean => { const h = m.heightAt(p[0], p[1]); return h > BASE_H - 3 && h < BASE_H + 3 && bankSD(p) > 4; };
  const stamp = (kind: string, p: Pt, size: number, angle = rg() * 6.28, alpha = 1): void => {
    if (!inMap(p) || !flat(p)) return;
    const grow = kind.startsWith('crater') ? 1.7 : kind === 'rubble-spill' ? 1.45 : kind === 'mud-apron' ? 1.9 : kind === 'worn-patch' ? 1.3 : 1;
    size *= grow; alpha = Math.min(1, alpha + 0.2);
    for (let k = 0; k < 4; k++) { const q = rotK(p, k); m.decals.push({ uid: `d${m.decals.length + 1}`, kind, pos: rp(q), angle: Math.round(turnAngle(angle, k) * 1000) / 1000, size: [r1(size), r1(size)], alpha }); }
  };
  const scatter = (c: Pt, rMin: number, rMax: number): Pt => { const a = rg() * 6.28; const d = rMin + rg() * (rMax - rMin); return [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d]; };
  const crater = (p: Pt): void => { const roll = rg(); stamp(roll < 0.2 ? 'crater-l' : roll < 0.55 ? 'crater-m' : 'crater-s', p, roll < 0.2 ? 44 : roll < 0.55 ? 28 : 17, rg() * 6.28, 0.6); };
  for (let i = 0; i < 5; i++) stamp('worn-patch', scatter(BASE, 60, 150), 70 + rg() * 60, rg() * 6.28, 0.75);
  for (let i = 0; i < 6; i++) stamp('oil-stain', scatter(BASE, 45, 120), 13 + rg() * 8);
  for (let i = 0; i < 6; i++) stamp('rubble-spill', scatter(BASE, 110, 220), 26 + rg() * 12, rg() * 6.28, 0.9);
  for (let i = 0; i < 3; i++) crater(scatter(BASE, 170, 260));
  // each opening: ruts and worn ground, rubble and shell holes on both sides of it
  for (const c of [...MOUTH_CENTRES, S(ARM_X, UNDER_Y), S(...GAP_LOOP)]) for (const side of [-1, 1]) {
    const o = unit(BASE, c); const at: Pt = [c[0] + o[0] * side * 90, c[1] + o[1] * side * 90];
    stamp('worn-patch', at, 160, Math.atan2(o[1], o[0]), 0.9);
    for (let k = 0; k < 3; k++) stamp('rubble-spill', scatter(at, 10, 90), 22 + rg() * 12, rg() * 6.28, 0.9);
    for (let k = 0; k < 2; k++) crater(scatter(at, 20, 110));
  }
  // the truck stop and the motel: oil, worn ground, soot
  for (const c of [S(...TRUCK_AT), S(...MOTEL_AT)]) { for (let k = 0; k < 5; k++) stamp('worn-patch', scatter(c, 10, 90), 40 + rg() * 30, rg() * 6.28, 0.8); for (let k = 0; k < 7; k++) stamp('oil-stain', scatter(c, 10, 100), 14 + rg() * 6); stamp('scorch-ring', scatter(c, 20, 80), 34, rg() * 6.28, 0.8); }
  // the plaza under the overpass and the infield: the main fighting ground
  for (let k = 0; k < 8; k++) crater(scatter(CTR, 20, 280));
  for (let k = 0; k < 6; k++) stamp('rubble-spill', scatter(CTR, 20, 280), 24 + rg() * 12, rg() * 6.28, 0.9);
  for (let k = 0; k < 5; k++) stamp('worn-patch', scatter(CTR, 20, 250), 90 + rg() * 40, rg() * 6.28, 0.7);
  const inf = S(...LOOP_C);
  for (let k = 0; k < 5; k++) crater(scatter(inf, 20, 230));
  // the open suburb between the ring and the arms
  for (const c of [S(1250, 3100), S(1480, 3450), S(1450, 3900), S(1080, 3330)]) { for (let k = 0; k < 3; k++) crater(scatter(c, 20, 170)); stamp('worn-patch', c, 160, rg() * 6.28, 0.7); }
}

// ───────────────────────────────────────────────────────────── scenery (decor): sound walls on every deck, clutter on the lots and the plaza, scrub on the slopes and the lawns
const CLUTTER_SEED = 4419;
const WALL_SCALE = 1.5;
const WALL_STEP = 16 * WALL_SCALE;
function scenery(m: HeroMap): void {
  const rng = rngOf(CLUTTER_SEED);
  const dp = new DecorPlacer(m, { minHeight: BASE_H - 4, turn: rotK });
  const lanes = m.lanes.map((l) => l.points);
  dp.clear('mouth', (p, r) => GATES_ALL.some((g) => dist(g.c, p) < g.clear / 2 + 20 + r));
  dp.clear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 12 + r));
  dp.clear('yard', (p) => START_POSITIONS.some((s) => dist(p, s) < 215));
  const span = (a: number, b: number): number => a + (b - a) * rng();
  const around = (c: Pt, rMin: number, rMax: number): Pt => { const a = rng() * 6.28; const r = span(rMin, rMax); return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]; };

  // ── sound walls: a concrete barrier along each edge of every deck (render only), from one end of the bank to the other, stopping short of every opening
  const wall = { scale: WALL_SCALE, ignore: ['mouth'] as string[] };
  dp.clear('ramp', (p, r) => nearRamp(p, 14 + r));
  const lineWall = (a: Pt, b: Pt, off: number): void => { // sketch points
    const len = dist(a, b); const ux = (b[0] - a[0]) / len; const uy = (b[1] - a[1]) / len;
    for (let t = WALL_STEP / 2; t < len; t += WALL_STEP) dp.quad('ConcreteBarrier', S(a[0] + ux * t - uy * off, a[1] + uy * t + ux * off), headOf(ux, uy), wall);
  };
  const arcWall = (c: Pt, r: number, a0: number, a1: number): void => { // a sketch arc, a0 to a1 in degrees
    const step = (WALL_STEP / r) * (180 / Math.PI);
    for (let a = a0 + step / 2; a < a1; a += step) { const q = pol(c, a, r); const tg = rad(a + 90); dp.quad('ConcreteBarrier', S(q[0], q[1]), headOf(Math.cos(tg), Math.sin(tg)), wall); }
  };
  for (const off of [-TOP_ARM - 2, TOP_ARM + 2]) for (const [y0, y1] of [[ARM_START + TAPER + 8, UNDER_Y - ARM_CLEAR / 2 - TAPER], [UNDER_Y + ARM_CLEAR / 2 + TAPER, SIZE - 16]] as [number, number][]) lineWall([ARM_X, y0], [ARM_X, y1], off);
  const lg = ((LOOP_CLEAR / 2 + TAPER) / LOOP_R) * (180 / Math.PI); const rg = ((RING_CLEAR / 2 + TAPER) / RING_R) * (180 / Math.PI);
  for (const off of [-TOP_RAMP - 2, TOP_RAMP + 2]) {
    arcWall(LOOP_C, LOOP_R + off, 20, LOOP_GAP - lg); arcWall(LOOP_C, LOOP_R + off, LOOP_GAP + lg, 250);
    for (const [d0, d1] of ringRuns(rg)) arcWall(P1S, RING_R + off, d0, d1);
  }

  // ── lots and the plaza: pallets, crates, barrels and rubble on every paved area (the truck stop, the motel, the cul-de-sac circles, under the overpass)
  const lots: { c: Pt; r: number; n: number }[] = [{ c: TRUCK_AT, r: 115, n: 36 }, { c: MOTEL_AT, r: 100, n: 20 }, ...[...CULS, ...CULS_M].map((c) => ({ c: c[c.length - 1] as Pt, r: 52, n: 4 }))];
  for (const l of lots) for (let k = 0; k < l.n; k++) {
    const at = around(l.c, 8, l.r); const roll = rng(); const tpl = roll < 0.3 ? 'Pallet' : roll < 0.5 ? 'Crate' : roll < 0.65 ? 'Barrel' : roll < 0.75 ? 'Tyre' : roll < 0.83 ? 'TrashBags' : roll < 0.9 ? 'PropaneTank' : roll < 0.95 ? 'TrashBin' : 'RubbleHeap';
    dp.quad(tpl, S(at[0], at[1]), rng() * 6.28);
  }
  // the plaza is one quarter's worth in each corner (the quad images fill the other three)
  for (let k = 0; k < 90; k++) { const at: Pt = [CTR[0] - 20 - rng() * 300, CTR[1] - 20 - rng() * 300]; const roll = rng(); dp.quad(roll < 0.3 ? 'Pallet' : roll < 0.45 ? 'Crate' : roll < 0.6 ? 'Barrel' : roll < 0.7 ? 'Tyre' : roll < 0.8 ? 'RubbleHeap' : roll < 0.9 ? 'TrashBags' : 'ConcreteBarrier', at, rng() * 6.28); }
  // power poles along the streets, a fence and a mailbox at each house, benches and bins on the infield's edge
  for (const rd of [catmull(W(NORTH), 8).filter((q) => dist(q, BASE) > RING_R + 80), catmull(W(EAST), 8).filter((q) => dist(q, BASE) > RING_R + 80), catmull(W(STREET), 8)]) for (let s = 90; s < polyLength(rd) - 60; s += 130) { const { p, t } = alongPoly(rd, s); dp.quad('UtilityPole', [p[0] - t[1] * 26, p[1] + t[0] * 26], Math.atan2(t[1], t[0])); }
  for (const o of m.objects.filter((x) => /\.(CivCottage|SuburbHouse|SuburbRanch|CivHouse)$/.test(x.template) && !(x.name ?? '').length)) {
    const c = o.pos as Pt; if (rng() < 0.5 || c[0] >= SIZE / 2 || c[1] >= SIZE / 2) continue;
    dp.quad('PicketFence', [c[0] + 24 * Math.cos(o.angle + 1.57), c[1] + 24 * Math.sin(o.angle + 1.57)], o.angle);
    dp.quad('Mailbox', [c[0] - 26 * Math.cos(o.angle), c[1] - 26 * Math.sin(o.angle)], 0.3);
  }
  const infield = S(...LOOP_C);
  for (let k = 0; k < 14; k++) { const at = around(infield, 70, 230); dp.quad(k % 3 === 0 ? 'PicnicTable' : k % 3 === 1 ? 'Bench' : 'TrashBin', at, rng() * 6.28); }
  scrub(m, dp);
}

/** Trees, birches and brush: render-only, off the roads, lots, plaza and base yards. Bushes on the embankments' slopes, trees and lawns' brush in the suburbs, and a ring of trees round each infield's grass. */
function scrub(m: HeroMap, dp: DecorPlacer): void {
  const rng = rngOf(6075);
  const step = 20;
  const roadPts = m.roads.map((r) => r.points as Pt[]);
  const n0 = m.decor.length;
  for (let y = 14; y <= SIZE / 2 + step; y += step) for (let x = 14; x < SIZE / 2 + step; x += step) {
    const p: Pt = [x + (rng() - 0.5) * step * 0.85, y + (rng() - 0.5) * step * 0.85];
    const dKeep = rng(); const dKind = rng(); const dAng = rng() * 6.283; const dScale = rng();
    if (p[0] > SIZE / 2 || p[1] > SIZE / 2) continue;
    if (dist(p, BASE) < 300 || inLot(p) || orbit(p).some(inPlaza)) continue;
    const sd = bankSD(p);
    if (sd < -4) continue; // the deck itself
    if (roadPts.some((l) => distPoly(p, l) < 34)) continue;
    if (sd < 36) { // the slope of an embankment: low brush
      if (dKeep > 0.5) continue;
      dp.quad(dKind < 0.6 ? 'BushLow' : 'BushTall', p, dAng, { scale: Math.round((0.9 + 0.5 * dScale) * 100) / 100, maxSlope: 60 });
      continue;
    }
    const inf = dist(K(p), LOOP_C);
    const clump = noise2(61, p[0], p[1], 150);
    const wood = inf > LOOP_R - 100 && inf < LOOP_R + 140 ? 0.1 : clamp((clump + 0.15) * 1.6, 0, 1) * 0.3;
    if (inf < LOOP_R - 100 && inf > LOOP_R - 150 && dKeep < 0.22) { dp.quad(dKind < 0.4 ? 'TreeBirch' : 'TreePine', p, dAng, { scale: Math.round((0.9 + 0.4 * dScale) * 100) / 100, maxSlope: 3.6 }); continue; }
    if (inf < LOOP_R - 100) continue; // the infield's grass stays open
    if (dKeep > wood) continue;
    const tpl = dKind < 0.2 ? 'BushLow' : dKind < 0.35 ? 'BushTall' : dKind < 0.6 ? 'TreeBirch' : 'TreePine';
    const bush = tpl.startsWith('Bush');
    dp.quad(tpl, p, dAng, { scale: Math.round((bush ? 0.9 + 0.5 * dScale : 0.8 + 0.5 * dScale) * 100) / 100, maxSlope: 3.6 });
  }
  if (process.env['HERO_DEBUG'] !== undefined) console.log(`scrub ${m.decor.length - n0}`, [...dp.refused].map(([k, v]) => `${k} ${v}`).join(', '));
}

// ───────────────────────────────────────────────────────────── output
export function writeAshgrove(outDir: string): { objects: number; folder: string } {
  const m = buildAshgrove();
  const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
  const files = encodeFolder(folder, { deflate: (b: Uint8Array) => new Uint8Array(deflateSync(b, { level: 9 })) });
  mkdirSync(outDir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(outDir, name), bytes);
  if (process.env['HERO_DEBUG'] !== undefined) console.log([...m.refused].map(([k, v]) => `${k} ${v}`).join('\n'));
  return { objects: m.objects.length, folder: outDir };
}

/** Where base 1's mouths are: the centre of each bypass opening, its bearing from the base (world degrees), the clear width, the unit vectors pointing out of the pocket and across it, and the half length of a line that spans it. */
export function mouthGates(): { centre: Pt; bearing: number; clear: number; out: Pt; across: Pt; reach: number }[] {
  return MOUTH_CENTRES.map((c) => { const o = unit(BASE, c); return { centre: c, bearing: (Math.atan2(o[1], o[0]) * 180) / Math.PI, clear: RING_CLEAR, out: o, across: [-o[1], o[0]] as Pt, reach: RING_CLEAR / 2 + 20 }; });
}
/** The underpass in the south arm (between P1 and P4) and the opening of P1's loop onto its infield, in the world. */
export const ARM_UNDERPASS: Pt = S(ARM_X, UNDER_Y);
export const LOOP_UNDERPASS: Pt = S(...GAP_LOOP);
export const INFIELD: Pt = S(...LOOP_C);

/** The fixed camera spots (hero-maps.md step 3): where the screenshots are taken, so every revision is judged from the same places. */
const spot = (p: Pt): [number, number] => [Math.round(p[0]), Math.round(p[1])];
export const SPOTS = [
  { id: 'zoomed-out', at: [2400, 2400], zoom: 'max' },
  { id: 'p1-pocket', at: spot(BASE), zoom: 520 },
  { id: 'p1-mouths', at: spot(S(...pol(P1S, 315, 560))), zoom: 760 },
  { id: 'underpass-south', at: spot(ARM_UNDERPASS), zoom: 480 },
  { id: 'loop-underpass', at: spot(LOOP_UNDERPASS), zoom: 480 },
  { id: 'infield', at: spot(INFIELD), zoom: 640 },
  { id: 'central-overpass', at: [2400, 2400], zoom: 700 },
  { id: 'truck-stop', at: spot(S(TRUCK_AT[0], TRUCK_AT[1])), zoom: 480 },
  { id: 'motel', at: spot(S(MOTEL_AT[0], MOTEL_AT[1])), zoom: 480 },
  { id: 'p1-street', at: spot(S(1000, 2950)), zoom: 520 },
] as const;
