// container.transport, container.overlord and container.helix (Milestone 5 plan 6.10). TransportContain, OverlordContain and
// HelixContain all derive from OpenContain, so they share its core fields (OpenContain.cpp) and the capacity key of
// TransportContain (`Slots`). The constructor values of TransportContainModuleData apply to all three: the allowed kind is
// INFANTRY unless the module says otherwise.
import type { ContainCoreConfig, ContainHelixConfig, ContainOverlordConfig, ContainTransportConfig } from '@threat-command/packs/sim';
import { KIND_OF } from '../names';
import { flagNames, report } from '../reader';
import { ref } from '../refs';
import { scanInt } from '../tokens';
import type { Scope } from './scope';
import { boneOf, framesToMs } from './shared';

/** `ExitStart` / `ExitEnd` bones: one pair for one path, `ExitStart01 ..` for several (OpenContain::exitObjectViaDoor); none without a bone lookup. */
function exitPaths(s: Scope, count: number): ContainCoreConfig['exitPaths'] {
  if (!s.ctx.bones) return [];
  const out: ContainCoreConfig['exitPaths'] = [];
  for (let i = 1; i <= count; i++) {
    const suffix = count > 1 ? String(i).padStart(2, '0') : '';
    out.push({ start: boneOf(s, `ExitStart${suffix}`), end: boneOf(s, `ExitEnd${suffix}`) });
  }
  return out;
}

/** How a container module differs in its constructor values: TransportContain reads `Slots` and allows INFANTRY; a bare OpenContain reads `ContainMax` (unlimited) and allows every kind. */
export interface ContainCoreOptions { capacityKey: string; capacityDefault: number; allowDefault: readonly string[] }
const TRANSPORT_CORE: ContainCoreOptions = { capacityKey: 'Slots', capacityDefault: 0, allowDefault: ['INFANTRY'] };
/** OpenContainModuleData: CONTAIN_MAX_UNKNOWN (no limit), every kind allowed (an empty list means no filter). */
export const OPEN_CORE: ContainCoreOptions = { capacityKey: 'ContainMax', capacityDefault: 0x7fffffff, allowDefault: [] };

/** The OpenContain fields every container module shares; Milestone 6's `container.heal` calls it with `OPEN_CORE`. */
export function containCore(s: Scope, o: ContainCoreOptions = TRANSPORT_CORE): ContainCoreConfig {
  const r = s.r;
  const exitBone = s.r.word('ExitBone');
  const numberOfExitPaths = r.int('NumberOfExitPaths', 1);
  return {
    containMax: r.int(o.capacityKey, o.capacityDefault),
    allowInsideKindOf: flagNames(KIND_OF, s.cur.takeAll('AllowInsideKindOf'), o.allowDefault, s.ctx, s.w, 'AllowInsideKindOf'),
    forbidInsideKindOf: flagNames(KIND_OF, s.cur.takeAll('ForbidInsideKindOf'), [], s.ctx, s.w, 'ForbidInsideKindOf'),
    allowAlliesInside: r.bool('AllowAlliesInside', true),
    allowEnemiesInside: r.bool('AllowEnemiesInside', true),
    allowNeutralInside: r.bool('AllowNeutralInside', true),
    damagePercentToUnits: r.real('DamagePercentToUnits', 0),
    burnedDeathToUnits: r.bool('BurnedDeathToUnits', true),
    exitDelayMs: r.uint('ExitDelay', 0),
    numberOfExitPaths,
    passengersAllowedToFire: r.bool('PassengersAllowedToFire', false),
    passengersInTurret: r.bool('PassengersInTurret', false),
    // OpenContain's constructor: 1 frame
    doorOpenTimeMs: r.uint('DoorOpenTime', framesToMs(1)),
    exitBone: exitBone === undefined ? null : boneOf(s, exitBone),
    exitPaths: exitPaths(s, numberOfExitPaths),
  };
}

export function mapContainTransport(s: Scope): ContainTransportConfig {
  const base = containCore(s);
  const payload = s.cur.take('InitialPayload');
  let initialPayload: ContainTransportConfig['initialPayload'] = null;
  if (payload) {
    // parseInitialPayload: NAME [COUNT], the count defaults to 1
    const object = ref('object', payload.values[0], s.ctx, s.w, 'initialPayload.object');
    if (object !== null) initialPayload = { object, count: payload.values[1] === undefined ? 1 : (scanInt(payload.values[1]) ?? 1) };
  }
  return {
    ...base,
    initialPayload,
    armedRidersUpgradeMyWeaponSet: s.r.bool('ArmedRidersUpgradeMyWeaponSet', false),
    healthRegenPercentPerSec: s.r.real('HealthRegen%PerSec', 0),
  };
}

/** `PayloadTemplateName` (a vector that every line appends to): the first name is the rider the container is made with. */
function payloadName(s: Scope): string | null {
  const names = s.tokens('PayloadTemplateName');
  if (names.length > 1) report(s.ctx, s.w, 'warning', 'extra-payload', `PayloadTemplateName lists ${names.length} templates; only the first is used`);
  return ref('object', names[0], s.ctx, s.w, 'payloadTemplateName');
}

export function mapContainOverlord(s: Scope): ContainOverlordConfig {
  const base = containCore(s);
  const payloadTemplateName = payloadName(s);
  return { ...base, payloadTemplateName, experienceSinkForRider: s.r.bool('ExperienceSinkForRider', true) };
}

export function mapContainHelix(s: Scope): ContainHelixConfig {
  const transport = mapContainTransport(s);
  return { ...transport, payloadTemplateName: payloadName(s) };
}
