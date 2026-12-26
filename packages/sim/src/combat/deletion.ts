// Owner: WP-C. deletion: removes the object after a random time with no death (EA DeletionUpdate.cpp:50-100).
// Spec: docs/components/deletion.md

import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { rollLifetime } from './lifetime';
import type { LifetimeConfig } from './lifetime';
import type { CombatRuntime } from './runtime';
import { moduleKey } from './slots';
import { persistClasses } from '../persist/registry';

export type DeletionConfig = LifetimeConfig;

class Deletion implements Component {
  readonly type = 'deletion';
  private dieTick: number;
  private done = false;

  constructor(readonly key: string, private readonly obj: SimObject, cfg: DeletionConfig, private readonly world: World, createTick: number) {
    this.dieTick = createTick + rollLifetime(world, cfg);
  }

  /** EA `DeletionUpdate::setLifetimeRange` (Milestone 6b, additive: the special power's view object): the remaining life is drawn again from the range, counted from now. */
  setLifetimeRange(world: World, minTicks: number, maxTicks: number): void {
    this.dieTick = world.tick + rollLifetime(world, { minLifetimeTicks: minTicks, maxLifetimeTicks: maxTicks });
    world.wake(this.obj, this);
  }

  update(ctx: UpdateContext): Sleep {
    if (this.done) return SLEEP_FOREVER;
    if (ctx.tick < this.dieTick) return this.dieTick - ctx.tick;
    this.done = true;
    this.world.destroy(this.obj.id); // no death: die modules do not run
    return SLEEP_FOREVER;
  }

  writeHash(h: HashWriter): void {
    h.f64(this.dieTick);
    h.bool(this.done);
  }
}

// persist: derived - the combat runtime, reachable as services.combat.runtime
export function deletionFactory(rt: CombatRuntime): ComponentFactory {
  return {
    type: 'deletion',
    phase: 'normal',
    status: 'ported',
    create(obj, config, ctx): Component {
      rt.bind(ctx.world);
      return new Deletion(moduleKey(obj, ctx, 'deletion'), obj, config as DeletionConfig, ctx.world, ctx.tick);
    },
  };
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Deletion);
