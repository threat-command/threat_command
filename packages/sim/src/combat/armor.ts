// Owner: WP-C. Armour: a damage multiplier per damage type (EA `ArmorTemplate::adjustDamage`, Armor.cpp:62).
// Spec: docs/components/armor-and-damage.md

import type { ArmorDef } from '../contracts';

/** Damage types armour never touches (EA Armor.cpp:64-67). */
export function bypassesArmor(damageType: string): boolean {
  return damageType === 'unresistable' || damageType === 'subdualUnresistable';
}

/** Coefficient for a type; 1 when the armour does not list it. */
export function coefficient(armor: ArmorDef | null, damageType: string): number {
  if (armor === null) return 1;
  const c = armor.multiplier[damageType];
  return c === undefined ? 1 : c;
}

/** Damage after armour: unchanged for the two unresistable types, else `damage * coefficient`, floored at 0. */
export function adjustDamage(armor: ArmorDef | null, damageType: string, damage: number): number {
  if (bypassesArmor(damageType)) return damage;
  const out = damage * coefficient(armor, damageType);
  return out < 0 ? 0 : out;
}
