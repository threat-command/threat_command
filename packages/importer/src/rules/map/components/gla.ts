// The mapper of each GLA-milestone component type (`gen.rules/5`, plan section 6 item 1): exactly `SIM_COMPONENT_TYPES_V5`. `container.transport` and `body.undead` supersede the earlier
// mappers of those types (the eight transport keys, `secondLifeMaxHealth`); the other 24 types had no mapper before schema 5.
import type { ComponentMapper } from './index';
import { mapAiWorker, mapCrateSalvage, mapDemoTrap, mapDeathRebuildHole, mapGrantStealth, mapPowerCashBounty, mapProductionExitSpawnPoint, mapRebuildHole, mapUpgradeReplaceObject } from './glaA';
import {
  mapBodyUndead, mapContainRiderChange, mapContainTransportV5, mapContainTunnel, mapMobMemberSlaved, mapSlowDeathBattleBus, mapSpawnAfterCooldown,
} from './glaB';
import {
  mapHijacker, mapInfiltrateCarBomb, mapInfiltrateCommandCenter, mapInfiltrateFakeBuilding, mapInfiltrateHijack, mapInfiltrateInternetCenter, mapInfiltrateMilitaryFactory,
  mapInfiltratePowerPlant, mapInfiltrateSuperweapon, mapInfiltrateSupplyCenter,
} from './glaC';

export const COMPONENT_MAPPERS_V5: Readonly<Record<string, ComponentMapper>> = {
  // WP-A
  'ai.worker': mapAiWorker,
  'death.rebuildHole': mapDeathRebuildHole,
  'rebuildHole': mapRebuildHole,
  'upgrade.replaceObject': mapUpgradeReplaceObject,
  'crate.salvage': mapCrateSalvage,
  'power.cashBounty': mapPowerCashBounty,
  'productionExit.spawnPoint': mapProductionExitSpawnPoint,
  'demoTrap': mapDemoTrap,
  'grantStealth': mapGrantStealth,
  // WP-B
  'container.tunnel': mapContainTunnel,
  'container.riderChange': mapContainRiderChange,
  'body.undead': mapBodyUndead,
  'slowDeath.battleBus': mapSlowDeathBattleBus,
  'mobMemberSlaved': mapMobMemberSlaved,
  'spawnAfterCooldown': mapSpawnAfterCooldown,
  'container.transport': mapContainTransportV5,
  // WP-C
  'hijacker': mapHijacker,
  'infiltrate.hijack': mapInfiltrateHijack,
  'infiltrate.carBomb': mapInfiltrateCarBomb,
  'infiltrate.powerPlant': mapInfiltratePowerPlant,
  'infiltrate.supplyCenter': mapInfiltrateSupplyCenter,
  'infiltrate.militaryFactory': mapInfiltrateMilitaryFactory,
  'infiltrate.commandCenter': mapInfiltrateCommandCenter,
  'infiltrate.superweapon': mapInfiltrateSuperweapon,
  'infiltrate.internetCenter': mapInfiltrateInternetCenter,
  'infiltrate.fakeBuilding': mapInfiltrateFakeBuilding,
};
