// Owner: WP-B. The geometry and colour of a decal shadow (SHADOW_DECAL, 310 objects): `W3DProjectedShadow`. A textured quad of `ShadowSizeX` x `ShadowSizeY`, offset by `ShadowOffsetX/Y` in the
// object's frame, turned with the object, draped over the terrain on a small grid that follows the heightmap and coloured by the map's shadow colour (docs/plans/milestone-look.md 5.3).

/** A decal grid is 3 x 3 vertices. */
export const DECAL_GRID = 3;
export const DECAL_VERTS = DECAL_GRID * DECAL_GRID;
/** The decal floats this far over the ground so it does not z-fight with it. */
export const DECAL_LIFT = 0.6;

/** The index list of one grid, shared by every decal (two triangles per cell). */
export function decalIndices(): number[] {
  const out: number[] = [];
  for (let j = 0; j < DECAL_GRID - 1; j++) {
    for (let i = 0; i < DECAL_GRID - 1; i++) {
      const a = j * DECAL_GRID + i;
      out.push(a, a + 1, a + DECAL_GRID, a + 1, a + DECAL_GRID + 1, a + DECAL_GRID);
    }
  }
  return out;
}

/** The uvs of one grid: u runs along the object's heading, v across it. */
export function decalUvs(): number[] {
  const out: number[] = [];
  for (let j = 0; j < DECAL_GRID; j++) for (let i = 0; i < DECAL_GRID; i++) out.push(i / (DECAL_GRID - 1), j / (DECAL_GRID - 1));
  return out;
}

/**
 * Writes the nine corners (sim x, y, z) of a decal into `out` at `at`. The quad's centre is the object plus `offset` turned by `yaw`; its half sizes are `size / 2` (a size of 0 in y takes x,
 * so a round shadow needs only one number). `heightAt` is the terrain.
 */
export function decalGrid(out: Float32Array, at: number, x: number, y: number, yaw: number, size: readonly [number, number], offset: readonly [number, number], heightAt: (x: number, y: number) => number): void {
  const sx = size[0] > 0 ? size[0] : size[1];
  const sy = size[1] > 0 ? size[1] : sx;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const cx = x + offset[0] * c - offset[1] * s;
  const cy = y + offset[0] * s + offset[1] * c;
  for (let j = 0; j < DECAL_GRID; j++) {
    for (let i = 0; i < DECAL_GRID; i++) {
      const lx = (i / (DECAL_GRID - 1) - 0.5) * sx;
      const ly = (j / (DECAL_GRID - 1) - 0.5) * sy;
      const px = cx + lx * c - ly * s;
      const py = cy + lx * s + ly * c;
      const k = at + (j * DECAL_GRID + i) * 3;
      out[k] = px;
      out[k + 1] = py;
      out[k + 2] = heightAt(px, py) + DECAL_LIFT;
    }
  }
}

/** What colour a decal is drawn in: the map's shadow colour (`#aarrggbb`) as rgb and strength; a map with none gets a half-dark black. */
export function decalColor(shadowColor: string | null): { rgb: [number, number, number]; alpha: number } {
  const m = shadowColor === null ? null : /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(shadowColor);
  if (m === null) return { rgb: [0, 0, 0], alpha: 0.5 };
  const a = parseInt(m[1] as string, 16) / 255;
  return { rgb: [parseInt(m[2] as string, 16) / 255, parseInt(m[3] as string, 16) / 255, parseInt(m[4] as string, 16) / 255], alpha: a === 0 ? 0.5 : a };
}

/** The shadow types drawn as a decal on the ground. */
export const isDecalType = (t: string): boolean => t === 'decal' || t === 'alphaDecal' || t === 'additiveDecal' || t === 'dynamicDecal' || t === 'projection';
