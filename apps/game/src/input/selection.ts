// Selection maths (plan 11.1 `selection.ts`): screen projection, click pick, box select, shift-add, double-click.
// Pure: the matrix comes from Babylon (`scene.getTransformMatrix().m`, row-vector convention) but is just 16 numbers here.

export interface ScreenPoint { x: number; y: number; depth: number }
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** Row-vector convention (Babylon): clip = [x y z 1] * M, M stored row by row. Returns null behind the camera. */
export function projectToScreen(m: ArrayLike<number>, x: number, y: number, z: number, width: number, height: number): ScreenPoint | null {
  const cx = x * m[0]! + y * m[4]! + z * m[8]! + m[12]!;
  const cy = x * m[1]! + y * m[5]! + z * m[9]! + m[13]!;
  const cz = x * m[2]! + y * m[6]! + z * m[10]! + m[14]!;
  const cw = x * m[3]! + y * m[7]! + z * m[11]! + m[15]!;
  if (!(cw > 1e-9)) return null;
  return { x: ((cx / cw) * 0.5 + 0.5) * width, y: (1 - ((cy / cw) * 0.5 + 0.5)) * height, depth: cz / cw };
}

export interface Pickable {
  id: number; owner: number; template: string; sx: number; sy: number;
  /** Convex outline of the object's footprint and height on the screen (structures and big objects); a click inside it picks the object. */
  hull?: readonly { x: number; y: number }[];
  /** A structure: it yields to a unit that is under or near the pointer, so a unit beside a building stays easy to click. */
  structure?: boolean;
  /** Distance from the camera (`projectToScreen`); where drawn outlines overlap, the smaller is in front. */
  depth?: number;
  /** A unit's drawn art on the screen: a click inside `hull()` picks it. `reach` is how far from the pick point the art can go (pixels), so the hull is only worked out near the pointer. */
  outline?: { reach: number; hull: () => readonly { x: number; y: number }[] };
}

/**
 * An effect that lies on the ground (burning ground, slag, a smoke line): inert and not selectable by its kinds. It is never picked, so a click goes to what is under it and a box leaves it out.
 * (An inert object that is `selectable`, such as Zero Hour's spy drone, stays pickable.)
 */
export const isGroundEffect = (kinds: readonly string[]): boolean => kinds.includes('inert') && !kinds.includes('selectable');

export const normalizeRect = (r: Rect): Rect => ({ x0: Math.min(r.x0, r.x1), y0: Math.min(r.y0, r.y1), x1: Math.max(r.x0, r.x1), y1: Math.max(r.y0, r.y1) });

/** A drag shorter than this many pixels is a click, not a box. */
export const DRAG_THRESHOLD = 5;
export const isDrag = (r: Rect): boolean => Math.abs(r.x1 - r.x0) > DRAG_THRESHOLD || Math.abs(r.y1 - r.y0) > DRAG_THRESHOLD;

/**
 * Ids of the objects whose screen point is inside the box, ascending. EA's drag-select rules (`CanSelectDrawable`, SelectionXlat.cpp:190, and the click handler's building
 * rule, :657-695): a structure is never taken by a box while anything else is in it, so a box over an airfield takes its planes and not the airfield; a box with
 * exactly one structure and nothing else selects that structure; a box over several structures selects none of them.
 */
export function boxSelect(items: readonly Pickable[], rect: Rect): number[] {
  const r = normalizeRect(rect);
  const inside = items.filter((p) => p.sx >= r.x0 && p.sx <= r.x1 && p.sy >= r.y0 && p.sy <= r.y1);
  const units = inside.filter((p) => p.structure !== true);
  const structures = inside.filter((p) => p.structure === true);
  const chosen = units.length > 0 ? units : structures.length === 1 ? structures : [];
  return chosen.map((p) => p.id).sort((a, b) => a - b);
}

/** The object nearest the click within `radius` pixels, or null. Ties go to the lower id. */
export function clickPick(items: readonly Pickable[], x: number, y: number, radius: number): number | null {
  let best: Pickable | null = null;
  let bestD = radius * radius;
  for (const p of items) {
    const d = (p.sx - x) ** 2 + (p.sy - y) ** 2;
    if (d < bestD || (d === bestD && best !== null && p.id < best.id)) { best = p; bestD = d; }
  }
  return best ? best.id : null;
}

