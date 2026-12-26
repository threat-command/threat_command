// Owner: 2050 (Null Directive, docs/skins/2050/null-directive.md, the Auger). `drillFeed`: each shot the object fires at a structure feeds its owner's grid. While that lasts, `supply` power is
// added to the owner's supply (the economy's supply seam, `economy.upkeep` with a negative draw, as the Herald's supply is); each further shot at a structure holds it for `seconds` more
// from that shot. It ends at the last of those seconds, at the object's death or destruction, and when the object changes owner (`releaseEconomy`, before the owner is switched).
//
// The seam is the weapons component's `fire` (wrapped in `onCreate`, the `heat` precedent, combat/heat.ts). Content that does not configure the type registers no factory (parts/u2050.ts).
// State (saved, hashed only while feeding): whether the supply is on and the tick it ends. No random draw.

import type { DrillFeedConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import type { EconomyContributor } from '../player/economy';
import { persistClasses } from '../persist/registry';
import { moduleKey } from '../combat/slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

class DrillFeed implements Component, EconomyContributor {
  readonly type = 'drillFeed';
  /** The supply is on for this object now. */
  private feeding = false;
  /** The tick the supply ends, while it is on. */
  private until = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: DrillFeedConfig, private readonly world: World) {}

  /** Wraps the weapons component's `fire` (a checkpoint load runs this again on the rebuilt object). */
  onCreate(_ctx: Ctx): void {
    const slot = this.obj.slots.weapons as unknown as { fire(...a: unknown[]): boolean } | undefined;
    if (slot === undefined) return;
    const fire = slot.fire.bind(slot);
    slot.fire = (...a: unknown[]): boolean => {
      const shot = fire(...a);
      if (shot && this.atStructure(a[1])) this.drilled();
      return shot;
    };
  }

  /** The shot's target is a structure (an object, not a point). */
  private atStructure(target: unknown): boolean {
    const t = target as { kind?: string; id?: number } | undefined;
    if (t?.kind !== 'object' || t.id === undefined) return false;
    const o = this.world.get(t.id as ObjectId);
    return o !== undefined && !gone(o) && o.template.kinds.includes('structure');
  }

  private drilled(): void {
    this.until = this.world.tick + Math.max(1, Math.round(this.cfg.seconds * TICKS_PER_SECOND));
    if (!this.feeding && !gone(this.obj)) {
      this.feeding = true;
      this.world.services.economy.upkeep(this.obj.owner, -this.cfg.supply, true);
    }
    this.world.wake(this.obj, this);
  }

  update(ctx: UpdateContext): Sleep {
    if (!this.feeding) return SLEEP_FOREVER;
    if (gone(this.obj) || ctx.tick >= this.until) { this.stop(); return SLEEP_FOREVER; }
    return 1;
  }

  /** Takes the supply off the owner it was put on. Safe to call again. */
  private stop(): void {
    if (!this.feeding) return;
    this.feeding = false;
    this.world.services.economy.upkeep(this.obj.owner, -this.cfg.supply, false);
  }

  releaseEconomy(): void { this.stop(); }
  onDie(): void { this.stop(); }
  onDestroy(): void { this.stop(); }

  writeHash(h: HashWriter): void {
    h.bool(this.feeding);
    if (this.feeding) h.u32(this.until);
  }
}

export const drillFeedFactory: ComponentFactory = {
  type: 'drillFeed',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new DrillFeed(moduleKey(obj, ctx, 'drillFeed'), obj, config as DrillFeedConfig, ctx.world);
  },
};

export const drillFeedFactories: readonly ComponentFactory[] = [drillFeedFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The supply state is its own and is saved; the economy totals are saved with the player.
persistClasses(DrillFeed);
