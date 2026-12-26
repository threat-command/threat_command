// Owner: WP-C. Bodies: health, armour, damage states, death trigger (EA ActiveBody.cpp, InactiveBody.cpp,
// ImmortalBody.cpp, HighlanderBody.cpp, StructureBody.cpp). Registers body.active, body.structure, body.inactive,
// body.immortal and body.highlander. Spec: docs/components/body.md

import type {
  Component, ComponentFactory, ContentChange, Ctx, DamageInfo, DamageState, HashWriter, ObjectId, PlayerIndex, SimObject, VeterancyLevel, World,
} from '../contracts';
import { STATUS_NAMES } from '@threat-command/packs/sim';
import { hasStatus, setCondition } from '../core/status';
import { pathfinderOf } from '../construction/queries';
import { killPilot, pilotRulesOn } from '../pilot/killPilot';
import { retaliate } from '../ai/retaliate';
import { adjustDamage } from './armor';
import { friendlyFireBlocked } from './friendlyFire';
import { ablativeSoak } from './ablativeLayer';
import { dropCoverBlocks } from './dropCover';
import { noticeBlocks } from './finalNotice';
import { unbrokenCap } from './unbroken';
import { DAMAGE_HEALING, isNonHealthDamage, isSubdualDamage, makeDamageInfo } from './damage';
import type { ArmorDef } from '../contracts';
import { bestMatch } from './match';
import type { CombatRuntime } from './runtime';
import { auditDamageScale } from './audit';
import { experienceOf, moduleKey } from './slots';
import { subdualOf } from './subdual';
import { doBountyForKill } from '../power/modules/cashBounty';
import type { CombatBodySlot } from './slots';
import { persistClasses } from '../persist/registry';

export interface ArmorSetConfig {
  /** Conditions that select the set (`veteran`, `elite`, `hero`, `playerUpgrade` ...). Empty = the default set. */
  conditions: readonly string[];
  /** Ruleset armour id, or null for no armour. */
  armor: string | null;
}

/** Body config. `maxHealth` and `initialHealth` are native in gen.rules/0; `armorSets` is the object-level field gen.rules/1 passes through. */
export interface BodyConfig {
  maxHealth: number;
  initialHealth: number;
  armorSets?: readonly ArmorSetConfig[];
  subdualDamageCap?: number;
  /** Milestone 6b: `subdualHealRateMs` and `subdualHealAmount` of the body descriptors, after `convertUnits`. */
  subdualHealRateTicks?: number;
  subdualHealAmount?: number;
}

export type BodyKind = 'active' | 'structure' | 'inactive' | 'immortal' | 'highlander';

const VET_FLAGS = ['veteran', 'elite', 'hero'] as const;
const VET_FLAG: Record<VeterancyLevel, string | null> = { regular: null, veteran: 'veteran', elite: 'elite', heroic: 'hero' };

/** EA `calcDamageState` (ActiveBody.cpp:105): strict comparisons against the game-data thresholds. */
export function calcDamageState(health: number, maxHealth: number, damagedThreshold: number, reallyDamagedThreshold: number): DamageState {
  const ratio = health / maxHealth;
  if (ratio > damagedThreshold) return 'pristine';
  if (ratio > reallyDamagedThreshold) return 'damaged';
  if (ratio > 0) return 'reallyDamaged';
  return 'rubble';
}

/** Awards the killer experience for destroying the victim (EA `Object::scoreTheKill`, Object.cpp:2914). */
export function scoreTheKill(world: World, killerId: ObjectId | null, victim: SimObject): void {
  if (killerId === null) return;
  const killer = world.get(killerId);
  if (killer === undefined || killer.owner === victim.owner) return;
  if (world.relationship(killer.owner, victim.owner) !== 'enemies') return;
  world.services.economy.addSkillPointsForKill(killer, victim); // Object.cpp:2952, before the killer's own experience
  doBountyForKill(world, killer, victim); // Object.cpp:2953 (GLA Cash Bounty; pays nothing for a player without a bounty level)
  const xp = experienceOf(killer);
  if (xp === undefined || !xp.trainable) return;
  if (hasStatus(victim.status, 'underConstruction')) return; // no experience for kills under construction (Object.cpp:2960)
  const value = experienceOf(victim)?.experienceValue() ?? 0;
  if (value > 0) xp.addScaled(value);
}

