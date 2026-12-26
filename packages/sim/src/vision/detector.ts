// `stealthDetector` (EA `StealthDetectorUpdate`, StealthDetectorUpdate.cpp:88-426). Spec: docs/components/stealth-detector.md.
//
// A detector scans every `DetectionRate` ticks for stealthed objects of its enemies (and neutrals) within `DetectionRange` (the object's vision range when that is 0) and marks each
// detected for one scan period plus one tick, so the mark outlives the gap to the next scan. `ExtraRequiredKindOf` / `ExtraForbiddenKindOf` narrow what it can find (the dozer's detector
// requires `mine`, which is how a dozer finds mines). A unit sitting inside a garrisonable building scans only when `CanDetectWhileGarrisoned`, in another container only when
// `CanDetectWhileContained`. A building garrisoned by stealth units is searched too: its stealth occupants are marked (period + 2) unless they belong to the detector's ally.
// A detector sleeps while it is under construction (it wakes the tick the building is finished), forever once sold or dead, and while disabled by `InitiallyDisabled` (the Strategy
// Center's detector, which the search-and-destroy plan enables through `setEnabled`).
// Deviation: EA starts each detector at a random phase of its period (`GameLogicRandomValue(1, rate)`); here the phase is the object id modulo the period, so a detector does not draw
// from the logic random stream and no other draw moves.

import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, HashWriter, SimObject, Sleep, UpdateContext, UpgradeModuleHandle } from '../contracts';
import { hasBit, hasStatus } from '../core/status';
import { moduleKey } from '../combat/slots';
import type { OpenContainSlot } from '../contain/types';
import { conditionBitOrNone, stealthOf } from './stealth';
import { visionRangeOf } from './lookRange';
import { persistClasses } from '../persist/registry';

export interface DetectorRuntimeConfig {
  detectionRateTicks: number;
  detectionRange: number;
  canDetectWhileGarrisoned: boolean;
  canDetectWhileContained: boolean;
  extraRequiredKindOf: readonly string[];
  extraForbiddenKindOf: readonly string[];
  initiallyDisabled: boolean;
  /** 2050 (Seer Lenses): the object upgrades that enable the detector. Absent or empty (every Zero Hour detector): no upgrade module, nothing changes. */
  triggeredBy?: readonly string[];
  /** 2050 (FI-6b-7, the Hark's seismic detector): it finds only objects that are moving, stealthed ones included; a still one is not found. Absent (every Zero Hour detector): no such filter. */
  movingOnly?: boolean;
}

/** A unit pushed or flown faster than this (units per tick, 3 per second: the stealth module's threshold) is moving even with no `moving` condition. */
const MOVING_SPEED_PER_TICK = 3 / 30;

/** Whether the object is under way: the locomotion's `moving` condition, or a velocity above the threshold (the same test the stealth module makes). */
function isMoving(o: SimObject): boolean {
  const bit = conditionBitOrNone('moving');
  if (bit >= 0 && hasBit(o.conditions, bit)) return true;
  const v = o.slots.physics?.velocity;
  if (v === undefined) return false;
  return v.x * v.x + v.y * v.y + v.z * v.z > MOVING_SPEED_PER_TICK * MOVING_SPEED_PER_TICK;
}

/** What other modules may ask of a detector (through `detectorOf`). */
export interface DetectorModule {
  /** EA `setSDEnabled`. */
  setEnabled(on: boolean): void;
  readonly enabled: boolean;
  /** The range the detector scans: its `detectionRange`, or its object's vision range when that is 0 (2050 Taps ask it to mark a tapped structure). */
  detectionRange(): number;
}

export function detectorOf(o: SimObject): (Component & DetectorModule) | undefined {
  for (const c of o.components) if (c.type === 'stealthDetector') return c as Component & DetectorModule;
  return undefined;
}

/** A building that holds stealth units (`KINDOF_STEALTH_GARRISON` riders): the detector searches it. Reads the garrison's own count. */
function stealthRiders(world: Ctx['world'], o: SimObject): SimObject[] {
  const garrison = o.slots.garrison as (OpenContainSlot & { stealthUnitsContained?(): number }) | undefined;
  if (garrison === undefined || (garrison.stealthUnitsContained?.() ?? 0) === 0) return [];
  const out: SimObject[] = [];
  for (const id of garrison.passengers()) {
    const r = world.get(id);
    if (r !== undefined && r.template.kinds.includes('stealthGarrison')) out.push(r);
  }
  return out;
}

