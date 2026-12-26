// Owner: WP-B (Milestone 6; written by WP-C in Milestone 4). slowDeath.*: a delayed, weighted death with a sink and three effect phases (EA
// SlowDeathBehavior.cpp: `onDie` 480, `beginSlowDeath` 215, `update` 383, `getProbabilityModifier` 182), and the two air deaths built on it:
//   slowDeath.jet        JetSlowDeathBehavior.cpp:152-345: a jet in the air loses its lift and its turning and falls; it blows up where it lands.
//   slowDeath.helicopter HelicopterSlowDeathUpdate.cpp:184-500: a helicopter spirals down on a circle while it spins, its blade flies off, it leaves a hulk.
// (Fling forces and the LOD time scale of `slowDeath.basic` are not ported.) Spec: docs/components/death.md, docs/components/slow-death-air.md

import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, SimObject, Sleep, UpdateContext, World } from '../../contracts';
import { SLEEP_FOREVER } from '../../contracts';
import type { LocomotionImpl } from '../../move/locomotion';
import type { Locomotor } from '../../move/locomotor';
import { cos, sin } from '../../math/dmath';
import type { PhysicsImpl } from '../../move/physics';
import type { CombatRuntime } from '../runtime';
import { bodyOf, moduleKey } from '../slots';
import { claimDeath, isDieApplicable, runPhase } from './common';
import type { DieMuxConfig, PhaseEffects } from './common';
import { persistClasses } from '../../persist/registry';

export interface SlowDeathConfig extends DieMuxConfig {
  /** Weight in the choice between applicable slow-death modules. Integer >= 1, EA default 10. */
  probabilityModifier?: number;
  /** Extra weight per 1.0 of overkill (damage past zero health / max health); the INI percent as a fraction. */
  modifierBonusPerOverkillFraction?: number;
  /** Distance per tick the object sinks once `sinkDelay` has passed. */
  sinkRatePerTick?: number;
  sinkDelayTicks?: number;
  sinkDelayVarianceTicks?: number;
  destructionDelayTicks?: number;
  destructionDelayVarianceTicks?: number;
  phases?: { initial?: PhaseEffects; midpoint?: PhaseEffects; final?: PhaseEffects };
}

/** `slowDeath.jet` (after unit conversion). `rollRate` and `pitchRate` are presentation (the sim keeps no body roll), so they are read and not used. */
export interface JetSlowDeathConfig extends SlowDeathConfig {
  fxOnGroundDeath?: string | null;
  oclOnGroundDeath?: string | null;
  fxInitialDeath?: string | null;
  oclInitialDeath?: string | null;
  delaySecondaryFromInitialDeathTicks?: number;
  fxSecondary?: string | null;
  oclSecondary?: string | null;
  fxHitGround?: string | null;
  oclHitGround?: string | null;
  delayFinalBlowUpFromHitGroundTicks?: number;
  fxFinalBlowUp?: string | null;
  oclFinalBlowUp?: string | null;
  rollRate?: number;
  rollRateDeltaFraction?: number;
  pitchRate?: number;
  /** 1.0 = no lift at all (a free fall); 0 = the lift just cancels gravity... EA: `maxLift = -gravity x (1 - fallHowFast)`. */
  fallHowFastFraction?: number;
}

/** `slowDeath.helicopter` (after unit conversion). */
export interface HeliSlowDeathConfig extends SlowDeathConfig {
  spiralOrbitTurnRateRadPerTick?: number;
  spiralOrbitForwardSpeedPerTick?: number;
  spiralOrbitForwardSpeedDamping?: number;
  minSelfSpinRadPerTick?: number;
  maxSelfSpinRadPerTick?: number;
  selfSpinUpdateDelayTicks?: number;
  selfSpinUpdateAmountRad?: number;
  fallHowFastFraction?: number;
  minBladeFlyOffDelayTicks?: number;
  maxBladeFlyOffDelayTicks?: number;
  oclBlade?: string | null;
  oclHitGround?: string | null;
  oclFinalBlowUp?: string | null;
  delayFromGroundToFinalDeathTicks?: number;
  finalRubbleObject?: string;
  maxBrakingPerTick2?: number;
}

const BEGIN_MIDPOINT_RATIO = 0.35;
const END_MIDPOINT_RATIO = 0.65;

class SlowDeath implements Component {
  readonly type: string;
  activated = false;
  private sinkTick = 0;
  private midpointTick = 0;
  private destructionTick = 0;
  private midpointDone = false;

