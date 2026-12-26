// Owner: WP-C. The `weapons` component: an object's weapon set, slot choice, firing and the weapon model conditions
// (EA WeaponSet.cpp `updateWeaponSet` 299, `chooseBestWeaponForTarget` 788; Weapon.cpp `fireWeaponTemplate` 762).
// Component type `weapons` is synthesised from the object's `weaponSets[]` entry. Spec: docs/components/weapon-set.md,
// docs/components/weapon.md.

import { stealthPreventsAttack } from '../vision/disguise';
import { is2050 } from '../ai/retaliate';
import type {
  Component, ComponentFactory, ContentChange, Ctx, HashWriter, ObjectId, SimObject, Sleep, Target, UpdateContext, Vec3, WeaponDef, WeaponSlot, World,
} from '../contracts';
import { SLEEP_FOREVER, WEAPON_SLOTS } from '../contracts';
import { hasStatus, setCondition } from '../core/status';
import { computeBonus } from './bonuses';
import { trackProjectileStream } from './projectileStream';
import { NEVER_SHOTS, aimDeltaOf, bunkerBusterOf, continuousFireOf, fireOclEveryShotsOf, requestAssistRangeOf, scatterOf, scrapPerShotOf } from './data';
import { spendScrap } from '../player/economy';
import type { WeaponBonus } from './data';
import { meshBonusBoost } from './aura';
import { heatBonusBoost } from './heat';
import { tapSlowRate } from '../tap/slow';
import { dealWeaponDamage } from './radiusDamage';
import { kindTargetHit } from './kindTargets';
import { emitWeaponDetonated, runFireOcl } from './detonation';
import type { DamageEvent } from './radiusDamage';
import { bodyOf, moduleKey, projectileOf } from './slots';
import type { CombatWeaponsSlot, WeaponLockKind, WeaponStatus } from './slots';
import { bestMatch } from './match';
import { boundingCircleRadius, circleDistance2d, circleToPoint2d, centerOf, distance3d, groundHeight } from './geom';
import type { CombatRuntime } from './runtime';
import { atan2, cos, sin } from '../math/dmath';
import { Weapon, clipReloadDelay, effectiveRange, gapInRange } from './weapon';
import { ContinuousFire } from './continuousFire';
import type { ContinuousFireHost } from './continuousFire';
import { countermeasuresOf } from './countermeasures';
import { dropCovered } from './dropCover';
import { noticeRuns } from './finalNotice';
import { wallInTheWay } from './wallBlock';
import { requestAssistance } from './assistedTargeting';
import { containedMayFire } from '../contain/fire';
import { specialDamageEstimate } from '../contain/garrison/estimate';
import { persistClasses, persistConstant } from '../persist/registry';

export interface WeaponSetConfig {
  /** Conditions that select the set (`veteran`, `elite`, `hero`, `playerUpgrade` ...); empty = default set. */
  conditions: readonly string[];
  weapons: readonly { slot: WeaponSlot; ref: string }[];
  /** Slots share one fire gate: firing or reloading one delays them all (EA `isReloadTimeShared`). */
  shareReloadTime?: boolean;
}

export interface WeaponsConfig {
  sets: readonly WeaponSetConfig[];
  /** Barrels per slot, for the `barrel` field of `weaponFired` events. Default 1. */
  barrels?: Partial<Record<WeaponSlot, number>>;
}

/** A temporary lock whose AI order has not been seen yet. */
/** A temporary lock not yet bound to an AI order (a registered constant, so a checkpoint names it). */
const UNBOUND = persistConstant('weapons.lockUnbound', { unbound: true } as const);

const FIRING = ['firingA', 'firingB', 'firingC'] as const;
const BETWEEN = ['betweenFiringShotsA', 'betweenFiringShotsB', 'betweenFiringShotsC'] as const;
const RELOADING = ['reloadingA', 'reloadingB', 'reloadingC'] as const;
const PREATTACK = ['preattackA', 'preattackB', 'preattackC'] as const;
const VET_CONDITIONS = ['veteran', 'elite', 'hero'] as const;
const VET_OF_LEVEL = { regular: null, veteran: 'veteran', elite: 'elite', heroic: 'hero' } as const;

/** Which anti-masks a weapon needs to be able to hit this object (EA `getVictimAntiMask`, WeaponSet.cpp:371). */
export function victimAntiMasks(victim: SimObject): readonly string[] {
  const kinds = victim.template.kinds;
  if (kinds.includes('smallMissile')) return ['smallMissile'];
  if (kinds.includes('ballisticMissile')) return ['ballisticMissile'];
  if (kinds.includes('projectile')) return ['projectile'];
  if (kinds.includes('mine') || kinds.includes('demoTrap')) return ['mine', 'ground'];
  if (victim.layer === 'air' || hasStatus(victim.status, 'airborneTarget')) {
    if (kinds.includes('vehicle')) return ['airborneVehicle'];
    if (kinds.includes('infantry')) return ['airborneInfantry'];
    if (kinds.includes('parachute')) return ['parachute'];
    return [];
  }
  return ['ground'];
}

