// Owner: 2050 (Kiln generals, docs/plans/2050-generals-kiln-build.md K3). `kilnFire`: marks a Kiln fire-field object (a helper that runs Zero Hour's `fireWeapon.periodic`, fire/periodic.ts).
//
// Three per-player factors of the field's owner act on it, each read by name (`playerFactorNamed`, so a factor no upgrade names changes nothing):
//   * duration (`fire.duration`): once, on the field's first update (after its creation list has set its lifetime), the life that remains is multiplied by the factor.
//   * radius (`fire.radius`): each pulse's radius bonus is multiplied by the factor, through the periodic field's `FirePulseHook`.
//   * friendly heat (`fire.friendlyHeat`): after each pulse every heat object of the field's owner within the pulse's radius is fed the pulse's damage times the factor (heat.ts `feed`). The weapon
//     hits enemies only, so Kiln units in their own fire heat up and take no damage. A factor of 0 or none named adds nothing.
// A duration or radius factor that is not above 0 is ignored. No random draw; objects are visited in ascending id order. State: whether the duration was applied (hashed and saved).

import type { KilnFireConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, WeaponDef, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus } from '../core/status';
import type { FirePulseHook } from '../fire/periodic';
import { persistClasses } from '../persist/registry';
import { playerFactorNamed } from '../player/factors';
import type { WeaponBonus } from './data';
import { heatOf } from './heat';
import { isLifetimeOverride } from './lifetime';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');

export class KilnFire implements Component, FirePulseHook {
  readonly type = 'kilnFire';
  private applied = false;
  private readonly createdTick: number;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: KilnFireConfig, private readonly world: World) {
    this.createdTick = world.tick;
  }

  /** A factor that grows or shrinks a size: the named value when it is above 0, else 1. */
  private scale(name: string | undefined, fallback: string): number {
    const v = playerFactorNamed(this.world, this.obj.owner, name ?? fallback);
    return v !== undefined && v > 0 ? v : 1;
  }

  update(_ctx: UpdateContext): Sleep {
    if (this.applied) return SLEEP_FOREVER;
    this.applied = true;
    const f = this.scale(this.cfg.durationFactor, 'fire.duration');
    if (f === 1) return SLEEP_FOREVER;
    for (const c of this.obj.components) {
      if (!isLifetimeOverride(c)) continue;
      // the whole life scales, counted from the field's creation: what has passed already (the field wakes a tick or two after it is made) comes off the new life
      const elapsed = this.world.tick - this.createdTick;
      const ticks = Math.max(1, Math.round((c.remainingTicks(this.world) + elapsed) * f) - elapsed);
      c.setLifetimeRange(this.world, ticks, ticks);
    }
    return SLEEP_FOREVER;
  }

  pulseBonus(bonus: WeaponBonus): void {
    bonus.radius *= this.scale(this.cfg.radiusFactor, 'fire.radius');
  }

  pulseDone(weapon: WeaponDef, bonus: WeaponBonus): void {
    const heat = playerFactorNamed(this.world, this.obj.owner, this.cfg.friendlyHeatFactor ?? 'fire.friendlyHeat');
    if (heat === undefined || !(heat > 0)) return;
    const radius = Math.max(weapon.primaryRadius, weapon.secondaryRadius) * bonus.radius;
    const amount = weapon.primaryDamage * bonus.damage * heat;
    if (!(radius > 0) || !(amount > 0)) return;
    const near = this.world.services.partition.inRange(this.obj.pos, radius, 'boundingSphere3d');
    const owned = near.filter((o) => o.owner === this.obj.owner && o.id !== this.obj.id && !gone(o)).sort((a, b) => a.id - b.id);
    for (const o of owned) heatOf(o)?.feed(amount);
  }

  writeHash(h: HashWriter): void {
    h.bool(this.applied);
    h.u32(this.createdTick);
  }
}

export const kilnFireFactory: ComponentFactory = {
  type: 'kilnFire',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new KilnFire(moduleKey(obj, ctx, 'kilnFire'), obj, config as KilnFireConfig, ctx.world);
  },
};

export const kilnFireFactories: readonly ComponentFactory[] = [kilnFireFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts).
persistClasses(KilnFire);