export class Body implements Component, CombatBodySlot {
  readonly type: string;
  readonly key: string;
  readonly kind: BodyKind;
  health: number;
  maxHealth: number;
  readonly lastDamage = { dealt: 0, clipped: 0 };

  private state: DamageState = 'pristine';
  private vet: VeterancyLevel = 'regular';
  private readonly armorFlags = new Set<string>();
  private armorIdx = -1;
  private armor: ArmorDef | null = null;
  private subdual = 0;
  private dieCalled = false;
  private killing = false; // kill() is a scripted death, not damage: the 2050 Unbroken floor lets it through
  /** EA `Object::m_soleHealingBenefactorID` / `ExpirationFrame` (Object.cpp:1907): 0 / 0 until a non-stacking healer heals it. */
  private benefactor = 0;
  private benefactorUntil = 0;
  /** Milestone 6b (EA `ActiveBody::m_damageScalar`): the product of the damage scalars applied since creation (the Strategy Center's Hold the Line plan, 0.9); 1 = none. */
  private damageScalar = 1;

  constructor(
    type: string,
    key: string,
    kind: BodyKind,
    protected readonly obj: SimObject,
    protected cfg: BodyConfig,
    protected readonly rt: CombatRuntime,
    world: World,
  ) {
    this.type = type;
    this.key = key;
    this.kind = kind;
    this.maxHealth = cfg.maxHealth;
    this.health = kind === 'inactive' ? 0 : Math.min(cfg.initialHealth, cfg.maxHealth);
    this.world_ = world;
    this.selectArmor();
    this.state = kind === 'inactive' ? 'pristine' : this.calc();
  }

  protected readonly world_: World;

  private get gd() {
    return this.world_.gameData;
  }

  private calc(): DamageState {
    return calcDamageState(this.health, this.maxHealth, this.gd.unitDamagedThreshold, this.gd.unitReallyDamagedThreshold);
  }

  private selectArmor(): void {
    const sets = this.cfg.armorSets ?? [];
    this.armorIdx = bestMatch(sets.map((s) => s.conditions), this.armorFlags);
    const set = this.armorIdx < 0 ? undefined : sets[this.armorIdx];
    this.armor = set === undefined || set.armor === null ? null : this.rt.data.armor(set.armor) ?? null;
  }

  setArmorCondition(name: string, on: boolean): void {
    if (on === this.armorFlags.has(name)) return;
    if (on) this.armorFlags.add(name);
    else this.armorFlags.delete(name);
    this.selectArmor();
  }

  /** GLA milestone: whether an armour-set flag is on (the scenario `setFlag` check). */
  hasArmorSetCondition(name: string): boolean {
    return this.armorFlags.has(name);
  }

  /** The contract name (`BodySlot`): same as `setArmorCondition`. */
  setArmorSetCondition(name: string, on: boolean): void {
    this.setArmorCondition(name, on);
  }

  /**
   * Milestone 7 (live content): the armour a set names was swapped. The armour table itself is updated in place and needs nothing; `maxHealth` and
   * `initialHealth` are copied when the object is created (EA does the same), so a live change reaches new objects only.
   */
  onContentChanged(_ctx: Ctx, change: ContentChange): void {
    if (!change.templates.has(this.obj.template.id)) return;
    const spec = this.obj.template.components.find((c) => c.key === this.key && c.type === this.type);
    const armorSets = (spec?.config as BodyConfig | undefined)?.armorSets;
    if (armorSets === undefined) return;
    this.cfg = { ...this.cfg, armorSets };
    this.selectArmor();
  }

  /** Milestone 6b (EA `ActiveBody::applyDamageScalar`): multiplies the damage scalar; every later non-unresistable hit is scaled by it (after the armour). */
  applyDamageScalar(factor: number): void {
    this.damageScalar *= factor;
  }

  /** The current damage scalar (1 = none). */
  damageScalarOf(): number {
    return this.damageScalar;
  }

