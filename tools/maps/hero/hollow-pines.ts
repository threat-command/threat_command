// Hollow Pines, the second hero map (docs/plans/hero-maps.md, map 02). Written to `content/maps/core/hollow-pines/` by
//   npm run maps:hero -- hollow-pines
// The layout is concept A, "Mill Pond" (the concept review's layouts.py): a long lake fills the hollow, so the fight goes round it and never across it. Two log roads run round the lake's ends, each squeezed
// at its middle between the shore and Lookout Rock (a granite knob with a fire lookout). Each side's sawmill stands on one shore and its cabins on the other. Each base sits in a clearing walled by dense
// pines across the front and ridges on the flanks, with two mouths (the log roads), about 300 units of opening in all.
//
// The ground is dense pines, and dense pines are a wall: every cell that is not carved open (a base clearing, a log road, a yard, a lake shore) is forced impassable, so the walls are the terrain and the
// trees on them only dress it. The design is drawn in the concept's frame along the base axis: `a` runs from P1 to P2, `b` across it (toward the north-west corner), so the concept's numbers are used as
// they are. `W(a, b)` makes a world point. Every field is evaluated at a point and at its 180-degree image, so the map is point-symmetric by construction.
//
// Art: the landmarks (map-02 step 4) are the Sawmill and the FireLookout (Tripo models, map-props-art.md 4.4) with the kit's warehouse (the lumber shed) and cottages (the mill office and the cabins); the
// log stacks are pallets and crates as render-only decor. Each landmark object carries a name starting `landmark.` (`LANDMARKS` lists them).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { encodeFolder } from '../../../packages/mapkit/src';
import { DecorPlacer, HeroMap, alongPoly, catmull, dist, distPoly, distSeg, hyp, mix, noise2, pickTree, pointInPoly, polyLength, rngOf, ridgeAt, smooth, unit, garrisonCivic, halfTurn, OBJECTIVE_TEMPLATES, placeObjectives } from './kit';
import type { Pt, RidgeSpec, Tree } from './kit';

/** Openings in each base's wall: two log roads (solar.io's pick of concept A). */
export const MOUTHS_PER_BASE = 2;

const SIZE = 3200;
const R2 = Math.SQRT1_2;
const T = (type: string): string => `u2050.terrain.${type}`;
const P = (name: string): string => `u2050.prop.${name}`;
const deg = (d: number): number => (d * Math.PI) / 180;

// ───────────────────────────────────────────────────────────── the concept's frame
/** A world point from the concept's frame (a along the line from P1 to P2, b across it, toward the north-west corner). */
const W = (a: number, b: number): Pt => [SIZE / 2 + R2 * (a - b), SIZE / 2 + R2 * (a + b)];
/** The frame point of a world point. */
const F = (p: Pt): Pt => { const dx = p[0] - SIZE / 2; const dy = p[1] - SIZE / 2; return [R2 * (dx + dy), R2 * (dy - dx)]; };
const neg = (f: Pt): Pt => [-f[0], -f[1]];
const sym = (p: Pt): Pt => [SIZE - p[0], SIZE - p[1]];
const world = (fs: readonly Pt[]): Pt[] => fs.map((f) => W(f[0], f[1]));

// ───────────────────────────────────────────────────────────── layout
const BASE: Pt = [720, 720];
const STARTS: Pt[] = [BASE, sym(BASE)];
const P1F: Pt = F(BASE);
export const BASE_H = 60;
export const WATER_LEVEL = 57.5;
const BED = 44;

/** The two supply docks of base 1's pocket (its image holds base 2's): behind the base, a little more than the pad's radius out. */
const HOME_DOCK_AT = [[150, 330], [-150, 330]] as const;
/** The boat jetty on the lake, off the landing's shore (base 1's side; its image is on the far shore): a plank deck laid a little above the water and a short way out, root on the land. */
export const JETTY: readonly [Pt, Pt] = [[985, 1637], [1065, 1633]];
const JETTY_DECK = 59.1; // the water level 57.5 and a little over, so the decor stands on it
const JETTY_HALF = 7; // half the width of the deck; the ground falls away at 3 a unit beyond it
const RING_R = 600; // radius of the wall ring round a base (the pocket's wall)
const WALL_W = 150; // thickness of the wall: a forest band or a ridge footprint
const CLEAR = 175; // clear width of a mouth
const MOUTH_DEG = [46, -46];
const wobR = (t: number): number => 16 * Math.sin(deg(t) * 5 + 0.7) + 9 * Math.sin(deg(t) * 9 + 2);
const polarF = (d: number, r: number): Pt => [P1F[0] + r * Math.cos(deg(d)), P1F[1] + r * Math.sin(deg(d))];
const arcF = (a0: number, a1: number, step = 3): Pt[] => {
  const n = Math.max(2, Math.floor(Math.abs(a1 - a0) / step));
  return Array.from({ length: n + 1 }, (_, i) => { const t = mix(a0, a1, i / n); return polarF(t, RING_R + wobR(t)); });
};
const GAP = ((CLEAR + WALL_W) / 2 / RING_R) * (180 / Math.PI); // half the angle a mouth spans, so the opening between the two round wall ends is CLEAR wide
const [M_N, M_S] = MOUTH_DEG as [number, number];
/** The pocket's own supply docks, in world coordinates. */
export const HOME_DOCKS: Pt[] = HOME_DOCK_AT.map(([d, r]) => { const f = polarF(d, r); return W(f[0], f[1]); });
const FLANK_N = arcF(112, M_N + GAP); // ridge on the flank, pines across the front
const FRONT = arcF(M_N - GAP, M_S + GAP);
const FLANK_S = arcF(M_S - GAP, -112);
const WALL_ARCS: Pt[][] = [FLANK_N, FRONT, FLANK_S];
const FLANKS_W: Pt[][] = [FLANK_N, FLANK_S, FLANK_N.map(neg), FLANK_S.map(neg)].map(world);

// the two log roads, in the frame (P1's half; the shore road continues as the image of the other)
const NORTH: Pt[] = [polarF(46, 420), polarF(46, 560), polarF(46, 760), [-640, 760], [-430, 930], [-200, 1010], [0, 1020]];
const SOUTH: Pt[] = [polarF(-46, 420), polarF(-46, 560), polarF(-46, 760), [-660, -760], [-470, -930], [-220, -1010], [0, -1020]];
const MILL_ROAD: Pt[] = [[-640, -810], [-600, -770], [-570, -725]];
const CABIN_ROAD: Pt[] = [[-670, 790], [-660, 745], [-645, 705]];
const MILL: Pt = [-560, -600];
const LANDING: Pt = [-500, 560];
const MILL_R = 190;
const LANDING_R = 160;
const ROCK: Pt = [0, 1270];
const ROCK_R = 185;
const SPUR: Pt[] = [[0, 1740], [0, 1360]];
// the lake: P1's half in order, and its image
const LAKE_HALF: Pt[] = [[-40, 890], [-200, 820], [-300, 650], [-410, 470], [-390, 250], [-440, 30], [-390, -190], [-330, -360], [-450, -500], [-400, -680], [-240, -790], [-90, -870]];

