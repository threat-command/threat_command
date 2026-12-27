// What stands over the ground of a map with a season: one soft disc per tree crown in a small 8-bit picture of the playable area. The ground shader (seasonShader.ts) reads it as "leaves lie here"
// in autumn and "the crown kept the snow off" in winter. Pure, so it is tested without a GPU.

/** World units per texel: a crown is about 15 across, and the shader reads it bilinear. */
export const SEASON_MASK_CELL = 6;
const MAX_SIDE = 1024;

export interface SeasonMask { data: Uint8Array; width: number; height: number }
/** A crown in sim units: its centre, how far its leaves reach, and how much of them there are (0..1). */
export interface SeasonCrown { x: number; y: number; r: number; weight: number }

/** The crowns of a map as a picture, row 0 the south edge (the shader samples at world / size). Null without crowns. */
export function seasonMask(worldW: number, worldH: number, crowns: readonly SeasonCrown[]): SeasonMask | null {
  if (crowns.length === 0 || !(worldW > 0) || !(worldH > 0)) return null;
  const cell = Math.max(SEASON_MASK_CELL, Math.max(worldW, worldH) / MAX_SIDE);
  const width = Math.max(1, Math.ceil(worldW / cell));
  const height = Math.max(1, Math.ceil(worldH / cell));
  const sum = new Float32Array(width * height);
  const kx = width / worldW, ky = height / worldH;
  for (const c of crowns) {
    const x0 = Math.max(0, Math.floor((c.x - c.r) * kx)), x1 = Math.min(width - 1, Math.ceil((c.x + c.r) * kx));
    const y0 = Math.max(0, Math.floor((c.y - c.r) * ky)), y1 = Math.min(height - 1, Math.ceil((c.y + c.r) * ky));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const d = Math.hypot((i + 0.5) / kx - c.x, (j + 0.5) / ky - c.y) / c.r;
      if (d >= 1) continue;
      const fall = 1 - d * d;
      const k = j * width + i;
      // crowns side by side add up towards one, never past it
      sum[k] = (sum[k] as number) + (1 - (sum[k] as number)) * fall * c.weight;
    }
  }
  const data = new Uint8Array(sum.length);
  for (let i = 0; i < sum.length; i++) data[i] = Math.round((sum[i] as number) * 255);
  return { data, width, height };
}