  /** EA `ActiveBody::setMaxHealth`. */
  setMaxHealth(max: number, mode: 'sameCurrent' | 'preserveRatio' | 'addCurrent'): void {
    if (this.kind === 'inactive') return;
    const prevMax = this.maxHealth;
    this.maxHealth = max;
    if (mode === 'preserveRatio') this.changeHealth(prevMax > 0 ? max * (this.health / prevMax) - this.health : 0);
    else if (mode === 'addCurrent') this.changeHealth(max - prevMax);
    else this.changeHealth(0); // sameCurrent: keep the health, clamped to the new maximum
  }

  damageState(): DamageState {
    return this.state;
  }

  armorAdjust(damageType: string, amount: number): number {
    if (this.kind === 'inactive') return damageType === 'unresistable' ? amount : 0;
    return this.stripArmor(damageType, amount, adjustDamage(this.armor, damageType, amount));
  }

  /**
   * The Drone Cloud (2050, FI-7 S1): an object that carries the `stripped` status takes at least the full damage of every type, so armour never lowers a hit (a weakness, a coefficient above 1, stays).
   * The status is set only by the cloud's aura, so no Zero Hour object has it and the Zero Hour damage path is unchanged.
   */
  private stripArmor(damageType: string, raw: number, adjusted: number): number {
    if (damageType === DAMAGE_HEALING || adjusted >= raw || !hasStatus(this.obj.status, 'stripped')) return adjusted;
    return raw;
  }

  /** A bridge and its towers can be destroyed and brought back by repair (EA `ActiveBody::attemptDamage` "special case for bridges"). */
  private get revivable(): boolean {
    const k = this.obj.template.kinds;
    return k.includes('bridge') || k.includes('bridgeTower');
  }

  heal(amount: number, source?: ObjectId): void {
    if (this.kind === 'inactive') return;
    const revivable = this.revivable;
    if (this.health <= 0 && !revivable) return;
    this.changeHealth(amount);
    if (revivable) for (const c of this.obj.components) c.onHealing?.({ tick: this.world_.tick, world: this.world_, self: this.obj }, amount, source ?? null);
  }

  kill(source: ObjectId | null = null): void {
    const sourcePlayer = source === null ? null : this.world_.get(source)?.owner ?? null;
    this.killing = true;
    try {
      this.attemptDamage(makeDamageInfo({ source, sourcePlayer, damageType: 'unresistable', amount: this.health > 0 ? this.health : 1 }));
    } finally {
      this.killing = false;
    }
  }

  /** EA `internalChangeHealth`: clamp, then recompute the damage state and tell the object's components. */
  changeHealth(delta: number): void {
    this.health += delta;
    if (this.health > this.maxHealth) this.health = this.maxHealth;
    if (this.health < 0) this.health = 0;
    if (this.kind === 'immortal' && this.health < 1) this.health = Math.min(1, this.maxHealth); // never dies (ImmortalBody.cpp:44)
    const next = this.calc();
    if (next !== this.state) {
      const from = this.state;
      this.state = next;
      this.syncConditions();
      this.world_.notifyDamageState(this.obj, from, next);
      // A structure that falls into rubble stops blocking the pathfinder and becomes rubble cells (EA `ActiveBody::setCorrectDamageState`); a no-op for objects that are not obstacles.
      if (next === 'rubble') pathfinderOf(this.world_)?.rubbleObstacle(this.obj);
    }
  }

  private syncConditions(): void {
    setCondition(this.obj.conditions, 'damaged', this.state === 'damaged');
    setCondition(this.obj.conditions, 'reallyDamaged', this.state === 'reallyDamaged');
    setCondition(this.obj.conditions, 'rubble', this.state === 'rubble');
  }

