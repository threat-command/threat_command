// Redcut Quarry, the sixth hero map and the fourth four-player one (docs/plans/hero-maps.md, map 06). Written to `content/maps/core/redcut/` by
//   npm run maps:hero -- redcut
// Four open-pit quarries, one base on the floor of each corner pit (P1 south-west, P2 north-west, P3 north-east, P4 south-east, clockwise), round a works yard in the middle of a 4,800 square map.
// The plateau between the pits is worked ground at one level; each pit is cut 30 units down from it in five terraces (a flat bench and a steep riser each), and the whole terraced wall, forced shut,
// is the base's pocket. Three haul ramps are cut through the wall: one toward each neighbour's pit (the roads between pits meet at a shared supply dock halfway) and one toward the works yard.
// The yard is flat gravel with a rock crusher, a belt conveyor and a site office compound in each quarter, and spoil heaps (forced shut) round it; more heaps stand between the pits and the yard.
//
// Every field is evaluated at a point and at its three quarter-turn images (`rotK`), so the map is four-fold symmetric (`c4`) by construction. World frame throughout: x east, y north, bearings
// counter-clockwise from east. P1's pit is the canonical one; its mouths are at 5, 45 and 85 degrees (east to P4, north-east to the yard, north to P2).
//
// Art: the rock crusher and the haul trucks are the Tripo landmarks RockCrusher and HaulTruck (map-props-art 4.5), the conveyor and the site offices the landmarks Conveyor and SiteOffice
// (map-props-art 4.7); the rest are existing props. No placeholders are left.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { encodeFolder } from '../../../packages/mapkit/src';
import { DecorPlacer, HeroMap, alongPoly, catmull, clamp, dist, distPoly, garrisonCivic, halfTurn, hyp, mix, noise2, moveArmedObjectives, placeObjectives, polyLength, rngOf, smooth, unit } from './kit';
import type { ObjectiveSite, ObjectiveSymmetry, Pt } from './kit';

export const SIZE = 4800;
export const MOUTHS_PER_BASE = 3;
const CTR: Pt = [SIZE / 2, SIZE / 2];
const T = (type: string): string => `u2050.terrain.${type}`;
const P = (name: string): string => `u2050.prop.${name}`;
const rad = (d: number): number => (d * Math.PI) / 180;
const r1 = (v: number): number => Math.round(v * 10) / 10;
const rp = (p: Pt): Pt => [r1(p[0]), r1(p[1])];

// ───────────────────────────────────────────────────────────── the frame
/** A point turned `k` quarter circles clockwise about the centre of the map (k = 0 is the point itself). */
export function rotK(p: Pt, k: number): Pt {
  let x = p[0]; let y = p[1];
  for (let i = 0; i < (((k % 4) + 4) % 4); i++) { const dx = x - CTR[0]; const dy = y - CTR[1]; x = CTR[0] + dy; y = CTR[1] - dx; }
  return [x, y];
}
export const orbit = (p: Pt): Pt[] => [p, rotK(p, 1), rotK(p, 2), rotK(p, 3)];
const turnAngle = (a: number, k: number): number => a - (k * Math.PI) / 2;
/** A point at bearing `deg` (counter-clockwise from east) and radius `r` about `o`. */
const pol = (o: Pt, deg: number, r: number): Pt => [o[0] + r * Math.cos(rad(deg)), o[1] + r * Math.sin(rad(deg))];
const swap = (p: Pt): Pt => [p[1], p[0]]; // the reflection in P1's diagonal

export const BASE: Pt = [800, 800];
export const START_POSITIONS: Pt[] = [0, 1, 2, 3].map((k) => rotK(BASE, k));
export const BASE_H = 60; // a pit floor; the worked plateau stands LIFT above it

// ───────────────────────────────────────────────────────────── the pit
const LIFT = 30;
const R_F = 470; // the floor: flat to here
const R_T = 730; // the rim: the terraced wall runs from R_F to R_T
const BENCHES = 5;
const HW = 94; // half width of the east and north haul ramps; the works-yard ramp is wider (HW_EXTRA), so the analyser reads all three near 150
export const MOUTH_DEG = [5, 45, 85];
const HW_EXTRA = [0, 28, 0];
const MOUTH_R = (R_F + R_T) / 2;
export const MOUTH_CENTRES: Pt[] = MOUTH_DEG.map((d) => pol(BASE, d, MOUTH_R));
const angDiff = (a: number, b: number): number => ((((a - b) % 360) + 540) % 360) - 180;
const terrace = (t: number): number => { const s = clamp(t, 0, 1) * BENCHES; const i = Math.min(BENCHES - 1, Math.floor(s)); return (i + smooth(0.6, 1, s - i)) / BENCHES; };

