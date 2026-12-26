// The 15 upgrade module types reachable for USA and China (Milestone 5 plan 3.6, 7 item 3). Every module carries the
// UpgradeMux fields (UpgradeModule.h); the type-specific fields are those of the module's own data class
// (CommandSetUpgrade.h, MaxHealthUpgrade.cpp, ExperienceScalarUpgrade.cpp, ObjectCreationUpgrade.cpp, ModelConditionUpgrade.cpp,
// SubObjectsUpgrade.cpp, UnpauseSpecialPowerUpgrade.cpp, GrantScienceUpgrade.cpp, RadarUpgrade.cpp).
import type {
  UpgradeArmorSetConfig, UpgradeCommandSetConfig, UpgradeExperienceScalarConfig, UpgradeGrantScienceConfig, UpgradeLocomotorSetConfig,
  UpgradeMaxHealthConfig, UpgradeModelConditionConfig, UpgradePassengersFireConfig, UpgradePowerPlantConfig, UpgradeRadarConfig,
  UpgradeSpawnConfig, UpgradeSubObjectsConfig, UpgradeUnpausePowerConfig, UpgradeWeaponBonusConfig, UpgradeWeaponSetConfig,
} from '@threat-command/packs/sim';
import { toEngineCondition } from '../../../ini/conditions';
import { MAX_HEALTH_CHANGE_TYPES } from '../names';
import { ref } from '../refs';
import { isNone } from '../tokens';
import type { Scope } from './scope';
import { mux, upgradeRef } from './shared';

export const mapUpgradeArmorSet = (s: Scope): UpgradeArmorSetConfig => mux(s);
export const mapUpgradeWeaponSet = (s: Scope): UpgradeWeaponSetConfig => mux(s);
export const mapUpgradeLocomotorSet = (s: Scope): UpgradeLocomotorSetConfig => mux(s);
export const mapUpgradeWeaponBonus = (s: Scope): UpgradeWeaponBonusConfig => mux(s);
export const mapUpgradePassengersFire = (s: Scope): UpgradePassengersFireConfig => mux(s);
export const mapUpgradePowerPlant = (s: Scope): UpgradePowerPlantConfig => mux(s);

export function mapUpgradeCommandSet(s: Scope): UpgradeCommandSetConfig {
  const m = mux(s);
  const commandSet = ref('commandSet', s.r.word('CommandSet'), s.ctx, s.w, 'commandSet');
  const commandSetAlt = ref('commandSet', s.r.word('CommandSetAlt'), s.ctx, s.w, 'commandSetAlt');
  const trigger = s.r.word('TriggerAlt');
  return { ...m, commandSet, commandSetAlt, triggerAlt: trigger === undefined || isNone(trigger) ? null : upgradeRef(s, trigger, 'triggerAlt') };
}

export function mapUpgradeMaxHealth(s: Scope): UpgradeMaxHealthConfig {
  const m = mux(s);
  return {
    ...m,
    addMaxHealth: s.r.real('AddMaxHealth', 0),
    changeType: s.r.name('ChangeType', MAX_HEALTH_CHANGE_TYPES, 'sameCurrent') as UpgradeMaxHealthConfig['changeType'],
  };
}

export function mapUpgradeExperienceScalar(s: Scope): UpgradeExperienceScalarConfig {
  const m = mux(s);
  return { ...m, addXPScalar: s.r.real('AddXPScalar', 0) };
}

export function mapUpgradeSpawn(s: Scope): UpgradeSpawnConfig {
  const m = mux(s);
  return { ...m, ocl: s.oclKey('UpgradeObject') };
}

export function mapUpgradeModelCondition(s: Scope): UpgradeModelConditionConfig {
  const m = mux(s);
  // ModelConditionFlags::parseSingleBitFromINI: one condition name; MODELCONDITION_INVALID when absent
  const flag = s.r.word('ConditionFlag');
  return { ...m, conditionFlag: flag === undefined ? '' : toEngineCondition(flag) };
}

export function mapUpgradeSubObjects(s: Scope): UpgradeSubObjectsConfig {
  const m = mux(s);
  // parseAsciiStringVectorAppend: every line adds its tokens; names are lower case like the skin's hidden-node lists
  return { ...m, showSubObjects: s.tokens('ShowSubObjects').map((n) => n.toLowerCase()), hideSubObjects: s.tokens('HideSubObjects').map((n) => n.toLowerCase()) };
}

export function mapUpgradeUnpausePower(s: Scope): UpgradeUnpausePowerConfig {
  const m = mux(s);
  return { ...m, specialPower: ref('specialPower', s.r.word('SpecialPowerTemplate'), s.ctx, s.w, 'specialPower') };
}

export function mapUpgradeGrantScience(s: Scope): UpgradeGrantScienceConfig {
  const m = mux(s);
  return { ...m, grantScience: ref('science', s.r.word('GrantScience'), s.ctx, s.w, 'grantScience') };
}

export function mapUpgradeRadar(s: Scope): UpgradeRadarConfig {
  const m = mux(s);
  return { ...m, disableProof: s.r.bool('DisableProof', false) };
}
