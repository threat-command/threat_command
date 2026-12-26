// Owner: WP-C. lifetime: kills the object after a random time (EA LifetimeUpdate.cpp:49-98). The kill goes through the
// body, so death components run. Spec: docs/components/lifetime.md

import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { DAMAGE_UNRESISTABLE, DEATH_NORMAL, makeDamageInfo } from './damage';
import type { CombatRuntime } from './runtime';
import { bodyOf, moduleKey } from './slots';
import { persistClasses } from '../persist/registry';

export interface LifetimeConfig {
  minLifetimeTicks: number;
  maxLifetimeTicks: number;
  /** False: the expiry is not the owner's loss (a temporary power object, FI-7 Hardline). Absent or true: counted, as every other death is. */
  expiryIsLoss?: boolean;
}

/** Ticks until expiry: a uniform integer in [min, max] from the logic RNG (a single value draws nothing), at least 1. */
export function rollLifetime(world: World, cfg: LifetimeConfig): number {
  const min = cfg.minLifetimeTicks;
  const max = cfg.maxLifetimeTicks;
  const delay = min === max ? min : world.rng.int(min, max);
  return delay < 1 ? 1 : delay;
}

/** Kills an object through its body (EA `Object::kill`): unresistable, death type normal; falls back to the world. */
export function killObject(world: World, obj: SimObject): void {
  const body = bodyOf(obj);
  if (body !== undefined) body.kill(null);
  else {
    world.kill(obj.id, { damage: makeDamageInfo({ source: null, sourcePlayer: null, damageType: DAMAGE_UNRESISTABLE, deathType: DEATH_NORMAL, amount: 0 }), killer: null });
  }
}

/** What an object creation list calls to override a created object's lifetime (EA `LifetimeUpdate::setLifetimeRange`). */
export interface LifetimeOverride {
  setLifetimeRange(world: World, minTicks: number, maxTicks: number): void;
  /** The ticks left before the lifetime ends, counted from now (0 once it is due). */
  remainingTicks(world: World): number;
}

/** True for the `lifetime` component, which can have its range replaced after creation. */
export function isLifetimeOverride(c: Component): c is Component & LifetimeOverride {
  return c.type === 'lifetime' && typeof (c as Partial<LifetimeOverride>).setLifetimeRange === 'function';
}

class Lifetime implements Component, LifetimeOverride {
  readonly type = 'lifetime';
  private dieTick: number;
  private done = false;
  private readonly expiryCounts: boolean;

  constructor(readonly key: string, private readonly obj: SimObject, cfg: LifetimeConfig, private readonly world: World, createTick: number) {
    this.dieTick = createTick + rollLifetime(world, cfg);
    this.expiryCounts = cfg.expiryIsLoss !== false;
  }

  remainingTicks(world: World): number {
    return this.dieTick > world.tick ? this.dieTick - world.tick : 0;
  }

  /** The remaining life is drawn again from the new range, counted from now; the component wakes to notice. */
  setLifetimeRange(world: World, minTicks: number, maxTicks: number): void {
    this.dieTick = world.tick + rollLifetime(world, { minLifetimeTicks: minTicks, maxLifetimeTicks: maxTicks });
    world.wake(this.obj, this);
  }

  update(ctx: UpdateContext): Sleep {
    if (this.done) return SLEEP_FOREVER;
    if (ctx.tick < this.dieTick) return this.dieTick - ctx.tick;
    this.done = true;
    // the death counts as the owner's loss unless the config says the expiry is not one: the count is taken back (the kill itself is unchanged)
    const owner = this.world.players[this.obj.owner] as { losses: number } | undefined;
    const before = owner?.losses ?? 0;
    killObject(this.world, this.obj);
    if (!this.expiryCounts && owner !== undefined && owner.losses > before) owner.losses = before;
    return SLEEP_FOREVER;
  }

  writeHash(h: HashWriter): void {
    h.f64(this.dieTick);
    h.bool(this.done);
  }
}

// persist: derived - the combat runtime, reachable as services.combat.runtime
export function lifetimeFactory(rt: CombatRuntime): ComponentFactory {
  return {
    type: 'lifetime',
    phase: 'normal',
    status: 'ported',
    create(obj, config, ctx): Component {
      rt.bind(ctx.world);
      return new Lifetime(moduleKey(obj, ctx, 'lifetime'), obj, config as LifetimeConfig, ctx.world, ctx.tick);
    },
  };
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Lifetime);