/** P1's pit at a canonical point: the radius, the distance across the nearest haul ramp's axis (the radius when no ramp is within a quarter turn), and the share (0 floor, 1 plateau) of the climb. */
function pitAt(q: Pt): { r: number; lat: number; t: number; prof: number } {
  const r = dist(q, BASE);
  let lat = r;
  if (r < R_T + 130) {
    const th = (Math.atan2(q[1] - BASE[1], q[0] - BASE[0]) * 180) / Math.PI;
    for (const d of MOUTH_DEG) { const a = Math.abs(angDiff(th, d)); if (a < 90) lat = Math.min(lat, r * Math.sin(rad(a)) - (HW_EXTRA[MOUTH_DEG.indexOf(d)] as number)); }
  }
  const t = clamp((r - R_F) / (R_T - R_F), 0, 1);
  if (r >= R_T + 1) return { r, lat, t: 1, prof: 1 };
  const wr = 1 - smooth(HW - 8, HW + 28, lat);
  return { r, lat, t, prof: mix(terrace(t), smooth(0, 1, t), wr) };
}
/** Whether a canonical point's cell is the pit wall (forced shut): the terraced annulus away from a ramp channel. */
const wallShut = (q: Pt): boolean => { const a = pitAt(q); return a.r > R_F - 6 && a.r < R_T + 6 && a.lat > HW; };
/** The ramp zone (the channel and its approach, foot to head): no blocking prop or decor stands in it. */
const inRamp = (q: Pt, m: number): boolean => { const a = pitAt(q); return a.r > R_F - 60 - m && a.r < R_T + 90 + m && a.lat < HW + 24 + m; };

// ── spoil heaps: forced-shut cones on the plateau (canonical points; each has its three images)
const HEAPS: { c: Pt; r: number }[] = [{ c: [1250, 2050], r: 85 }, { c: [2050, 1250], r: 85 }, { c: [2400, 3150], r: 95 }];
const HEAP_UP = 26;
const heapAt = (q: Pt): { h: number; shut: boolean } => { let h = 0; let s = false; for (const k of HEAPS) { const d = dist(q, k.c); h = Math.max(h, HEAP_UP * (1 - smooth(k.r * 0.4, k.r * 1.45, d))); if (d < k.r) s = true; } return { h, shut: s }; };

// ── the works yard
const YARD_R = 430; // a square of this half side, flat gravel
const inYard = (p: Pt, m = 0): boolean => Math.abs(p[0] - CTR[0]) < YARD_R + m && Math.abs(p[1] - CTR[1]) < YARD_R + m;

// ── supply: two docks in each pit (behind the base), one shared dock between each pair of neighbouring pits
export const HOME_DOCKS: Pt[] = [pol(BASE, 195, 420), pol(BASE, 255, 420)];
export const SHARED_DOCK: Pt = [2400, 1060];

// ── the roads (P1's quarter, world frame; the other quarters are the quarter turns)
const E_ROAD: Pt[] = [BASE, pol(BASE, 5, 300), pol(BASE, 5, R_T + 30), [1900, 850], [2400, 880]];
const N_ROAD: Pt[] = E_ROAD.map(swap);
const C_ROAD: Pt[] = [BASE, pol(BASE, 45, 300), pol(BASE, 45, R_T + 30), [1700, 1700], [2100, 2100], CTR];
const HAUL: Pt[][] = [E_ROAD, N_ROAD, C_ROAD];
const SPUR: Pt[] = [[2400, 880], [2400, 1020]]; // the shared dock's apron road

