// An INDEPENDENT reading of the GLA values the gate scenarios and the importer's gen.rules/5 mappers rest on (GLA milestone plan sections 6 and 9, WP-D), in the style of m6bOracle.ts:
// raw INI through `parseIni`, W3D bones through the econOracle code, the skirmish scripts through `parseScb`, tokens through parseInt / parseFloat and an own `%` strip. It shares
// nothing with `rules/source`, `rules/map` or the name tables, so a mapper bug cannot hide behind itself. Hand-coded rules (each cited next to its reader):
//   1. the last occurrence of a key in a module wins; a key a module does not state has the EA module-data constructor's value (the `DEFAULT` column below, read from
//      `.ref/.../GameLogic/Object/**` and written out by hand);
//   2. a percent (`HoleHealthRegen%PerSecond = 0.5%`, `Bounty = 20%`) is the number before the `%` as the INI writes it;
//   3. a `Rider1..8` row is `NAME MODELCONDITION WEAPONSET STATUS COMMANDSET LOCOMOTORSET`, six whitespace tokens.
// `GLA_FIELDS` is the table the real test compares one config field per INI key against; the functions after it read the structured values (riders, spawn points, the weapon flag,
// the tunnel capacity, the skirmish scripts' GLA call counts) the same way.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeIniText, parseIni, parseScb } from '@threat-command/formats';
import type { IniBlock, Vfs } from '@threat-command/formats';
import { lastField } from './iniOracle';
import { modelBones } from './econOracle';
import type { EconOracle, OracleModule } from './econOracle';

const lc = (s: string): string => s.toLowerCase();

export type GlaKind = 'uint' | 'int' | 'real' | 'bool' | 'ref' | 'word';
/** [config field, INI key, how the token reads, the constructor's value when the key is absent] */
export type GlaField = readonly [field: string, key: string, kind: GlaKind, def: number | boolean | string | null];
export interface GlaSpec { zh: string; fields: readonly GlaField[] }

const crate = (zh: string, ...more: GlaField[]): GlaSpec => ({
  zh,
  fields: [
    ['forbidOwnerPlayer', 'ForbidOwnerPlayer', 'bool', false], ['buildingPickup', 'BuildingPickup', 'bool', false], ['humanOnly', 'HumanOnly', 'bool', false],
    ['pickupScience', 'PickupScience', 'ref', null], ...more,
  ],
});

