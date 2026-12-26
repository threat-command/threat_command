// The `.tcmap` share file (docs/plans/maps-2050.md 7): one POSIX ustar of
//   tcmap.json   gen.map-share/0: id, title, author, logicHash, sourceHash, engineMin, requires
//   map.json height.png paint.png passability.png   the source folder as the editor saved it
//   preview.png  the derived preview (optional on import, always written)
// Import is the one untrusted input of the map system. Nothing is read past a bound that was checked first, nothing is written by this module, and the order of the checks is
// cheap first: size and entry count, member names, JSON and PNG only, the manifest, the PNG headers against `grid` BEFORE any decoding, the full source validation, the content
// this game has, and last the hash of the source against the manifest's.

import { validateMapShare, validateMapSrc } from '@threat-command/packs';
import type { MapShareV0, MapSrcV0 } from '@threat-command/packs';
import { sourceHashOf } from '../compile';
import { decodeFolder } from '../source/folder';
import { renderPreview } from '../preview';
import type { MapPaletteV0 } from '@threat-command/packs';
import { MEMBER_NAME, TCMAP_LIMITS, readTar, writeTar } from './tar';
import type { TarLimits } from './tar';
import { TarError } from './tar';

export const TCMAP_MEMBERS = ['tcmap.json', 'map.json', 'height.png', 'paint.png', 'passability.png', 'preview.png'] as const;
const SOURCE_FILES = ['map.json', 'height.png', 'paint.png', 'passability.png'] as const;
/** The least engine version that reads this format (the library compares it to its own). */
export const ENGINE_MIN = '0.1.0';
/** Largest grid an imported map may claim, samples a side: far above the XL preset (541), far below a decompression bomb. */
export const MAX_GRID = 1100;

const enc = new TextEncoder();
const dec = new TextDecoder();

export class ShareError extends Error {
  constructor(message: string) { super(message); this.name = 'ShareError'; }
}

/** What this game has: an import naming anything else is refused as made for another game or a newer version. */
export interface ShareContext {
  templates?: ReadonlySet<string>;
  terrainTypes?: ReadonlySet<string>;
  /** The palette ids this game offers; a map requiring another is refused. */
  palettes?: ReadonlySet<string>;
  limits?: TarLimits;
}

/** Width and height of a PNG from its header, or null when the bytes do not start like one. */
export function pngSize(b: Uint8Array): { width: number; height: number } | null {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (b.length < 24 || sig.some((v, i) => b[i] !== v) || dec.decode(b.subarray(12, 16)) !== 'IHDR') return null;
  const be = (o: number): number => (((b[o] as number) << 24) | ((b[o + 1] as number) << 16) | ((b[o + 2] as number) << 8) | (b[o + 3] as number)) >>> 0;
  return { width: be(16), height: be(20) };
}

export interface PackInput {
  /** The source folder's files: map.json, height.png, paint.png, passability.png. */
  files: Readonly<Record<string, Uint8Array>>;
  title: string;
  logicHash: string;
  sourceHash: string;
  /** For the preview's supply and tech dots. */
  palette?: MapPaletteV0;
  deflate?: (b: Uint8Array) => Uint8Array;
}

/** Packs a source folder into `.tcmap` bytes (the same files always give the same bytes, apart from the preview's compression). */
export async function packTcmap(inp: PackInput): Promise<Uint8Array> {
  for (const n of SOURCE_FILES) if (inp.files[n] === undefined) throw new ShareError(`the map has no ${n}`);
  const folder = await decodeFolder(inp.files);
  const doc = folder.doc;
  const manifest: MapShareV0 = { schema: 'gen.map-share/0', id: doc.meta.id, title: inp.title, author: doc.meta.author, logicHash: inp.logicHash, sourceHash: inp.sourceHash, engineMin: ENGINE_MIN, requires: doc.meta.requires };
  const members: Record<string, Uint8Array> = { 'tcmap.json': enc.encode(`${JSON.stringify(manifest, null, 2)}\n`) };
  for (const n of SOURCE_FILES) members[n] = inp.files[n] as Uint8Array;
  members['preview.png'] = renderPreview(folder, { ...(inp.palette === undefined ? {} : { palette: inp.palette }), ...(inp.deflate === undefined ? {} : { deflate: inp.deflate }) });
  return writeTar(members);
}

export interface Unpacked {
  manifest: MapShareV0;
  /** map.json and the three rasters, as written. */
  files: Record<string, Uint8Array>;
  title: string;
  preview: Uint8Array | null;
}

const list = (xs: readonly string[]): string => xs.slice(0, 5).join(', ') + (xs.length > 5 ? `, and ${xs.length - 5} more` : '');

