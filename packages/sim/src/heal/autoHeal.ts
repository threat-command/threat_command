// Owner: WP-C. autoHeal (EA `AutoHealBehavior`, AutoHealBehavior.cpp:94-300; plan 6.11, docs/components/auto-heal.md): an
// upgrade-triggered module that heals itself, the objects around it, or every object its player owns, on a timer.

import type { AutoHealConfig } from '@threat-command/packs/sim';
import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, DamageInfo, HashWriter, SimObject, Sleep, UpdateContext, UpgradeModuleHandle, World } from '../contracts';
import { DAMAGE_HEALING, makeDamageInfo } from '../combat/damage';
import { hasStatus } from '../core/status';
import { bodyOf, moduleKey } from '../combat/slots';
import { effectivelyDead, kindsAllow, setWake } from './wake';
import { persistClasses } from '../persist/registry';

/** The config after `convertUnits`: the two delays are ticks. */
type AutoHealRuntimeConfig = Omit<AutoHealConfig, 'healingDelayMs' | 'startHealingDelayMs'> & { healingDelayTicks: number; startHealingDelayTicks: number };

class AutoHeal implements Component {
  readonly type = 'autoHeal';
  readonly upgrade: UpgradeModuleHandle;
  /** Tick before which a damage hit must not wake the module early (EA `m_soonestHealFrame`). */
  private soonestHeal = 0;
  private started = false;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: AutoHealRuntimeConfig, private readonly world: World) {
    this.upgrade = {
      triggeredBy: cfg.triggeredBy,
      conflictsWith: cfg.conflictsWith,
      requiresAll: cfg.requiresAllTriggers,
      removes: cfg.removesUpgrades,
      executed: false,
      apply: (c: Ctx): void => c.world.wake(c.self, this), // EA upgradeImplementation: setWakeFrame(UPDATE_SLEEP_NONE)
      reset: (): void => {
        this.soonestHeal = 0; // EA undoUpgrade
      },
    };
    // EA constructor: `giveSelfUpgrade()` when the module starts active
    if (cfg.initiallyActive) this.upgrade.executed = true;
  }

  /** EA `onDamage`: a hit re-arms the start delay (self-heal only); with no start delay it only wakes a module that is ready. */
  onDamage(ctx: Ctx, _info: DamageInfo): void {
    if (!this.upgrade.executed || this.cfg.radius !== 0) return;
    if (this.cfg.startHealingDelayTicks > 0) setWake(ctx.world, ctx.self, this, this.cfg.startHealingDelayTicks);
    else if (ctx.tick > this.soonestHeal) ctx.world.wake(ctx.self, this);
  }

  update(ctx: UpdateContext): Sleep {
    const { world } = ctx;
    if (!this.started) {
      // EA constructor: an active module starts at a random phase in [1, healingDelay] so modules do not all pulse on one frame
      this.started = true;
      if (!this.cfg.initiallyActive) return SLEEP_FOREVER;
      return world.rng.int(1, Math.max(1, this.cfg.healingDelayTicks));
    }
    const self = this.obj;
    if (!this.upgrade.executed || effectivelyDead(self)) return SLEEP_FOREVER;
    const cfg = this.cfg;
    // A silenced heal field (around a unit, or over the whole player) gives nothing; it looks again after one period. Self-only healing is not a field and is not silenced.
    if ((cfg.radius > 0 || cfg.affectsWholePlayer) && hasStatus(self.status, 'silenced')) return Math.max(1, cfg.healingDelayTicks);

    if (cfg.affectsWholePlayer) {
      const targets: SimObject[] = [];
      for (const o of world.objects()) {
        if (o.owner !== self.owner || effectivelyDead(o)) continue;
        if (cfg.skipSelfForHealing && o === self) continue;
        if (!kindsAllow(o, cfg.requiredKindOf, cfg.forbiddenKindOf)) continue;
        const b = bodyOf(o);
        if (b === undefined || b.health >= b.maxHealth) continue;
        targets.push(o);
      }
      for (const o of targets) this.pulse(o);
      return cfg.healingDelayTicks;
    }

    if (cfg.radius === 0) {
      const body = bodyOf(self);
      if (body !== undefined && body.health < body.maxHealth) {
        this.pulse(self);
        return cfg.healingDelayTicks;
      }
      return SLEEP_FOREVER; // full health: asleep until damaged again
    }

    for (const o of world.services.partition.inRange(self.pos, cfg.radius, 'center2d')) {
      if (world.relationship(self.owner, o.owner) !== 'allies' || effectivelyDead(o)) continue;
      const b = bodyOf(o);
      if (b === undefined || b.health >= b.maxHealth) continue;
      if (!kindsAllow(o, cfg.requiredKindOf, cfg.forbiddenKindOf)) continue;
      if (cfg.skipSelfForHealing && o === self) continue;
      this.pulse(o);
    }
    return cfg.singleBurst ? SLEEP_FOREVER : cfg.healingDelayTicks;
  }

  /** EA `pulseHealObject`: plain healing for self, sole-benefactor healing for the radius modes. */
  private pulse(target: SimObject): void {
    const body = bodyOf(target);
    if (body === undefined) return;
    if (this.cfg.radius === 0) {
      body.attemptDamage(makeDamageInfo({ source: this.obj.id, sourcePlayer: this.obj.owner, damageType: DAMAGE_HEALING, amount: this.cfg.healingAmount }));
    } else {
      body.healFromSoleBenefactor(this.cfg.healingAmount, this.obj, this.cfg.healingDelayTicks);
    }
    this.soonestHeal = this.world.tick + this.cfg.healingDelayTicks;
  }

  writeHash(h: HashWriter): void {
    h.bool(this.upgrade.executed);
    h.bool(this.started);
    h.f64(this.soonestHeal);
  }
}

export const autoHealFactory: ComponentFactory = {
  type: 'autoHeal',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx): Component {
    return new AutoHeal(moduleKey(obj, ctx, 'autoHeal'), obj, config as AutoHealRuntimeConfig, ctx.world);
  },
};

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(AutoHeal);
