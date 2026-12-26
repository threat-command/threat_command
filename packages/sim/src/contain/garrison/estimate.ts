// The target-choice special cases of EA `WeaponTemplate::estimateWeaponTemplateDamage` (Weapon.cpp:600-638) that concern WP-B's objects: garrisoned buildings, empty fire bases and
// mines. `WeaponSet::chooseBestWeaponForTarget` skips a weapon whose estimate is zero, and armour would zero these (a structure takes no `killGarrisoned`/`disarm`/`poison`), so EA
// answers a plain "yes, worth a shot" (1) or "no" (0) for them before the armour is consulted. Spec: docs/components/garrison.md "Targeting".

import type { SimObject, WeaponDef } from '../../contracts';
import type { GarrisonSlot } from '../../contracts';

type GarrisonView = GarrisonSlot & { readonly immuneToClearBuildingAttacks?: boolean };

/** Estimated damage of `weapon` against `victim` when one of the special cases decides it, else null (the armour decides). */
export function specialDamageEstimate(weapon: WeaponDef, victim: SimObject): number | null {
  const kinds = victim.template.kinds;
  // "hmm.. must be shooting a firebase or such, if there is noone home to take the bullet, return 0!"
  // A main building's hacker slots (`container.hackers`, the Null Directive's Core and every 2050 HQ) are not a firebase: nobody inside takes the bullet for the building, so an
  // empty one leaves the armour to decide. Without this a sniper army could not hit an emptied HQ and a game stalled on it (KvND timeouts, 2026-12-09).
  if (kinds.includes('structure') && weapon.damageType === 'sniper') {
    const contain = victim.slots.contain;
    if (contain !== undefined && contain.used() === 0 && (contain as { type?: string }).type !== 'container.hackers') return 0;
  }
  const allow = weapon.damageType === 'surrender' || (weapon.native as { allowAttackGarrisonedBldgs?: boolean }).allowAttackGarrisonedBldgs === true;
  if (allow) {
    const garrison = victim.slots.garrison as GarrisonView | undefined;
    if (garrison !== undefined && garrison.count() > 0 && garrison.immuneToClearBuildingAttacks !== true) return 1; // "just a nonzero value"
  }
  if (weapon.damageType === 'disarm') return kinds.includes('mine') || kinds.includes('boobyTrap') || kinds.includes('demoTrap') ? 1 : 0;
  return null;
}
