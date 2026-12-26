// A map source folder in memory (docs/plans/maps-2050.md 3.1): the document and its three rasters, and the codec to and from the folder's files.
//
// In memory every raster is SOUTH-FIRST (index = y * samplesX + x with y counted from the south edge, the generator's and the editor's natural frame). On disk the
// PNGs are north-first, as the runtime pack's images are, so an image reads as a top-down view. The codec flips; nothing else does.

import { decodePng, encodePngRaw } from '@threat-command/formats';
import type { Deflate } from '@threat-command/formats';
import type { MapSrcV0 } from '@threat-command/packs';
import { canonicalJson } from '../json/canonical';

export interface MapSrcFolder {
  doc: MapSrcV0;
  /** 16-bit height, `samplesX * samplesY`; world units = value / 256 * 0.625. */
  height: Uint16Array;
  /** Texture index per height sample into `doc.textures`; 255 = none. `samplesX * samplesY`. */
  paint: Uint8Array;
  /** Per cell, `(samplesX - 1) * (samplesY - 1)`: 0 derive, 1 force impassable, 2 force passable. */
  passability: Uint8Array;
}

export const SRC_FILES = { doc: 'map.json', height: 'height.png', paint: 'paint.png', passability: 'passability.png' } as const;
export const NO_PAINT = 255;
export const PASS_DERIVE = 0;
export const PASS_BLOCK = 1;
export const PASS_OPEN = 2;
/** World units per 16-bit height step: a runtime byte is `round(v / 256)` and one byte is 0.625 units. */
export const HEIGHT_UNIT = 0.625 / 256;

const enc = new TextEncoder();
const dec = new TextDecoder();

function flip<T extends Uint8Array | Uint16Array>(a: T, w: number, h: number): T {
  const out = new (a.constructor as new (n: number) => T)(a.length);
  for (let y = 0; y < h; y++) out.set(a.subarray(y * w, (y + 1) * w), (h - 1 - y) * w);
  return out;
}

export function sourceDims(doc: MapSrcV0): { sx: number; sy: number; cx: number; cy: number } {
  return { sx: doc.grid.samplesX, sy: doc.grid.samplesY, cx: doc.grid.samplesX - 1, cy: doc.grid.samplesY - 1 };
}

/** The files of a source folder. `deflate` compresses the PNGs (the CLI passes zlib; without it they are stored uncompressed, valid and larger). */
export function encodeFolder(f: MapSrcFolder, opts: { deflate?: Deflate } = {}): Record<string, Uint8Array> {
  const { sx, sy, cx, cy } = sourceDims(f.doc);
  const o = opts.deflate === undefined ? {} : { deflate: opts.deflate };
  return {
    [SRC_FILES.doc]: enc.encode(canonicalJson(f.doc)),
    [SRC_FILES.height]: encodePngRaw({ width: sx, height: sy, channels: 1, bitDepth: 16, data: flip(f.height, sx, sy) }, o),
    [SRC_FILES.paint]: encodePngRaw({ width: sx, height: sy, channels: 1, bitDepth: 8, data: flip(f.paint, sx, sy) }, o),
    [SRC_FILES.passability]: encodePngRaw({ width: cx, height: cy, channels: 1, bitDepth: 8, data: flip(f.passability, cx, cy) }, o),
  };
}

function need(files: Readonly<Record<string, Uint8Array>>, name: string): Uint8Array {
  const b = files[name];
  if (b === undefined) throw new Error(`map source: ${name} is missing`);
  return b;
}

/** Reads a source folder. Rejects (with the file named) a raster whose size does not match `grid`. */
export async function decodeFolder(files: Readonly<Record<string, Uint8Array>>): Promise<MapSrcFolder> {
  const doc = JSON.parse(dec.decode(need(files, SRC_FILES.doc))) as MapSrcV0;
  if (doc.schema !== 'gen.map-src/0') throw new Error(`map source: map.json has schema ${String(doc.schema)}, expected gen.map-src/0`);
  const { sx, sy, cx, cy } = sourceDims(doc);
  const get = async (name: string, w: number, h: number, bits: 8 | 16): Promise<Uint8Array | Uint16Array> => {
    const img = await decodePng(need(files, name));
    if (img.width !== w || img.height !== h) throw new Error(`map source: ${name} is ${img.width} x ${img.height}, the grid needs ${w} x ${h}`);
    if (img.channels !== 1 || img.bitDepth !== bits) throw new Error(`map source: ${name} must be ${bits}-bit grey`);
    return img.data;
  };
  const height = (await get(SRC_FILES.height, sx, sy, 16)) as Uint16Array;
  const paint = (await get(SRC_FILES.paint, sx, sy, 8)) as Uint8Array;
  const passability = (await get(SRC_FILES.passability, cx, cy, 8)) as Uint8Array;
  return { doc, height: flip(height, sx, sy), paint: flip(paint, sx, sy), passability: flip(passability, cx, cy) };
}

/** A deep copy (the editor's undo and the tests compare copies). */
export function cloneFolder(f: MapSrcFolder): MapSrcFolder {
  return { doc: structuredClone(f.doc), height: f.height.slice(), paint: f.paint.slice(), passability: f.passability.slice() };
}
