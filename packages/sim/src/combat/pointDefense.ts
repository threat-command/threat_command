// Owner: WP-C (Milestone 6b). `pointDefenseLaser` (EA `PointDefenseLaserUpdate`, PointDefenseLaserUpdate.cpp:79-369): a short-range, fast-firing laser that shoots incoming projectiles of listed kinds
// (and, as a secondary choice, other kinds, the Paladin's infantry). It scans a large radius every `ScanRate` ticks, remembers the best target and fires at it when it is within the weapon's range.
// Spec: docs/components/point-defense.md. Deviations: the laser beam is skin (the shot is the instant radius damage of the weapon, with a `weaponFired` event for the client);
// EA's velocity prediction recomputes the same distance, so it has no effect and is not ported (the config field is read and kept).

import type { PointDefenseLaserConfig } from '@threat-command/packs/sim';
import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, WeaponDef, WeaponSlot, World } from '../contracts';
import { hasStatus } from '../core/status';
import { neutralBonus } from './bonuses';
import { dealWeaponDamage } from './radiusDamage';
import type { CombatService } from './runtime';
import { moduleKey, weaponsOf } from './slots';
import type { LaunchableProjectile } from './slots';
import { persistClasses } from '../persist/registry';

/** The config after `convertUnits`. */
export type PointDefenseRuntimeConfig = Omit<PointDefenseLaserConfig, 'scanRateMs'> & { scanRateTicks: number };

const dead = (o: SimObject): boolean => hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');
const airborne = (o: SimObject): boolean => o.layer === 'air' || hasStatus(o.status, 'airborneTarget');

class PointDefenseLaser implements Component {
  readonly type: string = 'pointDefenseLaser';
  private best: ObjectId = 0;
  private nextScan = 0;
  private nextShot = 0;
  private inRange = false;

  constructor(readonly key: string, protected readonly obj: SimObject, protected readonly cfg: PointDefenseRuntimeConfig, protected readonly world: World) {}

  /** Hook for a laser with a narrower beat: may `other`, an enemy of the right kind in scan range, be shot at? The Zero Hour laser takes all of them. */
  protected mayShoot(_other: SimObject): boolean {
    return true;
  }

  /** Hook for a laser whose shot costs something: called just before a shot at a live target; false means no shot (and the tracked target is dropped). The Zero Hour laser shoots for free. */
  protected beforeShot(): boolean {
    return true;
  }

  private weapon(): WeaponDef | undefined {
    return this.cfg.weapon === null ? undefined : (this.world.services.combat as CombatService).runtime.data.weapon(this.cfg.weapon);
  }

  /** EA `update` (:123). */
  update(ctx: UpdateContext): Sleep {
    if (dead(this.obj)) return SLEEP_FOREVER; // "No more laser fo you."
    if (hasStatus(this.obj.status, 'underConstruction')) return SLEEP_FOREVER; // a building still going up has no laser yet; `onBuildComplete` wakes it
    const weapon = this.weapon();
    if (weapon === undefined) return SLEEP_FOREVER;
    if (this.nextScan > 0) {
      this.nextScan--;
      this.fireWhenReady(weapon);
      return this.sleepFor(ctx);
    }
    this.nextScan = this.cfg.scanRateTicks;
    if (this.scanClosestTarget(weapon) !== null) this.fireWhenReady(weapon); // "1 frame can make a big difference so fire ASAP!"
    return this.sleepFor(ctx);
  }

  onBuildComplete(_ctx: Ctx): void {
    this.world.wake(this.obj, this);
  }

  /** With nothing tracked the module has nothing to do until its next scan, so it sleeps until then (its reload countdown is brought forward by the sleep). */
  private sleepFor(_ctx: UpdateContext): Sleep {
    if (this.best !== 0) return 1;
    const sleep = Math.max(1, this.nextScan);
    if (sleep > 1) {
      this.nextShot = Math.max(0, this.nextShot - (sleep - 1));
      this.nextScan -= sleep - 1;
    }
    return sleep;
  }

