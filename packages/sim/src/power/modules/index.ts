// Owner: WP-A (Milestone 6b). The special-power module types (docs/components/special-powers.md): each registers a `PowerSlot` with the kernel (`world.powers.register`) and does
// its effect in `initiate`; the timers, the shared table and the science wake-up are the kernel's (`power/kernel.ts`).
//   power.spawn          EA `OCLSpecialPower`: runs an object creation list at the target (`UpgradeOCL`, `CreateLocation`, `OCLAdjustPositionToPassable`)
//   power.ability        EA `SpecialAbility`: hands the target to the object's `specialPowerUpdate` slot (a `specialAbility`, `particleUplinkCannon`, `spectreGunship`, `battlePlan`)
//   power.cashHack       EA `CashHackSpecialPower`: steals money from the target's player
//   power.spyVision      EA `SpyVisionSpecialPower`: starts the object's `spyVision` update for base + bonus-per-captured ticks
//   power.cleanupArea    EA `CleanupAreaPower`: gives the object's `cleanupHazard` update an area
//   onCreate.specialPower  EA `SpecialPowerCreate`: when the object is finished, every power of it is activated (a shared power ready at once)
//   death.powerCompletion  EA `SpecialPowerCompletionDie`: tells the power its aircraft or missile died (the creator tag is set by the OCL that made it)
// Every module is registered with the kernel in `onCreate` and holds no state of its own (the kernel's slot hashes), except `death.powerCompletion`'s creator tag.

import type {
  Component, ComponentFactory, ObjectId, PlayerIndex, PowerSlot, PowerSource, PowerTarget, SimObject, SpecialPowerDef, Vec2, Vec3, World,
} from '../../contracts';
import { isDieApplicable } from '../../combat/death/common';
import type { DieMuxConfig } from '../../combat/death/common';
import { moduleKey } from '../../combat/slots';
import { hasStatus } from '../../core/status';
import { cleanupOf } from '../../hazard';
import { groundHeight } from '../../ocl/runtime';
import { findPositionAround } from '../../spatial/findPosition';
import { findClosestEdgePoint, findFarthestEdgePoint } from '../edge';
import { tagTrackedByPower } from '../creator';

/** EA `CREATE_ABOVE_LOCATION_HEIGHT` and `MAX_ADJUST_RADIUS` (OCLSpecialPower.cpp:55). */
export const CREATE_ABOVE_LOCATION_HEIGHT = 300;
export const MAX_ADJUST_RADIUS = 500;

interface PowerBaseConfig { specialPower: string | null; startsPaused: boolean; scriptedSpecialPowerOnly: boolean; /** engine extension: register the slot locked (the 2050 hack uplink) */ locked?: boolean; /** engine extension: ready the moment the object is built (the Mirage's Project) */ readyAtStart?: boolean }
interface PowerSpawnRuntime extends PowerBaseConfig {
  ocl: string | null;
  upgradeOcls: readonly { science: string; ocl: string }[];
  createLocation: string;
  adjustPositionToPassable: boolean;
}
interface PowerAbilityRuntime extends PowerBaseConfig { updateModuleStartsAttack: boolean }
interface PowerCashHackRuntime extends PowerBaseConfig { moneyAmount: number; upgradeMoneyAmounts: readonly { science: string; amount: number }[] }
interface PowerSpyVisionRuntime extends PowerBaseConfig { baseDurationTicks: number; bonusDurationPerCapturedTicks: number; maxDurationTicks: number }
interface PowerCleanupRuntime extends PowerBaseConfig { maxMoveDistanceFromLocation: number }

/** The surface of B's `spyVision` update this module drives (EA `SpyVisionUpdate::activateSpyVision`). Found by component type, so B's file is not imported. */
interface SpyVisionLike { activateSpyVision(durationTicks: number): void }
/** The surface of C's `cleanupHazard` update this module drives (EA `CleanupHazardUpdate::setCleanupAreaParameters`). */

