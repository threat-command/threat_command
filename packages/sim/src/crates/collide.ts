// Owner: WP-C. crate.money, crate.veterancy, crate.unit (EA `CrateCollide`, `MoneyCrateCollide`, `VeterancyCrateCollide`,
// `UnitCrateCollide`; plan 6.11, docs/components/crates.md R9-R20). They run on the collide pass: `onCollide(ctx, other)` is called
// on the crate for every object that overlaps it. A crate that executes destroys itself and emits `crateCollected`.

import type { CrateCommonConfig, CrateMoneyConfig, CrateUnitConfig, CrateVeterancyConfig } from '@threat-command/packs/sim';
import { VETERANCY_LEVELS } from '../contracts';
import type { Component, ComponentFactory, Ctx, HashWriter, SimObject, UpdateContext, VeterancyLevel } from '../contracts';
import { experienceOf, moduleKey, veterancyOf } from '../combat/slots';
import { standHeight } from '../bridge/stand';
import { enteringTarget } from '../contain/enter';
import { hasStatus, setCondition } from '../core/status';
import { effectivelyDead } from '../heal/wake';
import { groundHeight, isSignificantlyAboveTerrain, placeObject } from '../ocl/runtime';
import { withState } from '../persist/registry';
import { findPositionAround } from '../spatial/findPosition';
import { boundingCircleRadius } from '../spatial/geometry';

/** EA `CrateCollide::isValidToExecute` (CrateCollide.cpp:141-192). `crate` is the object that carries the module. */
export function isValidCollector(ctx: Ctx, cfg: CrateCommonConfig, crate: SimObject, other: SimObject): boolean {
  const world = ctx.world;
  if (other.owner === 0) return false; // nothing neutral picks up a crate
  const building = cfg.buildingPickup && other.template.kinds.includes('structure');
  if (other.slots.ai === undefined && !building) return false; // must be a unit, not a bare object
  // `isKindOfMulti(required, forbidden)`: every required kind present, none forbidden
  if (!cfg.requiredKindOf.every((k) => other.template.kinds.includes(k))) return false;
  if (cfg.forbiddenKindOf.some((k) => other.template.kinds.includes(k))) return false;
  if (effectivelyDead(other)) return false;
  if (crate.pos.z - groundHeight(world, crate.pos.x, crate.pos.y) > 0 && !building) return false; // not while in the air
  if (cfg.forbidOwnerPlayer && crate.owner === other.owner) return false;
  const player = world.players[other.owner];
  if (cfg.humanOnly && player !== undefined && player.type !== 'human') return false;
  if (cfg.pickupScience !== null && player !== undefined && !player.sciences.has(cfg.pickupScience)) return false;
  if (other.template.kinds.includes('parachute')) return false;
  return true;
}

type Check<C> = (ctx: Ctx, cfg: C, crate: SimObject, other: SimObject) => boolean;
type Execute<C> = (ctx: Ctx, cfg: C, crate: SimObject, other: SimObject) => boolean;

/**
 * `landedDelayTicks` (2050 only, absent on Zero Hour data: the Drop Pad's crate): the crate is not taken the moment something touches it. It falls, lies where it landed for this many
 * ticks, and then the building it lies on takes it; a landed crate that no building can take is removed. Its own update does the taking, because a crate at rest is never dispatched by
 * the collide pass (only movers are). Its one record (`landedAt`, -1 while it falls) is hashed and saved; a crate without the delay has no state, no update and the same hash as before.
 */
function crateFactory<C extends CrateCommonConfig>(type: string, kind: string, extra: Check<C>, execute: Execute<C>): ComponentFactory {
  return {
    type,
    phase: 'normal',
    status: 'ported',
    create(obj, config, cctx): Component {
      const cfg = config as C & { landedDelayTicks?: number };
      const wait = cfg.landedDelayTicks ?? 0;
      const st = { landedAt: -1 };
      /** The crate is taken by `other` when it may be (EA `CrateCollide::onCollide`): the effect runs, `crateCollected` is emitted, the crate is gone. */
      const take = (ctx: Ctx, crate: SimObject, other: SimObject): boolean => {
        if (hasStatus(crate.status, 'destroyed')) return false;
        if (!isValidCollector(ctx, cfg, crate, other) || !extra(ctx, cfg, crate, other)) return false;
        if (!execute(ctx, cfg, crate, other)) return false;
        ctx.world.emit({ type: 'crateCollected', crate: crate.id, by: other.id, kind });
        ctx.world.destroy(crate.id);
        return true;
      };
      const component: Component = {
        type,
        key: moduleKey(obj, cctx, type),
        onCollide(ctx: Ctx, other: SimObject): void {
          if (wait > 0) return; // a waiting crate is taken by its own update, once it has lain still
          take(ctx, ctx.self, other);
        },
        writeHash(h: HashWriter): void {
          if (wait > 0) h.i32(st.landedAt);
        },
      };
      if (wait <= 0) return component;
      component.update = (ctx: UpdateContext) => {
        const crate = ctx.self;
        const world = ctx.world;
        if (crate.containedBy !== null || hasStatus(crate.status, 'destroyed')) return 1; // still in the carrier
        if (st.landedAt < 0) {
          if (crate.pos.z > standHeight(world.services.terrain, crate.pos.x, crate.pos.y, crate.pathLayer)) {
            // falling (physics puts it exactly on the surface when it lands): EA's MODELCONDITION_PARACHUTING (ParachuteContain) shows the canopy from release to touchdown
            setCondition(crate.conditions, 'parachuting');
            return 1;
          }
          setCondition(crate.conditions, 'parachuting', false);
          st.landedAt = ctx.tick;
        }
        const takers = world.services.partition
          .inRange(crate.pos, boundingCircleRadius(crate.geometry), 'boundingCircle2d', (o) => o.id !== crate.id && o.containedBy === null)
          .sort((a, b) => a.id - b.id)
          .filter((o) => isValidCollector(ctx, cfg, crate, o) && extra(ctx, cfg, crate, o));
        if (takers.length === 0) {
          world.destroy(crate.id); // its building is gone (destroyed or sold while the crate fell or lay): nothing can ever take it
          return 1;
        }
        if (ctx.tick - st.landedAt >= wait) for (const o of takers) if (take(ctx, crate, o)) break;
        return 1;
      };
      return withState(component, st);
    },
  };
}