function closedCatmull(pts: readonly Pt[], steps: number): Pt[] {
  const n = pts.length; const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [pts[(i + n - 1) % n], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]] as [Pt, Pt, Pt, Pt];
    for (let s = 0; s < steps; s++) {
      const t = s / steps; const t2 = t * t; const t3 = t2 * t;
      const f = (k: 0 | 1): number => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push([f(0), f(1)]);
    }
  }
  return out;
}
const LAKE: Pt[] = closedCatmull([...LAKE_HALF, ...LAKE_HALF.map(neg)], 10);
const LAKE_BOX = { a0: Math.min(...LAKE.map((p) => p[0])) - 140, a1: Math.max(...LAKE.map((p) => p[0])) + 140, b0: Math.min(...LAKE.map((p) => p[1])) - 140, b1: Math.max(...LAKE.map((p) => p[1])) + 140 };
function distLoop(p: Pt, loop: readonly Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < loop.length; i++) { const d = distSeg(p, loop[i] as Pt, loop[(i + 1) % loop.length] as Pt); if (d < best) best = d; }
  return best;
}
/** Signed distance to the lake shore in the frame: positive in the water. -999 well away from the lake (the field is only read near it). */
function lakeSD(f: Pt): number {
  if (f[0] < LAKE_BOX.a0 || f[0] > LAKE_BOX.a1 || f[1] < LAKE_BOX.b0 || f[1] > LAKE_BOX.b1) return -999;
  const d = distLoop(f, LAKE);
  return pointInPoly(f, LAKE) ? d : -d;
}

// the shore roads: each is one line from a base's mouth round the lake to the other base's mouth; the second is the image of the first
const SHORE_N: Pt[] = [...NORTH, ...SOUTH.slice(0, -1).reverse().map(neg)];
const NORTH_ROAD: Pt[] = catmull(world(SHORE_N), 8);
const SOUTH_ROAD: Pt[] = NORTH_ROAD.map(sym);

// ridges (kit RidgeSpec: capsule union of polylines)
const CREST = 20; const FACE = 55; const CAP = CREST + FACE;
const RIDGE: RidgeSpec = { segments: FLANKS_W.map((pts) => ({ pts, height: 46 })), crest: CREST, face: FACE };
const SPURS_W: Pt[][] = [world(SPUR), world(SPUR.map(neg))];
const RIDGE_SPUR: RidgeSpec = { segments: SPURS_W.map((pts) => ({ pts, height: 42 })), crest: 30, face: 65 };
const KNOBS_W: Pt[] = [W(ROCK[0], ROCK[1]), W(-ROCK[0], -ROCK[1])];
const RIDGE_KNOB: RidgeSpec = { segments: KNOBS_W.map((c) => ({ pts: [c, [c[0] + 0.01, c[1]] as Pt], height: 46 })), crest: 70, face: ROCK_R - 70 };

/** The centre of each of base 1's mouths, in the world. */
export const MOUTH_CENTRES: Pt[] = MOUTH_DEG.map((d) => { const f = polarF(d, RING_R + wobR(d)); return W(f[0], f[1]); });

// ───────────────────────────────────────────────────────────── the open ground and the walls
/** The open ground of P1's half at a frame point (carved out of the pines): positive inside. */
function openHalf(f: Pt): number {
  const dc = hyp(f[0] - P1F[0], f[1] - P1F[1]);
  const th = Math.atan2(f[1] - P1F[1], f[0] - P1F[0]);
  const clearing = 540 + 14 * Math.sin(3 * th + 0.3) - dc;
  const lanes = 150 - Math.min(distPoly(f, NORTH), distPoly(f, SOUTH));
  const dm = hyp(f[0] - MILL[0], f[1] - MILL[1]); const mth = Math.atan2(f[1] - MILL[1], f[0] - MILL[0]);
  const dl = hyp(f[0] - LANDING[0], f[1] - LANDING[1]); const lth = Math.atan2(f[1] - LANDING[1], f[0] - LANDING[0]);
  const yards = Math.max(MILL_R + 12 * Math.sin(3 * mth + 0.4) - dm, LANDING_R + 10 * Math.sin(3 * lth + 1.1) - dl);
  const spurs = 55 - Math.min(distPoly(f, MILL_ROAD), distPoly(f, CABIN_ROAD));
  return Math.max(clearing, lanes, yards, spurs);
}
/** Open ground at a world point (positive inside), the lake and its shore included, images included. */
const openAt = (p: Pt): number => { const f = F(p); const g = neg(f); return Math.max(openHalf(f), openHalf(g), Math.max(lakeSD(f), lakeSD(g)) + 70); };
/** Footprint of the walls (round ends at every mouth) and of Lookout Rock's knob and spur: positive inside. */
function wallHalf(f: Pt): number {
  let wall = -Infinity; for (const a of WALL_ARCS) wall = Math.max(wall, WALL_W / 2 - distPoly(f, a));
  const knob = ROCK_R - hyp(f[0] - ROCK[0], f[1] - ROCK[1]);
  const spur = 95 - distSeg(f, SPUR[0] as Pt, SPUR[1] as Pt);
  return Math.max(wall, knob, spur);
}
const wallAt = (p: Pt): number => { const f = F(p); return Math.max(wallHalf(f), wallHalf(neg(f))); };
/** True where a ground unit may never stand (and the pines stand): everything not carved open, and the wall footprints. */
export const isForest = (p: Pt): boolean => openAt(p) <= 0 || wallAt(p) > 0;

// ───────────────────────────────────────────────────────────── the build
// The original half-turn sites also reserve the yards used by the dressing. The walkable ring around the lake needs a wider band (35% to 95% of the start ring), and the solar towers stand
// on the north and south shores about 70% of the way to the edge rather than the plan's 75%.
const OBJECTIVE_FIELD = { sym: halfTurn(SIZE), starts: STARTS, band: [0.35, 0.95] as const, outskirts: 0.68 };
const OBJECTIVE_SITES: { role: 'cannon' | 'droneTower' | 'factory' | 'solar'; at: Pt }[] = [
  { role: 'cannon', at: [560, 1760] },
  { role: 'factory', at: [760, 1710] },
  { role: 'droneTower', at: [1200, 2660] },
  { role: 'solar', at: [1440, 2700] },
];
// Asymmetric armed sites cover the key shore route without closing the cannon-free detour.
const ARMED_SITES: Record<'cannon' | 'droneTower', readonly Pt[]> = {
  cannon: [[2465, 945], [2255, 700]],
  droneTower: [[1395, 775], [2545, 1825]],
};