class StealthDetector implements Component, DetectorModule {
  readonly type = 'stealthDetector';
  enabled: boolean;
  /** Present only with `triggeredBy` (see DetectorUpgrade). */
  upgrade?: UpgradeModuleHandle;
  /** False until the first update, which only picks the phase of the scan period. */
  private started = false;
  private world: Ctx['world'] | undefined;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: DetectorRuntimeConfig, private readonly rate: number) {
    this.enabled = !cfg.initiallyDisabled;
  }

  detectionRange(): number {
    return this.cfg.detectionRange > 0 ? this.cfg.detectionRange : visionRangeOf(this.obj);
  }

  /** EA `setSDEnabled`: on wakes the module at once, off puts it to sleep for good. */
  setEnabled(on: boolean): void {
    this.enabled = on;
    if (on) this.world?.wake(this.obj, this);
  }

  onCreate(ctx: Ctx): void {
    this.world = ctx.world;
  }

  update(ctx: UpdateContext): Sleep {
    const me = this.obj;
    const world = ctx.world;
    if (hasStatus(me.status, 'dying') || hasStatus(me.status, 'destroyed')) return SLEEP_FOREVER;
    if (hasStatus(me.status, 'underConstruction')) return 1; // "we will detect the moment we finish"
    if (hasStatus(me.status, 'sold')) return SLEEP_FOREVER;
    if (!this.enabled) return SLEEP_FOREVER;
    if (!this.started) {
      // the first scan comes `1 + id % rate` ticks after the module's first look at the world (EA: a random phase of the period)
      this.started = true;
      return 1 + (me.id % this.rate);
    }

    if (me.containedBy !== null) {
      const carrier = world.get(me.containedBy);
      if (carrier !== undefined) {
        if (carrier.slots.garrison !== undefined) {
          if (!this.cfg.canDetectWhileGarrisoned) return this.rate;
        } else if (!this.cfg.canDetectWhileContained) return this.rate;
      }
    }

    const range = this.cfg.detectionRange > 0 ? this.cfg.detectionRange : visionRangeOf(me);
    const required = this.cfg.extraRequiredKindOf;
    const forbidden = this.cfg.extraForbiddenKindOf;
    const movingOnly = this.cfg.movingOnly === true;
    const candidates = world.services.partition.inRange(me.pos, range, 'center2d', (o) => {
      if (o === me || hasStatus(o.status, 'destroyed')) return false;
      const rel = world.relationship(me.owner, o.owner);
      if (rel === 'allies' || o.owner === me.owner) return false;
      if (required.length > 0 && !required.some((k) => o.template.kinds.includes(k))) return false;
      if (forbidden.length > 0 && forbidden.some((k) => o.template.kinds.includes(k))) return false;
      if (movingOnly) return hasStatus(o.status, 'stealthed') && isMoving(o);
      return hasStatus(o.status, 'stealthed') || stealthRiders(world, o).length > 0;
    });

    for (const them of candidates) {
      if (hasStatus(them.status, 'dying')) continue;
      const stealth = stealthOf(them);
      if (stealth !== undefined) {
        const fresh = !hasStatus(them.status, 'detected');
        stealth.markAsDetected(this.rate + 1); // "updateRate PLUS 1 is necessary to ensure it stays detected 'till we are called again"
        if (fresh) world.emit({ type: 'detected', id: them.id, detector: me.id });
      } else {
        for (const rider of stealthRiders(world, them)) {
          const s = stealthOf(rider);
          if (s === undefined || rider.owner === me.owner || world.relationship(me.owner, rider.owner) === 'allies') continue;
          const fresh = !hasStatus(rider.status, 'detected');
          s.markAsDetected(this.rate + 2);
          if (fresh) world.emit({ type: 'detected', id: rider.id, detector: me.id });
        }
      }
    }
    return this.rate;
  }

  writeHash(h: HashWriter): void {
    h.bool(this.enabled);
    h.bool(this.started);
  }
}

/** The upgrade module of a detector with `triggeredBy`: the upgrade enables the detector (`setEnabled(true)`), exactly as the Strategy Center's plan does. */
class DetectorUpgrade implements UpgradeModuleHandle {
  executed = false;
  readonly conflictsWith: readonly string[] = [];
  readonly requiresAll = false;
  readonly removes: readonly string[] = [];
  constructor(readonly triggeredBy: readonly string[], private readonly detector: StealthDetector) {}
  apply(): void {
    this.detector.setEnabled(true);
  }
}

export const detectorFactory: ComponentFactory = {
  type: 'stealthDetector',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as DetectorRuntimeConfig;
    const d = new StealthDetector(moduleKey(obj, ctx, 'stealthDetector'), obj, cfg, Math.max(1, Math.trunc(cfg.detectionRateTicks ?? 1)));
    const triggers = cfg.triggeredBy ?? [];
    if (triggers.length > 0) d.upgrade = new DetectorUpgrade(triggers, d);
    return d;
  },
};

/** The `stealthDetector` modules are registered for content that configures them (a detection rate), see `parts/m6bB.ts`. */
export const detectorFactories: readonly ComponentFactory[] = [detectorFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(StealthDetector, DetectorUpgrade);
