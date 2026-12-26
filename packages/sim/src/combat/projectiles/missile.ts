// Owner: WP-C. Missiles: launch, ignition, homing, proximity lock, fuel, detonation (EA MissileAIUpdate.cpp:
// `update` 652, `doAttackState` 501, `doKillState` 581, `detonate` 388). Component type `ai.missile`.
// Milestone 6b phase 0 (decision M6b-D6): a missile whose template has a `physics` component and a `thrust` locomotor is flown THROUGH that locomotor, as EA does:
//  - launch: a motive force of mass x initialVelocity along the launch direction (the horizontal bearing to the target, `Z += 2 * zFactor`, zFactor = rise / run). Until
//    ignition the locomotor is not driven at all (EA caps its acceleration and turn rate at 0, which is the same thing), so the missile coasts under gravity;
//  - ignition: the locomotor takes over (its speed cap is the weapon's speed under `UseWeaponSpeed`); ATTACK_NOTURN holds the turn rate at 0 for
//    `DistanceToTravelBeforeTurning`, then ATTACK steers with `moveTowardsPositionThrust` at the target's current position. A locomotor with a preferred height cruises there
//    until the missile is within `DistanceToTargetBeforeDiving` of the target, then aims at the target's own height (`preciseZ`, EA `setUsePreciseZPos`);
//  - out of fuel: the locomotor is no longer driven and gravity takes the missile down (`coast`);
//  - KILL: still the locomotor, aimed at the target's own height; the missile detonates once it is within one tick's travel of the target, or has just passed its closest
//    approach.
// A missile without that template (the synthetic fixtures that predate the thrust port) keeps the kinematic flight below. Differences from EA, both in the spec: the barrel
// pitch of the launcher is not modelled (the launch direction is the bearing to the target, raised by the `zFactor` term), and KILL does not set the `braking` status.
// Spec: docs/components/missile.md

import type { Component, ComponentFactory, Ctx, DamageState, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, Vec3, WeaponDef, World } from '../../contracts';
import { SLEEP_FOREVER } from '../../contracts';
import { computeBonus } from '../bonuses';
import { centerOf, distance3d, groundHeight } from '../geom';
import { dealWeaponDamage } from '../radiusDamage';
import { emitWeaponDetonated, runDetonationOcl } from '../detonation';
import type { CombatRuntime } from '../runtime';
import { moduleKey } from '../slots';
import type { LaunchableProjectile, ProjectileLaunch } from '../slots';
import { atan2, cos, sin } from '../../math/dmath';
import { countermeasuresOf } from '../countermeasures';
import { judgeCollision, stopColliding } from '../projectileCollide';
import type { GarrisonHitKill } from '../projectileCollide';
import { Locomotor, locomotorFromContent } from '../../move/locomotor';
import type { MoveEnv } from '../../move/locomotor';
import type { PhysicsImpl } from '../../move/physics';
import type { TerrainQueries } from '../../map/terrain';
import { persistClasses } from '../../persist/registry';

export interface MissileConfig {
  /** Follow the victim object (true) or fly to the aim point (false). EA default true. */
  tryToFollowTarget?: boolean;
  fuelLifetimeTicks?: number;
  ignitionDelayTicks?: number;
  /** Speed at launch, distance per tick. */
  initialVelocityPerTick?: number;
  /** Top speed after ignition, distance per tick. Defaults to the initial velocity. */
  maxSpeedPerTick?: number;
  /** Speed gain after ignition, distance per tick squared. Default: reaches top speed at once. */
  accelerationPerTick2?: number;
  /** Steering limit, radians per tick. Default pi / 30 (180 degrees per second). */
  turnRateRadPerTick?: number;
  /** Flies straight for this long after ignition before it may turn. */
  distanceToTravelBeforeTurning?: number;
  /** Within this 2D distance of the target the missile locks on and flies straight in. EA default 75. */
  distanceToTargetForLock?: number;
  /**
   * Thrust flight: a locomotor with a preferred height cruises there until the missile is within this 2D distance of the target, then dives at the target's own height (EA
   * `setUsePreciseZPos`). 0 = never dives before the lock (the KILL state always aims at the target's height).
   */
  distanceToTargetBeforeDiving?: number;
  detonateOnNoFuel?: boolean;
  /** Use the firing weapon's projectile speed as top speed. */
  useWeaponSpeed?: boolean;
  /** Time the spent missile lingers before it is removed. EA default 3 frames. */
  killSelfDelayTicks?: number;
  /** Kill up to `count` occupants of a garrisoned building it hits, instead of exploding (EA `GarrisonHitKill*`; the Dragon's flame kills two infantry). */
  garrisonHitKill?: GarrisonHitKill;
}