export function buildHollowPines(): HeroMap {
  const m = new HeroMap({
    id: 'u2050.hollow-pines', title: 'Hollow Pines', author: 'Threat Command', game: 'u2050', palette: 'u2050', biome: 'u2050.temperate', size: SIZE, border: 30, base: BASE_H, seed: 1202,
    description: 'A long lake fills a pine hollow, so the fight goes round it. Two log roads run round the lake, each squeezed between the shore and Lookout Rock; each base sits in a clearing walled by pines and ridges with two ways out.',
    textures: [
      { type: T('Meadow'), tilesAcross: 4 }, { type: T('MossyGrass'), tilesAcross: 4 }, { type: T('Loam'), tilesAcross: 4 }, { type: T('Dirt'), tilesAcross: 4 }, { type: T('Path'), tilesAcross: 4 },
      { type: T('Gravel'), tilesAcross: 4 }, { type: T('Sand'), tilesAcross: 4 }, { type: T('Rock'), tilesAcross: 4 }, { type: T('Cliff'), tilesAcross: 4 }, { type: T('Clay'), tilesAcross: 4 },
    ],
  });
  const rng = rngOf(21);

  // ── ground
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y]; const q = sym(p);
    const smoothPart = (pp: Pt): number => {
      let h = BASE_H + 1.1 * noise2(11, pp[0], pp[1], 240) + 0.5 * noise2(12, pp[0], pp[1], 85);
      for (const s of STARTS) h = BASE_H + (h - BASE_H) * smooth(180, 300, dist(pp, s));
      return h;
    };
    let h = (smoothPart(p) + smoothPart(q)) / 2;
    // rolling forest floor: a little relief where the pines stand, none in the open ground
    const rolling = (pp: Pt): number => 2.4 * noise2(31, pp[0], pp[1], 150) * (1 - smooth(-20, 60, openAt(pp)));
    h += (rolling(p) + rolling(q)) / 2;
    // the hollow: the pine-covered ground rises away from the open ground, so what is walled looks like wooded hills and not a meadow nobody may enter
    const rise = 38 * smooth(0, 240, -openAt(p));
    h += Math.max(rise, ridgeAt(RIDGE, p).h, ridgeAt(RIDGE, q).h, ridgeAt(RIDGE_SPUR, p).h, ridgeAt(RIDGE_SPUR, q).h, ridgeAt(RIDGE_KNOB, p).h, ridgeAt(RIDGE_KNOB, q).h, 0);
    // the lake basin: the shore is where the ground drops through the water level
    const fp = F(p); const sd = Math.max(lakeSD(fp), lakeSD(neg(fp)));
    if (sd > -60) h = Math.min(h, mix(BASE_H, BED, smooth(-10, 70, sd)));
    const dj = Math.min(distSeg(p, JETTY[0], JETTY[1]), distSeg(q, JETTY[0], JETTY[1]));
    m.height[k] = dj < JETTY_HALF + 12 ? Math.max(h, JETTY_DECK - Math.max(0, dj - JETTY_HALF) * 3) : h;
  });
  // every cell that is not open ground is forced impassable: the pines are a wall, and so are the ridges and Lookout Rock
  m.forCells((k, x, y) => { if (isForest([x, y])) m.block[k] = 1; });
  m.traceWater(WATER_LEVEL, null);

  // ── roads: log roads (gravel), each from one base's mouth round the lake to the other's, and a short spur to each yard
  const r1 = (p: Pt): Pt => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
  const addRoad = (pts: Pt[]): void => { m.roads.push({ uid: `r${String(m.roads.length + 1).padStart(3, '0')}`, type: 'u2050.road.Gravel', points: pts.map(r1), tight: false }); };
  addRoad(NORTH_ROAD);
  addRoad(SOUTH_ROAD);
  for (const spur of [MILL_ROAD, CABIN_ROAD]) { const a = catmull(world(spur), 6); addRoad(a); addRoad(a.map(sym)); }

  // ── supply: a dock at each yard and one on each shore road's approach to Lookout Rock, every one on open ground
  // and two inside each pocket, at the back of the clearing (away from both mouths), where the harvesters work under the base's own guns (hero-maps.md section 1)
  const docks: Pt[] = [...([[-440, -800], [-625, 495], [-290, 900]] as Pt[]).map((f) => W(f[0], f[1])), ...HOME_DOCKS];
  [...docks, ...docks.map(sym)].forEach((p) => { m.objects.push({ uid: m.uid('d'), template: 'u2050.SupplyDock', pos: r1(p), z: 0, angle: 0, owner: 'neutral', name: null }); m.reserve(p, 50); });
  STARTS.forEach((s) => m.players.push({ start: s, team: null }));

  // ── the AI's lanes, far end first: the enemy comes round the lake's far end and down the log road into this base's mouth
  const laneN = world([...SOUTH.slice(1, -1).map(neg), neg(SOUTH[SOUTH.length - 1] as Pt), ...NORTH.slice(1, -1).reverse(), polarF(M_N, 300)]);
  const laneS = world([...NORTH.slice(1, -1).map(neg), neg(NORTH[NORTH.length - 1] as Pt), ...SOUTH.slice(1, -1).reverse(), polarF(M_S, 300)]);
  const laneOf = (role: string, ctrl: Pt[]): void => { m.lanes.push({ role, target: 1, points: ctrl }); m.lanes.push({ role, target: 2, points: ctrl.map(sym) }); };
  laneOf('center', laneN); // the AI names three roles; with two roads, the centre takes the north road and the flank also does, the backdoor the south
  laneOf('flank', laneN);
  laneOf('backdoor', laneS);

  // ── reserve the original objective yards before placing props and decor (docs/plans/2050-objectives-build.md section 4).
  placeObjectives(m, OBJECTIVE_FIELD, OBJECTIVE_SITES);
  paintGround(m);
  dress(m, rng);
  addDecals(m);
  paintSurfaces(m);
  paintJetty(m);
  mirrorPaint(m);
  scenery(m);
  garrisonCivic(m, { ...OBJECTIVE_FIELD, perStart: 2 });
  // Move only the armed structures after dressing; keep the terrain, scenery and garrisons as authored.
  for (const role of ['cannon', 'droneTower'] as const) {
    const objects = m.objects.filter((o) => o.template === OBJECTIVE_TEMPLATES[role]);
    const sites = ARMED_SITES[role];
    if (objects.length !== sites.length) throw new Error(`${role}: expected ${sites.length} sites in Hollow Pines`);
    objects.forEach((o, i) => { o.pos = sites[i]!; o.angle = 0; });
  }
  return m;
}

// ───────────────────────────────────────────────────────────── paint
const [S_MEADOW, S_MOSS, S_LOAM, S_DIRT, S_PATH, S_GRAVEL, S_SAND, S_ROCK, S_CLIFF, S_CLAY] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
/** Noise that is the same at a point and at its 180-degree image. */
const snoise = (seed: number, p: Pt, scale: number): number => (noise2(seed, p[0], p[1], scale) + noise2(seed, SIZE - p[0], SIZE - p[1], scale)) / 2;

function paintGround(m: HeroMap): void {
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y]; const f = F(p);
    // forest floor: dark loam under the pines, moss in patches; meadow in the open, with moss
    if (isForest(p)) m.paint[k] = snoise(21, p, 120) > 0.45 ? S_MOSS : S_LOAM;
    else m.paint[k] = snoise(22, p, 200) > 0.2 ? S_MOSS : S_MEADOW;
    const dBase = Math.min(...STARTS.map((s) => dist(p, s)));
    const edge = 150 + 26 * noise2(8, x, y, 70);
    if (dBase < edge) m.paint[k] = snoise(14, p, 45) > 0.08 ? S_PATH : S_DIRT;
    if (dBase < 100 + 14 * noise2(10, x, y, 60)) m.paint[k] = S_DIRT;
    if (dBase < 78 + 12 * noise2(9, x, y, 50)) m.paint[k] = snoise(15, p, 38) > -0.12 ? (snoise(16, p, 30) > 0.2 ? S_GRAVEL : S_PATH) : S_DIRT;
    // the sawmill yard: packed clay with worn dirt; the cabin landing: trodden earth
    const mill = Math.max(MILL_R - hyp(f[0] - MILL[0], f[1] - MILL[1]), MILL_R - hyp(f[0] + MILL[0], f[1] + MILL[1]));
    const land = Math.max(LANDING_R - hyp(f[0] - LANDING[0], f[1] - LANDING[1]), LANDING_R - hyp(f[0] + LANDING[0], f[1] + LANDING[1]));
    if (mill > 8 && dBase > 200) m.paint[k] = snoise(23, p, 40) > 0.1 ? S_DIRT : S_CLAY;
    else if (land > 12 && dBase > 200) m.paint[k] = snoise(24, p, 36) > -0.1 ? S_PATH : S_DIRT;
    // the beach: sand where the ground is wet or just above the water
    const h = m.height[k] as number;
    const sd = Math.max(lakeSD(f), lakeSD(neg(f)));
    if (sd > -34 && h < WATER_LEVEL + 2.2) m.paint[k] = S_SAND;
    // the ridges and Lookout Rock: dark rock face, pale lip, moss on the flat top
    for (const [spec, cap, crest] of [[RIDGE, CAP, CREST], [RIDGE_SPUR, 95, 30], [RIDGE_KNOB, ROCK_R, 70]] as [RidgeSpec, number, number][]) {
      const r = Math.min(ridgeAt(spec, p).d, ridgeAt(spec, sym(p)).d);
      if (r <= cap + 4) m.paint[k] = snoise(5, p, 60) > 0.15 ? S_CLIFF : S_ROCK;
      else if (r <= cap + 16 && snoise(6, p, 40) > -0.1) m.paint[k] = S_ROCK;
      if (r <= crest + 7) m.paint[k] = S_ROCK;
      if (r <= crest - 4 && spec === RIDGE) m.paint[k] = S_MOSS;
    }
  });
}

