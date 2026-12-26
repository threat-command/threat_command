// Owner: 2050 (Kiln Levy and Ram crowd bonus, docs/components/crowd.md). `crowd`: the unit hits harder the more of its own kind stand beside it.
//
// Every `scanTicks` (the config's `scanMs`) the object counts the other living objects of its own template and owner within `radius` of it, centre to centre, not inside a transport. The highest step `n` whose
// `steps[n - 1]` (the others needed) it reaches turns on the weapon bonus condition `crowd<n>` on its weapons and every other `crowd<i>` goes off; the ruleset's weapon bonus table turns each condition into damage
// (the Crowd ability's `gameBonuses`). A lone unit, or a dead or disabled neighbour, counts for nothing. No random draw: the count is an integer from the partition, so a game replays. State: the step (hashed and saved).

import type { CrowdConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { moduleKey, weaponsOf } from './slots';

/** The config after `convertUnits`: `scanMs` is ticks. */
export type CrowdRuntimeConfig = Omit<CrowdConfig, 'scanMs'> & { scanTicks: number };

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;

export class Crowd implements Component {
  readonly type = 'crowd';
  /** 0 when alone, else the highest step reached. */
  step = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: CrowdRuntimeConfig, private readonly world: World) {}

  update(_ctx: UpdateContext): Sleep {
    const { world, obj, cfg } = this;
    if (gone(obj)) return SLEEP_FOREVER;
    const others = world.services.partition
      .inRange(obj.pos, cfg.radius, 'center2d', (o) => o !== obj && o.template === obj.template && o.owner === obj.owner && !gone(o) && o.containedBy === null).length;
    let step = 0;
    for (let i = 0; i < cfg.steps.length; i++) if (others >= cfg.steps[i]!) step = i + 1;
    this.step = step;
    const weapons = weaponsOf(obj);
    for (let i = 1; i <= cfg.steps.length; i++) weapons?.setBonusCondition(`crowd${i}`, i === step);
    return cfg.scanTicks;
  }

  writeHash(h: HashWriter): void {
    h.u8(this.step);
  }
}

export const crowdFactory: ComponentFactory = {
  type: 'crowd',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new Crowd(moduleKey(obj, ctx, 'crowd'), obj, config as CrowdRuntimeConfig, ctx.world);
  },
};

export const crowdFactories: readonly ComponentFactory[] = [crowdFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts).
persistClasses(Crowd);