class Weapons implements Component, CombatWeaponsSlot, ContinuousFireHost {
  readonly type = 'weapons';
  shotsFired = 0;

  private setIndex = -1;
  private readonly weapons: Array<Weapon | null> = [null, null, null];
  private shareReload = false;
  private readonly setFlags = new Set<string>();
  private readonly bonusFlags = new Set<string>();
  private preState: 0 | 1 | 2 = 0;
  private preTarget = 0;
  /** Milestone 6: the weapon lock of a fire or switch command (EA `m_curWeaponLockedStatus`). */
  private lock: { slot: WeaponSlot; kind: WeaponLockKind; goal: unknown } | null = null;
  /** Milestone 6: EA `FiringTracker`, kept only for a weapon set that has continuous fire (its state is hashed only then). */
  private cf: ContinuousFire | null = null;
  /** Milestone 6b (additive, WP-A): EA `TempWeaponBonusHelper`, the one temporary bonus condition the object holds (Frenzy). */
  private tempBonus: { name: string; until: number } | null = null;

  constructor(
    readonly key: string,
    readonly obj: SimObject,
    private cfg: WeaponsConfig,
    private readonly rt: CombatRuntime,
    private readonly world: World,
  ) {
    this.rebuild(true);
  }

  // ---- weapon set ----

  private rebuild(force: boolean, preserveWeaponState = false): void {
    const idx = bestMatch(this.cfg.sets.map((s) => s.conditions), this.setFlags);
    if (idx === this.setIndex && !force) return;
    this.setIndex = idx;
    const previous = preserveWeaponState ? [...this.weapons] : [];
    this.weapons[0] = this.weapons[1] = this.weapons[2] = null;
    this.lock = null; // EA `updateWeaponSet`: "release all locks. sorry!" (WeaponSet.cpp:308)
    const set = idx < 0 ? undefined : this.cfg.sets[idx];
    this.shareReload = set?.shareReloadTime === true;
    if (set === undefined) return;
    const now = this.world.tick;
    for (const w of set.weapons) {
      const def = this.rt.data.weapon(w.ref);
      if (def === undefined) throw new Error(`weapons: unknown weapon "${w.ref}" on ${this.obj.template.id}`);
      const i = WEAPON_SLOTS.indexOf(w.slot);
      const old = previous[i];
      if (old != null) {
        old.rebindDef(def); // Same rifle in another mode: keep its shot timer, ammo and barrel state.
        this.weapons[i] = old;
      } else {
        const weapon = new Weapon(w.slot, def);
        weapon.reload(now, this.bonusOf(def, this.bonusFlags), true); // starts with full clips
        this.weapons[i] = weapon;
      }
    }
  }

  private weaponAt(slot: WeaponSlot): Weapon | null {
    return this.weapons[WEAPON_SLOTS.indexOf(slot)] ?? null;
  }

  def(slot: WeaponSlot): WeaponDef | null {
    return this.weaponAt(slot)?.def ?? null;
  }

  setWeaponSetCondition(name: string, on: boolean, preserveWeaponState = false): void {
    if (on === this.setFlags.has(name)) return;
    if (on) this.setFlags.add(name);
    else this.setFlags.delete(name);
    this.rebuild(false, preserveWeaponState);
  }

  /** GLA milestone: whether a weapon-set flag is on (the scenario `setFlag` check). */
  hasWeaponSetCondition(name: string): boolean {
    return this.setFlags.has(name);
  }

  /** `ContinuousFireHost`: whether a weapon bonus condition of the object is on. */
  hasBonusCondition(name: string): boolean {
    return this.bonusFlags.has(name);
  }

  setBonusCondition(name: string, on: boolean): void {
    if (on) this.bonusFlags.add(name);
    else this.bonusFlags.delete(name);
  }

  bonusConditions(): readonly string[] {
    return [...this.effectiveFlags()].sort();
  }

  /**
   * EA `Weapon::computeBonus` (Weapon.cpp:1828-1834): a rider adds its container's whole bonus set when the container's `WeaponBonusPassedToPassengers` is on (GLA milestone, WP-B). The container
   * answers through `passedBonusConditions` (contain/open.ts); an object that is not inside anything, or whose container passes nothing, uses its own flags and allocates nothing.
   */
  private effectiveFlags(): ReadonlySet<string> {
    if (this.obj.containedBy === null) return this.bonusFlags;
    const passed = (this.world.get(this.obj.containedBy)?.slots.contain as { passedBonusConditions?(): readonly string[] } | undefined)?.passedBonusConditions?.();
    if (passed === undefined || passed.length === 0) return this.bonusFlags;
    return new Set([...this.bonusFlags, ...passed]);
  }

  /** EA `TempWeaponBonusHelper::doTempWeaponBonus`: sets the condition for `durationTicks`; a bonus of another type held before is cleared first, the same type is extended. */
  doTempWeaponBonus(name: string, durationTicks: number): void {
    if (this.tempBonus !== null && this.tempBonus.name !== name) this.bonusFlags.delete(this.tempBonus.name);
    this.bonusFlags.add(name);
    this.tempBonus = { name, until: this.world.tick + durationTicks };
    this.world.wakeIn(this.obj, this, durationTicks < 1 ? 1 : durationTicks);
  }

