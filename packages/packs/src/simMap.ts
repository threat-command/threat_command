// gen.sim-map/0: the synthetic map recipes scenarios embed as data (plan section 8; docs/formats/sim-map.md).
// WP-B owns this file. Pure: no imports of runtime code (the `./sim` subpath loads it with plain Node).

export const SIM_MAP_SCHEMA = 'gen.sim-map/0' as const;

/** World units between height samples and the size of a pathfinding cell. */
export const SIM_MAP_CELL_SIZE = 10 as const;

export type SimMapVec2 = readonly [number, number];

/** A flat plane. `cells` are pathfinding cells (10 units); the sample grid is cells + 1 in each axis. */
export interface FlatRecipe { kind: 'flat'; cells: SimMapVec2; height: number }

/** A raw height field. `samples` is the sample grid size; `heights` is row-major, `samples[0] * samples[1]` long. */
export interface HeightFieldRecipe { kind: 'heightField'; samples: SimMapVec2; heights: readonly number[] }

/** A straight ridge of `height` and `width` (world units, full base width, triangular profile) from `from` to `to`, on a plane at `base`. */
export interface RidgeRecipe { kind: 'ridge'; cells: SimMapVec2; base: number; height: number; width: number; from: SimMapVec2; to: SimMapVec2 }

/** A north-south cliff wall at world x = `x` with a gap spanning y in [`gapFrom`, `gapTo`] (world units). */
export interface CliffWallRecipe { kind: 'cliffWall'; cells: SimMapVec2; height: number; x: number; gapFrom: number; gapTo: number }

/** Water: a polygon (world units) whose surface is at `height`, over a plane at `base`. */
export interface PoolRecipe { kind: 'pool'; cells: SimMapVec2; base: number; polygon: readonly SimMapVec2[]; height: number }

export type SimMapRecipe = FlatRecipe | HeightFieldRecipe | RidgeRecipe | CliffWallRecipe | PoolRecipe;

export const SIM_MAP_RECIPE_KINDS = ['flat', 'heightField', 'ridge', 'cliffWall', 'pool'] as const;

/** Object placements and waypoints a synthetic map can carry (same shape as `MapSource`). */
export interface SimMapPlacement { template: string; pos: readonly [number, number, number]; yawDeg: number; owner: string | null }
/**
 * `labels` are path labels (`Center1`, `Flank2`); `links` name the waypoints this one leads to (additive in Milestone 6:
 * files without them stay valid and read as unlabelled, unlinked waypoints).
 */
export interface SimMapWaypoint { name: string; pos: readonly [number, number, number]; labels?: readonly string[]; links?: readonly string[]; biDirectional?: boolean }
/** A polygon trigger (additive in Milestone 6, same meaning as `MapAreaV1` in gen.map/1). */
export interface SimMapArea { name: string; points: readonly SimMapVec2[]; water?: boolean; river?: boolean }

/**
 * A bridge between two points (additive in Milestone 3b, the same facts as a `gen.map/3` bridge joined with its template): the deck is `width` wide, centred on the line from
 * `from` to `to`, and floats 0.25 above the terrain at both ends. `template` names the bridge template (default `synthetic.Bridge`), `name` the stand-in object's name.
 */
export interface SimMapBridge { from: SimMapVec2; to: SimMapVec2; width: number; template?: string; name?: string }
/** The towers and scaffold objects of a bridge template (object ids, null for none), for a landmark bridge a synthetic map places as an object. */
export interface SimMapBridgeTemplate {
  towers: { fromLeft: string | null; fromRight: string | null; toLeft: string | null; toRight: string | null };
  scaffold: string | null;
  scaffoldSupport: string | null;
}

/** A whole map file: a recipe plus optional placements, waypoints, areas and bridges. */
export interface SimMapV0 {
  schema: typeof SIM_MAP_SCHEMA;
  id: string;
  recipe: SimMapRecipe;
  placements?: readonly SimMapPlacement[];
  waypoints?: readonly SimMapWaypoint[];
  areas?: readonly SimMapArea[];
  bridges?: readonly SimMapBridge[];
  bridgeTemplates?: Readonly<Record<string, SimMapBridgeTemplate>>;
}

export interface SimMapIssue { path: string; message: string }
export interface SimMapValidation { ok: boolean; errors: SimMapIssue[]; value?: SimMapV0 }

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isPair(v: unknown): v is SimMapVec2 {
  return Array.isArray(v) && v.length === 2 && v.every(isFiniteNumber);
}

function isSizePair(v: unknown): v is SimMapVec2 {
  return isPair(v) && v.every((n) => Number.isInteger(n) && n >= 1);
}

function isTriple(v: unknown): v is readonly [number, number, number] {
  return Array.isArray(v) && v.length === 3 && v.every(isFiniteNumber);
}

