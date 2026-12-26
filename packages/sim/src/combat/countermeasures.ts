// Owner: WP-B (Milestone 6). `countermeasures` (Comanche, Raptor after Upgrade_AmericaCountermeasures): flares that draw missiles away
// (EA `CountermeasuresBehavior`, CountermeasuresBehavior.cpp:90-355; the hook is `Weapon.cpp:1168` and `MissileAIUpdate.cpp:662`).
//
// When a small missile is launched at the owner, the owner decides then and there, with one draw of the logic RNG, whether the missile will be
// diverted (probability `EvasionRate`), provided it still has flares (loaded or in the air). A diverted missile is told to switch to a decoy
// after `MissileDecoyDelay`; the first diverted missile starts a reaction timer, after which the owner launches a volley of flares, then
// the rest of the volleys `delayBetweenVolleys` apart. When all flares are gone the owner reloads after `reloadTime` (zero = only at an airfield,
// which `ai/jet` does on landing). At switch time the missile picks the newest flare still alive, loses its damage (it detonates harmlessly),
// and flies at the flare.
// Spec: docs/components/countermeasures.md

import type { Component, ComponentFactory, HashWriter, ObjectId, SimObject, UpdateContext, UpgradeModuleHandle, Vec3, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus } from '../core/status';
import { atan2, cos, sin } from '../math/dmath';
import type { PhysicsImpl } from '../move/physics';
import { persistClasses } from '../persist/registry';

export interface CountermeasuresConfig {
  triggeredBy: readonly string[];
  conflictsWith?: readonly string[];
  removesUpgrades?: readonly string[];
  requiresAllTriggers?: boolean;
  flareTemplateName: string | null;
  volleySize: number;
  volleyArcAngleRad: number;
  volleyVelocityFactor: number;
  delayBetweenVolleysTicks: number;
  numberOfVolleys: number;
  /** Zero: the flares are only restocked at an airfield. */
  reloadTimeTicks: number;
  /** 0..1. */
  evasionRateFraction: number;
  missileDecoyDelayTicks: number;
  /** `ReactionLaunchLatency`: the wait between the first diverted missile and the first volley (optional in the pack; 0 when absent). */
  reactionLaunchLatencyTicks?: number;
}

/** What other code asks of an aircraft's countermeasures. */
export interface CountermeasuresRuntime {
  /** The upgrade has run. */
  readonly active: boolean;
  /** A small missile was launched at the owner (EA `reportMissileForCountermeasures`): decides its fate and tells it. */
  reportMissile(missile: SimObject): void;
  /** The flare a diverted missile should chase now (EA `calculateCountermeasureToDivertTo`), or null. */
  flareFor(victim: SimObject): SimObject | null;
  /** Restocks every flare at once (landing at an airfield). */
  reload(): void;
  readonly flaresAvailable: number;
}

// persist: shell - filled by the constructor, so a load's rebuilt object registers its own runtime
const registry = new WeakMap<SimObject, CountermeasuresRuntime>();

export function countermeasuresOf(obj: SimObject): CountermeasuresRuntime | undefined {
  return registry.get(obj);
}

function isCountermeasuresConfig(c: unknown): c is CountermeasuresConfig {
  return typeof c === 'object' && c !== null && Array.isArray((c as CountermeasuresConfig).triggeredBy) && typeof (c as CountermeasuresConfig).volleySize === 'number';
}

/** A missile that can be told to switch to a decoy: implemented by `ai.missile`. */
export interface DivertibleMissile {
  divertToDecoy(world: World, atTick: number, owner: ObjectId): void;
}

