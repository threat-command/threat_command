// Object modules to components (plan sections 6.3, 6.5 and 9.2). The module map decides the engine type and the
// domain. A rules-domain module becomes one component: its type from the map, its tag as the opaque key, a native
// `config` from the type's mapper and the leftover lines verbatim in `unmapped`. A type without a mapper (anything
// outside the Milestone 4 set) keeps `config: {}` and its whole block in `unmapped`. A skin-domain module goes
// verbatim to the skin leftovers. Reads go through the entry cursor, so the ledger sees every line.
import type { ComponentV0, UnmappedEntryV0 } from '@threat-command/packs';
import type { BlockCursor, EntryCursor, MapContext } from '../../contracts';
import type { Where } from '../reader';
import { scanReal } from '../tokens';
import { mapAiBasic, mapAiJet, mapAiMissile } from './ai';
import { mapBody, mapPhysics } from './body';
import { mapContainHelix, mapContainOverlord, mapContainTransport } from './contain';
import { mapDestroy, mapInstant, mapSlowBasic, mapSlowHelicopter, mapSlowJet } from './death';
import {
  mapAiChinook, mapAiDozer, mapAiSupplyTruck, mapDockRepair, mapDockSupplyCenter, mapDockSupplyWarehouse, mapOnCreateGrantUpgrade,
  mapOnCreateSupplyCenter, mapOnCreateSupplyWarehouse, mapOvercharge, mapPowerPlant, mapProduction, mapProductionExitDefault,
  mapProductionExitQueue, mapProductionExitSupplyCenter, mapRadar,
} from './economy';
import {
  mapAutoHeal, mapBaseRegenerate, mapCrateMoney, mapCrateUnit, mapCrateVeterancy, mapDeathDropCrate, mapDeathRemoveUpgrade, mapDeathSpawn, mapSpawn,
} from './lifecycle';
import {
  mapAssistedTargeting, mapAutoFindHealing, mapContainHeal, mapCountermeasures, mapDeathFireWeapon, mapFireWeaponPeriodic, mapFlammable, mapHorde,
  mapOnCreateLockWeapon, mapOnCreateVeterancy, mapParkingPlace, mapPropagandaTower, mapSquish, mapStealth, mapStealthDetector,
} from './m6';
import { COMPONENT_MAPPERS_V5 } from './gla';
import { COMPONENT_MAPPERS_M3B } from './m3b';
import { COMPONENT_MAPPERS_V4 } from './m6b';
import { mapDumbProjectile, mapHeightDie, mapLifetime } from './misc';
import { Scope } from './scope';
import { drawModels, modelsForConditions } from './shared';
import {
  mapUpgradeArmorSet, mapUpgradeCommandSet, mapUpgradeExperienceScalar, mapUpgradeGrantScience, mapUpgradeLocomotorSet, mapUpgradeMaxHealth,
  mapUpgradeModelCondition, mapUpgradePassengersFire, mapUpgradePowerPlant, mapUpgradeRadar, mapUpgradeSpawn, mapUpgradeSubObjects,
  mapUpgradeUnpausePower, mapUpgradeWeaponBonus, mapUpgradeWeaponSet,
} from './upgrades';

/** Type used for a module whose Zero Hour name has no module-map row (the resolver reports it as an error). */
export const UNKNOWN_COMPONENT_TYPE = 'unknown';

export type ComponentMapper = (s: Scope) => object;

/** The mapper of each Milestone 4 component type (engine type name). `body.*` is handled by prefix. */
export const COMPONENT_MAPPERS: Readonly<Record<string, ComponentMapper>> = {
  'physics': mapPhysics,
  'death.destroy': mapDestroy,
  'death.instant': mapInstant,
  'slowDeath.basic': mapSlowBasic,
  'slowDeath.helicopter': mapSlowHelicopter,
  'slowDeath.jet': mapSlowJet,
  'lifetime': mapLifetime,
  'deletion': mapLifetime,
  'heightDie': mapHeightDie,
  'dumbProjectile': mapDumbProjectile,
  'ai.missile': mapAiMissile,
  'ai.basic': mapAiBasic,
  'ai.transport': mapAiBasic,
  'ai.jet': mapAiJet,
};