  /** The bonus of `slot` with one more condition active (a condition of the victim, not of the shooter). */
  private bonusWith(slot: WeaponSlot, extra: string): WeaponBonus {
    const w = this.weaponAt(slot);
    const flags = new Set(this.effectiveFlags());
    flags.add(extra);
    return this.withAssistRange(w === null ? computeBonus([], emptyDef, flags) : this.bonusOf(w.def, flags));
  }

  /** The bonus `def` fires with under `flags`: the global and the weapon's own table, with the owner's `mesh.bonus` factor (2050) scaling what the `mesh` condition gives and `heat.bonus` adding to a hot shot. */
  private bonusOf(def: WeaponDef, flags: ReadonlySet<string>): WeaponBonus {
    const bonus = heatBonusBoost(this.world, this.obj.owner, meshBonusBoost(this.world, this.obj.owner, computeBonus(this.rt.data.globalBonuses, def, flags), [this.rt.data.globalBonuses, def.bonuses], flags), flags);
    const slow = tapSlowRate(this.obj, this.world.tick); // a Null Directive Tap in this building (docs/components/tap.md): the weapon reloads slower
    return slow === 1 ? bonus : { ...bonus, rateOfFire: bonus.rateOfFire * slow };
  }

  /** `PlayerSetup.assist.range`: the owner's range factor, read at call time so a captured object follows its new owner. Returns the bonus untouched without an assist. */
  private withAssistRange(bonus: WeaponBonus): WeaponBonus {
    const assist = this.world.players[this.obj.owner]?.assist ?? null;
    if (assist === null || assist.range === 1) return bonus;
    bonus.range *= assist.range;
    return bonus;
  }

  bonusFor(slot: WeaponSlot): WeaponBonus {
    const w = this.weaponAt(slot);
    const flags = this.effectiveFlags();
    return this.withAssistRange(w === null ? computeBonus([], emptyDef, flags) : this.bonusOf(w.def, flags));
  }

  /** GLA milestone (WP-B), EA `Weapon::getPossibleNextShotFrame`: the tick from which the weapon in `slot` may fire again; -1 with no weapon there. */
  nextShotTick(slot: WeaponSlot): number {
    return this.weaponAt(slot)?.whenCanFireAgain ?? -1;
  }

  /** EA `Weapon::getLastShotFrame`: the latest shot over all weapons, or of one slot; -1 for none. */
  lastShotTick(slot?: WeaponSlot): number {
    if (slot !== undefined) return this.weaponAt(slot)?.lastFireTick ?? -1;
    let last = -1;
    for (const w of this.weapons) if (w !== null && w.lastFireTick > last) last = w.lastFireTick;
    return last;
  }

  /** A mine-clearer's anti-mine weapon (`disarm`) finds the mines whether or not they were detected (AIStates.cpp ~5560: a weapon with a continue-attack range makes its owner ignore stealth). */
  private hasDisarmWeapon(): boolean {
    return this.weapons.some((w) => w !== null && w.def.damageType === 'disarm');
  }

  // ---- queries ----

  status(slot: WeaponSlot): WeaponStatus {
    return this.weaponAt(slot)?.status(this.world.tick) ?? 'outOfAmmo';
  }

  ready(slot: WeaponSlot): boolean {
    return this.status(slot) === 'ready';
  }

  rangeOf(slot: WeaponSlot): number {
    const w = this.weaponAt(slot);
    return w === null ? 0 : effectiveRange(w.def, this.bonusFor(slot));
  }

  maxRange(): number {
    let r = 0;
    for (const s of WEAPON_SLOTS) r = Math.max(r, this.rangeOf(s));
    return r;
  }

  inRange(slot: WeaponSlot, target: Target): boolean {
    const w = this.weaponAt(slot);
    if (w === null) return false;
    const gap = this.gapTo(target);
    return gap !== null && gapInRange(gap, w.def, this.bonusFor(slot));
  }

  /** 2D gap between the firer's bounding circle and the target's circle (or the point), plan 3.5. */
  private gapTo(target: Target): number | null {
    // Weapon.cpp: a unit in an enclosing garrison measures from the best fire point (`calcBestGarrisonPosition`), not from the middle of the building
    const victim = target.kind === 'object' ? this.world.get(target.id) : undefined;
    if (target.kind === 'object' && victim === undefined) return null;
    const there = target.kind === 'position' ? target.pos : (victim as SimObject).pos;
    const best = this.obj.containedBy === null ? null : (this.world.get(this.obj.containedBy)?.slots.garrison?.bestFirePosition?.(this.obj, there) ?? null);
    if (best !== null) {
      const dx = there.x - best.x;
      const dy = there.y - best.y;
      const d = Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(this.obj.geometry) - (victim === undefined ? 0 : boundingCircleRadius(victim.geometry));
      return d > 0 ? d : 0;
    }
    if (target.kind === 'position') return circleToPoint2d(this.obj, target.pos);
    return circleDistance2d(this.obj, victim as SimObject);
  }

