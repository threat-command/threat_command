// Owner: WP-B (Milestone 6). How a fixed-wing jet aims: EA `AIAttackAimAtTargetState` for a unit that cannot turn in place (its locomotor has a
// positive minimum speed, AIStates.cpp:4914, 5067-5098). It keeps flying at the target (`setLocomotorGoalPositionExplicit`) and fires when the
// body points within the weapon's `AcceptableAimDelta` (at least about 2 degrees) of it; it never stops to face it, so a pass over the target is a
// firing run and, having flown past, the wings circle (`move/wings.ts`) until the next pass lines up.
// Spec: docs/components/jet-ai.md

import type { SimObject, Target, Vec2, WeaponSlot } from '../../contracts';
import { AIM_THRESHOLD } from '../../combat/turret';
import { weaponsOf } from '../../combat/slots';
import type { AttackStep } from '../../combat/attack';
import { atan2 } from '../../math/dmath';
import { normalizeAngle } from '../../math/angles';

/** One firing-run step against `target` at `targetPos`: in range, aligned within the weapon's aim delta, ready, then fire. */
export function jetAttackStep(obj: SimObject, target: Target, targetPos: Vec2): AttackStep {
  const weapons = weaponsOf(obj);
  if (weapons === undefined) return { result: 'noWeapon', slot: null };
  const slot: WeaponSlot | null = weapons.chooseFor(target);
  if (slot === null) return { result: 'noWeapon', slot: null };
  const bearing = atan2(targetPos.y - obj.pos.y, targetPos.x - obj.pos.x);
  const delta = Math.max(AIM_THRESHOLD, weapons.aimDeltaOf(slot));
  if (!weapons.inRange(slot, target)) return { result: 'outOfRange', slot };
  if (Math.abs(normalizeAngle(bearing - obj.yaw)) > delta) return { result: 'notAligned', slot };
  const status = weapons.status(slot);
  if (status !== 'ready' && status !== 'preAttack') return { result: 'notReady', slot };
  if (weapons.preFire(slot, target)) return { result: 'preAttack', slot };
  return { result: weapons.fire(slot, target) ? 'fired' : 'notReady', slot };
}