const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

function componentOf<T>(obj: SimObject, type: string, method: string): T | undefined {
  for (const c of obj.components) if (c.type === type && typeof (c as unknown as Record<string, unknown>)[method] === 'function') return c as unknown as T;
  return undefined;
}

/** A power module's component shell: it registers with the kernel in `onCreate` and keeps the slot for the module's own use. */
export function powerComponent(
  type: string, obj: SimObject, ctxWorld: World, key: string, cfg: PowerBaseConfig, startsAttack: boolean,
  initiate: (slot: () => PowerSlot, target: PowerTarget, source: PowerSource) => boolean | void,
): Component & { slot(): PowerSlot | null } {
  const st = {
    slot: null as PowerSlot | null,
  };
  return withState({
    type,
    key,
    slot: () => st.slot,
    onCreate() {
      if (cfg.specialPower === null) return;
      st.slot = ctxWorld.powers.register(obj, cfg.specialPower, { initiate: (t, s) => initiate(() => st.slot as PowerSlot, t, s) }, {
        startsAttack, startsPaused: cfg.startsPaused, scriptOnly: cfg.scriptedSpecialPowerOnly, locked: cfg.locked === true, readyAtStart: cfg.readyAtStart === true,
      });
    },
    // the kernel hashes the slot; the module keeps no state of its own
    writeHash() {},
  }, st);
}

/** EA `SpecialPowerModule::initiateIntentToDoSpecialPower`, which every `doSpecialPower*` of the base class runs first: the object's update modules that serve the power (the Nuclear Missile
 *  Launcher's doors) are told it is being used. The answer is only checked by `power.ability` (it needs a taker). */
function offerIntent(obj: SimObject, power: string, target: PowerTarget, source: PowerSource): boolean {
  return obj.slots.specialPowerUpdate?.initiate(power, { ...target, source }) === true;
}

// ---- power.spawn ----

/** EA `OCLSpecialPower::findOCL`: the FIRST `UpgradeOCL` whose science the owner holds (the INI lists the highest level first), else the default. */
export function findPowerOcl(world: World, owner: PlayerIndex, cfg: { ocl: string | null; upgradeOcls: readonly { science: string; ocl: string }[] }): string | null {
  const sciences = world.players[owner]?.sciences;
  if (sciences !== undefined) for (const u of cfg.upgradeOcls) if (sciences.has(u.science)) return u.ocl;
  return cfg.ocl;
}

function creationFor(world: World, createLocation: string, target: Vec3): { pos: Vec3; createOwner: boolean } {
  switch (createLocation) {
    case 'createAtEdgeNearSource':
      return { pos: target, createOwner: true }; // replaced by the caller (needs the source's position)
    case 'createAtEdgeNearTarget':
      return { pos: findClosestEdgePoint(world, target), createOwner: true };
    case 'createAtEdgeFarthestFromTarget': {
      const p = findFarthestEdgePoint(world, target);
      return { pos: { x: p.x, y: p.y, z: p.z + CREATE_ABOVE_LOCATION_HEIGHT }, createOwner: true };
    }
    case 'createAtLocation':
      return { pos: { ...target }, createOwner: true };
    case 'useOwnerObject':
      return { pos: { ...target }, createOwner: false };
    case 'createAboveLocation':
      return { pos: { x: target.x, y: target.y, z: target.z + CREATE_ABOVE_LOCATION_HEIGHT }, createOwner: true };
    default:
      return { pos: { ...target }, createOwner: true };
  }
}

/** The objects a creation list made for a power carry its completion tag when their die tracks the whole firing (`completeWhenLast`; Zero Hour's do not, so its events are as they were). */
function tagMade(world: World, source: SimObject, made: readonly ObjectId[]): void {
  for (const id of made) {
    const o = world.get(id);
    if (o !== undefined) tagTrackedByPower(o, source.id);
  }
}

