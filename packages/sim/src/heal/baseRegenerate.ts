// Owner: WP-C. baseRegenerate (EA `BaseRegenerateUpdate`, BaseRenerateUpdate.cpp:62-135; plan 3.8, docs/components/base-regenerate.md):
// every building heals `3 * maxHealth * rate / 30` every 3 ticks, starting `baseRegenDelay` after the last damage.

import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, DamageInfo, HashWriter, SimObject, Sleep, UpdateContext } from '../contracts';
import { DAMAGE_HEALING, makeDamageInfo } from '../combat/damage';
import { bodyOf, moduleKey } from '../combat/slots';
import { hasStatus } from '../core/status';
import { setWake, sleepForever } from './wake';
import { persistClasses } from '../persist/registry';

/** EA `HEAL_RATE`: ticks between heals. */
export const BASE_REGEN_PERIOD = 3;

/** One heal in float32 steps, as EA's `Real`: `HEAL_RATE * (maxHealth * rate) / LOGICFRAMES_PER_SECOND`. */
export function baseRegenAmount(maxHealth: number, ratePerSecond: number): number {
  const f = Math.fround;
  return f(f(BASE_REGEN_PERIOD * f(f(maxHealth) * f(ratePerSecond))) / 30);
}

class BaseRegenerate implements Component {
  readonly type = 'baseRegenerate';

  constructor(readonly key: string, private readonly obj: SimObject) {}

  /** A non-healing hit restarts the delay (an absolute set: a later hit pushes the next heal out again). */
  onDamage(ctx: Ctx, info: DamageInfo): void {
    const gd = ctx.world.gameData;
    if (gd.baseRegenFractionPerSecond > 0 && info.damageType !== DAMAGE_HEALING) setWake(ctx.world, ctx.self, this, Math.max(1, gd.baseRegenDelayTicks));
    else sleepForever(ctx.self, this);
  }

  update(ctx: UpdateContext): Sleep {
    const { world } = ctx;
    const me = this.obj;
    if (world.gameData.baseRegenFractionPerSecond === 0) return SLEEP_FOREVER;
    if (hasStatus(me.status, 'underConstruction')) return 1;
    if (hasStatus(me.status, 'sold')) return SLEEP_FOREVER;
    const body = bodyOf(me);
    if (body === undefined || body.kind === 'inactive' || body.maxHealth === body.health) return SLEEP_FOREVER; // asleep until damaged again
    const amount = baseRegenAmount(body.maxHealth, world.gameData.baseRegenFractionPerSecond);
    body.attemptDamage(makeDamageInfo({ source: me.id, sourcePlayer: me.owner, damageType: DAMAGE_HEALING, amount }));
    return BASE_REGEN_PERIOD;
  }

  writeHash(_h: HashWriter): void {}
}

export const baseRegenerateFactory: ComponentFactory = {
  type: 'baseRegenerate',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['underpowered'],
  create(obj, _config, ctx): Component {
    return new BaseRegenerate(moduleKey(obj, ctx, 'baseRegenerate'), obj);
  },
};

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(BaseRegenerate);
