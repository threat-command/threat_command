// Owner: WP-C (Milestone 6). fireWeapon.periodic (EA `FireWeaponUpdate`, FireWeaponUpdate.cpp:62-110; docs/components/fire-field.md): the module of a
// fire / poison / radiation field object. After `initialDelay` it force-fires its weapon at its own position every time the weapon is ready,
// i.e. once per weapon delay, for as long as the object lives (the field's `lifetime` component ends it).

import type { FireWeaponPeriodicConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, WeaponDef, World } from '../contracts';
import { computeBonus } from '../combat/bonuses';
import type { WeaponBonus } from '../combat/data';
import { dealWeaponDamage } from '../combat/radiusDamage';
import { runFireOcl } from '../combat/detonation';
import { moduleKey, weaponsOf } from '../combat/slots';
import { Weapon } from '../combat/weapon';
import type { CombatService } from '../combat/runtime';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';

/**
 * An optional hook on a field object's other components (2050 `kilnFire`, combat/kilnFire.ts): asked on each pulse, `pulseBonus` may change the pulse's bonus before the damage is dealt (a Kiln
 * field's radius) and `pulseDone` runs after it. No Zero Hour object carries a component that has these, so its pulses are unchanged.
 */
export interface FirePulseHook {
  pulseBonus(bonus: WeaponBonus): void;
  pulseDone(weapon: WeaponDef, bonus: WeaponBonus): void;
}

/** True for a component that hooks the pulses of its object's periodic field. */
export function isFirePulseHook(c: Component): c is Component & FirePulseHook {
  return typeof (c as Partial<FirePulseHook>).pulseBonus === 'function';
}

/** The config after `convertUnits`: the two delays are ticks. */
export type FireWeaponPeriodicRuntimeConfig = Omit<FireWeaponPeriodicConfig, 'initialDelayMs' | 'exclusiveWeaponDelayMs'> & {
  initialDelayTicks: number;
  exclusiveWeaponDelayTicks: number;
};

export class FireWeaponPeriodic implements Component {
  readonly type = 'fireWeapon.periodic';
  private readonly weapon: Weapon | null;
  private readonly initialDelayEnd: number;
  /** The other weapons' shot count last seen, and the tick it last grew (EA `getLastShotFiredFrame`, for `exclusiveWeaponDelay`). */
  private seenShots = 0;
  private lastShotTick = -1;
  private shots = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: FireWeaponPeriodicRuntimeConfig, private readonly world: World) {
    const rt = (world.services.combat as CombatService).runtime;
    const def = rt.data.weapon(cfg.weapon);
    this.weapon = def === undefined ? null : new Weapon('primary', def);
    // EA `loadAmmoNow`: a full clip, ready at once
    this.weapon?.reload(world.tick, computeBonus(rt.data.globalBonuses, def!, new Set()), true);
    this.initialDelayEnd = world.tick + cfg.initialDelayTicks;
  }

  update(ctx: UpdateContext): Sleep {
    const now = ctx.tick;
    const others = weaponsOf(this.obj)?.shotsFired ?? 0;
    if (others !== this.seenShots) {
      this.seenShots = others;
      this.lastShotTick = now;
    }
    if (now < this.initialDelayEnd) return 1;
    if (this.okayToFire(now)) this.fire(now);
    return 1;
  }

  /** EA `isOkayToFire`: weapon ready, object complete, and the exclusive delay since the object's own last shot has passed. */
  private okayToFire(now: number): boolean {
    const w = this.weapon;
    if (w === null || w.status(now) !== 'ready') return false;
    if (hasStatus(this.obj.status, 'underConstruction')) return false; // no hitting with a 0% building
    if (this.cfg.exclusiveWeaponDelayTicks > 0 && this.lastShotTick >= 0 && now < this.lastShotTick + this.cfg.exclusiveWeaponDelayTicks) return false;
    return true;
  }

  /** EA `forceFireWeapon(obj, obj->getPosition())`: damage where the object stands, bonuses from the object's own conditions. */
  private fire(now: number): void {
    const w = this.weapon as Weapon;
    const rt = (this.world.services.combat as CombatService).runtime;
    const conditions = new Set(weaponsOf(this.obj)?.bonusConditions() ?? []);
    const bonus = computeBonus(rt.data.globalBonuses, w.def, conditions);
    const o = this.obj;
    for (const c of o.components) if (isFirePulseHook(c)) c.pulseBonus(bonus);
    dealWeaponDamage(this.world, {
      weapon: w.def, bonus, sourceId: o.id, sourcePlayer: o.owner, victimId: null, pos: { x: o.pos.x, y: o.pos.y, z: o.pos.z }, selfIds: [o.id],
    });
    for (const c of o.components) if (isFirePulseHook(c)) c.pulseDone(w.def, bonus);
    runFireOcl(this.world, w.def, o);
    w.afterShot(now, bonus, this.world.rng, 1);
    this.shots++;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.shots);
    h.f64(this.weapon?.whenCanFireAgain ?? 0);
    h.i32(this.weapon?.ammo ?? 0);
    h.i32(this.seenShots);
    h.f64(this.lastShotTick);
  }
}

export const fireWeaponPeriodicFactory: ComponentFactory = {
  type: 'fireWeapon.periodic',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new FireWeaponPeriodic(moduleKey(obj, ctx, 'fireWeapon.periodic'), obj, config as FireWeaponPeriodicRuntimeConfig, ctx.world);
  },
};

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(FireWeaponPeriodic);
