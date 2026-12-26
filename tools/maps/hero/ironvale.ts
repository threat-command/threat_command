// Ironvale Yards, the eighth hero map and the second six-player one (docs/plans/hero-maps.md, map 08). Written to `content/maps/core/ironvale/` by
//   npm run maps:hero -- ironvale
// A rail hub on a 6,000 square map. A turntable roundhouse stands in the middle: a band of shut cells, a ring of sheds in the plaza against the band, and six gates, one on each base's bearing, round an open plaza.
// Six rail lines run out from it to the rim, one on each bisector between two bases: raised embankments (forced shut, each a 80 wide bank) with a gravel track bed on top. Between two rails is one
// factory district with one base in it. The base sits in a yard with a ring of factory blocks (buildings on a band of shut cells, 610 from the base) and three mouths of about 160: one toward each
// neighbour, out to the rail between them and across it at a level crossing (the bank is cut and the track bed runs flat over the gap), and one toward the roundhouse.
//
// The design is drawn once for P1 (sketch bearing 90) and every feature is the union of its six images: a shut field is the largest of the features' signed distances, and each feature is the
// minimum or maximum over the six turned copies of its own field. That makes the field exact and the map six-fold symmetric (`c6`). A 60 degree turn does not land cells on cells, so the symmetry
// is exact in the fields and true to the nearest cell in the rasters.
// World coordinates: x east, y north. The sketch is drawn with y DOWN the page (P1 at the bottom, P2 to P6 clockwise), `flip` turns a sketch point into a world point, `rotK` turns a world point k sixths.
//
// Ground: the existing textures (Paving, Cobble, Gravel, Dirt, Clay, Rock, Cliff, Path, Loam, Sand). Landmarks (map-08 step 4, `LANDMARKS`, Tripo models): a train on each rail (`Locomotive`
// and three `FreightWagon`s), a `FactoryHall` in each yard and a free-standing `Smokestack` beside it (map-props-art 4.7). No placeholders are left.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { encodeFolder } from '../../../packages/mapkit/src';
import { DecorPlacer, HeroMap, dist, distPoly, distSeg, noise2, rngOf, smooth, unit, garrisonCivic, objectiveProblems, placeObjectives } from './kit';
import type { ObjectiveSite, PlacedObjective, Pt } from './kit';

export const SIZE = 6000;
export const MOUTHS_PER_BASE = 3;
export const FOLD = 6;
const CTR: Pt = [SIZE / 2, SIZE / 2];
const T = (type: string): string => `u2050.terrain.${type}`;
const P = (name: string): string => `u2050.prop.${name}`;
const rad = (d: number): number => (d * Math.PI) / 180;
const deg = (r: number): number => (r * 180) / Math.PI;
const r1 = (v: number): number => Math.round(v * 10) / 10;
const rp = (p: Pt): Pt => [r1(p[0]), r1(p[1])];
/** The smallest difference between two bearings, degrees. */
const angDiff = (a: number, b: number): number => Math.abs((((a - b) % 360) + 540) % 360 - 180);

// ───────────────────────────────────────────────────────────── the frame
/** A sketch point (y down the page) as a world point; the same function takes a world point back to the sketch. */
const flip = (p: Pt): Pt => [p[0], SIZE - p[1]];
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
/** A sketch point at bearing `phi` (degrees, y down) and distance `r` from the centre. */
const pcS = (phi: number, r: number): Pt => [CTR[0] + r * Math.cos(rad(phi)), CTR[1] + r * Math.sin(rad(phi))];

export const BASE_R = 2200;
export const BASE_S: Pt = pcS(90, BASE_R);
export const BASE: Pt = flip(BASE_S);
export const START_POSITIONS: Pt[] = [0, 1, 2, 3, 4, 5].map((k) => rotK(BASE, k));
/** A sketch point `d` from P1 at a sketch bearing. */
const lpS = (psi: number, d: number): Pt => [BASE_S[0] + d * Math.cos(rad(psi)), BASE_S[1] + d * Math.sin(rad(psi))];

export const BASE_H = 60;
/** The playing disc: beyond it the rim stands shut. */
export const R_DISC = 2930;
/** The roundhouse: a band of shut cells from RH_IN to RH_OUT round the centre, with a gate (RH_GAP degrees either side) on each base's bearing. */
const RH_IN = 370;
const RH_OUT = 430;
const RH_GAP = 10.5;
/** The rails: a bank of RAIL_HALF either side of each bisector ray, from RAIL_R0 out to the rim; each has its level crossing at CROSS_R (where the neighbours' chord crosses it). */
const RAIL_R0 = 400;
const RAIL_HALF = 40;
export const CROSS_R = BASE_R * Math.cos(rad(30));
export const CROSS_HALF = 75;
/**
 * The yard bays (O9c). Every bisector is a rail, and a structure beside a rail is nearer the base on its side, so the 12 structures stand on the bisector itself, each in a bay cut into the END of a
 * rail bank where it meets a level crossing: the base on either side walks across the crossing and turns into the bay, the same walk (the mirror about the bisector makes the two the same). A rail has
 * two crossings, the old one at CROSS_R (where the neighbours' chord crosses, the yard mouths' crossing) and a second, outer one at CROSS_OUT_R, so a rail is three banks: the spoke from the
 * roundhouse, a long middle bank and a short stub at the rim. Two bays per rail, the same on all six (the terrain is six-fold): `A`, the end of the spoke at the inner crossing, and `B`, the inner
 * end of the stub at the outer crossing. A bay is a recess in a block of bank (the bastion: a loading dock, wider than the 80 bank) that opens onto the crossing's gap; its structure stands
 * wholly inside the recess, so the gap stays open for its whole 150. The gap is only the crossing: the rails stay shut ground except at their crossings.
 * Even rails (0, 2, 4) carry the cannon in bay A and the solar tower in bay B; odd rails (1, 3, 5) the drone tower in A and the war factory in B. A base has an even rail on one side and an odd one
 * on the other, so each base has one of each type within the same walk of it, and the alternating 3 v 3 teams get all four types alike. The solar tower is in B because it must stand in the
 * outskirts (75% of the way to the edge: 2600 out on a diagonal rail), and the outer crossing is what lets it stand on the bisector there. The cannon stands in A, 115 from the inner crossing.
 * Its reach covers the direct crossing of its even rail (and the neighbours' flank mouths), so the ground route between those neighbours that stays outside every cannon's reach is the roundhouse
 * way through the plaza gates (Ironvale's free route, O9c); the odd rails' crossings are 1850 from the nearest cannon and stay free. The bay's throat keeps the crossing's width and the mouths
 * are 160 wide, so the route analyser reads the same crossing width for every neighbouring pair (no `choke-spread` warning).
 */