/** Every GLA component type, the EA module it is read from and every config field that is one INI key (list, enum and structured fields are read below). */
export const GLA_FIELDS: Readonly<Record<string, GlaSpec>> = {
  // WorkerAIUpdate.h:82-92
  'ai.worker': { zh: 'WorkerAIUpdate', fields: [
    ['repairHealthPercentPerSecond', 'RepairHealthPercentPerSecond', 'real', 0], ['boredTimeMs', 'BoredTime', 'real', 0], ['boredRange', 'BoredRange', 'real', 0], ['maxBoxes', 'MaxBoxes', 'int', 0],
    ['supplyCenterActionDelayMs', 'SupplyCenterActionDelay', 'uint', 0], ['supplyWarehouseActionDelayMs', 'SupplyWarehouseActionDelay', 'uint', 0],
    ['supplyWarehouseScanDistance', 'SupplyWarehouseScanDistance', 'real', 100], ['upgradedSupplyBoost', 'UpgradedSupplyBoost', 'int', 0],
  ] },
  // RebuildHoleExposeDie.cpp:57-75
  'death.rebuildHole': { zh: 'RebuildHoleExposeDie', fields: [['holeName', 'HoleName', 'ref', null], ['holeMaxHealth', 'HoleMaxHealth', 'real', 0]] },
  // RebuildHoleBehavior.cpp:53-73; 0.1 is a fraction in EA, so 10 as the INI's percent
  'rebuildHole': { zh: 'RebuildHoleBehavior', fields: [
    ['workerObjectName', 'WorkerObjectName', 'ref', null], ['workerRespawnDelayMs', 'WorkerRespawnDelay', 'uint', 0], ['holeHealthRegenPercentPerSecond', 'HoleHealthRegen%PerSecond', 'real', 10],
  ] },
  'upgrade.replaceObject': { zh: 'ReplaceObjectUpgrade', fields: [['replaceObject', 'ReplaceObject', 'ref', null]] },
  // SalvageCrateCollide.h:56-60
  'crate.salvage': crate('SalvageCrateCollide',
    ['weaponChancePercent', 'WeaponChance', 'real', 100], ['levelChancePercent', 'LevelChance', 'real', 25], ['moneyChancePercent', 'MoneyChance', 'real', 75],
    ['minMoney', 'MinMoney', 'int', 25], ['maxMoney', 'MaxMoney', 'int', 75]),
  'power.cashBounty': { zh: 'CashBountyPower', fields: [['specialPower', 'SpecialPowerTemplate', 'ref', null], ['bountyPercent', 'Bounty', 'real', 0]] },
  'productionExit.spawnPoint': { zh: 'SpawnPointProductionExitUpdate', fields: [['spawnPointBoneName', 'SpawnPointBoneName', 'word', '']] },
  // DemoTrapUpdate.cpp:57-69
  'demoTrap': { zh: 'DemoTrapUpdate', fields: [
    ['defaultProximityMode', 'DefaultProximityMode', 'bool', false], ['triggerDetonationRange', 'TriggerDetonationRange', 'real', 0], ['scanRateMs', 'ScanRate', 'uint', 0],
    ['autoDetonationWithFriendsInvolved', 'AutoDetonationWithFriendsInvolved', 'bool', false], ['detonationWeapon', 'DetonationWeapon', 'ref', null], ['detonateWhenKilled', 'DetonateWhenKilled', 'bool', false],
  ] },
  // GrantStealthBehavior.h:59-64
  'grantStealth': { zh: 'GrantStealthBehavior', fields: [['startRadius', 'StartRadius', 'real', 0], ['finalRadius', 'FinalRadius', 'real', 200], ['radiusGrowRate', 'RadiusGrowRate', 'real', 10]] },
  // TunnelContain.h:51-63: 1 frame, in ms
  'container.tunnel': { zh: 'TunnelContain', fields: [['timeForFullHealMs', 'TimeForFullHeal', 'real', 33]] },
  'container.riderChange': { zh: 'RiderChangeContain', fields: [
    ['scuttleDelayMs', 'ScuttleDelay', 'uint', 0], ['containMax', 'Slots', 'int', 0], ['exitDelayMs', 'ExitDelay', 'uint', 0],
    ['goAggressiveOnExit', 'GoAggressiveOnExit', 'bool', false], ['scatterNearbyOnExit', 'ScatterNearbyOnExit', 'bool', true], ['delayExitInAir', 'DelayExitInAir', 'bool', false],
    ['orientLikeContainerOnExit', 'OrientLikeContainerOnExit', 'bool', false], ['keepContainerVelocityOnExit', 'KeepContainerVelocityOnExit', 'bool', false],
    ['exitPitchRateDegPerSec', 'ExitPitchRate', 'real', 0], ['destroyRidersWhoAreNotFreeToExit', 'DestroyRidersWhoAreNotFreeToExit', 'bool', false],
    ['weaponBonusPassedToPassengers', 'WeaponBonusPassedToPassengers', 'bool', false],
  ] },
  // UndeadBody.cpp:46-56
  'body.undead': { zh: 'UndeadBody', fields: [['maxHealth', 'MaxHealth', 'real', 0], ['initialHealth', 'InitialHealth', 'real', 0], ['secondLifeMaxHealth', 'SecondLifeMaxHealth', 'real', 1]] },
  // BattleBusSlowDeathBehavior.cpp:65-100 (the SlowDeathBehavior keys it shares: SlowDeathBehavior constructor probability 10)
  'slowDeath.battleBus': { zh: 'BattleBusSlowDeathBehavior', fields: [
    ['probabilityModifier', 'ProbabilityModifier', 'int', 10], ['modifierBonusPerOverkillPercent', 'ModifierBonusPerOverkillPercent', 'real', 0], ['destructionDelayMs', 'DestructionDelay', 'uint', 0],
    ['destructionDelayVarianceMs', 'DestructionDelayVariance', 'uint', 0], ['throwForce', 'ThrowForce', 'real', 1], ['percentDamageToPassengers', 'PercentDamageToPassengers', 'real', 0],
    ['emptyHulkDestructionDelayMs', 'EmptyHulkDestructionDelay', 'uint', 0], ['oclStartUndeath', 'OCLStartUndeath', 'ref', null], ['oclHitGround', 'OCLHitGround', 'ref', null],
  ] },
  // MobMemberSlavedUpdate.h:58-64 (CatchUpCrisisBailTime is a frame count in the INI; the config keeps milliseconds: 30 frames is 1000 ms, below)
  'mobMemberSlaved': { zh: 'MobMemberSlavedUpdate', fields: [
    ['mustCatchUpRadius', 'MustCatchUpRadius', 'int', 50], ['noNeedToCatchUpRadius', 'NoNeedToCatchUpRadius', 'int', 25], ['squirrelliness', 'Squirrelliness', 'real', 0],
  ] },
  // FireOCLAfterWeaponCooldownUpdate.cpp:61-81
  'spawnAfterCooldown': { zh: 'FireOCLAfterWeaponCooldownUpdate', fields: [
    ['ocl', 'OCL', 'ref', null], ['minShotsToCreateOcl', 'MinShotsToCreateOCL', 'uint', 1], ['oclLifetimePerSecondMs', 'OCLLifetimePerSecond', 'uint', 1000], ['oclLifetimeMaxCapMs', 'OCLLifetimeMaxCap', 'uint', 33333],
  ] },
  // TransportContain.cpp:57-100: the eight keys (ScatterNearbyOnExit is true in EA)
  'container.transport': { zh: 'TransportContain', fields: [
    ['goAggressiveOnExit', 'GoAggressiveOnExit', 'bool', false], ['delayExitInAir', 'DelayExitInAir', 'bool', false], ['weaponBonusPassedToPassengers', 'WeaponBonusPassedToPassengers', 'bool', false],
    ['scatterNearbyOnExit', 'ScatterNearbyOnExit', 'bool', true], ['orientLikeContainerOnExit', 'OrientLikeContainerOnExit', 'bool', false],
    ['keepContainerVelocityOnExit', 'KeepContainerVelocityOnExit', 'bool', false], ['exitPitchRateDegPerSec', 'ExitPitchRate', 'real', 0],
    ['destroyRidersWhoAreNotFreeToExit', 'DestroyRidersWhoAreNotFreeToExit', 'bool', false],
  ] },
  'hijacker': { zh: 'HijackerUpdate', fields: [['parachuteName', 'ParachuteName', 'ref', null]] },
  'infiltrate.hijack': crate('ConvertToHijackedVehicleCrateCollide'),
  'infiltrate.carBomb': crate('ConvertToCarBombCrateCollide'),
  'infiltrate.powerPlant': crate('SabotagePowerPlantCrateCollide', ['sabotagePowerDurationMs', 'SabotagePowerDuration', 'uint', 0]),
  'infiltrate.supplyCenter': crate('SabotageSupplyCenterCrateCollide', ['stealCashAmount', 'StealCashAmount', 'uint', 0]),
  'infiltrate.militaryFactory': crate('SabotageMilitaryFactoryCrateCollide', ['sabotageDurationMs', 'SabotageDuration', 'uint', 0]),
  'infiltrate.commandCenter': crate('SabotageCommandCenterCrateCollide'),
  'infiltrate.superweapon': crate('SabotageSuperweaponCrateCollide'),
  'infiltrate.internetCenter': crate('SabotageInternetCenterCrateCollide', ['sabotageDurationMs', 'SabotageDuration', 'uint', 0]),
  'infiltrate.fakeBuilding': crate('SabotageFakeBuildingCrateCollide'),
};

