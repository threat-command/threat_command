// Owner: WP-C. One attack step for an object against a target: choose a weapon, aim, check range, fire.
// This is the `Combat` surface WP-A's attack states call each tick (plan 15: `weapons.chooseFor`, `turrets.aim`,
// `weapons.inRange`, `weapons.ready`, `weapons.fire`) wrapped in the order EA uses (TurretAI aim state, then fire).
// Spec: docs/components/weapon-set.md (section "Attack step").

import type { SimObject, Target, WeaponSlot } from '../contracts';
import { AIM_THRESHOLD } from './turret';
import { atan2 } from '../math/dmath';
import { normalizeAngle } from '../math/angles';
import { turretsOf, weaponsOf } from './slots';

export type AttackResult = 'fired' | 'noWeapon' | 'outOfRange' | 'notAligned' | 'preAttack' | 'notReady';

export interface AttackStep {
  result: AttackResult;
  /** The weapon slot that was chosen, null when none can hit the target. */
  slot: WeaponSlot | null;
}

/**
 * Order: pick the best slot; turn its turret (or ask locomotion to face the target for a turretless unit); out of
 * range stops there (the AI approaches); then not aligned, pre-attack delay, not ready, fire.
 */
export function attackStep(obj: SimObject, target: Target, targetPos: { x: number; y: number }): AttackStep {
  const weapons = weaponsOf(obj);
  if (weapons === undefined) return { result: 'noWeapon', slot: null };
  const slot = weapons.chooseFor(target);
  if (slot === null) return { result: 'noWeapon', slot: null };

  let aligned: boolean;
  const turrets = turretsOf(obj);
  if (turrets !== undefined && turrets.controls(slot)) aligned = turrets.aimFor(slot, target);
  else {
    const bearing = atan2(targetPos.y - obj.pos.y, targetPos.x - obj.pos.x);
    obj.slots.locomotion?.faceTowards(bearing);
    // Without a locomotor nothing can turn the body, so it counts as aligned (stationary test objects, structures).
    aligned = obj.slots.locomotion === undefined || Math.abs(normalizeAngle(bearing - obj.yaw)) <= AIM_THRESHOLD;
  }

  if (!weapons.inRange(slot, target)) return { result: 'outOfRange', slot };
  if (!aligned) return { result: 'notAligned', slot };
  // The pre-attack delay starts only once the weapon could otherwise fire, so it adds to the wait between shots.
  const status = weapons.status(slot);
  if (status !== 'ready' && status !== 'preAttack') return { result: 'notReady', slot };
  if (weapons.preFire(slot, target)) return { result: 'preAttack', slot };
  return { result: weapons.fire(slot, target) ? 'fired' : 'notReady', slot };
}