export interface Bay {
  name: 'A' | 'B';
  /** The bank's end that faces the crossing: along the rail from the centre. */
  face: number;
  /** +1: the bank runs outward from the face; -1: inward. */
  into: 1 | -1;
  /** The recess's half width and its depth from the face; the bastion's half width and depth. */
  rw: number; rd: number; bw: number; bd: number;
}
/** The clearance a structure keeps round its footprint inside a bay: a cell (10) and the 20 the pathfinder's slope looks across, and a little over. */
const BAY_MARGIN = 38;
/** The solid left round a recess. */
const BAY_WALL = 22;
function rulesHalf(id: string): readonly [number, number] {
  const rules = JSON.parse(readFileSync(fileURLToPath(new URL('../../../content/packs/u2050-rules/rules/objects.json', import.meta.url)), 'utf8')) as { entries: { id: string; geometry: { majorRadius: number; minorRadius: number } }[] };
  const g = rules.entries.find((o) => o.id === id)?.geometry;
  if (g === undefined) throw new Error(`${id} is not in the 2050 ruleset`);
  return [g.majorRadius, g.minorRadius];
}
/** The war factory's half extents (the rules'): its long axis lies along the rail. */
const FACTORY_HALF = rulesHalf('u2050.obj.WarFactory');
/** The second level crossing of each rail, near the rim (its gap is CROSS_HALF either side). */
export const CROSS_OUT_R = 2540;
/** How deep a structure's centre stands from the face of its bay. */
// The inner towers stand 3 units closer to the crossing than the initial swap, to cover the full 300 units of the key route.
export const BAY_DEPTH = { factory: Math.ceil(FACTORY_HALF[0]) + 4, cannon: 40, solar: 19, droneTower: 16 } as const;
const bay = (name: 'A' | 'B', face: number, into: 1 | -1, halfW: number, halfD: number, tc: number): Bay => ({ name, face, into, rw: halfW + BAY_MARGIN, rd: tc + halfD + BAY_MARGIN, bw: halfW + BAY_MARGIN + BAY_WALL, bd: tc + halfD + BAY_MARGIN + BAY_WALL });
const BAY_A = bay('A', CROSS_R - CROSS_HALF, -1, Math.ceil(FACTORY_HALF[1]), Math.ceil(FACTORY_HALF[0]), BAY_DEPTH.factory);
const BAY_B = bay('B', CROSS_OUT_R + CROSS_HALF, 1, Math.ceil(FACTORY_HALF[1]), Math.ceil(FACTORY_HALF[0]), BAY_DEPTH.factory);
export const BAYS: readonly Bay[] = [BAY_A, BAY_B];
// Keep the pre-swap footprint when generating dressing. Its placement checks consume seeded draws, so changing the footprint would reshuffle scenery across the map.
const DRESSING_BAY_B = bay('B', CROSS_OUT_R + CROSS_HALF, 1, 15, 15, 19);
const DRESSING_BAYS: readonly Bay[] = [BAY_A, DRESSING_BAY_B];
/** The depth of a point in a bay, from its face (negative on the crossing's side of it). */
const bayT = (b: Bay, along: number): number => b.into * (along - b.face);
/** How far the bay's throat keeps the crossing's width before the recess widens (the route between neighbours must keep the crossing's measured width, not the wider pocket's). */
const BAY_THROAT = 90;
/** Whether the point is in the bay's recess: inside its rounded rectangle, from the face back to `rd` (and a few units out into the gap, so no sliver is left at the face). The first `BAY_THROAT` keeps the crossing's width before the recess widens. */
function inRecess(b: Bay, along: number, ls: number): boolean {
  const t = bayT(b, along); const x = Math.abs(ls); const rc = 18;
  const rw = t < BAY_THROAT && b.rw > CROSS_HALF ? CROSS_HALF : b.rw;
  if (t > b.rd || x > rw || t < -4) return false;
  const cx = x - (rw - rc); const cy = t - (b.rd - rc);
  return !(cx > 0 && cy > 0 && cx * cx + cy * cy > rc * rc);
}
/** The bastion's signed distance (positive inside): a block `bw` either side of the rail and `bd` deep from the face. */
const bastionSD = (b: Bay, along: number, ls: number): number => (bayT(b, along) < 0 ? -Infinity : Math.min(b.bw - Math.abs(ls), b.bd - bayT(b, along)));
/** The factory-block ring round each base: a band of WALL_HALF either side of WALL_R, with a gap of WALL_GAP degrees (about 160 wide) at each mouth. */
export const WALL_R = 610;
const WALL_HALF = 26;
const WALL_GAP = 7.5;
/** The mouths of a base, sketch bearings from the base: toward the neighbour on each side (the chord bearings) and down toward the roundhouse. */
const MOUTH_REL = [210, 270, 330];
export const MOUTH_W = 2 * WALL_R * Math.sin(rad(WALL_GAP));
/** The sketch bearings of the six base lines (and so of the roundhouse gates). */
const BASE_BEARINGS = [0, 1, 2, 3, 4, 5].map((k) => 90 + 60 * k);

const H_RIM = BASE_H + 40;
const H_RAIL = BASE_H + 22;
const H_WALL = BASE_H + 12;
const H_HOUSE = BASE_H + 14;

// ───────────────────────────────────────────────────────────── the shut features (sketch frame; each is a signed distance, positive inside the shut ground)
const FLOOR = 0;
const RIM = 1;
const RAIL = 2;
const WALL = 3;
const HOUSE = 4;

/** Rail k: the bisector unit vector, and the bank's two ends (from the roundhouse to the rim). */
interface Rail { u: Pt; a: Pt; b: Pt }
const RAIL_U: Pt = [Math.cos(rad(120)), Math.sin(rad(120))];
const RAILS: Rail[] = [0, 1, 2, 3, 4, 5].map((k) => {
  const turnV = (v: Pt): Pt => [v[0] * Math.cos((k * Math.PI) / 3) - v[1] * Math.sin((k * Math.PI) / 3), v[0] * Math.sin((k * Math.PI) / 3) + v[1] * Math.cos((k * Math.PI) / 3)];
  const u = turnV(RAIL_U);
  return { u, a: [CTR[0] + u[0] * RAIL_R0, CTR[1] + u[1] * RAIL_R0], b: [CTR[0] + u[0] * R_DISC, CTR[1] + u[1] * R_DISC] };
});