  private estimateDamage(w: Weapon, victim: SimObject): number {
    const special = specialDamageEstimate(w.def, victim); // garrisoned buildings, empty fire bases, mines (Weapon.cpp:600-638)
    if (special !== null) return special;
    const raw = w.def.primaryDamage * this.bonusFor(w.slot).damage;
    const body = bodyOf(victim);
    return body === undefined ? raw : body.armorAdjust(w.def.damageType, raw);
  }

  /** `onCreate.lockWeapon` (EA `LockWeaponCreate`): a permanent lock through the same mechanism as a switch command; `null` unlocks. */
  lockSlot(slot: WeaponSlot | null): void {
    if (slot === null) this.releaseWeaponLock('permanent');
    else this.lockWeapon(slot, 'permanent');
  }

  /** EA `chooseBestWeaponForTarget` with PREFER_MOST_DAMAGE: ready weapons first, then most damage, primary wins ties. */
  chooseFor(target: Target): WeaponSlot | null {
    if (!containedMayFire(this.world, this.obj)) return null; // inside a container that does not let passengers fire
    if (is2050(this.obj) && hasStatus(this.obj.status, 'underConstruction')) return null; // 2050 only: a structure still being built has no working weapon (Zero Hour's recorded games still fire)
    if (hasStatus(this.obj.status, 'noAttack')) return null; // EA `Object::isAbleToAttack`: OBJECT_STATUS_NO_ATTACK (a Strategy Center whose bombardment is not up)
    // WeaponSet.cpp:496: "if an object is stealthed and hasn't been detected yet, then it is not a valid target to fire on" (whoever the attacker is; an attacker that ignores stealth is exempt)
    if (target.kind === 'object' && !hasStatus(this.obj.status, 'ignoringStealth') && !this.hasDisarmWeapon()) {
      const mark = this.world.get(target.id);
      if (mark !== undefined && stealthPreventsAttack(this.world, this.obj, mark)) return null; // a disguiser is attackable unless it is disguised as something the attacker takes for a friend (vision/disguise.ts)
    }
    if (target.kind === 'object') {
      const covered = this.world.get(target.id);
      if (covered !== undefined && (dropCovered(covered) || noticeRuns(covered))) return null; // 2050 Comet: it cannot be targeted from take-off until its first bomb leaves (combat/dropCover.ts); 2050 Final Notice: nor while the notice runs (combat/finalNotice.ts)
    }
    if (target.kind === 'object') {
      const inTap = this.world.get(target.id);
      if (inTap !== undefined && hasStatus(inTap.status, 'masked') && inTap.components.some((c) => c.type === 'tap')) return null; // a hacker inside a Tap: an engagement begun before it went in ends instead of shooting it, weapon lock or not (other masked things, a mine at rest, a rebuilding hole, keep their rules)
    }
    const locked = this.currentLock();
    if (locked !== null) return locked.slot; // EA `isCurWeaponLocked`: forced into one weapon "until someone says otherwise"
    if (target.kind === 'position') {
      const p = this.weaponAt('primary');
      return p !== null && p.def.targets.includes('ground') ? 'primary' : null;
    }
    const victim = this.world.get(target.id);
    if (victim === undefined || hasStatus(victim.status, 'destroyed')) return null;
    const masks = victimAntiMasks(victim);
    const now = this.world.tick;
    let best: WeaponSlot | null = null;
    let bestDamage = -1;
    let backup: WeaponSlot | null = null;
    let backupDamage = -1;
    for (let i = WEAPON_SLOTS.length - 1; i >= 0; i--) {
      const w = this.weapons[i];
      if (w === null || w === undefined) continue;
      const st = w.status(now);
      if (st === 'outOfAmmo' && w.def.autoReload !== 'yes') continue; // EA `!getAutoReloadsClip()`: only an auto-reloading weapon will be ready again
      if (!w.def.targets.some((t) => masks.includes(t) || kindTargetHit(t, victim, masks))) continue;
      const damage = this.estimateDamage(w, victim);
      if (damage <= 0 && w.def.damageType !== 'unresistable' && w.def.damageType !== 'deploy') continue; // a deploy weapon (the Troop Crawler's dummy shot) does no damage and is still a weapon (Weapon::isDamageWeapon)
      if (st === 'ready') {
        if (damage >= bestDamage) { bestDamage = damage; best = w.slot; }
      } else if (damage >= backupDamage) {
        backupDamage = damage;
        backup = w.slot;
      }
    }
    return best ?? backup;
  }

  // ---- firing ----

  preFire(slot: WeaponSlot, target: Target): boolean {
    const w = this.weaponAt(slot);
    if (w === null) return false;
    const now = this.world.tick;
    const tid = target.kind === 'object' ? target.id : 0;
    if (tid !== this.preTarget) { this.preState = 0; this.preTarget = tid; }
    if (this.preState === 2) return false;
    if (this.preState === 1) {
      if (now < w.whenPreAttackFinished) return true;
      this.preState = 2;
      return false;
    }
    const bonus = this.bonusFor(slot);
    let delay = Math.trunc(w.def.preAttackDelayTicks * bonus.preAttack);
    if (w.def.preAttackType === 'perClip' && w.def.clipSize > 0 && w.ammo < w.def.clipSize) delay = 0;
    else if (w.def.preAttackType === 'perAttack' && w.consecutiveShotsAtTarget > 0 && w.lastTargetId === tid) delay = 0;
    if (delay <= 0) return false;
    w.whenPreAttackFinished = now + delay;
    this.preState = 1;
    this.world.wake(this.obj, this);
    return true;
  }

