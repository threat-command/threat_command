// Owner: 2050 (Null Directive, docs/plans/null-directive-completion.md WP6, Q4). `heraldField`: the Herald's field, the Aggressive mode's "powers the army in the field".
// Spec: docs/components/power-upkeep.md ("The Herald's field").
//
// A tier-2 brown-out slows every `powerUpkeep` object's weapons (the `brownout` weapon-bonus condition). Within `range` of a finished, online Herald of its own owner an object is sheltered
// instead: it keeps its full fire rate. The field is read every `scanTicks` ticks (scan order: object id, so deterministic), when a Herald is disabled or recovers, and on a Herald's death, which
// ends the field at once. Power itself stays map-wide; the Herald's +4 supply is its `powerUpkeep` draw, unchanged. Several Heralds: an object is sheltered if any covers it.
// Take the component off the Herald's ability (assignments.json `abilities.herald`) to drop the field; nothing else depends on it.

import type { HeraldFieldConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { moduleKey } from '../combat/slots';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { upkeepOf } from './index';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');
const offline = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

/** Shelters or unshelters every `powerUpkeep` object by the Heralds standing now (`except`: one that is dying, not yet marked). A silenced Herald's field is off (docs/components/silence.md). */
export function rescanHeraldFields(world: World, except: SimObject | null): void {
  const fields: { owner: number; x: number; y: number; r2: number }[] = [];
  for (const o of world.objects()) {
    if (o === except || gone(o) || offline(o) || hasStatus(o.status, 'silenced')) continue;
    const f = o.components.find((c): c is HeraldField => c instanceof HeraldField);
    if (f !== undefined) fields.push({ owner: o.owner, x: o.pos.x, y: o.pos.y, r2: f.range * f.range });
  }
  for (const o of world.objects()) {
    const up = upkeepOf(o);
    if (up === undefined) continue;
    up.setSheltered(fields.some((f) => f.owner === o.owner && ((o.pos.x - f.x) * (o.pos.x - f.x)) + ((o.pos.y - f.y) * (o.pos.y - f.y)) <= f.r2));
  }
}

class HeraldField implements Component {
  readonly type = 'heraldField';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: HeraldFieldConfig, private readonly world: World) {}

  get range(): number { return this.cfg.range; }

  update(_ctx: UpdateContext): Sleep {
    rescanHeraldFields(this.world, null);
    return this.cfg.scanTicks;
  }

  /** Disabled or recovered: the field goes down or comes back now, not at the next scan. */
  onDisabledEdge(_ctx: Ctx, _becomingDisabled: boolean): void { rescanHeraldFields(this.world, null); }

  /** The field ends with the Herald's death. */
  onDie(_ctx: Ctx, _info: DeathInfo): void { rescanHeraldFields(this.world, this.obj); }

  writeHash(_h: HashWriter): void { /* stateless: the sheltered flags live on the covered objects */ }
}

export const heraldFieldFactory: ComponentFactory = {
  type: 'heraldField',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new HeraldField(moduleKey(obj, ctx, 'heraldField'), obj, config as HeraldFieldConfig, ctx.world);
  },
};

export const heraldFieldFactories: readonly ComponentFactory[] = [heraldFieldFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(HeraldField);