// A gap (level crossing, mouth, gate) is open ground: its feature's distance is capped at -1, so the point is not shut but still counts as near the shut ground beside it.
function railSD(q: Pt, bays: readonly Bay[]): number {
  let best = -Infinity;
  for (let k = 0; k < RAILS.length; k++) {
    const r = RAILS[k] as Rail;
    const along = (q[0] - CTR[0]) * r.u[0] + (q[1] - CTR[1]) * r.u[1];
    const lat = distSeg(q, r.a, r.b);
    let v = RAIL_HALF - lat;
    const ls = (q[0] - CTR[0]) * -r.u[1] + (q[1] - CTR[1]) * r.u[0];
    for (const b of bays) v = Math.max(v, bastionSD(b, along, ls)); // the bastion round a bay: the bank is thickened where a structure stands
    if (Math.abs(along - CROSS_R) < CROSS_HALF || Math.abs(along - CROSS_OUT_R) < CROSS_HALF) v = Math.min(v, -1); // a level crossing: this bank is cut across the passage
    if (v > -1 && bays.some((b) => inRecess(b, along, ls))) v = -1; // a bay: the recess the structure stands in, open onto the crossing
    if (v > best) best = v;
  }
  return best;
}
function wallSD(q: Pt): number {
  let best = -Infinity;
  for (let k = 0; k < 6; k++) {
    const b = rotS(BASE_S, k);
    const a = deg(Math.atan2(q[1] - b[1], q[0] - b[0]));
    let v = WALL_HALF - Math.abs(dist(q, b) - WALL_R);
    if (MOUTH_REL.some((g) => angDiff(a, g + 60 * k) < WALL_GAP)) v = Math.min(v, -1); // a mouth of this base
    if (v > best) best = v;
  }
  return best;
}
function houseSD(q: Pt): number {
  const rr = dist(q, CTR);
  let v = Math.min(rr - RH_IN, RH_OUT - rr);
  const a = deg(Math.atan2(q[1] - CTR[1], q[0] - CTR[0]));
  if (v > 0 && BASE_BEARINGS.some((g) => angDiff(a, g) < RH_GAP)) v = -1; // a gate of the roundhouse
  return v;
}
const rimSD = (q: Pt): number => dist(q, CTR) - R_DISC;

/** Which shut feature a sketch point is in (the largest signed distance), or FLOOR with the largest distance still outside every feature (negative). */
function shutAt(q: Pt, bays: readonly Bay[]): { kind: number; sd: number } {
  const c: [number, number][] = [[RIM, rimSD(q)], [RAIL, railSD(q, bays)], [WALL, wallSD(q)], [HOUSE, houseSD(q)]];
  let best = c[0] as [number, number];
  for (const x of c) if (x[1] > best[1]) best = x;
  return best[1] > 0 ? { kind: best[0], sd: best[1] } : { kind: FLOOR, sd: best[1] };
}
/** The same at a world point. */
export const shutWorld = (p: Pt): { kind: number; sd: number } => shutAt(flip(p), BAYS);
const dressingShutWorld = (p: Pt): { kind: number; sd: number } => shutAt(flip(p), DRESSING_BAYS);
/** True where the ground is shut (forced impassable), at a world point. */
export const isShut = (p: Pt): boolean => shutWorld(p).kind !== FLOOR;

// ───────────────────────────────────────────────────────────── the places (sketch frame)
// the mouths of P1, in the world: toward P2, down the spoke to the roundhouse, toward P6
const MOUTH_S: Pt[] = MOUTH_REL.map((g) => [BASE_S[0] + WALL_R * Math.cos(rad(g)), BASE_S[1] + WALL_R * Math.sin(rad(g))]);
/** The centre of each of P1's mouths, in the world: toward P2, down the spoke to the roundhouse, toward P6. */
export const MOUTH_CENTRES: Pt[] = MOUTH_S.map(flip);
const MOUTHS_ALL: Pt[] = START_POSITIONS.flatMap((_, k) => MOUTH_CENTRES.map((c) => rotK(c, k)));
/** The level crossing of each rail (the neighbours' chord crosses it at CROSS_R on the bisector 120 degrees): the centre of the gap, in the world. */
export const CROSSING: Pt = flip(pcS(120, CROSS_R));
export const CROSSINGS: Pt[] = [0, 1, 2, 3, 4, 5].map((k) => rotK(CROSSING, k));
/** The outer level crossing of each rail (O9c), near the rim: the centre of the gap, in the world. */
export const CROSSING_OUT: Pt = flip(pcS(120, CROSS_OUT_R));
export const CROSSINGS_OUT: Pt[] = [0, 1, 2, 3, 4, 5].map((k) => rotK(CROSSING_OUT, k));
/** The two supply docks of P1's yard, behind the base, either side of its back. */
export const HOME_DOCKS: Pt[] = [flip(lpS(125, 400)), flip(lpS(55, 400))];
/** The shared docks: one on each rail's district side, between two bases and clear of the chord, and one on the plaza. */
export const YARD_DOCK: Pt = flip(pcS(120 - deg(Math.asin(120 / 1500)), 1500));
export const PLAZA_DOCK: Pt = flip(pcS(60, 230));
export const ROUNDHOUSE: Pt = CTR;
/** The six roundhouse gates (the middle of each gate, in the world): one on each base's bearing. */
export const ROUNDHOUSE_GATES: Pt[] = BASE_BEARINGS.map((g) => flip(pcS(g, (RH_IN + RH_OUT) / 2)));

// ───────────────────────────────────────────────────────────── the ground
/** The orbit mean of a value noise: smooth across the lines between sixths and the same in every sixth. */
const snoise = (seed: number, p: Pt, scale: number): number => { let t = 0; for (const q of orbit(p)) t += noise2(seed, q[0], q[1], scale); return t / FOLD; };
const dStartOf = (p: Pt): number => Math.min(...START_POSITIONS.map((s) => dist(p, s)));

function heightOf(p: Pt, kind: number): number {
  if (kind === RIM) return H_RIM + 1.5 * snoise(41, p, 120);
  if (kind === RAIL) return H_RAIL;
  if (kind === WALL) return H_WALL;
  if (kind === HOUSE) return H_HOUSE;
  // the yards and the plaza are flat; the open district rolls a little
  return BASE_H + 0.9 * snoise(11, p, 260) * smooth(260, 420, dStartOf(p));
}