const powerSpawnFactory: ComponentFactory = {
  type: 'power.spawn',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as PowerSpawnRuntime;
    const world = ctx.world;
    // `startsAttack`: the module triggers (event, view object, recharge) itself, BEFORE the list runs, as OCLSpecialPower does (`SpecialPowerModule::doSpecialPowerAtLocation` first)
    return powerComponent('power.spawn', obj, world, moduleKey(obj, ctx, 'power.spawn'), cfg, true, (slot, target, source) => {
      if (isDisabled(obj)) return false;
      const ocl = findPowerOcl(world, obj.owner, cfg);
      if (target.obj === undefined && target.pos === undefined) {
        // `doSpecialPower`: no target; the list runs at the source, which is its own transport (createOwner false)
        offerIntent(obj, cfg.specialPower as string, target, source);
        slot().markTriggered(undefined, undefined);
        if (ocl !== null) tagMade(world, obj, world.services.ocl.run(ocl, { source: obj, pos: { ...obj.pos }, secondary: { ...obj.pos }, yaw: obj.yaw, owner: obj.owner, createOwner: false }));
        return true;
      }
      const victim = target.obj === undefined ? undefined : world.get(target.obj);
      if (target.obj !== undefined && victim === undefined) return false;
      const at = victim !== undefined ? victim.pos : (target.pos as Vec2);
      let targetCoord: Vec3 = { x: at.x, y: at.y, z: victim !== undefined ? victim.pos.z : groundHeight(world, at.x, at.y) };
      if (cfg.adjustPositionToPassable) {
        // FPF_CLEAR_CELLS_ONLY, 500 out; "if findPosition() fails, then don't monkey with target Coord!"
        const found = findPositionAround(world, targetCoord, { minRadius: 0, maxRadius: MAX_ADJUST_RADIUS, noObjectOverlap: true });
        if (found !== null) targetCoord = found;
      }
      offerIntent(obj, cfg.specialPower as string, { pos: { x: targetCoord.x, y: targetCoord.y } }, source);
      slot().markTriggered({ x: targetCoord.x, y: targetCoord.y }, target.obj);
      if (ocl === null) return true;
      const yaw = target.yaw ?? obj.yaw;
      let made = creationFor(world, cfg.createLocation, targetCoord);
      if (cfg.createLocation === 'createAtEdgeNearSource') made = { pos: findClosestEdgePoint(world, obj.pos), createOwner: true };
      tagMade(world, obj, world.services.ocl.run(ocl, { source: obj, pos: made.pos, secondary: targetCoord, yaw, owner: obj.owner, createOwner: made.createOwner }));
      return true;
    });
  },
};

// ---- power.ability ----

const powerAbilityFactory: ComponentFactory = {
  type: 'power.ability',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as PowerAbilityRuntime;
    const world = ctx.world;
    return powerComponent('power.ability', obj, world, moduleKey(obj, ctx, 'power.ability'), cfg, cfg.updateModuleStartsAttack, (slot, target, source) => {
      if (isDisabled(obj)) return false;
      // `initiateIntentToDoSpecialPower`: the first update module that serves the power takes it (it also learns who asked: EA's command-options bit)
      const valid = obj.slots.specialPowerUpdate?.initiate((slot() as PowerSlot).def.id, { ...target, source }) === true;
      // a power its update module triggers needs that module; any other triggers at once whatever the module said
      return cfg.updateModuleStartsAttack ? valid : true;
    });
  },
};

// ---- power.cashHack ----

/** EA `CashHackSpecialPower::findAmountToSteal`: the first `UpgradeMoneyAmount` whose science the owner holds (highest level first in the INI), else `MoneyAmount`. */
export function findAmountToSteal(world: World, owner: PlayerIndex, cfg: { moneyAmount: number; upgradeMoneyAmounts: readonly { science: string; amount: number }[] }): number {
  const sciences = world.players[owner]?.sciences;
  if (sciences !== undefined) for (const u of cfg.upgradeMoneyAmounts) if (sciences.has(u.science)) return u.amount;
  return cfg.moneyAmount;
}

