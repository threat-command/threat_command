// Owner: 2050 (Fray generals, slice F5; docs/plans/2050-generals-fray-build.md section 1.7, the Heap). `wreckRepair`: while a wreck's edge is within `radius` of the object, every scan it heals `healPercent` of
// its maximum health a second and drains `scrapPerSecond` scrap a second from that wreck. The scrap is lost, not banked. The lowest-id wreck in reach with scrap left is used; a full-health object drains nothing.
// An emptied wreck is removed. The arithmetic is + - * / and comparisons.

import type { WreckRepairConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { moduleKey } from '../combat/slots';
import { persistClasses } from '../persist/registry';
import { boundingCircleRadius } from '../spatial/geometry';
import { gone, wreckOf } from './index';

/** The config as the sim reads it: the unit conversion turns `healPercent` into `healFraction` (2 becomes 0.02). */
type RepairCfg = Omit<WreckRepairConfig, "healPercent"> & { healFraction: number };

/** How often it looks for a wreck, in ticks. */
const SCAN_TICKS = 15;
/** Larger than any wreck's bounding radius: the centre search is widened by it and the edge test is exact. */
const WRECK_REACH = 40;

export class WreckRepair implements Component {
  readonly type = 'wreckRepair';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: RepairCfg, private readonly world: World) {}

  update(_ctx: UpdateContext): Sleep {
    if (gone(this.obj)) return SLEEP_FOREVER;
    const body = this.obj.slots.body;
    if (body === undefined || body.health >= body.maxHealth || body.health <= 0) return SCAN_TICKS;
    const near = this.world.services.partition.inRange({ x: this.obj.pos.x, y: this.obj.pos.y, z: 0 }, this.cfg.radius + WRECK_REACH, 'center2d', (o) => {
      const b = wreckOf(o);
      return o.id !== this.obj.id && b !== undefined && b.scrap > 0 && !gone(o);
    }).sort((a, b) => a.id - b.id);
    for (const w of near) {
      const dx = w.pos.x - this.obj.pos.x;
      const dy = w.pos.y - this.obj.pos.y;
      if (Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(w.geometry) > this.cfg.radius) continue;
      const wreck = wreckOf(w);
      if (wreck === undefined) continue;
      const drained = Math.min(wreck.scrap, (this.cfg.scrapPerSecond * SCAN_TICKS) / TICKS_PER_SECOND);
      wreck.scrap -= drained;
      body.heal((body.maxHealth * this.cfg.healFraction * SCAN_TICKS) / TICKS_PER_SECOND);
      if (wreck.scrap <= 0) this.world.destroy(w.id);
      break;
    }
    return SCAN_TICKS;
  }

  writeHash(_h: HashWriter): void {}
}

export const wreckRepairFactory: ComponentFactory = {
  type: 'wreckRepair',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new WreckRepair(moduleKey(obj, ctx, 'wreckRepair'), obj, config as RepairCfg, ctx.world),
};

export const wreckRepairFactories: readonly ComponentFactory[] = [wreckRepairFactory];

persistClasses(WreckRepair);
