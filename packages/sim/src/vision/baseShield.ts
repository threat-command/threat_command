// Owner: 2050 (docs/plans/base-shield.md, package S1). Base Stealth: the base shield and the breakers that clear it. Spec: docs/components/vision.md "Base shield".
//
//   upgrade.baseShield  on a main building: once the object upgrade it is triggered by completes on that building the ground within `radius` of it is shielded: an enemy of the owner sees it obscured
//                       (vision/index.ts) unless one of its units looks at the cell or a breaker clears the shield for it. The component keeps no state of its own beyond the mux's `executed` flag, which
//                       is the on/off switch: the shield is lost when the building is destroyed or sold (`active` reads its status) and on a change of owner (the upgrade is taken off the object, so
//                       the new owner does not get one and the old owner does not keep it either). Low power, disable, hack and EMP do not touch it.
//   shieldBreaker       on an object the player owns (Satellite Scan's eye, Signals Intercept's relay): while it lives (not under construction, not inside a container), scope `area` clears every
//                       enemy shield whose circle overlaps its own look circle, `all` every enemy shield, for its owner and allies. It has no state; the vision service reads it each step.
//
// Both exist only for content that configures them (parts/u2050.ts), so no other world is touched.

import type { BaseShieldConfig, ShieldBreakerConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, OwnerChangeReason, PlayerIndex, SimObject, UpgradeModuleHandle } from '../contracts';
import { hasStatus } from '../core/status';
import { moduleKey } from '../combat/slots';
import { persistClasses } from '../persist/registry';

/** The mux handle: the upgrade switches the shield on (`executed`); nothing to apply. */
class ShieldUpgrade implements UpgradeModuleHandle {
  executed = false;
  readonly conflictsWith: readonly string[];
  readonly requiresAll: boolean;
  readonly removes: readonly string[];
  constructor(readonly triggeredBy: readonly string[], cfg: BaseShieldConfig) {
    this.conflictsWith = cfg.conflictsWith ?? [];
    this.requiresAll = cfg.requiresAllTriggers === true;
    this.removes = cfg.removesUpgrades ?? [];
  }
  apply(): void {}
}

export class BaseShield implements Component {
  readonly type = 'upgrade.baseShield';
  readonly upgrade: ShieldUpgrade;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: BaseShieldConfig) {
    this.upgrade = new ShieldUpgrade(cfg.triggeredBy, cfg);
  }

  /** True while the shield covers ground: the upgrade has completed on this object, and the object stands (not dying, destroyed, sold or still being built). */
  active(): boolean {
    const s = this.obj.status;
    return this.upgrade.executed && !hasStatus(s, 'dying') && !hasStatus(s, 'destroyed') && !hasStatus(s, 'sold') && !hasStatus(s, 'underConstruction');
  }

  /** A capture takes the shield off (neither side keeps it, docs/plans/base-shield.md "The shield's life"): the object upgrade goes, and the mux handle is reset with it. */
  onOwnerChanged(ctx: Ctx, _from: PlayerIndex, _to: PlayerIndex, _reason: OwnerChangeReason): void {
    for (const u of this.upgrade.triggeredBy) ctx.world.removeObjectUpgrade(this.obj, u);
    this.upgrade.executed = false;
  }

  writeHash(h: HashWriter): void {
    h.bool(this.upgrade.executed);
  }
}

export class ShieldBreaker implements Component {
  readonly type = 'shieldBreaker';

  constructor(readonly key: string, readonly cfg: ShieldBreakerConfig) {}

  writeHash(_h: HashWriter): void {}
}

/** The shield of an object, or undefined. */
export const baseShieldOf = (o: SimObject): BaseShield | undefined => o.components.find((c): c is BaseShield => c.type === 'upgrade.baseShield');
/** The breaker of an object, or undefined. */
export const shieldBreakerOf = (o: SimObject): ShieldBreaker | undefined => o.components.find((c): c is ShieldBreaker => c.type === 'shieldBreaker');

export const baseShieldFactories: readonly ComponentFactory[] = [
  {
    type: 'upgrade.baseShield',
    phase: 'normal',
    status: 'ported',
    create: (obj, config, ctx): Component => new BaseShield(moduleKey(obj, ctx, 'upgrade.baseShield'), obj, config as BaseShieldConfig),
  },
  {
    type: 'shieldBreaker',
    phase: 'normal',
    status: 'ported',
    create: (obj, config, ctx): Component => new ShieldBreaker(moduleKey(obj, ctx, 'shieldBreaker'), config as ShieldBreakerConfig),
  },
];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(ShieldUpgrade, BaseShield, ShieldBreaker);
