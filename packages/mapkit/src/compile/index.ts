// The map compiler (docs/plans/maps-2050.md 3.3): `gen.map-src/0` -> the runtime `gen.map/4` pack the engine already plays. Heights are rounded once to the runtime byte,
// paint becomes EA's per-cell blends, cliffs come from slope plus the passability overrides, the AI's paths and perimeters are derived from the stored lane graph on the
// compiled terrain (unless locked), and the three content hashes are computed. The sim, renderer and importer read the result unchanged.

import { encodePngRaw } from '@threat-command/formats';
import type { Deflate } from '@threat-command/formats';
import { seasonOf, validateMapSrc } from '@threat-command/packs';
import type { BridgeTemplateV0, MapAreaV1, MapBridgeV3, MapLookV1, MapPaletteV0, MapRoadV3, MapSrcDecalV0, MapSrcDecorV0, MapSrcRoadV0, MapSrcV0, MapV4, PtV0, RoadTypesV0 } from '@threat-command/packs';
import { fromMapPack } from '@threat-command/sim';
import type { MapPackInput } from '@threat-command/sim';
import { canonicalJson, sortedJson } from '../json/canonical';
import { sha256Hex, utf8 } from '../hash';
import { PASS_BLOCK, PASS_OPEN, encodeFolder } from '../source/folder';
import type { MapSrcFolder } from '../source/folder';
import { renderPreview } from '../preview';
import { deriveAi } from './ai';
import type { DerivedAi } from './ai';
import { deriveCells } from './paint';
import type { PaintStats } from './paint';

export const CLIFF_SLOPE_LIMIT = 9.8;
export const HEIGHT_STEP = 0.625;

export interface CompileOptions {
  /** The game's palette: needed to derive the AI data (its path labels and build-list radius). Without one, an `ai.auto` map keeps only what its `ai` lists hold. */
  palette?: MapPaletteV0;
  /** The world pack's `roads.json`: the road and bridge templates the map's roads name. Without it each used road type gets a texture-less entry of the default width. */
  roadTypes?: RoadTypesV0;
}

/** The bridge template the compiler makes up for a bridge whose template the world pack does not list: a 60-wide deck (minY -30, maxY 30), no model, no towers. */
export function defaultBridgeTemplate(id: string): BridgeTemplateV0 {
  return {
    id, scale: 1, radarColor: [120, 120, 120], models: { pristine: null, damaged: null, reallyDamaged: null, broken: null }, minY: -30, maxY: 30,
    towers: { fromLeft: null, fromRight: null, toLeft: null, toRight: null }, scaffold: null, scaffoldSupport: null, transitionEffectsHeight: 0, numFxPerType: 0,
  };
}

/** Width of a road type the compiler had to make up (world units): the world pack's own entry replaces it. */
export const DEFAULT_ROAD_WIDTH = 30;

export interface CompiledMap {
  id: string;
  /** The runtime `map.json` (gen.map/4). */
  map: MapV4;
  look: MapLookV1;
  /** North-first, `samplesX * samplesY`, as the runtime images. */
  heights: Uint8Array;
  cliffs: Uint8Array;
  /** RGBA16, north-first, `(samplesX - 1) * (samplesY - 1) * 4` samples. */
  cells: Uint16Array;
  roads: RoadTypesV0;
  logicHash: string;
  lookHash: string;
  sourceHash: string;
  paint: PaintStats;
  ai: DerivedAi;
  /** The authored ground decals of the source (look only; empty for a map without any). Written as `maps/<slug>/decals.json` when there are some. */
  decals: MapSrcDecalV0[];
  /** The authored scenery of the source (render only; empty for a map without any). Written as `maps/<slug>/decor.json` when there are some. */
  decor: MapSrcDecorV0[];
  /** World positions of the source objects marked `waterLocked` (empty for a map without any); pass it to `analyze` as `AnalyzeInput.waterLocked`. */
  waterLocked: PtV0[];
  /** What `fromMapPack` / `SimSetup.map` take. */
  mapInput(): MapPackInput;
  /** The pack files at their pack paths (`maps/<id>/map.json` ...), for a `PackSource`. */
  packFiles(opts?: { deflate?: Deflate }): Record<string, Uint8Array>;
}