/** Makes the paint point-symmetric exactly: the image of each sample in the first half takes that sample's surface. */
function mirrorPaint(m: HeroMap): void {
  const n = m.paint.length;
  for (let k = 0; k < Math.floor(n / 2); k++) m.paint[n - 1 - k] = m.paint[k] as number;
}

/** Surfaces laid after the dressing: a trodden verge along the log roads, gravel and path aprons under the sawmill and the cabins. */
function paintSurfaces(m: HeroMap): void {
  const lines = m.roads.map((r) => r.points as Pt[]);
  const soft = (v: number): boolean => v === S_MEADOW || v === S_MOSS || v === S_DIRT;
  m.forSamples((k, x, y) => {
    const p: Pt = [x, y];
    if (isForest(p) || !soft(m.paint[k] as number) || (m.height[k] as number) < WATER_LEVEL + 1.8) return;
    let d = Infinity; for (const l of lines) { const dd = distPoly(p, l); if (dd < d) d = dd; if (d < 6) break; }
    if (d > 14 && d < 25 + 8 * snoise(31, p, 28)) m.paint[k] = S_PATH;
  });
  const aprons: [RegExp, number, number][] = [[/\.(CivWarehouse|CivBlock)$/, 40, S_GRAVEL], [/\.(CivCottage|Farmhouse)$/, 28, S_PATH], [/\.(CarTruck)$/, 20, S_DIRT]];
  for (const o of m.objects) {
    const rule = aprons.find((a) => a[0].test(o.template)); if (rule === undefined) continue;
    const [cx, cy] = o.pos as Pt; const [, r, surface] = rule;
    m.forSamples((k, x, y) => {
      if (Math.abs(x - cx) > r + 8 || Math.abs(y - cy) > r + 8) return;
      if ((m.height[k] as number) < WATER_LEVEL + 1.8 || m.paint[k] === S_SAND || m.paint[k] === S_ROCK || m.paint[k] === S_CLIFF) return;
      if (dist([x, y], [cx, cy]) < r * (0.8 + 0.25 * snoise(33, [x, y], 24))) m.paint[k] = surface;
    });
  }
}

/** The deck of the jetty is worn plank-brown path. */
function paintJetty(m: HeroMap): void {
  m.forSamples((k, x, y) => { const p: Pt = [x, y]; if (Math.min(distSeg(p, JETTY[0], JETTY[1]), distSeg(sym(p), JETTY[0], JETTY[1])) < JETTY_HALF + 1.5) m.paint[k] = S_PATH; });
}

// ───────────────────────────────────────────────────────────── dressing
/** A prop and its 180-degree image (turned half a circle): both or neither. Returns whether the pair stood. */
function pairPlace(m: HeroMap, template: string, p0: Pt, angle: number, o: { r: number; rc?: number; gap?: number; skip?: string[]; blocking?: boolean; name?: string }): boolean {
  const p: Pt = [Math.round(p0[0] * 10) / 10, Math.round(p0[1] * 10) / 10];
  const n = m.objects.length;
  const opts = { r: o.r, ...(o.rc === undefined ? {} : { rc: o.rc }), ...(o.gap === undefined ? {} : { gap: o.gap }), ...(o.skip === undefined ? {} : { skip: o.skip }), ...(o.blocking === undefined ? {} : { blocking: o.blocking }) };
  if (!m.place(template, p, { ...opts, angle })) return false;
  if (!m.place(template, sym(p), { ...opts, angle: angle + Math.PI })) { m.objects.length = n; return false; }
  if (o.name !== undefined) { (m.objects[n] as { name: string | null }).name = `${o.name}.1`; (m.objects[n + 1] as { name: string | null }).name = `${o.name}.2`; }
  return true;
}

/** The landmarks (map-02 step 4, map-props-art.md 4.4): each object carries its name (`.1`, `.2` for the two sides), so the tests and the camera can find it. The sawmill and the fire lookout are their
 *  own Tripo models; the lumber shed, the mill office and the cabins are the kit's warehouse and cottage (no new model). The log stacks stay render-only decor (pallets and crates). */
export const LANDMARKS: { name: string; template: string; note: string }[] = [
  { name: 'landmark.sawmill', template: 'Sawmill', note: 'the mill shed with its log deck, conveyor and sawdust cyclone, one per side on the south-east shore' },
  { name: 'landmark.lumber-shed', template: 'CivWarehouse', note: 'the lumber shed beside the mill' },
  { name: 'landmark.mill-office', template: 'CivCottage', note: 'the mill office at the yard gate' },
  { name: 'landmark.lookout', template: 'FireLookout', note: 'the fire lookout on each granite knob' },
  { name: 'landmark.cabin', template: 'CivCottage', note: 'four cabins per side on the north-west shore' },
];