  /** EA `fireWhenReady` (:158). */
  private fireWhenReady(weapon: WeaponDef): void {
    const { world, obj, cfg } = this;
    let target: SimObject | undefined = this.best === 0 ? undefined : world.get(this.best);
    if (target !== undefined) {
      const dx = target.pos.x - obj.pos.x;
      const dy = target.pos.y - obj.pos.y;
      if (Math.sqrt(dx * dx + dy * dy) < weapon.range) {
        this.inRange = true; // "We are currently in range!"
      } else if (this.inRange) {
        // "We were in range last frame, but the target has moved out of firing range, so re-evaluate by forcing a new scan."
        this.nextScan = world.rng.int(0, 3);
        this.best = 0;
        if (this.nextScan === 0) {
          this.scanClosestTarget(weapon);
          this.nextScan = cfg.scanRateTicks;
          target = undefined; // not shot at: it might be out of range
        }
      } else {
        this.inRange = false;
      }
    }
    if (this.nextShot > 0) {
      this.nextShot--; // "We can't fire this frame."
      return;
    }
    if (target !== undefined && this.inRange) {
      if (!dead(target)) {
        if (!this.beforeShot()) {
          this.best = 0; // nothing to pay with: stop tracking, the next scan decides again
          this.inRange = false;
          return;
        }
        world.emit({ type: 'weaponFired', source: obj.id, slot: 'tertiary', weapon: weapon.id, barrel: 0, target: { kind: 'object', id: target.id } });
        dealWeaponDamage(world, { weapon, bonus: neutralBonus(), sourceId: obj.id, sourcePlayer: obj.owner, victimId: target.id, pos: { x: target.pos.x, y: target.pos.y, z: target.pos.z }, selfIds: [obj.id] });
        // "And now that we have shot, set our internal reload timer."
        this.nextShot = weapon.delayMinTicks === weapon.delayMaxTicks ? weapon.delayMinTicks : world.rng.int(weapon.delayMinTicks, weapon.delayMaxTicks);
      }
      if (dead(target)) {
        this.nextScan = world.rng.int(0, 3);
        this.best = 0;
        if (this.nextScan === 0) {
          this.scanClosestTarget(weapon);
          this.nextScan = cfg.scanRateTicks;
        }
      }
    }
  }

  /** EA `scanClosestTarget` (:241): the closest primary-type enemy in range, else the closest secondary, else the closest primary out of range, else the closest secondary out of range. */
  private scanClosestTarget(weapon: WeaponDef): SimObject | null {
    const { world, obj, cfg } = this;
    const inRange: (SimObject | null)[] = [null, null];
    const inRangeD = [0, 0];
    const outRange: (SimObject | null)[] = [null, null];
    const outRangeD = [0, 0];
    for (const other of world.services.partition.inRange(obj.pos, cfg.scanRange, 'center2d')) {
      if (other === obj || dead(other)) continue;
      const kinds = other.template.kinds;
      const index = cfg.primaryTargetTypes.some((k) => kinds.includes(k)) ? 0 : cfg.secondaryTargetTypes.some((k) => kinds.includes(k)) ? 1 : -1;
      if (index < 0) continue; // "Not a valid target."
      // "Borrow the check for being an AA only laser to stop from shooting planes on airports."
      if (!airborne(other) && !weapon.targets.includes('ground')) continue;
      if (world.relationship(obj.owner, other.owner) !== 'enemies') continue; // "Don't kill our friends!"
      if (!this.mayShoot(other)) continue;
      if (hasStatus(other.status, 'stealthed') && !hasStatus(other.status, 'detected') && !hasStatus(other.status, 'disguised')) continue; // "We can't see it."
      const dx = other.pos.x - obj.pos.x;
      const dy = other.pos.y - obj.pos.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d <= weapon.range) {
        if (inRange[index] === null || d < (inRangeD[index] as number)) {
          inRange[index] = other;
          inRangeD[index] = d;
        }
      } else if (inRange[index] === null && (outRange[index] === null || d < (outRangeD[index] as number))) {
        outRange[index] = other;
        outRangeD[index] = d;
      }
    }
    const pick = inRange[0] ?? inRange[1];
    if (pick !== null && pick !== undefined) {
      this.best = pick.id;
      this.inRange = true;
      return pick;
    }
    const far = outRange[0] ?? outRange[1];
    if (far !== null && far !== undefined) {
      this.best = far.id;
      this.inRange = false;
      return far;
    }
    this.best = 0;
    this.inRange = false;
    return null;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.best);
    h.i32(this.nextScan);
    h.i32(this.nextShot);
    h.bool(this.inRange);
  }
}

