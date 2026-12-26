// Owner: WP-C (Milestone 6). autoFindHealing (EA `AutoFindHealingUpdate`, AutoFindHealingUpdate.cpp:80-150 and `ActionManager::canGetHealedAt`;
// docs/components/auto-find-healing.md): an idle, damaged infantry unit of a computer player walks into the nearest heal pad (a barracks)
// within `scanRange`. Human players' units never do. (EA reads `alwaysHeal` only in dead code after a return: it has no effect, and none here.)

import type { AutoFindHealingConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { bodyOf, moduleKey } from '../combat/slots';
import { hasStatus } from '../core/status';
import { effectivelyDead } from '../heal/wake';
import { persistClasses } from '../persist/registry';

/** The config after `convertUnits`: the scan rate is ticks. */
export type AutoFindHealingRuntimeConfig = Omit<AutoFindHealingConfig, 'scanRateMs'> & { scanRateTicks: number };

/** EA `canGetHealedAt` (the shroud test aside): allies, both complete and standing, infantry, a heal pad, and not at full health. */
export function canGetHealedAt(world: World, unit: SimObject, pad: SimObject): boolean {
  if (world.relationship(unit.owner, pad.owner) !== 'allies') return false;
  if (effectivelyDead(pad)) return false;
  if (hasStatus(unit.status, 'underConstruction') || hasStatus(pad.status, 'underConstruction')) return false;
  if (hasStatus(pad.status, 'sold')) return false;
  if (!unit.template.kinds.includes('infantry') || !pad.template.kinds.includes('healPad')) return false;
  const body = bodyOf(unit);
  return !(body !== undefined && body.health === body.maxHealth);
}

class AutoFindHealing implements Component {
  readonly type = 'autoFindHealing';
  private nextScan = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: AutoFindHealingRuntimeConfig, private readonly world: World) {}

  update(_ctx: UpdateContext): Sleep {
    const me = this.obj;
    const world = this.world;
    // F1: a human player's units are left to the player
    if (world.players[me.owner]?.type === 'human') return 1;
    // F2: one scan per scan rate
    if (this.nextScan > 0) {
      this.nextScan--;
      return 1;
    }
    this.nextScan = this.cfg.scanRateTicks;
    const ai = me.slots.ai;
    const body = bodyOf(me);
    if (ai === undefined || body === undefined) return 1;
    // F3: healthy enough (strictly above `neverHeal`), or busy: nothing to do
    if (body.health > body.maxHealth * this.cfg.neverHeal) return 1;
    if (!ai.isIdle()) return 1;
    // F4: the closest heal pad in range, of anyone's (EA does not filter by owner here); `canGetHealedAt` then decides
    const pad = world.services.partition.closest(me.pos, this.cfg.scanRange, 'center2d', (o) => o.template.kinds.includes('healPad'));
    if (pad !== null && canGetHealedAt(world, me, pad)) ai.enter(pad.id, 'ai');
    return 1;
  }

  writeHash(h: HashWriter): void {
    h.i32(this.nextScan);
  }
}

export const autoFindHealingFactories: readonly ComponentFactory[] = [{
  type: 'autoFindHealing',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new AutoFindHealing(moduleKey(obj, ctx, 'autoFindHealing'), obj, config as AutoFindHealingRuntimeConfig, ctx.world);
  },
}];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(AutoFindHealing);
