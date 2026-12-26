// The rotation the skirmish AI gives its build list (AISkirmishPlayer.cpp:1006-1040 and the translation at :995-1004), as pure functions, so a map tool can ask
// "where will the AI's structures stand at this start" without running an AI. `BaseBuilder` uses these same functions; the map analyser (@threat-command/mapkit) calls them.

import type { Vec2 } from '../../contracts';
import { PI, cos, sin } from '../../math/dmath';

/** The 3 x 3 grid angle of `RotateSkirmishBases`: which ninth of the full extent the start lies in picks one of eight angles. */
export function gridAngleOf(startPos: Vec2, fullExtent: { lo: Vec2; hi: Vec2 }): number {
  const b = fullExtent;
  const width = b.hi.x - b.lo.x;
  const height = b.hi.y - b.lo.y;
  let grid = 0;
  if (startPos.x > b.lo.x + width / 3) grid++;
  if (startPos.x > b.lo.x + (2 * width) / 3) grid++;
  if (startPos.y > b.lo.y + height / 3) grid += 3;
  if (startPos.y > b.lo.y + (2 * height) / 3) grid += 3;
  switch (grid) {
    case 1: return PI / 4;
    case 2: return PI / 2;
    case 3: return -PI / 4;
    case 5: return (3 * PI) / 4;
    case 6: return -PI / 2;
    case 7: return (-3 * PI) / 4;
    case 8: return PI;
    default: return 0;
  }
}

/** The angle the build list is turned by: the grid angle when the game data says `RotateSkirmishBases`, plus 3 pi / 4 always. */
export function buildListAngle(startPos: Vec2, fullExtent: { lo: Vec2; hi: Vec2 }, rotateBases: boolean): number {
  return (rotateBases ? gridAngleOf(startPos, fullExtent) : 0) + (3 * PI) / 4;
}

/**
 * Where each build-list position stands once the list is moved so its command centre (`anchor`, a position of the list) is at `startPos` and turned by `angle`
 * about it. Positions are returned in the order given.
 */
export function placeBuildList(positions: readonly Vec2[], anchor: Vec2, startPos: Vec2, angle: number): Vec2[] {
  const s = sin(angle);
  const c = cos(angle);
  return positions.map((p) => {
    const dx = p.x - anchor.x;
    const dy = p.y - anchor.y;
    return { x: dx * c - dy * s + startPos.x, y: dy * c + dx * s + startPos.y };
  });
}