// ───────────────────────────────────────────────────────────── the capturable structures (docs/plans/2050-objectives-build.md section 4)
// Three of each on a six-player map (solar.io: fairness first): a site is given once and placed at its two 120-degree images (`fold: 3`), so the three of a type stand 120 degrees apart. The sites are
// the 12 bays of the rails (`BAYS`): see there for why a bay on the bisector, at a level crossing, is the one place both neighbours of a rail walk the same distance. Rail 0 (and its images, rails 2
// and 4) carries the cannon in bay A and the solar tower in bay B; rail 1 (and 3, 5) the drone tower in A and the war factory in B. The band of the placement rules (22 to 60% of the start ring)
// is widened to the crossings (the inner one stands at 87% of the ring, the stub's bay at 120%); the outskirts rule for the solar tower is the stock one (75% of the way to the edge).
// Garrison buildings: the barns in the roundhouse plaza (330 from the centre, inside the band) are one orbit of six; a warehouse in the open ground of each district, between its base and the
// plaza and clear of the lane, is the second (`GARRISON_YARD`): two nearest each start, 12 in all.
const OBJECTIVE_FIELD = { sym: { fold: 3, image: (p: Pt, k: number): Pt => rotK(p, 2 * k) }, starts: START_POSITIONS, band: [0.22, 1.3] as const };
/** A rail's heading in the world (the direction from the roundhouse to the rim), for the war factory's long side. */
const railHeading = (k: number): number => { const u = (RAILS[k] as Rail).u; return Math.atan2(-u[1], u[0]); };
/** Where a structure stands: `depth` into the bay `b` of the sketch rail `k` (on the bisector), in the world. */
export const baySite = (k: number, b: Bay, depth: number): Pt => {
  const u = (RAILS[k] as Rail).u; const at = b.face + b.into * depth;
  return flip([CTR[0] + u[0] * at, CTR[1] + u[1] * at]);
};
const DRESSING_SITES: ObjectiveSite[] = [
  { role: 'cannon', at: baySite(0, BAY_A, BAY_DEPTH.cannon) },
  // Square the built solar hull to its rail so its corners stay in the recess.
  { role: 'solar', at: baySite(0, DRESSING_BAY_B, BAY_DEPTH.solar), angle: railHeading(0) },
  { role: 'factory', at: baySite(1, BAY_A, BAY_DEPTH.factory), angle: railHeading(1) },
  { role: 'droneTower', at: baySite(1, DRESSING_BAY_B, 19) },
];

/** Move the existing odd-rail objects in place, retaining their uid, angle and sim spawn order. Validate the final sites together on the new terrain. */
function swapOddRailBays(m: HeroMap, authored: readonly PlacedObjective[]): void {
  const moves = new Map<string, PlacedObjective>();
  const placed = authored.map((o, i) => {
    if (o.role !== 'factory' && o.role !== 'droneTower') return o;
    const rail = 1 + 2 * (i % OBJECTIVE_FIELD.sym.fold);
    const pos = rp(baySite(rail, o.role === 'factory' ? BAY_B : BAY_A, BAY_DEPTH[o.role]));
    const move = { ...o, pos };
    moves.set(o.uid, move);
    return move;
  });
  for (const o of moves.values()) {
    const bad = objectiveProblems(m, OBJECTIVE_FIELD, placed.filter((q) => q !== o), o.role, o.pos, o.angle);
    if (bad.length > 0) throw new Error(`objective ${o.role} at (${o.pos.join(', ')}): ${bad.join('; ')}`);
  }
  for (const o of m.objects) {
    const move = moves.get(o.uid);
    if (move !== undefined) o.pos = move.pos;
  }
}
/** Two garrison buildings per start: two whole six-fold orbits of civic props (the plaza barns and the district warehouses). */
const GARRISON_FIELD = { sym: { fold: FOLD, image: rotK }, starts: START_POSITIONS, perStart: 2 };
/** The district warehouse: a freight shed in the open ground between a base and the plaza, off the centre lane (sketch bearing and distance from the centre; its images are the other five districts). */
const GARRISON_YARD = { bearing: 104, r: 1050 };