const powerCashHackFactory: ComponentFactory = {
  type: 'power.cashHack',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as PowerCashHackRuntime;
    const world = ctx.world;
    return powerComponent('power.cashHack', obj, world, moduleKey(obj, ctx, 'power.cashHack'), cfg, false, (_slot, target, source) => {
      if (isDisabled(obj)) return false;
      const victim = target.obj === undefined ? undefined : world.get(target.obj);
      if (victim === undefined) return false; // "if (!victim) return": at a location the power does nothing
      offerIntent(obj, cfg.specialPower as string, target, source);
      const have = world.players[victim.owner]?.money ?? 0;
      const cash = Math.min(findAmountToSteal(world, obj.owner, cfg), have);
      if (cash > 0) {
        world.services.economy.withdraw(victim.owner, cash, 'crate');
        world.services.economy.deposit(obj.owner, cash, 'crate');
      }
      return true;
    });
  },
};

// ---- power.spyVision ----

const powerSpyVisionFactory: ComponentFactory = {
  type: 'power.spyVision',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as PowerSpyVisionRuntime;
    const world = ctx.world;
    return powerComponent('power.spyVision', obj, world, moduleKey(obj, ctx, 'power.spyVision'), cfg, false, (_slot, target, source) => {
      if (isDisabled(obj)) return false;
      offerIntent(obj, cfg.specialPower as string, target, source);
      let duration = cfg.baseDurationTicks;
      const contain = obj.slots.contain;
      if (contain !== undefined) {
        duration += contain.used() * cfg.bonusDurationPerCapturedTicks; // each captured building inside lengthens it
        if (duration > cfg.maxDurationTicks) duration = cfg.maxDurationTicks;
      }
      componentOf<SpyVisionLike>(obj, 'spyVision', 'activateSpyVision')?.activateSpyVision(duration);
      return true;
    });
  },
};

// ---- power.cleanupArea ----

const powerCleanupAreaFactory: ComponentFactory = {
  type: 'power.cleanupArea',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as PowerCleanupRuntime;
    const world = ctx.world;
    return powerComponent('power.cleanupArea', obj, world, moduleKey(obj, ctx, 'power.cleanupArea'), cfg, false, (_slot, target) => {
      if (isDisabled(obj)) return false;
      if (target.pos === undefined) return false; // `doSpecialPowerAtLocation` only
      cleanupOf(obj)?.cleanupArea({ x: target.pos.x, y: target.pos.y }, cfg.maxMoveDistanceFromLocation);
      return true;
    });
  },
};

// ---- onCreate.specialPower ----

const onCreateSpecialPowerFactory: ComponentFactory = {
  type: 'onCreate.specialPower',
  phase: 'normal',
  status: 'ported',
  create(obj, _config, ctx) {
    const world = ctx.world;
    return {
      type: 'onCreate.specialPower',
      key: moduleKey(obj, ctx, 'onCreate.specialPower'),
      // `SpecialPowerCreate::onBuildComplete`: every power of the object is activated (recharging; a shared one ready at once)
      onBuildComplete() {
        world.powers.onSpecialPowerCreation(obj);
      },
      writeHash() {},
    };
  },
};

// ---- death.powerCompletion ----

interface DeathPowerCompletionRuntime extends DieMuxConfig { specialPower: string | null; completeWhenLast?: boolean }

export { setPowerCreator } from '../creator';
export type { CreatorTag } from '../creator';
import type { CreatorTag } from '../creator';
import { withState } from '../../persist/registry';

