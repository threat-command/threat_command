// Pure water geometry and opacity (Milestone 3 plan 3.5, 6.5), following W3DWater.cpp and BaseHeightMap.cpp.
//
// Standing water (renderWater / drawTrapezoidWater): for k = 1, 3, 5, ... below numPoints - 1 the quad
// (p[k+2], p[k+1], p[k], p[0]) (p[k+2] is p[k+1] when the polygon ends) is a bilinear patch cut into
// uCount x vCount cells, each count = clamp(floor((|edge1| + |edge2|) / 80), 1, 50).
// Rivers (drawRiverWater): a strip of point pairs walking outwards from the river start in both directions.
// Shore opacity: BaseHeightMap::updateShorelineTile writes t = depth / (TransparentWaterDepth * MinOpacity) into
// destination alpha through a lookup that returns min(t, MinOpacity); the water is then blended with
// SRCBLEND = DESTALPHA, so the water's own alpha is not used while the soft edge is on.

export type Pt3 = [number, number, number];

export const WATER_CELL = 10;

/** Soft-edge opacity (0..1) of water over terrain `depth` deep, or null when TransparentWaterDepth is 0 (soft edge off). */
export function shoreOpacity(depth: number, transparentDepth: number, minOpacity: number): number | null {
  if (transparentDepth === 0) return null;
  const denom = transparentDepth * minOpacity;
  if (!(denom > 0)) return 0;
  const t = depth / denom;
  // the lookup clamps its coordinate to 0..1 texels and returns min(texel value, MinOpacity)
  return Math.min(Math.max(t, 0), minOpacity);
}

/** The quads EA draws for a standing-water polygon, each as [p(k+2), p(k+1), p(k), p(0)] (a corner may repeat at the end). */
export function standingWaterQuads(points: readonly Pt3[]): [Pt3, Pt3, Pt3, Pt3][] {
  const quads: [Pt3, Pt3, Pt3, Pt3][] = [];
  if (points.length <= 2) return quads;
  for (let k = 1; k < points.length - 1; k += 2) {
    const p1 = points[k + 1]!;
    const p0 = k + 2 < points.length ? points[k + 2]! : p1;
    quads.push([p0, p1, points[k]!, points[0]!]);
  }
  return quads;
}

export interface WaterMeshData { positions: Float32Array; indices: Uint16Array }

/** drawTrapezoidWater: the bilinear patch of one quad, subdivided like the game. */
export function trapezoidMesh(quad: readonly [Pt3, Pt3, Pt3, Pt3]): WaterMeshData {
  const [origin, p1, p2, p3] = quad;
  const uVec1 = sub(p1, origin);
  const vVec1 = sub(p3, origin);
  const uVec2 = sub(p2, p3);
  const vVec2 = sub(p2, p1);
  const uCount = clampCount((len2(uVec1) + len2(uVec2)) / (8 * WATER_CELL));
  const vCount = clampCount((len2(vVec1) + len2(vVec2)) / (8 * WATER_CELL));
  const vw = uCount + 1;
  const vh = vCount + 1;
  const positions = new Float32Array(vw * vh * 3);
  for (let j = 0; j < vh; j++) {
    const dv = j / vCount;
    for (let i = 0; i < vw; i++) {
      const du = i / uCount;
      const o = (j * vw + i) * 3;
      for (let a = 0; a < 3; a++) {
        positions[o + a] = origin[a]! + uVec1[a]! * du + vVec1[a]! * dv + du * dv * (vVec2[a]! - vVec1[a]!);
      }
    }
  }
  const indices = new Uint16Array(uCount * vCount * 6);
  let n = 0;
  for (let j = 0; j < vCount; j++) {
    for (let i = 0; i < uCount; i++) {
      const a = j * vw + i;
      const b = a + 1;
      const d = a + vw;
      const c = d + 1;
      indices[n++] = a; indices[n++] = b; indices[n++] = c;
      indices[n++] = a; indices[n++] = c; indices[n++] = d;
    }
  }
  return { positions, indices };
}

export interface RiverMeshData {
  positions: Float32Array;
  /** Texture coordinate across the river: 0.5 on the first vertex of a pair, 0 on the second. */
  across: Float32Array;
  /** Pair index i of each vertex; the shader derives v = -t + vScale * i + sin(2 pi vScale i - 3 t) / 22. */
  row: Float32Array;
  vScale: number;
  indices: Uint16Array;
}

/** drawRiverWater geometry; null when the polygon cannot form a strip (riverStart at the end, fewer than 4 points). */
export function riverMesh(points: readonly Pt3[], riverStart: number): RiverMeshData | null {
  const n = points.length;
  const rectangleCount = Math.trunc(n / 2) - 1;
  if (rectangleCount < 1 || riverStart >= n - 1 || riverStart < 0) return null;
  let totalLen = 0;
  let endLen = 0;
  for (let i = 0; i < n - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const curLen = Math.hypot(a[0] - b[0], a[1] - b[1]);
    totalLen += curLen;
    if (i === riverStart) endLen = curLen;
  }
  if (!(endLen > 0)) return null;
  const repeatCount = (totalLen / 2 - endLen) / endLen;
  const vScale = repeatCount / rectangleCount;

  const pairs = Math.trunc(n / 2);
  const positions = new Float32Array(pairs * 2 * 3);
  const across = new Float32Array(pairs * 2);
  const row = new Float32Array(pairs * 2);
  let innerNdx = riverStart;
  let outerNdx = riverStart + 1;
  for (let i = 0; i < pairs; i++) {
    const first = points[outerNdx]!;
    const second = points[innerNdx]!;
    outerNdx++;
    innerNdx--;
    if (innerNdx < 0) innerNdx = n - 1;
    if (outerNdx >= n) outerNdx = 0;
    positions.set(first, i * 6);
    positions.set(second, i * 6 + 3);
    across[i * 2] = 0.5;
    across[i * 2 + 1] = 0;
    row[i * 2] = i;
    row[i * 2 + 1] = i;
  }
  const indices = new Uint16Array(rectangleCount * 6);
  for (let i = 0; i < rectangleCount; i++) {
    indices.set([i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2], i * 6);
  }
  return { positions, across, row, vScale, indices };
}

const sub = (a: Pt3, b: Pt3): Pt3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len2 = (v: Pt3): number => Math.hypot(v[0], v[1], v[2]);
const clampCount = (v: number): number => Math.min(50, Math.max(1, Math.trunc(v)));
