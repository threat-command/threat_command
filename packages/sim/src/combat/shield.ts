// Owner: 2050 (FI-6a-5, docs/components/brace-aegis.md). `shield`: the Sabre's Aegis. A pool of `capacity` points absorbs the weapon damage the object takes, after its armour, before its health.
// Once `delaySeconds` have passed since the last hit the pool refills `rechargePerSecond` points a second, up to the capacity.
//
// What it absorbs: damage that comes from a weapon (`info.weapon` set) and hurts health. Healing, unresistable damage (kills, burns, cleanup), subdual, status, kill-pilot, kill-garrisoned and
// disarm shots go straight to the body. The pool is charged the armoured amount (`Body.armorAdjust`), so the unit's resistances count against it. A hit larger than the pool is absorbed up
// to the pool and the rest reaches health, the raw amount scaled in proportion. A fully absorbed hit still wakes the victim's friends (retaliation), as a hit does.
//
// The pool is read lazily: its state is the value at the last hit and the tick of that hit, and the refill is computed from the clock, so the component runs no update and costs nothing while the
// object is not hit. The seam is the body slot's `attemptDamage`, wrapped in `onCreate` (the `lattice` precedent, combat/latticeBody.ts): content that does not configure the type registers no
// factory (parts/u2050.ts), so no other world is touched. State is saved; it is hashed only once the pool has been dented. The arithmetic is + - * / and comparisons: no random draw.

import type { ShieldConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DamageInfo, HashWriter, SimObject, World } from '../contracts';
import { TICKS_PER_SECOND } from '../contracts';
import { retaliate } from '../ai/retaliate';
import { persistClasses } from '../persist/registry';
import { DAMAGE_HEALING, DAMAGE_UNRESISTABLE, isNonHealthDamage } from './damage';
import { friendlyFireBlocked } from './friendlyFire';
import { moduleKey } from './slots';

/** The shield of an object, or undefined. */
export function shieldOf(o: SimObject): ShieldBody | undefined {
  return o.components.find((c): c is ShieldBody => c.type === 'shield');
}

export class ShieldBody implements Component {
  readonly type = 'shield';
  /** The pool as it stood at the last hit (the capacity before the first). */
  private pool: number;
  /** The tick of the last hit; -1 before the first. */
  private hitTick = -1;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: ShieldConfig, private readonly world: World) {
    this.pool = cfg.capacity;
  }

  /** Wraps the body's damage path (a checkpoint load runs this again on the rebuilt object). */
  onCreate(_ctx: Ctx): void {
    const slot = this.obj.slots.body as { attemptDamage(info: DamageInfo): void; armorAdjust?(type: string, amount: number): number } | undefined;
    if (slot === undefined) return;
    const original = slot.attemptDamage.bind(slot);
    slot.attemptDamage = (info: DamageInfo): void => {
      if (friendlyFireBlocked(this.world, this.obj, info)) return; // a refused hit does not drain the pool
      if (info.weapon === null || info.amount <= 0 || info.damageType === DAMAGE_HEALING || info.damageType === DAMAGE_UNRESISTABLE || info.damageType === 'disarm' || isNonHealthDamage(info.damageType)) { original(info); return; }
      const armoured = slot.armorAdjust === undefined ? info.amount : slot.armorAdjust(info.damageType, info.amount);
      if (!(armoured > 0)) { original(info); return; }
      const now = this.world.tick;
      const have = this.current(now);
      if (!(have > 0)) { this.dent(now, 0); original(info); return; }
      const taken = Math.min(have, armoured);
      this.dent(now, have - taken);
      if (taken >= armoured) { retaliate(this.world, this.obj, info); return; }
      original({ ...info, amount: info.amount * ((armoured - taken) / armoured) });
    };
  }

  /** The pool at `tick`: the value of the last hit plus the refill since `delaySeconds` after it. */
  current(tick: number): number {
    if (this.pool >= this.cfg.capacity) return this.cfg.capacity;
    const start = this.hitTick + Math.round(this.cfg.delaySeconds * TICKS_PER_SECOND);
    if (tick <= start) return this.pool;
    return Math.min(this.cfg.capacity, this.pool + (this.cfg.rechargePerSecond * (tick - start)) / TICKS_PER_SECOND);
  }

  private dent(tick: number, left: number): void {
    this.pool = left;
    this.hitTick = tick;
  }

  /** The pool now, as a share of the capacity (0..1): what the shield pip draws. */
  fraction(): number {
    return this.current(this.world.tick) / this.cfg.capacity;
  }

  writeHash(h: HashWriter): void {
    if (this.hitTick < 0) return;
    h.f64(this.pool);
    h.f64(this.hitTick);
  }
}

export const shieldFactory: ComponentFactory = {
  type: 'shield',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new ShieldBody(moduleKey(obj, ctx, 'shield'), obj, config as ShieldConfig, ctx.world);
  },
};

export const shieldFactories: readonly ComponentFactory[] = [shieldFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The pool and the hit tick are its own state and are saved; the wrapped `attemptDamage` is a closure that `onCreate`
// makes again on the rebuilt object.
persistClasses(ShieldBody);