const flipRows = <T extends Uint8Array | Uint16Array>(a: T, w: number, h: number, per = 1): T => {
  const out = new (a.constructor as new (n: number) => T)(a.length);
  for (let y = 0; y < h; y++) out.set(a.subarray(y * w * per, (y + 1) * w * per), (h - 1 - y) * w * per);
  return out;
};

/** The height byte of a 16-bit source sample: `clamp(round(v / 256), 0, 255)`. */
export const heightByte = (v: number): number => Math.min(255, Math.max(0, Math.round(v / 256)));

/** The pack directory name of a map id: ids are `a.b-c`, directories are the part after the first dot (or the whole id). */
export const slugOf = (id: string): string => id.replace(/[^a-z0-9._-]/g, '-');

const PLAYER_COLORS = ['#ffffff', '#ffffff', '#3b6fe0', '#d93a3a', '#3fb04a', '#e0b526', '#9b47c9', '#2fb5b5', '#e07a26', '#bfbfbf'];

const LIGHT = { ambient: [0.45, 0.45, 0.5] as [number, number, number], diffuse: [0.8, 0.78, 0.7] as [number, number, number], direction: [-0.5, 0.4, -0.76] as [number, number, number] };
const LIGHTS = (): { terrain: (typeof LIGHT)[]; objects: (typeof LIGHT)[] } => ({ terrain: [LIGHT, LIGHT, LIGHT], objects: [LIGHT, LIGHT, LIGHT] });

const r3 = (n: number): number => Math.round(n * 1000) / 1000;

const ANGLED_COS = 0.5; // a corner that turns the road by more than 60 degrees is drawn angled (cos 60)
const JOIN_TOL = 2;

function distToSeg(p: PtV0, a: PtV0, b: PtV0): number {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2));
  const dx = p[0] - (a[0] + vx * t);
  const dy = p[1] - (a[1] + vy * t);
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Road polylines to the runtime's segment pairs (docs/plans/maps-2050.md 3.3): every consecutive pair of points is a segment; a corner that turns the road by more than 60 degrees
 * is `angled` at both of its segments; an end that meets another road (a point or a segment of a DIFFERENT polyline, within 2 units) gets `join`. `roadJunctions.ts` then draws
 * them as EA does.
 */
export function roadSegments(roads: readonly MapSrcRoadV0[]): MapRoadV3[] {
  const out: MapRoadV3[] = [];
  roads.forEach((r, ri) => {
    const pts = r.points;
    const meets = (p: PtV0): boolean => roads.some((o, oi) => oi !== ri && o.points.some((q, qi) => (qi + 1 < o.points.length ? distToSeg(p, q, o.points[qi + 1] as PtV0) : Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1])) <= JOIN_TOL));
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i] as PtV0;
      const b = pts[i + 1] as PtV0;
      const angledAt = (k: number): boolean => {
        if (k <= 0 || k >= pts.length - 1) return false;
        const p = pts[k - 1] as PtV0;
        const q = pts[k] as PtV0;
        const n = pts[k + 1] as PtV0;
        const d1x = q[0] - p[0]; const d1y = q[1] - p[1]; const d2x = n[0] - q[0]; const d2y = n[1] - q[1];
        const l = Math.sqrt(d1x * d1x + d1y * d1y) * Math.sqrt(d2x * d2x + d2y * d2y);
        return l > 0 && (d1x * d2x + d1y * d2y) / l < ANGLED_COS;
      };
      out.push({ type: r.type, from: [a[0], a[1]], to: [b[0], b[1]], angled: [angledAt(i), angledAt(i + 1)], join: [i === 0 && meets(a), i + 2 === pts.length && meets(b)], tight: r.tight });
    }
  });
  return out;
}