// ───────────────────────────────────────────────────────────── the build
export function buildIronvale(): HeroMap {
  const m = new HeroMap({
    id: 'u2050.ironvale', title: 'Ironvale Yards', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.temperate', size: SIZE, border: 30, base: BASE_H, seed: 1208,
    description: 'A rail hub. A turntable roundhouse stands in the middle, and six rail lines run out from it between six factory districts. Each base sits in a yard walled by factory blocks, with three mouths: two through the rail crossings to its neighbours and one toward the roundhouse.',
    textures: [
      { type: T('Paving'), tilesAcross: 2 }, { type: T('Cobble'), tilesAcross: 4 }, { type: T('Gravel'), tilesAcross: 4 }, { type: T('Dirt'), tilesAcross: 4 }, { type: T('Clay'), tilesAcross: 4 },
      { type: T('Rock'), tilesAcross: 4 }, { type: T('Cliff'), tilesAcross: 4 }, { type: T('Path'), tilesAcross: 4 }, { type: T('Loam'), tilesAcross: 4 }, { type: T('Sand'), tilesAcross: 4 },
    ],
  });
  const rng = rngOf(77);

  // ── lay the original ground first so dressing gets its authored placement and uid sequence
  const kindS = new Uint8Array(m.sx * m.sy);
  const layGround = (field: typeof shutWorld): void => {
    m.forSamples((k, x, y) => { const s = field([x, y]); kindS[k] = s.kind; m.height[k] = heightOf([x, y], s.kind); });
    m.forCells((k, x, y) => { m.block[k] = field([x, y]).kind === FLOOR ? 0 : 1; });
  };
  layGround(dressingShutWorld);

  // ── roads: a gravel track bed on the top of each rail, from the roundhouse to the rim (road paint; the bank under it stays shut)
  // (a rail's track bed is in three pieces: it stops short of the back of each bay, where a structure stands on the line, and the crossings between the banks carry no bed)
  const railPoint = (k: number, along: number): Pt => {
    const { u } = RAILS[k]!;
    return rp(flip([CTR[0] + u[0] * along, CTR[1] + u[1] * along]));
  };
  const bedEnd = (b: Bay): number => b.face + b.into * (b.rd + 8);
  const outerTrackBeds = [];
  for (let k = 0; k < FOLD; k++) {
    const cuts = [RAIL_R0, bedEnd(BAY_A), CROSS_R + CROSS_HALF, CROSS_OUT_R - CROSS_HALF, bedEnd(DRESSING_BAY_B), R_DISC];
    for (let i = 0; i < cuts.length; i += 2) {
      const points = [railPoint(k, cuts[i]!), railPoint(k, cuts[i + 1]!)];
      m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type: 'u2050.road.Gravel', points, tight: false });
      if (i === 4) outerTrackBeds.push(points);
    }
  }
  // the neighbouring bases' road over the level crossing of each drone tower's rail (solar.io, 2026-12-14: the towers must stand by a road people drive): the chord between the two bases, 400 long, across
  // the crossing gap, so the tower in the bay beside it covers 310 of drawn road (the rail beds stop short of the crossing)
  for (let k = 1; k < FOLD; k += 2) {
    const { u } = RAILS[k]!;
    const across: Pt = [-u[1], u[0]];
    const mid: Pt = [CTR[0] + u[0] * CROSS_R, CTR[1] + u[1] * CROSS_R];
    const points = [-200, 200].map((d) => rp(flip([mid[0] + across[0] * d, mid[1] + across[1] * d])));
    m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type: 'u2050.road.Gravel', points, tight: false });
  }

  // ── supply: two in each yard, one on each district between two bases, one on the plaza
  for (const d of [...HOME_DOCKS, YARD_DOCK, PLAZA_DOCK]) for (let k = 0; k < FOLD; k++) { const q = rotK(d, k); m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: rp(q), z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(q, 50); }
  START_POSITIONS.forEach((s) => m.players.push({ start: s, team: null }));

  // ── the AI's lanes, far end first, for target 1 (P1); target t is the same lane turned t - 1 sixths. The centre lane comes in from the plaza through the roundhouse gate and the mouth on the
  // base's bearing; the flank and backdoor lanes cross the rails from the two neighbours, through their level crossings and the side mouths.
  const centreLane: Pt[] = [pcS(90, 300), pcS(90, 400), pcS(90, 900), pcS(90, 1500), lpS(270, 300)].map(flip);
  // (the lanes start 150 beyond each level crossing, toward the neighbour, so every waypoint stands on open ground)
  const flankLane: Pt[] = [lpS(210, 1250), lpS(210, 900), lpS(210, WALL_R), lpS(210, 420), lpS(210, 300)].map(flip);
  const backLane: Pt[] = [lpS(330, 1250), lpS(330, 900), lpS(330, WALL_R), lpS(330, 420), lpS(330, 300)].map(flip);
  for (let t = 0; t < FOLD; t++) for (const [role, ctrl] of [['center', centreLane], ['flank', flankLane], ['backdoor', backLane]] as [string, Pt[]][]) m.lanes.push({ role, target: t + 1, points: ctrl.map((q) => rp(rotK(q, t))) });

  // ── the capturable structures, registered before any prop or decor so those keep clear of them
  const authored = placeObjectives(m, OBJECTIVE_FIELD, DRESSING_SITES);
  dress(m, rng);
  addDecals(m);
  scenery(m);
  garrisonCivic(m, GARRISON_FIELD);

  // Apply the bay revision after dressing; only ground rasters, six track ends and six objective positions change.
  layGround(shutWorld);
  paintGround(m, kindS);
  outerTrackBeds.forEach((points, k) => { points[0] = railPoint(k, bedEnd(BAY_B)); });
  swapOddRailBays(m, authored);
  return m;
}

// ───────────────────────────────────────────────────────────── paint
const [S_PAVING, S_COBBLE, S_GRAVEL, S_DIRT, S_CLAY, S_ROCK, S_CLIFF, S_PATH, S_LOAM, S_SAND] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** Signed distance to the original rail bank, for dressing and the surrounding ballast verge. */
const dressingRailDist = (p: Pt): number => railSD(flip(p), DRESSING_BAYS);

/** How far a sketch point is inside the paving of a bay or a level crossing (negative outside every one): the recess and a margin of 10 round it, and the crossing's slab (the gap and 10 beyond it, 60 either side of the rail). */
function apronDepth(q: Pt): number {
  let best = -Infinity;
  for (let k = 0; k < RAILS.length; k++) {
    const r = RAILS[k] as Rail;
    const along = (q[0] - CTR[0]) * r.u[0] + (q[1] - CTR[1]) * r.u[1]; const ls = (q[0] - CTR[0]) * -r.u[1] + (q[1] - CTR[1]) * r.u[0];
    for (const b of BAYS) { const t = bayT(b, along); best = Math.max(best, Math.min(b.rw + 10 - Math.abs(ls), b.rd + 10 - t, t + 30)); }
    for (const x of [CROSS_R, CROSS_OUT_R]) best = Math.max(best, Math.min(CROSS_HALF + 10 - Math.abs(along - x), 60 - Math.abs(ls)));
  }
  return best;
}

function paintGround(m: HeroMap, kindS: Uint8Array): void {
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y];
    const kind = kindS[k] as number;
    if (kind === RIM) { m.paint[k] = snoise(21, p, 40) > 0.2 ? S_ROCK : S_CLIFF; return; }
    if (kind === RAIL) { m.paint[k] = S_ROCK; return; }
    if (kind === WALL) { m.paint[k] = snoise(22, p, 30) > 0.25 ? S_ROCK : S_CLIFF; return; }
    if (kind === HOUSE) { m.paint[k] = S_ROCK; return; }
    // the open ground: the yards and plaza are paving, the rail verges are ballast, the district is dirt, clay and patches of cobble
    const dStart = dStartOf(p);
    const q = flip(p);
    const dRoundhouse = dist(q, CTR);
    if (dStart < 250 + 25 * snoise(23, p, 60)) { m.paint[k] = S_PAVING; return; }
    if (dRoundhouse < RH_IN) { m.paint[k] = S_PAVING; return; }
    if (apronDepth(q) > 6 * snoise(29, p, 30)) { m.paint[k] = S_PAVING; return; } // a yard pad is paved, like the plaza
    // The widened bay changes the paving and the bank, not the surrounding ballast verge.
    if (dressingRailDist(p) > -70) { m.paint[k] = snoise(24, p, 40) > 0.2 ? S_GRAVEL : S_DIRT; return; }
    m.paint[k] = snoise(25, p, 120) > 0.25 ? S_COBBLE : snoise(26, p, 200) > 0.3 ? S_CLAY : snoise(27, p, 160) > 0.35 ? S_LOAM : S_DIRT;
    if (snoise(28, p, 90) > 0.45) m.paint[k] = S_SAND;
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

