// Owner: WP-C (Milestone 6b). `poisoned` (EA `PoisonedBehavior`, PoisonedBehavior.cpp:73-195) and `cleanupHazard` (EA `CleanupHazardUpdate`, CleanupHazardUpdate.cpp:80-315). Spec: docs/components/hazards.md.
//   - poisoned: a hit of damage type `poison` leaves the victim poisoned: for `PoisonDuration` it takes, every `PoisonDamageInterval`, the amount the poisoner actually dealt, as unresistable
//     damage of death type `poisoned` (so it does not re-infect). A new dose keeps the running damage clock and extends the end. Healing stops it (noticed at the next poison tick: the
//     body has no healing hook, so the module compares the health with what its own last damage left).
//   - cleanupHazard: a unit scans for objects of kind `cleanupHazard` (toxin pools, radiation) within `ScanRange` every `ScanRate` ticks and attacks the closest with its `WeaponSlot` weapon,
//     whose damage is of type `hazardCleanup`. `cleanupArea(pos, range)` (the ambulance's power, WP-A `power.cleanupArea`) makes it sweep an area until it is clean, then return.

import type { CleanupHazardConfig, PoisonedConfig } from '@threat-command/packs/sim';
import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, DamageInfo, HashWriter, ObjectId, PlayerIndex, SimObject, Sleep, UpdateContext, Vec2, World } from '../contracts';
import { makeDamageInfo } from '../combat/damage';
import { bodyOf, moduleKey, weaponsOf } from '../combat/slots';
import { hasStatus } from '../core/status';
import { effectivelyDead, liveObject, parkAi } from '../specialAbility/busy';
import { persistClasses } from '../persist/registry';

export type PoisonedRuntimeConfig = Omit<PoisonedConfig, 'poisonDamageIntervalMs' | 'poisonDurationMs'> & { poisonDamageIntervalTicks: number; poisonDurationTicks: number };
export type CleanupRuntimeConfig = Omit<CleanupHazardConfig, 'scanRateMs'> & { scanRateTicks: number };

class Poisoned implements Component {
  readonly type = 'poisoned';
  private damageTick = 0;
  private stopTick = 0;
  private amount = 0;
  private deathType = 'poisoned';
  /** The player whose dose this is: the ticks name it so a field's poison never hurts that player's side (2050 friendly fire, combat/friendlyFire.ts); kill credit stays unattributed. */
  private laidBy: PlayerIndex | undefined;
  /** The health our last poison damage left, to notice a heal. */
  private expected = -1;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: PoisonedRuntimeConfig, private readonly world: World) {}

  /** EA `onDamage`: a poison hit starts (or renews) the poisoning with the damage it actually dealt. */
  onDamage(_ctx: Ctx, info: DamageInfo): void {
    if (info.damageType !== 'poison') return;
    const { world, cfg } = this;
    const now = world.tick;
    this.amount = bodyOf(this.obj)?.lastDamage.dealt ?? info.amount;
    this.stopTick = now + cfg.poisonDurationTicks;
    // "If we are getting re-poisoned, don't reset the damage counter if running, but do set it if unset"
    this.damageTick = this.damageTick !== 0 ? Math.min(this.damageTick, now + cfg.poisonDamageIntervalTicks) : now + cfg.poisonDamageIntervalTicks;
    this.deathType = info.deathType;
    this.laidBy = info.sourcePlayer ?? info.laidBy;
    this.expected = bodyOf(this.obj)?.health ?? -1;
    world.wake(this.obj, this);
    world.wakeIn(this.obj, this, Math.max(1, this.damageTick - now));
  }

  /** The poisoned status shows as a tint on the client (skin). */
  isPoisoned(): boolean {
    return this.stopTick !== 0;
  }

  update(ctx: UpdateContext): Sleep {
    if (this.stopTick === 0) return SLEEP_FOREVER; // "we aren't poisoned, so nevermind"
    const now = ctx.tick;
    const body = bodyOf(this.obj);
    // healing (the body has no healing hook): the health is above what poison left it at
    if (body !== undefined && this.expected >= 0 && body.health > this.expected + 1e-9 && !effectivelyDead(this.obj)) {
      this.stop();
      return SLEEP_FOREVER;
    }
    if (this.damageTick !== 0 && now >= this.damageTick) {
      // "Not poison, as that will infect us again"
      body?.attemptDamage(makeDamageInfo({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: this.deathType, amount: this.amount, laidBy: this.laidBy }));
      this.damageTick = now + this.cfg.poisonDamageIntervalTicks;
      this.expected = body?.health ?? -1;
    }
    // "unless the poison killed us, then we continue to be a pulsating toxic pus ball"
    if (this.stopTick !== 0 && now >= this.stopTick && !effectivelyDead(this.obj)) {
      this.stop();
      return SLEEP_FOREVER;
    }
    if (effectivelyDead(this.obj)) return SLEEP_FOREVER;
    const next = Math.min(this.damageTick === 0 ? this.stopTick : this.damageTick, this.stopTick);
    return Math.max(1, next - now);
  }

  private stop(): void {
    this.damageTick = 0;
    this.stopTick = 0;
    this.amount = 0;
    this.laidBy = undefined;
    this.expected = -1;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.damageTick);
    h.u32(this.stopTick);
    h.f64(this.amount);
    h.str(this.deathType);
  }
}

/** The cleanup module of an object, or undefined (the ambulance's `power.cleanupArea` calls `cleanupArea` on it). */
export function cleanupOf(o: SimObject): CleanupHazard | undefined {
  return o.components.find((c): c is CleanupHazard => c.type === 'cleanupHazard');
}