function dress(m: HeroMap, rng: () => number): void {
  const roadLinesW = m.roads.map((r) => r.points as Pt[]);
  const lanes = m.lanes.map((l) => l.points);
  const mouthAll = [...MOUTH_CENTRES, ...MOUTH_CENTRES.map(sym)];
  m.keepClear('pad', (p, r) => STARTS.some((s) => dist(p, s) < 290 + r));
  m.keepClear('mouth', (p, r) => mouthAll.some((c) => dist(p, c) < CLEAR / 2 + 36 + r));
  m.keepClear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 40 + r));
  m.keepClear('road', (p, r) => roadLinesW.some((rd) => distPoly(p, rd) < 19 + r));
  const PINES: Tree[] = [{ template: P('TreePine'), r: 5 }, { template: P('TreePine'), r: 5 }, { template: P('TreePine'), r: 5 }, { template: P('TreePine'), r: 5 }, { template: P('TreeBirch'), r: 4 }];

  // ── the pine wall across the front of each base: dense blocking pines over the footprint, each with its image
  const capsule = (pts: Pt[], half: number): Pt[] => {
    const left: Pt[] = []; const right: Pt[] = [];
    pts.forEach((p, i) => { const t = unit(pts[Math.max(0, i - 1)] as Pt, pts[Math.min(pts.length - 1, i + 1)] as Pt); left.push([p[0] - t[1] * half, p[1] + t[0] * half]); right.push([p[0] + t[1] * half, p[1] - t[0] * half]); });
    const round = (c: Pt, t: Pt): Pt[] => [-60, -30, 0, 30, 60].map((d) => { const a = Math.atan2(t[1], t[0]) + deg(d); return [c[0] + Math.cos(a) * half, c[1] + Math.sin(a) * half] as Pt; });
    const end = unit(pts[pts.length - 2] as Pt, pts[pts.length - 1] as Pt); const start = unit(pts[1] as Pt, pts[0] as Pt);
    return [...left, ...round(pts[pts.length - 1] as Pt, end), ...right.reverse(), ...round(pts[0] as Pt, start)];
  };
  const wallPoly = capsule(world(FRONT), WALL_W / 2 - 4);
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  for (const p of wallPoly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  const WSP = 17;
  for (let y = y0; y <= y1; y += WSP) for (let x = x0 + (Math.floor((y - y0) / WSP) % 2) * WSP * 0.5; x <= x1; x += WSP) {
    const p: Pt = [x + (rng() - 0.5) * WSP * 0.6, y + (rng() - 0.5) * WSP * 0.6];
    if (!pointInPoly(p, wallPoly)) continue;
    const t = pickTree(rng, PINES);
    pairPlace(m, t.template, p, rng() * 6.28, { r: t.r, gap: 4, skip: ['mouth', 'lane'] });
  }
  // ridges: a ragged tree line along the crest of each flank and spur
  for (const seg of [...FLANKS_W.slice(0, 2), SPURS_W[0] as Pt[]]) {
    for (let s = 0; s <= polyLength(seg); s += 38) {
      const { p } = alongPoly(seg, s);
      if (rng() < 0.2) continue;
      pairPlace(m, rng() < 0.75 ? P('TreePine') : P('TreeBirch'), [p[0] + (rng() - 0.5) * 24, p[1] + (rng() - 0.5) * 24], rng() * 6.28, { r: 5, gap: 2, blocking: false });
    }
  }

  // ── the sawmill yard (south-east shore): the sawmill, its lumber shed and office, logging trucks, a wreck; the log stacks are decor
  const mAng = deg(-45); const skipY = ['lane', 'road'];
  pairPlace(m, P('Sawmill'), W(-575, -610), mAng + deg(90), { r: 46, rc: 30, gap: 3, skip: skipY, name: 'landmark.sawmill' });
  pairPlace(m, P('CivWarehouse'), W(-600, -505), mAng, { r: 35, rc: 22, gap: 3, skip: skipY, name: 'landmark.lumber-shed' });
  pairPlace(m, P('CivCottage'), W(-495, -655), mAng + deg(90), { r: 20, rc: 16, gap: 3, skip: skipY, name: 'landmark.mill-office' });
  pairPlace(m, P('CarTruck'), W(-640, -640), mAng + 0.4, { r: 15, rc: 8, gap: 2, skip: skipY });
  pairPlace(m, P('CarTruck'), W(-505, -590), mAng - 0.3, { r: 15, rc: 8, gap: 2, skip: skipY });
  pairPlace(m, P('CarWreck'), W(-480, -680), 1.1, { r: 13, rc: 8, gap: 2, skip: skipY });
  // ── the cabin landing (north-west shore): cabins along the shore, a car and a wreck left at the water
  // two of the cabins moved about 90 and 220 units from where they stood (O4e): the war factory's box (site 760, 1710) takes the old spots
  for (const [a, b, ang] of [[-520, 525, -0.7], [-430, 545, 0.25], [-575, 585, -1.2], [-470, 465, 0.5]] as [number, number, number][]) pairPlace(m, P('CivCottage'), W(a, b), ang, { r: 24, rc: 16, gap: 3, skip: skipY, name: 'landmark.cabin' });
  pairPlace(m, P('CarSedan'), W(-455, 560), 0.8, { r: 15, rc: 8, gap: 2, skip: skipY });
  pairPlace(m, P('CarWreck'), W(-500, 440), 2.2, { r: 13, rc: 8, gap: 2, skip: skipY });

  // ── the forest: pines thin out with the distance from open ground (a hard edge of trees along every opening, then only the dark floor beyond a few hundred units)
  const frng = rngOf(77);
  const step = 21;
  const edge = openDistance(m);
  const cands: { p: Pt; w: number }[] = [];
  for (let y = 30; y < SIZE / 2 + step; y += step) for (let x = 30; x < SIZE - 30; x += step) {
    const p: Pt = [x + (frng() - 0.5) * step * 0.8, y + (frng() - 0.5) * step * 0.8];
    if (p[1] > SIZE / 2 + 1 || !isForest(p) || wallAt(p) > 0) continue;
    const d = edge(p);
    const w = d < 28 ? 0 : d < 80 ? 1 : Math.exp(-(d - 80) / 70);
    if (w > 0.02) cands.push({ p, w });
  }
  // the budget is spread over the whole map by scaling the chance, so no part of the forest edge is bare because another was done first
  const total = cands.reduce((a, c) => a + c.w, 0);
  const scale = Math.min(1, FOREST_MAX / total);
  for (const c of cands) {
    if (frng() > c.w * scale) continue;
    const t = PINES[Math.floor(frng() * PINES.length)] as Tree;
    pairPlace(m, t.template, c.p, frng() * 6.28, { r: t.r, gap: 6, blocking: false });
  }

  // ── lake shores: reeds and low brush at the water, birches in clumps
  const shore = rngOf(91);
  for (let i = 0; i < LAKE.length; i += 3) {
    const f = LAKE[i] as Pt; const g = LAKE[(i + 1) % LAKE.length] as Pt;
    if (noise2(41, f[0], f[1], 160) < -0.1) continue;
    const t = unit(f, g); const out = -(62 + shore() * 40);
    const p = W(f[0] - t[1] * out, f[1] + t[0] * out);
    const tr = pickTree(shore, isForest(p) ? [{ template: P('TreeBirch'), r: 4 }, { template: P('BushTall'), r: 7 }] : [{ template: P('BushLow'), r: 6 }, { template: P('BushTall'), r: 7 }, { template: P('BushLow'), r: 6 }]);
    pairPlace(m, tr.template, p, shore() * 6.28, { r: tr.r, gap: 4, blocking: false });
  }

  // ── Lookout Rock: the fire lookout on the granite knob, boulders round its foot and along the feet of the ridges
  pairPlace(m, P('FireLookout'), W(ROCK[0], ROCK[1]), 0, { r: 15, gap: 0, blocking: false, name: 'landmark.lookout' });
  const rocks = rngOf(55);
  for (let k = 0; k < 22; k++) {
    const a = rocks() * 6.28; const r = ROCK_R + 6 + rocks() * 22; const c = KNOBS_W[0] as Pt;
    const big = rocks() < 0.3; const tpl = big ? P('Boulder') : rocks() < 0.5 ? P('RockMedium') : P('RockSmall');
    pairPlace(m, tpl, [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r], rocks() * 6.28, { r: big ? 20 : 8, gap: 2, blocking: false });
  }
  for (const seg of FLANKS_W.slice(0, 2)) {
    for (let s = 20; s < polyLength(seg) - 20; s += 52) {
      const { p, t } = alongPoly(seg, s); const n: Pt = [-t[1], t[0]];
      for (const side of [-1, 1]) {
        if (rocks() < 0.45) continue;
        const d = CAP + 8 + rocks() * 10;
        const big = rocks() < 0.18; const tpl = big ? P('Boulder') : rocks() < 0.5 ? P('RockMedium') : P('RockSmall');
        pairPlace(m, tpl, [p[0] + n[0] * side * d, p[1] + n[1] * side * d], rocks() * 6.28, { r: big ? 20 : 8, gap: 2, blocking: false });
      }
    }
  }

  // ── loose cover on open, level ground: boulders, stones, a few dead trees
  const cover = rngOf(63);
  for (let n = 0; n < 70; n++) {
    const p: Pt = [200 + cover() * 1400, 200 + cover() * 2800];
    if (isForest(p) || openAt(p) < 25) continue;
    const roll = cover();
    const t: Tree = roll < 0.45 ? { template: P('RockSmall'), r: 6 } : roll < 0.7 ? { template: P('RockMedium'), r: 12 } : roll < 0.8 ? { template: P('Boulder'), r: 20 } : { template: P('TreeDead'), r: 3 };
    pairPlace(m, t.template, p, cover() * 6.28, { r: t.r, gap: 8, blocking: t.template !== P('RockSmall') });
  }
  // ── the mouths and the base yards: wrecks, bushes and stones at the shoulders of each mouth, a broken fence across the back of each base
  const sh = rngOf(88);
  for (const c of MOUTH_CENTRES) {
    const o = unit(BASE, c); const x: Pt = [-o[1], o[0]];
    for (const side of [-1, 1]) {
      const lat = CLEAR / 2 + 52;
      const at = (along: number, across: number): Pt => [c[0] + o[0] * along + x[0] * side * across, c[1] + o[1] * along + x[1] * side * across];
      for (let k = 0; k < 3; k++) pairPlace(m, P('BushTall'), at(20 + sh() * 120, lat + 14 + sh() * 28), sh() * 6.28, { r: 7, rc: 6, gap: 2, blocking: false });
      pairPlace(m, P('CarWreck'), at(70 + sh() * 50, lat + 4), sh() * 6.28, { r: 13, rc: 8, gap: 2, skip: ['lane'] });
      pairPlace(m, P('RockMedium'), at(sh() * 90, lat + 24), sh() * 6.28, { r: 12, rc: 8, gap: 2, blocking: false });
    }
  }
  for (let i = 0; i < 12; i++) {
    if (i % 4 === 3) continue;
    const a = deg(135 + i * 7.5);
    pairPlace(m, P('FenceSegment'), W(P1F[0] + Math.cos(a) * 250, P1F[1] + Math.sin(a) * 250), a + Math.PI / 2 - deg(45), { r: 21, rc: 6, gap: 0, skip: ['pad'] });
  }
  for (let i = 0; i < 8; i++) { const a = deg(-170 + sh() * 340); const r = 250 + sh() * 70; pairPlace(m, P('BushTall'), W(P1F[0] + Math.cos(a) * r, P1F[1] + Math.sin(a) * r), sh() * 6.28, { r: 7, rc: 6, gap: 2, skip: ['pad'], blocking: false }); }
}
/** Most forest pines placed (as pairs) beyond the walls: the sim's object budget is 2,000. */
const FOREST_MAX = 650;

