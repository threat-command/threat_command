// Owner: WP-C. Entry of the combat package: `createCombat(data)` returns the component factories and the `Combat`
// service for `SimConfig.factories` / `SimConfig.services.combat`, plus the helpers the content compiler and the
// AI use. WP-A's `src/index.ts` re-exports this module (`export * from './combat'`); until then import it by path.

import type { ComponentFactory } from '../contracts';
import { bodyFactories } from './body';
import type { CombatData } from './data';
import { deletionFactory } from './deletion';
import { destroyFactory } from './death/destroy';
import { instantFactory } from './death/instant';
import { slowDeathFactories } from './death/slowDeath';
import { experienceFactory } from './experience';
import { heightDieFactory } from './heightDie';
import { lifetimeFactory } from './lifetime';
import { dumbProjectileFactory } from './projectiles/dumb';
import { missileFactory } from './projectiles/missile';
import { createRuntime, createService } from './runtime';
import type { CombatRuntime, CombatService } from './runtime';
import { createTargeting } from './targeting';
import { turretsFactory } from './turret';
import { weaponsFactory } from './weaponSet';

export interface CombatSystem {
  /** Register in `SimConfig.factories`. */
  factories: ComponentFactory[];
  /** Pass as `SimConfig.services.combat`. */
  service: CombatService;
  runtime: CombatRuntime;
}

export function createCombat(data: CombatData): CombatSystem {
  const runtime = createRuntime(data);
  const service = createService(runtime, createTargeting(runtime));
  const factories: ComponentFactory[] = [
    ...bodyFactories(runtime),
    experienceFactory(runtime),
    weaponsFactory(runtime),
    turretsFactory(runtime),
    destroyFactory(runtime),
    instantFactory(runtime),
    ...slowDeathFactories(runtime),
    lifetimeFactory(runtime),
    deletionFactory(runtime),
    heightDieFactory(runtime),
    dumbProjectileFactory(runtime),
    missileFactory(runtime),
  ];
  return { factories, service, runtime };
}

export { attackStep } from './attack';
export type { AttackResult, AttackStep } from './attack';
export { adjustDamage, bypassesArmor, coefficient } from './armor';
export { computeBonus, neutralBonus } from './bonuses';
export { bestMatch } from './match';
export { combatDataFromContent, combatDataFromDefs, globalBonusesOf, scatterOf, shotsPerBarrelOf } from './data';
export type {
  BonusEntry, BonusField, CombatData, WeaponBonus,
} from './data';
export { calcDamageState, scoreTheKill } from './body';
export type { ArmorSetConfig, BodyConfig } from './body';
export { dealWeaponDamage } from './radiusDamage';
export type { DamageEvent } from './radiusDamage';
export { canAutoTarget } from './targeting';
export { withCombatComponents } from './templates';
export type { ObjectCombatRule } from './templates';
export type { CombatService } from './runtime';
export type { ExperienceConfig } from './experience';
export type { TurretConfig, TurretsConfig } from './turret';
export type { WeaponSetConfig, WeaponsConfig } from './weaponSet';
export type { DumbProjectileConfig } from './projectiles/dumb';
export type { MissileConfig } from './projectiles/missile';
export type { SlowDeathConfig } from './death/slowDeath';
export type { InstantDeathConfig } from './death/instant';
export type { LifetimeConfig } from './lifetime';
export type { HeightDieConfig } from './heightDie';
export type {
  CombatBodySlot, CombatExperienceSlot, CombatTurretsSlot, CombatWeaponsSlot, LaunchableProjectile, ProjectileLaunch, WeaponStatus,
} from './slots';
export { bodyOf, experienceOf, projectileOf, turretsOf, weaponsOf } from './slots';