export class CleanupHazard implements Component {
  readonly type = 'cleanupHazard';
  private best: ObjectId = 0;
  private nextScan = 0;
  private nextShot = 0;
  private inRange = false;
  private moveRange = 0;
  private pos: Vec2 = { x: 0, y: 0 };
  /** The goal this module last gave the AI; a different goal means somebody else gave an order. */
  private issued = '';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: CleanupRuntimeConfig, private readonly world: World) {}

  private fireRange(): number {
    const w = weaponsOf(this.obj);
    return w === undefined ? 0 : w.rangeOf(this.cfg.weaponSlot);
  }

  /** EA `setCleanupAreaParameters`: sweep `range` around `pos` until clean. */
  cleanupArea(pos: Vec2, range: number): void {
    this.moveRange = range;
    this.pos = { x: pos.x, y: pos.y };
    this.issued = 'follow';
    this.obj.slots.ai?.followPath([this.pos], 'ai');
    this.world.wake(this.obj, this);
  }

  update(_ctx: UpdateContext): Sleep {
    const { obj } = this;
    if (effectivelyDead(obj)) return SLEEP_FOREVER;
    const ai = obj.slots.ai;
    if (this.moveRange > 0 && ai !== undefined) {
      // cleaning an AREA: keep busy while idle; a different order ends the sweep
      if (this.issued !== '' && !this.stillMyOrder(ai)) {
        this.moveRange = 0;
        this.issued = '';
        return 1;
      }
    }
    if (this.nextScan > 0) {
      this.nextScan--;
      this.fireWhenReady();
      return this.sleepFor();
    }
    this.nextScan = this.cfg.scanRateTicks;
    if (this.scanClosestTarget() !== null) this.fireWhenReady();
    else if (this.moveRange > 0 && ai !== undefined && (ai.isIdle() || ai.stateName() === 'behaviour.busy')) {
      // nothing nearby: head back to where the sweep started, then stop
      const dx = obj.pos.x - this.pos.x;
      const dy = obj.pos.y - this.pos.y;
      if (Math.sqrt(dx * dx + dy * dy) < 25) {
        this.moveRange = 0;
        this.issued = '';
      } else {
        this.issued = 'follow';
        ai.followPath([this.pos], 'ai');
      }
    }
    return this.sleepFor();
  }

  /** With nothing tracked, nothing being swept and no reload running there is nothing to do until the next scan. */
  private sleepFor(): Sleep {
    if (this.best !== 0 || this.moveRange > 0 || this.nextShot > 0) return 1;
    const sleep = Math.max(1, this.nextScan);
    this.nextScan -= sleep - 1;
    return sleep;
  }

  private stillMyOrder(ai: NonNullable<SimObject['slots']['ai']>): boolean {
    const g = ai.goal();
    if (this.issued.startsWith('attack:')) return g.kind === 'attackObject' && `attack:${g.target}` === this.issued;
    return ai.lastCommandSource() === 'ai' || g.kind === 'idle' || ai.stateName().startsWith('behaviour');
  }

  private fireWhenReady(): void {
    const { world, obj, cfg } = this;
    let target = liveObject(world, this.best);
    if (target !== undefined && this.moveRange === 0) {
      const dx = target.pos.x - obj.pos.x;
      const dy = target.pos.y - obj.pos.y;
      if (Math.sqrt(dx * dx + dy * dy) < this.fireRange()) {
        this.inRange = true;
      } else if (this.inRange) {
        // "re-evaluate by forcing a new scan"
        this.nextScan = world.rng.int(0, 3);
        this.best = 0;
        if (this.nextScan === 0) {
          this.scanClosestTarget();
          this.nextScan = cfg.scanRateTicks;
          target = undefined;
        }
      } else {
        this.inRange = false;
      }
    }
    if (this.nextShot > 0) {
      this.nextShot--;
      return;
    }
    const ai = obj.slots.ai;
    if (target !== undefined && ai !== undefined && (ai.isIdle() || ai.stateName() === 'behaviour.busy' || this.issued.startsWith('attack:') || this.issued === 'follow')) {
      // "lock it just till the weapon is empty or the attack is done"
      weaponsOf(obj)?.lockWeapon(cfg.weaponSlot, 'temporary');
      const key = `attack:${target.id}`;
      if (this.issued !== key || ai.goal().kind !== 'attackObject') {
        ai.attackObject(target.id);
        this.issued = key;
      }
    }
  }

  private scanClosestTarget(): SimObject | null {
    const { world, obj, cfg } = this;
    const around = this.moveRange > 0 ? { x: this.pos.x, y: this.pos.y, z: 0 } : obj.pos;
    const reach = this.moveRange > 0 ? cfg.scanRange + this.moveRange : cfg.scanRange;
    const found = world.services.partition.closest(around, reach, 'center2d', (o) => !effectivelyDead(o) && o.template.kinds.includes('cleanupHazard'));
    this.best = found === null ? 0 : found.id;
    return found;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.best);
    h.i32(this.nextScan);
    h.i32(this.nextShot);
    h.bool(this.inRange);
    h.f64(this.moveRange);
    h.f64(this.pos.x);
    h.f64(this.pos.y);
    h.str(this.issued);
  }
}

void hasStatus;
void parkAi;

export const poisonedFactory: ComponentFactory = {
  type: 'poisoned',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new Poisoned(moduleKey(obj, ctx, 'poisoned'), obj, config as PoisonedRuntimeConfig, ctx.world);
  },
};

export const cleanupHazardFactory: ComponentFactory = {
  type: 'cleanupHazard',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new CleanupHazard(moduleKey(obj, ctx, 'cleanupHazard'), obj, config as CleanupRuntimeConfig, ctx.world);
  },
};

export const hazardFactories: readonly ComponentFactory[] = [poisonedFactory, cleanupHazardFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Poisoned, CleanupHazard);
