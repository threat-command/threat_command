// Owner: WP-C. Turrets: aim, turn rates, recentre (EA TurretAI.cpp `friend_turnTowardsAngle` 392, `TurretAIAimTurretState`
// 968, `TurretAIRecenterTurretState` 1226). Component type `turrets`, synthesised from the unit's AI turret entries.
// Spec: docs/components/turret.md

import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, Target, UpdateContext, WeaponSlot, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { setCondition } from '../core/status';
import type { CombatRuntime } from './runtime';
import { moduleKey } from './slots';
import type { CombatTurretsSlot } from './slots';
import { asin, atan2 } from '../math/dmath';
import { normalizeAngle } from '../math/angles';
import { persistClasses } from '../persist/registry';

export interface TurretConfig {
  slot: 'main' | 'alt';
  turnRateRadPerTick: number;
  pitchRateRadPerTick?: number;
  allowsPitch?: boolean;
  /** Resting yaw relative to the body, radians. */
  naturalYawRad?: number;
  naturalPitchRad?: number;
  /** When > 0 the turret always fires at this pitch instead of at the target (degrees). */
  firePitchRad?: number;
  minPhysicalPitchRad?: number;
  controlledSlots: readonly WeaponSlot[];
  /** Idle time before the turret turns back to its natural angle. EA default 2000 ms (60 ticks). */
  recenterTicks?: number;
}

export interface TurretsConfig {
  turrets: readonly TurretConfig[];
}

/** Aligned when within about 2 degrees (TurretAI.cpp:1093 `REL_THRESH`). */
export const AIM_THRESHOLD = 0.035;
const DEFAULT_PITCH_RATE = (60 * Math.PI) / 180 / 30; // TurretAI.cpp DEFAULT_PITCH_RATE (unverified value; only used when allowsPitch without a rate)

interface TurretState {
  cfg: TurretConfig;
  turnRate: number;
  pitchRate: number;
  naturalYaw: number;
  naturalPitch: number;
  controlled: ReadonlySet<WeaponSlot>;
  recenterTicks: number;
  yaw: number;
  pitch: number;
  lastAimTick: number;
}

class Turrets implements Component, CombatTurretsSlot {
  readonly type = 'turrets';
  private readonly t: TurretState[];

  constructor(readonly key: string, private readonly obj: SimObject, cfg: TurretsConfig, private readonly world: World) {
    this.t = cfg.turrets.map((c) => {
      const naturalYaw = c.naturalYawRad ?? 0;
      const naturalPitch = c.naturalPitchRad ?? 0;
      return {
        cfg: c,
        turnRate: c.turnRateRadPerTick,
        pitchRate: c.pitchRateRadPerTick ?? DEFAULT_PITCH_RATE,
        naturalYaw,
        naturalPitch,
        controlled: new Set(c.controlledSlots),
        recenterTicks: c.recenterTicks ?? 60,
        yaw: normalizeAngle(naturalYaw),
        pitch: naturalPitch,
        lastAimTick: Number.NEGATIVE_INFINITY,
      };
    });
  }

  get count(): number {
    return this.t.length;
  }

  get yaw(): readonly [number, number] {
    return [this.byName('main')?.yaw ?? 0, this.byName('alt')?.yaw ?? 0];
  }

  get pitch(): readonly [number, number] {
    return [this.byName('main')?.pitch ?? 0, this.byName('alt')?.pitch ?? 0];
  }

  private byName(slot: 'main' | 'alt'): TurretState | undefined {
    return this.t.find((s) => s.cfg.slot === slot);
  }

  controls(slot: WeaponSlot): boolean {
    return this.t.some((s) => s.controlled.has(slot));
  }

  private targetPos(target: Target): { x: number; y: number; z: number } | null {
    if (target.kind === 'position') return target.pos;
    return this.world.get(target.id)?.pos ?? null;
  }

