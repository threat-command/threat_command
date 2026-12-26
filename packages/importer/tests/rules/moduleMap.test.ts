import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { componentMapperForSchema } from '../../src/rules/map/components/index';
import { MODULE_MAP, moduleRow } from '../../src/rules/moduleMap';

// The facts below are typed by hand from reading EA's headers and the plan; none is computed from the table.
const FAMILIES = ['body', 'ai', 'container', 'slowDeath', 'death', 'productionExit', 'dock', 'crate', 'infiltrate', 'power', 'upgrade', 'onCreate', 'fireWeapon', 'presentation', 'renderer', 'clientFx'];
const SKIN_FAMILIES = ['presentation', 'renderer', 'clientFx'];
const AI_TYPES = [
  'AIUpdateInterface', 'AssaultTransportAIUpdate', 'ChinookAIUpdate', 'DeliverPayloadAIUpdate', 'DeployStyleAIUpdate', 'DozerAIUpdate', 'FlightDeckBehavior', 'HackInternetAIUpdate',
  'JetAIUpdate', 'MissileAIUpdate', 'POWTruckAIUpdate', 'RailedTransportAIUpdate', 'SupplyTruckAIUpdate', 'TransportAIUpdate', 'WanderAIUpdate', 'WorkerAIUpdate',
];
const CARD_TYPES = ['AIUpdateInterface', 'ActiveBody', 'DefaultProductionExitUpdate', 'MaxHealthUpgrade', 'ProductionUpdate', 'SlavedUpdate', 'SpawnBehavior'];
const docsUnits = new URL('../../../../docs/units/', import.meta.url);

const family = (type: string): string => (type.includes('.') ? (type.split('.')[0] as string) : '');

