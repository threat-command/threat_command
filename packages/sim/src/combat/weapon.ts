// Owner: WP-C. One weapon's runtime: ammo, status and the frame schedule (EA Weapon.cpp `Weapon` class: `getStatus` 2760,
// `reloadWithBonus` 1901, `privateFireWeapon` 2481, `getDelayBetweenShots` 499, `getClipReloadTime` 517, range tests 2159).
// The pure rules live here so tests and ports can read them in one place; `weaponSet.ts` wires them to an object.
// Spec: docs/components/weapon.md

import type { HashWriter, Rng, WeaponSlot } from '../contracts';
import type { WeaponDef } from '../contracts';
import { scatterTargetsOf, shotsPerBarrelOf } from './data';
import type { WeaponBonus } from './data';
import type { WeaponStatus } from './slots';
import { persistClasses } from '../persist/registry';

/** Ammo of an unlimited clip (EA `0x7fffffff`). */
export const UNLIMITED_AMMO = 0x7fffffff;

/** EA `RATIONALIZE_ATTACK_RANGE` (Weapon.cpp:79): ranges are undersized by a quarter pathfind cell so goals are not on the edge. */
export const RANGE_UNDERSIZE = 2.5;

/** Effective maximum attack range: `max(0, range * rangeBonus - 2.5)` (Weapon.cpp:461). */
export function effectiveRange(def: WeaponDef, bonus: WeaponBonus): number {
  const r = def.range * bonus.range - RANGE_UNDERSIZE;
  return r < 0 ? 0 : r;
}

/** Effective minimum attack range: `max(0, minRange - 2.5)` (Weapon.cpp:478). */
export function effectiveMinRange(def: WeaponDef): number {
  const r = def.minRange - RANGE_UNDERSIZE;
  return r < 0 ? 0 : r;
}

/** Range test on a bounding-circle gap: not closer than the minimum, not farther than the maximum (Weapon.cpp:2159). */
export function gapInRange(gap: number, def: WeaponDef, bonus: WeaponBonus): boolean {
  const max = effectiveRange(def, bonus);
  const min = effectiveMinRange(def);
  const d2 = gap * gap;
  if (d2 < min * min) return false;
  return d2 <= max * max;
}

/**
 * Ticks between two shots of a clip. A range [min, max] draws a uniform integer from the logic RNG (a single value
 * draws nothing); the rate-of-fire bonus DIVIDES, and the result is floored (Weapon.cpp:499). Mutation 9 multiplies.
 */
export function delayBetweenShots(def: WeaponDef, bonus: WeaponBonus, rng: Rng): number {
  const raw = def.delayMinTicks === def.delayMaxTicks ? def.delayMinTicks : rng.int(def.delayMinTicks, def.delayMaxTicks);
  return Math.floor(raw / bonus.rateOfFire);
}

/** Ticks to reload a spent clip: `floor(clipReloadTicks / rateOfFire)` (Weapon.cpp:517). */
export function clipReloadDelay(def: WeaponDef, bonus: WeaponBonus): number {
  return Math.floor(def.clipReloadTicks / bonus.rateOfFire);
}

export class Weapon {
  ammo: number;
  /** Tick from which the weapon may fire again. */
  whenCanFireAgain = 0;
  /** Tick the pre-attack delay ends (0 = none running). */
  whenPreAttackFinished = 0;
  lastFireTick = -1;
  /** What the weapon is waiting for while `tick < whenCanFireAgain`. */
  private waiting: 'betweenShots' | 'reloading' = 'reloading';
  curBarrel = 0;
  shotsForBarrel: number;
  consecutiveShotsAtTarget = 0;
  lastTargetId = 0;
  /** EA `m_scatterTargetsUnused`: the indices of the scatter targets this clip has not used yet; every reload refills it. */
  scatterUnused: number[] = [];