/** Distance from open ground, by a chamfer sweep over the sample grid: a closure over the world point. */
function openDistance(m: HeroMap): (p: Pt) => number {
  const n = m.sx; const d = new Float32Array(n * n);
  m.forSamples((k, x, y) => { d[k] = openAt([x, y]) > 0 ? 0 : 1e6; });
  const at = (i: number, j: number): number => d[j * n + i] as number;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let v = at(i, j); if (i > 0) v = Math.min(v, at(i - 1, j) + 10); if (j > 0) v = Math.min(v, at(i, j - 1) + 10); if (i > 0 && j > 0) v = Math.min(v, at(i - 1, j - 1) + 14.1); if (i < n - 1 && j > 0) v = Math.min(v, at(i + 1, j - 1) + 14.1); d[j * n + i] = v; }
  for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { let v = at(i, j); if (i < n - 1) v = Math.min(v, at(i + 1, j) + 10); if (j < n - 1) v = Math.min(v, at(i, j + 1) + 10); if (i < n - 1 && j < n - 1) v = Math.min(v, at(i + 1, j + 1) + 14.1); if (i > 0 && j < n - 1) v = Math.min(v, at(i - 1, j + 1) + 14.1); d[j * n + i] = v; }
  return (p) => d[m.sampleOf(p[0], p[1])] as number;
}

// ───────────────────────────────────────────────────────────── scenery (decor): render-only clutter and the cliff rocks of the ridges and Lookout Rock
const CLUTTER_SEED = 4417;
const ROCK_SEED = 9031;
function scenery(m: HeroMap): void {
  const rng = rngOf(CLUTTER_SEED);
  const dp = new DecorPlacer(m, { minHeight: WATER_LEVEL + 1.5 });
  const mouthAll = [...MOUTH_CENTRES, ...MOUTH_CENTRES.map(sym)];
  const lanes = m.lanes.map((l) => l.points);
  dp.clear('mouth', (p, r) => mouthAll.some((c) => dist(p, c) < CLEAR / 2 + 36 + r));
  dp.clear('lane', (p, r) => lanes.some((l) => distPoly(p, l) < 12 + r));
  dp.clear('yard', (p) => STARTS.some((s) => dist(p, s) < 215));
  dp.clear('forest', (p) => isForest(p), { rocksOk: true });
  const span = (a: number, b: number): number => a + (b - a) * rng();
  const around = (c: Pt, rMin: number, rMax: number): Pt => { const a = rng() * 6.28; const r = span(rMin, rMax); return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]; };

  // ── log stacks: piles of pallets and crates in the sawmill yard (render-only decor)
  const millC = W(MILL[0], MILL[1]);
  for (let k = 0; k < 9; k++) { const c = around(millC, 60, 170); for (let j = 0; j < 4; j++) dp.pair(j % 3 === 0 ? 'Crate' : 'Pallet', [c[0] + (j % 2) * 8, c[1] + Math.floor(j / 2) * 6], rng() * 0.6 + 0.4, { scale: 1.9 }); }
  for (let k = 0; k < 10; k++) dp.pair(rng() < 0.5 ? 'Barrel' : 'PropaneTank', around(millC, 40, 150), rng() * 6.28);
  for (let k = 0; k < 4; k++) dp.pair('Tyre', around(millC, 60, 140), rng() * 6.28);
  for (let k = 0; k < 5; k++) dp.pair('RubbleHeap', around(millC, 70, 160), rng() * 6.28);
  // ── the cabin landing: picket fences by the cabins, picnic tables and benches on the shore, a bin and a mailbox at each cabin
  const landC = W(LANDING[0], LANDING[1]);
  for (const o of m.objects.filter((x) => (x.name ?? '').startsWith('landmark.cabin') && (x.name as string).endsWith('.1'))) {
    const c = o.pos as Pt;
    for (const dx of [-22, 22]) dp.pair('PicketFence', [c[0] + dx, c[1] + 34], 0);
    dp.pair('Mailbox', [c[0] - 28, c[1] - 30], 0.3); dp.pair('TrashBin', [c[0] + 28, c[1] - 28], 0);
  }
  for (let k = 0; k < 3; k++) dp.pair('PicnicTable', around(landC, 50, 110), rng() * 6.28);
  for (let k = 0; k < 3; k++) dp.pair('Bench', around(landC, 60, 120), rng() * 6.28);
  for (let k = 0; k < 4; k++) dp.pair('Crate', around(landC, 40, 120), rng() * 6.28);
  // ── power poles along the log road from each base towards the mills
  const road = m.roads[0] as { points: Pt[] };
  for (let s = 130; s < polyLength(road.points) / 2 - 60; s += 120) { const { p, t } = alongPoly(road.points, s); dp.pair('UtilityPole', [p[0] - t[1] * 26, p[1] + t[0] * 26], Math.atan2(t[1], t[0])); }
  // ── rocks: faces, crests and feet of the ridges, and Lookout Rock (a granite knob)
  const rrng = rngOf(ROCK_SEED);
  const rspan = (a: number, b: number): number => a + (b - a) * rrng();
  const rockOn = (segs: Pt[][], crest: number, cap: number, density: number, big: number): void => {
    const lens = segs.map((s) => polyLength(s)); const total = lens.reduce((a, b) => a + b, 0);
    const pick = (d: number, side: number): { p: Pt; out: Pt } => {
      let s = rrng() * total; let k = 0; while (k < segs.length - 1 && s > (lens[k] as number)) { s -= lens[k] as number; k++; }
      const { p, t } = alongPoly(segs[k] as Pt[], s); const out: Pt = [-t[1] * side, t[0] * side];
      return { p: [p[0] + out[0] * d, p[1] + out[1] * d], out };
    };
    for (let k = 0; k < Math.round(total / density); k++) { const { p, out } = pick(rspan(crest + 4, cap - 4), rrng() < 0.5 ? 1 : -1); if (m.slopeAt(p[0], p[1]) < 4) continue; dp.pair(rrng() < 0.8 ? 'CliffRock' : 'CliffSlab', p, Math.atan2(out[1], out[0]) + rspan(-0.8, 0.8), { scale: Math.round(rspan(0.5, 0.85) * big * 100) / 100 }); }
    for (let k = 0; k < Math.round(total / (density * 3.5)); k++) { const { p, out } = pick(rspan(crest - 4, crest + 3), rrng() < 0.5 ? 1 : -1); dp.pair(rrng() < 0.5 ? 'CliffRock' : 'CliffSlab', p, Math.atan2(out[1], out[0]) + rspan(-0.6, 0.6), { scale: Math.round(rspan(0.8, 1.3) * big * 100) / 100 }); }
    for (let k = 0; k < Math.round(total / (density * 2.3)); k++) {
      const { p: c } = pick(rspan(cap - 2, cap + 26), rrng() < 0.5 ? 1 : -1);
      for (let i = 0; i < 2 + Math.floor(rrng() * 3); i++) { const q: Pt = [c[0] + rspan(-16, 16), c[1] + rspan(-16, 16)]; if (m.slopeAt(q[0], q[1]) > 3) continue; dp.pair('Scree', q, rspan(0, 6.28), { scale: Math.round(rspan(0.9, 1.7) * 100) / 100 }); }
    }
  };
  rockOn(FLANKS_W.slice(0, 2), CREST, CAP, 7, 1);
  rockOn([SPURS_W[0] as Pt[]], 30, 95, 6, 1.1);
  const ring = (c: Pt, r: number): Pt[] => Array.from({ length: 25 }, (_, i) => [c[0] + Math.cos((i / 24) * 6.2832) * r, c[1] + Math.sin((i / 24) * 6.2832) * r] as Pt);
  rockOn([ring(KNOBS_W[0] as Pt, 120)], 0, 60, 8, 1.15);
  jettyDecor(m, dp);
  forestFill(m, dp);
}

