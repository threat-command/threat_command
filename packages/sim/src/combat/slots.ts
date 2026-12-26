// Owner: WP-C. The richer slot surfaces the combat components implement. Each extends the phase-0 contract
// (`BodySlot`, `ExperienceSlot`, `WeaponsSlot`, `TurretsSlot`, `ProjectileSlot`) with members only combat code
// uses; `obj.slots.body` etc. hold these objects, typed as the contract, and combat code narrows with the helpers
// at the bottom. Nothing outside `combat/` needs these types, so they stay out of contracts.ts.

import type {
  BodySlot, CreateContext, ExperienceSlot, ObjectId, SimObject, Target, TurretsSlot, Vec3, WeaponSlot, WeaponsSlot, ProjectileSlot, VeterancyLevel,
} from '../contracts';
import type { WeaponDef } from '../contracts';
import type { WeaponBonus } from './data';

export type WeaponStatus = 'ready' | 'preAttack' | 'betweenShots' | 'reloading' | 'outOfAmmo';

export interface CombatBodySlot extends BodySlot {
  /** Damage after the current armour set for a type and raw amount, with no side effects (EA `estimateDamage`). */
  armorAdjust(damageType: string, amount: number): number;
  /** The last accepted damage: health actually removed and the part clipped by the floor at 0 (overkill = dealt - clipped). */
  readonly lastDamage: { dealt: number; clipped: number };
  setArmorCondition(name: string, on: boolean): void;
  /** Healing from a non-stacking healer (EA `attemptHealingFromSoleBenefactor`); false when another healer holds the object. */
  healFromSoleBenefactor(amount: number, source: SimObject, duration: number): boolean;
  /** True when the body is a projectile-style body that dies on the first unresistable hit; informational. */
  readonly kind: string;
  /** Milestone 6b (EA `applyDamageScalar`): multiplies the scalar every later non-unresistable hit is scaled by (Hold the Line). */
  applyDamageScalar(factor: number): void;
  damageScalarOf(): number;
  // Milestone 6b (WP-C): subdual (combat/subdual.ts)
  /** The subdual pool (0 when none). */
  subdualDamage(): number;
  /** True when the body has a subdual cap (EA `canBeSubdued`). */
  canBeSubdued(): boolean;
  /** Ticks between subdual heals (`subdualHealRate`). */
  subdualHealRateTicks(): number;
  /** One heal step (EA `SubdualDamageHelper::update`): removes `subdualHealAmount` from the pool; returns whether any subdual is left. */
  healSubdual(): boolean;
}

export interface CombatExperienceSlot extends ExperienceSlot {
  readonly trainable: boolean;
  /** Everything this object earns goes to `id` instead (EA `setExperienceSink`, the Overlord's rider); `null` stops it. */
  setExperienceSink(id: ObjectId | null): void;
  /** Experience the killer earns for destroying this object at its current level (EA `getExperienceValue`). */
  experienceValue(): number;
  /** Multiplier applied to experience the object earns by kills (upgrades change it in M5). */
  scalar: number;
  /** `add(trunc(amount * scalar))`. */
  addScaled(amount: number): void;
}

export interface WeaponSlotState {
  slot: WeaponSlot;
  def: WeaponDef;
  status: WeaponStatus;
  ammo: number;
  nextFireTick: number;
}

/** How a weapon slot was locked (EA `WeaponLockType`): temporarily by a fire command, until the clip is spent or the next order; permanently by a switch. */
export type WeaponLockKind = 'temporary' | 'permanent';