/** The compiled runtime document, with the AI data and without the hashes (they are over this). */
function buildDoc(src: MapSrcV0, ai: DerivedAi, dirPrefix: string): MapV4 {
  const g = src.grid;
  const cellsX = g.samplesX - 1 - 2 * g.border;
  const cellsY = g.samplesY - 1 - 2 * g.border;
  // runtime players: 0 neutral, 1 civilian, then one per start; one team each, same index
  const names = ['neutral', 'civilian', ...src.players.map((_, i) => `player${i + 1}`)];
  const teamIndex = (owner: string): number => (owner === 'neutral' ? 0 : owner === 'civilian' ? 1 : Number(owner.slice('player'.length)) + 1);
  const waypoints: MapV4['waypoints'] = [];
  let nextId = 1;
  for (const p of ai.paths) {
    const ids = p.points.map(() => nextId++);
    p.points.forEach((pt, i) => waypoints.push({ id: ids[i] as number, name: `${p.name}_${String(i).padStart(2, '0')}`, position: [r3(pt[0]), r3(pt[1]), 0], labels: [p.name], biDirectional: false, links: i + 1 < ids.length ? [ids[i + 1] as number] : [] }));
  }
  const areas: MapAreaV1[] = ai.areas.map((a) => ({ name: a.name, points: a.points.map((p) => [r3(p[0]), r3(p[1])] as [number, number]), water: false, river: false }));
  return {
    schema: 'gen.map/4',
    id: src.meta.id,
    label: src.meta.title,
    grid: { samplesX: g.samplesX, samplesY: g.samplesY, cellSize: 10, heightStep: HEIGHT_STEP, border: g.border },
    heights: `${dirPrefix}height.png`,
    cliffs: `${dirPrefix}cliffs.png`,
    boundaries: [[cellsX, cellsY]],
    weather: src.meta.weather,
    players: names.map((name) => ({ name, faction: null, human: false, color: null })),
    teams: names.map((_, i) => ({ name: `team${i}`, player: i })),
    startPositions: src.players.map((p) => [p.start[0], p.start[1], 0] as [number, number, number]),
    waypoints,
    objects: src.objects.map((o) => ({
      object: o.template, position: [o.pos[0], o.pos[1], o.z] as [number, number, number], angle: o.angle, team: teamIndex(o.owner), name: o.name,
      health: null, snowModels: null, nightModels: null, mirror: false, unmapped: [],
      ...(o.scale === undefined ? {} : { scale: o.scale }),
    })),
    waterAreas: src.water.map((w) => ({
      name: w.uid, kind: w.kind, height: w.height, riverStart: w.kind === 'river' ? (w.riverStart ?? 0) : null,
      points: w.points.map((p) => [p[0], p[1], w.height] as [number, number, number]),
    })),
    deferred: { roads: 0, bridges: 0, scorches: 0, lights: 0, unresolved: [], scriptsBytes: 0 },
    unmapped: [],
    areas,
    civilianPlayer: 'civilian',
    roads: roadSegments(src.roads),
    bridges: src.bridges.map((b): MapBridgeV3 => ({ template: b.template, from: [b.from[0], b.from[1]], to: [b.to[0], b.to[1]], name: b.name, health: null, ...(b.overpass === true ? { overpass: true } : {}) })),
    meta: { title: src.meta.title, author: src.meta.author, description: src.meta.description, sizeClass: src.meta.sizeClass, biome: src.meta.biome, generated: src.meta.lineage.generator !== null, lineage: src.meta.lineage, logicHash: null, lookHash: null, sourceHash: null, ...(seasonOf(src.meta.season) === 'summer' ? {} : { season: seasonOf(src.meta.season) }) },
  };
}

/** The fields of the compiled document the logic identity covers: everything the sim can see, never `meta` or the label (a rename keeps a replay valid). */
export function logicFields(map: MapV4): unknown {
  return {
    grid: map.grid, boundaries: map.boundaries, players: map.players, teams: map.teams, startPositions: map.startPositions, waypoints: map.waypoints,
    objects: map.objects.map(({ object, position, angle, team, name, scale }) => ({ object, position, angle, team, name, ...(scale === undefined ? {} : { scale }) })), waterAreas: map.waterAreas, areas: map.areas,
    civilianPlayer: map.civilianPlayer, roads: map.roads, bridges: map.bridges,
  };
}