  attemptDamage(info: DamageInfo): void {
    if (friendlyFireBlocked(this.world_, this.obj, info)) return; // 2050 `gameData.friendlyFire` off: a shot at the shooter's own side or an ally does nothing
    if (noticeBlocks(this.obj, info)) return; // 2050 Final Notice: no weapon or field damage while the notice runs (combat/finalNotice.ts)
    if (dropCoverBlocks(this.obj, info)) return; // 2050 Comet: no damage from take-off until its first bomb leaves (combat/dropCover.ts)
    if (this.kind === 'inactive') return this.attemptDamageInactive(info);
    if (this.health <= 0 && !this.revivable) return; // dead already (EA `isEffectivelyDead`); a bridge goes on taking damage

    // Null Directive pilot P4: a hacker inside the main building takes no damage from anything (`container.hackers`)
    if (this.obj.containedBy !== null && info.damageType !== DAMAGE_HEALING && (this.world_.get(this.obj.containedBy)?.slots.contain as { ridersImmune?(): boolean } | undefined)?.ridersImmune?.() === true) return;

    if (info.damageType === DAMAGE_HEALING) {
      const heal = adjustDamage(this.armor, info.damageType, info.amount);
      if (heal > 0) this.changeHealth(heal);
      return;
    }

    let raw = info.amount;
    if (this.kind === 'highlander' && info.damageType !== 'unresistable') raw = Math.min(raw, this.health - 1);

    let amount = this.stripArmor(info.damageType, raw, adjustDamage(this.armor, info.damageType, raw));
    this.lastDamage.dealt = 0;
    this.lastDamage.clipped = 0;

    if (isSubdualDamage(info.damageType)) {
      this.addSubdual(amount);
      return;
    }
    if (info.damageType === 'killGarrisoned') {
      // ActiveBody.cpp:445: floor(amount) occupants of a garrisonable building die, unless it is immune to clear-building attacks (the garrison decides)
      this.obj.slots.garrison?.killOccupants?.(Math.floor(info.amount), info.source);
      return;
    }
    if (info.damageType === 'disarm') {
      // Weapon.cpp:2533: a disarm shot spends a mine (a regenerating one keeps its object); another kind of object takes nothing from it
      const mine = this.obj.components.find((c) => typeof (c as { disarm?: unknown }).disarm === 'function') as (Component & { disarm(): void }) | undefined;
      if (mine !== undefined) mine.disarm();
      else if (['mine', 'boobyTrap', 'demoTrap'].some((k) => this.obj.template.kinds.includes(k))) this.world_.destroy(this.obj.id);
      return;
    }
    if (info.damageType === 'status') {
      this.statusDamage(info, amount);
      return;
    }
    if (info.damageType === 'killPilot' && pilotRulesOn(this.world_)) {
      // GLA milestone (WP-B, pilot/killPilot.ts): the pilot dies, not the vehicle (gen.rules/5 content only; the stock rules keep it a no-op)
      killPilot(this.world_, this.obj, info);
      return;
    }
    if (isNonHealthDamage(info.damageType)) return; // killPilot: reported by the caller, no health change in M4
    if (info.damageType !== 'unresistable') amount *= this.damageScalar; // ActiveBody.cpp:520: battle-plan armour bonuses; never on unresistable damage
    if (info.damageType !== 'unresistable') amount = this.assistScaled(amount, info.sourcePlayer); // game setup handicap (PlayerSetup.assist): enemy damage dealt and taken
    if (info.damageType !== 'unresistable') amount *= auditDamageScale(this.world_, this.obj, info.sourcePlayer); // 2050 Audit mark: the marking player's damage to a marked object rises (combat/audit.ts); exactly 1 when no mark is up
    if (info.damageType !== 'unresistable') amount = ablativeSoak(this.obj, amount); // 2050 Ablative Airframes: the layer soaks the first points (combat/ablativeLayer.ts)

    if (!this.killing) amount = unbrokenCap(this.world_, this.obj, amount, this.health); // 2050 Unbroken: an owner's marked vehicle keeps 1 health while the power runs, whatever the damage kind

    if (!(amount > 0)) return;
    const prev = this.health;
    this.changeHealth(-amount);
    // EA records the full armour-adjusted amount as `dealt` and the part the floor at 0 let through as `clipped`
    // (ActiveBody.cpp:564); slow death reads `dealt - clipped` as the overkill.
    this.lastDamage.dealt = amount;
    this.lastDamage.clipped = prev - this.health;
    this.world_.emit({ type: 'damaged', victim: this.obj.id, source: info.source, amount: this.lastDamage.clipped, damageType: info.damageType });
    if (this.health < prev) this.world_.notifyDamage(this.obj, info);
    if (this.health <= 0 && prev > 0) {
      scoreTheKill(this.world_, info.source, this.obj);
      this.world_.kill(this.obj.id, { damage: info, killer: info.source });
    }
    retaliate(this.world_, this.obj, info); // ActiveBody.cpp:688, after the death: the friends of a victim that is dead still go for the aggressor
  }