  fire(slot: WeaponSlot, target: Target): boolean {
    return this.fireAt(slot, target, false);
  }

  forceFire(slot: WeaponSlot, pos: Vec3): boolean {
    return this.fireAt(slot, { kind: 'position', pos }, true);
  }

  reloadAll(instantly: boolean): void {
    const now = this.world.tick;
    for (const w of this.weapons) if (w !== null) w.reload(now, this.bonusOf(w.def, this.bonusFlags), instantly);
    this.world.wake(this.obj, this);
  }

  private fireAt(slot: WeaponSlot, target: Target, ignoreRange: boolean): boolean {
    const w = this.weaponAt(slot);
    if (w === null) return false;
    const world = this.world;
    const now = world.tick;
    if (!containedMayFire(world, this.obj)) return false;
    if (w.status(now) !== 'ready') return false;
    const victim = target.kind === 'object' ? world.get(target.id) : undefined;
    if (target.kind === 'object' && (victim === undefined || hasStatus(victim.status, 'destroyed'))) return false;
    if (!ignoreRange && !this.inRange(slot, target)) return false;
    // 2050 (FI-6c-7): a weapon with `scrapPerShot` fires only while its owner holds that much scrap, and takes it at the shot. A Zero Hour weapon never carries the field.
    const scrapCost = scrapPerShotOf(w.def);
    if (scrapCost > 0 && !spendScrap(world, this.obj.owner, scrapCost)) return false;
    // 2050 (docs/components/scrap.md, the bunker-buster): at a structure, a weapon with a bunker-buster fires that instead when its owner holds the buster's price, and takes it; without the scrap it
    // fires its own shell. At anything else, or at the ground, it always fires its own shell.
    let shell = w.def;
    const busterId = bunkerBusterOf(w.def);
    if (busterId !== null && victim !== undefined && victim.template.kinds.includes('structure') && !victim.template.kinds.includes('wreck')) {
      const buster = this.rt.data.weapon(busterId);
      const price = buster === undefined ? 0 : scrapPerShotOf(buster);
      if (buster !== undefined && price > 0 && spendScrap(world, this.obj.owner, price)) shell = buster;
    }

    // Weapon.cpp computeBonus: a victim carrying the faerie-fire mark gives the shot the `targetFaerieFire` bonus
    const bonus = victim !== undefined && hasStatus(victim.status, 'faerieFire') ? this.bonusWith(slot, 'targetFaerieFire') : this.bonusFor(slot);
    const def = shell;
    const source = this.obj;
    // Weapon.cpp:2501: a networked weapon tells its neighbours to get in on the shot before it goes out
    if (victim !== undefined) {
      const assistRange = requestAssistRangeOf(def);
      if (assistRange > 0) requestAssistance(world, source, victim, assistRange);
    }
    // Weapon.cpp:2519: a `deploy` weapon is the Troop Crawler's dummy shot that starts the assault (the module is `ai.assaultTransport`)
    if (def.damageType === 'deploy') {
      const assault = source.components.find((c) => c.type === 'ai.assaultTransport') as { assault?: { beginAssault(v: SimObject | undefined): void } } | undefined;
      assault?.assault?.beginAssault(victim);
    }
    const targetId: ObjectId | null = victim === undefined ? null : victim.id;
    let shotVictim: SimObject | undefined = victim;
    let victimPos: Vec3 = victim === undefined ? (target as { pos: Vec3 }).pos : victim.pos;
    // Weapon.cpp:2608 (`ScatterTarget`): while the clip has unused pattern targets the shot aims at the target's position plus one of them, scaled, and has no victim object any more
    const offset = w.takeScatterOffset(world.rng);
    if (offset !== null) {
      const x = victimPos.x + offset.x;
      const y = victimPos.y + offset.y;
      victimPos = { x, y, z: groundHeight(world, x, y, victimPos.z) };
      shotVictim = undefined;
    }
    const victimId: ObjectId | null = shotVictim === undefined ? null : shotVictim.id;

    // scatter (Weapon.cpp:976): radius from the weapon, plus the infantry inaccuracy against infantry
    let dest: Vec3 = shotVictim === undefined ? { ...victimPos } : centerOf(shotVictim);
    let scatterRadius = 0;
    const scatter = scatterOf(def);
    const vsInfantry = shotVictim !== undefined && shotVictim.template.kinds.includes('infantry') && scatter.vsInfantry > 0;
    if (scatter.radius > 0 || vsInfantry) {
      scatterRadius = scatter.radius + (vsInfantry ? scatter.vsInfantry : 0);
      const r = world.rng.real(0, scatterRadius);
      const angle = world.rng.real(0, 2 * Math.PI);
      dest = { x: dest.x + r * cos(angle), y: dest.y + r * sin(angle), z: 0 };
      dest.z = groundHeight(world, dest.x, dest.y, victimPos.z);
    }

    const selfIds: ObjectId[] = [source.id];
    if (def.projectile === null) {
      // Weapon.cpp:1032,1059 `DamageDealtAtSelfPosition` (the suicide weapons): the blast is centred on the firer, and the target is not the primary victim
      const atSelf = def.native['damageDealtAtSelfPosition'] === true;
      // 2050 (docs/components/wall-block.md): a standing wall across the line takes the shot, as it would a projectile (nothing flies here to touch it)
      const blocked = atSelf ? null : wallInTheWay(world, def, source, centerOf(source), shotVictim === undefined ? dest : centerOf(shotVictim), victimId);
      if (blocked !== null) victimPos = blocked.at;
      // No projectile object: the damage lands after distance / speed ticks, now if that is under one tick (Weapon.cpp:1022)
      const delay = distance3d(source.pos, victimPos) / def.projectileSpeed;
      const damage: DamageEvent = {
        weapon: def, bonus, sourceId: source.id, sourcePlayer: source.owner, victimId: blocked !== null ? blocked.wall.id : atSelf ? null : victimId, pos: atSelf ? { ...source.pos } : { ...victimPos }, selfIds,
      };
      if (delay < 1) {
        dealWeaponDamage(world, damage);
        emitWeaponDetonated(world, def.id, source.id, victimPos);
      }
      else {
        this.rt.queue.push({
          frame: now + Math.ceil(delay), weaponId: def.id, sourceId: source.id, sourcePlayer: source.owner,
          victimId: damage.victimId, pos: { ...damage.pos }, bonus, selfIds,
        });
      }
    } else {
      const from = centerOf(source);
      const proj = world.create(def.projectile, source.owner, from, atan2(dest.y - from.y, dest.x - from.x));
      const slotObj = projectileOf(proj);
      if (slotObj === undefined) {
        world.destroy(proj.id); // a projectile template without a projectile component cannot fly
      } else {
        slotObj.launch({
          launcher: source.id,
          victim: scatterRadius > 0 ? null : victimId,
          aimedAt: victimId,
          destination: dest,
          weapon: def,
          // 2050: a flying munition keeps the mark of its victim as the instant shot does (the Lumen's Designator reaches missiles and shells); Zero Hour projectiles carry the firer's conditions only
          bonusConditions: shotVictim !== undefined && hasStatus(shotVictim.status, 'faerieFire') && def.id.startsWith('u2050.') ? [...this.bonusConditions(), 'targetFaerieFire'] : this.bonusConditions(),
        });
        world.emit({ type: 'projectileLaunched', projectile: proj.id, source: source.id, weapon: def.id });
        // Milestone 6b: a weapon with a stream (the Dragon's flame) adds every projectile to its firer's stream object (`combat/projectileStream.ts`)
        const streamTemplate = def.native.projectileStreamName;
        if (typeof streamTemplate === 'string') trackProjectileStream(world, source, slot, streamTemplate, proj, victimId, victimId === null ? { ...victimPos } : null);
        // Weapon.cpp:1168: a small missile at an aircraft with live countermeasures is reported to it, and the aircraft decides its fate now
        if (shotVictim !== undefined && proj.template.kinds.includes('smallMissile')) {
          const cm = countermeasuresOf(shotVictim);
          const supersonic = (shotVictim.slots.locomotion as { set?: { name: string } } | undefined)?.set?.name === 'supersonic';
          if (cm !== undefined && cm.active && !supersonic) cm.reportMissile(proj);
        }
      }
    }

    // 2050 (K10): `fireOclEveryShots` runs the list on every Nth shot of the object (the first, then each Nth after) so a fast flame leaves a field a second, not a field a shot; `fireOclAtVictim` puts it where the shot lands (the Brand's flame, the Cinder's bombs).
    const every = fireOclEveryShotsOf(def);
    if (every <= 1 || this.shotsFired % every === 0) runFireOcl(world, def, source, def.native['fireOclAtVictim'] === true ? { x: victimPos.x, y: victimPos.y, z: victimPos.z } : undefined);

    const tid = targetId ?? 0;
    w.consecutiveShotsAtTarget = tid !== 0 && w.lastTargetId === tid ? w.consecutiveShotsAtTarget + 1 : 1;
    w.lastTargetId = tid;
    this.preState = 0;
    const barrel = w.curBarrel;
    const reloaded = w.afterShot(now, bonus, world.rng, this.cfg.barrels?.[slot] ?? 1);
    if (this.shareReload) for (const other of this.weapons) if (other !== null && other !== w) other.syncGate(w);
    this.shotsFired++;
    if (reloaded) this.releaseWeaponLock('temporary'); // EA Object::fireCurrentWeapon: a spent clip ends a temporary lock
    this.trackShot(w, targetId);
    world.emit({ type: 'weaponFired', source: source.id, slot, weapon: def.id, barrel, target });
    setCondition(source.conditions, FIRING[WEAPON_SLOTS.indexOf(slot)] as string, true);
    world.wake(source, this);
    return true;
  }

