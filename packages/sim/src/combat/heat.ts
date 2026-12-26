// Owner: 2050 (faction identity, docs/plans/2050-faction-identity.md section 4.2 and task FI-2). `heat`: Kiln's signature rule. Spec: docs/components/heat.md.
//
// Every shot of the object adds `perShot` heat, up to the cap. After `coolDelaySeconds` without a shot the heat cools `coolPerSecond` a second. The heat reached so far turns on the weapon bonus
// conditions `heat1` .. `heatN` (the object's weapons component holds them; the ruleset's weapon bonus table turns each into damage), so hot fire hits harder. Reaching the cap overheats the object:
// once a second it takes `burnPerSecond` damage (unresistable, no killer) and every other object of its owner that carries `heat` within `splashRadius` takes a share of it: `splashShare`, plus
// `crowdStep` for each other overheated object of the owner inside the same radius, at most the whole burn. The overheat ends when the heat has cooled to `resumeFraction` of the cap.
// With the owner's `coolUpgrade` (Kiln's Defensive mode: Cool defences) the burn and the splash are skipped altogether. The owner's `coolantUpgrade` multiplies the burn and every share by `coolantFactor`; its `heatSinkUpgrade` raises the cap by the fraction `heatSinkCap`.
//
// The seam is the weapons component's `fire` and `forceFire` (wrapped in `onCreate`, the `lattice` precedent: combat/latticeBody.ts), so the shared weapon path is untouched: content that does not
// configure the type registers no factory (parts/u2050.ts) and no object is wrapped. The arithmetic is + - * / and comparisons of squared distances: no transcendental function, so a game replays.