  /** EA `friend_turnTowardsAngle`: step at most one turn rate; snap when closer than a step. */
  private turnYaw(s: TurretState, desired: number, rateModifier: number, threshold: number): boolean {
    desired = normalizeAngle(desired);
    const rate = s.turnRate * rateModifier;
    const diff = normalizeAngle(desired - s.yaw);
    let next = s.yaw;
    if (Math.abs(diff) < rate) {
      next = desired;
      setCondition(this.obj.conditions, 'turretRotate', false);
    } else {
      next += diff > 0 ? rate : -rate;
      setCondition(this.obj.conditions, 'turretRotate', true);
    }
    s.yaw = normalizeAngle(next);
    return Math.abs(s.yaw - desired) <= threshold;
  }

  private turnPitch(s: TurretState, desired: number, rateModifier: number): boolean {
    if (s.cfg.allowsPitch !== true) return true;
    desired = normalizeAngle(desired);
    const rate = s.pitchRate * rateModifier;
    const diff = normalizeAngle(desired - s.pitch);
    let next = s.pitch;
    if (Math.abs(diff) < rate) next = desired;
    else next += diff > 0 ? rate : -rate;
    s.pitch = normalizeAngle(next);
    return s.pitch === desired;
  }

  private aimOne(s: TurretState, target: Target): boolean {
    const p = this.targetPos(target);
    if (p === null) return false;
    s.lastAimTick = this.world.tick;
    this.world.wake(this.obj, this);
    const dx = p.x - this.obj.pos.x;
    const dy = p.y - this.obj.pos.y;
    const rel = normalizeAngle(atan2(dy, dx) - this.obj.yaw);
    const yawAligned = this.turnYaw(s, rel, 1, AIM_THRESHOLD);
    let pitchAligned = true;
    if (s.cfg.allowsPitch === true) {
      let desired: number;
      const fire = s.cfg.firePitchRad ?? 0;
      if (fire > 0) desired = fire;
      else {
        const vz = p.z - this.obj.pos.z - this.obj.geometry.height / 2;
        const len = Math.sqrt(dx * dx + dy * dy + vz * vz);
        desired = len > 0 ? asin(vz / len) : 0;
        const min = s.cfg.minPhysicalPitchRad ?? 0;
        if (desired < min) desired = min;
      }
      pitchAligned = this.turnPitch(s, desired, 1);
    }
    return yawAligned && pitchAligned;
  }

  aim(target: Target): boolean {
    let all = true;
    let any = false;
    for (const s of this.t) {
      any = true;
      if (!this.aimOne(s, target)) all = false;
    }
    return any && all;
  }

  aimFor(slot: WeaponSlot, target: Target): boolean {
    const s = this.t.find((x) => x.controlled.has(slot));
    return s === undefined ? true : this.aimOne(s, target);
  }

  /** Turns an idle turret back toward its natural angle at half speed (TurretAI.cpp:1236), after the recentre delay. */
  update(ctx: UpdateContext): Sleep {
    let busy = false;
    let turned = false;
    for (const s of this.t) {
      if (s.lastAimTick === ctx.tick) { busy = true; continue; }
      const atNatural = s.yaw === normalizeAngle(s.naturalYaw) && s.pitch === s.naturalPitch;
      if (atNatural) continue;
      busy = true;
      if (ctx.tick - s.lastAimTick < s.recenterTicks) continue;
      this.turnYaw(s, s.naturalYaw, 0.5, 0);
      this.turnPitch(s, s.naturalPitch, 0.5);
      turned = true;
    }
    if (!turned && !this.t.some((s) => s.lastAimTick === ctx.tick)) setCondition(ctx.self.conditions, 'turretRotate', false);
    return busy ? 1 : SLEEP_FOREVER;
  }

  writeHash(h: HashWriter): void {
    for (const s of this.t) {
      h.f64(s.yaw);
      h.f64(s.pitch);
      h.f64(s.lastAimTick === Number.NEGATIVE_INFINITY ? -1 : s.lastAimTick);
    }
  }
}

// persist: derived - the combat runtime, reachable as services.combat.runtime
export function turretsFactory(rt: CombatRuntime): ComponentFactory {
  return {
    type: 'turrets',
    phase: 'normal',
    status: 'partial', // sweep, idle scan and linked turrets are not ported
    create(obj, config, ctx): Component {
      rt.bind(ctx.world);
      const t = new Turrets(moduleKey(obj, ctx, 'turrets'), obj, config as TurretsConfig, ctx.world);
      obj.slots.turrets = t;
      return t;
    },
  };
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Turrets);