/** The terrain height at a world point: the swell of the ground, the terraced pits and the spoil heaps. */
function heightField(p: Pt): number {
  const imgs = orbit(p);
  const noise = (q: Pt): number => 1.1 * noise2(11, q[0], q[1], 240) + 0.5 * noise2(12, q[0], q[1], 85);
  const swell = imgs.map(noise).reduce((a, b) => a + b, 0) / 4;
  let prof = 1; let heap = 0;
  for (const q of imgs) { prof = Math.min(prof, pitAt(q).prof); heap = Math.max(heap, heapAt(q).h); }
  const dStart = Math.min(...START_POSITIONS.map((s) => dist(p, s)));
  const amp = mix(0.7 * smooth(180, 300, dStart), 1.2, prof);
  const flat = imgs.some((q) => inYard(q, 30)) ? 0 : 1;
  return BASE_H + LIFT * prof + swell * amp * flat + heap * prof;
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

// ───────────────────────────────────────────────────────────── the capturable structures (docs/plans/2050-objectives-build.md sections 3 and 4)
// Two of each, as a half-turn pair on a bisector between two neighbouring bases: a point on the west axis is as far from P1 as from P2, and its image on the east axis is as far from P3 and P4, so
// every start has the same nearest distance to each type (spread 0). Each axis has one open stretch, 900 to 1,180 from the centre, between the pit's dock and the spoil heap (the heap stands 750
// out), so the cannon takes the west and east axes and the drone tower and the war factory the north and south ones, a sector on from the cannon. The solar towers stand on the plain at the
// west and east edges. The four-fold group is the garrison picker's (two orbits of four civic buildings: two per start).
const OBJECTIVE_FIELD = { sym: halfTurn(SIZE), starts: START_POSITIONS };
const QUARTER: ObjectiveSymmetry = { fold: 4, image: rotK };
/** A site on the west axis `d` from the centre, turned `k` quarter circles (0 west, 1 north), facing the same way from the centre. */
const onAxis = (role: ObjectiveSite['role'], d: number, k: number): ObjectiveSite => ({ role, at: rotK([CTR[0] - d, CTR[1]], k), angle: turnAngle(0, k) });
const OBJECTIVE_SITES: ObjectiveSite[] = [onAxis('cannon', 1050, 0), onAxis('droneTower', 1150, 1), onAxis('factory', 940, 1), onAxis('solar', 2000, 0)];

// ───────────────────────────────────────────────────────────── the build
export function buildRedcut(): HeroMap {
  const m = new HeroMap({
    id: 'u2050.redcut', title: 'Redcut Quarry', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.temperate', size: SIZE, border: 30, base: BASE_H, seed: 1206,
    description: 'Four open-pit quarries round a central works yard, one base on the floor of each corner pit. Each pit is walled by terraced cliffs and left by three haul ramps: one toward each neighbouring pit, where the haul roads meet at a shared supply dock, and one up to the works yard with its crusher, conveyors and site offices.',
    textures: [
      { type: T('Clay'), tilesAcross: 4 }, { type: T('Rock'), tilesAcross: 4 }, { type: T('Gravel'), tilesAcross: 4 }, { type: T('Dirt'), tilesAcross: 4 },
      { type: T('Cliff'), tilesAcross: 4 }, { type: T('Path'), tilesAcross: 4 }, { type: T('Paving'), tilesAcross: 2 },
    ],
  });

  // ── ground: the height of every sample, then the cells forced shut (pit walls, spoil heaps)
  m.forSamples((k, x, y) => { m.height[k] = heightField([x, y]); });
  m.forCells((k, x, y) => { if (orbit([x, y]).some((q) => wallShut(q) || heapAt(q).shut)) m.block[k] = 1; });
  canon4(m.height, m.sx); canon4(m.block, m.sx - 1);

  // ── roads, each with its three turns: the haul roads (Gravel) out of each pit and the dock aprons
  const road = (pts: Pt[], steps = 8): void => {
    const a = catmull(pts, steps);
    for (let k = 0; k < 4; k++) m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type: 'u2050.road.Gravel', points: a.map((q) => rp(rotK(q, k))), tight: false });
  };
  for (const r of [...HAUL, SPUR]) road(r);

  // ── supply: two in each pit, one shared at the middle of each edge, every one off the roads
  for (const d of [...HOME_DOCKS, SHARED_DOCK]) for (let k = 0; k < 4; k++) { const q = rotK(d, k); m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: rp(q), z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(q, 50); }
  START_POSITIONS.forEach((s) => m.players.push({ start: s, team: null }));

  // ── the AI's lanes, far end first, for target 1 (P1); target t is the same lane turned t - 1 quarter circles. Centre: from the opposite pit through the yard; flank: from P4 along the east haul road
  // and its image; backdoor: from P2 along the north haul road and its image.
  const centreSeq = C_ROAD.slice(1);
  const centreLane = [...centreSeq.map((q) => rotK(q, 2)), ...centreSeq.slice(0, -1).reverse()];
  const flankLane = [...N_ROAD.slice(1).map((q) => rotK(q, 3)), ...E_ROAD.slice(1, -1).reverse()];
  const backLane = [...E_ROAD.slice(1).map((q) => rotK(q, 1)), ...N_ROAD.slice(1, -1).reverse()];
  for (let t = 0; t < 4; t++) for (const [role, ctrl] of [['center', centreLane], ['flank', flankLane], ['backdoor', backLane]] as [string, Pt[]][]) m.lanes.push({ role, target: t + 1, points: ctrl.map((q) => rp(rotK(q, t))) });

  // ── the capturable structures, registered before any prop or decor so those keep clear of them
  placeObjectives(m, OBJECTIVE_FIELD, OBJECTIVE_SITES);

  paintGround(m);
  dress(m);
  addDecals(m);
  canon4(m.paint, m.sx);
  scenery(m);
  garrisonCivic(m, { sym: QUARTER, starts: START_POSITIONS, perStart: 2 });
  // The shortest routes cross the outer cuts, beyond the old inland siting band.
  moveArmedObjectives(m, { ...OBJECTIVE_FIELD, band: [0.35, 0.82] }, [
    { role: 'cannon', at: [2375, 580] },
    { role: 'droneTower', at: [4030, 2400], angle: -1.571 }, // on the bisector between the two western bases, 110 off the ring road and 35 off the shortest route: the drones cover 370 of drawn road and 350 of the route
  ]);
  return m;
}