/** The swap points still waiting for a Tripo landmark model (map-08 step 4). All are built (map-props-art.md 4.6 and 4.7): the locomotive, the freight wagon, the factory hall (its own
 * chimney at a back corner) and the free-standing smokestack beside it. */
export const PLACEHOLDERS: { name: string; model: string; standIn: string }[] = [];
/** The landmark models in place, each a sextet (one per rail or per yard): the train on each rail (the locomotive leading out, three wagons behind it), the factory hall and the smokestack in each yard. */
export const LANDMARKS: { name: string; template: string; count: number }[] = [
  { name: 'locomotive', template: 'u2050.prop.Locomotive', count: 6 },
  { name: 'freight-wagon', template: 'u2050.prop.FreightWagon', count: 18 },
  { name: 'factory-hall', template: 'u2050.prop.FactoryHall', count: 6 },
  { name: 'smokestack', template: 'u2050.prop.Smokestack', count: 6 },
];
/** The train on each rail, along the bisector from the roundhouse (sketch distance of each car's centre; the lengths are the models' fitted lengths and a 2-unit coupling gap). */
export const TRAIN_LEN = { locomotive: 70, wagon: 46, gap: 2 };
const WAGON_AT = [500, 500 + TRAIN_LEN.wagon + TRAIN_LEN.gap, 500 + 2 * (TRAIN_LEN.wagon + TRAIN_LEN.gap)];
const LOCO_AT = (WAGON_AT[2] as number) + TRAIN_LEN.wagon / 2 + TRAIN_LEN.gap + TRAIN_LEN.locomotive / 2;

function dress(m: HeroMap, rng: () => number): void {
  const roadLines = m.roads.map((r) => r.points as Pt[]);
  const lanes = m.lanes.map((l) => l.points);
  m.keepClear('pad', (p, r) => START_POSITIONS.some((s) => dist(p, s) < 290 + r));
  m.keepClear('mouth', (p, r) => MOUTHS_ALL.some((c) => dist(p, c) < 95 + r) || [...CROSSINGS, ...CROSSINGS_OUT].some((c) => dist(p, c) < 110 + r));
  m.keepClear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 36 + r));
  m.keepClear('road', (p, r) => roadLines.some((rd) => distPoly(p, rd) < 19 + r));
  m.keepClear('dock', (p, r) => [...HOME_DOCKS, YARD_DOCK, PLAZA_DOCK].some((d) => orbit(d).some((q) => dist(p, q) < 56 + r)));
  m.keepClear('wall', (p, r) => dressingShutWorld(p).sd > -(14 + r));
  const skipTown = ['lane', 'road'];
  const back = (psi: number, d: number): Pt => flip(lpS(psi, d));

  // ── the factory ring: a factory block (a building) on every point of the ring round P1, skipping the three mouths; the six rings are the six images of it
  for (let psi = 0; psi < 360; psi += 11) {
    if (MOUTH_REL.some((g) => angDiff(psi, g) < 14)) continue;
    const c = lpS(psi, WALL_R - 4);
    const inBack = psi > 30 && psi < 150;
    hexPlace(m, P(inBack ? 'CivWarehouse' : 'CivBlock'), flip(c), headingOf(c, lpS(psi + 1, WALL_R - 4)), { r: inBack ? 30 : 20, rc: inBack ? 34 : 24, gap: 4, skip: ['wall', 'road'] });
  }

  // ── the yard: the factory hall at the back, its door (+Z) to the base and its chimney at a back corner, a water tower beside it, sheds either side, a rank of lorries by the mouths
  hexPlace(m, P('FactoryHall'), back(90, 470), headingOf(lpS(90, 470), BASE_S), { r: 46, rc: 34, gap: 4, skip: skipTown, name: 'factory-hall' });
  hexPlace(m, P('WaterTower'), back(118, 500), 0, { r: 16, rc: 12, gap: 6, skip: skipTown });
  // the yard's smokestack, free-standing on the other side of the hall from the water tower: the tallest thing in the district
  hexPlace(m, P('Smokestack'), back(62, 500), 0, { r: 18, rc: 14, gap: 6, skip: skipTown, name: 'smokestack' });
  hexPlace(m, P('Barn'), back(40, 360), 0.9, { r: 20, rc: 18, gap: 4, skip: skipTown });
  hexPlace(m, P('Barn'), back(140, 360), Math.PI - 0.9, { r: 20, rc: 18, gap: 4, skip: skipTown });
  hexPlace(m, P('CivShop'), back(90, 300), headingOf(lpS(90, 300), lpS(90, 310)), { r: 26, rc: 22, gap: 4, skip: skipTown });
  MOUTH_CENTRES.forEach((c, mi) => {
    const o = unit(BASE, c); const x: Pt = [-o[1], o[0]];
    for (const side of [-1, 1]) {
      const lat = MOUTH_W / 2 + 52; const at = (a: number, b: number): Pt => [c[0] + o[0] * a + x[0] * side * b, c[1] + o[1] * a + x[1] * side * b];
      hexPlace(m, P('CarWreck'), at(-60 - rng() * 40, lat - 40), rng() * 6.28, { r: 13, rc: 8, gap: 2, skip: ['lane', 'mouth'] });
      hexPlace(m, P('RockMedium'), at(rng() * 40, lat - 20), rng() * 6.28, { r: 12, rc: 8, gap: 2, blocking: false });
    }
  });

  // a chain-link fence arc behind the yard, between the factory hall and the docks
  for (let i = 0; i < 14; i++) {
    const psi = 36 + i * 7.7; const c = back(psi, 330);
    hexPlace(m, P('FenceSegment'), c, -rad(psi) - Math.PI / 2, { r: 21, rc: 6, gap: 0, solid: false, skip: ['pad'] });
  }

  // ── the roundhouse: a ring of sheds in the plaza against the band, between the gates. They stand inside the band (330), not on it, so infantry can walk into the six that become
  // garrison buildings (O9c; on the band their centres stood on shut cells and four of the six could not be entered)
  const ROUNDHOUSE_SHED_R = RH_IN - 40;
  for (const a of [46, 72]) hexPlace(m, P('Barn'), flip(pcS(a, ROUNDHOUSE_SHED_R)), headingOf(CTR, pcS(a, ROUNDHOUSE_SHED_R)), { r: 20, rc: 18, gap: 2, skip: ['wall', 'road'] });

  // ── the district warehouse: a freight shed on the open floor of each district, between its base and the plaza and off the centre lane, with its side to the roundhouse (the second garrison orbit)
  const yardAt = pcS(GARRISON_YARD.bearing, GARRISON_YARD.r);
  if (!hexPlace(m, P('CivWarehouse'), flip(yardAt), headingOf(yardAt, CTR), { r: 40, rc: 40, gap: 12 })) throw new Error('ironvale: the district warehouse does not stand');

  // the open floor: stones and a few boulders, sampled in the sixth between two bisectors (the other five are its images), clear of the yards, the rails and the crossings
  const cover = rngOf(63);
  for (let n = 0; n < 140; n++) {
    const a = 60 + cover() * 60; const r = Math.sqrt(cover()) * 2880;
    const p = flip(pcS(a, r));
    if (dressingShutWorld(p).sd > -60 || START_POSITIONS.some((st) => dist(p, st) < 330) || dressingRailDist(p) > -90) continue;
    const roll = cover();
    const t = roll < 0.6 ? { template: P('RockSmall'), r: 6, blocking: false } : roll < 0.9 ? { template: P('RockMedium'), r: 12, blocking: true } : { template: P('Boulder'), r: 20, blocking: true };
    hexPlace(m, t.template, p, cover() * 6.28, { r: t.r, gap: 10, blocking: t.blocking, skip: skipTown });
  }

  // ── the rails: a train on the track bed of each rail between the roundhouse and its first crossing, the locomotive leading out (its cab, +Z, away from the roundhouse) and three container
  // wagons behind it (not blocking the keep-clear tests: a train on a shut bank is scenery)
  const rail = (a: number): Pt => pcS(120, a);
  for (const a of WAGON_AT) hexPlace(m, P('FreightWagon'), flip(rail(a)), headingOf(rail(a - 10), rail(a + 10)), { r: 8, rc: 8, gap: 0, blocking: false, name: 'freight-wagon' });
  hexPlace(m, P('Locomotive'), flip(rail(LOCO_AT)), headingOf(rail(LOCO_AT - 10), rail(LOCO_AT + 10)), { r: 8, rc: 8, gap: 0, blocking: false, name: 'locomotive' });
}

