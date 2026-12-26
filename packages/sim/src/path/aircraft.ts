// Aircraft paths (plan 7.7; EA `Pathfinder::getAircraftPath`): a straight line on the air layer. The path is the
// unit's own position at the goal's height followed by the goal. Avoiding tall buildings is deferred (M6).

import { GamePath } from './path';

/** Two-node straight path from (fromX, fromY) to (toX, toY, toZ). */
export function aircraftPath(fromX: number, fromY: number, toX: number, toY: number, toZ: number): GamePath {
  const p = new GamePath();
  p.append(fromX, fromY, toZ, true);
  p.append(toX, toY, toZ, true);
  p.setNextOptimized(0, 1);
  return p;
}
