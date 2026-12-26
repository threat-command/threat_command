// Owner: 2050 (generals build, slice U2: the Argent Canopy). `domeShield`: a hard-light dome over the carrier and the friends near it. Spec: docs/components/dome-shield.md.
//
// The dome is one pool of `capacity` points that the carrier owns and every friend inside `radius` shares. It does two things while the pool has charge and the carrier stands finished and online:
//   - It soaks weapon damage aimed at a friend under it. The seam is `World.damage` (core/world.ts), the funnel every hit reaches, which asks `domeSoak` only in a world where some object carries
//     the component (`domeActive`): content that does not configure the type registers no factory (parts/u2050.ts), so no other world pays for the check or changes. A hit is soaked when it is
//     a weapon's health damage from an enemy (healing, unresistable, subdual and status damage, kills with no weapon, and a friend's own shot pass), the victim is a unit (not a structure or a
//     projectile) of the carrier's owner or an ally and stands inside the dome. The pool is charged the armoured amount, so the victim's resistances count against it; a hit larger than the pool is
//     soaked up to the pool and the rest reaches health, scaled in proportion. Several domes over one victim take it in object id order.
//   - It stops incoming missiles and shells at its surface. Each tick the carrier looks for an enemy projectile of `interceptKinds` inside the dome; it is removed at once (a detonation event marks
//     the spot) and drains `interceptCost` from the pool. The dome stops every one it has charge for, not one a beat.
// The client reads it as `VisionService.domes()` (`DomeView`), not as a base shield, and is told three events (rule R7 of the spec): `domeSoaked` (one per dome per tick, told by `domeFlush` at the end of the
// step), `domeBroken` and `domeRestored`. They are output only: not hashed, no random number.
// The pool is read lazily like the Sabre's Aegis (combat/shield.ts): its state is the value at the last dent and the tick of it, and the refill (`rechargePerSecond` after `delaySeconds` without a
// dent) is computed from the clock. Nothing here draws a random number; the arithmetic is + - * / and comparisons, and the distance is the exact `Math.sqrt`.

import type { DomeShieldConfig } from '@threat-command/packs/sim';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import type { Component, ComponentFactory, Ctx, DamageInfo, DomeView, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, Vec3, World } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { DAMAGE_HEALING, DAMAGE_UNRESISTABLE, isNonHealthDamage } from './damage';
import { emitWeaponDetonated } from './detonation';
import { moduleKey } from './slots';
import type { LaunchableProjectile } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');
const offline = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

// persist: derived - the carriers of each world, entered by each component's `onCreate` (a load runs it again on every rebuilt object). Ids, not components: a load replaces the component with its restored copy.
const carriers = new WeakMap<World, Set<ObjectId>>();

/** True when some object of this world carries the component. */
export function domeActive(world: World): boolean {
  return carriers.has(world);
}

class DomeShield implements Component {
  readonly type = 'domeShield';
  /** The pool as it stood at the last dent (the capacity before the first). */
  private pool: number;
  /** The tick of the last dent; -1 before the first. */
  private hitTick = -1;
  /** The pool reached 0 and `domeRestored` has not been told yet. */
  private broken = false;
  // The tick's own events, told at its end by `domeFlush`: the points soaked (all hits, one event), where the first shooter's line meets the surface, and a break. Empty between ticks.
  private soaked = 0;
  private soakAt: Vec3 | null = null;
  private breakTold = false;
  /** 2050 Stand Fast (combat/standFast.ts): 2 while the power doubles the capacity, 1 otherwise. Hashed only while it is not 1. */
  private scale = 1;

  constructor(readonly key: string, readonly obj: SimObject, readonly cfg: DomeShieldConfig, private readonly world: World) {
    this.pool = cfg.capacity;
  }

  onCreate(_ctx: Ctx): void {
    let set = carriers.get(this.world);
    if (set === undefined) carriers.set(this.world, (set = new Set()));
    set.add(this.obj.id);
  }

  onDestroy(_ctx: Ctx): void {
    carriers.get(this.world)?.delete(this.obj.id);
  }

  onBuildComplete(_ctx: Ctx): void {
    this.world.wake(this.obj, this);
  }

  /** The dome stands: its carrier is finished, alive and online. A dome that stands may still have an empty pool. */
  up(): boolean {
    return !gone(this.obj) && !offline(this.obj);
  }

  /** The pool's maximum now: the configured capacity, times `scale`. */
  capacity(): number {
    return this.cfg.capacity * this.scale;
  }

  /** True while Stand Fast has the capacity doubled. */
  scaled(): boolean {
    return this.scale !== 1;
  }

