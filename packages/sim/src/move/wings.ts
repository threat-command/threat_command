// Owner: WP-B (Milestone 6). The `wings` locomotor (jets): EA `Locomotor::moveTowardsPositionWings` and `maintainCurrentPositionWings`
// (Locomotor.cpp:1845, 2512), and the 3-D pose (bank on turns, pitch on climb) the yaw-only object lacks.
//
// What makes a wing a wing, all of it in `locomotor.ts` and this file:
//  - it has a positive minimum speed (and minimum turn speed): `Locomotor` repairs a template without one to 0.01 per tick, as EA's
//    `validate` does, so a jet never hovers;
//  - flying toward a goal is `moveTowardsPositionOther` (turn toward the goal, run at the desired speed, never below the minimum when the
//    goal is near: the slow-down floor is the minimum speed, not zero);
//  - holding a position is a circle: the locomotor aims at a point one circling radius away from the held position, on the far side of it
//    (7/8 of a half turn round from the bearing), at minimum speed, forever;
//  - landing and take-off use the per-instance overrides of `Locomotor` (`setMaxLift`, `setMaxSpeed`), which `ai/jet` drives.
// Spec: docs/components/wings.md

import type { Vec2 } from '../contracts';
import { atan2, cos, sin } from './trig';

/** EA `aimDir = PI - PI/8` (Locomotor.cpp:2534). */
const AIM_DIR = Math.PI - Math.PI / 8;
const NEARLY_ZERO = 0.001;

/**
 * Where a circling wing aims when told to hold `held` (EA `maintainCurrentPositionWings`). `circlingRadius` is the template's (0 = use
 * `minTurnRadius`; negative circles the other way). With the aircraft exactly over `held` the bearing is its own heading.
 */
export function circlingGoal(circlingRadius: number, minTurnRadius: number, from: { x: number; y: number; yaw: number }, held: Vec2): Vec2 {
  let radius = circlingRadius === 0 ? minTurnRadius : circlingRadius;
  let aim = AIM_DIR;
  if (radius < 0) {
    radius = -radius;
    aim = -aim;
  }
  const dx = held.x - from.x;
  const dy = held.y - from.y;
  const toward = Math.abs(dx) < NEARLY_ZERO && Math.abs(dy) < NEARLY_ZERO ? from.yaw : atan2(dy, dx);
  const angle = toward + aim;
  return { x: held.x + cos(angle) * radius, y: held.y + sin(angle) * radius };
}

// ---- pose --------------------------------------------------------------------------------------------------------------------

/**
 * Presentation pose of an aircraft: `roll` (radians, positive = right wing down) and `pitch` (positive = nose up). Derived from state the
 * sim already hashes, so the client may compute it from a snapshot's two latest frames; the sim never reads it back.
 * Convention: turning left (yaw increasing, `Turning` = +1) banks left, so `roll` is negative; turning right banks right.
 */
export interface AircraftPose { roll: number; pitch: number }

/** Largest bank, radians (35 degrees). */
export const MAX_BANK = 0.61;

/**
 * `turning` is the physics body's `Turning` (-1 right, 0 straight, +1 left); `speed` the 2D speed and `minTurnSpeed` the speed at which the
 * wing banks fully (a slower wing banks proportionally); `vz` the vertical speed.
 */
export function aircraftPose(turning: -1 | 0 | 1, speed: number, minTurnSpeed: number, vz: number): AircraftPose {
  const factor = minTurnSpeed > 0 ? Math.min(1, speed / minTurnSpeed) : 1;
  const roll = turning === 0 ? 0 : -turning * MAX_BANK * factor;
  const pitch = speed > 0 || vz !== 0 ? atan2(vz, speed) : 0;
  return { roll, pitch };
}