export const pointDefenseFactory: ComponentFactory = {
  type: 'pointDefenseLaser',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new PointDefenseLaser(moduleKey(obj, ctx, 'pointDefenseLaser'), obj, config as PointDefenseRuntimeConfig, ctx.world);
  },
};

export const pointDefenseFactories: readonly ComponentFactory[] = [pointDefenseFactory];

/**
 * 2050 `escortLaser` (the Argent Vigil, docs/components/escort-laser.md): the same laser, guarding its neighbours instead of itself. It shoots down only a shot aimed at ANOTHER friendly
 * unit that stands within `scanRange`; a shot aimed at the Vigil, at the ground, or at an enemy's own unit is left alone, so the enemy's answer is to shoot the Vigil first.
 */
class EscortLaser extends PointDefenseLaser {
  override readonly type: string = 'escortLaser';

  protected override mayShoot(other: SimObject): boolean {
    const victimId = (other.slots.projectile as LaunchableProjectile | undefined)?.intendedVictim;
    if (victimId === undefined || victimId === null || victimId === this.obj.id) return false;
    const victim = this.world.get(victimId);
    if (victim === undefined || dead(victim)) return false;
    if (victim.owner !== this.obj.owner && this.world.relationship(this.obj.owner, victim.owner) !== 'allies') return false;
    const dx = victim.pos.x - this.obj.pos.x;
    const dy = victim.pos.y - this.obj.pos.y;
    return Math.sqrt(dx * dx + dy * dy) <= this.cfg.scanRange;
  }
}

export const escortLaserFactory: ComponentFactory = {
  type: 'escortLaser',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new EscortLaser(moduleKey(obj, ctx, 'escortLaser'), obj, config as PointDefenseRuntimeConfig, ctx.world);
  },
};

export const escortLaserFactories: readonly ComponentFactory[] = [escortLaserFactory];

/** The config of `interceptorDefense` after `convertUnits`: the laser's, plus the weapon slot whose clip pays for each shot. */
export type InterceptorRuntimeConfig = PointDefenseRuntimeConfig & { slot: WeaponSlot };

/**
 * 2050 `interceptorDefense` (the Argent Interceptor, docs/components/interceptor-defense.md): point defence paid for with the building's own missiles. It shoots down an enemy projectile of a
 * listed kind aimed at the Interceptor itself or at a friendly unit or building within `scanRange`, and every such shot spends one round of its `slot` clip, the round its missiles would fire.
 * With no round to spend (an empty clip, or one being reloaded) it takes no shot; a disabled or unpowered Interceptor takes none either (the module does not run).
 */
class InterceptorDefense extends PointDefenseLaser {
  override readonly type: string = 'interceptorDefense';

  protected override mayShoot(other: SimObject): boolean {
    if (!this.canPay()) return false;
    return this.guards(other);
  }

  /** Whether a shot can be paid for now: a round of the `slot` clip is ready. */
  protected canPay(): boolean {
    return (weaponsOf(this.obj)?.roundsReady((this.cfg as InterceptorRuntimeConfig).slot) ?? 0) > 0;
  }

  /** The guard rule: is `other`, a projectile, aimed at the carrier or at a live friend within `scanRange` of it? */
  protected guards(other: SimObject): boolean {
    const victimId = (other.slots.projectile as LaunchableProjectile | undefined)?.intendedVictim;
    if (victimId === undefined || victimId === null) return false;
    if (victimId === this.obj.id) return true;
    const victim = this.world.get(victimId);
    if (victim === undefined || dead(victim)) return false;
    if (victim.owner !== this.obj.owner && this.world.relationship(this.obj.owner, victim.owner) !== 'allies') return false;
    const dx = victim.pos.x - this.obj.pos.x;
    const dy = victim.pos.y - this.obj.pos.y;
    return Math.sqrt(dx * dx + dy * dy) <= this.cfg.scanRange;
  }

