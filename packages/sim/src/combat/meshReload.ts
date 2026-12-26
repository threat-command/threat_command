// Owner: 2050 (FI-6a-9, docs/components/perch.md). `meshReload`: the Shrike's reload in flight. An aircraft whose weapon does not return to base (`autoReload: no`) never flies home for ammo; inside
// the Mesh (the weapon bonus condition `condition`, which the aura sets) and in the air it regains one round every `intervalSeconds`, through the weapon slot's `setClipPercentFull`.
//
// The wait counts only inside the Mesh and in the air with a clip that is not full: leaving the Mesh, landing, or a full clip ends the stretch, and a new one starts from zero. The first
// non-full weapon slot (primary first) gets the round. The component polls every `POLL_TICKS` while it has nothing to do and sleeps exactly to the next round while it counts, so an object with
// a full clip costs one wake in ten ticks. State (saved, hashed only while counting): the tick the stretch began. Integer ticks only: no random draw, no float arithmetic beyond one division.

import type { MeshReloadConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { TICKS_PER_SECOND, WEAPON_SLOTS } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { moduleKey, weaponsOf } from './slots';

const POLL_TICKS = 10;

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;

export class MeshReload implements Component {
  readonly type = 'meshReload';
  /** The tick the current stretch (in the Mesh, in the air, a clip not full) began; 0 when there is none. */
  private since = 0;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: MeshReloadConfig, private readonly world: World) {}

  private interval(): number {
    return Math.max(1, Math.round(this.cfg.intervalSeconds * TICKS_PER_SECOND));
  }

  /** The first weapon slot whose clip is not full, with its ammo; null when every clip is full or the object has none. */
  private needy(): { slot: (typeof WEAPON_SLOTS)[number]; remaining: number; clipSize: number } | null {
    const weapons = weaponsOf(this.obj);
    if (weapons === undefined) return null;
    for (const slot of WEAPON_SLOTS) {
      const { remaining, clipSize } = weapons.ammoOf(slot);
      if (clipSize > 0 && remaining < clipSize) return { slot, remaining, clipSize };
    }
    return null;
  }

  private inMesh(): boolean {
    return weaponsOf(this.obj)?.bonusConditions().includes(this.cfg.condition) === true;
  }

  update(ctx: UpdateContext): Sleep {
    const now = ctx.tick;
    if (gone(this.obj)) { this.since = 0; return POLL_TICKS; }
    const need = this.needy();
    if (need === null || this.obj.layer !== 'air' || !this.inMesh()) { this.since = 0; return POLL_TICKS; }
    if (this.since === 0) this.since = now;
    const due = this.since + this.interval();
    if (now < due) return Math.min(POLL_TICKS, due - now);
    // one round: floor(clipSize x percent) must reach remaining + 1, so the percent carries a hair of slack against float rounding
    weaponsOf(this.obj)?.setClipPercentFull(need.slot, (need.remaining + 1) / need.clipSize + 1e-9, false);
    this.since = this.needy() === null ? 0 : now;
    return 1;
  }

  /** The update does not run while the object is disabled, so the stretch it began would count the disabled time and pay a round the moment the object returns: a disable ends the stretch. */
  onDisabledEdge(_ctx: Ctx, _becomingDisabled: boolean): void {
    this.since = 0;
  }

  writeHash(h: HashWriter): void {
    if (this.since === 0) return;
    h.u32(this.since);
  }
}

export const meshReloadFactory: ComponentFactory = {
  type: 'meshReload',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new MeshReload(moduleKey(obj, ctx, 'meshReload'), obj, config as MeshReloadConfig, ctx.world);
  },
};

export const meshReloadFactories: readonly ComponentFactory[] = [meshReloadFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The start tick of the stretch is its own state and is saved.
persistClasses(MeshReload);