  constructor(readonly slot: WeaponSlot, public def: WeaponDef) {
    this.ammo = def.clipSize > 0 ? def.clipSize : UNLIMITED_AMMO;
    this.shotsForBarrel = shotsPerBarrelOf(def);
    this.rebuildScatterTargets();
  }

  /** EA `rebuildScatterTargets`: every target of the pattern is available again. */
  rebuildScatterTargets(): void {
    const n = scatterTargetsOf(this.def).targets.length;
    this.scatterUnused = [];
    for (let i = 0; i < n; i++) this.scatterUnused.push(i);
  }

  /**
   * EA `privateFireWeapon` (Weapon.cpp:2608): this shot's offset from the pattern, or null when the clip has used every target (or the weapon has none). A random unused target is
   * drawn (one logic RNG value, also when a single one is left), scaled by `ScatterTargetScalar`, and removed by moving the last one into its place.
   */
  takeScatterOffset(rng: Rng): { x: number; y: number } | null {
    const n = this.scatterUnused.length;
    if (n === 0) return null;
    const { scalar, targets } = scatterTargetsOf(this.def);
    const pick = rng.int(0, n - 1);
    const index = this.scatterUnused[pick] as number;
    this.scatterUnused[pick] = this.scatterUnused[n - 1] as number;
    this.scatterUnused.pop();
    const t = targets[index];
    return t === undefined ? null : { x: t.x * scalar, y: t.y * scalar };
  }

  /**
   * Milestone 7 (live content, docs/components/live-content.md): the weapon reads `def` from now on, because a set reference was swapped to another
   * definition or the definition it holds changed in place. Ammo, the fire gate, the barrel and the target counters all stay (EA's `Weapon` keeps them
   * when its template pointer changes); only an ammo count that no longer fits the clip is brought back to it.
   */
  rebindDef(def: WeaponDef): void {
    this.def = def;
    if (this.scatterUnused.some((i) => i >= scatterTargetsOf(def).targets.length)) this.rebuildScatterTargets(); // a pattern that shrank
    // an unlimited clip counts down from EA's 0x7fffffff like any other, so "unlimited" is "far above any clip"; only a change between unlimited and limited
    // touches the count (a shrunk clip keeps the rounds it has until the next reload, so a revert finds them as it left them)
    const unlimited = this.ammo > UNLIMITED_AMMO / 2;
    if (def.clipSize > 0) {
      if (unlimited) this.ammo = def.clipSize;
    } else if (!unlimited && this.ammo > 0) this.ammo = UNLIMITED_AMMO;
  }

  /** EA `getStatus`: pre-attack first, then the fire gate, then ammo. */
  status(now: number): WeaponStatus {
    if (now < this.whenPreAttackFinished) return 'preAttack';
    if (this.ammo <= 0 && this.whenCanFireAgain === UNLIMITED_AMMO) return 'outOfAmmo';
    if (now >= this.whenCanFireAgain) return this.ammo > 0 ? 'ready' : 'outOfAmmo';
    return this.waiting;
  }

  /** EA `reloadWithBonus`: refill the clip and wait `clipReloadDelay` (0 when loaded instantly). */
  reload(now: number, bonus: WeaponBonus, instantly: boolean): void {
    this.ammo = this.def.clipSize > 0 ? this.def.clipSize : UNLIMITED_AMMO;
    this.rebuildScatterTargets();
    this.waiting = 'reloading';
    this.whenCanFireAgain = now + (instantly ? 0 : clipReloadDelay(this.def, bonus));
  }

