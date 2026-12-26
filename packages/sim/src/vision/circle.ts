// EA's `DiscreteCircle` (Common/DiscreteCircle.cpp): the scan lines a look draws on the partition cells. Spec: docs/components/vision.md.
// Ported as written, including its Bresenham variant, so a radius-N look covers exactly the cells EA's covers.

/** One scan line of the upper half, relative to the circle's centre: cells `dxStart..dxEnd` at row `dy` (and, for `dy > 0`, at row `-dy`). */
export interface ScanLine {
  readonly dxStart: number;
  readonly dxEnd: number;
  readonly dy: number;
}

// persist: cache - scan lines by radius (a pure function of the radius)
const cache = new Map<number, readonly ScanLine[]>();

/** `DiscreteCircle::generateEdgePairs` followed by `removeDuplicates`, relative to the centre. `radius` is in cells and at least 1. */
export function scanLines(radius: number): readonly ScanLine[] {
  const hit = cache.get(radius);
  if (hit !== undefined) return hit;
  const edges: { dxStart: number; dxEnd: number; dy: number }[] = [];
  let x = 0;
  let y = radius;
  let d = (1 - radius) << 1;
  while (y >= 0) {
    edges.push({ dxStart: 0 - x, dxEnd: x, dy: y }); // 0 - x, so a zero is +0, not -0
    if (d + y > 0) {
      --y;
      d -= (y << 1) - 1;
    }
    if (x > d) {
      ++x;
      d += (x << 1) + 1;
    }
  }
  // removeDuplicates: an entry is dropped when the next one is on the same row, so the last of a run stays
  const out: ScanLine[] = [];
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i] as ScanLine;
    const next = edges[i + 1];
    if (next !== undefined && next.dy === e.dy) continue;
    out.push(e);
  }
  cache.set(radius, out);
  return out;
}

/** Calls `row(y, xStart, xEnd)` for every row the circle covers (the mirrored rows too), absolute cell coordinates, unclamped. */
export function forEachRow(cx: number, cy: number, radius: number, row: (y: number, xStart: number, xEnd: number) => void): void {
  for (const line of scanLines(radius)) {
    row(cy + line.dy, cx + line.dxStart, cx + line.dxEnd);
    if (line.dy !== 0) row(cy - line.dy, cx + line.dxStart, cx + line.dxEnd);
  }
}