type State = 'prelaunch' | 'launch' | 'attackNoTurn' | 'attack' | 'kill' | 'killSelf' | 'dead';
const STATES: readonly State[] = ['prelaunch', 'launch', 'attackNoTurn', 'attack', 'kill', 'killSelf', 'dead'];
const NO_FUEL_LIMIT = Number.POSITIVE_INFINITY;

interface Dir { x: number; y: number; z: number }

function unit(x: number, y: number, z: number): Dir {
  const l = Math.sqrt(x * x + y * y + z * z);
  return l > 0 ? { x: x / l, y: y / l, z: z / l } : { x: 1, y: 0, z: 0 };
}

/**
 * Rotates unit vector `d` toward unit vector `t` by at most `maxTurn` radians. Pure and deterministic (atan2, sin, cos).
 */
export function steer(d: Dir, t: Dir, maxTurn: number): Dir {
  const dot = d.x * t.x + d.y * t.y + d.z * t.z;
  const px = t.x - d.x * dot;
  const py = t.y - d.y * dot;
  const pz = t.z - d.z * dot;
  const plen = Math.sqrt(px * px + py * py + pz * pz);
  const angle = atan2(plen, dot);
  if (plen === 0) return dot >= 0 ? t : d; // straight ahead, or exactly behind (no unique turn direction: keep heading)
  if (angle <= maxTurn) return t;
  const c = cos(maxTurn);
  const s = sin(maxTurn);
  return unit(d.x * c + (px / plen) * s, d.y * c + (py / plen) * s, d.z * c + (pz / plen) * s);
}

class Missile implements Component, LaunchableProjectile {
  readonly type = 'ai.missile';
  launcher: ObjectId | null = null;
  weaponId = '';

  private weaponDef: WeaponDef | null = null;
  private bonusConditions: readonly string[] = [];
  private state: State = 'prelaunch';
  private stateTick = 0;
  private victim: ObjectId | null = null;
  private aimedAt: ObjectId | null = null;
  private tracking = false;
  private original: Vec3 = { x: 0, y: 0, z: 0 };
  private dir: Dir = { x: 1, y: 0, z: 0 };
  private speed = 0;
  private maxSpeed = 0;
  private armed = false;
  private fuelExpiry = NO_FUEL_LIMIT;
  private noTurnLeft = 0;
  private detonated = false;
  /** Vertical speed picked up from gravity once the fuel is gone. */
  private fall = 0;
  /** Countermeasures (EA `m_framesTillDecoyed`, `m_noDamage`): the tick the missile switches to a flare, 0 = not diverted; once switched it is harmless. */
  private decoyAt = 0;
  private decoyOwner: ObjectId = 0;
  private noDamage = false;
  /** Thrust flight (M6b-D6): the locomotor and physics driving this missile; null = the kinematic flight of a missile without a thrust locomotor. */
  private thrust: { loco: Locomotor; physics: PhysicsImpl } | null = null;
  private lastPos: Vec3 = { x: 0, y: 0, z: 0 };
  private killDist = Number.POSITIVE_INFINITY;