  // ---- Milestone 6: reload at a base, locks, continuous fire ----

  reloadRule(slot: WeaponSlot): 'yes' | 'no' | 'returnToBase' | null {
    return this.weaponAt(slot)?.def.autoReload ?? null;
  }

  ammoOf(slot: WeaponSlot): { remaining: number; clipSize: number } {
    const w = this.weaponAt(slot);
    if (w === null) return { remaining: 0, clipSize: 0 };
    return { remaining: w.def.clipSize > 0 ? w.ammo : 0, clipSize: w.def.clipSize };
  }

  clipReloadTicks(slot: WeaponSlot): number {
    const w = this.weaponAt(slot);
    return w === null ? 0 : clipReloadDelay(w.def, this.bonusFor(slot));
  }

  setClipPercentFull(slot: WeaponSlot, percent: number, allowReduction: boolean): void {
    const w = this.weaponAt(slot);
    if (w === null) return;
    w.setClipPercentFull(this.world.tick, percent, allowReduction);
    this.world.wake(this.obj, this);
  }

  roundsReady(slot: WeaponSlot): number {
    return this.weaponAt(slot)?.roundsReady(this.world.tick) ?? 0;
  }

  spendRound(slot: WeaponSlot): boolean {
    const w = this.weaponAt(slot);
    if (w === null || !w.spendRound(this.world.tick, this.bonusFor(slot))) return false;
    this.world.wake(this.obj, this);
    return true;
  }