// ───────────────────────────────────────────────────────────── decals (the fighting ground, in sextets)
function addDecals(m: HeroMap): void {
  const rg = rngOf(9052);
  const inMap = (p: Pt): boolean => p[0] > 12 && p[1] > 12 && p[0] < SIZE - 12 && p[1] < SIZE - 12;
  const flat = (p: Pt): boolean => { const h = m.heightAt(p[0], p[1]); return h > BASE_H - 1 && h < BASE_H + 3 && dressingShutWorld(p).sd < -8; };
  const stamp = (kind: string, p: Pt, size: number, angle = rg() * 6.28, alpha = 1): void => {
    if (!inMap(p) || !flat(p)) return;
    const grow = kind.startsWith('crater') ? 1.7 : kind === 'rubble-spill' ? 1.45 : kind === 'mud-apron' ? 1.9 : kind === 'worn-patch' ? 1.3 : 1;
    size *= grow; alpha = Math.min(1, alpha + 0.2);
    for (let k = 0; k < FOLD; k++) { const q = rotK(p, k); m.decals.push({ uid: `d${m.decals.length + 1}`, kind, pos: rp(q), angle: Math.round(turnAngle(angle, k) * 1000) / 1000, size: [r1(size), r1(size)], alpha }); }
  };
  const scatter = (c: Pt, rMin: number, rMax: number): Pt => { const a = rg() * 6.28; const d = rMin + rg() * (rMax - rMin); return [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d]; };
  const crater = (p: Pt): void => { const roll = rg(); stamp(roll < 0.2 ? 'crater-l' : roll < 0.55 ? 'crater-m' : 'crater-s', p, roll < 0.2 ? 44 : roll < 0.55 ? 28 : 17, rg() * 6.28, 0.6); };
  // the yard: worn ground, oil and rubble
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
  // the level crossings: oil on the track and craters on the approach
  for (const u of CROSSINGS) {
    for (let k = 0; k < 3; k++) stamp('oil-stain', scatter(u, 20, 90), 14 + rg() * 6);
    for (let k = 0; k < 2; k++) crater(scatter(u, 90, 160));
  }
  // the roundhouse: scorch round the plaza and craters in the gates
  for (let k = 0; k < 5; k++) stamp('worn-patch', scatter(CTR, 120, 300), 60 + rg() * 40, rg() * 6.28, 0.7);
  for (let k = 0; k < 6; k++) stamp('scorch-ring', scatter(CTR, 200, 420), 34 + rg() * 12, rg() * 6.28, 0.8);
  for (let k = 0; k < 4; k++) crater(scatter(CTR, 240, 380));
  // the districts: a few craters and oil stains either side of each rail
  for (let k = 0; k < 4; k++) stamp('oil-stain', scatter(YARD_DOCK, 10, 90), 14 + rg() * 6);
}