  private readonly tryFollow: boolean;
  private readonly fuelTicks: number;
  private readonly ignitionTicks: number;
  private readonly initialSpeed: number;
  private readonly accel: number;
  private readonly turnRate: number;
  private readonly lockDistance: number;
  private readonly killSelfTicks: number;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: MissileConfig,
    private readonly rt: CombatRuntime, private readonly world: World, private readonly thrustLoco: Locomotor | null = null) {
    this.tryFollow = cfg.tryToFollowTarget !== false;
    this.fuelTicks = cfg.fuelLifetimeTicks ?? 0;
    this.ignitionTicks = cfg.ignitionDelayTicks ?? 0;
    this.initialSpeed = cfg.initialVelocityPerTick ?? 0;
    this.accel = cfg.accelerationPerTick2 === undefined ? Number.POSITIVE_INFINITY : cfg.accelerationPerTick2;
    this.turnRate = cfg.turnRateRadPerTick ?? Math.PI / 30;
    this.lockDistance = cfg.distanceToTargetForLock ?? 75;
    this.killSelfTicks = cfg.killSelfDelayTicks ?? 3;
  }

  get weapon(): string {
    return this.weaponId;
  }

  get aimPoint(): Vec3 | null {
    return this.state === 'prelaunch' ? null : { ...this.original };
  }

  /** The object the shooter chose, scattered or not (`ProjectileLaunch.aimedAt`); not hashed, not used by the flight. */
  get intendedVictim(): ObjectId | null {
    return this.aimedAt;
  }

  launch(a: ProjectileLaunch): void {
    this.launcher = a.launcher;
    this.aimedAt = a.aimedAt ?? a.victim;
    this.weaponDef = a.weapon;
    this.weaponId = a.weapon.id;
    this.bonusConditions = a.bonusConditions;
    const top = this.cfg.useWeaponSpeed === true ? a.weapon.projectileSpeed : (this.cfg.maxSpeedPerTick ?? this.cfg.initialVelocityPerTick ?? 0);
    this.maxSpeed = Math.max(top, this.initialSpeed);
    this.speed = this.initialSpeed > 0 ? this.initialSpeed : this.maxSpeed;
    this.original = { ...a.destination };
    this.tracking = a.victim !== null && this.tryFollow;
    this.victim = this.tracking ? a.victim : null;
    this.noTurnLeft = this.cfg.distanceToTravelBeforeTurning ?? 0;
    const t = this.targetPoint();
    this.dir = unit(t.x - this.obj.pos.x, t.y - this.obj.pos.y, t.z - this.obj.pos.z);
    const physics = this.obj.slots.physics as PhysicsImpl | undefined;
    if (this.thrustLoco !== null && physics !== undefined) this.launchThrust(this.thrustLoco, physics, a, t);
    this.state = 'launch';
    this.stateTick = this.world.tick;
    this.world.wake(this.obj, this);
  }

  /**
   * EA `projectileLaunchAtObjectOrPosition`: free flight (no acceleration, no turning) from a motive force of mass x initial velocity along the launch direction. The direction
   * is the bearing to the target with `Z += 2 * zFactor` (zFactor = rise over run to the target, never below 0), normalised.
   */
  private launchThrust(loco: Locomotor, physics: PhysicsImpl, a: ProjectileLaunch, target: Vec3): void {
    this.thrust = { loco, physics };
    if (this.cfg.useWeaponSpeed === true) loco.setMaxSpeed(a.weapon.projectileSpeed);
    const p = this.obj.pos;
    const dx = target.x - p.x;
    const dy = target.y - p.y;
    const run = Math.sqrt(dx * dx + dy * dy);
    const zFactor = run > 0 ? Math.max(0, target.z - p.z) / run : 0;
    const dir = run > 0 ? unit(dx / run, dy / run, 2 * zFactor) : unit(cos(this.obj.yaw), sin(this.obj.yaw), 2 * zFactor);
    const horizontal = Math.sqrt(dir.x * dir.x + dir.y * dir.y);
    if (horizontal > 0) this.obj.yaw = atan2(dir.y, dir.x);
    loco.pitch = atan2(dir.z, horizontal);
    if (this.initialSpeed > 0) {
      const push = physics.mass * this.initialSpeed;
      physics.applyMotiveForce({ x: dir.x * push, y: dir.y * push, z: dir.z * push });
    }
    this.lastPos = { x: p.x, y: p.y, z: p.z };
  }

  /** What the locomotor needs about this missile this tick. */
  private env(physics: PhysicsImpl): MoveEnv {
    const base = this.world.services.terrain as Partial<TerrainQueries> & World['services']['terrain'];
    // a terrain service without water surfaces (the synthetic combat fixtures) has none under the missile either
    const terrain: TerrainQueries = typeof base.waterHeightAt === 'function' ? (base as TerrainQueries) : { ...base, heightAt: (x, y) => base.heightAt(x, y), normalAt: (x, y) => base.normalAt(x, y), isUnderWater: (x, y) => base.isUnderWater(x, y), waterHeightAt: () => null };
    const damage: DamageState = this.obj.slots.body?.damageState() ?? 'pristine';
    return { obj: this.obj, physics, terrain, tick: this.world.tick, gravity: this.world.gameData.gravity, damageState: damage, validTerrain: null };
  }

  /** One `moveTowardsPositionThrust` step toward `goal` at the locomotor's top speed. */
  private steerTo(goal: Vec3): void {
    const th = this.thrust as { loco: Locomotor; physics: PhysicsImpl };
    const p = this.obj.pos;
    const dist = distance3d(p, goal);
    const env = this.env(th.physics);
    th.loco.moveTowardsPosition(env, goal, dist, th.loco.maxSpeed(env.damageState), { value: false });
  }

  /** EA `setFramesTillCountermeasureDiversionOccurs`: at `atTick` this missile turns to the newest flare of `owner` and stops being able to hurt anyone. */
  divertToDecoy(_world: World, atTick: number, owner: ObjectId): void {
    this.decoyAt = atTick;
    this.decoyOwner = owner;
  }

  /** The switch itself (MissileAIUpdate.cpp:662-681): harmless from now on, and aimed at the victim's newest live flare if it has one. */
  private switchToDecoy(): void {
    this.decoyAt = 0;
    this.noDamage = true;
    const victim = this.victim === null ? undefined : this.world.get(this.victim);
    if (victim === undefined) return;
    const flare = countermeasuresOf(victim)?.flareFor(victim) ?? null;
    if (flare === null) return;
    this.victim = flare.id;
    this.tracking = true;
    this.original = centerOf(flare);
    this.world.emit({ type: 'decoyLaunched', source: this.decoyOwner, missile: this.obj.id });
  }

  private switchTo(s: State): void {
    if (this.state === s) return;
    this.state = s;
    this.stateTick = this.world.tick;
  }

  /** Where the missile is heading: the live victim's centre while tracking, else the recorded aim point. */
  private targetPoint(): Vec3 {
    if (this.tracking && this.victim !== null) {
      const v = this.world.get(this.victim);
      if (v !== undefined) return centerOf(v);
    }
    return this.original;
  }

  private distance2dToTarget(): number {
    const t = this.targetPoint();
    const dx = t.x - this.obj.pos.x;
    const dy = t.y - this.obj.pos.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  private move(): number {
    const p = this.obj.pos;
    p.x += this.dir.x * this.speed;
    p.y += this.dir.y * this.speed;
    p.z += this.dir.z * this.speed;
    if (this.dir.x !== 0 || this.dir.y !== 0) this.obj.yaw = atan2(this.dir.y, this.dir.x);
    return this.speed;
  }

  update(ctx: UpdateContext): Sleep {
    const now = ctx.tick;
    if (this.state === 'prelaunch' || this.state === 'dead') return SLEEP_FOREVER;
    if (this.decoyAt !== 0 && this.decoyAt <= now) this.switchToDecoy();
    if (this.obj.pos.z < 0) { this.world.destroy(this.obj.id); return SLEEP_FOREVER; }

    switch (this.state) {
      case 'launch':
        if (this.thrust === null) this.move(); // thrust flight: the launch push and gravity move it (physics), nothing steers it before ignition
        if (now - this.stateTick >= this.ignitionTicks) {
          this.armed = true;
          this.fuelExpiry = this.fuelTicks > 0 ? now + this.fuelTicks : NO_FUEL_LIMIT;
          this.switchTo('attackNoTurn');
        }
        break;
      case 'attackNoTurn':
      case 'attack':
        this.attackStep(now);
        break;
      case 'kill':
        this.killStep(now);
        break;
      case 'killSelf':
        if (now - this.stateTick >= this.killSelfTicks) {
          this.world.destroy(this.obj.id);
          this.switchTo('dead');
          return SLEEP_FOREVER;
        }
        break;
      default:
        break;
    }
    return 1;
  }

  private fuelLeft(now: number): boolean {
    return now < this.fuelExpiry;
  }

  private attackStep(now: number): void {
    if (!this.fuelLeft(now)) {
      if (this.cfg.detonateOnNoFuel === true) { this.detonate(); return; }
      this.coast();
      return;
    }
    if (this.thrust !== null) {
      this.thrustAttackStep(now);
      return;
    }
    this.speed = Math.min(this.maxSpeed, this.speed + this.accel);
    if (this.state === 'attack') {
      const t = this.targetPoint();
      this.dir = steer(this.dir, unit(t.x - this.obj.pos.x, t.y - this.obj.pos.y, t.z - this.obj.pos.z), this.turnRate);
    }
    const moved = this.move();
    if (this.noTurnLeft > 0) this.noTurnLeft -= moved;
    if (this.tracking && this.victim !== null && this.world.get(this.victim) === undefined) {
      this.airborneTargetGone(now);
      return;
    }
    if (this.lockDistance > 0) {
      const lock = this.tracking ? this.lockDistance : this.lockDistance * 0.5;
      if (this.distance2dToTarget() < lock) {
        this.switchTo('kill');
        return;
      }
    }
    if (this.state === 'attackNoTurn' && this.noTurnLeft <= 0) this.switchTo('attack');
  }

  /** ATTACK_NOTURN / ATTACK through the locomotor: steer at the target's current position, count the distance flown straight, lock on when close. */
  private thrustAttackStep(now: number): void {
    const th = this.thrust as { loco: Locomotor; physics: PhysicsImpl };
    th.loco.setMaxTurnRate(this.state === 'attackNoTurn' && this.noTurnLeft > 0 ? 0 : null);
    const dive = this.cfg.distanceToTargetBeforeDiving ?? 0;
    th.loco.preciseZ = dive > 0 && this.distance2dToTarget() <= dive;
    this.steerTo(this.targetPoint());
    const p = this.obj.pos;
    const moved = distance3d(p, this.lastPos);
    this.lastPos = { x: p.x, y: p.y, z: p.z };
    if (this.noTurnLeft > 0) this.noTurnLeft -= moved;
    if (this.tracking && this.victim !== null && this.world.get(this.victim) === undefined) {
      this.airborneTargetGone(now);
      return;
    }
    if (this.lockDistance > 0) {
      const lock = this.tracking ? this.lockDistance : this.lockDistance * 0.5;
      if (this.distance2dToTarget() < lock) {
        th.loco.setMaxTurnRate(null);
        th.loco.preciseZ = true; // the final approach aims at the target's own height
        this.switchTo('kill');
        return;
      }
    }
    if (this.state === 'attackNoTurn' && this.noTurnLeft <= 0) this.switchTo('attack');
  }

  /**
   * No fuel and no detonate-on-empty: the missile keeps its heading and speed, gravity pulls it down, and when it
   * reaches the ground it explodes only if it landed within 30 of its target (MissileAIUpdate.cpp:312-326), else it dies.
   * Through the locomotor, "keeps flying" is the locomotor held at no acceleration and no turning while physics (gravity, air friction) moves it.
   */
  private coast(): void {
    if (this.thrust !== null) {
      const ground = groundHeight(this.world, this.obj.pos.x, this.obj.pos.y, 0);
      if (this.obj.pos.z > ground) return;
      this.obj.pos.z = ground;
    } else {
      this.move();
      this.fall += this.world.gameData.gravity;
      this.obj.pos.z += this.fall;
      const ground = groundHeight(this.world, this.obj.pos.x, this.obj.pos.y, 0);
      if (this.obj.pos.z > ground) return;
      this.obj.pos.z = ground;
    }
    const t = this.targetPoint();
    if (distance3d(this.obj.pos, t) <= 30) this.detonate();
    else this.switchTo('killSelf');
  }

  /** Kill state: fly straight at the target; detonate on arrival (MissileAIUpdate.cpp:581). */
  private killStep(now: number): void {
    if (!this.fuelLeft(now)) {
      if (this.cfg.detonateOnNoFuel === true) this.detonate();
      else this.airborneTargetGone(now);
      return;
    }
    if (this.tracking && this.victim !== null && this.world.get(this.victim) === undefined) {
      this.airborneTargetGone(now);
      return;
    }
    const t = this.targetPoint();
    const dx = t.x - this.obj.pos.x;
    const dy = t.y - this.obj.pos.y;
    const dz = t.z - this.obj.pos.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (this.thrust !== null) {
      // Thrust flight: keep steering; explode once within a tick's travel of the target (snapped onto it), or just past the closest approach (where it is).
      const step = Math.max(this.thrust.physics.velocityMagnitude(), this.thrust.loco.minSpeed);
      if (dist <= step) {
        this.obj.pos.x = t.x;
        this.obj.pos.y = t.y;
        this.obj.pos.z = t.z;
        this.detonate();
        return;
      }
      if (dist > this.killDist && this.killDist <= 3 * step) {
        this.detonate();
        return;
      }
      this.killDist = dist;
      this.steerTo(t);
      return;
    }
    this.speed = this.maxSpeed;
    if (dist <= this.speed) {
      this.obj.pos.x = t.x;
      this.obj.pos.y = t.y;
      this.obj.pos.z = t.z;
      this.detonate();
      return;
    }
    this.dir = unit(dx, dy, dz);
    this.move();
  }

  /** The target vanished: the missile runs out of gas without exploding (MissileAIUpdate.cpp:783). */
  private airborneTargetGone(now: number): void {
    this.fuelExpiry = now;
    this.switchTo('killSelf');
  }

  /**
   * EA `MissileAIUpdate::projectileHandleCollision` (MissileAIUpdate.cpp:303): an unarmed missile (still in its ignition delay) is inert; an armed one that touches something
   * its weapon collides with kills garrisoned occupants (`GarrisonHitKill`) or explodes where it is, and takes no further part in the collide pass. Hitting the ground is the
   * missile's own flight (fuel out, `coast`), not this. Spec: docs/components/missile.md C1.
   */
  onCollide(_ctx: Ctx, other: SimObject): void {
    if (!this.armed || this.detonated || this.state === 'killSelf' || this.state === 'dead' || this.state === 'prelaunch') return;
    const outcome = judgeCollision(this.world, this.weaponDef, this.launcher, this.obj, other, this.victim, this.cfg.garrisonHitKill);
    if (outcome === 'ignore') return;
    if (outcome === 'consumed') {
      this.world.destroy(this.obj.id);
      this.switchTo('dead');
      return;
    }
    this.detonate();
    stopColliding(this.obj);
  }

  detonate(): void {
    if (this.detonated) return;
    this.detonated = true;
    const w = this.weaponDef;
    if (w !== null && !this.noDamage) {
      const launcher = this.launcher === null ? undefined : this.world.get(this.launcher);
      dealWeaponDamage(this.world, {
        weapon: w,
        bonus: computeBonus(this.rt.data.globalBonuses, w, new Set(this.bonusConditions)),
        sourceId: this.launcher,
        sourcePlayer: launcher === undefined ? this.obj.owner : launcher.owner,
        victimId: null,
        pos: { x: this.obj.pos.x, y: this.obj.pos.y, z: this.obj.pos.z },
        selfIds: this.launcher === null ? [this.obj.id] : [this.launcher, this.obj.id],
      });
      emitWeaponDetonated(this.world, w.id, this.launcher, this.obj.pos);
      runDetonationOcl(this.world, w, this.obj);
    }
    this.switchTo('killSelf');
  }

  writeHash(h: HashWriter): void {
    h.u8(STATES.indexOf(this.state));
    h.u32(this.stateTick);
    h.u32(this.launcher ?? 0);
    h.u32(this.victim ?? 0);
    h.bool(this.tracking);
    h.bool(this.armed);
    h.bool(this.detonated);
    if (this.thrust === null) {
      h.f64(this.speed);
      h.f64(this.dir.x);
      h.f64(this.dir.y);
      h.f64(this.dir.z);
    } else {
      // thrust flight: the velocity is the physics component's, the heading and the caps the locomotor's
      this.thrust.loco.writeHash(h);
      h.f64(this.killDist === Number.POSITIVE_INFINITY ? -1 : this.killDist);
    }
    h.f64(this.noTurnLeft);
    h.f64(this.fall);
    h.f64(this.fuelExpiry === NO_FUEL_LIMIT ? -1 : this.fuelExpiry);
    if (this.decoyAt !== 0 || this.noDamage) {
      // written only for a diverted missile, so an ordinary one hashes as it always did
      h.f64(this.decoyAt);
      h.u32(this.decoyOwner);
      h.bool(this.noDamage);
    }
  }
}