  /**
   * Book-keeping after a shot has gone out (Weapon.cpp:2641-2693): spend a round; an empty clip reloads when the
   * weapon auto-reloads (R3: the reload starts after the LAST shot of a clip, mutation 8 skips it) and otherwise stays
   * empty; a non-empty clip waits the delay between shots. Only `AutoReloadsClip = Yes` reloads by itself (`getAutoReloadsClip`):
   * a `returnToBase` weapon (Raptor, MiG) stays empty until its jet reloads at an airfield (`setClipPercentFull`).
   * Returns true when the clip was reloaded by this shot (the temporary weapon lock is released then, Object.cpp:1491).
   */
  afterShot(now: number, bonus: WeaponBonus, rng: Rng, barrelCount: number): boolean {
    this.lastFireTick = now;
    this.ammo--;
    this.shotsForBarrel--;
    if (this.shotsForBarrel <= 0) {
      this.curBarrel = barrelCount > 0 ? (this.curBarrel + 1) % barrelCount : 0;
      this.shotsForBarrel = shotsPerBarrelOf(this.def);
    }
    if (this.ammo <= 0) {
      if (this.def.autoReload === 'yes') {
        this.reload(now, bonus, false);
        return true;
      }
      this.whenCanFireAgain = UNLIMITED_AMMO;
    } else {
      this.waiting = 'betweenShots';
      this.whenCanFireAgain = now + delayBetweenShots(this.def, bonus, rng);
    }
    return false;
  }

  /** 2050 (the Interceptor's point defence): rounds a clip weapon can give up now. A clip being reloaded counts as none (`reload` refills the count at once and gates the weapon until the delay ends). */
  roundsReady(now: number): number {
    return this.def.clipSize > 0 && this.ammo > 0 && this.status(now) !== 'reloading' ? this.ammo : 0;
  }

  /**
   * 2050: spends one round of the clip without a shot (an interception) and returns whether there was one. The clip is spent as a shot spends it: the last round starts the normal clip reload
   * (a weapon that does not auto-reload stays empty); a clip that still holds rounds keeps its fire gate, so the next shot is not delayed.
   */
  spendRound(now: number, bonus: WeaponBonus): boolean {
    if (this.roundsReady(now) <= 0) return false;
    this.ammo--;
    if (this.ammo <= 0) {
      if (this.def.autoReload === 'yes') this.reload(now, bonus, false);
      else this.whenCanFireAgain = UNLIMITED_AMMO;
    }
    return true;
  }

  /**
   * EA `setClipPercentFull` (Weapon.cpp:1869): raises the clip to `floor(clipSize x percent)` rounds (lowers it too when `allowReduction`) and
   * makes the weapon ready at once. A jet reloading at an airfield calls this every tick with the share of the reload time that has passed.
   */
  setClipPercentFull(now: number, percent: number, allowReduction: boolean): void {
    if (this.def.clipSize === 0) return;
    const ammo = Math.floor(this.def.clipSize * percent);
    if (ammo > this.ammo || (allowReduction && ammo < this.ammo)) {
      this.ammo = ammo;
      this.rebuildScatterTargets();
      this.waiting = 'reloading';
      this.whenCanFireAgain = now;
    }
  }

  /** Copies another weapon's fire gate (shared reload time between slots, Weapon.cpp:2679). */
  syncGate(from: Weapon): void {
    this.whenCanFireAgain = from.whenCanFireAgain;
    this.waiting = from.waiting;
  }

  writeHash(h: HashWriter): void {
    h.str(this.def.id);
    h.f64(this.ammo === UNLIMITED_AMMO ? -1 : this.ammo);
    h.f64(this.whenCanFireAgain);
    h.f64(this.whenPreAttackFinished);
    h.f64(this.lastFireTick);
    h.u8(this.waiting === 'betweenShots' ? 1 : 0);
    h.u32(this.curBarrel);
    h.u32(this.shotsForBarrel);
    h.u32(this.consecutiveShotsAtTarget);
    h.u32(this.lastTargetId);
    // written only for a weapon with a pattern, so every other weapon hashes as it always did
    if (scatterTargetsOf(this.def).targets.length > 0) {
      h.u32(this.scatterUnused.length);
      for (const i of this.scatterUnused) h.u32(i);
    }
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Weapon);