/** Validates untrusted `.tcmap` bytes and returns the source files. Throws a `ShareError` (or `TarError`) with a message the player can read; nothing is written anywhere. */
export async function unpackTcmap(bytes: Uint8Array, ctx: ShareContext = {}): Promise<Unpacked> {
  const members = readTar(bytes, ctx.limits ?? TCMAP_LIMITS);
  for (const n of Object.keys(members)) {
    if (!MEMBER_NAME.test(n)) throw new ShareError(`the file holds a member named "${n}"`);
    if (!(TCMAP_MEMBERS as readonly string[]).includes(n)) throw new ShareError(`the file holds "${n}", which a map file does not (only JSON and PNG files of the map are accepted)`);
  }
  for (const n of ['tcmap.json', ...SOURCE_FILES]) if (members[n] === undefined) throw new ShareError(`the file has no ${n}`);
  const parse = (name: string): unknown => { try { return JSON.parse(dec.decode(members[name] as Uint8Array)); } catch { throw new ShareError(`${name} is not valid JSON`); } };
  const mv = validateMapShare(parse('tcmap.json'));
  if (!mv.ok) throw new ShareError(`tcmap.json is not a map manifest: ${mv.errors[0]?.path} ${mv.errors[0]?.message}`);
  const manifest = mv.value as MapShareV0;
  const raw = parse('map.json') as { grid?: { samplesX?: unknown; samplesY?: unknown } };
  const gx = raw.grid?.samplesX;
  const gy = raw.grid?.samplesY;
  if (typeof gx !== 'number' || typeof gy !== 'number' || !Number.isInteger(gx) || !Number.isInteger(gy) || gx < 2 || gy < 2 || gx > MAX_GRID || gy > MAX_GRID) throw new ShareError(`the map's grid is missing or larger than ${MAX_GRID} samples a side`);
  // the PNG headers must say what the grid says, before anything is decoded
  const want: [string, number, number][] = [['height.png', gx, gy], ['paint.png', gx, gy], ['passability.png', gx - 1, gy - 1]];
  for (const [n, w, h] of want) {
    const sz = pngSize(members[n] as Uint8Array);
    if (sz === null) throw new ShareError(`${n} is not a PNG image`);
    if (sz.width !== w || sz.height !== h) throw new ShareError(`${n} is ${sz.width} x ${sz.height} but the map's grid needs ${w} x ${h}`);
  }
  const preview = members['preview.png'] ?? null;
  if (preview !== null && pngSize(preview) === null) throw new ShareError('preview.png is not a PNG image');
  if (preview !== null) { const p = pngSize(preview) as { width: number; height: number }; if (p.width > 2048 || p.height > 2048) throw new ShareError('preview.png is far larger than a preview'); }
  const v = validateMapSrc(raw, { ...(ctx.templates === undefined ? {} : { templates: ctx.templates }), ...(ctx.terrainTypes === undefined ? {} : { terrainTypes: ctx.terrainTypes }) });
  if (!v.ok) {
    const unknown = v.errors.filter((e) => /unknown (template|terrain type)/.test(e.message)).map((e) => e.message.replace(/^unknown (template|terrain type) /, ''));
    if (unknown.length > 0) throw new ShareError(`this map was made for a newer version or a different game: it uses ${list([...new Set(unknown)])}, which this game does not have`);
    throw new ShareError(`map.json does not validate: ${v.errors[0]?.path}: ${v.errors[0]?.message}`);
  }
  const doc = v.value as MapSrcV0;
  if (doc.meta.id !== manifest.id) throw new ShareError(`tcmap.json names the map "${manifest.id}" but map.json is "${doc.meta.id}"`);
  if (ctx.palettes !== undefined && !ctx.palettes.has(doc.meta.requires.palette)) throw new ShareError(`this map was made for the "${doc.meta.requires.palette}" game, which is not this one`);
  const files: Record<string, Uint8Array> = {};
  for (const n of SOURCE_FILES) files[n] = members[n] as Uint8Array;
  const folder = await decodeFolder(files); // checks the bit depth and the sizes again, now decoding
  for (let i = 0; i < folder.paint.length; i++) { const p = folder.paint[i] as number; if (p !== 255 && p >= doc.textures.length) throw new ShareError(`paint.png uses texture ${p}; the map lists ${doc.textures.length}`); }
  if ((await sourceHashOf(folder)) !== manifest.sourceHash) throw new ShareError('the map does not match its manifest (it was changed after it was packed, or the file is damaged)');
  return { manifest, files, title: manifest.title, preview };
}

/** The codec the player map library (`packages/client/src/store/maps.ts`, `MapShareCodec`) takes. */
export interface LibraryEntryLike { title: string; logicHash: string; sourceHash: string }
export function createShareCodec(ctx: ShareContext & { palette?: MapPaletteV0; deflate?: (b: Uint8Array) => Uint8Array } = {}): {
  pack(id: string, files: Record<string, Uint8Array>, entry: LibraryEntryLike & { id: string }): Promise<Uint8Array>;
  unpack(bytes: Uint8Array): Promise<{ files: Record<string, Uint8Array>; title: string }>;
} {
  return {
    pack: (_id, files, entry) => packTcmap({ files, title: entry.title, logicHash: entry.logicHash, sourceHash: entry.sourceHash, ...(ctx.palette === undefined ? {} : { palette: ctx.palette }), ...(ctx.deflate === undefined ? {} : { deflate: ctx.deflate }) }),
    unpack: async (bytes) => {
      try { const u = await unpackTcmap(bytes, ctx); return { files: u.files, title: u.title }; } catch (e) {
        if (e instanceof ShareError || e instanceof TarError) throw e;
        throw new ShareError(e instanceof Error ? e.message : String(e));
      }
    },
  };
}