/** `completeWhenLast`: whether another object of the same firing (same creator, same power) is still to die. Dying is two steps (every victim of a tick is marked, then their dies run), so the module itself says when it has run. */
function othersOfTheFiring(world: World, self: SimObject, creator: ObjectId, power: string): boolean {
  for (const o of world.objects()) {
    if (o === self || hasStatus(o.status, 'destroyed')) continue;
    for (const c of o.components) {
      if (c.type !== 'death.powerCompletion') continue;
      const t = (c as unknown as CreatorTag).tag?.() ?? null;
      if (t !== null && !t.done && t.creator === creator && t.power === power) return true;
    }
  }
  return false;
}

const deathPowerCompletionFactory: ComponentFactory = {
  type: 'death.powerCompletion',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as DeathPowerCompletionRuntime;
    // an empty list is EA's default ("all"), not "none"
    const filter: DieMuxConfig = {
      ...(cfg.deathTypes !== undefined && cfg.deathTypes.length > 0 ? { deathTypes: cfg.deathTypes } : {}),
      ...(cfg.veterancyLevels !== undefined && cfg.veterancyLevels.length > 0 ? { veterancyLevels: cfg.veterancyLevels } : {}),
      ...(cfg.exemptStatus !== undefined && cfg.exemptStatus.length > 0 ? { exemptStatus: cfg.exemptStatus } : {}),
      ...(cfg.requiredStatus !== undefined && cfg.requiredStatus.length > 0 ? { requiredStatus: cfg.requiredStatus } : {}),
    };
    const world = ctx.world;
    const mem = {
      creator: null as ObjectId | null,
      creatorSet: false,
      /** `completeWhenLast` only (the field is absent otherwise, so a Zero Hour checkpoint is as it was): this module's die has run, so the object no longer holds the firing open. */
      ...(cfg.completeWhenLast === true ? { done: false } : {}),
    } as { creator: ObjectId | null; creatorSet: boolean; done?: boolean };
    /** EA `notifyScriptEngine`; with `completeWhenLast`, only from the last object of the firing. */
    const report = (): void => {
      if (mem.creator === null || cfg.specialPower === null) return;
      if (cfg.completeWhenLast === true && othersOfTheFiring(world, obj, mem.creator, cfg.specialPower)) return; // not the last one yet
      world.emit({ type: 'specialPowerCompleted', player: obj.owner, power: cfg.specialPower, creator: mem.creator, object: obj.id });
    };
    const c: Component & CreatorTag & { power(): string | null } = withState({
      type: 'death.powerCompletion',
      key: moduleKey(obj, ctx, 'death.powerCompletion'),
      power: () => cfg.specialPower,
      completeWhenLast: cfg.completeWhenLast === true,
      tag: () => (cfg.completeWhenLast === true && mem.creator !== null && cfg.specialPower !== null ? { creator: mem.creator, power: cfg.specialPower, done: mem.done === true } : null),
      setCreator(id) {
        if (mem.creatorSet) return; // "if (!m_creatorSet)": only the first tag counts
        mem.creatorSet = true;
        mem.creator = id;
      },
      onDie(_c, info) {
        const applies = isDieApplicable(filter, obj, info.damage) && !hasStatus(obj.status, 'underConstruction');
        if (cfg.completeWhenLast === true) {
          if (mem.done === true) return; // it ended its part already (`finish`)
          mem.done = true; // it has run, applicable or not: the firing no longer waits for this object
        }
        if (applies) report();
      },
      finish() {
        if (mem.done !== false) return; // already run (or not tracking)
        mem.done = true;
        report();
      },
      writeHash(h) {
        h.bool(mem.creatorSet);
        h.u32(mem.creator ?? 0);
        if (cfg.completeWhenLast === true) h.bool(mem.done === true); // only the 2050 rules carry the flag, so a Zero Hour hash is as it was
      },
    }, mem);
    return c;
  },
};

export type { SpecialPowerDef };
export const powerModuleFactories: readonly ComponentFactory[] = [
  powerSpawnFactory, powerAbilityFactory, powerCashHackFactory, powerSpyVisionFactory, powerCleanupAreaFactory, onCreateSpecialPowerFactory, deathPowerCompletionFactory,
];
