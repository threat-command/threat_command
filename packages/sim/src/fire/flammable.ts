// Owner: WP-C (Milestone 6). flammable (EA `FlammableUpdate`, FlammableUpdate.cpp:102-260; docs/components/flammable.md): enough `flame` (or
// `particleBeam`) damage within the expiration window sets the object aflame; while aflame it takes `aflameDamageAmount` of flame damage
// every `aflameDamageDelay`, turns "burned" (smouldering, never again aflame) after `burnedDelay`, and burns out after `aflameDuration`.

import type { FlammableConfig } from '@threat-command/packs/sim';
import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, DamageInfo, HashWriter, PlayerIndex, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { makeDamageInfo } from '../combat/damage';
import { bodyOf, moduleKey } from '../combat/slots';
import { hasStatus, setCondition, setStatus } from '../core/status';
import { setWake } from '../heal/wake';
import { persistClasses } from '../persist/registry';

/** The config after `convertUnits`: the four durations are ticks. */
export type FlammableRuntimeConfig = Omit<FlammableConfig, 'aflameDurationMs' | 'aflameDamageDelayMs' | 'flameDamageExpirationDelayMs' | 'burnedDelayMs'> & {
  aflameDurationTicks: number;
  aflameDamageDelayTicks: number;
  flameDamageExpirationDelayTicks: number;
  burnedDelayTicks: number;
};

/** EA `FlammabilityStatusType`. */
const NORMAL = 0;
const AFLAME = 1;
const BURNED = 2;

/** The damage types that count toward catching fire (EA `onDamage`: DAMAGE_FLAME and DAMAGE_PARTICLE_BEAM). */
export const FLAME_DAMAGE_TYPES: readonly string[] = ['flame', 'particleBeam'];

class Flammable implements Component {
  readonly type = 'flammable';
  private state = NORMAL;
  private aflameEnd = 0;
  private burnedEnd = 0;
  private damageEnd = 0;
  private limit: number;
  private lastFlameDamage = 0;
  /** The player whose flame last hit this object: the burn ticks name it (`DamageInfo.laidBy`) so a fire a player lit never hurts that player's side (2050 friendly fire); kill credit stays unattributed. */
  private laidBy: PlayerIndex | undefined;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: FlammableRuntimeConfig, private readonly world: World) {
    this.limit = cfg.flameDamageLimit;
  }

  /** EA `onDamage`: flame damage burns down the limit; the limit resets when the last flame damage is older than the expiration window. */
  onDamage(ctx: Ctx, info: DamageInfo): void {
    if (!FLAME_DAMAGE_TYPES.includes(info.damageType)) return;
    const now = ctx.tick;
    if (now - this.cfg.flameDamageExpirationDelayTicks > this.lastFlameDamage) this.limit = this.cfg.flameDamageLimit;
    this.lastFlameDamage = now;
    this.laidBy = info.sourcePlayer ?? info.laidBy;
    if (!hasStatus(this.obj.status, 'aflame') && !hasStatus(this.obj.status, 'burned')) {
      this.limit -= bodyOf(this.obj)?.lastDamage.dealt ?? 0;
      if (this.limit <= 0) this.tryToIgnite(ctx);
    }
  }

  /** EA `tryToIgnite`: only from the normal state. */
  private tryToIgnite(ctx: Ctx): void {
    if (this.state !== NORMAL) return;
    const o = this.obj;
    setStatus(o.status, 'aflame');
    setCondition(o.conditions, 'aflame');
    this.world.emit({ type: 'aflame', id: o.id });
    this.state = AFLAME;
    const now = ctx.tick;
    this.aflameEnd = now + this.cfg.aflameDurationTicks;
    this.burnedEnd = this.cfg.burnedDelayTicks > 0 ? now + this.cfg.burnedDelayTicks : 0;
    this.damageEnd = this.cfg.aflameDamageDelayTicks > 0 ? now + this.cfg.aflameDamageDelayTicks : 0;
    setWake(this.world, o, this, this.sleepTime(now));
  }

  update(ctx: UpdateContext): Sleep {
    const now = ctx.tick;
    const o = this.obj;
    if (this.state !== AFLAME) return SLEEP_FOREVER;
    if (this.damageEnd !== 0 && now >= this.damageEnd) {
      this.damageEnd = now + this.cfg.aflameDamageDelayTicks;
      // EA `doAflameDamage`: flame damage from the object itself, death type burned
      this.world.damage(o.id, makeDamageInfo({ source: o.id, sourcePlayer: null, damageType: 'flame', deathType: 'burned', amount: this.cfg.aflameDamageAmount, laidBy: this.laidBy }));
    }
    if (this.burnedEnd !== 0 && now >= this.burnedEnd) {
      setStatus(o.status, 'burned');
      setCondition(o.conditions, 'smoldering');
    }
    if (this.aflameEnd !== 0 && now >= this.aflameEnd) {
      // burned objects never catch fire again; everyone else may burn again
      this.state = hasStatus(o.status, 'burned') ? BURNED : NORMAL;
      setStatus(o.status, 'aflame', false);
      setCondition(o.conditions, 'aflame', false);
      this.world.emit({ type: 'extinguished', id: o.id });
    }
    return this.sleepTime(now);
  }

  /** EA `calcSleepTime`: the soonest of the three end frames that is still ahead, or forever. */
  private sleepTime(now: number): Sleep {
    if (this.state === AFLAME && this.aflameEnd !== 0 && this.aflameEnd > now) {
      let soonest = this.aflameEnd;
      if (this.burnedEnd !== 0 && this.burnedEnd < soonest && this.burnedEnd > now) soonest = this.burnedEnd;
      if (this.damageEnd !== 0 && this.damageEnd < soonest && this.damageEnd > now) soonest = this.damageEnd;
      return soonest - now;
    }
    return SLEEP_FOREVER;
  }

  writeHash(h: HashWriter): void {
    h.u8(this.state);
    h.f64(this.aflameEnd);
    h.f64(this.burnedEnd);
    h.f64(this.damageEnd);
    h.f64(this.limit);
    h.f64(this.lastFlameDamage);
  }
}

export const flammableFactory: ComponentFactory = {
  type: 'flammable',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new Flammable(moduleKey(obj, ctx, 'flammable'), obj, config as FlammableRuntimeConfig, ctx.world);
  },
};

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Flammable);