/** The mapper of each Milestone 5 component type (`gen.rules/2`, plan section 7 item 3). */
export const COMPONENT_MAPPERS_V2: Readonly<Record<string, ComponentMapper>> = {
  'production': mapProduction,
  'productionExit.default': mapProductionExitDefault,
  'productionExit.queue': mapProductionExitQueue,
  'productionExit.supplyCenter': mapProductionExitSupplyCenter,
  'ai.dozer': mapAiDozer,
  'ai.supplyTruck': mapAiSupplyTruck,
  'ai.chinook': mapAiChinook,
  'dock.supplyCenter': mapDockSupplyCenter,
  'dock.supplyWarehouse': mapDockSupplyWarehouse,
  'dock.repair': mapDockRepair,
  'onCreate.supplyCenter': mapOnCreateSupplyCenter,
  'onCreate.supplyWarehouse': mapOnCreateSupplyWarehouse,
  'onCreate.grantUpgrade': mapOnCreateGrantUpgrade,
  'powerPlant': mapPowerPlant,
  'overcharge': mapOvercharge,
  'radar': mapRadar,
  'upgrade.armorSet': mapUpgradeArmorSet,
  'upgrade.weaponSet': mapUpgradeWeaponSet,
  'upgrade.commandSet': mapUpgradeCommandSet,
  'upgrade.maxHealth': mapUpgradeMaxHealth,
  'upgrade.locomotorSet': mapUpgradeLocomotorSet,
  'upgrade.experienceScalar': mapUpgradeExperienceScalar,
  'upgrade.weaponBonus': mapUpgradeWeaponBonus,
  'upgrade.spawn': mapUpgradeSpawn,
  'upgrade.modelCondition': mapUpgradeModelCondition,
  'upgrade.subObjects': mapUpgradeSubObjects,
  'upgrade.unpausePower': mapUpgradeUnpausePower,
  'upgrade.passengersFire': mapUpgradePassengersFire,
  'upgrade.grantScience': mapUpgradeGrantScience,
  'upgrade.radar': mapUpgradeRadar,
  'upgrade.powerPlant': mapUpgradePowerPlant,
  'container.transport': mapContainTransport,
  'container.overlord': mapContainOverlord,
  'container.helix': mapContainHelix,
  'death.spawn': mapDeathSpawn,
  'death.dropCrate': mapDeathDropCrate,
  'death.removeUpgrade': mapDeathRemoveUpgrade,
  'spawn': mapSpawn,
  'crate.money': mapCrateMoney,
  'crate.veterancy': mapCrateVeterancy,
  'crate.unit': mapCrateUnit,
  'autoHeal': mapAutoHeal,
  'baseRegenerate': mapBaseRegenerate,
};

/** The mapper of each Milestone 6 component type (`gen.rules/3`, plan section 7.3 item 2). */
export const COMPONENT_MAPPERS_V3: Readonly<Record<string, ComponentMapper>> = {
  'parkingPlace': mapParkingPlace,
  'countermeasures': mapCountermeasures,
  'assistedTargeting': mapAssistedTargeting,
  'flammable': mapFlammable,
  'fireWeapon.periodic': mapFireWeaponPeriodic,
  'death.fireWeapon': mapDeathFireWeapon,
  'squish': mapSquish,
  'horde': mapHorde,
  'propagandaTower': mapPropagandaTower,
  'container.heal': mapContainHeal,
  'autoFindHealing': mapAutoFindHealing,
  'onCreate.veterancy': mapOnCreateVeterancy,
  'onCreate.lockWeapon': mapOnCreateLockWeapon,
  'stealth': mapStealth,
  'stealthDetector': mapStealthDetector,
};

export { COMPONENT_MAPPERS_V4, COMPONENT_MAPPERS_V5 };

/** The gen.rules/1 mapper of a type (the Milestone 4 set). */
export function componentMapperFor(type: string): ComponentMapper | undefined {
  return type.startsWith('body.') ? mapBody : COMPONENT_MAPPERS[type];
}

