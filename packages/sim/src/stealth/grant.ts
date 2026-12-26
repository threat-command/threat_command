// Owner: WP-A. The GPS Scrambler's marker (GLA milestone): a radius growing from `StartRadius` to `FinalRadius` that grants stealth to `KindOf` objects of its owner and allies inside it.
// Engine type: `grantStealth`. EA: GrantStealthBehavior (GrantStealthBehavior.cpp:130-205). Spec: docs/components/grant-stealth.md. Plan: docs/plans/milestone-gla.md sections 3.2, 5.13.
//
// The marker is a bodiless object an OCL creates at the power's target. Every update (every tick, from creation) its scan radius grows by `RadiusGrowRate` - PER UPDATE, not per second: the INI's
// number is a plain Real - until it reaches `FinalRadius`; then it scans once more at the final radius and destroys itself. Each scan grants stealth (`StealthUpdate::receiveGrant()`: on, with no
// time limit) to every live object within the radius (2D, centre to centre) whose relationship to the marker is ally (the owner's own objects and its allies') and that is one of `KindOf`;
// an object with no stealth module is left alone. The marker itself is never granted.

import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { moduleKey } from '../combat/slots';
import { hasStatus } from '../core/status';
import { effectivelyDead } from '../heal/wake';
import { stealthOf } from '../vision/stealth';
import { persistClasses } from '../persist/registry';

/** `GrantStealthConfig` (no unit suffix in it: the radii are world units, the rate is units per update). */
interface GrantStealthRuntime {
  startRadius: number;
  finalRadius: number;
  radiusGrowRate: number;
  kindOf: readonly string[];
}

/** What the tests read of the marker. */
export interface GrantStealthView {
  /** `m_currentScanRadius`. */
  readonly scanRadius: number;
}

class GrantStealth implements Component, GrantStealthView {
  readonly type = 'grantStealth';
  scanRadius: number;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: GrantStealthRuntime, private readonly world: UpdateContext['world']) {
    this.scanRadius = cfg.startRadius;
  }

  update(_ctx: UpdateContext): Sleep {
    const { obj, cfg, world } = this;
    if (effectivelyDead(obj)) return SLEEP_FOREVER;
    this.scanRadius += cfg.radiusGrowRate;
    let finalScan = false;
    if (this.scanRadius >= cfg.finalRadius) {
      this.scanRadius = cfg.finalRadius;
      finalScan = true;
    }
    for (const o of world.services.partition.inRange(obj.pos, this.scanRadius, 'center2d')) {
      if (o === obj || hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying')) continue;
      if (world.relationship(obj.owner, o.owner) !== 'allies') continue; // PartitionFilterRelationship::ALLOW_ALLIES
      if (!cfg.kindOf.some((k) => o.template.kinds.includes(k))) continue;
      stealthOf(o)?.receiveGrant(true); // `receiveGrant()`: active, no frame limit
    }
    if (finalScan) {
      world.destroy(obj.id);
      return SLEEP_FOREVER;
    }
    return 1;
  }

  writeHash(h: HashWriter): void {
    h.f64(this.scanRadius);
  }
}

const grantStealthFactory: ComponentFactory = {
  type: 'grantStealth',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const c = (config ?? {}) as Partial<GrantStealthRuntime>;
    return new GrantStealth(moduleKey(obj, ctx, 'grantStealth'), obj, {
      startRadius: c.startRadius ?? 0,
      finalRadius: c.finalRadius ?? 0,
      radiusGrowRate: c.radiusGrowRate ?? 0,
      kindOf: c.kindOf ?? [],
    }, ctx.world);
  },
};

/** The marker view of an object, or undefined. */
export function grantStealthOf(obj: SimObject | undefined): GrantStealthView | undefined {
  if (obj === undefined) return undefined;
  for (const c of obj.components) if (c.type === 'grantStealth') return c as unknown as GrantStealthView;
  return undefined;
}

export const grantStealthFactories: readonly ComponentFactory[] = [grantStealthFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(GrantStealth);