// ───────────────────────────────────────────────────────────── scenery (decor): clutter in the yards, posts along the rails, cliff rocks on the banks and the rim, scrub on the floors
const CLUTTER_SEED = 5522;
function scenery(m: HeroMap): void {
  const rng = rngOf(CLUTTER_SEED);
  const dp = new DecorPlacer(m, { minHeight: BASE_H - 4, turn: rotK, fold: FOLD, maxSlope: 3.2 });
  const lanes = m.lanes.map((l) => l.points);
  dp.clear('mouth', (p, r) => MOUTHS_ALL.some((c) => dist(p, c) < 95 + r));
  dp.clear('crossing', (p, r) => [...CROSSINGS, ...CROSSINGS_OUT].some((c) => dist(p, c) < 110 + r));
  dp.clear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 12 + r));
  dp.clear('yard', (p) => START_POSITIONS.some((s) => dist(p, s) < 215));
  const span = (a: number, b: number): number => a + (b - a) * rng();
  const around = (c: Pt, rMin: number, rMax: number): Pt => { const a = rng() * 6.28; const r = span(rMin, rMax); return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]; };

  // the yard: crates, pallets, barrels, propane tanks and tyres; concrete barriers along the inside of the factory ring
  for (let k = 0; k < 10; k++) { const c = around(BASE, 230, 420); for (let j = 0; j < 3; j++) dp.quad(j % 3 === 0 ? 'Crate' : 'Pallet', [c[0] + (j % 2) * 8, c[1] + Math.floor(j / 2) * 6], rng() * 0.6 + 0.4, { scale: 1.9 }); }
  for (let k = 0; k < 10; k++) dp.quad(rng() < 0.5 ? 'Barrel' : 'PropaneTank', around(BASE, 240, 440), rng() * 6.28);
  for (let k = 0; k < 4; k++) dp.quad('Tyre', around(BASE, 260, 420), rng() * 6.28);
  for (let psi = 20; psi < 340; psi += 19) { if (MOUTH_REL.some((g) => angDiff(psi, g) < 16)) continue; const c = lpS(psi, WALL_R - 44); dp.quad('ConcreteBarrier', flip(c), headingOf(c, lpS(psi + 1, WALL_R - 44)), { scale: 1 }); }
  // the roundhouse plaza: tyres and drums among the sheds
  for (let k = 0; k < 6; k++) dp.quad('Tyre', around(CTR, 120, 320), rng() * 6.28);
  // the rails: a utility pole every 150 along each rail, 62 either side of its centre (clear of the bank), and a box beside every other one
  for (let a = 520; a < R_DISC - 120; a += 150) {
    for (const l of [-62, 62]) {
      const c = flip([CTR[0] + RAIL_U[0] * a - RAIL_U[1] * l, CTR[1] + RAIL_U[1] * a + RAIL_U[0] * l]);
      if (dressingShutWorld(c).sd > -10) continue; // a bastion is wider than the bank: no pole on it
      dp.quad('UtilityPole', c, Math.atan2(RAIL_U[1], RAIL_U[0]) + Math.PI / 2);
      if (Math.round(a / 150) % 2 === 0) dp.quad('UtilityBox', [c[0] + 4, c[1] + 4], 0.3);
    }
  }
  // the banks: cliff rocks and scree at the foot of every shut face and on the rim, sampled in the sixth between two bisectors (the other five are its images)
  const rrng = rngOf(9032);
  for (let n = 0; n < 5200; n++) {
    const a = 60 + rrng() * 60; const r = Math.sqrt(rrng()) * (R_DISC + 40);
    const qS = pcS(a, r); const q = flip(qS);
    const sd = shutAt(qS, DRESSING_BAYS).sd;
    if (sd < -44 || sd > -4) continue;
    const roll = rrng();
    dp.quad(roll < 0.55 ? 'CliffRock' : roll < 0.8 ? 'Scree' : 'CliffSlab', q, rrng() * 6.28, { scale: Math.round((0.5 + 0.6 * rrng()) * 100) / 100, maxSlope: 60 });
  }
  // the district floors: crates, barrels, drums and wrecks of the yards, sampled as above, clear of the yards and the rails
  for (let n = 0; n < 2600; n++) {
    const a = 60 + rrng() * 60; const r = Math.sqrt(rrng()) * 2850;
    const qS = pcS(a, r); const q = flip(qS);
    const shut = shutAt(qS, DRESSING_BAYS);
    if (shut.kind !== FLOOR || shut.sd > -30 || dressingRailDist(q) < -70) continue;
    if (dist(q, CTR) < RH_IN + 140) continue;
    const roll = rrng();
    dp.quad(roll < 0.3 ? 'Crate' : roll < 0.55 ? 'Barrel' : roll < 0.7 ? 'TrashBags' : roll < 0.82 ? 'Tyre' : roll < 0.92 ? 'PropaneTank' : 'Pallet', q, rrng() * 6.28, { scale: 1.2 });
  }
  // the open floor: scrub and stones in clumps, away from the yards and the rails
  for (let n = 0; n < 2400; n++) {
    const a = 60 + rrng() * 60; const r = Math.sqrt(rrng()) * 2850;
    const qS = pcS(a, r); const q = flip(qS);
    const shut = shutAt(qS, DRESSING_BAYS);
    if (shut.kind !== FLOOR || shut.sd > -30 || dressingRailDist(q) < -90) continue;
    if (snoise(62, q, 150) < 0.15) continue;
    dp.quad(rrng() < 0.6 ? 'BushLow' : 'BushTall', q, rrng() * 6.28, { scale: Math.round((0.8 + 0.5 * rrng()) * 100) / 100 });
  }
}

// ───────────────────────────────────────────────────────────── output
export function writeIronvale(outDir: string): { objects: number; folder: string } {
  const m = buildIronvale();
  const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
  const files = encodeFolder(folder, { deflate: (b: Uint8Array) => new Uint8Array(deflateSync(b, { level: 9 })) });
  mkdirSync(outDir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(outDir, name), bytes);
  if (process.env['HERO_DEBUG'] !== undefined) console.log([...m.refused].map(([k, v]) => `${k} ${v}`).join('\n'));
  return { objects: m.objects.length, folder: outDir };
}

/** Where base 1's mouths are: the centre of each opening, its bearing from the base (world degrees), the clear width, the unit vectors pointing out of the pocket and across the opening, and the half length of a line that spans it. */
export function mouthGates(): { centre: Pt; bearing: number; clear: number; out: Pt; across: Pt; reach: number }[] {
  return MOUTH_CENTRES.map((c) => { const o = unit(BASE, c); return { centre: c, bearing: (Math.atan2(o[1], o[0]) * 180) / Math.PI, clear: MOUTH_W, out: o, across: [-o[1], o[0]] as Pt, reach: MOUTH_W / 2 + 24 }; });
}

/** The fixed camera spots (hero-maps.md step 3): where the screenshots are taken, so every revision is judged from the same places. */
const spot = (p: Pt): [number, number] => [Math.round(p[0]), Math.round(p[1])];
export const SPOTS = [
  { id: 'zoomed-out', at: [3000, 3000], zoom: 'max' },
  { id: 'p1-yard', at: spot(BASE), zoom: 560 },
  { id: 'p1-mouths', at: spot([BASE[0], BASE[1] + 250]), zoom: 1000 },
  { id: 'crossing', at: spot(CROSSING), zoom: 520 },
  { id: 'roundhouse', at: [3000, 3000], zoom: 760 },
  { id: 'rail-line', at: spot(flip(pcS(120, 700))), zoom: 560 },
  { id: 'yard-dock', at: spot(YARD_DOCK), zoom: 420 },
  { id: 'factory-ring', at: spot(flip(lpS(20, WALL_R + 40))), zoom: 520 },
] as const;
