// The gen.rules/5 mappers of the GLA milestone's work package C (plan section 4 and 6.1): the hijacker, the hijack, car-bomb and seven sabotage crate collides. They all derive from
// `CrateCollideModuleData` (CrateCollide.cpp:55-90), so each carries the shared crate fields; the sabotage ones add one duration or amount (constructor 0). The execute FX, execute
// animation keys and the car bomb's `FXList` stay in `unmapped`.
import type {
  HijackerConfig, InfiltrateCarBombConfig, InfiltrateCommandCenterConfig, InfiltrateFakeBuildingConfig, InfiltrateHijackConfig, InfiltrateInternetCenterConfig,
  InfiltrateMilitaryFactoryConfig, InfiltratePowerPlantConfig, InfiltrateSuperweaponConfig, InfiltrateSupplyCenterConfig,
} from '@threat-command/packs/sim';
import { ref } from '../refs';
import { crateCommon } from './lifecycle';
import type { Scope } from './scope';

/** `HijackerUpdate` (HijackerUpdate.h:56-57): the parachute the hijacker falls with; `AttachToTargetBone` (no stock user) stays in `unmapped`. */
export function mapHijacker(s: Scope): HijackerConfig {
  return { parachuteName: ref('object', s.r.word('ParachuteName'), s.ctx, s.w, 'parachuteName') };
}

export const mapInfiltrateHijack = (s: Scope): InfiltrateHijackConfig => crateCommon(s);
export const mapInfiltrateCarBomb = (s: Scope): InfiltrateCarBombConfig => crateCommon(s);
export const mapInfiltrateCommandCenter = (s: Scope): InfiltrateCommandCenterConfig => crateCommon(s);
export const mapInfiltrateSuperweapon = (s: Scope): InfiltrateSuperweaponConfig => crateCommon(s);
export const mapInfiltrateFakeBuilding = (s: Scope): InfiltrateFakeBuildingConfig => crateCommon(s);

/** `SabotagePowerPlantCrateCollide`: `SabotagePowerDuration` (ms). */
export function mapInfiltratePowerPlant(s: Scope): InfiltratePowerPlantConfig {
  const common = crateCommon(s);
  return { ...common, sabotagePowerDurationMs: s.r.uint('SabotagePowerDuration', 0) };
}

/** `SabotageSupplyCenterCrateCollide`: `StealCashAmount`. */
export function mapInfiltrateSupplyCenter(s: Scope): InfiltrateSupplyCenterConfig {
  const common = crateCommon(s);
  return { ...common, stealCashAmount: s.r.uint('StealCashAmount', 0) };
}

/** `SabotageMilitaryFactoryCrateCollide`: `SabotageDuration` (ms). */
export function mapInfiltrateMilitaryFactory(s: Scope): InfiltrateMilitaryFactoryConfig {
  const common = crateCommon(s);
  return { ...common, sabotageDurationMs: s.r.uint('SabotageDuration', 0) };
}

/** `SabotageInternetCenterCrateCollide`: `SabotageDuration` (ms). */
export function mapInfiltrateInternetCenter(s: Scope): InfiltrateInternetCenterConfig {
  const common = crateCommon(s);
  return { ...common, sabotageDurationMs: s.r.uint('SabotageDuration', 0) };
}
