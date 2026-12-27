// Validator of `gen.map-src/0` (docs/formats/map-src.md). Hand-written (no table): every fault names the path of the field it is in.
// Checks the document alone; the rasters are checked by @threat-command/mapkit's `validateSource`, which also uses this.
import type { MapSrcV0, PtV0 } from './mapSrc';
import { MAP_SEASONS } from './mapSeason';
import type { ValidationIssue, ValidationResult } from './validate';
import { MAP_DECAL_KINDS, MAX_MAP_DECALS, MAX_STRIP_POINTS } from './mapDecals';
import { MAP_DECOR_TEMPLATES, MAX_DECOR_SCALE, MAX_MAP_DECOR, MAX_OBJECT_SCALE, MIN_DECOR_SCALE, MIN_OBJECT_SCALE } from './mapDecor';

export interface MapSrcContext {
  /** Ruleset object ids of the game; when given, an object whose template is not in it is a fault. */
  templates?: ReadonlySet<string>;
  /** Terrain type ids of the world pack; when given, a texture whose type is not in it is a fault. */
  terrainTypes?: ReadonlySet<string>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function cross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/** True when segments ab and cd cross at an interior point or overlap (touching at a shared end point is allowed by the caller skipping neighbours). */
function segmentsIntersect(a: PtV0, b: PtV0, c: PtV0, d: PtV0): boolean {
  const d1 = cross(c[0], c[1], d[0], d[1], a[0], a[1]);
  const d2 = cross(c[0], c[1], d[0], d[1], b[0], b[1]);
  const d3 = cross(a[0], a[1], b[0], b[1], c[0], c[1]);
  const d4 = cross(a[0], a[1], b[0], b[1], d[0], d[1]);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const on = (p: PtV0, q: PtV0, r: PtV0): boolean => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);
  return (d1 === 0 && on(c, d, a)) || (d2 === 0 && on(c, d, b)) || (d3 === 0 && on(a, b, c)) || (d4 === 0 && on(a, b, d));
}

/** True when the closed polygon crosses itself. */
export function polygonSelfIntersects(pts: readonly PtV0[]): boolean {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i] as PtV0;
    const b = pts[(i + 1) % n] as PtV0;
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue; // neighbours share an end point
      if (segmentsIntersect(a, b, pts[j] as PtV0, pts[(j + 1) % n] as PtV0)) return true;
    }
  }
  return false;
}