  /**
   * `PlayerSetup.assist`: the attacker's `damage` factor multiplies and the victim owner's `armor` factor divides damage between enemies. Nothing at all happens (no float
   * operation) while neither side has an assist, so every other world is bit-identical.
   */
  private assistScaled(amount: number, sourcePlayer: PlayerIndex | null): number {
    const players = this.world_.players;
    const dealer = sourcePlayer === null ? null : players[sourcePlayer]?.assist ?? null;
    const taker = players[this.obj.owner]?.assist ?? null;
    if ((dealer === null || (dealer.damage === 1 && dealer.versus === undefined)) && (taker === null || (taker.armor === 1 && taker.versus === undefined))) return amount;
    if (sourcePlayer === null || this.world_.relationship(sourcePlayer, this.obj.owner) !== 'enemies') return amount;
    // `versus` (the Easy help aimed at one opponent): the other party's row, 1 without one
    const damage = dealer === null ? 1 : dealer.versus === undefined ? dealer.damage : dealer.versus.find((r) => r.player === this.obj.owner)?.damage ?? 1;
    const armor = taker === null ? 1 : taker.versus === undefined ? taker.armor : taker.versus.find((r) => r.player === sourcePlayer)?.armor ?? 1;
    if (damage !== 1) amount *= damage;
    if (armor !== 1) amount /= armor;
    return amount;
  }

  // ---- Milestone 6b: subdual (combat/subdual.ts) ----
  canBeSubdued(): boolean {
    return (this.cfg.subdualDamageCap ?? 0) > 0;
  }

  subdualDamage(): number {
    return this.subdual;
  }

  subdualHealRateTicks(): number {
    return this.cfg.subdualHealRateTicks ?? 0;
  }

  /** EA `internalAddSubdualDamage` + `onSubdualChange` + `notifySubdualDamage`. */
  private addSubdual(amount: number): void {
    if (!this.canBeSubdued()) return; // "Subdual damage can't affect you if you can't be subdued"
    const was = this.isSubdued();
    this.subdual = Math.max(0, Math.min(this.cfg.subdualDamageCap ?? 0, this.subdual + amount));
    const now = this.isSubdued();
    if (was !== now) this.onSubdualChange(now);
    if (amount > 0) subdualOf(this.world_)?.notify(this.obj, this.subdualHealRateTicks());
  }

  private isSubdued(): boolean {
    return this.maxHealth <= this.subdual;
  }

  private onSubdualChange(nowSubdued: boolean): void {
    if (this.obj.template.kinds.includes('projectile')) {
      // "There is no coming back from being jammed": a jammed missile is lost (EA re-aims it at a scattered point; the missile AI's jam is not ported)
      if (nowSubdued && this.health > 0) this.kill(null);
      return;
    }
    this.world_.setDisabled(this.obj, 'subdued', nowSubdued);
    if (!nowSubdued && this.obj.template.kinds.includes('fsInternetCenter')) {
      // EA (ActiveBody.cpp:1295, Patch 1.01): "Any unit inside an internet center is a hacker! Order them to start hacking again."
      for (const id of this.obj.slots.contain?.passengers() ?? []) {
        const rider = this.world_.get(id);
        (rider?.components.find((c) => c.type === 'ai.hackInternet') as { hack?: { start(): void } } | undefined)?.hack?.start();
      }
    }
  }

  healSubdual(): boolean {
    const amount = this.cfg.subdualHealAmount ?? 0;
    const was = this.isSubdued();
    this.subdual = Math.max(0, this.subdual - amount);
    if (was !== this.isSubdued()) this.onSubdualChange(this.isSubdued());
    return this.subdual > 0;
  }

