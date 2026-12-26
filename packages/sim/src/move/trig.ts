// Movement trig: sin, cos and atan2 come from the deterministic `math/dmath`; the two angle helpers live here.

import { atan2, cos, sin } from '../math/dmath';

export { atan2, cos, sin };

const PI = Math.PI;
const TWO_PI = 2 * PI;

/** Wraps an angle into (-pi, pi]. */
export function normalizeAngle(angle: number): number {
  let a = angle;
  if (a > PI || a <= -PI) {
    a = a - TWO_PI * Math.floor((a + PI) / TWO_PI);
    if (a <= -PI) a += TWO_PI;
  }
  return a;
}

/** The signed shortest rotation that takes heading `b` to heading `a`, in [-pi, pi] (EA `stdAngleDiff(a, b)`). */
export function stdAngleDiff(a: number, b: number): number {
  let diff = a - b;
  if (diff > PI || diff < -PI) {
    diff = diff - TWO_PI * Math.floor((diff + PI) / TWO_PI);
  }
  return diff;
}