class Countermeasures implements Component, CountermeasuresRuntime {
  readonly type = 'countermeasures';
  readonly upgrade: UpgradeModuleHandle;
  private available: number;
  private flares: ObjectId[] = [];
  private reactionTick = 0;
  private nextVolleyTick = 0;
  private reloadTick = 0;
  private incoming = 0;
  private diverted = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: CountermeasuresConfig, private readonly world: World) {
    this.available = cfg.numberOfVolleys * cfg.volleySize;
    const self = this;
    this.upgrade = {
      executed: false,
      triggeredBy: cfg.triggeredBy,
      conflictsWith: cfg.conflictsWith ?? [],
      requiresAll: cfg.requiresAllTriggers === true,
      removes: cfg.removesUpgrades ?? [],
      apply(): void {
        world.wake(obj, self); // the flares are live from here on
      },
    };
    registry.set(obj, this);
  }

  get active(): boolean {
    return this.upgrade.executed;
  }

  get flaresAvailable(): number {
    return this.available;
  }

  reportMissile(missile: SimObject): void {
    this.incoming++;
    if (this.available + this.flares.length <= 0) return;
    // one draw per missile, and only while there is a flare to divert to (EA draws inside the `if`)
    if (this.world.rng.real(0, 1) >= this.cfg.evasionRateFraction) return;
    const m = missile.slots.projectile as unknown as Partial<DivertibleMissile> | undefined;
    if (m?.divertToDecoy === undefined) return;
    m.divertToDecoy(this.world, this.world.tick + this.cfg.missileDecoyDelayTicks, this.obj.id);
    this.diverted++;
    if (this.flares.length === 0 && this.reactionTick === 0) this.reactionTick = this.world.tick + (this.cfg.reactionLaunchLatencyTicks ?? 0);
    this.world.wake(this.obj, this);
  }

  flareFor(_victim: SimObject): SimObject | null {
    // EA's loop walks back from the newest and takes the first flare that still exists (CountermeasuresBehavior.cpp:156-197)
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.world.get(this.flares[i] as ObjectId);
      if (f !== undefined && !hasStatus(f.status, 'destroyed')) return f;
    }
    return null;
  }

  reload(): void {
    this.available = this.cfg.numberOfVolleys * this.cfg.volleySize;
    this.reloadTick = 0;
  }

  update(ctx: UpdateContext): number {
    const now = ctx.tick;
    const dead = hasStatus(this.obj.status, 'dying') || hasStatus(this.obj.status, 'destroyed');
    if (dead || !this.upgrade.executed) return SLEEP_FOREVER;

    // forget flares that are gone
    if (this.flares.length > 0) this.flares = this.flares.filter((id) => {
      const f = this.world.get(id);
      return f !== undefined && !hasStatus(f.status, 'destroyed');
    });

    if (hasStatus(this.obj.status, 'airborneTarget') && this.available > 0) {
      if (this.reactionTick !== 0 && now >= this.reactionTick) {
        this.launchVolley();
        this.nextVolleyTick = now + this.cfg.delayBetweenVolleysTicks;
        this.reactionTick = 0;
      } else if (this.nextVolleyTick !== 0 && now >= this.nextVolleyTick) {
        this.launchVolley();
        this.nextVolleyTick = this.available > 0 ? now + this.cfg.delayBetweenVolleysTicks : 0;
      }
    }

    if (this.available === 0 && this.cfg.reloadTimeTicks > 0) {
      if (this.reloadTick !== 0) {
        if (this.reloadTick <= now) this.reload();
      } else {
        this.reloadTick = now + this.cfg.reloadTimeTicks;
      }
    }
    return this.reactionTick !== 0 || this.nextVolleyTick !== 0 || this.flares.length > 0 || this.reloadTick !== 0 || this.available < this.cfg.numberOfVolleys * this.cfg.volleySize ? 1 : SLEEP_FOREVER;
  }

  /** EA `launchVolley`: the flares fan out behind the aircraft over +/- `volleyArcAngle`. */
  private launchVolley(): void {
    const cfg = this.cfg;
    const obj = this.obj;
    const template = cfg.flareTemplateName === null ? undefined : this.world.content.template(cfg.flareTemplateName);
    if (template === undefined) return;
    const physics = obj.slots.physics;
    const size = cfg.volleySize;
    for (let i = 0; i < size; i++) {
      if (this.available <= 0) break;
      const ratio = size !== 1 ? (i / (size - 1)) * 2 - 1 : 0;
      const angle = ratio * cfg.volleyArcAngleRad;
      // the heading, flattened and turned by `angle`
      const hx = cos(obj.yaw);
      const hy = sin(obj.yaw);
      const dirX = hx * cos(angle) - hy * sin(angle);
      const dirY = hx * sin(angle) + hy * cos(angle);
      let speed = physics === undefined ? 0 : Math.sqrt(physics.velocity.x * physics.velocity.x + physics.velocity.y * physics.velocity.y + physics.velocity.z * physics.velocity.z);
      if (speed < 1) speed = -10;
      const scale = speed * cfg.volleyVelocityFactor;
      const at: Vec3 = { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z };
      const flare = this.world.create(template.id, obj.owner, at, atan2(hy, hx));
      this.world.buildComplete(flare);
      const fp = flare.slots.physics;
      if (physics !== undefined && fp !== undefined) {
        // transferVelocityTo, then the motive force that fans it out
        fp.velocity.x = physics.velocity.x;
        fp.velocity.y = physics.velocity.y;
        fp.velocity.z = physics.velocity.z;
        (fp as PhysicsImpl).applyMotiveForce({ x: dirX * scale, y: dirY * scale, z: 0 });
      }
      this.flares.push(flare.id);
      this.available--;
      this.world.emit({ type: 'decoyLaunched', source: obj.id, missile: null });
    }
  }

  writeHash(h: HashWriter): void {
    h.bool(this.upgrade.executed);
    h.u32(this.available);
    h.u32(this.flares.length);
    for (const id of this.flares) h.u32(id);
    h.f64(this.reactionTick);
    h.f64(this.nextVolleyTick);
    h.f64(this.reloadTick);
    h.u32(this.incoming);
    h.u32(this.diverted);
  }
}

export const countermeasuresFactory: ComponentFactory = {
  type: 'countermeasures',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const key = ctx.template.components.find((c) => c.type === 'countermeasures')?.key ?? 'countermeasures';
    // A gen.rules/2 pack names the module with an empty config: inert.
    if (!isCountermeasuresConfig(config)) return { type: 'countermeasures', key, writeHash: () => {} };
    return new Countermeasures(key, obj, config, ctx.world);
  },
};

/** Registered by `parts/m6b.ts`. */
export const countermeasuresFactories: readonly ComponentFactory[] = [countermeasuresFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Countermeasures);