  /** EA `doStatusDamage` (ActiveBody.cpp:485): the amount is milliseconds of the status the weapon names (`damageStatusType`, e.g. `faerieFire`). */
  private statusDamage(info: DamageInfo, amount: number): void {
    const weapon = info.weapon === null ? undefined : this.rt.data.weapon(info.weapon);
    const status = weapon?.native.damageStatusType;
    if (typeof status !== 'string' || !(STATUS_NAMES as readonly string[]).includes(status)) return;
    subdualOf(this.world_)?.addStatus(this.world_, this.obj, status, Math.ceil((amount * 3) / 100));
  }

  /**
   * EA `Object::attemptHealingFromSoleBenefactor`: healing from a non-stacking healer (ambulance, propaganda, radius auto-heal).
   * Accepted when no benefactor holds the object any more (`now > expiry`) or the same one calls again; it then holds the
   * object for `duration` ticks. False when another benefactor still holds it.
   */
  healFromSoleBenefactor(amount: number, source: SimObject, duration: number): boolean {
    const now = this.world_.tick;
    if (now > this.benefactorUntil || this.benefactor === source.id) {
      this.benefactor = source.id;
      this.benefactorUntil = now + duration;
      this.attemptDamage(makeDamageInfo({ source: source.id, sourcePlayer: source.owner, damageType: DAMAGE_HEALING, amount }));
      return true;
    }
    return false;
  }

  /** InactiveBody.cpp:63: ignores everything except unresistable damage, which kills it once. */
  private attemptDamageInactive(info: DamageInfo): void {
    if (info.damageType !== 'unresistable' || this.dieCalled) return;
    this.dieCalled = true;
    this.world_.kill(this.obj.id, { damage: info, killer: info.source });
  }

  onVeterancy(_ctx: Ctx, level: VeterancyLevel): void {
    if (this.kind === 'inactive' || level === this.vet) return;
    const bonus = this.gd.veterancyHealthBonus;
    const mult = bonus[level] / bonus[this.vet];
    this.vet = level;
    // EA ActiveBody::onVeterancyLevelChanged: scale max health, keep the health ratio (PRESERVE_RATIO).
    const prevMax = this.maxHealth;
    this.maxHealth = this.maxHealth * mult;
    this.changeHealth(this.maxHealth * (this.health / prevMax) - this.health);
    for (const f of VET_FLAGS) this.armorFlags.delete(f);
    const flag = VET_FLAG[level];
    if (flag !== null) this.armorFlags.add(flag);
    this.selectArmor();
  }

  writeHash(h: HashWriter): void {
    h.f64(this.health);
    h.f64(this.maxHealth);
    h.u8(this.state === 'pristine' ? 0 : this.state === 'damaged' ? 1 : this.state === 'reallyDamaged' ? 2 : 3);
    h.u8(this.vet === 'regular' ? 0 : this.vet === 'veteran' ? 1 : this.vet === 'elite' ? 2 : 3);
    const flags = [...this.armorFlags].sort();
    h.u32(flags.length);
    for (const f of flags) h.str(f);
    h.f64(this.subdual);
    h.bool(this.dieCalled);
    if (this.damageScalar !== 1) h.f64(this.damageScalar); // written only while a scalar is applied, so every other state hashes as before
    if (this.benefactor !== 0) {
      // written only once a non-stacking healer has acted, so every state without one hashes as before
      h.u32(this.benefactor);
      h.f64(this.benefactorUntil);
    }
  }
}

// persist: derived - the combat runtime, reachable as services.combat.runtime
function bodyFactory(type: string, kind: BodyKind, rt: CombatRuntime): ComponentFactory {
  return {
    type,
    phase: 'normal',
    status: 'ported',
    create(obj, config, ctx): Component {
      rt.bind(ctx.world);
      const body = new Body(type, moduleKey(obj, ctx, type), kind, obj, config as BodyConfig, rt, ctx.world);
      obj.slots.body = body;
      return body;
    },
  };
}

export function bodyFactories(rt: CombatRuntime): ComponentFactory[] {
  return [
    bodyFactory('body.active', 'active', rt),
    bodyFactory('body.structure', 'structure', rt),
    bodyFactory('body.inactive', 'inactive', rt),
    bodyFactory('body.immortal', 'immortal', rt),
    bodyFactory('body.highlander', 'highlander', rt),
  ];
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Body);