import type { HeatConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DamageInfo, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { playerFactorNamed } from '../player/factors';
import type { WeaponBonus } from './data';
import { flashoversOf } from './flashover';
import { moduleKey } from './slots';
import { DAMAGE_HEALING, isNonHealthDamage } from './damage';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');

/** The heat a snapshot reports: 0 for an object with no heat; else `1 + round(100 * heat / cap)` (1..101), plus 128 while it is overheated. */
export const HEAT_OVERHEATED_BIT = 128;

/** The `heat.cap`, `heat.splash` and `heat.bonus` factors (2050 generals, docs/plans/2050-generals-kiln-build.md section 1.3): named by an owned upgrade, else absent and nothing changes. */
const HEAT_CAP = 'heat.cap';
const HEAT_SPLASH = 'heat.splash';
const HEAT_BONUS = 'heat.bonus';
const HEAT_ARMOUR = 'heat.armour';
/** The most a hit can be cut by heat armour and dug-in armour together. */
const ARMOUR_CEILING = 0.6;
/** The share of health damage a vehicle at its cap shrugs off per unit of `heat.armour`, when the config does not name `armourAtCap`. */
const ARMOUR_AT_CAP_DEFAULT = 0.2;

/** Whether `flags` hold a heat tier condition (`heat1`, `heat2` ..): the weapon is hot. */
function hot(flags: ReadonlySet<string>): boolean {
  for (const f of flags) if (f.length > 4 && f.startsWith('heat') && f.charCodeAt(4) >= 48 && f.charCodeAt(4) <= 57) return true;
  return false;
}

/**
 * `heat.bonus`: while a heat tier is on, the damage field gains `factor - 1` on top of the tier's own rows (1.15 is +15% damage; 1.10 and 1.15 together are +26.5%). `bonus` was computed with the
 * conditions on; a player with no such factor, or a weapon that is not hot, leaves it as it was. Returns `bonus`. Read once per bonus computation.
 */
export function heatBonusBoost(world: World, owner: number, bonus: WeaponBonus, flags: ReadonlySet<string>): WeaponBonus {
  const factor = playerFactorNamed(world, owner, HEAT_BONUS);
  if (factor === undefined || !hot(flags)) return bonus;
  bonus.damage += factor - 1;
  return bonus;
}

/** The heat component of an object, or undefined. */
export function heatOf(o: SimObject): HeatBody | undefined {
  return o.components.find((c): c is HeatBody => c.type === 'heat');
}

/** The byte of the snapshot's `heat` array for an object (see `HEAT_OVERHEATED_BIT`). */
export function heatByte(o: SimObject): number {
  const h = heatOf(o);
  if (h === undefined) return 0;
  return (1 + Math.round((100 * h.heat) / h.cap())) | (h.overheated ? HEAT_OVERHEATED_BIT : 0);
}

export class HeatBody implements Component {
  readonly type = 'heat';
  /** Heat points, 0 to the cap. */
  heat = 0;
  overheated = false;
  /** The tick of the last shot; -1 before the first. */
  private lastShotTick = -1;
  /** The tick the next burn lands on while overheated. */
  private nextBurnTick = 0;
  /** How many of the weapon bonus conditions `heat1`.. are on (the highest tier reached). */
  private tier = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: HeatConfig, private readonly world: World) {}

  /** Wraps the weapons component's two ways to fire (a checkpoint load runs this again on the rebuilt object). */
  onCreate(_ctx: Ctx): void {
    this.startHot();
    this.wrapBody();
    const slot = this.obj.slots.weapons as unknown as { fire(...a: unknown[]): boolean; forceFire(...a: unknown[]): boolean } | undefined;
    if (slot === undefined) return;
    const fire = slot.fire.bind(slot);
    const forceFire = slot.forceFire.bind(slot);
    slot.fire = (...a: unknown[]): boolean => {
      const shot = fire(...a);
      if (shot && !this.flashed(a[1])) this.shotFired();
      return shot;
    };
    slot.forceFire = (...a: unknown[]): boolean => {
      const shot = forceFire(...a);
      if (shot) this.shotFired();
      return shot;
    };
  }

  /**
   * Heat armour (`heat.armour`, vehicles that are not aircraft) and dug-in armour (`deployedArmourAtCap`, any heat object while `deployed`): wraps the body's `attemptDamage` and scales the raw
   * amount before armour by `1 - reduction`, which is the same as scaling the result (so a floor after armour, K6's Unbroken, sees the final amount). Health damage only; it covers the object's own
   * overheat burn and unresistable hits (assumption A2). Both factors are read once per hit. An object with neither is not wrapped.
   */
  private wrapBody(): void {
    const kinds = this.obj.template.kinds;
    const vehicle = kinds.includes('vehicle') && !kinds.includes('aircraft');
    const deployedAt = this.cfg.deployedArmourAtCap ?? 0;
    if (!vehicle && !(deployedAt > 0)) return;
    const slot = this.obj.slots.body as { attemptDamage(info: DamageInfo): void } | undefined;
    if (slot === undefined) return;
    const original = slot.attemptDamage.bind(slot);
    const perUnit = this.cfg.armourAtCap ?? ARMOUR_AT_CAP_DEFAULT;
    slot.attemptDamage = (info: DamageInfo): void => {
      if (!(this.heat > 0) || info.amount <= 0 || info.damageType === DAMAGE_HEALING || isNonHealthDamage(info.damageType)) { original(info); return; }
      let cut = 0;
      if (vehicle) {
        const armour = playerFactorNamed(this.world, this.obj.owner, HEAT_ARMOUR);
        if (armour !== undefined) cut += perUnit * armour;
      }
      if (deployedAt > 0 && hasStatus(this.obj.status, 'deployed')) cut += deployedAt;
      if (!(cut > 0)) { original(info); return; }
      const fraction = Math.min(1, this.heat / this.cap());
      cut = Math.min(ARMOUR_CEILING, cut * fraction);
      original({ ...info, amount: info.amount * (1 - cut) });
    };
  }

  /**
   * `heat.start` (the config's `startFactor`): a new object is born at the named value times its cap. A checkpoint load runs this on the rebuilt object too, and the saved heat overwrites what it
   * sets, so a loaded unit keeps its saved heat. It restarts the cool-down delay as a shot does; the object's first update keeps it awake while it is hot.
   */
  private startHot(): void {
    if (this.cfg.startFactor === undefined) return;
    const f = playerFactorNamed(this.world, this.obj.owner, this.cfg.startFactor);
    if (f === undefined || !(f > 0)) return;
    const cap = this.cap();
    this.heat = Math.min(cap, f * cap);
    this.lastShotTick = this.world.tick;
    this.settle(cap);
  }

  /** Whether a shot at `target` builds no heat: the target is marked by a Flashover (docs/components/flashover.md). A shot at a point is never flashed. */
  private flashed(target: unknown): boolean {
    const t = target as { kind?: string; id?: number } | undefined;
    return t?.kind === 'object' && t.id !== undefined && flashoversOf(this.world)?.marked(t.id, this.world.tick) === true;
  }

  /** The cap now: the base cap, larger with the owner's heat-sink upgrade. */
  cap(): number {
    const base = this.world.players[this.obj.owner]?.upgrades.has(this.cfg.heatSinkUpgrade) === true ? this.cfg.cap * (1 + this.cfg.heatSinkCap) : this.cfg.cap;
    const factor = playerFactorNamed(this.world, this.obj.owner, HEAT_CAP);
    return factor === undefined ? base : base * factor;
  }

  /** The heat one shot short of the cap (Stoke's level): the cap less `perShot`, never below 0. */
  nearCap(): number {
    return Math.max(0, this.cap() - this.cfg.perShot);
  }

  /** Sets the heat directly (a power that cools or stokes a crowd); the overheat follows the new value. */
  setHeat(value: number): void {
    const cap = this.cap();
    this.heat = value < 0 ? 0 : value > cap ? cap : value;
    this.lastShotTick = this.world.tick;
    this.settle(cap);
    this.world.wake(this.obj, this);
  }

  /**
   * A heat input that is not a shot (Kiln's Overdrive, supply/exchange/heat.ts): `amount` heat, which the owner's Coolant scales by `coolantFactor`. It restarts the cool-down delay as a shot does,
   * so the heat holds while the input runs and cools after it stops. Plain arithmetic, no random draw.
   */
  feed(amount: number): void {
    const cap = this.cap();
    const coolant = this.world.players[this.obj.owner]?.upgrades.has(this.cfg.coolantUpgrade) === true;
    this.lastShotTick = this.world.tick;
    this.heat = Math.min(cap, this.heat + amount * (coolant ? this.cfg.coolantFactor : 1));
    this.settle(cap);
    this.world.wake(this.obj, this);
  }

  /**
   * Takes up to `amount` heat off this object (a Stoker pulling it) and returns what it took. It does not restart the cool-down delay; the overheat follows the new value, so a drained object
   * stops burning once it is under `resumeFraction`.
   */
  drain(amount: number): number {
    const took = Math.min(this.heat, amount);
    if (!(took > 0)) return 0;
    this.heat -= took;
    this.settle(this.cap());
    this.world.wake(this.obj, this);
    return took;
  }

  private shotFired(): void {
    const cap = this.cap();
    this.lastShotTick = this.world.tick;
    this.heat = Math.min(cap, this.heat + this.cfg.perShot);
    this.settle(cap);
    this.world.wake(this.obj, this);
  }

  /** Brings the overheat flag and the bonus conditions in step with the heat. */
  private settle(cap: number): void {
    if (!this.overheated && this.heat >= cap) {
      this.overheated = true;
      this.nextBurnTick = this.world.tick + TICKS_PER_SECOND;
    } else if (this.overheated && this.heat <= cap * this.cfg.resumeFraction) {
      this.overheated = false;
    }
    let tier = 0;
    for (const t of this.cfg.tiers) if (this.heat >= cap * t) tier++;
    if (this.overheated) tier = this.cfg.tiers.length;
    if (tier === this.tier) return;
    const weapons = this.obj.slots.weapons;
    for (let i = 1; i <= this.cfg.tiers.length; i++) weapons?.setBonusCondition(`heat${i}`, i === tier);
    this.tier = tier;
  }

  update(ctx: UpdateContext): Sleep {
    if (gone(this.obj)) return SLEEP_FOREVER;
    const cap = this.cap();
    if (this.heat > 0 && ctx.tick - this.lastShotTick >= this.cfg.coolDelaySeconds * TICKS_PER_SECOND) {
      this.heat -= this.cfg.coolPerSecond / TICKS_PER_SECOND;
      if (this.heat < 0) this.heat = 0;
    }
    if (this.overheated && ctx.tick >= this.nextBurnTick) {
      this.nextBurnTick = ctx.tick + TICKS_PER_SECOND;
      this.burn();
    }
    this.settle(cap);
    return this.heat > 0 || this.overheated ? 1 : SLEEP_FOREVER;
  }

  /** One second of overheat: the burn on this object and the shares on the owner's heat objects near it. */
  private burn(): void {
    if (this.cfg.coolUpgrade !== '' && this.world.players[this.obj.owner]?.upgrades.has(this.cfg.coolUpgrade) === true) return; // Cool defences: it runs hot and takes none of it
    const burn = this.cfg.burnPerSecond * (this.world.players[this.obj.owner]?.upgrades.has(this.cfg.coolantUpgrade) === true ? this.cfg.coolantFactor : 1);
    if (!(burn > 0)) return;
    const splash = playerFactorNamed(this.world, this.obj.owner, HEAT_SPLASH); // once per burn, not per neighbour
    if (splash === 0) {
      this.hurt(this.obj, burn);
      return;
    }
    const r2 = this.cfg.splashRadius * this.cfg.splashRadius;
    const near: HeatBody[] = [];
    let others = 0;
    for (const o of this.world.objects()) {
      if (o === this.obj || o.owner !== this.obj.owner || gone(o)) continue;
      const h = heatOf(o);
      if (h === undefined) continue;
      const dx = o.pos.x - this.obj.pos.x;
      const dy = o.pos.y - this.obj.pos.y;
      if (dx * dx + dy * dy > r2) continue;
      near.push(h);
      if (h.overheated) others++;
    }
    const share = splash === undefined ? Math.min(1, this.cfg.splashShare + this.cfg.crowdStep * others) : Math.min(1, this.cfg.splashShare + this.cfg.crowdStep * others) * splash;
    this.hurt(this.obj, burn);
    for (const h of near) h.hurt(h.obj, burn * share); // ascending object id: deterministic when a share kills
  }

  private hurt(target: SimObject, amount: number): void {
    const info: DamageInfo = { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount, weapon: null };
    target.slots.body?.attemptDamage(info);
  }

  writeHash(h: HashWriter): void {
    h.f64(this.heat);
    h.bool(this.overheated);
    h.f64(this.lastShotTick);
    h.f64(this.nextBurnTick);
  }
}

export const heatFactory: ComponentFactory = {
  type: 'heat',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new HeatBody(moduleKey(obj, ctx, 'heat'), obj, config as HeatConfig, ctx.world);
  },
};

export const heatFactories: readonly ComponentFactory[] = [heatFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The heat, the overheat, the shot and burn ticks and the tier are its own state and are saved; the wrapped `fire` and
// `forceFire` are closures that `onCreate` makes again on the rebuilt object.
persistClasses(HeatBody);