/** `logicHash`: SHA-256 over `"gen.map-logic/0\n"`, the sorted-key JSON of the logic fields, the decoded height bytes and the decoded cliff bits. */
export async function logicHashOf(map: MapV4, heights: Uint8Array, cliffs: Uint8Array): Promise<string> {
  const bits = new Uint8Array(cliffs.length);
  for (let i = 0; i < cliffs.length; i++) bits[i] = cliffs[i] === 255 ? 1 : 0;
  return sha256Hex(utf8('gen.map-logic/0\n'), utf8(sortedJson(logicFields(map))), utf8('\n'), heights, bits);
}

/** The hash of a source folder: the sorted file names, lengths and bytes of the document and the three rasters as they are in memory (not as PNG bytes). */
export async function sourceHashOf(f: MapSrcFolder): Promise<string> {
  const doc = utf8(canonicalJson(f.doc));
  // 16-bit samples are hashed little-endian-independent: expand to two bytes high first
  const h = new Uint8Array(f.height.length * 2);
  for (let i = 0; i < f.height.length; i++) { h[i * 2] = (f.height[i] as number) >> 8; h[i * 2 + 1] = (f.height[i] as number) & 255; }
  const lens = utf8(`height.png:${h.length};map.json:${doc.length};paint.png:${f.paint.length};passability.png:${f.passability.length}\n`);
  return sha256Hex(lens, h, doc, f.paint, f.passability);
}

/**
 * The cliff bit of every cell, south-first, in the layout of `cliffs.png` (one byte per SAMPLE: cell (i, j) is at `j * samplesX + i`, 255 = cliff): forced impassable, else (not forced
 * passable and the corner spread of the RUNTIME heights exceeds the EA limit). The compiler and the generator's passability pass share it, so the generator sees exactly what the sim will.
 */
export function cliffBits(height: Uint16Array, passability: Uint8Array, sx: number, sy: number): Uint8Array {
  const cx = sx - 1;
  const cy = sy - 1;
  const out = new Uint8Array(sx * sy);
  const h8 = new Uint8Array(sx * sy);
  for (let i = 0; i < h8.length; i++) h8[i] = heightByte(height[i] as number);
  for (let j = 0; j < cy; j++) {
    for (let i = 0; i < cx; i++) {
      const o = passability[j * cx + i] as number;
      let cliff = o === PASS_BLOCK;
      if (!cliff && o !== PASS_OPEN) {
        const a = h8[j * sx + i] as number;
        const b = h8[j * sx + i + 1] as number;
        const c = h8[(j + 1) * sx + i] as number;
        const d = h8[(j + 1) * sx + i + 1] as number;
        cliff = (Math.max(a, b, c, d) - Math.min(a, b, c, d)) * HEIGHT_STEP > CLIFF_SLOPE_LIMIT;
      }
      if (cliff) out[j * sx + i] = 255;
    }
  }
  return out;
}

/** Compiles a source folder. Throws with the fault paths when the document does not validate. */
export async function compile(folder: MapSrcFolder, opts: CompileOptions = {}): Promise<CompiledMap> {
  const out = compileCore(folder, opts);
  const logicHash = await logicHashOf(out.map, out.heights, out.cliffs);
  // the authored ground decals are look: in `lookHash` only when there are some (an existing map's look identity is byte for byte what it was), never in `logicHash`
  const decalPart = out.decals.length === 0 ? [] : [utf8('gen.map-decals/0\n'), utf8(sortedJson(out.decals)), utf8('\n')];
  // the authored scenery is look too: in `lookHash` only when there is some, never in `logicHash`
  const decorPart = out.decor.length === 0 ? [] : [utf8('gen.map-decor/0\n'), utf8(sortedJson(out.decor)), utf8('\n')];
  // the season is look: in `lookHash` only when the map has one that is not summer (the look every map had before seasons), never in `logicHash`
  const seasonPart = out.map.meta.season === undefined ? [] : [utf8(`gen.map-season/0\n${out.map.meta.season}\n`)];
  const lookHash = await sha256Hex(utf8('gen.map-look-hash/0\n'), utf8(sortedJson({ ...out.look, id: undefined })), utf8('\n'), new Uint8Array(out.cells.buffer, out.cells.byteOffset, out.cells.byteLength).slice(), ...decalPart, ...decorPart, ...seasonPart);
  const sourceHash = await sourceHashOf(folder);
  out.logicHash = logicHash;
  out.lookHash = lookHash;
  out.sourceHash = sourceHash;
  out.map.meta.logicHash = logicHash;
  out.map.meta.lookHash = lookHash;
  out.map.meta.sourceHash = sourceHash;
  return out;
}