  /**
   * Stand Fast (docs/components/stand-fast.md): sets the capacity to `scale` times the configured one. The pool at `tick` is multiplied by the same ratio, so its share of the capacity does not
   * change, and the refill carries on from there: a pool still waiting out its delay waits the rest of it, one already refilling refills at the same rate from the new value.
   */
  setScale(scale: number, tick: number): void {
    if (scale === this.scale) return;
    const ratio = scale / this.scale;
    const delay = Math.round(this.cfg.delaySeconds * TICKS_PER_SECOND);
    const wait = Math.max(0, this.hitTick + delay - tick);
    const dented = this.pool < this.capacity(); // a full pool has no refill to carry on (and its hit tick says nothing)
    this.pool = this.current(tick) * ratio;
    this.scale = scale;
    if (dented) this.hitTick = tick + wait - delay; // the refill starts `wait` ticks from now, as it would have
  }

  /** The pool at `tick`: the value of the last dent plus the refill since `delaySeconds` after it. */
  current(tick: number): number {
    const capacity = this.capacity();
    if (this.pool >= capacity) return capacity;
    const start = this.hitTick + Math.round(this.cfg.delaySeconds * TICKS_PER_SECOND);
    if (tick <= start) return this.pool;
    return Math.min(capacity, this.pool + (this.cfg.rechargePerSecond * (tick - start)) / TICKS_PER_SECOND);
  }

  /** The pool now as a share of the capacity (0..1): what a client would draw as the dome's strength. */
  fraction(): number {
    return this.current(this.world.tick) / this.capacity();
  }

  /** The dome's reach and strength for the client: the carrier's cell is the caller's business. */
  radius(): number {
    return this.cfg.radius;
  }

  private dent(tick: number, left: number): void {
    this.pool = left;
    this.hitTick = tick;
  }

  /** Is `o` under this dome: a unit of the carrier's side that stands inside the radius. */
  covers(o: SimObject): boolean {
    if (o.owner === 0 || gone(o)) return false;
    if (o.owner !== this.obj.owner && this.world.relationship(this.obj.owner, o.owner) !== 'allies') return false;
    const kinds = o.template.kinds;
    if (kinds.includes('structure') || kinds.includes('projectile')) return false;
    const dx = o.pos.x - this.obj.pos.x;
    const dy = o.pos.y - this.obj.pos.y;
    return Math.sqrt(dx * dx + dy * dy) <= this.cfg.radius;
  }

  /** Takes up to `armoured` from the pool at `tick`; returns what it took. */
  take(tick: number, armoured: number): number {
    this.settle(tick);
    const have = this.current(tick);
    if (!(have > 0)) { this.dent(tick, 0); return 0; } // a hit on an empty dome starts its delay again, as on the Aegis: sustained fire keeps it down
    const taken = Math.min(have, armoured);
    this.dent(tick, have - taken);
    if (!(have - taken > 0)) { this.broken = true; this.breakTold = true; }
    return taken;
  }

  /** A dome that was broken and has charge again tells `domeRestored` (the first tick that is so). */
  private settle(tick: number): void {
    if (!this.broken || !(this.current(tick) > 0)) return;
    this.broken = false;
    this.world.emit({ type: 'domeRestored', dome: this.obj.id });
  }

  /** A hit the dome soaked: `amount` points of the pool, from `source` (its place fixes where the hit lands on the surface). */
  noteSoak(amount: number, source: SimObject | undefined): void {
    if (!(amount > 0)) return;
    if (this.soaked === 0 && source !== undefined) {
      const dx = source.pos.x - this.obj.pos.x;
      const dy = source.pos.y - this.obj.pos.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 0) this.soakAt = { x: this.obj.pos.x + (dx / d) * this.cfg.radius, y: this.obj.pos.y + (dy / d) * this.cfg.radius, z: this.obj.pos.z };
    }
    this.soaked += amount;
  }

  /** The end of the tick: tells what the dome soaked and whether it broke (in that order), and clears them. */
  flush(): void {
    if (this.soaked > 0) {
      this.world.emit(this.soakAt === null ? { type: 'domeSoaked', dome: this.obj.id, amount: this.soaked } : { type: 'domeSoaked', dome: this.obj.id, amount: this.soaked, pos: this.soakAt });
      this.soaked = 0;
      this.soakAt = null;
    }
    if (this.breakTold) {
      this.breakTold = false;
      this.world.emit({ type: 'domeBroken', dome: this.obj.id });
    }
  }

  update(_ctx: UpdateContext): Sleep {
    if (gone(this.obj)) return SLEEP_FOREVER; // a building-style start: `onBuildComplete` wakes it; a dead carrier has no dome
    if (offline(this.obj)) return 1;
    const tick = this.world.tick;
    this.settle(tick);
    if (!(this.current(tick) > 0)) return 1;
    const found: SimObject[] = [];
    for (const other of this.world.services.partition.inRange(this.obj.pos, this.cfg.radius, 'center2d')) {
      if (other === this.obj || gone(other)) continue;
      const kinds = other.template.kinds;
      if (!this.cfg.interceptKinds.some((k) => kinds.includes(k))) continue;
      if (this.world.relationship(this.obj.owner, other.owner) !== 'enemies') continue;
      const dx = other.pos.x - this.obj.pos.x;
      const dy = other.pos.y - this.obj.pos.y;
      if (Math.sqrt(dx * dx + dy * dy) > this.cfg.radius) continue;
      found.push(other);
    }
    found.sort((a, b) => a.id - b.id);
    for (const shot of found) {
      if (!(this.current(tick) > 0)) break;
      this.take(tick, this.cfg.interceptCost);
      const weaponId = (shot.slots.projectile as LaunchableProjectile | undefined)?.weaponId;
      if (weaponId !== undefined && weaponId !== '') emitWeaponDetonated(this.world, weaponId, null, shot.pos);
      this.world.destroy(shot.id);
    }
    return 1;
  }

  writeHash(h: HashWriter): void {
    if (this.hitTick < 0 && this.scale === 1 && this.pool === this.cfg.capacity) return; // never dented and untouched by Stand Fast: hashes as it always did
    h.f64(this.pool);
    h.f64(this.hitTick);
    if (this.scale !== 1) h.f64(this.scale);
  }
}

