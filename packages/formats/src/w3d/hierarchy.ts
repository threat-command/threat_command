import { dataView, diag, readCString, walkChunks } from './chunks';
import type { ChunkView, ReadCtx } from './chunks';
import { W3D_CHUNK } from './ids';
import type { W3dHierarchy, W3dPivot } from './types';

const HEADER_SIZE = 36;
const PIVOT_SIZE = 60;

/** Parse one HIERARCHY wrapper chunk (`W3dHierarchyStruct` + `W3dPivotStruct[]`). */
export function readHierarchy(bytes: Uint8Array, chunk: ChunkView, ctx: ReadCtx): W3dHierarchy | undefined {
  const dv = dataView(bytes);
  let name: string | undefined;
  let center: [number, number, number] = [0, 0, 0];
  let declared = 0;
  const pivots: W3dPivot[] = [];
  for (const c of walkChunks(bytes, chunk.start, chunk.end, ctx)) {
    if (c.id === W3D_CHUNK.HIERARCHY_HEADER) {
      if (c.end - c.start < HEADER_SIZE) {
        diag(ctx, 'error', 'short-chunk', `hierarchy header at ${c.offset} is ${c.end - c.start} bytes`, c.offset);
        continue;
      }
      name = readCString(bytes, c.start + 4, 16);
      declared = dv.getUint32(c.start + 20, true);
      center = [dv.getFloat32(c.start + 24, true), dv.getFloat32(c.start + 28, true), dv.getFloat32(c.start + 32, true)];
    } else if (c.id === W3D_CHUNK.PIVOTS) {
      const n = Math.floor((c.end - c.start) / PIVOT_SIZE);
      for (let i = 0; i < n; i++) {
        const o = c.start + i * PIVOT_SIZE;
        const parent = dv.getUint32(o + 16, true);
        pivots.push({
          name: readCString(bytes, o, 16),
          parent: parent === 0xffffffff ? -1 : parent,
          translation: [dv.getFloat32(o + 20, true), dv.getFloat32(o + 24, true), dv.getFloat32(o + 28, true)],
          eulerAngles: [dv.getFloat32(o + 32, true), dv.getFloat32(o + 36, true), dv.getFloat32(o + 40, true)],
          rotation: [dv.getFloat32(o + 44, true), dv.getFloat32(o + 48, true), dv.getFloat32(o + 52, true), dv.getFloat32(o + 56, true)],
        });
      }
    } else if (c.id !== W3D_CHUNK.PIVOT_FIXUPS) {
      diag(ctx, 'warning', 'unsupported-chunk', `hierarchy sub-chunk 0x${c.id.toString(16)} at ${c.offset}`, c.offset);
    }
  }
  if (name === undefined) {
    diag(ctx, 'error', 'missing-hierarchy-header', `hierarchy at ${chunk.offset} has no header`, chunk.offset);
    return undefined;
  }
  if (declared !== pivots.length) {
    diag(ctx, 'warning', 'pivot-count-mismatch', `hierarchy ${name}: header says ${declared} pivots, chunk holds ${pivots.length}`, chunk.offset);
  }
  return { name, pivots, center };
}