function checkRecipe(recipe: Record<string, unknown>, errors: SimMapIssue[]): void {
  const need = (key: string, ok: boolean, what: string): void => {
    if (!ok) errors.push({ path: `recipe.${key}`, message: `expected ${what}` });
  };
  const kind = recipe.kind;
  if (kind === 'heightField') {
    need('samples', isSizePair(recipe.samples) && (recipe.samples as SimMapVec2).every((n) => n >= 2), '[x, y] integers >= 2');
    const s = recipe.samples;
    const heights = recipe.heights;
    if (!Array.isArray(heights) || !heights.every(isFiniteNumber)) need('heights', false, 'an array of finite numbers');
    else if (isSizePair(s) && heights.length !== s[0] * s[1]) {
      errors.push({ path: 'recipe.heights', message: `expected samples[0] * samples[1] = ${s[0] * s[1]} values, got ${heights.length}` });
    }
    return;
  }
  need('cells', isSizePair(recipe.cells), '[x, y] positive integers');
  switch (kind) {
    case 'flat':
      need('height', isFiniteNumber(recipe.height), 'a finite number');
      break;
    case 'ridge':
      need('base', isFiniteNumber(recipe.base), 'a finite number');
      need('height', isFiniteNumber(recipe.height), 'a finite number');
      need('width', isFiniteNumber(recipe.width) && recipe.width > 0, 'a positive number');
      need('from', isPair(recipe.from), '[x, y] numbers');
      need('to', isPair(recipe.to), '[x, y] numbers');
      break;
    case 'cliffWall':
      need('height', isFiniteNumber(recipe.height), 'a finite number');
      need('x', isFiniteNumber(recipe.x), 'a finite number');
      need('gapFrom', isFiniteNumber(recipe.gapFrom), 'a finite number');
      need('gapTo', isFiniteNumber(recipe.gapTo) && isFiniteNumber(recipe.gapFrom) && recipe.gapTo >= recipe.gapFrom, 'a number >= gapFrom');
      break;
    case 'pool':
      need('base', isFiniteNumber(recipe.base), 'a finite number');
      need('height', isFiniteNumber(recipe.height), 'a finite number');
      need('polygon', Array.isArray(recipe.polygon) && recipe.polygon.length >= 3 && recipe.polygon.every(isPair), 'an array of at least 3 [x, y] points');
      break;
    default:
      break;
  }
}

/**
 * Validation of a map file: the schema tag, the id, the recipe kind with its fields, and the optional
 * placement and waypoint lists. Returns every problem found, with a path to it.
 */