  hasReturnToBaseWeapon(): boolean {
    return this.weapons.some((w) => w !== null && w.def.autoReload === 'returnToBase');
  }

  outOfReturnToBaseAmmo(): boolean {
    let specials = 0;
    let out = 0;
    for (const w of this.weapons) {
      if (w === null || w.def.autoReload !== 'returnToBase') continue;
      specials++;
      if (w.status(this.world.tick) === 'outOfAmmo') out++;
    }
    return specials > 0 && out === specials;
  }

  lockWeapon(slot: WeaponSlot, kind: WeaponLockKind): boolean {
    if (this.weaponAt(slot) === null) return false;
    // a temporary lock is tied to the AI order it was taken for, which is only known once that order has run: see `currentLock`
    if (kind === 'permanent' || (kind === 'temporary' && this.lock?.kind !== 'permanent')) this.lock = { slot, kind, goal: UNBOUND };
    return true;
  }

  releaseWeaponLock(kind: WeaponLockKind): void {
    if (this.lock === null) return;
    if (kind === 'permanent' || this.lock.kind === 'temporary') this.lock = null;
  }

  lockState(): { slot: WeaponSlot; kind: WeaponLockKind } | null {
    const l = this.currentLock(false);
    return l === null ? null : { slot: l.slot, kind: l.kind };
  }

  bindLockToGoal(): void {
    if (this.lock !== null && this.lock.kind === 'temporary') this.lock.goal = this.obj.slots.ai?.goal() ?? null;
  }

  /**
   * The lock in force. A temporary lock ends when the AI order it belongs to is replaced (any other order, or the attack finishing): it binds to the
   * AI's goal the first time a weapon is chosen after it was taken, which is after the order it was taken for has run.
   */
  private currentLock(bind = true): { slot: WeaponSlot; kind: WeaponLockKind; goal: unknown } | null {
    const l = this.lock;
    if (l === null) return null;
    if (l.kind === 'temporary') {
      const ai = this.obj.slots.ai;
      if (l.goal === UNBOUND) {
        if (bind) l.goal = ai?.goal() ?? null;
      } else if (l.goal !== null && ai?.goal() !== l.goal) {
        this.lock = null;
        return null;
      }
    }
    return l;
  }

  continuousFireStage(): { stage: 0 | 1 | 2; shots: number } {
    return this.cf === null ? { stage: 0, shots: 0 } : { stage: this.cf.stage, shots: this.cf.shots };
  }

  /** EA `Object::fireCurrentWeapon` -> `FiringTracker::shotFired`. */
  private trackShot(w: Weapon, victimId: ObjectId | null): void {
    const spec = continuousFireOf(w.def);
    if (this.cf === null) {
      if (spec === null) return; // no continuous fire anywhere on this object yet: nothing to track
      // the weapons component is the tracker's host (no closure, so a checkpoint holds the tracker: save/load stage 2)
      this.cf = new ContinuousFire(this);
    }
    this.cf.shotFired(
      this.world.tick,
      { oneShots: spec?.oneShots ?? NEVER_SHOTS, twoShots: spec?.twoShots ?? NEVER_SHOTS, coastTicks: spec?.coastTicks ?? 0, nextShotTick: w.whenCanFireAgain },
      victimId ?? 0,
    );
  }

  /** `AcceptableAimDelta` of the weapon in `slot` in radians (0 = the default). */
  aimDeltaOf(slot: WeaponSlot): number {
    const w = this.weaponAt(slot);
    return w === null ? 0 : aimDeltaOf(w.def);
  }

  // ---- component hooks ----