describe('MODULE_MAP', () => {
  it('has 223 rows with unique ZH names', () => {
    expect(MODULE_MAP).toHaveLength(223);
    expect(new Set(MODULE_MAP.map((r) => r.zh)).size).toBe(223);
  });

  it('GEN-C-P1-1: moduleRow finds every row by exact name and nothing else', () => {
    for (const r of MODULE_MAP) expect(moduleRow(r.zh)).toBe(r);
    expect(moduleRow('NoSuchModule')).toBeUndefined();
    expect(moduleRow('destroydie')).toBeUndefined(); // EA names are case-sensitive
    expect(moduleRow('DestroyDie')?.type).toBe('death.destroy');
  });

  it('engine types follow the naming rule and never carry a ZH spelling', () => {
    const rule = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)?$/;
    const banned = ['W3D', 'OCL', 'AI', 'Behavior', 'Update', 'Module'];
    for (const r of MODULE_MAP) {
      expect(r.type, r.zh).toMatch(rule);
      for (const b of banned) expect(r.type.includes(b), `${r.zh} -> ${r.type} contains ${b}`).toBe(false);
    }
  });

  it('dotted engine types use only the families the plan allows, and every family is used', () => {
    const used = new Set<string>();
    for (const r of MODULE_MAP) {
      const f = family(r.type);
      if (f !== '') {
        expect(FAMILIES, `${r.zh} -> ${r.type}`).toContain(f);
        used.add(f);
      }
    }
    expect([...used].sort()).toEqual([...FAMILIES].sort());
  });

  it('every row has an interface, a bucketed effort, a source and a non-negative LOC', () => {
    for (const r of MODULE_MAP) {
      expect(r.interfaces.length, r.zh).toBeGreaterThanOrEqual(1);
      expect(r.eaLoc, r.zh).toBeGreaterThanOrEqual(0);
      expect(r.source, r.zh).toMatch(/\.cpp$/);
      const bucket = r.eaLoc <= 150 ? 'S' : r.eaLoc <= 400 ? 'M' : r.eaLoc <= 900 ? 'L' : 'XL';
      expect(r.effort, `${r.zh} (${r.eaLoc} lines)`).toBe(bucket);
    }
    expect(new Set(MODULE_MAP.map((r) => r.effort))).toEqual(new Set(['S', 'M', 'L', 'XL']));
  });

  it('skin-domain rows are exactly the draw, client-update and presentation rows', () => {
    const skin = MODULE_MAP.filter((r) => r.domain === 'skin');
    const expected = MODULE_MAP.filter((r) => r.slot === 'draw' || r.slot === 'clientUpdate' || family(r.type) === 'presentation');
    expect(skin.length).toBeGreaterThan(0);
    expect(skin.map((r) => r.zh).sort()).toEqual(expected.map((r) => r.zh).sort());
    expect(skin).toHaveLength(29); // 19 draws, 4 client updates, 6 presentation behaviours
    for (const r of skin) expect(SKIN_FAMILIES, r.zh).toContain(family(r.type));
    for (const r of MODULE_MAP.filter((x) => x.domain === 'rules')) expect(SKIN_FAMILIES, r.zh).not.toContain(family(r.type));
  });

  it('slots: 193 behaviours, 7 bodies, 19 draws, 4 client updates, and only bodies carry the body interface', () => {
    const count = (s: string): number => MODULE_MAP.filter((r) => r.slot === s).length;
    expect([count('behavior'), count('body'), count('draw'), count('clientUpdate')]).toEqual([193, 7, 19, 4]);
    for (const r of MODULE_MAP) {
      expect(r.interfaces.includes('body'), r.zh).toBe(r.slot === 'body');
      expect(r.interfaces.includes('draw'), r.zh).toBe(r.slot === 'draw');
      expect(r.interfaces.includes('clientUpdate'), r.zh).toBe(r.slot === 'clientUpdate');
    }
  });

  it('status: the 149 ported and 13 partial rows are the factories `realParts` registers (re-derived at the Milestone 6b integration from the registry; AIUpdateInterface and TransportAIUpdate are the base AI, not factories); every other row is unported', () => {
    const zhOf = (status: string): string[] => MODULE_MAP.filter((r) => r.status === status).map((r) => r.zh).sort();
    expect(zhOf('ported')).toEqual([
      'ActiveBody', 'ArmorUpgrade', 'AssaultTransportAIUpdate', 'AssistedTargetingUpdate', 'AutoDepositUpdate', 'AutoFindHealingUpdate', 'AutoHealBehavior',
      'BaseRegenerateUpdate', 'BattlePlanUpdate', 'BridgeScaffoldBehavior', 'BridgeTowerBehavior', 'BunkerBusterBehavior', 'CashHackSpecialPower', 'CleanupAreaPower', 'CleanupHazardUpdate', 'CommandSetUpgrade',
      'CostModifierUpgrade', 'CountermeasuresBehavior', 'CreateCrateDie', 'CreateObjectDie', 'CrushDie', 'DefaultProductionExitUpdate', 'DeletionUpdate',
      'DeliverPayloadAIUpdate', 'DeployStyleAIUpdate', 'DestroyDie', 'DozerAIUpdate', 'DynamicShroudClearingRangeUpdate', 'EMPUpdate', 'EjectPilotDie',
      'ExperienceScalarUpgrade', 'FireWeaponUpdate', 'FireWeaponWhenDamagedBehavior', 'FireWeaponWhenDeadBehavior', 'FirestormDynamicGeometryInfoUpdate',
      'FlammableUpdate', 'FloatUpdate', 'GarrisonContain', 'GenerateMinefieldBehavior', 'GrantScienceUpgrade', 'GrantUpgradeCreate', 'HackInternetAIUpdate',
      'HealContain', 'HeightDieUpdate', 'HelicopterSlowDeathBehavior', 'HelixContain', 'HighlanderBody', 'HordeUpdate', 'ImmortalBody', 'InactiveBody',
      'InstantDeathBehavior', 'InternetHackContain', 'JetAIUpdate', 'JetSlowDeathBehavior', 'KeepObjectDie', 'LeafletDropBehavior', 'LifetimeUpdate', 'LockWeaponCreate',
      'LocomotorSetUpgrade', 'MaxHealthUpgrade', 'MinefieldBehavior', 'MissileLauncherBuildingUpdate', 'ModelConditionUpgrade', 'MoneyCrateCollide',
      'NeutronBlastBehavior', 'NeutronMissileSlowDeathBehavior', 'NeutronMissileUpdate', 'OCLSpecialPower', 'OCLUpdate', 'ObjectCreationUpgrade', 'OverchargeBehavior',
      'OverlordContain', 'ParachuteContain', 'ParkingPlaceBehavior', 'ParticleUplinkCannonUpdate', 'PassengersFireUpgrade', 'PointDefenseLaserUpdate', 'PoisonedBehavior',
      'PowerPlantUpdate', 'PowerPlantUpgrade', 'PreorderCreate', 'ProductionUpdate', 'ProjectileStreamUpdate', 'PropagandaTowerBehavior', 'QueueProductionExitUpdate',
      'RadarUpdate', 'RadarUpgrade', 'RepairDockUpdate', 'SlavedUpdate', 'SmartBombTargetHomingUpdate', 'SpawnBehavior', 'SpecialAbility', 'SpecialPowerCompletionDie',
      'SpecialPowerCreate', 'SpectreGunshipDeploymentUpdate', 'SpectreGunshipUpdate', 'SpyVisionSpecialPower', 'SpyVisionUpdate', 'SquishCollide',
      'StealthDetectorUpdate', 'StealthUpgrade', 'StickyBombUpdate', 'StructureBody', 'StructureCollapseUpdate', 'StructureToppleUpdate', 'SubObjectsUpgrade',
      'SupplyCenterCreate', 'SupplyCenterDockUpdate', 'SupplyCenterProductionExitUpdate', 'SupplyTruckAIUpdate', 'SupplyWarehouseCreate', 'SupplyWarehouseDockUpdate',
      'TechBuildingBehavior', 'TransportContain', 'UnitCrateCollide', 'UnpauseSpecialPowerUpgrade', 'UpgradeDie', 'VeterancyCrateCollide', 'VeterancyGainCreate',
      'WanderAIUpdate', 'WeaponBonusUpdate', 'WeaponBonusUpgrade', 'WeaponSetUpgrade',
      // the GLA milestone (re-derived at its integration from the same registry): the 25 GLA types and StealthUpdate, whose disguise is now in
      'WorkerAIUpdate', 'UndeadBody', 'TunnelContain', 'RiderChangeContain', 'SalvageCrateCollide', 'RebuildHoleExposeDie', 'DemoTrapUpdate', 'GrantStealthBehavior', 'HijackerUpdate', 'ConvertToCarBombCrateCollide', 'ConvertToHijackedVehicleCrateCollide', 'SabotagePowerPlantCrateCollide', 'SabotageSuperweaponCrateCollide', 'SabotageCommandCenterCrateCollide', 'SabotageSupplyCenterCrateCollide', 'SabotageMilitaryFactoryCrateCollide', 'SabotageFakeBuildingCrateCollide', 'SabotageInternetCenterCrateCollide', 'MobMemberSlavedUpdate', 'CashBountyPower', 'SpawnPointProductionExitUpdate', 'RebuildHoleBehavior', 'BattleBusSlowDeathBehavior', 'FireOCLAfterWeaponCooldownUpdate', 'ReplaceObjectUpgrade', 'StealthUpdate',
    ].sort());
    expect(zhOf('partial')).toEqual([
      'AIUpdateInterface', 'BridgeBehavior', 'ChinookAIUpdate', 'CommandButtonHuntUpdate', 'DumbProjectileBehavior', 'HiveStructureBody', 'MissileAIUpdate', 'PhysicsBehavior',
      'PilotFindVehicleUpdate', 'RailroadBehavior', 'SlowDeathBehavior', 'SpecialAbilityUpdate', 'TransportAIUpdate',
    ].sort());
    // every partial row says what is missing
    for (const r of MODULE_MAP.filter((x) => x.status === 'partial')) expect(r.note?.length ?? 0, r.zh).toBeGreaterThan(10);
    expect(MODULE_MAP.filter((r) => r.status !== 'partial' && r.status !== 'ported').every((r) => r.status === 'unported')).toBe(true);
    // a ported or partial row has a mapper (at the latest schema); a rules row may have a mapper and no factory yet (the gen.rules/4 types before their work package lands)
    for (const r of MODULE_MAP) if (r.status !== 'unported') expect(componentMapperForSchema(r.type, 5) !== undefined, r.zh).toBe(true);
    // every skin row is unported
    for (const r of MODULE_MAP.filter((x) => x.domain === 'skin')) expect(r.status, r.zh).toBe('unported');
  });

  it('interfaces come from EA getInterfaceMask through the class hierarchy (hand-typed spot checks)', () => {
    const ifaces = (zh: string): string[] => [...(moduleRow(zh)?.interfaces ?? ['MISSING'])].sort();
    expect(ifaces('DestroyDie')).toEqual(['die']);
    expect(ifaces('FXListDie')).toEqual(['die', 'upgrade']); // BehaviorModule (0) | UPGRADE | DIE
    expect(ifaces('SlowDeathBehavior')).toEqual(['die', 'update']);
    expect(ifaces('PhysicsBehavior')).toEqual(['collide', 'update']);
    expect(ifaces('BridgeBehavior')).toEqual(['damage', 'die', 'update']); // three-line expression
    expect(ifaces('OpenContain')).toEqual(['collide', 'contain', 'damage', 'die', 'update']);
    expect(ifaces('TunnelContain')).toEqual(['collide', 'contain', 'create', 'damage', 'die', 'update']); // OpenContain | CREATE
    expect(ifaces('MinefieldBehavior')).toEqual(['collide', 'damage', 'die', 'update']);
    expect(ifaces('AutoHealBehavior')).toEqual(['damage', 'update', 'upgrade']);
    expect(ifaces('MaxHealthUpgrade')).toEqual(['upgrade']);
    expect(ifaces('OCLSpecialPower')).toEqual(['specialPower']);
    expect(ifaces('ActiveBody')).toEqual(['body']);
    expect(ifaces('W3DModelDraw')).toEqual(['draw']);
    expect(ifaces('LaserUpdate')).toEqual(['clientUpdate']);
    expect(ifaces('DestroyDie')).not.toContain('destroy'); // DestroyDie is a die module; the destroy interface belongs to DestroyModule
  });

  it('isAi is true for exactly the 16 modules whose data derives from AIUpdateModuleData', () => {
    expect(MODULE_MAP.filter((r) => r.isAi).map((r) => r.zh).sort()).toEqual([...AI_TYPES].sort());
  });

  it('design-card flags: seven component types, each naming an existing card under docs/units', () => {
    const flagged = MODULE_MAP.filter((r) => r.cards.length > 0);
    expect(flagged.map((r) => r.zh).sort()).toEqual([...CARD_TYPES].sort());
    expect(moduleRow('SpawnBehavior')?.type).toBe('spawn');
    expect(moduleRow('SlavedUpdate')?.type).toBe('slaved');
    expect(moduleRow('MaxHealthUpgrade')?.type).toBe('upgrade.maxHealth');
    for (const r of flagged) {
      for (const stem of r.cards) expect(existsSync(new URL(`${stem}.md`, docsUnits)), `${r.zh} -> docs/units/${stem}.md`).toBe(true);
    }
    expect(existsSync(new URL('drone-operator.md', docsUnits))).toBe(true);
  });
});