export function validateSimMap(v: unknown): SimMapValidation {
  const errors: SimMapIssue[] = [];
  if (!isRecord(v)) return { ok: false, errors: [{ path: '', message: 'not an object' }] };
  if (v.schema !== SIM_MAP_SCHEMA) errors.push({ path: 'schema', message: `expected "${SIM_MAP_SCHEMA}"` });
  if (typeof v.id !== 'string' || v.id.length === 0) errors.push({ path: 'id', message: 'expected a non-empty string' });
  const recipe = v.recipe;
  if (!isRecord(recipe)) {
    errors.push({ path: 'recipe', message: 'not an object' });
  } else if (!(SIM_MAP_RECIPE_KINDS as readonly unknown[]).includes(recipe.kind)) {
    errors.push({ path: 'recipe.kind', message: `expected one of ${SIM_MAP_RECIPE_KINDS.join(', ')}` });
  } else {
    checkRecipe(recipe, errors);
  }
  if (v.placements !== undefined) {
    if (!Array.isArray(v.placements)) errors.push({ path: 'placements', message: 'expected an array' });
    else {
      v.placements.forEach((p: unknown, i: number) => {
        if (!isRecord(p)) return void errors.push({ path: `placements[${i}]`, message: 'not an object' });
        if (typeof p.template !== 'string' || p.template.length === 0) errors.push({ path: `placements[${i}].template`, message: 'expected a non-empty string' });
        if (!isTriple(p.pos)) errors.push({ path: `placements[${i}].pos`, message: 'expected [x, y, z] numbers' });
        if (!isFiniteNumber(p.yawDeg)) errors.push({ path: `placements[${i}].yawDeg`, message: 'expected a number' });
        if (p.owner !== null && typeof p.owner !== 'string') errors.push({ path: `placements[${i}].owner`, message: 'expected a string or null' });
      });
    }
  }
  if (v.waypoints !== undefined) {
    if (!Array.isArray(v.waypoints)) errors.push({ path: 'waypoints', message: 'expected an array' });
    else {
      v.waypoints.forEach((w: unknown, i: number) => {
        if (!isRecord(w)) return void errors.push({ path: `waypoints[${i}]`, message: 'not an object' });
        if (typeof w.name !== 'string' || w.name.length === 0) errors.push({ path: `waypoints[${i}].name`, message: 'expected a non-empty string' });
        if (!isTriple(w.pos)) errors.push({ path: `waypoints[${i}].pos`, message: 'expected [x, y, z] numbers' });
        for (const key of ['labels', 'links'] as const) {
          if (w[key] !== undefined && !(Array.isArray(w[key]) && (w[key] as unknown[]).every((x) => typeof x === 'string' && x.length > 0))) {
            errors.push({ path: `waypoints[${i}].${key}`, message: 'expected an array of non-empty strings' });
          }
        }
        if (w.biDirectional !== undefined && typeof w.biDirectional !== 'boolean') errors.push({ path: `waypoints[${i}].biDirectional`, message: 'expected a boolean' });
      });
      const names = new Set(v.waypoints.map((w: unknown) => (isRecord(w) && typeof w.name === 'string' ? w.name : '')));
      v.waypoints.forEach((w: unknown, i: number) => {
        if (!isRecord(w) || !Array.isArray(w.links)) return;
        (w.links as unknown[]).forEach((l, j) => { if (typeof l === 'string' && !names.has(l)) errors.push({ path: `waypoints[${i}].links[${j}]`, message: `no waypoint named "${l}"` }); });
      });
    }
  }
  if (v.areas !== undefined) {
    if (!Array.isArray(v.areas)) errors.push({ path: 'areas', message: 'expected an array' });
    else {
      const seen = new Set<string>();
      v.areas.forEach((a: unknown, i: number) => {
        if (!isRecord(a)) return void errors.push({ path: `areas[${i}]`, message: 'not an object' });
        if (typeof a.name !== 'string' || a.name.length === 0) errors.push({ path: `areas[${i}].name`, message: 'expected a non-empty string' });
        else if (seen.has(a.name)) errors.push({ path: `areas[${i}].name`, message: `duplicate area "${a.name}"` });
        else seen.add(a.name);
        if (!Array.isArray(a.points) || a.points.length < 3 || !a.points.every(isPair)) errors.push({ path: `areas[${i}].points`, message: 'expected an array of at least 3 [x, y] points' });
        for (const key of ['water', 'river'] as const) if (a[key] !== undefined && typeof a[key] !== 'boolean') errors.push({ path: `areas[${i}].${key}`, message: 'expected a boolean' });
      });
    }
  }
  if (v.bridges !== undefined) {
    if (!Array.isArray(v.bridges)) errors.push({ path: 'bridges', message: 'expected an array' });
    else {
      v.bridges.forEach((b: unknown, i: number) => {
        if (!isRecord(b)) return void errors.push({ path: `bridges[${i}]`, message: 'not an object' });
        if (!isPair(b.from)) errors.push({ path: `bridges[${i}].from`, message: 'expected [x, y] numbers' });
        if (!isPair(b.to)) errors.push({ path: `bridges[${i}].to`, message: 'expected [x, y] numbers' });
        if (isPair(b.from) && isPair(b.to) && b.from[0] === b.to[0] && b.from[1] === b.to[1]) errors.push({ path: `bridges[${i}].to`, message: 'a bridge needs two different end points' });
        if (!isFiniteNumber(b.width) || b.width <= 0) errors.push({ path: `bridges[${i}].width`, message: 'expected a positive number' });
        for (const key of ['template', 'name'] as const) if (b[key] !== undefined && (typeof b[key] !== 'string' || (b[key] as string).length === 0)) errors.push({ path: `bridges[${i}].${key}`, message: 'expected a non-empty string' });
      });
    }
  }
  if (v.bridgeTemplates !== undefined) {
    if (!isRecord(v.bridgeTemplates)) errors.push({ path: 'bridgeTemplates', message: 'expected an object' });
    else {
      for (const [id, t] of Object.entries(v.bridgeTemplates)) {
        if (!isRecord(t) || !isRecord(t.towers)) { errors.push({ path: `bridgeTemplates.${id}`, message: 'expected { towers, scaffold, scaffoldSupport }' }); continue; }
        for (const k of ['fromLeft', 'fromRight', 'toLeft', 'toRight']) if (t.towers[k] !== null && typeof t.towers[k] !== 'string') errors.push({ path: `bridgeTemplates.${id}.towers.${k}`, message: 'expected an object id or null' });
        for (const k of ['scaffold', 'scaffoldSupport']) if (t[k] !== null && typeof t[k] !== 'string') errors.push({ path: `bridgeTemplates.${id}.${k}`, message: 'expected an object id or null' });
      }
    }
  }
  return errors.length === 0 ? { ok: true, errors, value: v as unknown as SimMapV0 } : { ok: false, errors };
}
