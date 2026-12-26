// Owner: 2050 (Fray's Aggressive mode, docs/plans/2050-faction-identity.md section 6 and task FI-5f). `scrapSweep`: the War Rig collects scrap from the wrecks it drives past. Spec: docs/components/scrap.md.
//
// Every `scanTicks` it takes `perSecond * scanTicks / 30` scrap from each wreck whose edge is within `radius` of it, moving or still and with no order, into its owner's scrap, and pays
// `floor(taken * moneyPerScrap)` money for each take (reason `salvage`, as the Tinker's gathering does). An emptied wreck is removed. The wrecks are taken in ascending id.
// The arithmetic is + - * / and comparisons of squared distances.

import type { ScrapSweepConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { moduleKey } from '../combat/slots';
import { persistClasses } from '../persist/registry';
import { boundingCircleRadius } from '../spatial/geometry';
import { playerFactor } from '../player/factors';
import { bankScrap, gone, wreckOf } from './index';

/** Larger than any wreck's bounding radius: the centre search is widened by it and the edge test is exact. */
const WRECK_REACH = 40;

export class ScrapSweep implements Component {
  readonly type = 'scrapSweep';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: ScrapSweepConfig, private readonly world: World) {}

  update(_ctx: UpdateContext): Sleep {
    if (gone(this.obj)) return SLEEP_FOREVER;
    const sweep = playerFactor(this.world, this.obj.owner, 'rig.sweep'); // Rolling Yard: perSecond x factor
    const take = Math.max(1, Math.floor((this.cfg.perSecond * sweep * this.cfg.scanTicks) / TICKS_PER_SECOND));
    const near = this.world.services.partition.inRange({ x: this.obj.pos.x, y: this.obj.pos.y, z: 0 }, this.cfg.radius + WRECK_REACH, 'center2d', (o) => {
      const b = wreckOf(o);
      return b !== undefined && b.scrap > 0 && !gone(o);
    }).sort((a, b) => a.id - b.id);
    for (const w of near) {
      const dx = w.pos.x - this.obj.pos.x;
      const dy = w.pos.y - this.obj.pos.y;
      if (Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(w.geometry) > this.cfg.radius) continue;
      const body = wreckOf(w);
      if (body === undefined) continue;
      const taken = Math.min(body.scrap, take);
      body.scrap -= taken;
      bankScrap(this.world, this.obj.owner, taken, body, this.cfg.moneyPerScrap);
      if (body.scrap <= 0) this.world.destroy(w.id);
    }
    return this.cfg.scanTicks;
  }

  writeHash(_h: HashWriter): void {}
}

export const scrapSweepFactory: ComponentFactory = {
  type: 'scrapSweep',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new ScrapSweep(moduleKey(obj, ctx, 'scrapSweep'), obj, config as ScrapSweepConfig, ctx.world),
};

export const sweepFactories: readonly ComponentFactory[] = [scrapSweepFactory];

persistClasses(ScrapSweep);
