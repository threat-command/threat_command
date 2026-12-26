// Owner: WP-C (Milestone 6b). `firestormDynamicGeometryInfo` (EA `FirestormDynamicGeometryInfoUpdate` over `DynamicGeometryInfoUpdate`, FirestormDynamicGeometryInfoUpdate.cpp:100-266,
// DynamicGeometryInfoUpdate.cpp:77-150): the black napalm's firestorm and the Dragon's fire wall. The object's geometry grows (or shrinks) from the initial to the final height and
// radius over `TransitionTime`, optionally runs back again (`ReverseAtTransitionTime`), and every `DelayBetweenDamageFrames` ticks it burns everything its bounding circle covers
// (`DamageAmount` flame damage, death type burned, not what is more than 20 above it). The particle systems, the FX list and the scorch mark are skin. Spec: docs/components/firestorm.md.

import type { FirestormDynamicGeometryInfoConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, DamageInfo, Geometry, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { bodyOf, moduleKey } from '../combat/slots';
import { hasStatus } from '../core/status';
import { boundingCircleRadius } from '../spatial/geometry';
import { persistClasses } from '../persist/registry';

export type FirestormRuntimeConfig = Omit<FirestormDynamicGeometryInfoConfig, 'initialDelayMs' | 'transitionTimeMs' | 'delayBetweenDamageFramesMs'> & {
  initialDelayTicks: number; transitionTimeTicks: number; delayBetweenDamageFramesTicks: number;
};

/** EA's default for `MaxHeightForDamage`; the descriptor has no field for it. */
const MAX_HEIGHT_FOR_DAMAGE = 20;

class Firestorm implements Component {
  readonly type = 'firestormDynamicGeometryInfo';
  private startingDelay: number;
  private timeActive = 0;
  private started = false;
  private finished = false;
  private reverse: boolean;
  private switched = false;
  private initialHeight: number;
  private initialRadius: number;
  private finalHeight: number;
  private finalRadius: number;
  private lastDamageTick = 0;
  private fired = false;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: FirestormRuntimeConfig, private readonly world: World) {
    this.startingDelay = Math.max(cfg.initialDelayTicks, 1);
    this.reverse = cfg.reverseAtTransitionTime;
    this.initialHeight = cfg.initialHeight;
    this.initialRadius = cfg.initialMajorRadius;
    this.finalHeight = cfg.finalHeight;
    this.finalRadius = cfg.finalMajorRadius;
  }

  /** The base class's update (:77): a ramp of the geometry; the minor radius follows the major (the descriptor has one radius). */
  private ramp(): void {
    const cfg = this.cfg;
    if (this.finished) return;
    if (!this.started) {
      this.startingDelay--;
      if (this.startingDelay > 0) return;
      this.started = true;
    }
    const ratio = cfg.transitionTimeTicks === 0 ? 1 : this.timeActive / cfg.transitionTimeTicks;
    const height = this.initialHeight + ratio * (this.finalHeight - this.initialHeight);
    const radius = this.initialRadius + ratio * (this.finalRadius - this.initialRadius);
    const g: Geometry = { ...this.obj.geometry, height, majorRadius: radius, minorRadius: radius };
    this.obj.geometry = g;
    this.world.services.partition.update(this.obj);
    this.timeActive++;
    if (this.timeActive > cfg.transitionTimeTicks) {
      if (this.reverse) {
        this.switched = true;
        this.timeActive = 0;
        this.reverse = false;
        this.initialHeight = cfg.finalHeight;
        this.initialRadius = cfg.finalMajorRadius;
        this.finalHeight = cfg.initialHeight;
        this.finalRadius = cfg.initialMajorRadius;
      } else {
        this.finished = true;
      }
    }
  }

  update(ctx: UpdateContext): Sleep {
    this.ramp();
    if (this.startingDelay > 0 && !this.started) return 1; // "get out of here if we haven't fired yet"
    this.fired = true; // the particle systems and the FX list start here (skin)
    // scan and do some damage every once in a while
    if (ctx.tick - this.lastDamageTick >= this.cfg.delayBetweenDamageFramesTicks) {
      this.damageScan();
      this.lastDamageTick = ctx.tick;
    }
    return 1;
  }

  /** EA `doDamageScan` (:221): everything the bounding circle covers, up to `MaxHeightForDamage` above the firestorm, takes flame damage; the firestorm itself does not. */
  private damageScan(): void {
    const { obj, world, cfg } = this;
    const r = boundingCircleRadius(obj.geometry);
    if (!(r > 0)) return;
    for (const other of world.services.partition.inRange(obj.pos, r, 'boundingCircle2d')) {
      if (other === obj || hasStatus(other.status, 'destroyed')) continue;
      if (other.pos.z > obj.pos.z + MAX_HEIGHT_FOR_DAMAGE) continue; // "it's too high above us. skip it."
      const info: DamageInfo = { source: obj.id, sourcePlayer: obj.owner, damageType: 'flame', deathType: 'burned', amount: cfg.damageAmount, weapon: null, laidBy: obj.owner }; // a field: the friendly-fire rule reads `laidBy`
      bodyOf(other)?.attemptDamage(info);
    }
  }

  /** True once the firestorm has run backward (EA `m_switchedDirections`, the moment the client places its scorch mark). */
  hasReversed(): boolean {
    return this.switched;
  }

  writeHash(h: HashWriter): void {
    h.i32(this.startingDelay);
    h.u32(this.timeActive);
    h.bool(this.started);
    h.bool(this.finished);
    h.bool(this.reverse);
    h.bool(this.switched);
    h.bool(this.fired);
    h.f64(this.initialHeight);
    h.f64(this.initialRadius);
    h.f64(this.finalHeight);
    h.f64(this.finalRadius);
    h.u32(this.lastDamageTick);
  }
}

export const firestormFactory: ComponentFactory = {
  type: 'firestormDynamicGeometryInfo',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new Firestorm(moduleKey(obj, ctx, 'firestormDynamicGeometryInfo'), obj, config as FirestormRuntimeConfig, ctx.world);
  },
};

export const firestormFactories: readonly ComponentFactory[] = [firestormFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Firestorm);