// ───────────────────────────────────────────────────────────── paint
const [S_CLAY, S_ROCK, S_GRAVEL, S_DIRT, S_CLIFF, S_PATH, S_PAVING] = [0, 1, 2, 3, 4, 5, 6];
const snoise = (seed: number, p: Pt, scale: number): number => { const v = orbit(p).map((q) => noise2(seed, q[0], q[1], scale)); return v.reduce((a, b) => a + b, 0) / 4; };
const DOCK_APRON = 95;
const nearSharedDock = (p: Pt, r: number): boolean => orbit(p).some((q) => dist(q, SHARED_DOCK) < r);
const OFFICE_AT: Pt = [CTR[0] + 330, CTR[1] + 120];

function paintGround(m: HeroMap): void {
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y];
    // the worked plateau: red clay and dirt, gravel where the trucks run, rock where the face shows
    const n = snoise(21, p, 210);
    m.paint[k] = n > 0.28 ? S_ROCK : snoise(22, p, 130) > 0.38 ? S_GRAVEL : n < -0.3 ? S_DIRT : S_CLAY;
    for (const q of orbit(p)) {
      const a = pitAt(q);
      if (a.r < R_T + 22) {
        if (a.r <= R_F) { // the pit floor: trodden earth round the base
          const dBase = a.r;
          m.paint[k] = dBase < 150 + 26 * noise2(8, x, y, 70) ? (snoise(14, p, 45) > 0.08 ? S_PATH : S_DIRT) : snoise(23, p, 90) > 0.25 ? S_GRAVEL : S_DIRT;
          if (dBase < 90 + 14 * noise2(10, x, y, 60)) m.paint[k] = S_DIRT;
        } else if (a.lat < HW + 6 && a.r < R_T + 4) m.paint[k] = S_GRAVEL; // the haul ramp
        else if (a.r < R_T + 4) { // the terraces: rock benches, cliff risers, a band of clay between
          const s = a.t * BENCHES; const f = s - Math.floor(s); const i = Math.floor(s);
          m.paint[k] = f > 0.62 ? S_CLIFF : i % 2 === 0 ? S_ROCK : (snoise(24, p, 60) > 0.1 ? S_CLAY : S_ROCK);
        } else m.paint[k] = snoise(25, p, 50) > 0 ? S_ROCK : S_CLAY; // a worn edge round the rim
      }
      if (heapAt(q).h > 3) m.paint[k] = snoise(26, p, 40) > 0.1 ? S_DIRT : S_ROCK;
    }
    if (orbit(p).some((q) => inYard(q))) m.paint[k] = snoise(27, p, 70) > 0.5 ? S_PAVING : S_GRAVEL;
    if (nearSharedDock(p, DOCK_APRON)) m.paint[k] = S_PAVING;
  });
}

