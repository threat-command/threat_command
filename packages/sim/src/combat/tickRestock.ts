// Owner: 2050 (Fray generals, slice F5; docs/plans/2050-generals-fray-build.md section 1.7, the Buzzard). `tickRestock`: while fewer than `max` of `template` (the Tick) are aboard, a new one is put aboard,
// free, every `seconds` times the owner's `intervalFactor` factor (`tick.restock`). The wait starts when the count drops below `max` and is read once, at its start. At `max` the wait is cleared.

import type { TickRestockConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { moduleKey } from './slots';
import { persistClasses } from '../persist/registry';
import { playerFactor } from '../player/factors';

/** How often a full or idle Buzzard looks again, in ticks. */
const POLL_TICKS = 15;

export class TickRestock implements Component {
  readonly type = 'tickRestock';
  /** The tick the next Tick is due, or 0 with no wait running. */
  due = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: TickRestockConfig, private readonly world: World) {}

  private aboard(): number {
    let n = 0;
    for (const id of this.obj.slots.contain?.passengers() ?? []) if (this.world.get(id)?.template.id === this.cfg.template) n++;
    return n;
  }

  update(ctx: UpdateContext): Sleep {
    const { obj, cfg, world } = this;
    if (hasStatus(obj.status, 'destroyed') || hasStatus(obj.status, 'dying')) return SLEEP_FOREVER;
    if (hasStatus(obj.status, 'underConstruction') || obj.slots.contain === undefined || this.aboard() >= cfg.max) { this.due = 0; return POLL_TICKS; }
    if (this.due === 0) {
      const factor = cfg.intervalFactor === undefined ? 1 : playerFactor(world, obj.owner, cfg.intervalFactor);
      this.due = ctx.tick + Math.max(1, Math.round(cfg.seconds * factor * TICKS_PER_SECOND));
    }
    if (ctx.tick < this.due) return Math.min(POLL_TICKS, this.due - ctx.tick);
    this.due = 0;
    const made = world.create(cfg.template, obj.owner, { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z }, obj.yaw);
    world.buildComplete(made);
    if (!obj.slots.contain.add(made)) world.destroy(made.id);
    return 1;
  }

  writeHash(h: HashWriter): void {
    if (this.due !== 0) h.f64(this.due);
  }
}

export const tickRestockFactory: ComponentFactory = {
  type: 'tickRestock',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new TickRestock(moduleKey(obj, ctx, 'tickRestock'), obj, config as TickRestockConfig, ctx.world),
};

export const tickRestockFactories: readonly ComponentFactory[] = [tickRestockFactory];

persistClasses(TickRestock);
