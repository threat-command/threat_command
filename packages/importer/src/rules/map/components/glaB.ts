// The gen.rules/5 mappers of the GLA milestone's work package B (plan section 4 and 6.1): tunnels, rider-change containers (the Combat Bike), the undead body and Battle Bus death,
// the mob member, the Toxin Truck's after-cooldown field, and the eight TransportContain keys the GLA vehicles add. Defaults are the EA module-data constructors'.
import type {
  BodyUndeadConfig, ContainRiderChangeConfig, ContainTransportConfigV5, ContainTunnelConfig, MobMemberSlavedConfig, RiderRow, SlowDeathBattleBusConfig, SpawnAfterCooldownConfig,
  TransportKeysV5,
} from '@threat-command/packs/sim';
import { toEngineCondition } from '../../../ini/conditions';
import { LOCOMOTOR_SETS, WEAPON_SLOTS } from '../names';
import { engineName, report } from '../reader';
import { ref } from '../refs';
import { isNone, scanInt } from '../tokens';
import { mapBody } from './body';
import { containCore, mapContainTransport } from './contain';
import type { Scope } from './scope';
import { framesToMs, mux } from './shared';

/** `TunnelContain` (TunnelContain.h:51-63): the OpenContain keys over INFANTRY-only defaults, `TimeForFullHeal` (a duration in ms; the constructor's 1 frame). */
export function mapContainTunnel(s: Scope): ContainTunnelConfig {
  const base = containCore(s, { capacityKey: 'ContainMax', capacityDefault: 0x7fffffff, allowDefault: ['INFANTRY'] });
  return { ...base, timeForFullHealMs: s.r.real('TimeForFullHeal', framesToMs(1)) };
}

/**
 * The eight keys of `TransportContainModuleData` the GLA vehicles add (TransportContain.cpp:57-100). `ScatterNearbyOnExit` defaults to true in EA, every other default is
 * false / 0, which is what an absent key reads as, so a transport writes a key only when its value is not false / 0: `scatterNearbyOnExit` is therefore written for every transport
 * that does not say `No`.
 */
export function transportKeys(s: Scope): TransportKeysV5 {
  const r = s.r;
  return {
    goAggressiveOnExit: r.bool('GoAggressiveOnExit', false),
    delayExitInAir: r.bool('DelayExitInAir', false),
    weaponBonusPassedToPassengers: r.bool('WeaponBonusPassedToPassengers', false),
    scatterNearbyOnExit: r.bool('ScatterNearbyOnExit', true),
    orientLikeContainerOnExit: r.bool('OrientLikeContainerOnExit', false),
    keepContainerVelocityOnExit: r.bool('KeepContainerVelocityOnExit', false),
    exitPitchRateDegPerSec: r.real('ExitPitchRate', 0),
    destroyRidersWhoAreNotFreeToExit: r.bool('DestroyRidersWhoAreNotFreeToExit', false),
  };
}

/** Only the keys whose value is not false / 0, in declaration order. */
export function nonDefaultTransportKeys(keys: TransportKeysV5): Partial<TransportKeysV5> {
  const out: Partial<TransportKeysV5> = {};
  for (const k of Object.keys(keys) as (keyof TransportKeysV5)[]) {
    if (keys[k] !== false && keys[k] !== 0) (out as Record<string, boolean | number>)[k] = keys[k];
  }
  return out;
}

/** `container.transport` at gen.rules/5: the earlier config plus the non-default keys of `transportKeys`. */
export function mapContainTransportV5(s: Scope): ContainTransportConfigV5 {
  const base = mapContainTransport(s);
  return { ...base, ...nonDefaultTransportKeys(transportKeys(s)) };
}

/** `InitialPayload NAME [COUNT]` (TransportContain.cpp parseInitialPayload), as `mapContainTransport` reads it. */
function initialPayload(s: Scope): ContainRiderChangeConfig['initialPayload'] {
  const payload = s.cur.take('InitialPayload');
  if (!payload) return null;
  const object = ref('object', payload.values[0], s.ctx, s.w, 'initialPayload.object');
  return object === null ? null : { object, count: payload.values[1] === undefined ? 1 : (scanInt(payload.values[1]) ?? 1) };
}

/**
 * `RiderN NAME MODELCONDITION WEAPONSET OBJECTSTATUS COMMANDSET LOCOMOTORSET` (RiderChangeContain.cpp parseRiderInfo), every field a token: the model condition `RIDER1` is
 * `rider1`, the weapon-set flag `WEAPON_RIDER1` is `weaponRider1` (the engine table), the status `STATUS_RIDER1` is `rider1`, the command set is an id (`None` is no override).
 */
function riderRows(s: Scope): RiderRow[] {
  const rows: RiderRow[] = [];
  for (let index = 1; index <= 8; index++) {
    const f = s.cur.take(`Rider${index}`);
    if (!f) continue;
    const [name, condition, weaponSet, status, commandSet, locomotorSet] = f.values;
    if (name === undefined || condition === undefined || weaponSet === undefined || status === undefined || locomotorSet === undefined) {
      report(s.ctx, s.w, 'error', 'bad-value', `Rider${index} = ${f.values.join(' ')} is not NAME MODELCONDITION WEAPONSET STATUS COMMANDSET LOCOMOTORSET`);
      continue;
    }
    rows.push({
      index,
      template: ref('object', name, s.ctx, s.w, `rider${index}.template`) ?? '',
      modelCondition: toEngineCondition(condition),
      weaponSetFlag: weaponSetFlagName(weaponSet),
      status: statusName(status),
      commandSet: commandSet === undefined || isNone(commandSet) ? null : s.soft('commandSet', commandSet, `rider${index}.commandSet`),
      locomotorSet: engineName(LOCOMOTOR_SETS, locomotorSet, s.ctx, s.w, `rider${index}.locomotorSet`) === 'sluggish' ? 'sluggish' : 'normal',
    });
  }
  return rows;
}

