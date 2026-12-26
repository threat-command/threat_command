// Owner: 2050 (FI-7 A1, docs/components/drop-site.md). `power.dropSite`: the target condition of a point power whose creation list (`power.spawn`) lands a structure (Relay Drop's pylon). It makes
// nothing and keeps no state. The press is refused `illegalLocation` unless the point is a legal spot for `template`: the terrain and the overlap (`isLegalToBuild` with those two checks; the
// build radius and the shroud are not asked, since the power lands anywhere). The verdict is `targetVerdict`, which `powerTargetVerdict` asks for the control bar, the sim and the AI alike, so a
// spot the AI picks is a spot the sim accepts. The point is read before any lookup: it comes from a replay or the network, so a missing or non-finite one is `invalidTarget`.
//
// No random draw, no trig, no state: nothing is hashed.

import type { DropSiteConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, HashWriter, PowerTarget, SimObject, World } from '../contracts';
import { isLegalToBuild } from '../construction/placement';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;

export class DropSite implements Component, SpecialPowerUpdate {
  readonly type = 'power.dropSite';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: DropSiteConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    const { obj, world, cfg } = this;
    if (gone(obj) || (obj.disabled[0] ?? 0) !== 0 || world.content.template(cfg.template) === undefined) return 'invalidTarget';
    const p = target.pos;
    if (target.obj !== undefined || p === undefined || p === null || typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x + p.y)) return 'invalidTarget';
    return isLegalToBuild(world, null, cfg.template, { x: p.x, y: p.y }, 0, ['terrain', 'noOverlap']) === 'ok' ? null : 'illegalLocation';
  }

  /** The creation list does the work; this only answers whether the power is served for this target. */
  initiate(power: string, target: PowerTarget): boolean {
    return this.targetVerdict(power, target) === null;
  }

  writeHash(_h: HashWriter): void { /* stateless */ }
}

export const dropSiteFactory: ComponentFactory = {
  type: 'power.dropSite',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const c = new DropSite(moduleKey(obj, ctx, 'power.dropSite'), obj, config as DropSiteConfig, ctx.world);
    addSpecialPowerUpdate(obj, c);
    return c;
  },
};

export const dropSiteFactories: readonly ComponentFactory[] = [dropSiteFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). It holds no state of its own; the update slot is rebuilt with the object.
persistClasses(DropSite);