/** Planks (pallets laid end to end) along the deck, a bench at the root, crates and barrels at the head: the boat jetty and its image. */
function jettyDecor(m: HeroMap, dp: DecorPlacer): void {
  const [a, b] = JETTY; const u = unit(a, b); const n: Pt = [-u[1], u[0]]; const len = dist(a, b); const ang = Math.atan2(u[1], u[0]);
  const at = (t: number, off = 0): Pt => [a[0] + u[0] * t + n[0] * off, a[1] + u[1] * t + n[1] * off];
  const o = { maxSlope: 60, ignore: ['forest'] };
  for (let t = 6; t <= len - 4; t += 11) for (const off of [-3.6, 3.6]) dp.pair('Pallet', at(t, off), ang + (off < 0 ? 0 : 0), { ...o, scale: 1.3 });
  dp.pair('Bench', at(14, 8.5), ang + Math.PI / 2, { ...o, scale: 1.2 });
  dp.pair('Crate', at(len - 8, -3.5), ang + 0.3, { ...o, scale: 1.3 });
  dp.pair('Crate', at(len - 8, 3.5), ang - 0.2, { ...o, scale: 1.2 });
  dp.pair('Barrel', at(len - 2, 0), 0, { ...o, scale: 1.4 });
  if (process.env['HERO_DEBUG'] !== undefined) console.log('jetty', m.decor.filter((d) => dist(d.pos as Pt, at(len / 2)) < len).length);
}

// The wood itself. The 2,000-object cap left the wall pines and a tree line along each edge, so the deep forest read as bare hills. Everything that is not open ground is filled with render-only
// pines (some birches, a little undergrowth) from the decor list: thin at the edge of the open ground, thick in the deep forest, thinner on the crest of a ridge (the rocks and the tree line stand
// there), and a few glades from noise. Placed last, in 180-degree pairs, so every piece before it keeps its place. A piece keeps one mouth, lane and yard zone clear as the clutter does, and a few
// units back from the open ground, so nothing stands in a road, a mouth, the lake's shore paths or a pocket.
const FOREST_SEED = 6073;
const FOREST_STEP = 16;
function forestFill(m: HeroMap, dp: DecorPlacer): void {
  const rng = rngOf(FOREST_SEED);
  const ignore = ['forest'];
  // the fire lookout stands clear: a ring of bare granite round its legs, so the landmark reads from the play camera
  const towers = m.objects.filter((o) => o.template.endsWith('.WaterTower')).map((o) => o.pos as Pt);
  dp.clear('lookout', (p, r) => towers.some((t) => dist(t, p) < 44 + r));
  const inside = (p: Pt): boolean => isForest(p) && [[7, 0], [-7, 0], [0, 7], [0, -7]].every(([dx, dy]) => isForest([p[0] + (dx as number), p[1] + (dy as number)]));
  const n0 = m.decor.length;
  for (let y = 14; y <= SIZE / 2 + FOREST_STEP; y += FOREST_STEP) for (let x = 14 + (Math.floor(y / FOREST_STEP) % 2) * FOREST_STEP * 0.5; x < SIZE - 14; x += FOREST_STEP) {
    const p: Pt = [x + (rng() - 0.5) * FOREST_STEP * 0.85, y + (rng() - 0.5) * FOREST_STEP * 0.85];
    // draw the dice first, so the stream does not depend on what the placer refuses
    const dKeep = rng(); const dKind = rng(); const dAng = rng() * 6.283; const dScale = rng();
    if (p[1] > SIZE / 2 || !inside(p)) continue;
    const depth = -openAt(p); // how far into the wood, in frame units (a wall footprint over open ground counts as deep)
    const deep = smooth(0, 70, wallAt(p) > 0 ? 200 : depth);
    const crest = Math.min(ridgeAt(RIDGE, p).d, ridgeAt(RIDGE, sym(p)).d, ridgeAt(RIDGE_SPUR, p).d, ridgeAt(RIDGE_SPUR, sym(p)).d);
    const onCrest = crest < CREST + 6 ? 0.55 : 1;
    const glade = 0.72 + 0.28 * smooth(-0.35, 0.25, snoise(61, p, 110));
    if (dKeep > (0.18 + 0.82 * deep) * onCrest * glade) continue;
    const small = depth < 90 && wallAt(p) <= 0;
    const tpl = dKind < (small ? 0.1 : 0.07) ? 'BushLow' : dKind < (small ? 0.17 : 0.12) ? 'BushTall' : dKind < (small ? 0.27 : 0.2) ? 'TreeBirch' : 'TreePine';
    const bush = tpl.startsWith('Bush');
    const scale = Math.round((bush ? 0.9 + 0.5 * dScale : tpl === 'TreeBirch' ? 0.95 + 0.3 * dScale : 0.8 + 0.4 * dScale + 0.3 * deep * dScale) * 100) / 100;
    dp.pair(tpl, p, dAng, { scale, ignore, maxSlope: 3.6 });
  }
  if (process.env['HERO_DEBUG'] !== undefined) console.log(`forest ${m.decor.length - n0}`, [...dp.refused].map(([k, v]) => `${k} ${v}`).join(', '));
}