/** Calls `fn` for every sample within the square of half side `r` about a point. */
function window(m: HeroMap, c: Pt, r: number, fn: (k: number, x: number, y: number) => void): void {
  const b = m.spec.border;
  const i0 = Math.max(0, Math.floor((c[0] - r) / 10) + b); const i1 = Math.min(m.sx - 1, Math.ceil((c[0] + r) / 10) + b);
  const j0 = Math.max(0, Math.floor((c[1] - r) / 10) + b); const j1 = Math.min(m.sy - 1, Math.ceil((c[1] + r) / 10) + b);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * m.sx + i, (i - b) * 10, (j - b) * 10);
}
/** Surfaces laid after the buildings: paving under the plant and the sheds, trodden earth round the cabins. */
function paintSurfaces(m: HeroMap): void {
  const aprons: [RegExp, number, number][] = [[/\.(PowerPlant)$/, 62, S_PAVING], [/\.(CivWarehouse|CivBlock|CivShop)$/, 38, S_PAVING], [/\.(CarTruck|CarWreck)$/, 18, S_DIRT]];
  for (const o of m.objects) {
    const rule = aprons.find((a) => a[0].test(o.template)); if (rule === undefined) continue;
    const c = o.pos as Pt; const [, r, surface] = rule;
    window(m, c, r + 8, (k, x, y) => { const v = m.paint[k] as number; if (v === S_CLIFF || v === S_ROCK && (m.height[k] as number) > BASE_H + LIFT + 3) return; if (dist([x, y], c) < r * (0.8 + 0.25 * noise2(33, x, y, 24))) m.paint[k] = surface; });
  }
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

/** The swap points for the Tripo landmark models (map-06 step 4): what stands there now and the model that replaces it. */
export const PLACEHOLDERS: { name: string; model: string; standIn: string }[] = [];
/** The named landmark models in place (map-props-art.md 4.7): a conveyor of three level sections from each crusher out to the spoil heap on its axis; the site offices, three round a gravel
 * lot in each quarter of the yard, one on each pit floor and one either side of each shared dock. */
export const LANDMARKS: { name: string; template: string; count: number }[] = [
  { name: 'conveyor', template: 'u2050.prop.Conveyor', count: 12 },
  { name: 'site-office', template: 'u2050.prop.SiteOffice', count: 24 },
];
/** A conveyor section's length along its belt (the Conveyor prop is 80 long; the sections run end to end). */
export const CONVEYOR_LEN = 80;

function dress(m: HeroMap): void {
  const roadLines = m.roads.map((r) => r.points as Pt[]);
  const lanes = m.lanes.map((l) => l.points);
  m.keepClear('pad', (p, r) => START_POSITIONS.some((s) => dist(p, s) < 290 + r));
  m.keepClear('wall', (p, r) => orbit(p).some((q) => { const a = pitAt(q); return a.r > R_F - 30 - r && a.r < R_T + 30 + r; }));
  m.keepClear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 40 + r));
  m.keepClear('road', (p, r) => roadLines.some((rd) => distPoly(p, rd) < 19 + r));
  m.keepClear('heap', (p, r) => orbit(p).some((q) => HEAPS.some((h) => dist(q, h.c) < h.r * 1.5 + r)));
  m.keepClear('dock', (p, r) => nearSharedDock(p, 70 + r) || HOME_DOCKS.some((d) => [0, 1, 2, 3].some((k) => dist(p, rotK(d, k)) < 60 + r)));

  // ── the works yard: a rock crusher on each axis, its screen deck and out-conveyor facing out along the conveyor to each stockpile, a site office compound in each quarter
  quadPlace(m, P('RockCrusher'), [CTR[0], CTR[1] + 230], Math.PI / 2, { r: 70, rc: 70, gap: 4 });
  // the conveyor: level sections end to end from the crusher's out-conveyor toward the heap, the belt's head end (+Z) outward
  for (let i = 0; i < 3; i++) quadPlace(m, P('Conveyor'), [CTR[0], CTR[1] + 320 + CONVEYOR_LEN * (i + 0.5)], Math.PI / 2, { r: CONVEYOR_LEN / 2, rc: 8, gap: 0, skip: ['heap'], name: 'conveyor' });
  // the site office compound: three stacked-cabin offices round the gravel lot, their doors (+Z) to it, and the machine shop
  for (const [dx, dy, ang] of [[0, -10, Math.PI / 2], [0, 72, -Math.PI / 2], [-66, 30, 0]] as [number, number, number][]) {
    quadPlace(m, P('SiteOffice'), [OFFICE_AT[0] + dx, OFFICE_AT[1] + dy], ang, { r: 24, rc: 22, gap: 4, name: 'site-office' });
  }
  quadPlace(m, P('CivShop'), [OFFICE_AT[0] + 62, OFFICE_AT[1] + 62], 0, { r: 28, rc: 22, gap: 4 });
  // the pit floors: an office and machine sheds behind each base, a haul truck in each bay beside a ramp foot (one between two ramps), nose up the ramp, clear of its width
  quadPlace(m, P('SiteOffice'), pol(BASE, 225, 380), Math.PI / 4, { r: 24, rc: 24, gap: 6, name: 'site-office' });
  for (const [i, d] of [160, 290, 305].entries()) quadPlace(m, P(i === 0 ? 'CivWarehouse' : 'CivBlock'), pol(BASE, d, 370), rad(d) + Math.PI / 2, { r: i === 0 ? 38 : 24, rc: i === 0 ? 38 : 24, gap: 6 });
  MOUTH_DEG.forEach((d, i) => {
    for (const side of [-1, 1]) {
      if (i > 0 && side === -1) continue; // neighbouring ramps share the bay between them: one truck there, not two
      const a = pol(BASE, d, R_F - 50); const o = unit(BASE, a); const x: Pt = [-o[1], o[0]]; const lat = HW + (HW_EXTRA[i] ?? 0) + 40;
      quadPlace(m, P('HaulTruck'), [a[0] + x[0] * side * lat, a[1] + x[1] * side * lat], rad(d), { r: 20, rc: 20, gap: 2, solid: false, skip: ['lane', 'wall', 'pad'] });
    }
  });
  for (const side of [-1, 1]) quadPlace(m, P('HaulTruck'), [SHARED_DOCK[0] + side * 130, SHARED_DOCK[1] + 32], Math.PI / 2, { r: 20, rc: 20, gap: 2, solid: false, skip: ['lane'] });
  // the safety fence round each rim, open 70 either side of every haul ramp (a blocking prop line, 40 a segment)
  for (let a = 0; a < 360; a += (40 / (R_T + 26)) * (180 / Math.PI)) {
    const q = pol(BASE, a, R_T + 26);
    if (pitAt(q).lat < HW + 70) continue;
    quadPlace(m, P('FenceSegment'), q, rad(a + 90), { r: 19, rc: 3, gap: 0, skip: ['wall'] });
  }
  // machine halls at the yard's edge and cabins beside each shared dock
  for (const [dx, dy, t] of [[-100, -380, 'CivWarehouse'], [-380, -100, 'CivWarehouse'], [-390, 175, 'CivBlock'], [-390, 245, 'CivBlock']] as [number, number, string][]) quadPlace(m, P(t), [CTR[0] + dx, CTR[1] + dy], 0, { r: t === 'CivWarehouse' ? 38 : 24, rc: t === 'CivWarehouse' ? 38 : 24, gap: 6 });
  for (const side of [-1, 1]) quadPlace(m, P('SiteOffice'), [SHARED_DOCK[0] + side * 190, SHARED_DOCK[1] + 40], -Math.PI / 2, { r: 24, rc: 24, gap: 6, name: 'site-office' });
  // wrecks and stones at the foot and the head of every ramp, where the fighting is
  const sh = rngOf(89);
  for (const d of MOUTH_DEG) for (const rr of [R_F - 50, R_T + 70]) for (const side of [-1, 1]) {
    const c = pol(BASE, d, rr); const o = unit(BASE, c); const x: Pt = [-o[1], o[0]]; const lat = HW + 50 + sh() * 30; const al = (sh() - 0.5) * 60;
    const at: Pt = [c[0] + x[0] * side * lat + o[0] * al, c[1] + x[1] * side * lat + o[1] * al];
    if (sh() < 0.5) quadPlace(m, P('CarWreck'), at, sh() * 6.28, { r: 13, rc: 8, gap: 2, skip: ['lane', 'wall'] });
    else quadPlace(m, P('RockMedium'), at, sh() * 6.28, { r: 12, rc: 8, gap: 2, blocking: false });
  }
  paintSurfaces(m);
}

