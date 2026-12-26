// Owner: WP-B (GLA milestone). `body.undead` (EA `UndeadBody`, UndeadBody.cpp, 187 LOC): the Battle Bus's body, an `ActiveBody` with a second life. The first hit that would kill it (its RAW amount,
// before armour, reaches the current health) is cut to leave 1 HP, is taken, and then the body starts its second life: max health becomes `SecondLifeMaxHealth` and is filled, the `SECOND_LIFE` armour
// flag is set (the structure armour set), and one of the object's slow-death modules that can handle the hit is chosen by weight and told to begin (EA `beginSlowDeath` from a non-`onDie` caller, which
// `slowDeath.battleBus` reads as "the undeath phase"). Unresistable damage (a kill, a sale) skips the second life; so does a hit that is not health damage (kill pilot, subdual, status, healing).
// The second lethal hit is an ordinary death. Spec: docs/components/undead-body.md.

import type { BodyUndeadConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, DamageInfo, HashWriter, SimObject, World } from '../contracts';
import { Body } from './body';
import type { BodyConfig } from './body';
import { DAMAGE_HEALING, DAMAGE_UNRESISTABLE, isNonHealthDamage } from './damage';
import type { CombatRuntime } from './runtime';
import { friendlyFireBlocked } from './friendlyFire';
import { moduleKey } from './slots';
import { persistClasses } from '../persist/registry';

/** A slow-death module that can take the second life's "undeath" (EA `SlowDeathBehaviorInterface`): `slowDeath.battleBus`. */
export interface UndeathModule {
  /** EA `isDieApplicable(damageInfo)`. */
  undeathApplicable(info: DamageInfo): boolean;
  /** EA `getProbabilityModifier`. */
  undeathWeight(): number;
  /** EA `beginSlowDeath(damageInfo)` from a caller that is not `onDie`. */
  beginUndeath(info: DamageInfo): void;
}

export const isUndeathModule = (c: Component): c is Component & UndeathModule => typeof (c as Partial<UndeathModule>).beginUndeath === 'function';

export type UndeadBodyConfig = BodyConfig & Pick<BodyUndeadConfig, 'secondLifeMaxHealth'>;

export class UndeadBody extends Body {
  private secondLife = false;

  constructor(type: string, key: string, obj: SimObject, cfg: UndeadBodyConfig, rt: CombatRuntime, world: World) {
    super(type, key, 'active', obj, cfg, rt, world);
  }

  /** True once the first life is over (the scenario and the client read it). */
  inSecondLife(): boolean {
    return this.secondLife;
  }

  override attemptDamage(info: DamageInfo): void {
    if (friendlyFireBlocked(this.world_, this.obj, info)) return; // a refused hit must not start the second life
    // "If we are on our first life, see if this damage will kill us. If it will, bind it to one hitpoint remaining, then go ahead and take it."
    let start = false;
    if (info.damageType !== DAMAGE_UNRESISTABLE && !this.secondLife && info.amount >= this.health && this.health > 0
      && !isNonHealthDamage(info.damageType) && info.damageType !== DAMAGE_HEALING && info.damageType !== 'disarm') {
      info.amount = Math.min(info.amount, this.health - 1);
      start = true;
    }
    super.attemptDamage(info);
    // "After we take it (which allows for damaging special effects), we will do our modifications to the body module"
    if (start) this.startSecondLife(info);
  }

  private startSecondLife(info: DamageInfo): void {
    const max = (this.cfg as UndeadBodyConfig).secondLifeMaxHealth;
    this.secondLife = true; // "Flag module as no longer intercepting damage"
    this.setMaxHealth(max, 'sameCurrent');
    this.changeHealth(max - this.health); // FULLY_HEAL
    this.setArmorCondition('secondLife', true);
    // Fire the slow death module: a weighted pick among those that can take this hit (`GameLogicRandomValue(1, total)`)
    const mods = this.obj.components.filter(isUndeathModule).filter((m) => m.undeathApplicable(info));
    let total = 0;
    for (const m of mods) total += m.undeathWeight();
    if (total <= 0) return;
    let roll = this.world_.rng.int(1, total);
    for (const m of mods) {
      roll -= m.undeathWeight();
      if (roll <= 0) {
        m.beginUndeath(info);
        return;
      }
    }
  }

  override writeHash(h: HashWriter): void {
    super.writeHash(h);
    h.bool(this.secondLife);
  }
}

const undeadFactory: ComponentFactory = {
  type: 'body.undead',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const rt = (ctx.world.services.combat as unknown as { runtime: CombatRuntime }).runtime;
    rt.bind(ctx.world);
    const body = new UndeadBody('body.undead', moduleKey(obj, ctx, 'body.undead'), obj, config as UndeadBodyConfig, rt, ctx.world);
    obj.slots.body = body;
    return body;
  },
};

export const undeadBodyFactories: readonly ComponentFactory[] = [undeadFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(UndeadBody);