// ---- crate.money -------------------------------------------------------------------------------------

/** EA `getUpgradedSupplyBoost`: the FIRST listed upgrade the collector's player owns decides the boost; the boosts do not add. */
export function upgradedBoost(ctx: Ctx, cfg: CrateMoneyConfig, other: SimObject): number {
  const player = ctx.world.players[other.owner];
  if (player === undefined) return 0;
  for (const pair of cfg.upgradedBoost) if (player.upgrades.has(pair.upgrade)) return pair.amount;
  return 0;
}

export const crateMoneyFactory = crateFactory<CrateMoneyConfig>(
  'crate.money',
  'money',
  () => true,
  (ctx, cfg, _crate, other) => {
    const amount = cfg.moneyProvided + upgradedBoost(ctx, cfg, other);
    ctx.world.services.economy.deposit(other.owner, amount, 'crate');
    ctx.world.emit({ type: 'cashReceived', player: other.owner, source: other.id, amount });
    return true;
  },
);

// ---- crate.veterancy ---------------------------------------------------------------------------------

/** `getLevelsToGain`: one level, or the carrier's own level when it adds its owner's veterancy. */
export function levelsToGain(cfg: CrateVeterancyConfig, crate: SimObject): number {
  if (!cfg.addsOwnerVeterancy) return 1;
  return VETERANCY_LEVELS.indexOf(veterancyOf(crate));
}

/** The level `gainExpForLevel(levels)` reaches: `levels` above the current one, capped at heroic. */
export function raisedLevel(current: VeterancyLevel, levels: number): VeterancyLevel {
  const i = Math.min(VETERANCY_LEVELS.length - 1, VETERANCY_LEVELS.indexOf(current) + levels);
  return VETERANCY_LEVELS[i] as VeterancyLevel;
}

export const crateVeterancyFactory = crateFactory<CrateVeterancyConfig>(
  'crate.veterancy',
  'veterancy',
  (ctx, cfg, crate, other) => {
    if (effectivelyDead(other) || isSignificantlyAboveTerrain(ctx.world, other)) return false;
    const levels = levelsToGain(cfg, crate);
    if (levels <= 0) return false;
    const xp = experienceOf(other);
    if (xp === undefined || !xp.trainable) return false;
    if (raisedLevel(xp.level, levels) === xp.level) return false; // nothing left to gain
    if (cfg.isPilot) {
      if (other.owner !== crate.owner) return false; // a pilot only helps its own team's vehicles
      if (other.layer === 'air') return false; // not a helicopter or a plane
    }
    return true;
  },
  (ctx, cfg, crate, other) => {
    // The carrier must be TRYING to enter the collector (its AI goal is the collector): a bare level-up crate has no AI and is inert.
    if (crate.slots.ai === undefined || enteringTarget(crate) !== other.id) return false;
    const levels = levelsToGain(cfg, crate);
    const give = (o: SimObject): void => {
      const xp = experienceOf(o);
      if (xp !== undefined && xp.trainable) xp.setLevel(raisedLevel(xp.level, levels));
    };
    if (cfg.effectRange === 0) give(other);
    else {
      for (const o of ctx.world.services.partition.inRange(other.pos, cfg.effectRange, 'center2d')) {
        if (o.owner === other.owner) give(o);
      }
    }
    return true;
  },
);

// ---- crate.unit --------------------------------------------------------------------------------------

export const crateUnitFactory = crateFactory<CrateUnitConfig>(
  'crate.unit',
  'unit',
  () => true,
  (ctx, cfg, _crate, other) => {
    const world = ctx.world;
    if (cfg.unitName === null || world.content.template(cfg.unitName) === undefined) return false;
    for (let i = 0; i < cfg.unitCount; i++) {
      const at = findPositionAround(world, other.pos, { minRadius: 0, maxRadius: 20 }) ?? other.pos;
      const unit = world.create(cfg.unitName, other.owner, { x: at.x, y: at.y, z: at.z }, other.yaw);
      world.buildComplete(unit);
      placeObject(world, unit, at.x, at.y, at.z);
    }
    return true;
  },
);
