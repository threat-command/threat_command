import type { PtV0 } from '@threat-command/packs';
import { locateRouteCell, routeBlocked } from '../analyze/objectives';
import type { RouteGrid } from '../analyze/objectives';

/** On a ring, every pair has a free route exactly when all starts share a component outside cannon reach. */
export function memoizedCannonRingCheck(grid: RouteGrid, ringCells: readonly number[], reach: number): (positions: readonly PtV0[]) => boolean {
  const { cols, rows } = grid;
  // Snap on terrain alone, as the analyser does. A snapped start inside a disc fails; it does not snap again.
  const starts = [...new Set(ringCells.map((c) => locateRouteCell(grid, c)))];
  if (starts.length === 0) return () => true;
  if (starts.includes(-1)) return () => false;
  const source = starts[0]!;
  const targets = starts.slice(1);
  const clear = Uint8Array.from({ length: cols * rows }, (_, c) => grid.clear(c) ? 1 : 0);
  const open = new Uint8Array(clear.length);
  const queue = new Int32Array(clear.length);
  const memo = new Map<string, boolean>();

  const connected = (blocked: Uint8Array): boolean => {
    if (starts.some((c) => blocked[c] !== 0)) return false;
    let remaining = targets.length;
    if (remaining === 0) return true;
    open.set(clear);
    for (const target of targets) open[target] = 2;
    open[source] = 0;
    queue[0] = source;
    let tail = 1;
    const visit = (c: number): void => {
      const state = open[c];
      if (state === 0 || blocked[c] !== 0) return;
      if (state === 2) remaining--;
      open[c] = 0;
      queue[tail++] = c;
    };
    // Every legal diagonal has an open two-step orthogonal path, so connectivity needs only four directions.
    for (let head = 0; head < tail; head++) {
      const c = queue[head]!;
      const x = c % cols;
      if (x > 0) visit(c - 1);
      if (x + 1 < cols) visit(c + 1);
      if (c >= cols) visit(c - cols);
      if (c + cols < open.length) visit(c + cols);
      if (remaining === 0) return true;
    }
    return false;
  };

  return (positions) => {
    // Different tower choices and coverage floors can revisit the same cannon set. Cache failures as well as passes.
    const key = positions.map(([x, y]) => `${x},${y}`).sort().join('|');
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const ok = connected(routeBlocked(grid, positions.map((pos) => ({ pos, reach }))));
    memo.set(key, ok);
    return ok;
  };
}