/** Plain selection replaces; shift toggles the picked ids into the current selection. Result is ascending and unique. */
export function applySelection(current: readonly number[], picked: readonly number[], additive: boolean): number[] {
  if (!additive) return [...new Set(picked)].sort((a, b) => a - b);
  const set = new Set(current);
  for (const id of picked) { if (set.has(id)) set.delete(id); else set.add(id); }
  return [...set].sort((a, b) => a - b);
}

/** Double-click: every owned object of the clicked one's template that is on screen. */
export function sameTypeOnScreen(items: readonly Pickable[], clickedId: number, owner: number, width: number, height: number): number[] {
  const clicked = items.find((p) => p.id === clickedId);
  if (!clicked) return [];
  return items
    .filter((p) => p.template === clicked.template && p.owner === owner && p.sx >= 0 && p.sx <= width && p.sy >= 0 && p.sy <= height)
    .map((p) => p.id).sort((a, b) => a - b);
}

/** Ctrl+double-click (2050 review step 6, K3): every owned object of the clicked one's template, wherever it is on the map. */
export function sameTypeAnywhere(items: readonly { id: number; template: string; owner: number }[], clickedId: number, owner: number): number[] {
  const clicked = items.find((p) => p.id === clickedId);
  if (!clicked) return [];
  return items.filter((p) => p.template === clicked.template && p.owner === owner).map((p) => p.id).sort((a, b) => a - b);
}

/** Convex hull (monotone chain) of screen points, counter-clockwise on a y-up page, so clockwise as drawn; orientation is not relied on. */
export function convexHull(points: readonly { x: number; y: number }[]): { x: number; y: number }[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: { x: number; y: number }[] = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop(); lower.push(p); }
  const upper: { x: number; y: number }[] = [];
  for (const p of [...pts].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop(); upper.push(p); }
  lower.pop(); upper.pop();
  return [...lower, ...upper];
}

/** True when (x, y) is inside the convex polygon, or within `pad` pixels of its edge. */
export function insideHull(hull: readonly { x: number; y: number }[], x: number, y: number, pad = 0): boolean {
  if (hull.length < 3) return false;
  let allPos = true, allNeg = true;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    const ex = b.x - a.x, ey = b.y - a.y;
    const c = (ex * (y - a.y) - ey * (x - a.x)) / (Math.hypot(ex, ey) || 1); // signed distance from the edge line
    if (c < -pad) allPos = false;
    if (c > pad) allNeg = false;
  }
  return allPos || allNeg;
}

function hullArea(h: readonly { x: number; y: number }[]): number {
  let a = 0;
  for (let i = 0; i < h.length; i++) { const p = h[i]!, q = h[(i + 1) % h.length]!; a += p.x * q.y - q.x * p.y; }
  return Math.abs(a) / 2;
}

/** Pixels a click may miss a footprint outline by and still pick the object. */
export const HULL_PAD = 4;

/**
 * The object under the pointer. A unit whose point is within `radius` pixels wins (nearest first), so a small unit stays as easy to click beside a building or a walker.
 * Otherwise what is drawn there: the unit whose art covers the pointer (the front one) or the structure whose footprint outline contains it (the smallest outline first, so a
 * small structure on a big one's outline wins), whichever of the two is in front; otherwise the nearest point within `radius`.
 */
export function pickObject(items: readonly Pickable[], x: number, y: number, radius: number): number | null {
  const units = items.filter((p) => p.structure !== true);
  const unit = clickPick(units, x, y, radius);
  if (unit !== null) return unit;
  let drawn: Pickable | null = null;
  for (const p of units) {
    const o = p.outline;
    if (o === undefined || Math.hypot(p.sx - x, p.sy - y) > o.reach || !insideHull(o.hull(), x, y, HULL_PAD)) continue;
    const d = (p.depth ?? 0) - (drawn?.depth ?? 0);
    if (drawn === null || d < 0 || (d === 0 && p.id < drawn.id)) drawn = p;
  }
  let best: Pickable | null = null;
  let bestArea = Infinity;
  for (const p of items) {
    if (p.hull === undefined || !insideHull(p.hull, x, y, HULL_PAD)) continue;
    const a = hullArea(p.hull);
    if (a < bestArea || (a === bestArea && best !== null && p.id < best.id)) { best = p; bestArea = a; }
  }
  if (drawn !== null && (best === null || (drawn.depth ?? 0) <= (best.depth ?? 0))) return drawn.id;
  if (best !== null) return best.id;
  return clickPick(items, x, y, radius);
}

