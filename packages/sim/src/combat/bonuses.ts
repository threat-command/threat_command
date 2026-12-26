// Owner: WP-C. Weapon bonuses (EA Weapon.cpp:1821 `computeBonus`, Weapon.cpp:3518 `appendBonuses`).
// Every field starts at 1. For each active condition, the global table and then the weapon's own table add
// `multiplier - 1` to the field. Rate of fire DIVIDES delays (a larger bonus shortens them): see weapon.ts.
// Spec: docs/components/weapon.md

import type { WeaponDef } from '../contracts';
import { isBonusField } from './data';
import type { BonusEntry, WeaponBonus } from './data';

export function neutralBonus(): WeaponBonus {
  return { damage: 1, radius: 1, range: 1, rateOfFire: 1, preAttack: 1 };
}

function append(into: WeaponBonus, table: readonly BonusEntry[], active: ReadonlySet<string>): void {
  for (const e of table) {
    if (active.has(e.condition) && isBonusField(e.field)) into[e.field] += e.multiplier - 1;
  }
}

/** The bonus a weapon fires with, given the owner's active bonus conditions. */
export function computeBonus(global: readonly BonusEntry[], weapon: WeaponDef, active: ReadonlySet<string>): WeaponBonus {
  const b = neutralBonus();
  if (active.size === 0) return b;
  append(b, global, active);
  append(b, weapon.bonuses, active);
  return b;
}