/** The value a field has in the INI as an engine config would hold it: `want` is what the pack's config field must equal. */
export function wantOf(block: IniBlock, [, key, kind, def]: GlaField): number | boolean | string | null {
  const f = lastField(block, key);
  if (!f || f.values.length === 0) return def;
  const t = f.values[0]!;
  switch (kind) {
    case 'bool': return lc(t) === 'yes';
    case 'ref': return lc(t) === 'none' ? null : `zh.${t}`;
    case 'word': return t;
    case 'real': return parseFloat(t.replace('%', ''));
    default: return parseInt(t, 10);
  }
}

export interface GlaRider { index: number; template: string; modelCondition: string; weaponSet: string; status: string; commandSet: string; locomotorSet: string }

/** Rule 3: the `RiderN` rows of a RiderChangeContain block, in index order. */
export function ridersOf(b: IniBlock): GlaRider[] {
  const out: GlaRider[] = [];
  for (let i = 1; i <= 8; i++) {
    const f = lastField(b, `Rider${i}`);
    if (!f) continue;
    const [template, modelCondition, weaponSet, status, commandSet, locomotorSet] = f.values;
    out.push({ index: i, template: template!, modelCondition: modelCondition!, weaponSet: weaponSet!, status: status!, commandSet: commandSet!, locomotorSet: locomotorSet! });
  }
  return out;
}

/** `InitialPayload NAME [COUNT]` of a transport block (the count defaults to 1), or null. */
export function payloadOf(b: IniBlock): { object: string; count: number } | null {
  const f = lastField(b, 'InitialPayload');
  return f ? { object: f.values[0]!, count: f.values[1] === undefined ? 1 : parseInt(f.values[1], 10) } : null;
}

