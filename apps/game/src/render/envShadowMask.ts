// The baked prop shadows of the 2050 environment look proof (docs/plans/environment-look.md E2, slice 3). Map props do not move, so their shadows are made once at map load into one
// whole-map ground mask (one byte per texel, 255 in shadow) that the terrain and road shaders multiply in (`lookBake`, map/terrainShaderChunks.ts). This file is the pure part: the mask,
// the triangle rasteriser and the sun's shift. The prop layer feeds it the triangles of every casting prop projected onto the ground along the sun (`PropLayer.bakeShadows`).
//
// Deviation from the plan's wording: the plan renders tiles of a depth map on the GPU; this proof rasterises the projected triangles on the CPU, onto the ground plane at each prop's base
// height. The picture is the same for a proof (a hard shadow, softened by the texture filter), the mask is the bytes held here (so a lost context cannot lose it), and a prop's shadow does
// not climb a slope or fall into a ditch, which the depth bake would show.
import { SUN_2050 } from './light2050';

/** Where the sun's shadow of a point one unit above the ground falls, in sim units (x east, y north): the ground offset away from the sun for each unit of height. */
export function shadowShift(elevationDeg: number, bearingDeg: number = SUN_2050.bearingDeg): { x: number; y: number } {
  const a = (bearingDeg * Math.PI) / 180;
  const e = (elevationDeg * Math.PI) / 180;
  // `sun2050Direction` is the way the light travels in Babylon axes; the sun lies the other way, and sim (x, y, z) = Babylon (x, -z, y)
  const lx = Math.sin(a) * Math.cos(e);
  const ly = -Math.cos(a) * Math.cos(e);
  const lz = Math.sin(e);
  return { x: -lx / lz, y: -ly / lz };
}

/** The size of the mask for a map: about one texel per world unit, a power of two between 1024 and 4096 (R8: 1 MB to 16 MB). */
export function maskSizeFor(extent: number): number {
  let size = 1024;
  while (size < 4096 && size < extent / 1.1) size *= 2;
  return size;
}

export class ShadowMask {
  readonly data: Uint8Array;
  /** Triangles drawn into it since `clear`, and the texels set. */
  triangles = 0;

  /** `size` texels square covering sim (originX, originY) to (originX + size * texel, originY + size * texel). */
  constructor(readonly size: number, readonly originX: number, readonly originY: number, readonly texel: number) {
    this.data = new Uint8Array(size * size);
  }

  clear(): void { this.data.fill(0); this.triangles = 0; }

  /** Sets the texels a triangle covers (sim coordinates, either winding), plus half a texel of margin so a thin trunk's shadow does not vanish between texel centres. */
  addTriangle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): void {
    this.triangles++;
    const inv = 1 / this.texel;
    const x0 = (ax - this.originX) * inv, y0 = (ay - this.originY) * inv;
    const x1 = (bx - this.originX) * inv, y1 = (by - this.originY) * inv;
    const x2 = (cx - this.originX) * inv, y2 = (cy - this.originY) * inv;
    const n = this.size;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2) - 0.5));
    const maxX = Math.min(n - 1, Math.ceil(Math.max(x0, x1, x2) + 0.5));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2) - 0.5));
    const maxY = Math.min(n - 1, Math.ceil(Math.max(y0, y1, y2) + 0.5));
    if (minX > maxX || minY > maxY) return;
    // signed twice-area and orientation, so the edge tests below agree for either winding
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    const sign = area < 0 ? -1 : 1;
    const l01 = Math.hypot(x1 - x0, y1 - y0) || 1e-9;
    const l12 = Math.hypot(x2 - x1, y2 - y1) || 1e-9;
    const l20 = Math.hypot(x0 - x2, y0 - y2) || 1e-9;
    const data = this.data;
    for (let j = minY; j <= maxY; j++) {
      const py = j + 0.5;
      const row = j * n;
      for (let i = minX; i <= maxX; i++) {
        const px = i + 0.5;
        // the distance of the texel centre inside each edge, in texels (negative: outside); a sliver of zero area is covered by the margin alone
        const d0 = (sign * ((x1 - x0) * (py - y0) - (y1 - y0) * (px - x0))) / l01;
        if (d0 < -0.5) continue;
        const d1 = (sign * ((x2 - x1) * (py - y1) - (y2 - y1) * (px - x1))) / l12;
        if (d1 < -0.5) continue;
        const d2 = (sign * ((x0 - x2) * (py - y2) - (y0 - y2) * (px - x2))) / l20;
        if (d2 < -0.5) continue;
        data[row + i] = 255;
      }
    }
  }

  /** The byte at a sim point (nearest texel); 0 outside the mask. For tests and the HUD. */
  at(x: number, y: number): number {
    const i = Math.floor((x - this.originX) / this.texel);
    const j = Math.floor((y - this.originY) / this.texel);
    return i < 0 || j < 0 || i >= this.size || j >= this.size ? 0 : (this.data[j * this.size + i] as number);
  }

  /** How many texels are in shadow. */
  coverage(): number {
    let n = 0;
    for (let k = 0; k < this.data.length; k++) if (this.data[k] !== 0) n++;
    return n;
  }
}