  constructor(type: string, readonly key: string, protected readonly obj: SimObject, protected readonly cfg: SlowDeathConfig,
    protected readonly rt: CombatRuntime, protected readonly world: World) {
    this.type = type;
    if ((cfg.probabilityModifier ?? 10) < 1) throw new Error(`${type}: probabilityModifier must be >= 1`);
  }

  applicable(info: DeathInfo): boolean {
    return isDieApplicable(this.cfg, this.obj, info.damage);
  }

  /** `base + trunc(overkill / maxHealth * bonusPerOverkillPercent)`, at least 1 (SlowDeathBehavior.cpp:182). */
  probability(): number {
    const body = bodyOf(this.obj);
    const overkill = body === undefined ? 0 : Math.trunc(body.lastDamage.dealt - body.lastDamage.clipped);
    const percent = body === undefined || body.maxHealth <= 0 ? 0 : overkill / body.maxHealth;
    const bonus = Math.trunc(percent * (this.cfg.modifierBonusPerOverkillFraction ?? 0));
    return Math.max((this.cfg.probabilityModifier ?? 10) + bonus, 1);
  }

  onDie(ctx: Ctx, info: DeathInfo): void {
    if (!this.applicable(info)) return;
    if (!claimDeath(ctx.self)) return; // another die module already handled this death
    const mods = ctx.self.components.filter((c): c is SlowDeath => c instanceof SlowDeath && c.applicable(info));
    let total = 0;
    for (const m of mods) total += m.probability();
    let roll = this.world.rng.int(1, total); // 1..total inclusive
    for (const m of mods) {
      roll -= m.probability();
      if (roll <= 0) {
        m.begin();
        return;
      }
    }
  }

  /** EA `beginSlowDeath`; the air deaths extend it. */
  protected begin(): void {
    if (this.activated) return;
    const cfg = this.cfg;
    const now = this.world.tick;
    const rng = this.world.rng;
    const variance = (ticks: number | undefined): number => ticks ?? 0;
    const sinkVar = variance(cfg.sinkDelayVarianceTicks);
    const destVar = variance(cfg.destructionDelayVarianceTicks);
    const sink = (cfg.sinkDelayTicks ?? 0) + (sinkVar > 0 ? rng.int(0, sinkVar) : 0);
    const destruction = (cfg.destructionDelayTicks ?? 0) + (destVar > 0 ? rng.int(0, destVar) : 0);
    const lo = Math.trunc(BEGIN_MIDPOINT_RATIO * destruction);
    const hi = Math.trunc(END_MIDPOINT_RATIO * destruction);
    const midpoint = hi > lo ? rng.int(lo, hi) : lo;
    this.sinkTick = now + sink;
    this.destructionTick = now + destruction;
    this.midpointTick = now + midpoint;
    this.activated = true;
    this.world.wake(this.obj, this);
    runPhase(this.world, this.rt, this.obj, cfg.phases?.initial);
  }

  /** False for the air deaths: they run their own clock (EA `JetSlowDeathBehavior` and `HelicopterSlowDeathBehavior` are not `SlowDeathBehavior`s) and are not timed by the destruction delay. */
  protected get timed(): boolean {
    return true;
  }

  update(ctx: UpdateContext): Sleep {
    if (!this.activated) return SLEEP_FOREVER;
    const cfg = this.cfg;
    const now = ctx.tick;
    if (!this.timed) return this.afterUpdate(now);
    const sinkRate = (cfg.sinkRatePerTick ?? 0);
    if (sinkRate > 0 && now >= this.sinkTick) this.obj.pos.z -= sinkRate;
    if (now >= this.midpointTick && !this.midpointDone) {
      runPhase(this.world, this.rt, this.obj, cfg.phases?.midpoint);
      this.midpointDone = true;
    }
    if (now >= this.destructionTick) {
      runPhase(this.world, this.rt, this.obj, cfg.phases?.final);
      this.world.destroy(this.obj.id);
      return SLEEP_FOREVER;
    }
    return this.afterUpdate(now);
  }

  /** The air deaths' own per-tick work, after the base one. */
  protected afterUpdate(_now: number): Sleep {
    return 1;
  }

  writeHash(h: HashWriter): void {
    h.bool(this.activated);
    h.f64(this.sinkTick);
    h.f64(this.midpointTick);
    h.f64(this.destructionTick);
    h.bool(this.midpointDone);
  }

  // ---- helpers for the air deaths ----------------------------------------------------------------------------------------------------

  protected groundZ(): number {
    try {
      return this.world.services.terrain.heightAt(this.obj.pos.x, this.obj.pos.y);
    } catch {
      return 0;
    }
  }

