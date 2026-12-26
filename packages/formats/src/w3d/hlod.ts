import { dataView, diag, readCString, walkChunks } from './chunks';
import type { ChunkView, ReadCtx } from './chunks';
import { W3D_CHUNK } from './ids';
import type { W3dBox, W3dHlod, W3dHlodSubObject } from './types';

/**
 * Parse one HLOD wrapper chunk. In stock data 0x703 (array header) and 0x704 (sub-object) are
 * plain data chunks inside the 0x702 LOD-array wrapper. LODs are kept in file order; the top
 * (most detailed) LOD is the LAST one (`hlod.cpp`: index LodCount-1).
 */
export function readHlod(bytes: Uint8Array, chunk: ChunkView, ctx: ReadCtx): W3dHlod | undefined {
  const dv = dataView(bytes);
  let name: string | undefined;
  let hierarchyName = '';
  const lods: W3dHlod['lods'] = [];
  for (const c of walkChunks(bytes, chunk.start, chunk.end, ctx)) {
    if (c.id === W3D_CHUNK.HLOD_HEADER) {
      if (c.end - c.start < 40) {
        diag(ctx, 'error', 'short-chunk', `HLOD header at ${c.offset} is ${c.end - c.start} bytes`, c.offset);
        continue;
      }
      name = readCString(bytes, c.start + 8, 16);
      hierarchyName = readCString(bytes, c.start + 24, 16);
    } else if (c.id === W3D_CHUNK.HLOD_LOD_ARRAY) {
      const lod: W3dHlod['lods'][number] = { maxScreenSize: 0, subObjects: [] };
      for (const s of walkChunks(bytes, c.start, c.end, ctx)) {
        if (s.id === W3D_CHUNK.HLOD_SUB_OBJECT_ARRAY_HEADER) {
          if (s.end - s.start >= 8) lod.maxScreenSize = dv.getFloat32(s.start + 4, true);
        } else if (s.id === W3D_CHUNK.HLOD_SUB_OBJECT) {
          if (s.end - s.start < 36) {
            diag(ctx, 'warning', 'short-chunk', `HLOD sub-object at ${s.offset} is ${s.end - s.start} bytes`, s.offset);
            continue;
          }
          const sub: W3dHlodSubObject = { boneIndex: dv.getUint32(s.start, true), name: readCString(bytes, s.start + 4, 32) };
          lod.subObjects.push(sub);
        } else {
          diag(ctx, 'warning', 'unsupported-chunk', `HLOD LOD-array sub-chunk 0x${s.id.toString(16)} at ${s.offset}`, s.offset);
        }
      }
      lods.push(lod);
    } else {
      diag(ctx, 'warning', 'unsupported-chunk', `HLOD sub-chunk 0x${c.id.toString(16)} (aggregate/proxy arrays are not read) at ${c.offset}`, c.offset);
    }
  }
  if (name === undefined) {
    diag(ctx, 'error', 'missing-hlod-header', `HLOD at ${chunk.offset} has no header`, chunk.offset);
    return undefined;
  }
  return { name, hierarchyName, lods };
}

/** Parse a BOX chunk (`W3dBoxStruct`, 68 bytes). */
export function readBox(bytes: Uint8Array, chunk: ChunkView, ctx: ReadCtx): W3dBox | undefined {
  if (chunk.end - chunk.start < 68) {
    diag(ctx, 'warning', 'short-chunk', `box at ${chunk.offset} is ${chunk.end - chunk.start} bytes`, chunk.offset);
    return undefined;
  }
  const dv = dataView(bytes);
  const s = chunk.start;
  return {
    name: readCString(bytes, s + 8, 32),
    attributes: dv.getUint32(s + 4, true),
    center: [dv.getFloat32(s + 44, true), dv.getFloat32(s + 48, true), dv.getFloat32(s + 52, true)],
    extent: [dv.getFloat32(s + 56, true), dv.getFloat32(s + 60, true), dv.getFloat32(s + 64, true)],
  };
}
