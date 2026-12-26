// Angle helpers (radians, counter-clockwise from +x; plan 5.1). Pure arithmetic plus dmath.

import { PI, TWO_PI, atan2 } from './dmath';

/** Wraps an angle into (-pi, pi]. */
export function normalizeAngle(a: number): number {
  if (a > PI || a <= -PI) {
    a -= Math.floor((a + PI) / TWO_PI) * TWO_PI;
    if (a <= -PI) a += TWO_PI;
  }
  return a;
}

/** Shortest signed turn from `from` to `to`, in (-pi, pi]. */
export function angleDiff(from: number, to: number): number {
  return normalizeAngle(to - from);
}

/** Yaw of the vector from (ax, ay) to (bx, by). */
export function yawTo(ax: number, ay: number, bx: number, by: number): number {
  return atan2(by - ay, bx - ax);
}

/** Moves `current` toward `target` by at most `maxStep` radians, the short way. */
export function turnToward(current: number, target: number, maxStep: number): number {
  const d = angleDiff(current, target);
  if (d >= -maxStep && d <= maxStep) return target;
  return normalizeAngle(current + (d > 0 ? maxStep : -maxStep));
}