  protected override beforeShot(): boolean {
    return weaponsOf(this.obj)?.spendRound((this.cfg as InterceptorRuntimeConfig).slot) === true;
  }
}

export const interceptorDefenseFactory: ComponentFactory = {
  type: 'interceptorDefense',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new InterceptorDefense(moduleKey(obj, ctx, 'interceptorDefense'), obj, config as InterceptorRuntimeConfig, ctx.world);
  },
};

export const interceptorDefenseFactories: readonly ComponentFactory[] = [interceptorDefenseFactory];

/** The config of `aaPointDefense` after `convertUnits`: the Interceptor's, with `slot` null for a free shot, plus the radius that no enemy aircraft may be inside. */
export type AaPointDefenseRuntimeConfig = PointDefenseRuntimeConfig & { slot: WeaponSlot | null; clearRange: number };

/** Projectile kinds are never counted as aircraft near a unit, whatever else a missile object is flagged as. */
const PROJECTILE_KINDS = ['smallMissile', 'ballisticMissile', 'artilleryShell', 'projectile'];

/**
 * 2050 `aaPointDefense` (the Argent Lumen and the Null Directive Packet, docs/components/aa-point-defense.md): the second job of an anti-air unit. It is the Interceptor's guard rule (a shell, rocket
 * or missile aimed at the carrier or at a friend within `scanRange`) with a narrower beat: it only works while no enemy aircraft is within `clearRange` of the carrier, so an anti-air unit with an
 * aircraft to shoot at is the anti-air unit it always was. A `slot` pays for each shot with a round of that weapon's clip (the Packet's one rocket, which then reloads); a null `slot` shoots for free
 * (the Lumen's lasers have no clip). A drone is not an aircraft: it does not switch the defence off (and the unit's own weapon already engages it, as an airborne vehicle).
 */
class AaPointDefense extends InterceptorDefense {
  override readonly type: string = 'aaPointDefense';

  /** No enemy aircraft that the carrier can see is within `clearRange` (it holds no state: a scan asks it of each projectile, and the answer is the world's as it stands). */
  private skyClear(): boolean {
    const { obj, world } = this;
    const reach = (this.cfg as AaPointDefenseRuntimeConfig).clearRange;
    for (const other of world.services.partition.inRange(obj.pos, reach, 'center2d')) {
      if (other === obj || dead(other) || !airborne(other)) continue;
      const kinds = other.template.kinds;
      if (!kinds.includes('aircraft') || kinds.includes('unattackable') || PROJECTILE_KINDS.some((k) => kinds.includes(k))) continue; // an unattackable aircraft (the Nanite Cloud swarm) is none the weapon can fire at: not near
      if (world.relationship(obj.owner, other.owner) !== 'enemies') continue;
      if (hasStatus(other.status, 'stealthed') && !hasStatus(other.status, 'detected') && !hasStatus(other.status, 'disguised')) continue; // unseen: not "near"
      const dx = other.pos.x - obj.pos.x;
      const dy = other.pos.y - obj.pos.y;
      if (Math.sqrt(dx * dx + dy * dy) <= reach) return false;
    }
    return true;
  }

  protected override canPay(): boolean {
    if (!this.skyClear()) return false;
    const slot = (this.cfg as AaPointDefenseRuntimeConfig).slot;
    return slot === null || super.canPay();
  }

  protected override beforeShot(): boolean {
    if (!this.skyClear()) return false; // an aircraft came near since the target was picked: the weapon is for it
    const slot = (this.cfg as AaPointDefenseRuntimeConfig).slot;
    return slot === null || super.beforeShot();
  }
}

export const aaPointDefenseFactory: ComponentFactory = {
  type: 'aaPointDefense',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new AaPointDefense(moduleKey(obj, ctx, 'aaPointDefense'), obj, config as unknown as AaPointDefenseRuntimeConfig, ctx.world);
  },
};

export const aaPointDefenseFactories: readonly ComponentFactory[] = [aaPointDefenseFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(PointDefenseLaser, EscortLaser, InterceptorDefense, AaPointDefense);
