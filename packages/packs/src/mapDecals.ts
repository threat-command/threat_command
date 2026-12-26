// Map-placed ground decals (Map 01 build plan, slice S3): authored marks on the ground (craters, rubble, tyre tracks, mud) that live in the map source's optional `decals`
// list. Look only: the sim never reads them and `logicHash` never covers them. The catalogue of kinds is the one list the validator, the atlas generator
// (tools/world/make-generic-look.ts) and the client layer share; the skin ships the same list as `decals.json` (`gen.decal-kinds/0`) beside the atlas picture.
import type { PtV0 } from './mapSrc';

/** Most decals one map may carry, and most points one strip may have. A shared `.tcmap` is untrusted: the caps bound what the client builds from it. */
export const MAX_MAP_DECALS = 2000;
export const MAX_STRIP_POINTS = 64;

/** A stamp is one rotated rectangle of the atlas laid on the ground; a strip is a ribbon of one atlas rectangle repeated along a polyline (its V runs along the line). */
export type MapDecalShape = 'stamp' | 'strip';

export interface MapDecalKindV0 {
  id: string;
  shape: MapDecalShape;
  /** The atlas rectangle in pixels: x, y, width, height. */
  rect: [number, number, number, number];
  /** A stamp's default world size [width, height]; a strip's [width, length of one repeat]. */
  size: [number, number];
  /** Dropped on the lowest quality rung (small marks that add detail, not story). */
  fine: boolean;
}

export interface MapDecalKindsV0 {
  schema: 'gen.decal-kinds/0';
  /** The atlas picture in the skin pack and its size in pixels. */
  atlas: { texture: string; size: [number, number] };
  kinds: MapDecalKindV0[];
}

/** The atlas picture's path in the skin pack and its size; every kind sits in it with a gutter of 4 transparent pixels around it. */
export const MAP_DECAL_ATLAS = { texture: 'textures/map-decals.png', size: [512, 512] as [number, number] };

const k = (id: string, shape: MapDecalShape, rect: [number, number, number, number], size: [number, number], fine: boolean): MapDecalKindV0 => ({ id, shape, rect, size, fine });

/** The kinds of the v1 catalogue. */
export const MAP_DECAL_KINDS: readonly MapDecalKindV0[] = [
  k('crater-s', 'stamp', [4, 4, 120, 120], [18, 18], false),
  k('crater-m', 'stamp', [132, 4, 120, 120], [32, 32], false),
  k('crater-l', 'stamp', [260, 4, 248, 248], [60, 60], false),
  k('scorch-ring', 'stamp', [4, 132, 120, 120], [36, 36], false),
  k('mud-apron', 'stamp', [132, 132, 120, 120], [40, 40], false),
  k('rubble-spill', 'stamp', [4, 260, 120, 120], [30, 30], false),
  k('oil-stain', 'stamp', [132, 260, 120, 120], [14, 14], true),
  k('worn-patch', 'stamp', [260, 260, 120, 120], [44, 44], true),
  k('tyre-track', 'strip', [388, 260, 56, 120], [8, 24], false),
  k('tread-rut', 'strip', [452, 260, 56, 120], [10, 24], false),
  k('ground-cable', 'strip', [4, 388, 56, 120], [3, 24], true),
];

export const MAP_DECAL_KIND_IDS: ReadonlySet<string> = new Set(MAP_DECAL_KINDS.map((x) => x.id));

/** The pack document the skin ships beside the atlas. */
export function decalKindsDocument(): MapDecalKindsV0 {
  return { schema: 'gen.decal-kinds/0', atlas: { texture: MAP_DECAL_ATLAS.texture, size: [...MAP_DECAL_ATLAS.size] }, kinds: MAP_DECAL_KINDS.map((x) => ({ ...x, rect: [...x.rect], size: [...x.size] })) };
}

/** A stamp: `size` is [width, height] along the decal's own axes, `angle` radians counter-clockwise (sim x east, y north), `alpha` 0..1 scales the mark's strength. */
export interface MapSrcDecalStampV0 { uid: string; kind: string; pos: PtV0; angle: number; size: PtV0; alpha: number }
/** A strip: a ribbon `width` wide along `points`. */
export interface MapSrcDecalStripV0 { uid: string; kind: string; points: PtV0[]; width: number; alpha: number }
export type MapSrcDecalV0 = MapSrcDecalStampV0 | MapSrcDecalStripV0;

export const isDecalStrip = (d: MapSrcDecalV0): d is MapSrcDecalStripV0 => 'points' in d;

/** The compiled list beside the map (`maps/<slug>/decals.json`, `gen.map-decals/0`): the source's decals as they are, in order. */
export interface MapDecalsFileV0 { schema: 'gen.map-decals/0'; decals: MapSrcDecalV0[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPt = (v: unknown): v is PtV0 => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);

/** The decals of a `decals.json` document: the entries that are well formed, in order; null when the document is not a decals file. A reader of a file the compiler wrote: it does not re-validate positions. */
export function parseMapDecals(doc: unknown): MapSrcDecalV0[] | null {
  if (!isObj(doc) || doc.schema !== 'gen.map-decals/0' || !Array.isArray(doc.decals)) return null;
  const out: MapSrcDecalV0[] = [];
  for (const d of doc.decals) {
    if (out.length >= MAX_MAP_DECALS) break; // a hand-edited file: past the cap the rest is ignored, not an error
    if (!isObj(d) || typeof d.uid !== 'string' || typeof d.kind !== 'string' || !isNum(d.alpha)) continue;
    if (Array.isArray(d.points)) {
      if (d.points.length >= 2 && d.points.slice(0, MAX_STRIP_POINTS).every(isPt) && isNum(d.width)) out.push({ uid: d.uid, kind: d.kind, points: (d.points as PtV0[]).slice(0, MAX_STRIP_POINTS), width: d.width, alpha: d.alpha });
    } else if (isPt(d.pos) && isNum(d.angle) && isPt(d.size)) out.push({ uid: d.uid, kind: d.kind, pos: d.pos, angle: d.angle, size: d.size, alpha: d.alpha });
  }
  return out;
}

/** The kinds a skin's `decals.json` says: an entry that is not a kind is skipped; null when the document is not a catalogue. */
export function parseDecalKinds(doc: unknown): MapDecalKindsV0 | null {
  if (!isObj(doc) || doc.schema !== 'gen.decal-kinds/0' || !Array.isArray(doc.kinds) || !isObj(doc.atlas) || typeof doc.atlas.texture !== 'string' || !Array.isArray(doc.atlas.size)) return null;
  const size = doc.atlas.size as unknown[];
  if (size.length !== 2 || !isNum(size[0]) || !isNum(size[1])) return null;
  const kinds: MapDecalKindV0[] = [];
  for (const x of doc.kinds) {
    if (!isObj(x) || typeof x.id !== 'string' || (x.shape !== 'stamp' && x.shape !== 'strip') || !Array.isArray(x.rect) || x.rect.length !== 4 || !x.rect.every(isNum) || !isPt(x.size)) continue;
    kinds.push({ id: x.id, shape: x.shape, rect: x.rect as [number, number, number, number], size: x.size, fine: x.fine === true });
  }
  return { schema: 'gen.decal-kinds/0', atlas: { texture: doc.atlas.texture, size: [size[0], size[1]] }, kinds };
}