// persist: derived - the combat runtime, reachable as services.combat.runtime
export function missileFactory(rt: CombatRuntime): ComponentFactory {
  return {
    type: 'ai.missile',
    phase: 'normal',
    status: 'partial', // jamming and bridge layers are not ported; KILL does not set the braking status and the launcher's barrel pitch is not modelled
    create(obj, config, ctx): Component {
      rt.bind(ctx.world);
      const cfg = { ...((config ?? {}) as MissileConfig) };
      const set = ctx.template.locomotorSets?.find((l) => l.set === 'normal') ?? ctx.template.locomotorSets?.[0];
      const ref = set?.refs[0];
      const compiled = ref === undefined ? undefined : ctx.world.content.locomotors?.get(ref);
      if (cfg.maxSpeedPerTick === undefined && cfg.useWeaponSpeed !== true) {
        // EA flies a missile with its locomotor (`MissileAIUpdate` sets only the acceleration): the top speed is the locomotor's, not the launch velocity
        if (compiled !== undefined && compiled.speed > 0) cfg.maxSpeedPerTick = compiled.speed;
      }
      // a `thrust` locomotor and a physics component fly the missile through the locomotor (decision M6b-D6); anything else keeps the kinematic flight
      const thrusts = compiled !== undefined && compiled.appearance === 'thrust' && ctx.template.components.some((c) => c.type === 'physics');
      const loco = thrusts ? new Locomotor(locomotorFromContent(compiled), ctx.world.tick) : null;
      const m = new Missile(moduleKey(obj, ctx, 'ai.missile'), obj, cfg, rt, ctx.world, loco);
      obj.slots.projectile = m;
      return m;
    },
  };
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Missile);