  /** EA `isSignificantlyAboveTerrain`: higher than 9 x |gravity| above the ground. */
  protected inTheAir(): boolean {
    return this.obj.pos.z - this.groundZ() > -9 * this.world.gameData.gravity;
  }

  protected oclAt(ocl: string | null | undefined): void {
    if (ocl === null || ocl === undefined || ocl === '') return;
    this.world.services.ocl.run(ocl, { source: this.obj, pos: { x: this.obj.pos.x, y: this.obj.pos.y, z: this.obj.pos.z }, yaw: this.obj.yaw, owner: this.obj.owner });
  }

  protected locomotor(): Locomotor | undefined {
    return (this.obj.slots.locomotion as LocomotionImpl | undefined)?.locomotor;
  }
}

/** JetSlowDeathBehavior.cpp: on the ground a jet just goes up in its ground-death effects; in the air it falls. */
class JetSlowDeath extends SlowDeath {
  private deathTick = 0;
  private onGroundTick = 0;
  private secondaryDone = false;

  protected override get timed(): boolean {
    return false;
  }

  private get jet(): JetSlowDeathConfig {
    return this.cfg as JetSlowDeathConfig;
  }

  override onDie(ctx: Ctx, info: DeathInfo): void {
    if (!this.applicable(info)) return;
    if (!this.inTheAir()) {
      // on the ground: the ground-death effects, then it is gone
      if (!claimDeath(ctx.self)) return;
      this.oclAt(this.jet.oclOnGroundDeath);
      this.world.destroy(this.obj.id);
      return;
    }
    super.onDie(ctx, info);
  }

  protected override begin(): void {
    if (this.activated) return;
    super.begin();
    this.deathTick = this.world.tick;
    this.oclAt(this.jet.oclInitialDeath);
    // the plane starts falling and cannot turn any more (JetSlowDeathBehavior.cpp:215-220)
    const l = this.locomotor();
    if (l !== undefined) {
      l.setMaxLift(-this.world.gameData.gravity * (1 - (this.jet.fallHowFastFraction ?? 0)));
      l.setMaxTurnRate(0);
    }
  }

  protected override afterUpdate(now: number): Sleep {
    if (this.onGroundTick === 0) {
      // when it has hit the ground it is totally done flying
      if (this.obj.pos.z - this.groundZ() <= 0) {
        this.oclAt(this.jet.oclHitGround);
        this.onGroundTick = now;
      }
      // the secondary effect, a moment after the first
      if (!this.secondaryDone && this.deathTick !== 0 && now - this.deathTick >= (this.jet.delaySecondaryFromInitialDeathTicks ?? 0)) {
        this.oclAt(this.jet.oclSecondary);
        this.secondaryDone = true;
      }
    } else if (now - this.onGroundTick >= (this.jet.delayFinalBlowUpFromHitGroundTicks ?? 0)) {
      this.oclAt(this.jet.oclFinalBlowUp);
      this.world.destroy(this.obj.id);
      return SLEEP_FOREVER;
    }
    return 1;
  }

  override writeHash(h: HashWriter): void {
    super.writeHash(h);
    if (!this.activated) return; // an object that is not dying hashes as it always did
    h.f64(this.deathTick);
    h.f64(this.onGroundTick);
    h.bool(this.secondaryDone);
  }
}

const ORBIT_LEFT = 1;

/** HelicopterSlowDeathUpdate.cpp: a spiral down, a self-spin that ping-pongs between its limits, the blade flying off, a hulk left behind. */
class HeliSlowDeath extends SlowDeath {
  private forwardAngle = 0;
  private forwardSpeed = 0;
  private selfSpin = 0;
  private towardsMax = true;
  private lastSpinUpdate = 0;
  private bladeFlyOff = 0;
  private hitGroundTick = 0;

  protected override get timed(): boolean {
    return false;
  }

  private get heli(): HeliSlowDeathConfig {
    return this.cfg as HeliSlowDeathConfig;
  }

  protected override begin(): void {
    if (this.activated) return;
    super.begin();
    const c = this.heli;
    const rng = this.world.rng;
    // a frame count to fly the blade off at (EA draws a real, then counts it down)
    const lo = c.minBladeFlyOffDelayTicks ?? 0;
    const hi = c.maxBladeFlyOffDelayTicks ?? 0;
    this.bladeFlyOff = rng.real(lo, hi);
    this.forwardAngle = this.obj.yaw;
    this.forwardSpeed = c.spiralOrbitForwardSpeedPerTick ?? 0;
    this.selfSpin = c.minSelfSpinRadPerTick ?? 0;
    this.towardsMax = true;
    this.lastSpinUpdate = 0;
    const l = this.locomotor();
    if (l !== undefined) {
      l.setMaxLift(-this.world.gameData.gravity * (1 - (c.fallHowFastFraction ?? 0)));
      l.setMaxBraking(c.maxBrakingPerTick2 ?? null);
    }
  }

