// Owner: WP-C. Builds an object's combat components from its ruleset entry (plan 6.1 "Core: weapons, weapon sets,
// armour, experience ... ported"). The weapon set, armour sets and experience table are object-level fields in the
// ruleset, not modules, so the content compiler (WP-A) calls `withCombatComponents` once per template to add the
// synthetic components `weapons`, `experience` and (when the AI config has turrets) `turrets`, and to give each
// body the object's armour sets. Config shapes are the local ones in body.ts, weaponSet.ts, experience.ts and turret.ts.

import type { SimComponentSpec } from '@threat-command/packs/sim';
import type { WeaponSlot } from '../contracts';
import type { ArmorSetConfig, BodyConfig } from './body';
import type { ExperienceConfig } from './experience';
import type { TurretsConfig } from './turret';
import type { WeaponSetConfig, WeaponsConfig } from './weaponSet';

/** The object-level fields combat reads; a `gen.rules/0` or `/1` object entry satisfies this structurally. */
export interface ObjectCombatRule {
  armorSets: readonly { conditions: readonly string[]; armor: string | null }[];
  weaponSets: readonly { conditions: readonly string[]; weapons: readonly { slot: WeaponSlot; ref: string }[]; shareReloadTime: boolean }[];
  experience: { value: readonly number[]; required: readonly number[]; trainable: boolean };
}

export function withCombatComponents(
  rule: ObjectCombatRule,
  components: readonly SimComponentSpec[],
  turrets?: TurretsConfig,
): SimComponentSpec[] {
  const armorSets: ArmorSetConfig[] = rule.armorSets.map((s) => ({ conditions: [...s.conditions], armor: s.armor }));
  const out: SimComponentSpec[] = components.map((c) =>
    c.type.startsWith('body.') ? { ...c, config: { ...(c.config as BodyConfig), armorSets } } : c);
  if (rule.weaponSets.some((s) => s.weapons.length > 0)) {
    const sets: WeaponSetConfig[] = rule.weaponSets.map((s) => ({
      conditions: [...s.conditions], weapons: s.weapons.map((w) => ({ slot: w.slot, ref: w.ref })), shareReloadTime: s.shareReloadTime,
    }));
    const config: WeaponsConfig = { sets };
    out.push({ type: 'weapons', key: 'weapons', config });
  }
  if (rule.experience.trainable || rule.experience.value.some((v) => v > 0)) {
    const config: ExperienceConfig = { value: [...rule.experience.value], required: [...rule.experience.required], trainable: rule.experience.trainable };
    out.push({ type: 'experience', key: 'experience', config });
  }
  if (turrets !== undefined && turrets.turrets.length > 0) out.push({ type: 'turrets', key: 'turrets', config: turrets });
  return out;
}