// ───────────────────────────────────────────────────────────── decals (the fighting ground, in pairs)
function addDecals(m: HeroMap): void {
  const rg = rngOf(9051);
  const rp1 = (v: number): number => Math.round(v * 10) / 10;
  const inMap = (p: Pt): boolean => p[0] > 12 && p[1] > 12 && p[0] < SIZE - 12 && p[1] < SIZE - 12;
  const flat = (p: Pt): boolean => { const h = m.heightAt(p[0], p[1]); return h > WATER_LEVEL + 0.8 && h < BASE_H + 3 && !isForest(p); };
  const stamp = (kind: string, p: Pt, size: number, angle = rg() * 6.28, alpha = 1, stretch = 1): void => {
    if (!inMap(p) || !flat(p)) return;
    const grow = kind.startsWith('crater') ? 1.7 : kind === 'rubble-spill' ? 1.45 : kind === 'mud-apron' ? 1.9 : kind === 'worn-patch' ? 1.3 : 1;
    size *= grow; alpha = Math.min(1, alpha + 0.2);
    for (const [q, turn] of [[p, 0], [sym(p), Math.PI]] as [Pt, number][]) m.decals.push({ uid: `d${m.decals.length + 1}`, kind, pos: [rp1(q[0]), rp1(q[1])], angle: Math.round((angle + turn) * 1000) / 1000, size: [rp1(size), rp1(size * stretch)], alpha });
  };
  const strip = (kind: string, pts: Pt[], width: number, alpha = 1): void => {
    const keep = pts.length > 60 ? Array.from({ length: 60 }, (_, i) => pts[Math.round((i * (pts.length - 1)) / 59)] as Pt) : pts;
    const ok = keep.filter(inMap); if (ok.length < 2) return;
    for (const line of [ok, ok.map(sym)]) m.decals.push({ uid: `d${m.decals.length + 1}`, kind, points: line.map((p) => [rp1(p[0]), rp1(p[1])] as Pt), width, alpha });
  };
  const offset = (curve: Pt[], off: number): Pt[] => curve.map((p, i) => { const a = curve[Math.max(0, i - 1)] as Pt; const b = curve[Math.min(curve.length - 1, i + 1)] as Pt; const t = unit(a, b); return [p[0] - t[1] * off, p[1] + t[0] * off] as Pt; });
  const scatter = (c: Pt, rMin: number, rMax: number): Pt => { const a = rg() * 6.28; const d = rMin + rg() * (rMax - rMin); return [c[0] + Math.cos(a) * d, c[1] + Math.sin(a) * d]; };
  const crater = (p: Pt): void => { const roll = rg(); stamp(roll < 0.2 ? 'crater-l' : roll < 0.55 ? 'crater-m' : 'crater-s', p, roll < 0.2 ? 44 : roll < 0.55 ? 28 : 17, rg() * 6.28, 0.6); };

  // the base yard: worn bare, oil, rubble, shell holes, a rutted loop
  for (let i = 0; i < 5; i++) stamp('worn-patch', scatter(BASE, 60, 150), 70 + rg() * 60, rg() * 6.28, 0.75);
  for (let i = 0; i < 6; i++) stamp('oil-stain', scatter(BASE, 45, 120), 13 + rg() * 8);
  for (let i = 0; i < 6; i++) stamp('rubble-spill', scatter(BASE, 110, 220), 26 + rg() * 12, rg() * 6.28, 0.9);
  for (let i = 0; i < 3; i++) crater(scatter(BASE, 170, 260));
  const loop: Pt[] = Array.from({ length: 33 }, (_, i) => { const a = deg(-40 + i * 8.5); return [BASE[0] + Math.cos(a) * (118 + 6 * Math.sin(a * 3)), BASE[1] + Math.sin(a) * (112 + 5 * Math.cos(a * 2))] as Pt; });
  strip('tread-rut', loop, 9, 0.9); strip('tyre-track', offset(loop, 8), 6, 0.85);
  // the log roads: ruts and tyre tracks the whole way, so they read as hauled on
  const pts = (m.roads[0] as { points: Pt[] }).points;
  for (let a = 0; a + 30 < pts.length; a += 28) { const part = pts.slice(a, a + 30); strip('tread-rut', part, 9, 0.6); strip('tyre-track', offset(part, 6.5), 6, 0.8); strip('tyre-track', offset(part, -6.5), 6, 0.8); }
  // the mouths: worn ground, rubble, shell holes
  for (const c of MOUTH_CENTRES) {
    const o = unit(BASE, c); const x: Pt = [-o[1], o[0]];
    stamp('worn-patch', c, CLEAR * 1.3, Math.atan2(o[1], o[0]), 0.9, 1.3);
    for (let k = 0; k < 3; k++) stamp('rubble-spill', [c[0] + o[0] * (40 + rg() * 90) + x[0] * (rg() - 0.5) * 100, c[1] + o[1] * (40 + rg() * 90) + x[1] * (rg() - 0.5) * 100], 22 + rg() * 12, rg() * 6.28, 0.9);
    for (let k = 0; k < 3; k++) crater([c[0] + o[0] * (70 + rg() * 110) + x[0] * (rg() - 0.5) * 130, c[1] + o[1] * (70 + rg() * 110) + x[1] * (rg() - 0.5) * 130]);
  }
  // the yards: worn clay, oil, mud at the water; the pinch at Lookout Rock: craters, scorch and rubble from the fighting
  const millC = W(MILL[0], MILL[1]); const landC = W(LANDING[0], LANDING[1]);
  for (let k = 0; k < 6; k++) stamp('worn-patch', scatter(millC, 20, 150), 60 + rg() * 40, rg() * 6.28, 0.8);
  for (let k = 0; k < 6; k++) stamp('oil-stain', scatter(millC, 20, 120), 14 + rg() * 6);
  for (let k = 0; k < 5; k++) stamp('mud-apron', scatter(millC, 90, 170), 30 + rg() * 14, rg() * 6.28, 0.9);
  for (let k = 0; k < 4; k++) stamp('worn-patch', scatter(landC, 20, 120), 40 + rg() * 30, rg() * 6.28, 0.8);
  for (let k = 0; k < 4; k++) stamp('mud-apron', scatter(landC, 80, 150), 26 + rg() * 12, rg() * 6.28, 0.9);
  const pinch = W(0, 1000);
  for (let k = 0; k < 12; k++) crater(scatter(pinch, 20, 190));
  for (let k = 0; k < 4; k++) stamp('scorch-ring', scatter(pinch, 30, 150), 34 + rg() * 12, rg() * 6.28, 0.8);
  for (let k = 0; k < 6; k++) stamp('rubble-spill', scatter(pinch, 30, 170), 24 + rg() * 12, rg() * 6.28, 0.9);
}

// ───────────────────────────────────────────────────────────── output
export function writeHollowPines(outDir: string): { objects: number; folder: string } {
  const m = buildHollowPines();
  const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
  const files = encodeFolder(folder, { deflate: (b: Uint8Array) => new Uint8Array(deflateSync(b, { level: 9 })) });
  mkdirSync(outDir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(outDir, name), bytes);
  if (process.env['HERO_DEBUG'] !== undefined) console.log([...m.refused].map(([k, v]) => `${k} ${v}`).join('\n'));
  return { objects: m.objects.length, folder: outDir };
}

/** Where base 1's mouths are: the centre of each opening, its bearing from the base (degrees, world), the clear width between the round wall ends, the unit vectors pointing out of the pocket and across the opening, and the half length of a line that spans it. */
export function mouthGates(): { centre: Pt; bearing: number; clear: number; out: Pt; across: Pt; reach: number }[] {
  return MOUTH_CENTRES.map((c) => {
    const o = unit(BASE, c);
    return { centre: c, bearing: (Math.atan2(o[1], o[0]) * 180) / Math.PI, clear: CLEAR, out: o, across: [-o[1], o[0]] as Pt, reach: CLEAR / 2 + WALL_W / 2 + 4 };
  });
}
export { STARTS as START_POSITIONS, W as frameToWorld };
export const LOOKOUTS: Pt[] = KNOBS_W;

/** The fixed camera spots (hero-maps.md step 3): where the screenshots are taken, so every revision is judged from the same places. */
const spot = (a: number, b: number): [number, number] => { const p = W(a, b); return [Math.round(p[0]), Math.round(p[1])]; };
export const SPOTS = [
  { id: 'p1-pocket', at: [720, 720], zoom: 520 },
  { id: 'p1-mouths', at: spot(-860, 300), zoom: 560 },
  { id: 'p1-sawmill', at: spot(-560, -600), zoom: 520 },
  { id: 'p1-cabins', at: spot(-500, 560), zoom: 520 },
  { id: 'lookout-rock', at: spot(0, 1160), zoom: 520 },
  { id: 'lake', at: [1600, 1600], zoom: 1000 },
  { id: 'jetty', at: [1030, 1636], zoom: 320 },
  { id: 'zoomed-out', at: [1600, 1600], zoom: 'max' },
] as const;