// ───────────────────────────────────────────────────────────── decals (the fighting ground, in quads)
function addDecals(m: HeroMap): void {
  const rg = rngOf(9052);
  const inMap = (p: Pt): boolean => p[0] > 12 && p[1] > 12 && p[0] < SIZE - 12 && p[1] < SIZE - 12;
  const flat = (p: Pt): boolean => m.slopeAt(p[0], p[1]) < 1.2 && orbit(p).every((q) => { const a = pitAt(q); return a.r < R_F - 4 || a.r > R_T + 8 || a.lat < HW - 10; });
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
  // the ramps: ruts and worn ground at the foot and at the head, rubble and shell holes either side
  for (const d of MOUTH_DEG) for (const r of [R_F - 60, R_T + 90]) {
    const at = pol(BASE, d, r); const o = unit(BASE, at);
    stamp('worn-patch', at, 170, Math.atan2(o[1], o[0]), 0.9);
    for (let k = 0; k < 3; k++) stamp('rubble-spill', scatter(at, 10, 100), 22 + rg() * 12, rg() * 6.28, 0.9);
    for (let k = 0; k < 2; k++) crater(scatter(at, 20, 120));
  }
  // the works yard and the shared docks: oil, worn ground, soot, shell holes
  for (let k = 0; k < 10; k++) crater(scatter(CTR, 20, 400));
  for (let k = 0; k < 8; k++) stamp('rubble-spill', scatter(CTR, 20, 400), 24 + rg() * 12, rg() * 6.28, 0.9);
  for (let k = 0; k < 7; k++) stamp('worn-patch', scatter(CTR, 20, 380), 90 + rg() * 40, rg() * 6.28, 0.7);
  for (let k = 0; k < 8; k++) stamp('oil-stain', scatter(CTR, 20, 380), 14 + rg() * 8);
  for (let k = 0; k < 3; k++) stamp('scorch-ring', scatter(CTR, 100, 380), 34, rg() * 6.28, 0.8);
  for (let k = 0; k < 6; k++) stamp('oil-stain', scatter(SHARED_DOCK, 10, 90), 14 + rg() * 6);
  for (let k = 0; k < 3; k++) { stamp('worn-patch', scatter(SHARED_DOCK, 10, 90), 50 + rg() * 30, rg() * 6.28, 0.8); crater(scatter(SHARED_DOCK, 60, 200)); }
  // the open plateau between pits
  for (const c of [[1750, 1550], [1550, 1750], [1900, 960], [2900, 880]] as Pt[]) { for (let k = 0; k < 3; k++) crater(scatter(c, 20, 170)); stamp('worn-patch', c, 160, rg() * 6.28, 0.7); }
}