export const domeShieldFactory: ComponentFactory = {
  type: 'domeShield',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new DomeShield(moduleKey(obj, ctx, 'domeShield'), obj, config as DomeShieldConfig, ctx.world);
  },
};

export const domeShieldFactories: readonly ComponentFactory[] = [domeShieldFactory];

/** The standing domes of a world in ascending carrier id (a dome whose carrier is dead, unfinished or offline stands no more). */
function standing(world: World): DomeShield[] {
  const ids = carriers.get(world);
  if (ids === undefined) return [];
  const out: DomeShield[] = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    const d = world.get(id)?.components.find((c): c is DomeShield => c instanceof DomeShield);
    if (d !== undefined && d.up()) out.push(d);
  }
  return out;
}

/** The dome `o` carries as the client draws it, or null when it carries none or it does not stand (its carrier is dead, unfinished or offline). */
export function domeViewOf(o: SimObject): DomeView | null {
  const d = o.components.find((c): c is DomeShield => c instanceof DomeShield);
  if (d === undefined || !d.up()) return null;
  return { id: o.id, owner: o.owner, x: o.pos.x, y: o.pos.y, radius: d.radius(), charge: d.fraction(), ...(d.scaled() ? { capacity: d.capacity() } : {}) };
}

/** Stand Fast (combat/standFast.ts): sets the capacity of the dome `o` carries to `scale` times its configured one. Does nothing when `o` carries no dome. */
export function domeScaleOf(o: SimObject, scale: number, tick: number): void {
  o.components.find((c): c is DomeShield => c instanceof DomeShield)?.setScale(scale, tick);
}

/** The end of a tick (`World.step`, only in a world that has a dome): every dome tells what it soaked this tick, in one event, and whether it broke. In carrier id order. */
export function domeFlush(world: World): void {
  for (const d of standing(world)) d.flush();
}

/** The dome pool `o` holds now, or undefined when it carries no dome (a scenario check reads it as the object's `shield`). */
export function domePoolOf(o: SimObject, tick: number): number | undefined {
  return o.components.find((c): c is DomeShield => c instanceof DomeShield)?.current(tick);
}

/**
 * The damage that reaches `victim` after the domes over it have taken their share: the same hit with a smaller amount, or null when the domes took all of it. Called by `World.damage` first, only
 * in a world that has a dome, so a hit that no dome concerns comes back as it is.
 */
export function domeSoak(world: World, victim: SimObject, info: DamageInfo): DamageInfo | null {
  if (info.weapon === null || info.amount <= 0 || info.damageType === DAMAGE_HEALING || info.damageType === DAMAGE_UNRESISTABLE || info.damageType === 'disarm' || isNonHealthDamage(info.damageType)) return info;
  const by = info.sourcePlayer ?? null;
  if (by === null || world.relationship(victim.owner, by) !== 'enemies') return info; // a friend's shot and the environment's pass; the dome stands against enemies
  const over = standing(world).filter((d) => d.covers(victim));
  if (over.length === 0) return info;
  const slot = victim.slots.body as { armorAdjust?(type: string, amount: number): number } | undefined;
  const armoured = slot?.armorAdjust === undefined ? info.amount : slot.armorAdjust(info.damageType, info.amount);
  if (!(armoured > 0)) return info;
  let left = armoured;
  const source = info.source === null ? undefined : world.get(info.source);
  for (const d of over) {
    const taken = d.take(world.tick, left);
    d.noteSoak(taken, source);
    left -= taken;
    if (!(left > 0)) return null;
  }
  return { ...info, amount: info.amount * (left / armoured) };
}

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The pool and the dent tick are its own state and are saved; a load runs `onCreate` again, which marks the rebuilt world.
persistClasses(DomeShield);