  protected override afterUpdate(now: number): Sleep {
    const c = this.heli;
    const obj = this.obj;
    if (this.hitGroundTick === 0) {
      // spin about the vertical axis, and change the spin rate between its limits over time
      obj.yaw += this.selfSpin * ORBIT_LEFT;
      const delay = c.selfSpinUpdateDelayTicks ?? 0;
      if (delay > 0 && now - this.lastSpinUpdate > delay) {
        const step = (c.selfSpinUpdateAmountRad ?? 0) / 30;
        if (this.towardsMax) {
          this.selfSpin += step;
          if (this.selfSpin > (c.maxSelfSpinRadPerTick ?? 0)) {
            this.selfSpin = c.maxSelfSpinRadPerTick ?? 0;
            this.towardsMax = false;
          }
        } else {
          this.selfSpin -= step;
          if (this.selfSpin < (c.minSelfSpinRadPerTick ?? 0)) {
            this.selfSpin = c.minSelfSpinRadPerTick ?? 0;
            this.towardsMax = true;
          }
        }
        this.lastSpinUpdate = now;
      }
      // a forward push along the spiral's own heading, which turns and loses speed every tick (the heading is not the facing)
      const physics = obj.slots.physics as PhysicsImpl | undefined;
      physics?.applyMotiveForce({ x: cos(this.forwardAngle) * this.forwardSpeed, y: sin(this.forwardAngle) * this.forwardSpeed, z: 0 });
      this.forwardAngle += (c.spiralOrbitTurnRateRadPerTick ?? 0) * ORBIT_LEFT;
      this.forwardSpeed *= c.spiralOrbitForwardSpeedDamping ?? 1;
      if (this.bladeFlyOff > 0) {
        this.bladeFlyOff--;
        if (this.bladeFlyOff <= 0) this.oclAt(c.oclBlade);
      }
      if (obj.pos.z <= this.groundZ() + 1) {
        this.hitGroundTick = now;
        this.oclAt(c.oclHitGround);
        this.world.setDisabled(obj, 'held', true); // hold the hulk in place
      }
    }
    if (this.hitGroundTick !== 0 && now - this.hitGroundTick > (c.delayFromGroundToFinalDeathTicks ?? 0)) {
      this.oclAt(c.oclFinalBlowUp);
      const rubble = c.finalRubbleObject === undefined || c.finalRubbleObject === '' ? undefined : this.world.content.template(c.finalRubbleObject);
      if (rubble !== undefined) {
        const hull = this.world.create(rubble.id, obj.owner, { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z }, obj.yaw);
        this.world.buildComplete(hull);
      }
      this.world.destroy(obj.id);
      return SLEEP_FOREVER;
    }
    return 1;
  }

  override writeHash(h: HashWriter): void {
    super.writeHash(h);
    if (!this.activated) return; // an object that is not dying hashes as it always did
    h.f64(this.forwardAngle);
    h.f64(this.forwardSpeed);
    h.f64(this.selfSpin);
    h.bool(this.towardsMax);
    h.f64(this.lastSpinUpdate);
    h.f64(this.bladeFlyOff);
    h.f64(this.hitGroundTick);
  }
}

type Maker = new (type: string, key: string, obj: SimObject, cfg: SlowDeathConfig, rt: CombatRuntime, world: World) => SlowDeath;

// persist: derived - the combat runtime, reachable as services.combat.runtime
function slowFactory(type: string, status: 'ported' | 'partial', rt: CombatRuntime, make: Maker): ComponentFactory {
  return {
    type,
    phase: 'normal',
    status,
    disabledTypesToProcess: 'all', // a dying object keeps dying while disabled
    create(obj, config, ctx): Component {
      rt.bind(ctx.world);
      return new make(type, moduleKey(obj, ctx, type), obj, (config ?? {}) as SlowDeathConfig, rt, ctx.world);
    },
  };
}

export function slowDeathFactories(rt: CombatRuntime): ComponentFactory[] {
  return [
    slowFactory('slowDeath.basic', 'partial', rt, SlowDeath), // physics fling and the LOD time scale are not ported
    slowFactory('slowDeath.helicopter', 'ported', rt, HeliSlowDeath),
    slowFactory('slowDeath.jet', 'ported', rt, JetSlowDeath),
  ];
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(SlowDeath, JetSlowDeath, HeliSlowDeath);