// ───────────────────────────────────────────────────────────── scenery (decor): cliff rock on every terrace, clutter in the yard and at the docks, scrub on the plateau
const CLUTTER_SEED = 4419;
function scenery(m: HeroMap): void {
  const rng = rngOf(CLUTTER_SEED);
  const dp = new DecorPlacer(m, { minHeight: BASE_H - 4, turn: rotK });
  const lanes = m.lanes.map((l) => l.points);
  dp.clear('ramp', (p, r) => orbit(p).some((q) => inRamp(q, r)));
  dp.clear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 12 + r));
  dp.clear('yard', (p) => START_POSITIONS.some((s) => dist(p, s) < 215));
  const span = (a: number, b: number): number => a + (b - a) * rng();
  const around = (c: Pt, rMin: number, rMax: number): Pt => { const a = rng() * 6.28; const r = span(rMin, rMax); return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]; };

  // the base: crates, barrels and a few tyres in the yard; power poles along the haul roads
  for (let k = 0; k < 10; k++) { const c = around(BASE, 230, 420); for (let j = 0; j < 3; j++) dp.quad(j % 3 === 0 ? 'Crate' : 'Pallet', [c[0] + (j % 2) * 8, c[1] + Math.floor(j / 2) * 6], rng() * 0.6 + 0.4, { scale: 1.9 }); }
  for (let k = 0; k < 10; k++) dp.quad(rng() < 0.5 ? 'Barrel' : 'PropaneTank', around(BASE, 240, 440), rng() * 6.28);
  for (let k = 0; k < 4; k++) dp.quad('Tyre', around(BASE, 260, 420), rng() * 6.28);
  for (const rd of m.roads.slice(0, 3)) for (let s = 140; s < polyLength(rd.points as Pt[]) - 60; s += 130) { const { p, t } = alongPoly(rd.points as Pt[], s); dp.quad('UtilityPole', [p[0] - t[1] * 26, p[1] + t[0] * 26], Math.atan2(t[1], t[0])); }
  // the works yard: pallets, crates, barrels and rubble on the gravel, barriers round the crushers; the site offices' lots; the shared docks' aprons
  for (let k = 0; k < 140; k++) { const at: Pt = [CTR[0] - 20 - rng() * (YARD_R - 30), CTR[1] - 20 - rng() * (YARD_R - 30)]; const roll = rng(); dp.quad(roll < 0.25 ? 'Pallet' : roll < 0.4 ? 'Crate' : roll < 0.52 ? 'Barrel' : roll < 0.62 ? 'Tyre' : roll < 0.75 ? 'RubbleHeap' : roll < 0.83 ? 'TrashBags' : roll < 0.9 ? 'PropaneTank' : 'ConcreteBarrier', at, rng() * 6.28); }
  for (let k = 0; k < 14; k++) dp.quad(rng() < 0.7 ? 'Pallet' : 'Crate', around(OFFICE_AT, 40, 110), rng() * 6.28);
  for (let k = 0; k < 10; k++) dp.quad(rng() < 0.5 ? 'Barrel' : 'Crate', around(SHARED_DOCK, 60, 110), rng() * 6.28);
  for (let k = 0; k < 4; k++) dp.quad('ConcreteBarrier', around(SHARED_DOCK, 80, 120), rng() * 6.28);

  // ── the cliff rock on every terrace: where a bench ends the rock begins (canonical samples in P1's wall; the quad places the other three)
  const rrng = rngOf(9031);
  const rspan = (a: number, b: number): number => a + (b - a) * rrng();
  for (let n = 0; n < 5200; n++) {
    const a = rspan(-10, 370); const r = rspan(R_F - 12, R_T + 22);
    const q = pol(BASE, a, r); const info = pitAt(q);
    if (info.lat < HW + 22) continue;
    const roll = rrng();
    dp.quad(roll < 0.5 ? 'CliffRock' : roll < 0.78 ? 'Scree' : 'CliffSlab', q, rspan(0, 6.28), { scale: Math.round(rspan(0.5, 1.15) * 100) / 100, maxSlope: 60 });
  }
  // the spoil heaps: scree and rock
  for (const h of HEAPS) for (let n = 0; n < 60; n++) { const q = around(h.c, 0, h.r * 1.6); dp.quad(rrng() < 0.6 ? 'Scree' : 'CliffRock', q, rspan(0, 6.28), { scale: Math.round(rspan(0.5, 1.1) * 100) / 100, maxSlope: 60 }); }
  // the plateau: scrub and stones in clumps; the pit floors: a few bushes at the foot of the wall
  for (let n = 0; n < 14000; n++) {
    const q: Pt = [rspan(14, SIZE / 2 + 20), rspan(14, SIZE / 2 + 20)];
    if (q[0] > SIZE / 2 || q[1] > SIZE / 2 || inYard(q, 20)) continue;
    const clump = snoise(61, q, 160);
    if (clump < -0.05 + rrng() * 0.5) continue;
    const roll = rrng();
    dp.quad(roll < 0.4 ? 'BushLow' : roll < 0.6 ? 'BushTall' : roll < 0.85 ? 'Scree' : 'CliffRock', q, rspan(0, 6.28), { scale: Math.round(rspan(0.7, 1.3) * 100) / 100, maxSlope: 60 });
  }
  if (process.env['HERO_DEBUG'] !== undefined) console.log(`decor ${m.decor.length}`, [...dp.refused].map(([k, v]) => `${k} ${v}`).join(', '));
}