export function validateMapSrc(v: unknown, ctx: MapSrcContext = {}): ValidationResult<MapSrcV0> {
  const errors: ValidationIssue[] = [];
  const err = (path: string, message: string): void => void errors.push({ path, message });
  if (!isObj(v)) return { ok: false, errors: [{ path: '$', message: 'not an object' }] };
  if (v.schema !== 'gen.map-src/0') err('schema', `expected "gen.map-src/0", got ${JSON.stringify(v.schema)}`);

  const grid = isObj(v.grid) ? v.grid : null;
  const sx = grid !== null && Number.isInteger(grid.samplesX) && (grid.samplesX as number) >= 2 ? (grid.samplesX as number) : 0;
  const sy = grid !== null && Number.isInteger(grid.samplesY) && (grid.samplesY as number) >= 2 ? (grid.samplesY as number) : 0;
  const border = grid !== null && Number.isInteger(grid.border) && (grid.border as number) >= 0 ? (grid.border as number) : -1;
  if (sx === 0 || sy === 0 || border < 0) err('grid', 'needs integer samplesX >= 2, samplesY >= 2 and border >= 0');
  // playable extent in world units: from the border corner, 10 units per cell
  const maxX = (sx - 1 - 2 * border) * 10;
  const maxY = (sy - 1 - 2 * border) * 10;
  const inGrid = (p: unknown): p is PtV0 => Array.isArray(p) && p.length === 2 && isNum(p[0]) && isNum(p[1]);
  const point = (path: string, p: unknown, playable = true): void => {
    if (!inGrid(p)) { err(path, 'not a [x, y] pair of numbers'); return; }
    if (sx === 0 || sy === 0 || border < 0) return;
    // objects may stand on the border; the sample grid bounds them
    const lo = playable ? 0 : -border * 10;
    const hiX = playable ? maxX : maxX + border * 10;
    const hiY = playable ? maxY : maxY + border * 10;
    if (p[0] < lo || p[0] > hiX || p[1] < lo || p[1] > hiY) err(path, `point [${p[0]}, ${p[1]}] is outside the map (0..${maxX} x 0..${maxY})`);
  };

  const meta = isObj(v.meta) ? v.meta : null;
  if (meta === null) err('meta', 'missing');
  else {
    for (const k of ['id', 'title', 'author', 'description', 'game', 'biome']) if (typeof meta[k] !== 'string') err(`meta.${k}`, 'not a string');
    if (typeof meta.id === 'string' && !/^[a-z0-9][a-z0-9._-]*$/.test(meta.id)) err('meta.id', 'must match ^[a-z0-9][a-z0-9._-]*$');
    if (!isObj(meta.requires) || typeof meta.requires.palette !== 'string') err('meta.requires', 'needs a palette id');
    if (!['S', 'M', 'L', 'XL', 'custom'].includes(meta.sizeClass as string)) err('meta.sizeClass', 'not S, M, L, XL or custom');
    if (!['morning', 'afternoon', 'evening', 'night'].includes(meta.timeOfDay as string)) err('meta.timeOfDay', 'not a time of day');
    if (!['normal', 'snowy'].includes(meta.weather as string)) err('meta.weather', 'not normal or snowy');
    if (meta.season !== undefined && !(MAP_SEASONS as readonly unknown[]).includes(meta.season)) err('meta.season', `not ${MAP_SEASONS.join(', ')}`);
    if (!isObj(meta.lineage)) err('meta.lineage', 'missing');
  }

  const textures = Array.isArray(v.textures) ? v.textures : null;
  if (textures === null) err('textures', 'not an array');
  else {
    if (textures.length === 0 || textures.length > 254) err('textures', 'needs 1..254 entries');
    textures.forEach((t, i) => {
      if (!isObj(t) || typeof t.type !== 'string' || !Number.isInteger(t.tilesAcross) || (t.tilesAcross as number) < 1) { err(`textures[${i}]`, 'needs { type, tilesAcross >= 1 }'); return; }
      if (ctx.terrainTypes !== undefined && !ctx.terrainTypes.has(t.type)) err(`textures[${i}].type`, `unknown terrain type "${t.type}"`);
    });
  }

  const players = Array.isArray(v.players) ? v.players : null;
  if (players === null) err('players', 'not an array');
  else {
    if (players.length < 1 || players.length > 8) err('players', 'needs 1..8 starts');
    players.forEach((p, i) => { if (!isObj(p)) err(`players[${i}]`, 'not an object'); else point(`players[${i}].start`, p.start); });
  }
  const playerCount = players?.length ?? 0;

  const uids = new Set<string>();
  const uid = (path: string, u: unknown): void => {
    if (typeof u !== 'string' || u === '') { err(`${path}.uid`, 'needs a non-empty string'); return; }
    if (uids.has(u)) err(`${path}.uid`, `duplicate uid "${u}"`);
    uids.add(u);
  };

  const objects = Array.isArray(v.objects) ? v.objects : null;
  if (objects === null) err('objects', 'not an array');
  else objects.forEach((o, i) => {
    const p = `objects[${i}]`;
    if (!isObj(o)) { err(p, 'not an object'); return; }
    uid(p, o.uid);
    if (typeof o.template !== 'string') err(`${p}.template`, 'not a string');
    else if (ctx.templates !== undefined && !ctx.templates.has(o.template)) err(`${p}.template`, `unknown template "${o.template}"`);
    point(`${p}.pos`, o.pos, false);
    if (!isNum(o.z)) err(`${p}.z`, 'not a number');
    if (!isNum(o.angle)) err(`${p}.angle`, 'not a number');
    if (o.waterLocked !== undefined && typeof o.waterLocked !== 'boolean') err(`${p}.waterLocked`, 'not a boolean');
    if (o.scale !== undefined) {
      if (!isNum(o.scale) || o.scale < MIN_OBJECT_SCALE || o.scale > MAX_OBJECT_SCALE) err(`${p}.scale`, `not a number from ${MIN_OBJECT_SCALE} to ${MAX_OBJECT_SCALE}`);
      else if (typeof o.template === 'string' && !o.template.includes('.prop.')) err(`${p}.scale`, 'only a prop (a template with ".prop." in its id) takes a scale');
    }
    const owner = o.owner;
    const m = typeof owner === 'string' ? /^player(\d+)$/.exec(owner) : null;
    if (owner !== 'neutral' && owner !== 'civilian' && (m === null || Number(m[1]) < 1 || Number(m[1]) > playerCount)) err(`${p}.owner`, `"${String(owner)}" is not neutral, civilian or an existing player`);
  });

  const water = Array.isArray(v.water) ? v.water : null;
  if (water === null) err('water', 'not an array');
  else water.forEach((w, i) => {
    const p = `water[${i}]`;
    if (!isObj(w)) { err(p, 'not an object'); return; }
    uid(p, w.uid);
    if (w.kind !== 'standing' && w.kind !== 'river') err(`${p}.kind`, 'not standing or river');
    if (!isNum(w.height)) err(`${p}.height`, 'not a number');
    if (!Array.isArray(w.points) || w.points.length < 3) { err(`${p}.points`, 'needs at least 3 points'); return; }
    // water may run out over the border: a river that leaves the playable square keeps its water to the last sample
    (w.points as unknown[]).forEach((q, j) => point(`${p}.points[${j}]`, q, false));
    if ((w.points as unknown[]).every(inGrid) && polygonSelfIntersects(w.points as PtV0[])) err(`${p}.points`, 'the polygon crosses itself');
  });

  for (const key of ['roads', 'bridges'] as const) {
    const list = v[key];
    if (!Array.isArray(list)) { err(key, 'not an array'); continue; }
    list.forEach((r, i) => {
      const p = `${key}[${i}]`;
      if (!isObj(r)) { err(p, 'not an object'); return; }
      uid(p, r.uid);
      if (key === 'roads') { if (!Array.isArray(r.points) || r.points.length < 2) err(`${p}.points`, 'needs at least 2 points'); else (r.points as unknown[]).forEach((q, j) => point(`${p}.points[${j}]`, q)); }
      else { point(`${p}.from`, r.from); point(`${p}.to`, r.to); }
    });
  }

  // decals (look only): a known kind of the right shape, inside the playable area, a uid of their own, at most MAX_MAP_DECALS
  if (v.decals !== undefined) {
    if (!Array.isArray(v.decals)) err('decals', 'not an array');
    else {
      if (v.decals.length > MAX_MAP_DECALS) err('decals', `has ${v.decals.length} decals, the most a map may carry is ${MAX_MAP_DECALS}`);
      const seen = new Set<string>();
      v.decals.forEach((d, i) => {
        const p = `decals[${i}]`;
        if (!isObj(d)) { err(p, 'not an object'); return; }
        if (typeof d.uid !== 'string' || d.uid === '') err(`${p}.uid`, 'needs a non-empty string');
        else if (seen.has(d.uid)) err(`${p}.uid`, `duplicate decal uid "${d.uid}"`);
        else seen.add(d.uid);
        const kind = typeof d.kind === 'string' ? MAP_DECAL_KINDS.find((x) => x.id === d.kind) : undefined;
        if (typeof d.kind !== 'string') err(`${p}.kind`, 'not a string');
        else if (kind === undefined) err(`${p}.kind`, `unknown decal kind "${d.kind}" (known: ${MAP_DECAL_KINDS.map((x) => x.id).join(', ')})`);
        if (!isNum(d.alpha) || d.alpha < 0 || d.alpha > 1) err(`${p}.alpha`, 'not a number from 0 to 1');
        const wantStrip = kind?.shape === 'strip';
        if (kind !== undefined && wantStrip !== ('points' in d)) err(p, `a ${kind.shape} kind ("${kind.id}") needs ${wantStrip ? 'points and width' : 'pos, angle and size'}`);
        else if (wantStrip) {
          if (!isNum(d.width) || d.width <= 0 || d.width > 200) err(`${p}.width`, 'not a number above 0 and at most 200');
          if (!Array.isArray(d.points) || d.points.length < 2) err(`${p}.points`, 'needs at least 2 points');
          else if (d.points.length > MAX_STRIP_POINTS) err(`${p}.points`, `has ${d.points.length} points, a strip may have at most ${MAX_STRIP_POINTS}`);
          else (d.points as unknown[]).forEach((q, j) => point(`${p}.points[${j}]`, q));
        } else if (kind !== undefined) {
          point(`${p}.pos`, d.pos);
          if (!isNum(d.angle)) err(`${p}.angle`, 'not a number');
          if (!Array.isArray(d.size) || d.size.length !== 2 || !d.size.every((n) => isNum(n) && n > 0 && n <= 400)) err(`${p}.size`, 'not a [width, height] pair of numbers above 0 and at most 400');
        }
      });
    }
  }

  // decor (render only): a known clutter template, a position inside the playable area, a finite angle, a scale in range, a uid of its own, at most MAX_MAP_DECOR
  if (v.decor !== undefined) {
    if (!Array.isArray(v.decor)) err('decor', 'not an array');
    else {
      if (v.decor.length > MAX_MAP_DECOR) err('decor', `has ${v.decor.length} pieces, the most a map may carry is ${MAX_MAP_DECOR}`);
      const seen = new Set<string>();
      v.decor.slice(0, MAX_MAP_DECOR).forEach((d, i) => {
        const p = `decor[${i}]`;
        if (!isObj(d)) { err(p, 'not an object'); return; }
        if (typeof d.uid !== 'string' || d.uid === '') err(`${p}.uid`, 'needs a non-empty string');
        else if (seen.has(d.uid)) err(`${p}.uid`, `duplicate decor uid "${d.uid}"`);
        else seen.add(d.uid);
        if (typeof d.template !== 'string' || !MAP_DECOR_TEMPLATES.includes(d.template)) err(`${p}.template`, `not a decor template (known: ${MAP_DECOR_TEMPLATES.join(', ')})`);
        point(`${p}.pos`, d.pos);
        if (!isNum(d.angle)) err(`${p}.angle`, 'not a number');
        if (d.scale !== undefined && (!isNum(d.scale) || d.scale < MIN_DECOR_SCALE || d.scale > MAX_DECOR_SCALE)) err(`${p}.scale`, `not a number from ${MIN_DECOR_SCALE} to ${MAX_DECOR_SCALE}`);
      });
    }
  }

  const ai = isObj(v.ai) ? v.ai : null;
  if (ai === null) err('ai', 'missing');
  else {
    if (typeof ai.auto !== 'boolean') err('ai.auto', 'not a boolean');
    for (const key of ['paths', 'areas', 'lanes'] as const) {
      const list = ai[key];
      if (!Array.isArray(list)) { err(`ai.${key}`, 'not an array'); continue; }
      list.forEach((e, i) => {
        const p = `ai.${key}[${i}]`;
        if (!isObj(e)) { err(p, 'not an object'); return; }
        if (!Array.isArray(e.points) || e.points.length < (key === 'areas' ? 3 : 2)) { err(`${p}.points`, `needs at least ${key === 'areas' ? 3 : 2} points`); return; }
        (e.points as unknown[]).forEach((q, j) => point(`${p}.points[${j}]`, q));
        if (key !== 'areas' && (!Number.isInteger(e.target) || (e.target as number) < 1 || (e.target as number) > playerCount)) err(`${p}.target`, 'not the number of an existing start');
      });
    }
  }
  return errors.length === 0 ? { ok: true, errors, value: v as unknown as MapSrcV0 } : { ok: false, errors };
}
