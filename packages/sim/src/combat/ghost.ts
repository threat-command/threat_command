// Owner: 2050 (FI-7 R2, docs/components/ghost.md). `ghost`: one vehicle of the Fray's Ghost Army. It has no weapon and no collision, and it is a target like any vehicle of the Fray (enemies must not tell it from a real one), and any
// hit makes it vanish. For `lifetimeSeconds` it drives toward the nearest enemy structure. Every `scanTicks` it looks for an enemy object that is not a ghost within `scoutRadius`: the first
// one it finds scouts it out, and the ghost vanishes. When the time is up it vanishes the same way. Vanishing is a kill through the body with no blast (the ghost has no death components).
//
// The scout test is the ordinary closest-first, lower-id-on-ties query, and nothing here draws from the logic RNG. State (saved, hashed): the tick the ghost is gone at, and the structure it was last
// sent to. Only 2050 content configures `ghost` (parts/u2050.ts), so no Zero Hour world is touched.

import type { GhostConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DamageInfo, HashWriter, SimObject, Sleep, UpdateContext, Vec2, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus, setStatus } from '../core/status';
import { playerFactor } from '../player/factors';
import { persistClasses } from '../persist/registry';
import { killObject } from './lifetime';
import { moduleKey } from './slots';

/** Beyond any map: the nearest-structure search is bounded by the partition's own grid, not by this radius. */
const WHOLE_MAP = 1e7;

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || (o.slots.body?.health ?? 0) <= 0;

export class Ghost implements Component {
  readonly type = 'ghost';
  /** The tick the ghost is gone at (its creation plus the lifetime). */
  private until: number;
  /** The enemy structure the ghost was last sent to (0 none). */
  private sentTo = 0;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: GhostConfig, private readonly world: World, createTick: number) {
    // `decoy.duration` (docs/plans/2050-generals-fray-build.md 1.2): the owner's factor lengthens the life at creation. Factor 1 (none named) is the old arithmetic exactly; a restored checkpoint keeps its saved `until`.
    const duration = playerFactor(world, obj.owner, 'decoy.duration');
    this.until = createTick + Math.max(1, Math.round(cfg.lifetimeSeconds * TICKS_PER_SECOND * duration));
  }

  update(ctx: UpdateContext): Sleep {
    const { obj, world, cfg } = this;
    if (gone(obj)) return SLEEP_FOREVER;
    const now = ctx.tick;
    if ((obj.slots.body?.health ?? 0) < (obj.slots.body?.maxHealth ?? 0)) { // a hit of any kind: it was an illusion all along
      killObject(world, obj);
      return SLEEP_FOREVER;
    }
    if (now >= this.until) {
      killObject(world, obj);
      return SLEEP_FOREVER;
    }
    const scout = world.services.partition.closest(obj.pos, cfg.scoutRadius, 'center2d', (o) => o.id !== obj.id && !o.template.kinds.includes('ghost') && world.relationship(obj.owner, o.owner) === 'enemies' && !gone(o));
    if (scout !== null) {
      killObject(world, obj);
      return SLEEP_FOREVER;
    }
    const goal = world.services.partition.closest(obj.pos, WHOLE_MAP, 'center2d', (o) => o.template.kinds.includes('structure') && world.relationship(obj.owner, o.owner) === 'enemies' && !gone(o));
    if (goal !== null && goal.id !== this.sentTo) {
      this.sentTo = goal.id;
      obj.slots.ai?.moveTo({ x: goal.pos.x, y: goal.pos.y } as Vec2);
    }
    return Math.max(1, Math.min(cfg.scanTicks, this.until - now));
  }

  /** Enemies see a ghost as a real vehicle and shoot it; the hit is dealt the normal way and the next update makes it vanish. */
  onDamage(_ctx: Ctx, _info: DamageInfo): void {
    this.world.wake(this.obj, this);
  }

  writeHash(h: HashWriter): void {
    h.u32(this.until);
    h.f64(this.sentTo);
  }
}

export const ghostFactory: ComponentFactory = {
  type: 'ghost',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    setStatus(obj.status, 'noCollisions', true);
    return new Ghost(moduleKey(obj, ctx, 'ghost'), obj, config as GhostConfig, ctx.world, ctx.tick);
  },
};

export const ghostFactories: readonly ComponentFactory[] = [ghostFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The tick the ghost is gone at and its last goal are its own state and are saved.
persistClasses(Ghost);