/** `WEAPON_RIDER1` to `weaponRider1` (the weapon-set condition table spells the same way). */
function weaponSetFlagName(token: string): string { return toEngineCondition(token); }
/** `STATUS_RIDER1` to `rider1` (the object-status table drops the prefix). */
function statusName(token: string): string { return toEngineCondition(token.replace(/^STATUS_/i, '')); }

/** `RiderChangeContain` (RiderChangeContain.cpp:60-120): the transport keys, the payload, up to eight rider rows and the scuttle timer (`ScuttleStatus` is a model condition). */
export function mapContainRiderChange(s: Scope): ContainRiderChangeConfig {
  const base = containCore(s);
  const payload = initialPayload(s);
  const keys = transportKeys(s);
  const status = s.r.word('ScuttleStatus');
  return {
    ...base,
    initialPayload: payload,
    armedRidersUpgradeMyWeaponSet: s.r.bool('ArmedRidersUpgradeMyWeaponSet', false),
    healthRegenPercentPerSec: s.r.real('HealthRegen%PerSec', 0),
    ...keys,
    riders: riderRows(s),
    scuttleDelayMs: s.r.uint('ScuttleDelay', 0),
    scuttleStatus: status === undefined ? 'toppled' : toEngineCondition(status),
  };
}

/** `UndeadBody` (UndeadBody.cpp:46-56): the body keys plus the second life's health (constructor 1). */
export function mapBodyUndead(s: Scope): BodyUndeadConfig {
  const body = mapBody(s);
  return { ...body, secondLifeMaxHealth: s.r.real('SecondLifeMaxHealth', 1) };
}

/** `SecondLifeMaxHealth` read from the leftovers of a gen.rules/4 `body.undead` (`migrate-rules --to 5`). */
export function undeadFields(s: Scope): Pick<BodyUndeadConfig, 'secondLifeMaxHealth'> {
  return { secondLifeMaxHealth: s.r.real('SecondLifeMaxHealth', 1) };
}

/**
 * `BattleBusSlowDeathBehavior` (BattleBusSlowDeathBehavior.cpp:65-100) over the SlowDeathBehavior keys it shares. Only the FINAL `OCL` is a field; the `FX` lines and the other
 * phases' OCLs of a bus (stock has none) stay out of the config, and an OCL of another phase is reported.
 */
export function mapSlowDeathBattleBus(s: Scope): SlowDeathBattleBusConfig {
  const r = s.r;
  const filter = s.dieFilter();
  let oclFinal: string | null = null;
  for (const f of s.cur.takeAll('OCL')) {
    const phase = (f.values[0] ?? '').toUpperCase();
    if (phase === 'FINAL') oclFinal = s.ocl(f.values[1], 'OCL');
    else report(s.ctx, s.w, 'warning', 'battle-bus-phase', `OCL = ${f.values.join(' ')}: only the FINAL phase is a field of slowDeath.battleBus`);
  }
  return {
    ...filter,
    probabilityModifier: r.int('ProbabilityModifier', 10),
    modifierBonusPerOverkillPercent: r.real('ModifierBonusPerOverkillPercent', 0),
    destructionDelayMs: r.uint('DestructionDelay', 0),
    destructionDelayVarianceMs: r.uint('DestructionDelayVariance', 0),
    throwForce: r.real('ThrowForce', 1),
    percentDamageToPassengers: r.real('PercentDamageToPassengers', 0),
    emptyHulkDestructionDelayMs: r.uint('EmptyHulkDestructionDelay', 0),
    oclStartUndeath: s.oclKey('OCLStartUndeath'),
    oclHitGround: s.oclKey('OCLHitGround'),
    oclFinal,
  };
}

/** `MobMemberSlavedUpdate` (MobMemberSlavedUpdate.h:58-64). `CatchUpCrisisBailTime` is a frame count (999999 by default), written here in milliseconds like every duration field. */
export function mapMobMemberSlaved(s: Scope): MobMemberSlavedConfig {
  const r = s.r;
  return {
    mustCatchUpRadius: r.int('MustCatchUpRadius', 50),
    noNeedToCatchUpRadius: r.int('NoNeedToCatchUpRadius', 25),
    squirrelliness: r.real('Squirrelliness', 0),
    catchUpCrisisBailTimeMs: framesToMs(r.uint('CatchUpCrisisBailTime', 999999)),
  };
}

/** `FireOCLAfterWeaponCooldownUpdate` (FireOCLAfterWeaponCooldownUpdate.cpp:61-81): the upgrade mux, the slot, the creation list and the lifetime rule (ms per second fired, capped). */
export function mapSpawnAfterCooldown(s: Scope): SpawnAfterCooldownConfig {
  const m = mux(s);
  const r = s.r;
  return {
    ...m,
    weaponSlot: r.name('WeaponSlot', WEAPON_SLOTS, 'primary') as SpawnAfterCooldownConfig['weaponSlot'],
    ocl: s.oclKey('OCL'),
    minShotsToCreateOcl: r.uint('MinShotsToCreateOCL', 1),
    oclLifetimePerSecondMs: r.uint('OCLLifetimePerSecond', 1000),
    oclLifetimeMaxCapMs: r.uint('OCLLifetimeMaxCap', framesToMs(1000)),
  };
}
