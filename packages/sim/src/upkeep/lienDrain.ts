// Owner: 2050 (Null Directive, docs/plans/2050-generals-null-build.md section 1.6, the Lien). `lienDrain`: each shot the object fires at an enemy structure holds a drain of
// `floor(drain × tap.take)` power for `seconds` after that shot: demand on the structure's owner and supply to the Lien's owner, moved with `economy.upkeep` exactly as the Tap's
// `reconcilePower` does (a take of m is demand m on the victim and supply m for the Lien's owner; a give-back is the reverse). A shot at another owner's structure moves the hold; a shot at the
// same owner's restarts the clock. It ends at the last of those seconds, at the object's death or destruction, and when the object changes owner (`releaseEconomy`, before the owner is
// switched). The weapon does no damage (the content gives it none), so attack orders, auto-acquire, the AI and a range bonus work as for any gun.
//
// Against an owner whose grid makes nothing (the Fray have none) nothing is taken and nothing is fed (assumption A5): the Lien's owner is not paid with power nobody makes.
//
// The seam is the weapons component's `fire` (wrapped in `onCreate`, as `drillFeed` does). Content that does not configure the type registers no factory (parts/u2050.ts). `tap.take` is read
// with `playerFactorNamed`, so a Lien whose owner holds no naming upgrade runs no float operation. State (saved, hashed only while holding): the amount held, the player it is taken from, the
// player it feeds and the tick it ends. No random draw.

import type { LienDrainConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import type { EconomyContributor } from '../player/economy';
import { playerFactorNamed } from '../player/factors';
import { persistClasses } from '../persist/registry';
import { moduleKey } from '../combat/slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

class LienDrain implements Component, EconomyContributor {
  readonly type = 'lienDrain';
  /** The power held now (0: none). */
  held = 0;
  /** The player it is taken from, and the player it feeds, while it is held. */
  private from = 0;
  private to = 0;
  /** The tick the hold ends, while it is held. */
  private until = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: LienDrainConfig, private readonly world: World) {}

  /** Wraps the weapons component's `fire` (a checkpoint load runs this again on the rebuilt object). */
  onCreate(_ctx: Ctx): void {
    const slot = this.obj.slots.weapons as unknown as { fire(...a: unknown[]): boolean } | undefined;
    if (slot === undefined) return;
    const fire = slot.fire.bind(slot);
    slot.fire = (...a: unknown[]): boolean => {
      const shot = fire(...a);
      if (shot) this.shotAt(a[1]);
      return shot;
    };
  }

  /** The shot's target if it is a live enemy structure of an owner with a grid, else undefined. */
  private victim(target: unknown): SimObject | undefined {
    const t = target as { kind?: string; id?: number } | undefined;
    if (t?.kind !== 'object' || t.id === undefined) return undefined;
    const o = this.world.get(t.id as ObjectId);
    if (o === undefined || gone(o) || !o.template.kinds.includes('structure')) return undefined;
    if (this.world.relationship(this.obj.owner, o.owner) !== 'enemies') return undefined;
    if ((this.world.players[o.owner]?.energyProduction ?? 0) <= 0) return undefined; // no grid to drain
    return o;
  }

  private shotAt(target: unknown): void {
    const o = this.victim(target);
    if (o === undefined || gone(this.obj)) return;
    const take = playerFactorNamed(this.world, this.obj.owner, 'tap.take');
    const amount = Math.floor(take === undefined ? this.cfg.drain : this.cfg.drain * take);
    if (this.held !== 0 && (this.from !== o.owner || this.held !== amount)) this.stop();
    if (this.held === 0 && amount > 0) {
      this.from = o.owner;
      this.to = this.obj.owner;
      this.held = amount;
      const economy = this.world.services.economy;
      economy.upkeep(this.from, amount, true);
      economy.upkeep(this.to, -amount, true);
    }
    if (this.held !== 0) {
      this.until = this.world.tick + Math.max(1, Math.round(this.cfg.seconds * TICKS_PER_SECOND));
      this.world.wake(this.obj, this);
    }
  }

  update(ctx: UpdateContext): Sleep {
    if (this.held === 0) return SLEEP_FOREVER;
    if (gone(this.obj) || ctx.tick >= this.until) { this.stop(); return SLEEP_FOREVER; }
    return 1;
  }

  /** Gives the power back to the player it was taken from and takes it off the one it fed. Safe to call again. */
  private stop(): void {
    if (this.held === 0) return;
    const economy = this.world.services.economy;
    economy.upkeep(this.from, this.held, false);
    economy.upkeep(this.to, -this.held, false);
    this.held = 0;
  }

  releaseEconomy(): void { this.stop(); }
  onDie(): void { this.stop(); }
  onDestroy(): void { this.stop(); }

  writeHash(h: HashWriter): void {
    h.u32(this.held);
    if (this.held !== 0) {
      h.u8(this.from);
      h.u8(this.to);
      h.u32(this.until);
    }
  }
}

export const lienDrainFactory: ComponentFactory = {
  type: 'lienDrain',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new LienDrain(moduleKey(obj, ctx, 'lienDrain'), obj, config as LienDrainConfig, ctx.world);
  },
};

export const lienDrainFactories: readonly ComponentFactory[] = [lienDrainFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The hold is its own state and is saved; the economy totals are saved with the player.
persistClasses(LienDrain);