/**
 * The compiler without the hashes (synchronous: SHA-256 is the only asynchronous step). The generator's retry loop and the analyser use it; `logicHash`, `lookHash` and
 * `sourceHash` are empty strings until `compile` fills them.
 */
export function compileCore(folder: MapSrcFolder, opts: CompileOptions = {}): CompiledMap {
  const src = folder.doc;
  const v = validateMapSrc(src);
  if (!v.ok) throw new Error(`map source ${src.meta?.id ?? '?'} is invalid: ${v.errors.slice(0, 5).map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  const { samplesX: sx, samplesY: sy } = src.grid;
  const cx = sx - 1;
  const cy = sy - 1;
  if (folder.height.length !== sx * sy || folder.paint.length !== sx * sy || folder.passability.length !== cx * cy) throw new Error(`map source ${src.meta.id}: raster sizes do not match grid ${sx} x ${sy}`);
  for (let i = 0; i < folder.paint.length; i++) {
    const p = folder.paint[i] as number;
    if (p !== 255 && p >= src.textures.length) throw new Error(`map source ${src.meta.id}: paint.png sample ${i % sx},${Math.floor(i / sx)} uses texture ${p}, the list has ${src.textures.length}`);
  }

  // heights (south-first for the work below, north-first for the pack)
  const h8South = new Uint8Array(sx * sy);
  for (let i = 0; i < h8South.length; i++) h8South[i] = heightByte(folder.height[i] as number);

  // cliffs: force-block, else (not force-open and the corner spread of the runtime heights exceeds the EA limit)
  const cliffSouth = cliffBits(folder.height, folder.passability, sx, sy);

  const paint: PaintStats = { approximated: 0, dropped: 0 };
  const cellsSouth = deriveCells(folder.paint, h8South, sx, sy, src.textures.length, paint);

  const heights = flipRows(h8South, sx, sy);
  const cliffs = flipRows(cliffSouth, sx, sy);
  const cells = flipRows(cellsSouth, cx, cy, 4);

  const slug = slugOf(src.meta.id);
  const dir = `maps/${slug}/`;
  // the road and bridge templates the map names: the world pack's own, else made up (a bridge the pack does not list gets the default 60-wide deck)
  const used = [...new Set(src.roads.map((r) => r.type))].sort();
  const given = new Map((opts.roadTypes?.roads ?? []).map((r) => [r.id, r] as const));
  const bridgesGiven = new Map((opts.roadTypes?.bridges ?? []).map((b) => [b.id, b] as const));
  const usedBridges = [...new Set(src.bridges.map((b) => b.template))].sort();
  const roads: RoadTypesV0 = {
    schema: 'gen.roads/0',
    roads: used.map((id) => given.get(id) ?? { id, texture: null, width: DEFAULT_ROAD_WIDTH, widthInTexture: 1 }),
    bridges: [...(opts.roadTypes?.bridges ?? []), ...usedBridges.filter((id) => !bridgesGiven.has(id)).map(defaultBridgeTemplate)],
  };
  // the AI data: a base compile first (no AI), because the derivation runs the sim's own A* over the compiled terrain
  const emptyAi: DerivedAi = { paths: [], areas: [], issues: [] };
  const baseMap = buildDoc(src, emptyAi, dir);
  let ai = emptyAi;
  if (src.ai.auto || src.ai.paths.length > 0 || src.ai.areas.length > 0) {
    const terrain = fromMapPack({ map: baseMap, heights, cliffs, roads });
    ai = deriveAi(src, terrain, opts.palette ?? null);
  }
  const map = buildDoc(src, ai, dir);
  const look: MapLookV1 = {
    schema: 'gen.map-look/1',
    id: src.meta.id,
    cells: `${dir}cells.png`,
    textures: src.textures.map((t) => ({ type: t.type, tilesAcross: t.tilesAcross })),
    cliffUvs: [],
    timeOfDay: src.meta.timeOfDay,
    lighting: { morning: LIGHTS(), afternoon: LIGHTS(), evening: LIGHTS(), night: LIGHTS() },
    shadowColor: null,
    water: { minOpacity: 0.5, transparentDepth: 3, color: null, texture: null, additive: null },
    playerColors: map.players.map((_, i) => PLAYER_COLORS[Math.min(i, PLAYER_COLORS.length - 1)] as string),
    macroTexture: 'terrain/macro.png',
    weather: null,
  };
  // the river courses for the look (flow scrolling), beside the map: `maps/<slug>/rivers.json` (`gen.map-rivers/0`); absent when the map has no river
  const courses = src.water.filter((w) => w.flow !== undefined).map((w) => ({ water: w.uid, ...(w.flow as NonNullable<typeof w.flow>) }));
  const riversFile = courses.length === 0 ? {} : { [`${dir}rivers.json`]: utf8(`${JSON.stringify({ schema: 'gen.map-rivers/0', rivers: courses }, null, 2)}\n`) };
  // the authored ground decals, beside the map as the rivers are: `maps/<slug>/decals.json` (`gen.map-decals/0`); absent when the map has none
  const decals = structuredClone(src.decals ?? []);
  const decalsFile = decals.length === 0 ? {} : { [`${dir}decals.json`]: utf8(`${JSON.stringify({ schema: 'gen.map-decals/0', decals }, null, 2)}\n`) };
  // the authored scenery, beside the map: `maps/<slug>/decor.json` (`gen.map-decor/0`, compact: thousands of pieces); absent when the map has none
  const decor = structuredClone(src.decor ?? []);
  const decorFile = decor.length === 0 ? {} : { [`${dir}decor.json`]: utf8(`${JSON.stringify({ schema: 'gen.map-decor/0', decor })}\n`) };
  const out: CompiledMap = {
    id: src.meta.id, map, look, heights, cliffs, cells, roads, logicHash: '', lookHash: '', sourceHash: '', paint, ai, decals, decor,
    waterLocked: src.objects.filter((o) => o.waterLocked === true).map((o) => [o.pos[0], o.pos[1]] as PtV0),
    mapInput: () => ({ map, heights, cliffs, roads }),
    packFiles(o = {}) {
      const d = o.deflate === undefined ? {} : { deflate: o.deflate };
      return {
        [`${dir}map.json`]: utf8(`${JSON.stringify(map, null, 2)}\n`),
        [`${dir}look.json`]: utf8(`${JSON.stringify(look, null, 2)}\n`),
        [`${dir}height.png`]: encodePngRaw({ width: sx, height: sy, channels: 1, bitDepth: 8, data: heights }, d),
        [`${dir}cliffs.png`]: encodePngRaw({ width: sx, height: sy, channels: 1, bitDepth: 8, data: cliffs }, d),
        [`${dir}cells.png`]: encodePngRaw({ width: cx, height: cy, channels: 4, bitDepth: 16, data: cells }, d),
        [`${dir}preview.png`]: renderPreview(folder, { ...(opts.palette === undefined ? {} : { palette: opts.palette }), ...d }),
        'roads.json': utf8(`${JSON.stringify(roads, null, 2)}\n`),
        ...riversFile,
        ...decalsFile,
        ...decorFile,
      };
    },
  };
  return out;
}

export { encodeFolder };
export type { PtV0 };