/**
 * The click's pick among two groups, each with its own radius. Between two point hits the nearer wins (`first` on a tie). A unit hit only on its drawn art (further from its pick
 * point than its radius) yields to a unit hit at its point; against another such hit, or a structure, the one in front wins.
 */
export function pickOfTwo(first: readonly Pickable[], firstRadius: number, second: readonly Pickable[], secondRadius: number, x: number, y: number): Pickable | null {
  const hit = (items: readonly Pickable[], radius: number): { p: Pickable; d: number; art: boolean } | null => {
    const id = pickObject(items, x, y, radius);
    const p = id === null ? undefined : items.find((i) => i.id === id);
    if (p === undefined) return null;
    const d = Math.hypot(p.sx - x, p.sy - y);
    return { p, d, art: p.structure !== true && d >= radius };
  };
  const a = hit(first, firstRadius);
  const b = hit(second, secondRadius);
  if (a === null || b === null) return (a ?? b)?.p ?? null;
  if (!a.art && !b.art) return a.d <= b.d ? a.p : b.p;
  if (a.p.structure !== true && b.p.structure !== true && a.art !== b.art) return a.art ? b.p : a.p;
  return (a.p.depth ?? 0) <= (b.p.depth ?? 0) ? a.p : b.p;
}

/** How near the pointer an own object must be to be the click's pick, and a foreign one to be looked at (pixels). */
export const OWN_PICK_RADIUS = 28;
export const FOREIGN_PICK_RADIUS = 30;

/**
 * What a plain left click lands on: the object under the pointer whoever owns it (EA picks every drawable under the click, SelectionXlat.cpp:610). An own object is selected as always; an
 * object that is not the viewer's (an enemy, an ally, a neutral) is only looked at, when it is nearer the pointer than any own object. Null: the ground.
 */
export function pickClicked(items: readonly Pickable[], owner: number, x: number, y: number): { id: number; own: boolean } | null {
  const own = items.filter((p) => p.owner === owner);
  const foreign = items.filter((p) => p.owner !== owner);
  const hit = pickOfTwo(own, OWN_PICK_RADIUS, foreign, FOREIGN_PICK_RADIUS, x, y);
  return hit === null ? null : { id: hit.id, own: hit.owner === owner };
}

/** A box with none of the viewer's objects and exactly one other object in it picks that one to be looked at (SelectionXlat.cpp:703, `newCountEnemies == 1`); null otherwise. */
export function boxInspect(items: readonly Pickable[], owner: number, rect: Rect): number | null {
  if (boxSelect(items.filter((p) => p.owner === owner), rect).length > 0) return null;
  const one = boxSelect(items.filter((p) => p.owner !== owner), rect);
  return one.length === 1 ? (one[0] as number) : null;
}

/** The ids of `owner`'s units that can be selected now and whose kinds `want` takes, ascending, wherever they are on the map. */
export function ownUnits(
  items: Iterable<{ id: number; owner: number; dead: boolean; ghost: boolean; selectable: boolean }>, owner: number, kindsOf: (id: number) => readonly string[], want: (kinds: readonly string[]) => boolean,
): number[] {
  const out: number[] = [];
  for (const p of items) if (p.owner === owner && !p.dead && !p.ghost && p.selectable && want(kindsOf(p.id))) out.push(p.id);
  return out.sort((a, b) => a - b);
}

/** A builder or a gatherer: a dozer or a harvester, the kinds the snapshot's Tinker carries too. */
export const isWorker = (kinds: readonly string[]): boolean => kinds.includes('dozer') || kinds.includes('harvester');

const NOT_ARMY = ['structure', 'drone', 'caravan', 'unattackable'] as const;
/**
 * An army unit: what the idle-army key counts as army, so not a builder or a gatherer. The idle bit kept structures out for that key, so they are named here; a drone follows its
 * master and takes no order of its own, a Caravan is a packed headquarters, not something to send into a fight, and what nothing can attack is a strike and not a unit (the Nanite
 * Cloud, which the player drives over its target for its 20 seconds: an order meant for the army would pull it off).
 */
export const isArmy = (kinds: readonly string[]): boolean => !isWorker(kinds) && !NOT_ARMY.some((k) => kinds.includes(k));

/** `owner`'s whole army (2050's Ctrl+A), busy or idle. */
export const armyUnits = (items: Parameters<typeof ownUnits>[0], owner: number, kindsOf: (id: number) => readonly string[]): number[] => ownUnits(items, owner, kindsOf, isArmy);