/** The mapper of a type at the given schema: schema 2 adds the Milestone 5 set to the Milestone 4 one, schema 3 the Milestone 6 set, schema 4 the Milestone 6b set (which supersedes `ai.chinook`), schema 5 the GLA set (which supersedes `container.transport`). */
export function componentMapperForSchema(type: string, schema: 0 | 1 | 2 | 3 | 4 | 5 | 6): ComponentMapper | undefined {
  return (schema >= 5 ? COMPONENT_MAPPERS_V5[type] : undefined)
    ?? (schema >= 4 ? (COMPONENT_MAPPERS_V4 as Readonly<Record<string, ComponentMapper>>)[type] : undefined)
    ?? (schema >= 4 ? (COMPONENT_MAPPERS_M3B as Readonly<Record<string, ComponentMapper>>)[type] : undefined)
    ?? (schema >= 3 ? COMPONENT_MAPPERS_V3[type] : undefined) ?? (schema >= 2 ? COMPONENT_MAPPERS_V2[type] : undefined) ?? componentMapperFor(type);
}

const BODY_KEYS_V0 = ['MaxHealth', 'InitialHealth'] as const;

/**
 * A module as a component, from a module cursor: the native config and the verbatim leftovers (at most one block).
 * Shared by the importer and by `migrate-rules`, which runs it over a cursor built from a v0 component's `unmapped`.
 */
export function mapComponent(
  type: string, mod: BlockCursor, ctx: MapContext, w: Where, models: () => readonly string[] = () => [],
  stateModels: (conditions: readonly string[]) => readonly string[] = () => [],
): { config: object; unmapped: UnmappedEntryV0[] } | undefined {
  const mapper = componentMapperForSchema(type, ctx.rulesSchema ?? 1);
  if (!mapper) return undefined;
  const scope = new Scope(mod, ctx, w, models, stateModels);
  const config = mapper(scope);
  const left = scope.finish();
  return { config, unmapped: left.length > 0 ? [{ block: mod.header.join(' '), entries: left }] : [] };
}

export function mapModules(cur: EntryCursor, ctx: MapContext, w: Where): { components: ComponentV0[]; skin: UnmappedEntryV0[] } {
  const components: ComponentV0[] = [];
  const skin: UnmappedEntryV0[] = [];
  let modelCache: string[] | undefined;
  let models: (() => readonly string[]) | undefined;
  for (const m of cur.entry.modules) {
    const row = ctx.modules(m.zh);
    if (row?.domain === 'skin') {
      skin.push(...cur.module(m, []).unmapped);
      continue;
    }
    const type = row?.type ?? UNKNOWN_COMPONENT_TYPE;
    if (ctx.rulesSchema === 0) {
      // gen.rules/0: only `body.*` has native config, everything else is verbatim (kept so v0 packs can be produced for migration tests)
      const isBody = row !== undefined && (row.slot === 'body' || row.type.startsWith('body.'));
      const { taken, unmapped } = cur.module(m, isBody ? BODY_KEYS_V0 : []);
      const config: { [field: string]: number } = {};
      if (isBody) {
        const byKey = new Map(taken.map((f) => [f.key.toLowerCase(), f]));
        const get = (k: string): number => scanReal(byKey.get(k.toLowerCase())?.values[0]) ?? 0;
        config.maxHealth = get('MaxHealth');
        config.initialHealth = get('InitialHealth');
      }
      components.push({ key: m.tag, type, config, unmapped });
      continue;
    }
    models ??= (): readonly string[] => (modelCache ??= drawModels(cur.entry));
    const stateModels = (conditions: readonly string[]): readonly string[] => modelsForConditions(cur.entry, conditions);
    const mapped = row === undefined ? undefined : mapComponent(type, cur.moduleCursor(m), ctx, w, models, stateModels);
    if (mapped) {
      components.push({ key: m.tag, type, config: mapped.config as unknown as ComponentV0['config'], unmapped: mapped.unmapped });
      continue;
    }
    components.push({ key: m.tag, type, config: {}, unmapped: cur.module(m, []).unmapped });
  }
  return { components, skin };
}
