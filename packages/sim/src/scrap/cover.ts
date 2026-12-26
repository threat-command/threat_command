// Owner: 2050 (docs/plans/2050-faction-identity.md section 6, FI-4's open "wreck cover", task FI-5f). `wreckCover`: infantry take less damage behind a wreck, whoever's they are. Spec: docs/components/scrap.md.
//
// Every `scanTicks` the infantry object sets the armour-set condition `cover` while a wreck's edge is within `radius` of it, and clears it otherwise (an object inside a transport or a building
// is not in cover). The content gives every 2050 infantry archetype a `cover` armour set (small arms and sniper at 60 percent of the open); the armour the body picks from the condition is
// its own saved state. A wreck gives cover while it is towed as well as while it stands. Each object scans from the tick it was made, so the scans are spread across the 15-tick window.
// The arithmetic is + - * / and comparisons of distances.

import type { WreckCoverConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { moduleKey } from '../combat/slots';
import { persistClasses } from '../persist/registry';
import { boundingCircleRadius } from '../spatial/geometry';
import { gone, wreckOf } from './index';

/** Larger than any wreck's bounding radius: the centre search is widened by it and the edge test is exact. */
const WRECK_REACH = 40;

export class WreckCover implements Component {
  readonly type = 'wreckCover';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: WreckCoverConfig, private readonly world: World) {}

  update(_ctx: UpdateContext): Sleep {
    const body = this.obj.slots.body;
    if (gone(this.obj) || body === undefined) return SLEEP_FOREVER;
    let covered = false;
    if (this.obj.containedBy === null) {
      const near = this.world.services.partition.inRange({ x: this.obj.pos.x, y: this.obj.pos.y, z: 0 }, this.cfg.radius + WRECK_REACH, 'center2d', (o) => wreckOf(o) !== undefined && !gone(o));
      covered = near.some((w) => {
        const dx = w.pos.x - this.obj.pos.x;
        const dy = w.pos.y - this.obj.pos.y;
        return Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(w.geometry) <= this.cfg.radius;
      });
    }
    body.setArmorSetCondition('cover', covered);
    return this.cfg.scanTicks;
  }

  writeHash(_h: HashWriter): void {}
}

export const wreckCoverFactory: ComponentFactory = {
  type: 'wreckCover',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new WreckCover(moduleKey(obj, ctx, 'wreckCover'), obj, config as WreckCoverConfig, ctx.world),
};

export const coverFactories: readonly ComponentFactory[] = [wreckCoverFactory];

persistClasses(WreckCover);
