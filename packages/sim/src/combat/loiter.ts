// Owner: 2050 (FI-6a-11, docs/components/loiter.md). `loiter`: the Shade's loitering munition. The object hangs where it was made (the Shade's strike makes four, through the detonation list of the
// weapon) for at most `lifetimeSeconds`. Every `scanTicks` it asks the targeting service for the nearest enemy ground unit within `radius` that its owner sees and its weapon can hit (a structure or an
// aircraft is not one); the first it finds, it fires `slot` at (a homing missile) and is gone. When the time is up it is gone with no blast: it is killed through its body, and a munition has no death
// weapon.
//
// The scan is the ordinary closest-first, lower-id-on-ties query, so nothing here draws from the logic RNG: a munition with nothing to decide leaves the stream where it was. State (saved, hashed): the tick
// the munition is gone at. Only 2050 content configures `loiter` (parts/u2050.ts), so no Zero Hour world is touched.

import type { LoiterConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { killObject } from './lifetime';
import { moduleKey, weaponsOf } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || (o.slots.body?.health ?? 0) <= 0;

/** An enemy ground unit: not a structure, not an aircraft, on the ground. */
export const isGroundUnit = (o: SimObject): boolean => !o.template.kinds.includes('structure') && !o.template.kinds.includes('aircraft') && o.layer === 'ground';

export class Loiter implements Component {
  readonly type = 'loiter';
  /** The tick the munition is gone at (its creation plus the lifetime). */
  private until: number;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: LoiterConfig, private readonly world: World, createTick: number) {
    this.until = createTick + Math.max(1, Math.round(cfg.lifetimeSeconds * TICKS_PER_SECOND));
  }

  update(ctx: UpdateContext): Sleep {
    const { obj, world, cfg } = this;
    if (gone(obj)) return SLEEP_FOREVER;
    const now = ctx.tick;
    if (now >= this.until) {
      killObject(world, obj);
      return SLEEP_FOREVER;
    }
    const victim = world.services.combat.targeting.find(obj, cfg.radius, { filter: isGroundUnit });
    if (victim !== null) {
      const weapons = weaponsOf(obj);
      if (weapons !== undefined && weapons.fire(cfg.slot, { kind: 'object', id: victim.id })) {
        killObject(world, obj);
        return SLEEP_FOREVER;
      }
    }
    return Math.max(1, Math.min(cfg.scanTicks, this.until - now));
  }

  writeHash(h: HashWriter): void {
    h.u32(this.until);
  }
}

export const loiterFactory: ComponentFactory = {
  type: 'loiter',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new Loiter(moduleKey(obj, ctx, 'loiter'), obj, config as LoiterConfig, ctx.world, ctx.tick);
  },
};

export const loiterFactories: readonly ComponentFactory[] = [loiterFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The tick the munition is gone at is its own state and is saved.
persistClasses(Loiter);