/** The `SpawnPoint01..` bones of the model an object draws by default, up to ten, stopping at the first gap (SpawnPointProductionExitUpdate.h MAX_SPAWN_POINTS 10). */
export async function spawnPointsOf(vfs: Vfs, model: string, name: string): Promise<[number, number, number][]> {
  const bones = await modelBones(vfs, model);
  const out: [number, number, number][] = [];
  if (!bones) return out;
  for (let i = 1; i <= 10; i++) {
    const p = bones.get(lc(`${name}${String(i).padStart(2, '0')}`));
    if (!p) break;
    out.push(p);
  }
  return out;
}

export interface GlaOracle {
  /** GameData.ini `MaxTunnelCapacity` (last occurrence over Default/GameData.ini then GameData.ini; absent is the stock 10 the pack carries). */
  maxTunnelCapacity: number | null;
  /** Weapons whose block states `AllowAttackGarrisonedBldgs`, with the stated value. */
  garrisonAttack: Map<string, boolean>;
  /** The skirmish scripts' calls per EA kind, over the lists whose player name starts `SkirmishGLA` (conditions, actions and else-actions; a call in an empty OR group counts). */
  glaCalls: Map<string, number>;
  /** The names of the skirmish player lists read. */
  glaLists: string[];
}

/** The nine EA kinds the generals' GLA lists add (gen.rules/5). */
export const GLA_AI_KINDS = [
  'AI_PLAYER_BUILD_TYPE_NEAREST_TEAM', 'PLAYER_COMPLETED_SPECIAL_POWER', 'PLAYER_TRIGGERED_SPECIAL_POWER', 'SET_RANDOM_MSEC_TIMER', 'SET_RANDOM_TIMER', 'TEAM_ENTERED_AREA_ENTIRELY',
  'TEAM_GUARD_IN_TUNNEL_NETWORK', 'TEAM_INCREASE_PRIORITY', 'TEAM_SOME_HAVE_OBJECT_STATUS',
] as const;

/** The modules of an EA type the objects declare themselves (a reskin inherits its parent's). */
export function declared(econ: EconOracle, zhType: string): { name: string; tag: string; block: IniBlock }[] {
  const out: { name: string; tag: string; block: IniBlock }[] = [];
  for (const [name, o] of econ.objects) {
    if (o.reskin) continue;
    for (const m of o.modules() as OracleModule[]) if (lc(m.type) === lc(zhType)) out.push({ name, tag: m.tag, block: m.block });
  }
  return out;
}

export async function readGlaOracle(vfs: Vfs, econ: EconOracle, dataDir: string): Promise<GlaOracle> {
  const cap = econ.gameData.get('maxtunnelcapacity');
  const garrisonAttack = new Map<string, boolean>();
  for (const k of vfs.list('data/ini/weapon').map((f) => f.key).filter((x) => x.endsWith('.ini')).sort()) {
    for (const b of parseIni(decodeIniText(await vfs.read(k)), k).blocks) {
      if (lc(b.type) !== 'weapon') continue;
      const f = lastField(b, 'AllowAttackGarrisonedBldgs');
      if (f && f.values.length > 0) garrisonAttack.set(b.args[0]!, lc(f.values[0]!) === 'yes');
    }
  }
  const scb = await parseScb(new Uint8Array(readFileSync(join(dataDir, 'Data', 'Scripts', 'SkirmishScripts.scb'))));
  const glaCalls = new Map<string, number>();
  const glaLists: string[] = [];
  scb.playerNames.forEach((name, i) => {
    if (!name.startsWith('SkirmishGLA')) return;
    glaLists.push(name);
    const list = scb.lists[i]!;
    for (const s of [...list.scripts, ...list.groups.flatMap((g) => g.scripts)]) {
      for (const c of [...s.conditions.flat(), ...s.actions, ...s.actionsFalse]) glaCalls.set(c.kind, (glaCalls.get(c.kind) ?? 0) + 1);
    }
  });
  return { maxTunnelCapacity: cap && cap.values.length > 0 ? parseInt(cap.values[0]!, 10) : null, garrisonAttack, glaCalls, glaLists };
}

/** frames to milliseconds the way the sim's `msToTicks` round-trips them (`floor(frames * 100 / 3)`), for the one key the INI writes as a frame count. */
export const framesAsMs = (frames: number): number => Math.floor((frames * 100) / 3);