// ───────────────────────────────────────────────────────────── output
export function writeRedcut(outDir: string): { objects: number; folder: string } {
  const m = buildRedcut();
  const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
  const files = encodeFolder(folder, { deflate: (b: Uint8Array) => new Uint8Array(deflateSync(b, { level: 9 })) });
  mkdirSync(outDir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(outDir, name), bytes);
  if (process.env['HERO_DEBUG'] !== undefined) console.log([...m.refused].map(([k, v]) => `${k} ${v}`).join('\n'));
  return { objects: m.objects.length, folder: outDir };
}

/** Where base 1's mouths are: the middle of each haul ramp, its bearing from the base (world degrees), the clear width, the unit vectors pointing out of the pocket and across it, and the half length of a line that spans it. */
export function mouthGates(): { centre: Pt; bearing: number; clear: number; out: Pt; across: Pt; reach: number }[] {
  return MOUTH_CENTRES.map((c) => { const o = unit(BASE, c); return { centre: c, bearing: (Math.atan2(o[1], o[0]) * 180) / Math.PI, clear: 2 * HW, out: o, across: [-o[1], o[0]] as Pt, reach: HW + 20 }; });
}
export const WORKS_YARD: Pt = CTR;
void hyp;

/** The fixed camera spots (hero-maps.md step 3): where the screenshots are taken, so every revision is judged from the same places. */
const spot = (p: Pt): [number, number] => [Math.round(p[0]), Math.round(p[1])];
export const SPOTS = [
  { id: 'zoomed-out', at: [2400, 2400], zoom: 'max' },
  { id: 'p1-pit', at: spot(BASE), zoom: 560 },
  { id: 'p1-ramps', at: spot(pol(BASE, 45, R_T)), zoom: 820 },
  { id: 'p1-terraces', at: spot(pol(BASE, 135, 600)), zoom: 520 },
  { id: 'east-ramp', at: spot(pol(BASE, 5, R_T)), zoom: 480 },
  { id: 'shared-dock', at: spot(SHARED_DOCK), zoom: 520 },
  { id: 'works-yard', at: CTR, zoom: 760 },
  { id: 'crusher', at: spot([CTR[0], CTR[1] + 230]), zoom: 460 },
  { id: 'site-office', at: spot(OFFICE_AT), zoom: 460 },
  { id: 'spoil-heap', at: spot(HEAPS[2]!.c), zoom: 520 },
] as const;