  /**
   * Milestone 7 (live content): a weapon reference of the template changed, or a definition this object holds changed in place. The weapon keeps its
   * ammo, fire gate and barrel; it reads the (possibly different) definition from now on (`Weapon.rebindDef`). The set structure is restart-only, so the
   * current set and slots are the same ones. No wake: the schedule is unchanged, and a wake would write hash bytes an apply-then-revert must not leave.
   */
  onContentChanged(_ctx: Ctx, change: ContentChange): void {
    if (change.templates.has(this.obj.template.id)) {
      const spec = this.obj.template.components.find((c) => c.type === 'weapons');
      if (spec !== undefined) this.cfg = spec.config as WeaponsConfig;
    }
    const set = this.setIndex < 0 ? undefined : this.cfg.sets[this.setIndex];
    if (set === undefined) return;
    for (const w of set.weapons) {
      const weapon = this.weaponAt(w.slot);
      const def = this.rt.data.weapon(w.ref);
      if (weapon === null || def === undefined) continue;
      if (weapon.def !== def || change.weapons.has(def.id)) weapon.rebindDef(def);
    }
  }

  onVeterancy(_ctx: Ctx, level: 'regular' | 'veteran' | 'elite' | 'heroic'): void {
    for (const c of VET_CONDITIONS) { this.setFlags.delete(c); this.bonusFlags.delete(c); }
    const flag = VET_OF_LEVEL[level];
    if (flag !== null) { this.setFlags.add(flag); this.bonusFlags.add(flag); }
    this.rebuild(false);
  }

  /** Keeps the weapon model conditions in step with each weapon's status; sleeps when every weapon is ready. */
  update(ctx: UpdateContext): Sleep {
    let busy = false;
    for (let i = 0; i < 3; i++) {
      const w = this.weapons[i];
      const conds = ctx.self.conditions;
      if (w === null || w === undefined) continue;
      const st = w.status(ctx.tick);
      setCondition(conds, PREATTACK[i] as string, st === 'preAttack');
      setCondition(conds, BETWEEN[i] as string, st === 'betweenShots');
      setCondition(conds, RELOADING[i] as string, st === 'reloading');
      const firing = w.lastFireTick === ctx.tick;
      setCondition(conds, FIRING[i] as string, firing);
      if (st !== 'ready' && st !== 'outOfAmmo') busy = true;
      if (firing) busy = true;
    }
    let wake = SLEEP_FOREVER as number;
    if (this.tempBonus !== null) {
      if (ctx.tick >= this.tempBonus.until) {
        this.bonusFlags.delete(this.tempBonus.name); // "We are sleep driven, so seeing an update means our timer is ready implicitly"
        this.tempBonus = null;
      } else {
        wake = this.tempBonus.until - ctx.tick;
      }
    }
    if (this.cf !== null) {
      const again = this.cf.update(ctx.tick);
      if (again !== null) return busy ? 1 : Math.min(again, wake);
    }
    return busy ? 1 : wake;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.shotsFired);
    h.i32(this.setIndex);
    h.u8(this.preState);
    h.u32(this.preTarget);
    for (const w of this.weapons) {
      h.bool(w !== null);
      if (w !== null) w.writeHash(h);
    }
    const sf = [...this.setFlags].sort();
    h.u32(sf.length);
    for (const f of sf) h.str(f);
    const bf = [...this.bonusFlags].sort();
    h.u32(bf.length);
    for (const f of bf) h.str(f);
    // Milestone 6: written only while present, so an object that never locked a weapon or fired continuous fire hashes as it always did.
    if (this.lock !== null) {
      h.u8(this.lock.kind === 'temporary' ? 1 : 2);
      h.u8(WEAPON_SLOTS.indexOf(this.lock.slot));
    }
    if (this.cf !== null) this.cf.writeHash(h);
    // Milestone 6b: written only while a temporary bonus is held
    if (this.tempBonus !== null) {
      h.str(this.tempBonus.name);
      h.f64(this.tempBonus.until);
    }
  }
}

const emptyDef: WeaponDef = {
  id: '', primaryDamage: 0, primaryRadius: 0, secondaryDamage: 0, secondaryRadius: 0, damageType: '', deathType: 'normal', range: 0, minRange: 0,
  projectile: null, projectileSpeed: 1, delayMinTicks: 0, delayMaxTicks: 0, clipSize: 0, clipReloadTicks: 0, autoReload: 'yes', preAttackDelayTicks: 0,
  preAttackType: 'perShot', radiusDamageAffects: [], targets: [], bonuses: [], native: {},
};

// persist: derived - the combat runtime, reachable as services.combat.runtime
export function weaponsFactory(rt: CombatRuntime): ComponentFactory {
  return {
    type: 'weapons',
    phase: 'normal',
    status: 'partial', // leech range and laser weapons are not ported
    create(obj, config, ctx): Component {
      rt.bind(ctx.world);
      const w = new Weapons(moduleKey(obj, ctx, 'weapons'), obj, config as WeaponsConfig, rt, ctx.world);
      obj.slots.weapons = w;
      return w;
    },
  };
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Weapons);