export interface CombatWeaponsSlot extends WeaponsSlot {
  /** Starts the pre-attack delay if the weapon has one; returns whether the weapon is now (or already) in pre-attack. */
  preFire(slot: WeaponSlot, target: Target): boolean;
  status(slot: WeaponSlot): WeaponStatus;
  def(slot: WeaponSlot): WeaponDef | null;
  /** Fires at a position ignoring range (scripted and special-power shots). */
  forceFire(slot: WeaponSlot, pos: Vec3): boolean;
  /** Bonus conditions that are active on the object (veterancy, upgrades ...), sorted. */
  bonusConditions(): readonly string[];
  setBonusCondition(name: string, on: boolean): void;
  /** Locks `chooseFor` to one slot (`onCreate.lockWeapon`); `null` unlocks. */
  lockSlot(slot: WeaponSlot | null): void;
  /** Milestone 6b (additive, WP-A): EA `Object::doTempWeaponBonus`: a weapon-bonus condition for a time, then it is cleared (one at a time per object). */
  doTempWeaponBonus(name: string, durationTicks: number): void;
  /** Flags that choose the weapon set (veteran, elite, hero, playerUpgrade ...). A mode may keep the state of weapons in matching slots. */
  setWeaponSetCondition(name: string, on: boolean, preserveWeaponState?: boolean): void;
  /** The weapon bonus a slot would fire with right now. */
  bonusFor(slot: WeaponSlot): WeaponBonus;
  reloadAll(instantly: boolean): void;
  /** Shots fired by this object since creation (the debug overlay and tests read it). */
  readonly shotsFired: number;
  /** Milestone 6b: the tick of the object's latest shot of any weapon, or of the weapon in `slot`; -1 when it never fired (stealth's forbidden-firing rule reads it, as EA's `Weapon::getLastShotFrame`). */
  lastShotTick(slot?: WeaponSlot): number;
  /** GLA milestone (WP-B), EA `Weapon::getPossibleNextShotFrame`: the tick from which the weapon in `slot` may fire again; -1 with no weapon there. */
  nextShotTick(slot: WeaponSlot): number;
  // Milestone 6 (air and weapons)
  /** Reload rule of the weapon in `slot` (`AutoReloadsClip`), or null with no weapon there. */
  reloadRule(slot: WeaponSlot): 'yes' | 'no' | 'returnToBase' | null;
  /** Rounds left in the clip and the clip size (0 = unlimited) of the weapon in `slot`; 0 / 0 with no weapon. */
  ammoOf(slot: WeaponSlot): { remaining: number; clipSize: number };
  /** Ticks the weapon in `slot` needs to reload a spent clip with the object's current bonuses (EA `getClipReloadTime`); 0 with no weapon. */
  clipReloadTicks(slot: WeaponSlot): number;
  /** EA `Weapon::setClipPercentFull` on one slot. */
  setClipPercentFull(slot: WeaponSlot, percent: number, allowReduction: boolean): void;
  /** 2050 (the Interceptor's point defence): rounds the clip in `slot` can give up now; 0 with no clip, an empty clip or one being reloaded. */
  roundsReady(slot: WeaponSlot): number;
  /** 2050: spends one round of the clip in `slot` without a shot (the last one starts the normal clip reload); false when there is none to spend. */
  spendRound(slot: WeaponSlot): boolean;
  /**
   * EA `JetAIUpdate::isOutOfSpecialReloadAmmo`: the object has at least one `returnToBase` weapon and every such weapon is out of ammo.
   * (A jet with ammo left in one of two such weapons is not out.)
   */
  outOfReturnToBaseAmmo(): boolean;
  /** True when some weapon of the object reloads only at a base. */
  hasReturnToBaseWeapon(): boolean;
  /** EA `setWeaponLock`: false when the object has no weapon in `slot`. A temporary lock never replaces a permanent one. */
  lockWeapon(slot: WeaponSlot, kind: WeaponLockKind): boolean;
  /** EA `releaseWeaponLock`: a permanent release clears any lock, a temporary one only a temporary lock. */
  releaseWeaponLock(kind: WeaponLockKind): void;
  lockState(): { slot: WeaponSlot; kind: WeaponLockKind } | null;
  /**
   * Ties a temporary lock to the AI order the object holds now: the lock ends when the AI's goal is replaced (any other order, or the attack
   * finishing), which is EA's "release any temporary locks" on every other player command and on the attack ending. Call it right after the
   * order the lock was taken for has been issued.
   */
  bindLockToGoal(): void;
  /** `AcceptableAimDelta` of the weapon in `slot`, radians (0 = use the default). */
  aimDeltaOf(slot: WeaponSlot): number;
  /** Continuous-fire stage (0 slow / none, 1 mean, 2 fast) and the consecutive shots counted; for the model conditions, tests and the debug overlay. */
  continuousFireStage(): { stage: 0 | 1 | 2; shots: number };
}

export interface CombatTurretsSlot extends TurretsSlot {
  /** Number of configured turrets. */
  readonly count: number;
  /** True when a turret controls this weapon slot. */
  controls(slot: WeaponSlot): boolean;
  /** Aim only the turret that controls `slot`; returns whether it is aligned. */
  aimFor(slot: WeaponSlot, target: Target): boolean;
}

export interface ProjectileLaunch {
  launcher: ObjectId;
  /** Object the shot was aimed at, followed in flight; null for ground shots and scattered shots. */
  victim: ObjectId | null;
  /** Who the shooter chose as its target, kept even when `victim` is null because the shot scatters. Optional; only 2050's escort laser reads it. */
  aimedAt?: ObjectId | null;
  /** Aim point (victim centre, scattered point, or ground position). */
  destination: Vec3;
  weapon: WeaponDef;
  /** Bonus conditions of the launcher at launch time, for the detonation bonus. */
  bonusConditions: readonly string[];
}

export interface LaunchableProjectile extends ProjectileSlot {
  launch(args: ProjectileLaunch): void;
  /** Where the projectile was aimed (after scatter), null before launch. Tests and the debug overlay read it. */
  readonly aimPoint: Vec3 | null;
  /** The object the shot was aimed at (null for a ground shot or one that does not follow). Optional: 2050's escort laser reads it. */
  readonly intendedVictim?: ObjectId | null;
  /** The id of the weapon that fired it (empty before launch). Optional: 2050's dome names it when it stops the shot. */
  readonly weaponId?: string;
}

// ---------------------------------------------------------------------------------------------------------
// Narrowing helpers (the slots are filled by this directory's components, so the casts are sound)

export const bodyOf = (o: SimObject): CombatBodySlot | undefined => o.slots.body as CombatBodySlot | undefined;
export const experienceOf = (o: SimObject): CombatExperienceSlot | undefined => o.slots.experience as CombatExperienceSlot | undefined;
export const weaponsOf = (o: SimObject): CombatWeaponsSlot | undefined => o.slots.weapons as CombatWeaponsSlot | undefined;
export const turretsOf = (o: SimObject): CombatTurretsSlot | undefined => o.slots.turrets as CombatTurretsSlot | undefined;
export const projectileOf = (o: SimObject): LaunchableProjectile | undefined => o.slots.projectile as LaunchableProjectile | undefined;

/**
 * The ruleset module tag of the component a factory is creating. `create` is not handed the spec, so this counts the
 * components of the same type the object already has and takes the matching n-th spec of that type.
 */
export function moduleKey(obj: SimObject, ctx: CreateContext, type: string): string {
  let n = 0;
  for (const c of obj.components) if (c.type === type) n++;
  for (const spec of ctx.template.components) {
    if (spec.type !== type) continue;
    if (n === 0) return spec.key;
    n--;
  }
  return type;
}

export function veterancyOf(o: SimObject): VeterancyLevel {
  return o.slots.experience?.level ?? 'regular';
}
