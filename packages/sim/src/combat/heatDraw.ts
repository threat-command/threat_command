// Owner: 2050 (Kiln generals, docs/plans/2050-generals-kiln-build.md slice K5). `heatDraw`: the Stoker's back tank. Once a second the object takes up to `perSecond` heat off each heat object of its owner
// within `radius` (ascending object id) and adds it to its own heat, never past its own cap: it draws only what it has room for. Reaching its cap overheats it as any heat object does (combat/heat.ts).
// No factor is read and no random draw is made, so a game replays.

import type { HeatDrawConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { heatOf } from './heat';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');

export class HeatDraw implements Component {
  readonly type = 'heatDraw';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: HeatDrawConfig, private readonly world: World) {}

  update(_ctx: UpdateContext): Sleep {
    if (gone(this.obj)) return SLEEP_FOREVER;
    this.draw();
    return TICKS_PER_SECOND;
  }

  private draw(): void {
    const mine = heatOf(this.obj);
    if (mine === undefined) return;
    const r2 = this.cfg.radius * this.cfg.radius;
    let room = mine.cap() - mine.heat;
    if (!(room > 0)) return;
    let got = 0;
    for (const o of this.world.objects()) {
      if (o === this.obj || o.owner !== this.obj.owner || gone(o)) continue;
      const h = heatOf(o);
      if (h === undefined || !(h.heat > 0)) continue;
      const dx = o.pos.x - this.obj.pos.x;
      const dy = o.pos.y - this.obj.pos.y;
      if (dx * dx + dy * dy > r2) continue;
      const took = h.drain(Math.min(this.cfg.perSecond, room));
      got += took;
      room -= took;
      if (!(room > 0)) break;
    }
    if (got > 0) mine.setHeat(mine.heat + got);
  }

  writeHash(_h: HashWriter): void {}
}

export const heatDrawFactory: ComponentFactory = {
  type: 'heatDraw',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new HeatDraw(moduleKey(obj, ctx, 'heatDraw'), obj, config as unknown as HeatDrawConfig, ctx.world);
  },
};

export const heatDrawFactories: readonly ComponentFactory[] = [heatDrawFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). It has no state of its own: the heat it moves lives in the heat component.
persistClasses(HeatDraw);
