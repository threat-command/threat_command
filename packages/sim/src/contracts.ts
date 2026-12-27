// @threat-command/sim contracts (Milestone 4, phase 0). Plan: docs/plans/milestone-4.md sections 5.1-5.4, 5.9, 8, 15.
//
// Every package (WP-A kernel/AI, WP-B map/move/path, WP-C combat, WP-D client) codes against this file.
// It is orchestrator-owned after phase 0: do not edit it from a work package. If a contract is wrong,
// raise it in the merge note and let the orchestrator change it once for everybody.
//
// Conventions (plan 5.1): EA coordinates, x and y on the ground, z up, world units; yaw in radians,
// counter-clockwise from +x; time in ticks (30 per second); speeds per tick, accelerations per tick^2,
// turn rates radians per tick. Ids are integers from 1, never reused in a game. Everything iterates in
// ascending id. This file is types plus a few constants and no behaviour.
//
// Milestone 6 phase 0 added (all additive; M4 and M5 callers compile unchanged): controllers and the read-only world view,
// command sources, the M6 commands, events and rejection reasons, the vision and victory services, snapshot v3, the roster,
// the compiled skirmish AI shape, `GameData.ai` / `GameData.vision`, `TemplateDef.parking`, `MapSource.areas`.
//
// Milestone 7 phase 0 added (all additive; a world without `SimConfig.live` behaves as before and writes the same hash bytes): the
// `overlay.apply` command with its four rejection reasons and the rejection `detail`, the `overlayApplied` event, `SimConfig.live`
// (`LiveConfig`), the `Component.onContentChanged` rebind hook with its `ContentChange`, and `World.live` / `World.contentState()`.
//
// Milestone 6b phase 0 added (all additive; a world that registers no special power and never changes an owner writes the same hash bytes): the special-power
// and science kernel (`SpecialPowerDef`, `PowerService`, `PowerSlot`, `World.powers`, the commands `purchaseScience`, `specialPower`, `specialPowerShortcut`, `combatDrop`,
// `hackInternet`, `battlePlan`, their rejection reasons and events), the owner change (`World.changeOwner`, `Component.onOwnerChanged`, the `ownerChanged` event), named
// map objects (`SimObject.name`, `World.named`, `MapPlacement.name`), the slots `specialPowerUpdate`, `slaved` and `garrison`, the `deliverPayload` OCL step, the
// statuses `faerieFire`, `garrisoned` and `mineArmed`, and snapshot v4 (`Snapshot.garrison`, `PlayerBlock.sciences` / `powers` / `publicTimers`).

import type { CompiledMission, ObjectiveState, OverlayChange, OverlayIssue, OverlayV1, SimComponentSpec } from '@threat-command/packs/sim';
import type { RulesetInput } from './content/compile';

// ---------------------------------------------------------------------------------------------------------
// Basics

export type ObjectId = number;
/** Index into `World.players`. Player 0 is the neutral player. */
export type PlayerIndex = number;
/** Index into `SimContent.templates`. Fits u16 (the snapshot stores it as one). */
export type TemplateIndex = number;

export interface Vec2 { x: number; y: number }
export interface Vec3 { x: number; y: number; z: number }

/** A fixed-size bit set of u32 words (model conditions: 4 words; object status: 2 words). */
export type BitWords = Uint32Array;

export type Layer = 'ground' | 'air';

/** Ticks per second. */
export const TICKS_PER_SECOND = 30;

/** `update()` return value: ticks until the next call (>= 1, integer), or `SLEEP_FOREVER` until woken. */
export type Sleep = number;
export const SLEEP_FOREVER: Sleep = Number.POSITIVE_INFINITY;

/** Update phase of a component (EA `UpdateModule.h:85`): initial 0, physics 1, normal 2, final 3. */
export type Phase = 'initial' | 'physics' | 'normal' | 'final';
export const PHASES: readonly Phase[] = ['initial', 'physics', 'normal', 'final'];

export type DamageState = 'pristine' | 'damaged' | 'reallyDamaged' | 'rubble';
export type VeterancyLevel = 'regular' | 'veteran' | 'elite' | 'heroic';
export const VETERANCY_LEVELS: readonly VeterancyLevel[] = ['regular', 'veteran', 'elite', 'heroic'];

export type Relationship = 'allies' | 'enemies' | 'neutral';

/** Skirmish AI difficulty (Milestone 6, decision M6-D1). */
export type Difficulty = 'easy' | 'normal' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

/**
 * Who issued a command (Milestone 6): a `player` (the client, a scenario) or a computer player's `ai` controller. Controller
 * commands are applied first in a tick (step 1), before human commands, and are logged with their source so a game replays
 * with the controllers off (docs/components/controllers.md).
 */
export type CommandSource = 'player' | 'ai';

/** Recursively read-only view of a type; functions are left alone (a TypeScript guard, see `ReadonlyWorldView`). */
export type DeepReadonly<T> = T extends (...args: never[]) => unknown ? T
  : T extends ReadonlySet<infer U> ? ReadonlySet<DeepReadonly<U>>
  : T extends ReadonlyMap<infer K, infer V> ? ReadonlyMap<K, DeepReadonly<V>>
  : T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
  : T;

export type WeaponSlot = 'primary' | 'secondary' | 'tertiary';
export const WEAPON_SLOTS: readonly WeaponSlot[] = ['primary', 'secondary', 'tertiary'];

export type TurretSlot = 'main' | 'alt';

/** An attack target: an object or a ground position (force fire). */
export type Target = { kind: 'object'; id: ObjectId } | { kind: 'position'; pos: Vec3 };

/** Collision shape (EA `Geometry.cpp`). Box circle radius is sqrt(major^2 + minor^2) (plan 3.5). */
export interface Geometry {
  shape: 'sphere' | 'cylinder' | 'box';
  majorRadius: number;
  minorRadius: number;
  height: number;
}

// ---------------------------------------------------------------------------------------------------------
// Deterministic helpers every component is handed

/** Writes the canonical little-endian byte stream the state hash (FNV-1a 32) consumes. Floats are 8 IEEE bytes. */
export interface HashWriter {
  u8(v: number): void;
  u32(v: number): void;
  i32(v: number): void;
  f64(v: number): void;
  bool(v: boolean): void;
  /** UTF-16 code units as u16s, prefixed by the length as u32. */
  str(v: string): void;
  /** Raw bytes, no length prefix. */
  bytes(v: Uint8Array): void;
}

/** The logic RNG stream (xoshiro128**, SplitMix32-seeded). Its state is part of the hash. */
export interface Rng {
  /** Next raw 32-bit output as an unsigned integer. */
  next32(): number;
  /** Uniform integer in [lo, hi], inclusive, by rejection sampling (no modulo bias). */
  int(lo: number, hi: number): number;
  /** Uniform real in [lo, hi). */
  real(lo: number, hi: number): number;
  /** The four 32-bit state words. */
  getState(): readonly [number, number, number, number];
  setState(s: readonly [number, number, number, number]): void;
  writeHash(h: HashWriter): void;
}

// ---------------------------------------------------------------------------------------------------------
// Components (plan 5.2)

export interface DamageInfo {
  /** The attacker, or null for environmental damage. */
  source: ObjectId | null;
  sourcePlayer: PlayerIndex | null;
  /** Ruleset damage type name, engine spelling (`armorPiercing`, `unresistable`, `subdualUnresistable` ...). */
  damageType: string;
  /** Ruleset death type name (`normal`, `exploded` ...). */
  deathType: string;
  /** Raw amount before armour. */
  amount: number;
  /** Ruleset weapon id, or null when not from a weapon. */
  weapon: string | null;
  /**
   * The player whose field, poison or fire this damage is, on the ticks that outlive the shot and carry no `sourcePlayer` (so kill credit is unchanged). Read only by the friendly-fire rule
   * (combat/friendlyFire.ts): a field laid by a player does not hurt that player's or an ally's objects on later ticks either. Absent on every other hit.
   */
  laidBy?: PlayerIndex;
}

export interface DeathInfo {
  damage: DamageInfo;
  killer: ObjectId | null;
}

/** Context passed to creation, hooks and updates. */
export interface Ctx {
  readonly tick: number;
  readonly world: World;
  readonly self: SimObject;
}

export interface UpdateContext extends Ctx {
  readonly phase: Phase;
}

export interface CreateContext {
  readonly tick: number;
  readonly world: World;
  readonly template: TemplateDef;
}

export interface Component {
  /** Engine type, `body.active`. */
  readonly type: string;
  /** Module tag from the ruleset, opaque. */
  readonly key: string;
  update?(ctx: UpdateContext): Sleep;
  /**
   * An upgrade this module still takes after its upgrade mux has fired (a minefield's second stage, `UpgradedTriggeredBy`). `affectedByUpgrade` counts it, so the
   * button for that upgrade is not greyed as already owned. Engine extension: EA's `wouldUpgrade` is false once the mux fired, which left that button dead.
   */
  acceptsUpgrade?(upgrade: string): boolean;
  /** `upgrade` is a later stage of this module that cannot be taken yet (its first stage is not done): the bar says a requirement is missing, not that it is owned. */
  awaitsUpgrade?(upgrade: string): boolean;
  onCreate?(ctx: Ctx): void;
  onDamage?(ctx: Ctx, info: DamageInfo): void;
  onDamageState?(ctx: Ctx, from: DamageState, to: DamageState): void;
  /**
   * Milestone 3b (EA `BehaviorModule::onHealing`): health was added to the object by `BodySlot.heal` (a repair, an auto-heal); `source` is the healer's id when the caller named
   * one. Called only for a bridge or a bridge tower, which carry a repair across all their parts.
   */
  onHealing?(ctx: Ctx, amount: number, source: ObjectId | null): void;
  onDie?(ctx: Ctx, info: DeathInfo): void;
  /** `World.destroy` (a removal that does not go through `kill`: script, debug, a scripted cleanup): undo any effect the object holds on other objects. Not called twice for one object. */
  onDestroy?(ctx: Ctx): void;
  onVeterancy?(ctx: Ctx, level: VeterancyLevel): void;
  // Milestone 5 hooks (all optional, called in module order).
  /** Create modules' `onBuildComplete` (EA `CreateModule::onBuildComplete`): after construction completes, or once at load / when produced (`World.buildComplete`). */
  onBuildComplete?(ctx: Ctx): void;
  /** The collide pass (docs/components/collide.md): `self` is one side, `other` the object it overlaps. The mover's side is called first. */
  onCollide?(ctx: Ctx, other: SimObject): void;
  /** The object's overall disabled state changed (any flag set while none was, or the last flag cleared). */
  onDisabledEdge?(ctx: Ctx, becomingDisabled: boolean): void;
  /** The object entered (`container` is its id) or left (`null`) a container. */
  onContained?(ctx: Ctx, container: ObjectId | null): void;
  /** The object's sale began (EA `onSold`); power plants and producers stop here. */
  onSold?(ctx: Ctx): void;
  /**
   * Milestone 7 (live tuning, docs/components/live-content.md): the world's compiled definitions were updated in place by an
   * `overlay.apply`. Called for every live object in ascending id, on each of its components in module order, after the update
   * and before the tick's component updates. A component that keeps a derived copy (a locomotor) or an id (a weapon, armour or
   * locomotor slot) of a changed definition re-derives it here, keeping its own state (ammo, reload, velocity). Components that
   * read content on every use need nothing.
   */
  onContentChanged?(ctx: Ctx, change: ContentChange): void;
  /**
   * Milestone 6b (docs/components/owner-change.md): the object's owner changed from `from` to `to` (`World.changeOwner`: a capture, a defection, a script). Called AFTER the switch,
   * on every component in module order, like EA's module `onCapture`. A component that registered the object with its owner (a supply centre, a radar count, a power
   * contribution, a team) moves the registration here; one that reads `obj.owner` on every use needs nothing.
   */
  onOwnerChanged?(ctx: Ctx, from: PlayerIndex, to: PlayerIndex, reason: OwnerChangeReason): void;
  /** Present on upgrade modules: `World.updateUpgradeModules` drives it (docs/components/upgrade-mux.md). */
  readonly upgrade?: UpgradeModuleHandle;
  /** Every component contributes all of its mutable state, in a fixed order. */
  writeHash(h: HashWriter): void;
}

/** What an upgrade module exposes to the kernel's mux (EA `UpgradeMux`, plan 3.6). `executed` is part of the module's own hash. */
export interface UpgradeModuleHandle {
  readonly triggeredBy: readonly string[];
  readonly conflictsWith: readonly string[];
  readonly requiresAll: boolean;
  /** Object upgrades removed (from the object) before the effect runs. */
  readonly removes: readonly string[];
  executed: boolean;
  /** `upgradeImplementation`: the effect. */
  apply(ctx: Ctx): void;
  /** `UpgradeMux::resetUpgrade`: a trigger upgrade was removed from the object; undo the effect. */
  reset?(ctx: Ctx): void;
}

/** Disabled types in EA order (`DisabledTypes.cpp`); the names of `DISABLED_NAMES` in `@threat-command/packs/sim`. */
export type DisabledType = 'default' | 'hacked' | 'emp' | 'held' | 'paralyzed' | 'unmanned' | 'underpowered'
  | 'freefall' | 'awestruck' | 'brainwashed' | 'subdued' | 'scriptDisabled' | 'scriptUnderpowered'
  // GLA milestone (append-only): a military factory or Internet Center paused by a Saboteur (`infiltrate.militaryFactory`, `infiltrate.internetCenter`)
  | 'sabotaged';

/** `SimObject.constructionPercent` of a finished object (EA `CONSTRUCTION_COMPLETE`, `BuildAssistant.h:49`). 0..100 while building, below 0 while being sold. */
export const CONSTRUCTION_COMPLETE = -1;

export interface ComponentFactory {
  readonly type: string;
  readonly phase: Phase;
  readonly status: 'ported' | 'partial';
  /**
   * Disabled types under which `update` still runs (EA `getDisabledTypesToProcess`). Default: none, so a disabled object's
   * module sleeps in place. `'all'` runs under every flag. M4 values: `ai.*` `['held']`, `physics` and `slowDeath.*` `'all'`.
   */
  readonly disabledTypesToProcess?: readonly DisabledType[] | 'all';
  /** `config` is the validated component config (v1 or v2); the factory attaches its slot to `obj.slots` itself. */
  create(obj: SimObject, config: unknown, ctx: CreateContext): Component;
}

export interface ComponentRegistry {
  register(factory: ComponentFactory): void;
  get(type: string): ComponentFactory | undefined;
  /** Registered types in registration order. */
  types(): readonly string[];
}

// ---------------------------------------------------------------------------------------------------------
// Slots: typed cross-component references, at most one each, filled by components on attach (plan 5.1).
// Cross-component calls go through slots, never through a search by component type.

export interface BodySlot {
  /** Current health in hit points. */
  health: number;
  maxHealth: number;
  damageState(): DamageState;
  /** Armour, bonuses, health change, damage-state hooks, death when health reaches 0 (plan 3.5 order). */
  attemptDamage(info: DamageInfo): void;
  /** Deals the current health as unresistable damage. */
  kill(source?: ObjectId | null): void;
  /** Restores health, capped at max. `source` names the healer for a bridge and its towers, which pass a repair on to each other. */
  heal(amount: number, source?: ObjectId): void;
  // Milestone 5 (upgrades, construction, auto-heal). Owner of the real implementation: WP-C's combat classes (extended in phase 0).
  /** Sets or clears an armour-set condition flag (`playerUpgrade`, ...); the best matching set is re-selected. */
  setArmorSetCondition(name: string, on: boolean): void;
  /** GLA milestone: whether the armour-set flag is on (the scenario `setFlag` check reads it). Optional for stand-in bodies. */
  hasArmorSetCondition?(name: string): boolean;
  /** EA `ActiveBody::setMaxHealth`: `sameCurrent` keeps the current health (clamped), `preserveRatio` keeps health / max, `addCurrent` adds the difference. */
  setMaxHealth(max: number, mode: 'sameCurrent' | 'preserveRatio' | 'addCurrent'): void;
  /** EA `internalChangeHealth`: adds `delta` (negative damages), clamps to [0, max], and updates the damage state; no armour, no events, no death. */
  changeHealth(delta: number): void;
}

/** EA `GuardMode` (AIGuard.h): `normal` chases an enemy out to the outer range, `withoutPursuit` does not leave the inner range (AIGuard.cpp:512), `flyingUnitsOnly` looks for flying enemies only (AIGuard.cpp:284). Absent means `normal`. */
export type GuardMode = 'normal' | 'withoutPursuit' | 'flyingUnitsOnly';

/** The orders a unit may queue (Shift): what `AiSlot.queueOrder` takes and the queue holds. */
export type QueuedGoal = Extract<AiGoal, { kind: 'move' | 'attackMove' | 'attackObject' }>;
/** EA `AIUpdateInterface::MAX_WAYPOINTS`: a unit holds at most this many queued orders (a further one is dropped, as `queueWaypoint` returns false). */
export const ORDER_QUEUE_LIMIT = 16;
/** A patrol's points (the 2050 `patrol` command): the queue's size, so the same limit. */
export const PATROL_POINT_LIMIT = 16;

export type AiGoal =
  | { kind: 'idle' }
  | { kind: 'move'; to: Vec2 }
  | { kind: 'attackMove'; to: Vec2 }
  | { kind: 'attackObject'; target: ObjectId }
  | { kind: 'attackPosition'; to: Vec2 }
  /** `radius` set: a Guard Area (2050), a circle the unit roams and defends; absent: a plain guard point. */
  | { kind: 'guardPosition'; at: Vec2; radius?: number }
  | { kind: 'guardObject'; target: ObjectId };

/** What a top-level AI behaviour may use: the machine's env without the machine (docs/components/ai-states.md). */
export interface AiBehaviourEnv {
  readonly obj: SimObject;
  readonly world: World;
  readonly tick: number;
  loco(): Locomotion | undefined;
  weapons(): WeaponsSlot | undefined;
  turrets(): TurretsSlot | undefined;
  /** Vision range of the template. */
  vision(): number;
}

/**
 * A named top-level AI state run by the M4 machine (`ai/machine.ts`): the dozer's tasks, a truck's docking, a passenger
 * entering a container. A result is `CONTINUE` (-1), `SUCCESS` (-2), `FAILURE` (-3) or a positive tick count to sleep
 * (constants in `ai/machine.ts`); SUCCESS and FAILURE return the machine to `idle`. `writeHash` contributes all state.
 */
export interface AiBehaviour {
  readonly name: string;
  onEnter(env: AiBehaviourEnv): number;
  update(env: AiBehaviourEnv): number;
  onExit(env: AiBehaviourEnv): void;
  writeHash(h: HashWriter): void;
}

/** Builds the behaviour `AiSlot.dock` / `AiSlot.enter` / ... run for an object; registered with `World.registerAiBehaviour`. */
export type AiBehaviourFactory = (obj: SimObject, world: World, arg: unknown) => AiBehaviour;

/** Who gave the order: a player command or the AI (docks and busy states differ by source). */
export type AiCommandSource = CommandSource;

/** The AI state machine surface the command dispatcher and other components call. Owner: WP-A. */
export interface AiSlot {
  /** Name of the leaf state (`idle`, `moveTo`, `attackObject.fire` ...). For tests and the debug overlay. */
  stateName(): string;
  /** Current top-level goal as last commanded (or `idle`). */
  goal(): AiGoal;
  moveTo(to: Vec2): void;
  attackMove(to: Vec2): void;
  /** `from` is the source of the command ('ai' for a skirmish AI's order): a 2050 unit given an order by a skirmish AI may be turned on a threat on the way (rule B). Absent: a person's order. */
  attackObject(target: ObjectId, from?: AiCommandSource): void;
  /**
   * `maxShots` (GLA milestone, additive; EA `aiAttackPosition(pos, maxShotsToFire, ...)` and `Weapon::setMaxShotCount`): the attack ends after that many shots of the object. Absent = until told otherwise
   * (the Scud Storm's OCL `attack` step passes `NumberOfShots`).
   */
  attackPosition(to: Vec2, maxShots?: number): void;
  guardPosition(at: Vec2, mode?: GuardMode): void;
  guardObject(target: ObjectId, mode?: GuardMode): void;
  /** Guard Area: roam inside the circle (`at`, `radius`) and engage what enters it; chase a bounded way outside, then come back. Optional: stand-in AIs omit it. */
  guardZone?(at: Vec2, radius: number): void;
  /** Retaliation (EA `AIUpdateInterface::aiGuardRetaliate`): fight `aggressor`, walk back to where the unit stood, then idle. An AI order. Optional: stand-in AIs omit it. */
  guardRetaliate?(aggressor: ObjectId): void;
  /** 2050 retaliation: stop what the unit is doing (a move, an attack-move), fight `aggressor` from where it stands (no chase), then take the interrupted order up again. Optional: stand-in AIs omit it. */
  fightBack?(aggressor: ObjectId): void;
  /** 2050 retaliation (rule B): `shooter` has just hit the unit; an engagement that may re-pick switches to it when it is the worse-off target. True when it switched. Optional: stand-in AIs omit it. */
  threatened?(shooter: SimObject): boolean;
  /** Takes up an order again after a fight-back (`fightBack`): the goal and the source it had. Optional: stand-in AIs omit it. */
  resumeGoal?(goal: AiGoal, source: AiCommandSource): void;
  stop(): void;
  /**
   * Shift-queued order (2050; EA `AIUpdateInterface::queueWaypoint`): starts at once when the unit is idle with nothing queued, else waits behind the current order and
   * the orders already queued. Past `ORDER_QUEUE_LIMIT` pending orders the new one is dropped. Optional: stand-in AIs omit it.
   */
  queueOrder?(goal: QueuedGoal): void;
  /** Drops the pending queued orders and any patrol loop (the current order is not touched). Optional: stand-in AIs omit it. */
  clearQueue?(): void;
  /** The pending queued orders, in order, as a copy (read only: the client's queued-path line). Optional: stand-in AIs omit it. */
  queuedGoals?(): readonly QueuedGoal[];
  /** The patrol loop's points as a copy, or null when not patrolling (read only). Optional: stand-in AIs omit it. */
  patrolPoints?(): readonly Vec2[] | null;
  /** 2050 patrol: replaces the order and the queue with an attack-move loop through `points` (the caller keeps it to `PATROL_POINT_LIMIT`). Optional: stand-in AIs omit it. */
  patrol?(points: readonly Vec2[]): void;
  /** Starts a queued order the machine took from its queue (called by the machine itself, not by commands). Optional: stand-in AIs omit it. */
  dispatchQueued?(goal: QueuedGoal): void;
  /**
   * Issued by the pathfinder to an idle ally blocking a path (plan 6.3 `moveOutOfTheWay`). `how` is for 2050 units only: `to` is the cell to step to (off the requester's path) in place of
   * the straight step away from `from`, and `guard` lets a unit that stands in a guard-area post with no enemy engaged step aside too (the post is dropped: the unit idles where it went).
   */
  moveOutOfTheWay(from: Vec2, how?: { to?: Vec2; guard?: boolean }): void;
  // Milestone 5: the hook for behaviours owned by other packages (plan 5.3).
  /** Runs a behaviour as the current top-level state. */
  run(behaviour: AiBehaviour, source: AiCommandSource): void;
  /** True when the machine sits in `idle`. */
  isIdle(): boolean;
  /** Source of the order that put the machine in its current state (`'ai'` for a fresh object). */
  lastCommandSource(): AiCommandSource;
  /** `aiFollowExitProductionPath`: moves through the points in order, then idles. Real (phase 0). */
  followPath(points: readonly Vec2[], source: AiCommandSource): void;
  /** Runs the registered `dock` behaviour (WP-B) against `target`; a no-op when none is registered. */
  dock(target: ObjectId, source: AiCommandSource): void;
  /** Runs the registered `enter` behaviour (WP-C) against `target`; a no-op when none is registered. */
  enter(target: ObjectId, source: AiCommandSource): void;
  /** GLA milestone (EA `AIUpdateInterface::transferAttack`): if this unit is attacking `from`, it attacks `to` instead (its engagement, its goal object and its guard target). Optional: stand-in AIs may omit it. */
  transferAttack?(from: ObjectId, to: ObjectId): void;
  /** Milestone 6b (EA `AIUpdateInterface::wakeUpAndAttemptToTarget`): an idle unit looks for a target at once instead of at its next mood check. Optional: stand-in AIs may omit it. */
  wakeUpAndAttemptToTarget?(): void;
  /** Milestone 6b (EA `getCurrentVictim` / `getCurrentVictimPos`): what the unit is engaging now (an attack, attack-move or guard engagement), or null. A garrison places its occupants by it. */
  currentVictim?(): Target | null;
  /** GLA milestone (additive, WP-C): the victim of any running engagement, a hunt's included (see `AiMachine.engagedVictim`). Optional: stand-in AIs omit it. */
  engagedVictim?(): Target | null;
}

export interface PhysicsSlot {
  /** Velocity in world units per tick. */
  readonly velocity: Vec3;
  readonly mass: number;
  /** Airborne check (plan 6.2 physics: height > 9 x |gravity| per tick^2). */
  isAirborne(): boolean;
  /** Adds a force this tick (mass x acceleration); integrated at the next physics update. */
  applyForce(f: Vec3): void;
  /** Zeroes the velocity (blocked, arrived). */
  scrub(): void;
}

/** Weapons of one object. Owner: WP-C. Plan 15 `Combat`. */
export interface WeaponsSlot {
  /** First slot that can target it and is in range, then preference rules; null when none can. */
  chooseFor(target: Target): WeaponSlot | null;
  /** Range test in 2D bounding-circle distance (plan 3.5), including minimum range. */
  inRange(slot: WeaponSlot, target: Target): boolean;
  /** Ready to fire this tick (not between shots, reloading or pre-attack). */
  ready(slot: WeaponSlot): boolean;
  /** Fires one shot (instant, delayed or projectile); returns whether a shot was fired. */
  fire(slot: WeaponSlot, target: Target): boolean;
  /** Largest weapon range over the current weapon set, world units. */
  maxRange(): number;
  /** Range of one slot, or 0 when it has no weapon. */
  rangeOf(slot: WeaponSlot): number;
  // Milestone 5 (upgrades): flags that choose the weapon set (`playerUpgrade` ...) and the active weapon-bonus conditions.
  setWeaponSetCondition(name: string, on: boolean): void;
  setBonusCondition(name: string, on: boolean): void;
  /** GLA milestone: whether the weapon-set flag is on (the scenario `setFlag` check reads it). Optional for stand-in weapon slots. */
  hasWeaponSetCondition?(name: string): boolean;
}

/** Turrets of one object. Owner: WP-C. */
export interface TurretsSlot {
  /** Turn toward the target; returns true when aligned within the weapon's acceptable aim delta. */
  aim(target: Target): boolean;
  /** Current yaw relative to the body, radians, per turret slot (0 = `main`, 1 = `alt`). */
  readonly yaw: readonly [number, number];
  readonly pitch: readonly [number, number];
}

export interface ExperienceSlot {
  level: VeterancyLevel;
  value: number;
  /** Multiplier on experience earned by kills (upgrades add to it; stock 1). */
  scalar: number;
  /** Adds experience (already scaled); levels up when thresholds are crossed. */
  add(amount: number): void;
  setLevel(level: VeterancyLevel): void;
}

export interface ProjectileSlot {
  /** Object that launched the projectile, for experience and damage attribution. */
  readonly launcher: ObjectId | null;
  /** Ruleset id of the weapon whose projectile this is. */
  readonly weapon: string;
}

// ---- Milestone 5 slots (plan 5.3). The owner fills the slot on attach; callers go through `obj.slots`.

export type ProductionResult = { ok: true; entry: number } | { ok: false; reason: CommandRejectReason };

export interface ProductionEntryView {
  id: number;
  kind: 'unit' | 'upgrade';
  /** Template or upgrade ruleset id. */
  ref: string;
  /** 0..100. */
  percent: number;
  quantity: number;
  remaining: number;
}

/** WP-A: the producer's queue. */
export interface ProductionSlot {
  queueUnit(template: string, opts?: { quantity?: number; noGather?: boolean }): ProductionResult;
  queueUpgrade(upgrade: string): ProductionResult;
  /** Removes an entry and refunds its cost; false for an unknown id. */
  cancel(entry: number): boolean;
  cancelAll(refund: boolean): void;
  entries(): readonly ProductionEntryView[];
}

/** WP-A: the exit modules (`productionExit.*`). */
export interface ExitSlot {
  reserveDoor(template: TemplateDef): number | null;
  exitObject(obj: SimObject, door: number): void;
  setRally(pos: Vec2 | null): void;
  rally(): Vec2 | null;
  naturalRally(): Vec2;
}

/** WP-B: the dozer controller (`ai.dozer`). */
export interface DozerSlot {
  /**
   * `reconstruct` (GLA milestone, additive): EA `construct(..., isRebuild = TRUE)`, the hole's worker rebuilding a destroyed building: no placement checks, no cost, the site has the
   * `reconstructing` status. Implementations may omit the parameter (the Dozer of the earlier milestones has no hole).
   */
  construct(template: string, pos: Vec2, yaw: number, reconstruct?: boolean): { ok: true; structure: ObjectId } | { ok: false; reason: CommandRejectReason };
  resume(structure: ObjectId): boolean;
  repair(target: ObjectId): boolean;
  cancelTask(): void;
  task(): 'none' | 'build' | 'repair';
  /** True while a build of `structure` has brought the builder to its work position (turning to the site, or constructing). */
  atWork(structure: ObjectId): boolean;
}

/** WP-B: a supply truck or Chinook. */
export interface SupplyTruckSlot {
  boxes(): number;
  maxBoxes(): number;
  gainOneBox(remainingStock: number): boolean;
  loseOneBox(): boolean;
  /** Ticks between actions at a dock (warehouse or center delay of the config). */
  actionDelayFor(dock: SimObject): number;
  /** Money per delivery added by owned upgrades (the config names the upgrade). */
  upgradedBoost(): number;
  /** Used by the supply-center exit and by the one-shot spawn. */
  startGathering(): void;
  /** EA `setForceWantingState`: the skirmish AI cancels the exit's force on a worker it queued as a dozer (GLA integration). */
  setForceWantingState(v: boolean): void;
  /** EA `isCurrentlyFerryingSupplies`: wanting a dock or docking. The GLA AI reads it on a Worker (WP-A). */
  isCurrentlyFerryingSupplies(): boolean;
  /** EA `isForcedIntoWantingState`: a new stash worker or a crippled warehouse asked it to gather. */
  isForcedIntoWantingState(): boolean;
  preferredDock: ObjectId | null;
  /** Sets the load (clamped to `maxBoxes`); the scenario runner's `boxes` field and tests use it. */
  setBoxes(n: number): void;
}

/** WP-B: a dock (`dock.*`). */
export interface DockSlot {
  readonly kind: 'supplyCenter' | 'supplyWarehouse' | 'repair';
  isClearToApproach(docker: SimObject): boolean;
  reserveApproach(docker: SimObject): { pos: Vec2; index: number } | null;
  advanceApproach(docker: SimObject, index: number): { pos: Vec2; index: number } | null;
  isClearToEnter(docker: SimObject): boolean;
  enterPos(docker: SimObject): Vec3;
  dockPos(docker: SimObject): Vec3;
  exitPos(docker: SimObject): Vec3;
  onApproachReached(docker: SimObject): void;
  onEnterReached(docker: SimObject): void;
  onDockReached(docker: SimObject): void;
  onExitReached(docker: SimObject): void;
  cancel(docker: SimObject): void;
  /** One dock action; false = done. */
  action(docker: SimObject): boolean;
  /** Warehouses only. */
  boxesStored?(): number;
  /** Warehouses only: the stock the pile started with (`startingBoxes`); what a full pile is drawn as. */
  startingBoxes?(): number;
  /** Warehouses only: sets the stock (the scenario runner's `boxes` field and tests use it). */
  setBoxes?(n: number): void;
}

/** WP-C: a container (`container.*`). */
export interface ContainSlot {
  capacity(): number;
  used(): number;
  passengers(): readonly ObjectId[];
  canContain(obj: SimObject): boolean;
  add(obj: SimObject): boolean;
  remove(obj: SimObject, exitPos?: Vec2): void;
  evacuate(): void;
  isOverlordStyle(): boolean;
  /** EA `isSpecialZeroSlotContainer`: a parachute, a "fake" container that a transport judges by the first object inside it (`TransportContain::isValidContainerFor`). */
  isSpecialZeroSlotContainer?(): boolean;
  hasObjectsWaiting(): boolean;
  passengersAllowedToFire(): boolean;
  /** `upgrade.passengersFire` (EA `setPassengerAllowedToFire`). Optional until the container owner implements it. */
  setPassengersAllowedToFire?(on: boolean): void;
  /** The `exit` command (WP-C containers): one passenger leaves through the door, one exit delay apart. Absent on plain test containers. */
  exitOne?(rider: SimObject): void;
}

/** WP-B: an airfield's parking slots (`parkingPlace`, Milestone 6). Read by command availability (`noParking`). */
export interface ParkingSlot {
  /** False when producing `template` here needs a parking slot and every slot is taken (EA `hasAvailableSpaceFor`); true for templates that do not park. */
  hasAvailableSpaceFor(template: TemplateDef): boolean;
}

// ---- Milestone 6b slots (docs/plans/milestone-6b.md 9.2). The owner fills the slot on attach; callers go through `obj.slots`.

/** What a special-power command aims at: an object, a ground position (with an optional heading), and the command-button option (battle plan 1-3). */
export interface PowerTarget {
  obj?: ObjectId;
  pos?: Vec2;
  yaw?: number;
  /** 2050 (FI-6a-10, line target): the far end of a drawn line; `pos` is its start. Absent for every other power and every Zero Hour command. */
  to?: Vec2;
  /** 2050 (FI-7 A3, the selection target): the objects a selection power acts on (`power.recallUnits`). Untrusted until `powerTargetVerdict` has read it; absent for every other power and every Zero Hour command. */
  objs?: ObjectId[];
  option?: number;
  /** Null Directive pilot P4 (additive): the enemy player a hack is aimed at, and what is hacked there (`power.hackPower`). */
  player?: PlayerIndex;
  category?: string;
  /** Milestone 6b (additive, WP-A): who asked, as EA's `COMMAND_FIRED_BY_SCRIPT` bit (a human drives the Particle Cannon's beam, the AI and scripts get its automatic swath). `power.ability` sets it. */
  source?: PowerSource;
}

/**
 * WP-A/B/C: the update modules a power drives (`specialAbility`, `particleUplinkCannon`, `spectreGunship`, `battlePlan`; EA `SpecialPowerUpdateInterface`). The object's slot is a
 * facade over all of them (`power/updateSlot.ts` builds it): `initiate` offers the intent to each update module in module order, as `SpecialPowerModule::
 * initiateIntentToDoSpecialPower` walks the behaviour modules, and stops at the first that accepts.
 */
export interface SpecialPowerUpdateSlot {
  initiate(power: string, target: PowerTarget): boolean;
}

/** WP-C: a slaved object (a drone, a spawned unit; EA `SlavedUpdateInterface`). `onEnslave` is called by the OCL runtime for every object it creates from a master (ObjectCreationList.cpp:1009). */
export interface SlavedSlot {
  readonly master: ObjectId | null;
  onEnslave(master: SimObject | null): void;
}

/** WP-B: a garrison (`container.garrison`): the container surface plus the occupant count the snapshot sends and the apparent owner of the building. */
export interface GarrisonSlot extends ContainSlot {
  count(): number;
  /** The player whose units are inside (EA `GarrisonContain::getApparentControllingPlayer`), or null when the building is empty. */
  apparentOwner(): PlayerIndex | null;
  /** EA `DAMAGE_KILL_GARRISONED` (ActiveBody.cpp:445): kills up to `count` occupants (none when the building is immune to clear-building attacks); returns how many died. Optional: stand-in garrisons may omit it. */
  killOccupants?(count: number, killer: ObjectId | null): number;
  /** EA `calcBestGarrisonPosition`: where `rider` would stand to shoot at `target` (its fire point, else the free one nearest the target); null for a non-enclosing garrison or no point. The weapon range test uses it. */
  bestFirePosition?(rider: SimObject, target: Vec3): Vec3 | null;
}

// ---- GLA milestone slots (docs/plans/milestone-gla.md section 8; docs/formats/scenario-v5.md for the checks that read them) ----

/** What an enter-and-collide order does on contact: EA's GUI commands `hijackVehicle`, `convertToCarBomb` and `sabotageBuilding`. */
export type EnterCollideKind = 'hijack' | 'carBomb' | 'sabotage' | 'tap' | 'latch';
/** `tap` (2050, docs/components/tap.md) and `latch` (2050, docs/components/latch.md) are appended, so the earlier kinds keep their hashed index. */
export const ENTER_COLLIDE_KINDS: readonly EnterCollideKind[] = ['hijack', 'carBomb', 'sabotage', 'tap', 'latch'];
/** The command-button action that issues each kind (the ruleset's `commands` entries). */
export const ENTER_COLLIDE_ACTIONS: Readonly<Record<EnterCollideKind, string>> = { hijack: 'hijackVehicle', carBomb: 'convertToCarBomb', sabotage: 'sabotageBuilding', tap: 'tapBuilding', latch: 'latchOnto' };

/**
 * WP-C: the infiltrate modules of one object (EA `CrateCollide` subclasses: `ConvertToHijackedVehicleCrateCollide`, `ConvertToCarBombCrateCollide` and the seven
 * `Sabotage*CrateCollide`). `commands/enterCollide.ts` is the ONLY caller of `execute`: the modules must not also run on the collide pass, or one contact would run twice.
 */
export interface InfiltrateSlot {
  /** Whether the object has a module of this kind at all (a Rebel has none; the Saboteur has `sabotage`). */
  supports(kind: EnterCollideKind): boolean;
  /**
   * EA `CrateCollide::isValidToExecute` and the module's own checks (`RequiredKindOf` / `ForbiddenKindOf`, `ForbidOwnerPlayer`, `PickupScience`, `HumanOnly`, the building type a sabotage
   * module serves, a vehicle that is not already a car bomb ...): null when `target` is acceptable, else the refusal. The relation, `unmanned` and `underConstruction` checks are the
   * seam's (`enterCollideVerdict`) and have been made already.
   */
  validate(kind: EnterCollideKind, target: SimObject): CommandRejectReason | null;
  /** The module's effect (`executeCrateBehavior`). Returns whether it did its work; the actor may be destroyed by it (the hijacker rides in, the terrorist blows up). */
  execute(kind: EnterCollideKind, target: SimObject): boolean;
}

/**
 * WP-C: a disguised object (EA `StealthUpdate::isDisguised`). `disguised()` is the template and player it currently shows as, or null (not disguised, or revealed). It is already null
 * while the object is changing back. The perception of a viewer is `vision/disguise.ts` `perceivedAs` (allies of the real owner see through it).
 */
export interface DisguiseSlot {
  disguised(): { readonly template: TemplateDef; readonly player: PlayerIndex; readonly guise?: 'wreck' } | null;
}

/** WP-B: a rider-change container: the unit riding now, or null. */
export interface RiderSlot {
  rider(): ObjectId | null;
}

export interface Slots {
  body?: BodySlot;
  ai?: AiSlot;
  physics?: PhysicsSlot;
  locomotion?: Locomotion;
  weapons?: WeaponsSlot;
  turrets?: TurretsSlot;
  experience?: ExperienceSlot;
  projectile?: ProjectileSlot;
  // Milestone 5
  production?: ProductionSlot;
  exit?: ExitSlot;
  dozer?: DozerSlot;
  supplyTruck?: SupplyTruckSlot;
  dock?: DockSlot;
  contain?: ContainSlot;
  // Milestone 6
  parking?: ParkingSlot;
  // Milestone 6b
  specialPowerUpdate?: SpecialPowerUpdateSlot;
  slaved?: SlavedSlot;
  garrison?: GarrisonSlot;
  // GLA milestone (docs/plans/milestone-gla.md section 8): the owner fills the slot on attach; callers go through `obj.slots`.
  /** WP-C: the object's infiltrate modules (hijacker, car bomb, the sabotage collides) behind one slot. `enterAndCollide` calls it on contact. */
  infiltrate?: InfiltrateSlot;
  /** WP-C: the object's disguise (the stealth module's disguise state). The snapshot, the perception function and the scenario `disguise` check read it. */
  disguise?: DisguiseSlot;
  /** WP-B: a rider-change container (the Combat Bike). The scenario `rider` check and the client read it. */
  rider?: RiderSlot;
}

// ---------------------------------------------------------------------------------------------------------
// Objects (plan 5.1)

export interface SimObject {
  readonly id: ObjectId;
  readonly template: TemplateDef;
  owner: PlayerIndex;
  /** Mutated in place by movement; world z. */
  readonly pos: Vec3;
  yaw: number;
  geometry: Geometry;
  /** Object status bits (names in `@threat-command/packs/sim` `STATUS_NAMES`), `STATUS_WORDS` u32 words. */
  readonly status: BitWords;
  /** Model-condition bits (names in `MODEL_CONDITIONS`), `CONDITION_WORDS` u32 words. */
  readonly conditions: BitWords;
  layer: Layer;
  /**
   * Milestone 3b (EA `Object::m_layer`): the pathfinding layer a ground object is on: 0 is the ground, k >= 1 is the deck of the world's k-th bridge. Changed by
   * movement when the object steps onto or off a bridge, and reset when the bridge goes down.
   */
  pathLayer: number;
  /** In ruleset order. A skipped (unported) component leaves no entry. */
  readonly components: readonly Component[];
  /** Parallel to `components`: tick of the next `update` call (`SLEEP_FOREVER` = asleep). */
  readonly nextCallTick: number[];
  readonly slots: Slots;
  // Milestone 5
  /** Disabled-type bits (names in `DISABLED_NAMES`), `DISABLED_WORDS` u32 words; empty = enabled. Set through `World.setDisabled`. */
  readonly disabled: BitWords;
  /** `CONSTRUCTION_COMPLETE` for a finished object; 0..100 while being built; below 0 while being sold (EA `m_constructionPercent`). */
  constructionPercent: number;
  /** Factory or dozer that made it, or null. */
  producer: ObjectId | null;
  /** Dozer currently building it, or null. */
  builder: ObjectId | null;
  containedBy: ObjectId | null;
  /** Object upgrades owned (ruleset ids). Hashed sorted. */
  readonly upgrades: Set<string>;
  /** Current command set id: the template default, overridden by `upgrade.commandSet`. */
  commandSet: string | null;
  // Milestone 6b
  /** The object's name (EA `Object::getName`, a map placement's `name`, or the scenario object's `name`); absent for an unnamed object. `World.named` looks it up. */
  readonly name?: string;
  /** Save/load stage 2: per-object state of modules other than the object's components (`objectExt` / `setObjectExt` in core/objects.ts); absent until one is set. */
  readonly ext?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------------------------------------
// Commands, the only input (plan 5.4)

export type Command =
  /** `queue: true` (Shift): the order joins the unit's queue instead of replacing its order; a plain order clears the queue (EA `doMoveTo`). See `AiSlot.queueOrder`. */
  | { type: 'move'; player: PlayerIndex; objects: ObjectId[]; to: Vec2; queue?: true }
  | { type: 'attackMove'; player: PlayerIndex; objects: ObjectId[]; to: Vec2; queue?: true }
  | { type: 'attackObject'; player: PlayerIndex; objects: ObjectId[]; target: ObjectId; queue?: true }
  | { type: 'attackPosition'; player: PlayerIndex; objects: ObjectId[]; to: Vec2 }
  | { type: 'guardPosition'; player: PlayerIndex; objects: ObjectId[]; at: Vec2; mode?: GuardMode }
  | { type: 'guardObject'; player: PlayerIndex; objects: ObjectId[]; target: ObjectId; mode?: GuardMode }
  /** Guard Area (the 2050 game): the units spread over the circle, roam inside it and defend it. Not `guardArea`, which is the map-polygon guard of the skirmish AI. */
  | { type: 'guardZone'; player: PlayerIndex; objects: ObjectId[]; at: Vec2; radius: number }
  | { type: 'stop'; player: PlayerIndex; objects: ObjectId[] }
  /** 2050 patrol: the units attack-move through `points` in order, again and again, fighting what they meet on the way (at most `PATROL_POINT_LIMIT` points; the rest are dropped). Replaces the order and the queue. */
  | { type: 'patrol'; player: PlayerIndex; objects: ObjectId[]; points: Vec2[] }
  /** EA `AIGroup::groupScatter`: each unit moves away from the group's centre, the nearest ones last. Replaces the order and the queue of each unit it moves. */
  | { type: 'scatter'; player: PlayerIndex; objects: ObjectId[] }
  /** 2050 Scrap (docs/components/scrap.md): each object with `scrapGather` walks to the wreck `target` and takes its scrap. Handled only by content that has wrecks. */
  | { type: 'gatherScrap'; player: PlayerIndex; objects: ObjectId[]; target: ObjectId }
  /** 2050 Scrap: each object that takes the kit `kit` (an object upgrade id) pays its scrap price and is fitted with it where it stands. */
  | { type: 'fitKit'; player: PlayerIndex; objects: ObjectId[]; kit: string }
  /** 2050 wreck walls (docs/components/wreck-tow.md): each object with `wreckTow` walks to the wreck `target` and hitches it. */
  | { type: 'towWreck'; player: PlayerIndex; objects: ObjectId[]; target: ObjectId }
  /** 2050 wreck walls: each object that tows a wreck sets it down where it hangs; refused with `illegalLocation` while the ground there is not clear (the wreck stays hitched). */
  | { type: 'releaseWreck'; player: PlayerIndex; objects: ObjectId[] }
  // Debug commands: only accepted when `SimConfig.debugCommands` is true; never ownership-checked.
  | { type: 'debug.spawn'; player: PlayerIndex; template: string; owner: PlayerIndex; pos: Vec3; yaw: number }
  | { type: 'debug.kill'; player: PlayerIndex; objects: ObjectId[] }
  /**
   * Dev QA: `amount` unresistable damage through the body's normal damage path (damage states, hums and death follow). With `damageType` (anything but 'unresistable') the hit is
   * a real one from `player`: the ruleset's armour of that type, the battle-plan scalar and the assist factors (`player`'s damage dealt, the victim owner's damage taken) all apply.
   */
  | { type: 'debug.damage'; player: PlayerIndex; objects: ObjectId[]; amount: number; damageType?: string }
  | { type: 'debug.setVeterancy'; player: PlayerIndex; objects: ObjectId[]; level: VeterancyLevel }
  | { type: 'debug.setUpgrade'; player: PlayerIndex; objects: ObjectId[]; upgrade: string; on: boolean }
  // Milestone 5 (plan 5.5). Ownership-checked like the M4 commands; `build` and `train` then go through `canMakeUnit` in the sim.
  /** A dozer places a structure. */
  | { type: 'build'; player: PlayerIndex; objects: [ObjectId]; template: string; pos: Vec2; yaw: number }
  | { type: 'resumeBuild'; player: PlayerIndex; objects: ObjectId[]; target: ObjectId }
  | { type: 'repair'; player: PlayerIndex; objects: ObjectId[]; target: ObjectId }
  /** `count` queues N entries. */
  /** `gather: false` (the skirmish AI, for an order that is no gatherer): the unit does not start gathering when a supply-centre exit would send it (EA `setForceWantingState(false)`, AIPlayer.cpp:1097). */
  | { type: 'train'; player: PlayerIndex; objects: [ObjectId]; template: string; count?: number; gather?: false }
  /** The named building researches an upgrade. */
  | { type: 'upgrade'; player: PlayerIndex; objects: ObjectId[]; upgrade: string }
  /** `entry` is a production entry id of that producer. */
  | { type: 'cancel'; player: PlayerIndex; objects: [ObjectId]; entry: number }
  /** Structures under construction. */
  | { type: 'cancelBuild'; player: PlayerIndex; objects: ObjectId[] }
  | { type: 'sell'; player: PlayerIndex; objects: ObjectId[] }
  | { type: 'setRally'; player: PlayerIndex; objects: ObjectId[]; to: Vec2 | null }
  | { type: 'dock'; player: PlayerIndex; objects: ObjectId[]; target: ObjectId }
  | { type: 'enter'; player: PlayerIndex; objects: ObjectId[]; target: ObjectId }
  | { type: 'evacuate'; player: PlayerIndex; objects: ObjectId[] }
  | { type: 'exit'; player: PlayerIndex; objects: [ObjectId]; passenger: ObjectId }
  | { type: 'toggleOvercharge'; player: PlayerIndex; objects: ObjectId[] }
  | { type: 'debug.giveMoney'; player: PlayerIndex; to: PlayerIndex; amount: number }
  | { type: 'debug.addSkillPoints'; player: PlayerIndex; to: PlayerIndex; amount: number }
  /** Finishes construction now. */
  | { type: 'debug.complete'; player: PlayerIndex; objects: ObjectId[] }
  // Milestone 6 (plan 6.2). `hunt` .. `followPath` and `setAttackPriority`: WP-A; `fireWeapon`, `switchWeapon`: WP-B; the `ai.*` pair is accepted from controllers only.
  /** `commonTarget`: the ordered units pick one victim together (EA `teamAttackCommonTarget`). */
  | { type: 'hunt'; player: PlayerIndex; objects: ObjectId[]; commonTarget?: boolean }
  /** `area`: a map area (polygon trigger) by name, or an engine token resolved by the issuer. */
  | { type: 'guardArea'; player: PlayerIndex; objects: ObjectId[]; area: string }
  | { type: 'attackArea'; player: PlayerIndex; objects: ObjectId[]; area: string; commonTarget?: boolean }
  /** `path`: a waypoint path label. `attack` (not as a group): the units attack-move to the end of the path, so they fight what they meet on the way, instead of walking it. */
  | { type: 'followPath'; player: PlayerIndex; objects: ObjectId[]; path: string; asGroup: boolean; attack?: boolean }
  | { type: 'fireWeapon'; player: PlayerIndex; objects: ObjectId[]; slot: WeaponSlot; target?: ObjectId; pos?: Vec2 }
  | { type: 'switchWeapon'; player: PlayerIndex; objects: ObjectId[]; slot: WeaponSlot }
  /** `set`: an attack priority set of the owner's skirmish AI data, or null to clear. */
  | { type: 'setAttackPriority'; player: PlayerIndex; objects: ObjectId[]; set: string | null }
  /** EA's skirmish money cheat. The commanding `player` receives `amount`. Rejected `aiOnly` from a player. */
  | { type: 'ai.giveMoney'; player: PlayerIndex; amount: number }
  /** EA's stuck-dozer teleport. Rejected `aiOnly` from a player. */
  | { type: 'ai.teleport'; player: PlayerIndex; objects: [ObjectId]; to: Vec2 }
  /** QA: reveals the whole map to `to` for good. */
  | { type: 'debug.reveal'; player: PlayerIndex; to: PlayerIndex }
  // Milestone 7 (plan 7.2). Carries the FULL desired overlay stack, not a delta, so it is idempotent and a replay needs no history;
  // `[]` is Vanilla. Refused `overlaysDisabled` without `SimConfig.live`, `overlayNotAllowed` from a controller, `overlayInvalid` when
  // `applyOverlays` fails and `overlayNotLive` when the stack changes a field the live registry does not allow (nothing changes).
  | { type: 'overlay.apply'; player: PlayerIndex; stack: readonly OverlayV1[] }
  // Milestone 6b (plan 9.2). Special powers and sciences. `power` is a special-power template id (`SimContent.specialPowers`); `specialPower` fires it from the named objects (EA
  // `doSpecialPower*`), `specialPowerShortcut` from the player's most ready module (`PowerService.mostReady`, EA `findMostReadyShortcutSpecialPowerOfType`). A refusal is a
  // `commandRejected` with `notReady`, `noScience`, `invalidTarget` or `sourceDisabled` (commands/availability.ts). `purchaseScience` spends the player's purchase points.
  | { type: 'purchaseScience'; player: PlayerIndex; science: string }
  /** The options menu's Retaliation (EA `MSG_ENABLE_RETALIATION_MODE`, `Player::setLogicalRetaliationModeEnabled`): while on, a human player's idle units near a friend that is shot fight the shooter. Names no objects. */
  | { type: 'setRetaliation'; player: PlayerIndex; on: boolean }
  /** Ways to win (docs/plans/ways-to-win.md): the player gives up. Names no objects. Ignored from player 0, from a defeated player, and after game over. */
  | { type: 'surrender'; player: PlayerIndex }
  // Null Directive pilot P4: a power with the button option `needTargetEnemyPlayer` (the hack) names an enemy PLAYER (`targetPlayer`) and what to hack there (`category`: a category id of the power's
  // module, or `cash`); no object is needed, so the player picks it without seeing any of the enemy's buildings.
  // 2050 (FI-7 A3, the selection target): `objs` is the player's selection; only a button with the option `needSelection:<max>` takes one, and a button without it refuses a command that carries `objs`.
  // 2050 (FI-6a-10, the line target): `to` is the far end of a drawn line whose start is `pos`; only a button with the option `needTargetLine:<max>` takes one, and a button without it refuses a command that carries `to`.
  | { type: 'specialPower'; player: PlayerIndex; objects: ObjectId[]; power: string; target?: ObjectId; pos?: Vec2; to?: Vec2; objs?: ObjectId[]; yaw?: number; targetPlayer?: PlayerIndex; category?: string }
  | { type: 'specialPowerShortcut'; player: PlayerIndex; power: string; target?: ObjectId; pos?: Vec2; to?: Vec2; objs?: ObjectId[]; yaw?: number; targetPlayer?: PlayerIndex; category?: string }
  /** The Combat Chinook drops its riders by rope (WP-C, `ai.chinook`); `target` or `pos` is where. */
  | { type: 'combatDrop'; player: PlayerIndex; objects: ObjectId[]; target?: ObjectId; pos?: Vec2 }
  /** A hacker starts hacking (WP-C, `ai.hackInternet`). */
  | { type: 'hackInternet'; player: PlayerIndex; objects: ObjectId[] }
  /** A Strategy Center changes its battle plan (WP-B, `battlePlan`); `option` 1-3 of the EA command button is `plan`. */
  | { type: 'battlePlan'; player: PlayerIndex; objects: ObjectId[]; plan: BattlePlanKind }
  /** The skirmish AI's `TEAM_HUNT_WITH_COMMAND_BUTTON` (WP-D over WP-C's `commandButtonHunt`): each named unit hunts with the command button `button` (a `CommandDef` id). */
  | { type: 'commandButtonHunt'; player: PlayerIndex; objects: ObjectId[]; button: string }
  // GLA milestone (plan 8.3). `enterAndCollide`: each named unit walks to `target` and, on contact, runs its `slots.infiltrate` module of `kind` (EA `hijackVehicle`, `convertToCarBomb`,
  // `sabotageBuilding`); refusals `invalidTarget`, `notUnmanned` (a re-crew target must be unmanned), `busy`. `specialPowerConstruct` / `specialPowerConstructShortcut`: EA `GUI_COMMAND_SPECIAL_POWER_CONSTRUCT`
  // (the Sneak Attack): the button's `object` is placed at `pos` / `yaw` like a structure (refusal `illegalLocation`), then the power's module `initiate`s with `{ pos, yaw }`.
  | { type: 'enterAndCollide'; player: PlayerIndex; objects: ObjectId[]; target: ObjectId; kind: EnterCollideKind }
  | { type: 'specialPowerConstruct'; player: PlayerIndex; objects: ObjectId[]; power: string; pos: Vec2; yaw: number }
  | { type: 'specialPowerConstructShortcut'; player: PlayerIndex; power: string; pos: Vec2; yaw: number }
  // Campaign (docs/plans/campaign.md section 3): the mission director's commands. All carry `player: 0` (the neutral player stands for the mission) and are accepted only from source 'ai'
  // (`missionOnly` otherwise); the handlers resolve owners from `SimConfig.mission`. `team` and `at` are ids of the compiled mission's teams and areas.
  | { type: 'mission.spawnTeam'; player: PlayerIndex; team: string; at: string }
  | { type: 'mission.objective'; player: PlayerIndex; id: string; state: Exclude<ObjectiveState, 'hidden'> }
  | { type: 'mission.end'; player: PlayerIndex; result: 'win' | 'lose' }
  // Start (or restart) a mission timer (`seconds: null` clears it: A2's hold timer), and cut a player's power for `seconds`. `seconds` is already resolved for the difficulty.
  | { type: 'mission.timer'; player: PlayerIndex; timer: string; seconds: number | null }
  | { type: 'mission.powerCut'; player: PlayerIndex; target: PlayerIndex; seconds: number }
  // Place the team's `later` objects (A5): exact point, complete, recorded under the team.
  | { type: 'mission.placeObjects'; player: PlayerIndex; team: string };

/** The three Strategy Center plans (EA `BattlePlanStatus`). */
export type BattlePlanKind = 'bombardment' | 'holdTheLine' | 'searchAndDestroy';
export const BATTLE_PLAN_KINDS: readonly BattlePlanKind[] = ['bombardment', 'holdTheLine', 'searchAndDestroy'];

export type CommandType = Command['type'];

/** Commands that name objects (everything except `debug.spawn`, `debug.giveMoney`, `debug.addSkillPoints` and the player-level ones). */
export type ObjectCommand = Exclude<Command, { type: 'debug.spawn' | 'debug.giveMoney' | 'debug.addSkillPoints' | 'ai.giveMoney' | 'debug.reveal' | 'overlay.apply' | 'purchaseScience' | 'setRetaliation' | 'surrender' | 'specialPowerShortcut' | 'specialPowerConstructShortcut' }>;

/** Every command ever applied, stamped with the tick it ran on: a valid scenario command log (plan 5.4). */
export interface LoggedCommand {
  tick: number;
  command: Command;
  /** Who issued it (Milestone 6). Controller commands are logged `ai`; replaying a log with the controllers off enqueues each with its source. */
  source: CommandSource;
}

/**
 * Handles one accepted command. For ownership-checked commands the world has already dropped objects the
 * player does not own (and emitted `commandRejected`), so `command.objects` is the owned, live subset.
 * The world registers a default handler per type that calls the object's `slots.ai` one by one; WP-A
 * overrides the movement and attack ones with the group handlers (`ai/group.ts`).
 */
export type CommandHandler = (world: World, command: Command, source?: CommandSource) => void;

// ---------------------------------------------------------------------------------------------------------
// Events (plan 5.9). Plain objects, one list per tick; presentation, audio and FX read them.

export type SimEvent =
  | { type: 'objectCreated'; tick: number; id: ObjectId; template: string; owner: PlayerIndex }
  | { type: 'objectDestroyed'; tick: number; id: ObjectId }
  | { type: 'objectDied'; tick: number; victim: ObjectId; killer: ObjectId | null; deathType: string }
  | { type: 'weaponFired'; tick: number; source: ObjectId; slot: WeaponSlot; weapon: string; barrel: number; target: Target }
  | { type: 'projectileLaunched'; tick: number; projectile: ObjectId; source: ObjectId; weapon: string }
  // Look milestone (L-D4): a weapon's blast landed at `pos` (a projectile detonated, or an instant weapon hit). Output only, not hashed: the client plays the weapon's detonation FX from it.
  // `source` is the firer (null when the projectile outlived it); `veteran` is whether the firer is veteran or better at that moment.
  | { type: 'weaponDetonated'; tick: number; weapon: string; source: ObjectId | null; pos: Vec3; veteran: boolean }
  // 2050 (docs/components/dome-shield.md): the Canopy's dome. Output only, not hashed, no random numbers. `dome` is the carrier's id. `domeSoaked`: the dome took `amount` points of damage this tick (all the hits of the
  // tick, after the victims' armour, in one event); `pos` is where the nearest shooter's line meets the dome's surface (absent when no shooter stands). `domeBroken`: the pool reached 0. `domeRestored`: the first tick it has charge again.
  | { type: 'domeSoaked'; tick: number; dome: ObjectId; amount: number; pos?: Vec3 }
  | { type: 'domeBroken'; tick: number; dome: ObjectId }
  | { type: 'domeRestored'; tick: number; dome: ObjectId }
  /** `hiddenSource` is never emitted by the sim: `eventsForViewer` sets it for the victim's owner when the attacker is stealthed and undetected. */
  | { type: 'damaged'; tick: number; victim: ObjectId; source: ObjectId | null; amount: number; damageType: string; hiddenSource?: true }
  | { type: 'veterancyChanged'; tick: number; id: ObjectId; from: VeterancyLevel; to: VeterancyLevel }
  | { type: 'oclRequested'; tick: number; source: ObjectId; ocl: string; pos: Vec3 }
  | { type: 'commandRejected'; tick: number; player: PlayerIndex; commandType: CommandType; objects: ObjectId[]; reason: CommandRejectReason; detail?: CommandRejectDetail }
  | { type: 'unportedComponent'; tick: number; componentType: string; template: string }
  // Milestone 5 (plan 5.5)
  | { type: 'moneyChanged'; tick: number; player: PlayerIndex; delta: number; balance: number; reason: MoneyReason }
  /** `brownoutTier` (2050) is present only for a faction whose data gives `brownoutTiers`. */
  | { type: 'powerChanged'; tick: number; player: PlayerIndex; production: number; consumption: number; brownOut: boolean; brownoutTier?: 0 | 1 | 2 | 3 }
  /** 2050: a tiered brown-out changed tier (see `PlayerState.brownoutTier`); emitted only for a faction whose data gives `brownoutTiers`. */
  | { type: 'brownoutTierChanged'; tick: number; player: PlayerIndex; tier: 0 | 1 | 2 | 3; previous: 0 | 1 | 2 | 3 }
  | { type: 'radarChanged'; tick: number; player: PlayerIndex; hasRadar: boolean }
  | { type: 'productionQueued' | 'productionStarted' | 'productionCancelled'; tick: number; producer: ObjectId; entry: number; ref: string }
  | { type: 'unitProduced'; tick: number; producer: ObjectId; id: ObjectId; template: string }
  | { type: 'upgradeCompleted'; tick: number; player: PlayerIndex; target: ObjectId | null; upgrade: string }
  | { type: 'constructionPlaced'; tick: number; builder: ObjectId; id: ObjectId; template: string }
  /** First tick the dozer builds. */
  | { type: 'constructionBegan'; tick: number; builder: ObjectId; id: ObjectId }
  | { type: 'constructionCompleted'; tick: number; builder: ObjectId | null; id: ObjectId }
  | { type: 'sold' | 'constructionCancelled'; tick: number; id: ObjectId; refund: number }
  | { type: 'boxGained'; tick: number; truck: ObjectId; dock: ObjectId; boxes: number; stock: number }
  | { type: 'supplyDelivered'; tick: number; truck: ObjectId; center: ObjectId; amount: number }
  | { type: 'docked' | 'undocked'; tick: number; docker: ObjectId; dock: ObjectId }
  | { type: 'contained' | 'released'; tick: number; container: ObjectId; passenger: ObjectId }
  | { type: 'crateCollected'; tick: number; crate: ObjectId; by: ObjectId; kind: string }
  | { type: 'rankChanged'; tick: number; player: PlayerIndex; level: number }
  | { type: 'scienceGranted'; tick: number; player: PlayerIndex; science: string }
  /** The client hides trees and props under a new footprint. */
  | { type: 'clearedForConstruction'; tick: number; footprint: { center: Vec2; yaw: number; template: string } }
  // Milestone 6 (plan 6.2). `ai*` events come from controllers (`ControllerCtx.emit`, WP-A); the rest from their WP.
  | { type: 'aiScript'; tick: number; player: PlayerIndex; script: string }
  | { type: 'aiBuildChosen'; tick: number; player: PlayerIndex; template: string; pos: Vec2 }
  | { type: 'aiTeamQueued' | 'aiTeamActivated' | 'aiTeamDisbanded'; tick: number; player: PlayerIndex; team: string; instance: number }
  | { type: 'aiFlag'; tick: number; player: PlayerIndex; name: string; value: boolean }
  | { type: 'aiCounter'; tick: number; player: PlayerIndex; name: string; value: number }
  /** A doctrine rule that is not a special power issued its order (a Shrike sent to the Mesh to reload). Powers are counted by `specialPowerFired`. Diagnostic only: outside the logic hash, no random draw. */
  | { type: 'aiRule'; tick: number; player: PlayerIndex; rule: string; source: ObjectId }
  /** A script or action kind the engine does not interpret (inert), reported once per kind. */
  | { type: 'aiUnsupported'; tick: number; player: PlayerIndex; kind: string }
  /** `cause` (ways to win): why the player fell; absent means 'annihilation'. */
  | { type: 'playerDefeated'; tick: number; player: PlayerIndex; cause?: VictoryCause }
  /** `cause` (ways to win): how the game ended; absent means 'annihilation'. */
  | { type: 'gameOver'; tick: number; winners: PlayerIndex[]; cause?: VictoryCause }
  // Campaign (not hashed): a line the mission director says (a words key; the client shows it), and an objective changing state (from `mission.objective`).
  | { type: 'missionSay'; tick: number; line: string }
  | { type: 'missionObjective'; tick: number; id: string; state: Exclude<ObjectiveState, 'hidden'> }
  // Campaign (not hashed): the client pans the camera to a point (the `camera` action).
  | { type: 'missionCamera'; tick: number; x: number; y: number }
  // Campaign (not hashed): the client marks a point on the radar (the `pingStanding` action: one per object it names).
  | { type: 'missionPing'; tick: number; x: number; y: number }
  | { type: 'parked' | 'tookOff' | 'landed'; tick: number; aircraft: ObjectId; airfield: ObjectId }
  | { type: 'decoyLaunched'; tick: number; source: ObjectId; missile: ObjectId | null }
  | { type: 'aflame' | 'extinguished'; tick: number; id: ObjectId }
  // Milestone 7 (plan 7.2 step 7): an `overlay.apply` was accepted. `changed` = changed leaves, `live` and `newObjects` = how many of them are of each class.
  | { type: 'overlayApplied'; tick: number; stackHash: string; changed: number; live: number; newObjects: number }
  // Milestone 6b (plan 9.2). The powers, the science purchase and the owner change are the kernel's; the rest are emitted by their work packages.
  /** A special power was used by `source` (EA `triggerSpecialPower`: after the effect started, before the recharge). */
  /** `to`: the far end of a line power's target (2050's Deep Bore: `pos` is A, `to` is B), so every client can draw where it will run. */
  | { type: 'specialPowerFired'; tick: number; player: PlayerIndex; power: string; source: ObjectId; target?: ObjectId; pos?: Vec2; to?: Vec2 }
  /** A power flipped from not ready to ready; emitted once per flip by the kernel, the tick the module becomes ready. */
  | { type: 'specialPowerReady'; tick: number; player: PlayerIndex; power: string; source: ObjectId }
  /** A power's run under way (the Deep Bore's charge) was cancelled because its building was disabled (power lost, a hack, EMP): the shot is spent and the reload runs. Its owner alone is told. */
  | { type: 'specialPowerRunLost'; tick: number; player: PlayerIndex; power: string; source: ObjectId }
  /** Null Directive pilot P4: `by` launched a hack on `target` (a warning for the target's UI and announcer, and the hacker's own feedback). `category` is a category id of the power or `cash`; `durationTicks` is the length after the target's firewall. */
  | { type: 'hackIncoming'; tick: number; target: PlayerIndex; by: PlayerIndex; category: string; durationTicks: number }
  /** `by`'s hack on `target` has run its course: the tick its outage ends (a cash hack: the tick of the take, right after `hackIncoming`). Exactly one per `hackIncoming`; same two viewers. */
  | { type: 'hackEnded'; tick: number; target: PlayerIndex; by: PlayerIndex; category: string }
  /** Null Directive Blackout (docs/components/blackout.md): `by` launched it. Every player is told. `victims` are the players whose power is cut (the enemies of `by` at the launch), so a client need not work out who they are; `durationTicks` is how long, from this tick. */
  | { type: 'blackoutStarted'; tick: number; by: PlayerIndex; victims: PlayerIndex[]; durationTicks: number }
  /** The tick `target`'s power returns after a Blackout (exactly one per victim and run of launches that overlap: a second launch while it runs extends it, and `by` is the later launcher). Every player is told. */
  | { type: 'blackoutEnded'; tick: number; target: PlayerIndex; by: PlayerIndex }
  /** A science was bought with purchase points (`scienceGranted` follows, as for every science). */
  | { type: 'sciencePurchased'; tick: number; player: PlayerIndex; science: string; cost: number }
  /** 2050: an object was placed at another point at once (`teleportTo`: the Wraith's Blink, Recall). */
  | { type: 'teleported'; tick: number; id: ObjectId; from: Vec2; to: Vec2 }
  /** `World.changeOwner` switched an object to another player. */
  | { type: 'ownerChanged'; tick: number; id: ObjectId; from: PlayerIndex; to: PlayerIndex; reason: OwnerChangeReason }
  /** 2050 (docs/components/pack-unpack.md): `from` was replaced by `to` at the same place for the same owner (a Hive unpacking into a Drill Yard, and back). The old id is gone; whoever holds it follows the new one. */
  | { type: 'objectReplaced'; tick: number; from: ObjectId; to: ObjectId }
  /** An occupant entered or left a garrison (WP-B). */
  | { type: 'garrisoned'; tick: number; building: ObjectId; unit: ObjectId; entered: boolean }
  /** A stealthed object stopped being stealthed (WP-B): it attacked, was hit or was detected. */
  | { type: 'stealthRevealed'; tick: number; id: ObjectId }
  /** A detector saw a stealthed object (WP-B). */
  | { type: 'detected'; tick: number; id: ObjectId; detector: ObjectId }
  /** A mine went off (WP-B); `victim` is the object that set it off, if any. */
  | { type: 'mineDetonated'; tick: number; mine: ObjectId; victim: ObjectId | null }
  /** A Strategy Center finished changing plan (WP-B); `plan` is null when all plans are off. */
  | { type: 'battlePlanChanged'; tick: number; player: PlayerIndex; plan: BattlePlanKind | null; source: ObjectId }
  /** A payload aircraft finished its delivery (WP-A). */
  | { type: 'payloadDelivered'; tick: number; aircraft: ObjectId; power: string | null }
  /**
   * A `death.powerCompletion` object died while it was the creator-tagged object of a power (EA `SpecialPowerCompletionDie::notifyScriptEngine` -> `notifyOfCompletedSpecialPower`):
   * the power's aircraft or missile is done. `creator` is the object that fired the power (WP-A, additive).
   */
  | { type: 'specialPowerCompleted'; tick: number; player: PlayerIndex; power: string; creator: ObjectId; object: ObjectId }
  /**
   * A unit's special ability is over: it finished, was refused after it began (the target died or was taken by an ally), or was broken (the unit was given another order, moved, or died). `source` is the
   * unit. A power with no object to die and complete (a capture, a hack) has no `specialPowerCompleted`; this is how a client ends what it drew for `specialPowerFired`. Diagnostic: outside the logic hash.
   */
  | { type: 'specialAbilityEnded'; tick: number; player: PlayerIndex; power: string; source: ObjectId }
  // GLA milestone (plan 8.3). The field set is the contract; the owner named in each comment emits it. A subject-object event follows the viewer rule of `ui/events.ts`.
  /** A destroyed structure left a hole (WP-A `death.rebuildHole`): `hole` is the new object, `structure` the template of the dead building. */
  | { type: 'holeCreated'; tick: number; hole: ObjectId; structure: string; owner: PlayerIndex }
  /** The hole's worker was made and ordered to rebuild (WP-A `rebuildHole`). */
  | { type: 'rebuildStarted'; tick: number; hole: ObjectId; worker: ObjectId; template: string }
  /** The reconstructed site finished: `structure` is the new building, the hole and the worker are gone (WP-A). */
  | { type: 'rebuilt'; tick: number; structure: ObjectId; template: string; owner: PlayerIndex }
  /** The last tunnel of a player was destroyed with passengers inside (P0 `player/tunnels.ts`): `killed` are the occupants that died. */
  | { type: 'caveIn'; tick: number; player: PlayerIndex; killed: ObjectId[] }
  /** A salvage crate was picked up (WP-A `crate.salvage`): `kind` is what it gave, `amount` the money (0 otherwise). */
  | { type: 'salvaged'; tick: number; crate: ObjectId; by: ObjectId; kind: 'armor' | 'weapon' | 'level' | 'money'; amount: number }
  /** An object disguised (WP-C): `as` is the template it shows, `asPlayer` the player whose colour it wears. */
  | { type: 'disguised'; tick: number; id: ObjectId; as: string; asPlayer: PlayerIndex }
  /** A disguise ended (WP-C): `reason` is `detected`, `attacked`, `nearTarget` or `orders`. */
  | { type: 'undisguised'; tick: number; id: ObjectId; reason: string }
  /** A Hijacker took a vehicle (WP-C `infiltrate.hijack`). */
  | { type: 'hijacked'; tick: number; vehicle: ObjectId; by: ObjectId; from: PlayerIndex; to: PlayerIndex }
  // 2050 Taps (docs/components/tap.md). `tapPlaced`: a hacker went into `building` (the tapper's own UI is told, the owner is not). `tapDetected`: a detector of the owner's marked it (the owner's UI is told). `tapEnded`: it ended (both are told)
  | { type: 'tapPlaced'; tick: number; building: ObjectId; by: PlayerIndex; hacker: ObjectId }
  | { type: 'tapDetected'; tick: number; building: ObjectId; owner: PlayerIndex; by: PlayerIndex }
  | { type: 'tapEnded'; tick: number; building: ObjectId; owner: PlayerIndex; by: PlayerIndex; reason: 'buildingLost' | 'flushed' | 'released' }
  /** A Terrorist turned a vehicle into a car bomb (WP-C `infiltrate.carBomb`). */
  | { type: 'carBombMade'; tick: number; vehicle: ObjectId; by: ObjectId }
  /** A sabotage took effect (WP-C, and the power sabotage of P0): `building` is the sabotage kind (`powerPlant` ...), `until` the tick the effect ends (0 when it has no end). */
  | { type: 'sabotaged'; tick: number; target: ObjectId; by: ObjectId | null; building: string; until: number }
  /** A booby trap went off (WP-C): `target` is the trapped object, `victim` who set it off (null for the target's death). */
  | { type: 'boobyTrapDetonated'; tick: number; target: ObjectId; victim: ObjectId | null }
  /** A jet-pack flight ended on the ground (2050 `jetPack`, docs/components/jet-pack.md): `object` touched down at `at`. Not emitted when he dies in the air. */
  | { type: 'jetPackLanded'; tick: number; object: ObjectId; at: Vec2 }
  /** A Combat Bike's rider changed (WP-B `container.riderChange`); `rider` is null when it was emptied. */
  | { type: 'riderChanged'; tick: number; id: ObjectId; rider: ObjectId | null }
  /** A vehicle's pilot was killed (WP-B `killPilot`): it is now unmanned and neutral. */
  | { type: 'vehicleSniped'; tick: number; vehicle: ObjectId; by: ObjectId | null }
  /** Infantry took an unmanned vehicle (WP-B re-crew): the infantry is gone. */
  | { type: 'recrewed'; tick: number; vehicle: ObjectId; by: ObjectId; owner: PlayerIndex }
  /** A kill paid its owner a bounty (WP-A `power.cashBounty`). */
  | { type: 'cashBounty'; tick: number; player: PlayerIndex; killer: ObjectId; victim: ObjectId; amount: number }
  /** A building or a crate paid its owner outright: a money crate a structure took in (`crate.money`) or an `autoDeposit` period. `source` is the object the cash comes from (the client floats `+$N` over it). */
  | { type: 'cashReceived'; tick: number; player: PlayerIndex; source: ObjectId; amount: number };

/** The `ai*` event types a controller may emit. */
export const AI_EVENT_TYPES = ['aiScript', 'aiBuildChosen', 'aiTeamQueued', 'aiTeamActivated', 'aiTeamDisbanded', 'aiFlag', 'aiCounter', 'aiRule', 'aiUnsupported'] as const;
export type AiEventType = (typeof AI_EVENT_TYPES)[number];

export type SimEventType = SimEvent['type'];

/**
 * Why a command was refused. M4: ownership and routing. M5: the `canMakeUnit` checks (plan 3.4) and the slots' refusals.
 * The control bar shows the code; `debug` overlays name the failing check.
 */
export type CommandRejectReason = 'notOwner' | 'unknownObject' | 'unknownPlayer' | 'debugDisabled' | 'noHandler'
  | 'cannotAfford' | 'prerequisites' | 'notInCommandSet' | 'queueFull' | 'maxSimultaneous' | 'illegalLocation' | 'alreadyOwned'
  | 'alreadyQueued' | 'underpowered' | 'notBuildable' | 'busy' | 'invalidTarget' | 'full'
  // Milestone 6: outside the core roster (decision M6-D4), no free parking slot, an `ai.*` command from a player
  | 'notInRoster' | 'noParking' | 'aiOnly'
  // Milestone 7: the `overlay.apply` refusals (plan 7.2)
  | 'overlaysDisabled' | 'overlayNotAllowed' | 'overlayInvalid' | 'overlayNotLive'
  // Milestone 6b: a power that is not ready, a power whose science the player lacks, a science with no purchase points left, a disabled or unfinished source
  | 'notReady' | 'noScience' | 'noPurchasePoints' | 'sourceDisabled'
  // GLA milestone: every tunnel is full (the player's shared capacity), a re-crew or `killPilot` target that still has a pilot
  | 'tunnelFull' | 'notUnmanned'
  // 2050: the template's only unmet prerequisite is a player upgrade (`{ upgrade }`, e.g. a skirmish mode); the button's `requires` names it
  | 'needsUpgrade'
  // 2050 open map: the command names an object that is obscured to the player (inside an enemy base shield with none of its units near)
  | 'targetNotVisible'
  // Campaign: a `mission.*` command from any source but the mission director's ('ai')
  | 'missionOnly'
  // 2050 promotion cards: the player owns a science the one asked for excludes (take one of two)
  | 'excluded';

/** Why an object changed owner (`World.changeOwner`): `capture` (an infantry capture, a tech building), `defect` (EA `Object::defect`: production is cancelled and refunded first), `script` (a script or the AI), `revert` (a held building falls back to neutral), `debug`. */
export type OwnerChangeReason = 'capture' | 'defect' | 'script' | 'revert' | 'debug'
  // GLA milestone: a Hijacker takes a vehicle, a sniped vehicle goes neutral, infantry re-crew an unmanned vehicle
  | 'hijack' | 'sniped' | 'recrew'
  // 2050: a temporary owner change (the Wraith's Override), and its return (`revert`)
  | 'override';

/**
 * Why in detail, on the `commandRejected` event of an `overlay.apply`: `overlayInvalid` carries the issues of `applyOverlays`
 * (errors, full paths), `overlayNotLive` the changed leaves the live registry refuses (the restart-only paths). Absent on every other rejection.
 */
export type CommandRejectDetail = { issues: readonly OverlayIssue[] } | { notLive: readonly OverlayChange[] };

/** What an `overlay.apply` changed, for `Component.onContentChanged`: the ids of the changed compiled definitions, and of the templates whose own fields changed. */
export interface ContentChange {
  readonly weapons: ReadonlySet<string>;
  readonly armors: ReadonlySet<string>;
  readonly locomotors: ReadonlySet<string>;
  readonly templates: ReadonlySet<string>;
}

/** `World.contentState()` (plan 7.2 step 6). */
export interface ContentState {
  /** `SimContent.contentHash` of the content the world started with (the pre-compile overlays included). */
  readonly startContentHash: string;
  /** `stackHash` of the stack the last accepted `overlay.apply` installed; null before the first one. */
  readonly stackHash: string | null;
  /** FNV-1a 32, 8 hex digits, of the canonical live diff (the `(kind, id, path, value)` leaves where the current content differs from the start content); null while the diff is empty. */
  readonly liveDiffHash: string | null;
  /** Accepted `overlay.apply` commands so far. */
  readonly applies: number;
}

/**
 * `SimConfig.live` (plan 7.2): the world owns a PRIVATE compile and accepts `overlay.apply`. Rule: content may be shared between worlds
 * only when neither has `live`; the caller compiles content for this world alone.
 */
export interface LiveConfig {
  /**
   * The ruleset BEFORE the pre-compile overlays (`startStack`); with no `startStack` that is the ruleset the world's content was compiled from. An
   * `overlay.apply` carries the FULL desired stack, applied to this ruleset (so `[]` is Vanilla, also in a world that started with overlays). The live
   * code applies stacks to its own copy; this object is never mutated. (M7 WP-A clarified this: phase 0's wording said "with the pre-compile overlays
   * already applied", which is the same thing whenever the start stack is empty.)
   */
  readonly ruleset: RulesetInput;
  /**
   * M7 WP-A, additive: the overlays the world's content was compiled with (`SimSetup.overlays`, the scenario's `overlays`). The world started on
   * `applyOverlays(ruleset, startStack)`; the live diff, and so the hash, is measured from that. Absent = `[]`.
   */
  readonly startStack?: readonly OverlayV1[];
  /** The engine parts' content transform (`EngineParts.prepare`): `withEngineComponents` for the real parts, the identity for stand-in parts. */
  prepare(content: SimContent): SimContent;
}

export type MoneyReason = 'build' | 'train' | 'upgrade' | 'refund' | 'sell' | 'supply' | 'crate' | 'debug' | 'ai'
  // Milestone 6b WP-C (additive): the Black Lotus cash steal moves money between players; a Hacker inside the Internet Center earns it
  | 'steal' | 'hack'
  // GLA milestone: Cash Bounty (WP-A)
  | 'bounty'
  // 2050 Fray Scrap: a Tinker's salvage of a wreck pays money as well as scrap
  | 'salvage'
  // 2050 Taps: a Kiln Tap moves money from the tapped player to Kiln
  | 'tap'
  // 2050 Argent: the Drop Pad's Exchange turns the owner's power surplus into money
  | 'exchange';

/** An event as components emit it; the world stamps `tick`. */
export type SimEventInput = OmitTick<SimEvent>;
type OmitTick<T> = T extends unknown ? Omit<T, 'tick'> : never;
/** An `ai*` event as a controller emits it. */
export type AiEventInput = OmitTick<Extract<SimEvent, { type: AiEventType }>>;

// ---------------------------------------------------------------------------------------------------------
// Snapshot (plan 5.9): struct of arrays, decoded view. The byte layout is private to snapshot/encode.ts and
// snapshot/decode.ts (WP-A); clients use `decodeSnapshot` and read these arrays.

export const SNAPSHOT_FLAG_DEAD = 1;
export const SNAPSHOT_FLAG_AIRBORNE = 2;
// Milestone 5 (snapshot layout v2, docs/components/state-hash.md "snapshot").
/** `DISABLED_UNDERPOWERED` is set (the client dims the building and its radar/production UI). */
export const SNAPSHOT_FLAG_UNDERPOWERED = 4;
/** The object is inside a container (hidden unless the container shows passengers). */
export const SNAPSHOT_FLAG_CONTAINED = 8;
/** The player may select the object (not `unselectable`, not dying). */
export const SNAPSHOT_FLAG_SELECTABLE = 16;
// Milestone 6 (snapshot layout v3, docs/components/state-hash.md "snapshot v3").
/** The object is `aflame` (fire effects). */
export const SNAPSHOT_FLAG_AFLAME = 32;
// Milestone 6b (snapshot layout v4, docs/components/state-hash.md "snapshot v4").
/** The object is stealthed and a detector sees it (`detected` status): the viewer shows it outlined. Only an object the viewer may see reaches the snapshot at all. */
export const SNAPSHOT_FLAG_DETECTED = 64;
// GLA milestone (snapshot layout v5, docs/components/state-hash.md "snapshot v5").
/** The object is `masked` (a hole while its worker rebuilds the building, EA `OBJECT_STATUS_MASKED`): not drawn, not selectable. Only its owner is sent it. */
export const SNAPSHOT_FLAG_MASKED = 128;

/** `Snapshot.sight` values: what the viewer sees of an object. Hidden objects are never in the snapshot. */
export const SNAPSHOT_SIGHT_VISIBLE = 0;
/** A last-seen ghost of a structure (from the viewer's ghost table), not the live object. */
export const SNAPSHOT_SIGHT_GHOST = 1;
/** Open map: an object under an enemy base shield, sent with its template, owner, pose, model condition and construction only (no health, veterancy, flags, contents or orders); the client draws it blurred, with no UI. */
export const SNAPSHOT_SIGHT_OBSCURED = 2;

/** Shroud grid cell codes (`CellShroud` in order). */
export const SHROUD_CLEAR = 0;
export const SHROUD_FOGGED = 1;
export const SHROUD_SHROUDED = 2;

/** The viewer's shroud grid: one byte per partition cell, row-major (`cellsX` wide), 0 clear, 1 fogged, 2 shrouded. */
export interface ShroudGrid {
  cellsX: number;
  cellsY: number;
  /** World units per cell (the game data's partition cell size, stock 40). */
  cellSize: number;
  cells: Uint8Array;
}

/** One player's block of a snapshot (every tick). Integers are exact; `rank` is the 1-based rank level. */
export interface PlayerBlock {
  money: number;
  energyProduction: number;
  energyConsumption: number;
  brownOut: boolean;
  /** 2050: `PlayerState.brownoutTier` (0 for every faction without `brownoutTiers`). */
  brownoutTier: 0 | 1 | 2 | 3;
  /** 2050 Scrap (snapshot v10): `PlayerState.scrap`, 0 for a player with none. */
  scrap: number;
  /** `Economy.hasRadar`. */
  radar: boolean;
  rank: number;
  skillPoints: number;
  sciencePurchasePoints: number;
  // Milestone 6 (snapshot v3)
  defeated: boolean;
  /** Player colour index (`PlayerState.color`). */
  color: number;
  kind: 'human' | 'ai';
  /** The AI's difficulty; null for a human or the neutral player. */
  difficulty: Difficulty | null;
  // Milestone 6b (snapshot v4)
  /** Ids of the sciences the player owns, sorted. */
  sciences: readonly string[];
  /** The player's special-power modules (EA `Player::iterateObjects` over powers): sent for the viewer's own block (every block in an omniscient snapshot), empty otherwise. */
  powers: readonly PowerView[];
  /** The modules of the player whose template has a public timer, on structures; sent in every block, so everyone sees an enemy superweapon countdown (decision M6b-S3). */
  publicTimers: readonly PowerView[];
  // GLA milestone (snapshot v5)
  /**
   * The player's tunnel network: `max` is the shared capacity, `ids` the occupants in entry order and `count` their number. Sent for the viewer's own block (every block in an
   * omniscient snapshot); for the others `count` is 0 and `ids` empty (the occupants are hidden), `max` is still sent.
   */
  tunnel: { count: number; max: number; ids: readonly ObjectId[] };
  // Superweapon view (snapshot v7)
  /**
   * The player's Particle Uplink Cannons (every living one, whatever its status), with the beam's ground point. Sent in every block (an enemy's beam is seen by all, like its
   * countdown). Read-only view data: nothing in the world hash depends on it.
   */
  uplinks: readonly UplinkView[];
  // 2050 running powers (snapshot v13, v14 adds a Blackout's and a hack's launch): the timed powers of the player that are running now, so a client that was not told of their launch (a load, a late join) can show them
  /** The timed powers that run now, with the ticks they end at (see `PowerRunView`). Sent in every block to the viewers `runShownTo` allows; empty otherwise. */
  runs: readonly PowerRunView[];
}

/** The timed powers that can be read off the state: the `...Until` timers of the player and the Null Directive cards, the Final Notice of an object, and a Blackout or a hack on a victim. */
export type PowerRunKind = 'unbroken' | 'network' | 'standFast' | 'mobilise' | 'surge' | 'foreclosure' | 'lean' | 'overclock' | 'notice' | 'blackout' | 'hack';

/**
 * One timed power that runs, as the client can be given it: `until` is the first tick it is over, `off` the first tick its after-state is over (Overclock's plants; else `until`), and
 * `target` the object a Final Notice is on (0 for the rest). A row is sent only while the tick is below `off`.
 * A Blackout or a hack (`blackout`, `hack`) also carries `from`, its launch tick, and `victim`, the player it is done to; a hack carries its `category` and the hack
 * `power`'s id (the noise). A Blackout's `off` is its `until`: the client adds the after-state. Only a row of these kinds has the optional fields.
 */
export interface PowerRunView {
  kind: PowerRunKind;
  until: number;
  off: number;
  target: number;
  from?: number;
  victim?: number;
  category?: string;
  power?: string;
}

/** One special-power module as the client sees it. `readyTick` is `PowerSlot.readyTick()`: the tick it is (or, while `paused`, would be) ready; `percent` is 0..100. */
export interface PowerView {
  power: string;
  source: ObjectId;
  readyTick: number;
  /** The countdown is stopped (EA `SpecialPowerModule::m_pausedCount > 0`: the structure is disabled by power loss, EMP, hacking or subduing, or a script paused it); `readyTick` then moves on with the clock, so `readyTick - tick` is the frozen time left. */
  paused: boolean;
  /** An addition to EA (which has only the pause count): the pause is because the source structure is `underpowered` (a brown-out). Implies `paused`. */
  unpowered: boolean;
  percent: number;
}

/** EA `PUCStatus` (`ParticleUplinkCannonUpdate.h`), in the order of its enum. */
export const UPLINK_STATUSES = ['idle', 'charging', 'preparing', 'almostReady', 'readyToFire', 'prefire', 'firing', 'postfire', 'packing'] as const;
export type UplinkStatus = (typeof UPLINK_STATUSES)[number];

/**
 * One Particle Uplink Cannon as the client sees it (`PlayerBlock.uplinks`): the structure and EA's `PUCStatus` name. `(x, y)` is the beam's ground point now while the status is `prefire`,
 * `firing`, `postfire` or `packing` (a steered or swathing beam moves; after the firing it stays where the beam ended), and the structure's own place in the other statuses. `beam` is true
 * while the beam is down: born (`BeamTravelTime` after the order) and not yet gone; draw the beam from `beam`, the point from `(x, y)`.
 */
export interface UplinkView { source: ObjectId; status: UplinkStatus; x: number; y: number; beam: boolean }

export interface Snapshot {
  tick: number;
  count: number;
  /** Template id strings; `template[i]` indexes it. Re-sent whenever it grows. */
  templateTable: readonly string[];
  id: Uint32Array;
  template: Uint16Array;
  owner: Uint8Array;
  /** x, y, z per object (3 floats each). */
  pos: Float32Array;
  yaw: Float32Array;
  /** main, alt per object (2 floats each). */
  turretYaw: Float32Array;
  turretPitch: Float32Array;
  /** 4 u32 words per object. */
  conditions: Uint32Array;
  /** Fraction of max health, 0..1. */
  health: Float32Array;
  /** Index into `VETERANCY_LEVELS`. */
  veterancy: Uint8Array;
  /** `SNAPSHOT_FLAG_*` bits. */
  flags: Uint8Array;
  // Milestone 5 (snapshot v2)
  /** `CONSTRUCTION_COMPLETE` (-1) for finished objects, 0..100 while building, below 0 while selling. */
  construction: Float32Array;
  /** Indexed by `PlayerIndex` (entry 0 is the neutral player). */
  players: readonly PlayerBlock[];
  // Milestone 6 (snapshot v3)
  /** The player the snapshot was encoded for, or null for an omniscient snapshot (tests, scenarios). */
  viewer: PlayerIndex | null;
  /** `SNAPSHOT_SIGHT_*` per object. */
  sight: Uint8Array;
  /** Opacity 0..255 of the viewer's own stealthed objects; 0 for everything else (and for the whole gate: nothing is stealthed). */
  stealthOpacity: Uint8Array;
  /** The shroud grid when it changed since the encoder's last snapshot for this viewer (or on the first); null otherwise. The stateful decoder keeps the latest in `shroudGrid`. */
  shroud: ShroudGrid | null;
  /** The viewer's latest shroud grid (stateful decoder: the last one received; stateless decode: same as `shroud`). */
  shroudGrid: ShroudGrid | null;
  // Milestone 6b (snapshot v4)
  /** Occupants of the object's garrison (`slots.garrison.count()`); 0 for everything else. */
  garrison: Uint8Array;
  // GLA milestone (snapshot v5)
  /**
   * What a disguised object shows as: 0 for an object that is not disguised, else `1 +` the index into `templateTable` of the template it is drawn with. EVERY viewer is sent the
   * disguise (the model is the disguise for everyone, EA `StealthUpdate`). For a viewer that is not an ally of the true owner the encoder also writes the disguise into `template` and
   * `owner`, so the true template and owner never leave the sim for an enemy (protocol test, mutation 24); the owner and its allies keep the true `template` and `owner`.
   */
  disguiseTemplate: Uint16Array;
  /** The player whose colour a disguised object is drawn in: the disguised player for an enemy viewer, the true owner for the owner and allies (true colours). Meaningful only with `disguiseTemplate` != 0. */
  disguisePlayer: Uint8Array;
  // Supply visuals (snapshot v6)
  /** The boxes a truck or Chinook carries, or the boxes left in a warehouse (EA `updateDrawableSupplyStatus`'s current value); 0 for everything else. */
  supply: Uint16Array;
  /** What the object is doing at a supply dock: mode in bits 6-7 (0 none, 1 gather, 2 deliver), progress through the dock action interval in bits 0-5 (`unpackGather`). */
  gather: Uint8Array;
  // 2050 K3 (snapshot v8)
  /** 1 for one of the viewer's own units with no order in hand (`snapshot/idle.ts`), else 0. Absent in a snapshot made before v8. */
  idle?: Uint8Array;
  // Heat (snapshot v9)
  /** Kiln's heat: 0 for an object with no heat component, else `1 +` the percent of its cap (1..101), plus 128 while it is overheated (`combat/heat.ts` `heatByte`). */
  heat: Uint8Array;
  // Wreck art (snapshot v11)
  /** For a 2050 wreck (`u2050.Wreck`): 0 when the wreck has no recorded template, else `1 +` the table index of the template that died there, so the client draws its own burnt-out art. 0 for everything else. Absent in a snapshot made before v11. */
  deadTemplate?: Uint16Array;
  /** The player who owned the template that died there (for the colour of its wreck art); meaningful only with `deadTemplate` != 0. */
  deadOwner?: Uint8Array;
  // The Hush's silence (snapshot v12)
  /** 0 for an object that is not silenced, else the whole seconds left of its silence, rounded up (1..255; `combat/silence.ts` `silenceSecondsLeft`). Every viewer that sees the object is sent it. Absent in a snapshot made before v12. */
  silence?: Uint8Array;
}

/** Debug channel: the pathfinding grid, one byte per cell (see `PATH_CELL_*`). */
export interface DebugGrid {
  cols: number;
  rows: number;
  /** World units per cell (10). */
  cellSize: number;
  /** World position of the corner of cell (0, 0). */
  origin: Vec2;
  /** Row-major, `cols * rows` long. Low 3 bits are the cell type, `PATH_CELL_PINCHED` is a flag. */
  cells: Uint8Array;
}

export const PATH_CELL_CLEAR = 0;
export const PATH_CELL_WATER = 1;
export const PATH_CELL_CLIFF = 2;
export const PATH_CELL_OBSTACLE = 3;
export const PATH_CELL_IMPASSABLE = 4;
/** A destroyed structure that is still in the world: walkable by locomotors with the `rubble` surface (EA `CELL_RUBBLE`). */
export const PATH_CELL_RUBBLE = 5;
/** A piece of a bridge layer, or of the ground under a bridge, that cannot be entered (EA `CELL_BRIDGE_IMPASSABLE`). */
export const PATH_CELL_BRIDGE_IMPASSABLE = 6;
export const PATH_CELL_TYPE_MASK = 7;
export const PATH_CELL_PINCHED = 8;

// ---------------------------------------------------------------------------------------------------------
// Content: what the compiler (WP-A, `compileContent`) hands the world (plan 5.10)

/** Ruleset globals in sim units (ticks, per tick, per tick^2, radians). Stock values are in `DEFAULT_GAME_DATA`. */
export interface GameData {
  /** Per tick^2, negative (stock: -64 per s^2 = -64 / 900). */
  gravity: number;
  /**
   * GLA milestone (EA `GameData::m_maxTunnelCapacity`, stock 10): the passengers all of a player's tunnels hold together. LIVE (read at the next enter; the M7 registry row
   * `gameData.maxTunnelCapacity`). Optional so hand-built game data and older compiled content read the default 10.
   */
  maxTunnelCapacity?: number;
  /**
   * Milestone 3b: whether a dozer may repair a bridge (through its towers). The shipped Zero Hour refuses it (`ActionManager::canRepairObject` returns false for bridges and towers, "repairing
   * bridges cut 12/12/02"); this engine allows it unless the value is false (docs/components/bridges.md).
   */
  bridgeRepair?: boolean;
  unitDamagedThreshold: number;
  unitReallyDamagedThreshold: number;
  partitionCellSize: number;
  /** Health multiplier per veterancy level. */
  veterancyHealthBonus: Readonly<Record<VeterancyLevel, number>>;
  /** Weapon bonus per veterancy level: rate-of-fire and damage multipliers. */
  veterancyWeaponBonus: Readonly<Record<VeterancyLevel, { rateOfFire: number; damage: number }>>;
  /** The whole global weapon-bonus table (veterancy, garrison, horde, battle plans ...), multipliers; `veterancyWeaponBonus` is its veterancy rows. */
  weaponBonuses: readonly { condition: string; field: string; multiplier: number }[];
  /** Fallback mood-check rate for an `ai.basic` config without `moodCheckRateMs` (the config carries the real one). */
  moodAttackCheckRateTicks: number;
  /** Ticks an AI waits after entering idle before its first target check (`ForceIdleMSEC`). */
  forceIdleTicks: number;
  guardInnerModifierHuman: number;
  guardOuterModifierHuman: number;
  guardInnerModifierAi: number;
  guardOuterModifierAi: number;
  guardChaseTicks: number;
  guardEnemyScanTicks: number;
  guardEnemyReturnScanTicks: number;
  /** Pathfinding unit diameters in cells. */
  infantryPathfindDiameter: number;
  vehiclePathfindDiameter: number;
  // Milestone 5 economy keys (plan 5.6), converted by `compileGameData`.
  /** Money per supply box (stock 75). */
  valuePerSupplyBox: number;
  /** Global build-time multiplier (stock 1); the handicap/changePercent slot of `calcTimeToBuild`. */
  buildSpeed: number;
  /** Buildings keep this far from the map edge (stock 30). */
  minDistFromEdgeOfMapForBuild: number;
  /** `cannotBuildNearSupplies` objects stay this far from a supply source; the test uses twice the radius (stock 20). */
  supplyBuildBorder: number;
  /** Largest height variation over a footprint (stock 10). */
  allowedHeightVariationForBuilding: number;
  minLowEnergyProductionSpeed: number;
  maxLowEnergyProductionSpeed: number;
  lowEnergyPenaltyModifier: number;
  /** `gameData.zeroPowerFullSpeed`: a player making and drawing no power builds at full speed instead of EA's half (default false). */
  zeroPowerFullSpeed: boolean;
  /** `gameData.pausePowersWhenDisabled`: a disabled edge (any type but held) pauses the object's special powers, as EA does; off in Zero Hour's recorded games, on in 2050 (default false). */
  pausePowersWhenDisabled: boolean;
  /** `gameData.symmetricFootprints`: a box footprint is centred on the object with no half-unit shift toward +x/+y, so mirrored buildings cover mirrored cells; off in Zero Hour, on in 2050 (default false). */
  symmetricFootprints: boolean;
  /** `gameData.friendlyFire`: false makes a weapon's, blast's or field's damage do nothing to an object of the shooter's own side or an ally's (a wreck is neutral and is still hit); on in Zero Hour, off in 2050 (default true). See combat/friendlyFire.ts. */
  friendlyFire: boolean;
  /** Per extra factory build-time multiplier (stock 1.0: no effect). */
  multipleFactory: number;
  /** Fraction refunded on cancelling a construction (stock 0.5). */
  refundPercent: number;
  /** Fraction of cost returned on selling when the template's `refund` is 0 (stock 0.5). */
  sellPercentage: number;
  /** Base regeneration: fraction of max health per second (stock 0.003) after `baseRegenDelayTicks` without damage (stock 90). */
  baseRegenFractionPerSecond: number;
  baseRegenDelayTicks: number;
  /** Money a player starts a skirmish with (stock 10,000). */
  defaultStartingCash: number;
  /** `Rank.ini`, in order. Empty by default: a ruleset's ranks come from its `gameData.ranks`. */
  ranks: readonly RankDef[];
  /** gen.rules/6: the engine-named upgrade and template slots, as ruleset ids (see `GameDataHooks`). */
  hooks: GameDataHooks;
  // Milestone 6 (gen.rules/3)
  /** Skirmish AI globals (`AIData.ini`, plan 3.1). */
  ai: AiGameData;
  /** Fog of war persistence and display (`GlobalData.ini`, plan 3.5). */
  vision: VisionGameData;
}

/**
 * The engine's named slots into a ruleset (gen.rules/6 `gameData.hooks`): each is a ruleset id, or null when the ruleset has none. The sim never builds an id from a name or a pack
 * prefix; a hook that is null switches its behaviour off.
 */
export interface GameDataHooks {
  /** The player upgrade a unit gains at veterancy `veteran`, `elite` and `heroic`. */
  readonly veteranUpgrade: string | null;
  readonly eliteUpgrade: string | null;
  readonly heroicUpgrade: string | null;
  /** The player upgrades that enable the horde morale bonuses. */
  readonly nationalismUpgrade: string | null;
  readonly fanaticismUpgrade: string | null;
  /** The player upgrade a worker's supply boost reads. */
  readonly workerSupplyBoostUpgrade: string | null;
  /** The template a map-placed bridge is built from. */
  readonly bridgeTemplate: string | null;
}

/** No slot filled: every hook-driven behaviour is off. */
export const NO_HOOKS: GameDataHooks = {
  veteranUpgrade: null, eliteUpgrade: null, heroicUpgrade: null, nationalismUpgrade: null, fanaticismUpgrade: null, workerSupplyBoostUpgrade: null, bridgeTemplate: null,
};

/** `AIData.ini` skirmish globals in sim units (ticks). */
export interface AiGameData {
  structureTicks: number;
  teamTicks: number;
  wealthy: number;
  poor: number;
  structuresWealthyRate: number;
  structuresPoorRate: number;
  teamsWealthyRate: number;
  teamsPoorRate: number;
  teamResourcesToStart: number;
  maxRecruitRadius: number;
  baseDefenseExtraDistance: number;
  rotateBases: boolean;
  supplyCenterSafeRadius: number;
  rebuildDelayTicks: number;
  dozerBoredRadiusModifier: number;
  crushesInfantry: boolean;
  /** 2050 AI (opt-in): see `queueSupplyTruck`. Absent = false: Zero Hour keeps EA's behaviour. */
  retaskIdleSupplyTrucks?: boolean;
}

export interface VisionGameData {
  /** Ticks a look persists after the looker leaves (stock 5,000 ms = 150). */
  unlookPersistTicks: number;
  /**
   * 2050 (docs/plans/base-shield.md): `open` = every player has the whole map explored from tick 1, nothing is shrouded or fogged, no ghosts are kept, and ground is hidden only inside an enemy
   * base shield (`upgrade.baseShield`): `sightOf` gives `obscured` there, and in the grid an obscured cell reads `fogged`. Absent or `shroud` = the fog of war.
   */
  mode?: 'shroud' | 'open';
  /** Open map only: every look is drawn at its range times this (a hole in a shield round a unit). Absent = 1. */
  holeScale?: number;
  /** Open map only: a superweapon's strike radius is scaled by this for the hole it opens in an enemy shield (`strikeSight`, `bore`). Absent = `holeScale`. */
  strikeHoleScale?: number;
  fogAlpha: number;
  shroudAlpha: number;
  shroudColor: readonly [number, number, number];
}

export interface RankDef {
  /** 1-based. */
  level: number;
  skillPointsNeeded: number;
  /** Science ids granted on reaching the rank. */
  sciencesGranted: readonly string[];
  sciencePurchasePointsGranted: number;
}

export const DEFAULT_GAME_DATA: GameData = {
  gravity: -64 / 900,
  unitDamagedThreshold: 0.7,
  unitReallyDamagedThreshold: 0.35,
  partitionCellSize: 40,
  veterancyHealthBonus: { regular: 1, veteran: 1.2, elite: 1.3, heroic: 1.5 },
  veterancyWeaponBonus: {
    regular: { rateOfFire: 1, damage: 1 },
    veteran: { rateOfFire: 1.2, damage: 1.1 },
    elite: { rateOfFire: 1.4, damage: 1.2 },
    heroic: { rateOfFire: 1.6, damage: 1.3 },
  },
  weaponBonuses: [
    { condition: 'veteran', field: 'damage', multiplier: 1.1 },
    { condition: 'veteran', field: 'rateOfFire', multiplier: 1.2 },
    { condition: 'elite', field: 'damage', multiplier: 1.2 },
    { condition: 'elite', field: 'rateOfFire', multiplier: 1.4 },
    { condition: 'hero', field: 'damage', multiplier: 1.3 },
    { condition: 'hero', field: 'rateOfFire', multiplier: 1.6 },
  ],
  moodAttackCheckRateTicks: 60,
  forceIdleTicks: 30,
  guardInnerModifierHuman: 1.8,
  guardOuterModifierHuman: 2.2,
  guardInnerModifierAi: 1.1,
  guardOuterModifierAi: 1.333,
  guardChaseTicks: 300,
  guardEnemyScanTicks: 15,
  guardEnemyReturnScanTicks: 30,
  infantryPathfindDiameter: 6,
  vehiclePathfindDiameter: 6,
  valuePerSupplyBox: 75,
  buildSpeed: 1,
  minDistFromEdgeOfMapForBuild: 30,
  supplyBuildBorder: 20,
  allowedHeightVariationForBuilding: 10,
  minLowEnergyProductionSpeed: 0.5,
  maxLowEnergyProductionSpeed: 0.8,
  lowEnergyPenaltyModifier: 1,
  zeroPowerFullSpeed: false,
  pausePowersWhenDisabled: false,
  symmetricFootprints: false,
  friendlyFire: true,
  multipleFactory: 1,
  refundPercent: 0.5,
  sellPercentage: 0.5,
  baseRegenFractionPerSecond: 0.003,
  baseRegenDelayTicks: 90,
  defaultStartingCash: 10000,
  maxTunnelCapacity: 10,
  ai: {
    structureTicks: 0, teamTicks: 300, wealthy: 7000, poor: 2000, structuresWealthyRate: 2, structuresPoorRate: 0.6, teamsWealthyRate: 2, teamsPoorRate: 0.6,
    teamResourcesToStart: 0.1, maxRecruitRadius: 500, baseDefenseExtraDistance: 150, rotateBases: false, supplyCenterSafeRadius: 300,
    rebuildDelayTicks: 900, dozerBoredRadiusModifier: 2, crushesInfantry: true,
  },
  vision: { unlookPersistTicks: 150, fogAlpha: 127, shroudAlpha: 0, shroudColor: [255, 255, 255] },
  // No ranks: a ruleset states its own rank table (`gameData.ranks`); the engine assumes no game's.
  ranks: [],
  hooks: NO_HOOKS,
};

/** A conditional set (armour, weapon, locomotor): `conditions` are engine names, sorted; `key` is them joined by `+`. */
export interface ArmorSetDef { key: string; conditions: readonly string[]; armor: string | null }
export interface WeaponSetDef {
  key: string;
  conditions: readonly string[];
  weapons: readonly { slot: WeaponSlot; ref: string }[];
  shareReloadTime: boolean;
  lockSharedAcrossSets: boolean;
}
export interface LocomotorSetDef { set: string; refs: readonly string[] }

/** Weapon in sim units (ticks, per tick). Compiled by `compileContent` (plan 5.10); `native` carries v1 fields it does not interpret. */
export interface WeaponDef {
  id: string;
  primaryDamage: number;
  primaryRadius: number;
  secondaryDamage: number;
  secondaryRadius: number;
  damageType: string;
  deathType: string;
  range: number;
  minRange: number;
  /** Ruleset object id of the projectile, or null (damage is instant or delayed by flight time). */
  projectile: string | null;
  /** World units per tick. */
  projectileSpeed: number;
  delayMinTicks: number;
  delayMaxTicks: number;
  clipSize: number;
  clipReloadTicks: number;
  autoReload: 'yes' | 'no' | 'returnToBase';
  preAttackDelayTicks: number;
  preAttackType: 'perShot' | 'perAttack' | 'perClip';
  radiusDamageAffects: readonly string[];
  targets: readonly string[];
  /** `multiplier` is the ruleset percent / 100. */
  bonuses: readonly { condition: string; field: string; multiplier: number }[];
  native: Readonly<Record<string, unknown>>;
}

export interface ArmorDef {
  id: string;
  /** Damage multiplier per damage type (percent / 100). */
  multiplier: Readonly<Record<string, number>>;
}

/** Locomotor in sim units: speeds per tick, accelerations per tick^2, turn rates radians per tick. */
export interface LocomotorDef {
  id: string;
  surfaces: readonly string[];
  speed: number;
  speedDamaged: number;
  minSpeed: number;
  minTurnSpeed: number;
  acceleration: number;
  accelerationDamaged: number;
  braking: number;
  lift: number;
  liftDamaged: number;
  turnRate: number;
  turnRateDamaged: number;
  preferredHeight: number;
  appearance: string;
  zAxis: string;
  native: Readonly<Record<string, unknown>>;
}

export interface TemplateDef {
  /** Ruleset id, `zh.AmericaTankCrusader`. */
  readonly id: string;
  readonly index: TemplateIndex;
  /** Engine kind names (`vehicle`, `infantry`, `structure` ...). */
  readonly kinds: readonly string[];
  readonly geometry: Geometry;
  readonly layer: Layer;
  /** In ruleset order; `config` already converted to sim units. */
  readonly components: readonly SimComponentSpec[];
  // Additive (WP-A, plan 5.10 "resolved weapon, armour and locomotor references"): absent on hand-built test templates.
  readonly armorSets?: readonly ArmorSetDef[];
  readonly weaponSets?: readonly WeaponSetDef[];
  readonly locomotorSets?: readonly LocomotorSetDef[];
  /** Vision range, world units (guard and auto-acquire ranges are modifiers of it). */
  readonly visionRange?: number;
  /** Experience points: value granted when killed, and required per level (4 each). */
  readonly experience?: { readonly value: readonly number[]; readonly required: readonly number[]; readonly trainable: boolean };
  // Milestone 5 (plan 5.6). Always present on compiled content; hand-built test templates spread `TEMPLATE_ECONOMY_DEFAULTS`.
  /** `buildTimeSec` stays in seconds: the float32 frame arithmetic is `Economy.calcTimeToBuild`'s. */
  readonly cost: { readonly money: number; readonly buildTimeSec: number; readonly refund: number };
  readonly buildable: 'yes' | 'ignorePrerequisites' | 'no' | 'aiOnly';
  readonly prerequisites: readonly PrerequisiteDef[];
  readonly commandSet: string | null;
  /** Signed: a producer is positive, a consumer negative (EA `EnergyProduction`); `bonus` is the control-rods/overcharge addition. */
  readonly energy: { readonly production: number; readonly bonus: number };
  readonly buildCompletion: 'appearsAtRallyPoint' | 'placedByPlayer';
  readonly isPrerequisite: boolean;
  readonly isForbidden: boolean;
  readonly isBridge: boolean;
  /** 0 = unlimited. */
  readonly maxSimultaneousOfType: number;
  /** EA `DeterminedBySuperweaponRestriction`: the limit is the match's `superweaponRestriction` (a superweapon with no restriction in the match is unlimited). */
  readonly maxSimultaneousBySuperweaponRule: boolean;
  readonly maxSimultaneousLinkKey: string | null;
  readonly factoryExitWidth: number;
  readonly factoryExtraBibWidth: number;
  readonly transportSlots: number;
  /** Skill points granted for killing it, per its veterancy level; null = use its experience value. */
  readonly skillPointValue: readonly number[] | null;
  readonly fence: { readonly width: number; readonly xOffset: number } | null;
  readonly enterGuard: boolean;
  readonly hijackGuard: boolean;
  /** Dock geometry of the first `dock.*` component (a convenience copy of its config), or null. */
  readonly dock: DockGeometryDef | null;
  // Milestone 6. Optional: absent on hand-built test templates and on unconverted (v1/v2) rulesets, then no parking / 0 / no crush levels.
  /** Parking geometry of the first `parkingPlace` component (a convenience copy of its config, in ticks), or absent. */
  readonly parking?: ParkingDef | null;
  /** `ShroudClearingRange` and `ShroudRevealToAllRange`, world units (0 = none). */
  readonly shroudClearRange?: number;
  readonly revealToAllRange?: number;
  /** `CrusherLevel` / `CrushableLevel` of the object (the `squish` collide check). */
  readonly crush?: { readonly crusherLevel: number; readonly crushableLevel: number };
  // GLA milestone
  /**
   * EA `ThingTemplate::m_buildVariations` (the Technical's three chassis): `World.create` draws one with the logic rng and creates THAT template instead (`ThingFactory::newObject`).
   * Absent or empty for every other template. `isEquivalentTemplate` (content/equivalent.ts) counts a parent and its variations as one type.
   */
  readonly buildVariations?: readonly string[];
  /** EA `ThingTemplate::m_reskinnedFrom`: the template a reskin was copied from. The ruleset carries no reskin link yet, so this is never set by the importer; `isEquivalentTemplate` honours it when present. */
  readonly reskinnedFrom?: string | null;
}

/** `parkingPlace` geometry compiled for the sim (object-local positions; `healPerTick` already per tick). */
export interface ParkingDef {
  readonly rows: number;
  readonly cols: number;
  readonly hasRunways: boolean;
  readonly approachHeight: number;
  readonly landingDeckHeightOffset: number;
  readonly healPerTick: number;
  readonly heliPad: Vec3 | null;
  readonly runways: readonly { readonly start: Vec3; readonly end: Vec3 }[];
  readonly slots: readonly { readonly hangar: Vec3; readonly parking: Vec3; readonly prep: Vec3; readonly runway: number }[];
  /** 2050 refill station (`airfield/parkingPlace.ts`): the pads are for refilling and repair, not homes; `slots.length` are served at once. Only the literal `true` turns it on; no Zero Hour content writes the key. A station with no `capacity` holds as many aircraft as it has pads. */
  readonly refillStation?: boolean;
  /** 2050: how many aircraft may be assigned to this airfield at once (parked, airborne, waiting for a pad or still in its production queue). Production is refused `noParking` at the limit. Absent: the old rule (one aircraft per pad), so a refill station without the key defaults to its `slots.length` pads. Zero Hour content writes no such key. */
  readonly capacity?: number;
  /** 2050 deck height: the airfield's deck stands this high above the airfield's own height, and every point of the geometry (pads, runways, hangar starts, helipad) lies on it, so an aircraft rests on the deck instead of the ground (`airfield/deck.ts`). Absent in every Zero Hour airfield. */
  readonly deckHeight?: number;
  /** 2050 deck: how far beyond a runway's end, in runway lengths, the landing approach point lies (Zero Hour: `APPROACH_DIST`, 0.75). A short deck needs a longer glide: the aircraft comes down to the deck from `approachHeight` over the approach and the runway together. */
  readonly approachDist?: number;
  /** 2050 pad flight (`ai/jet/control.ts` `padLegEnter`): a fixed-wing aircraft on one of this airfield's pads rises straight up off it and comes down onto it, never taxiing, turning on the deck or reserving a runway. `clearHeight` is how far above the deck it flies to, past the tallest part of the building. Absent in every Zero Hour airfield. */
  readonly padFlight?: { readonly clearHeight: number };
}

/** All requirements must hold. `anyOfObjects`: a completed object of one of these templates (reskins count). */
/** A prerequisite a player has not met (`missingPrerequisites`). A science that is a general's promotion carries the rank it needs (its `Science_RankN` prerequisite), set by the UI query. */
export type MissingPrerequisite = { kind: 'science'; id: string; rank?: number } | { kind: 'objects'; ids: string[] } | { kind: 'upgrade'; id: string } | { kind: 'withoutUpgrade'; id: string };

/** `withoutUpgrade` (2050 generals): met while the player does NOT own that player upgrade, so a general's upgrade removes the object from the roster. */
export type PrerequisiteDef = { readonly anyOfObjects: readonly string[] } | { readonly science: string } | { readonly upgrade: string } | { readonly withoutUpgrade: string };

export interface DockGeometryDef {
  readonly start: Vec3 | null;
  readonly action: Vec3 | null;
  readonly end: Vec3 | null;
  readonly waiting: readonly Vec3[];
}

/** The M5 `TemplateDef` fields of a template with no economy (hand-built test content spreads this). */
export const TEMPLATE_ECONOMY_DEFAULTS = {
  cost: { money: 0, buildTimeSec: 0, refund: 0 },
  buildable: 'no',
  prerequisites: [],
  commandSet: null,
  energy: { production: 0, bonus: 0 },
  buildCompletion: 'placedByPlayer',
  isPrerequisite: false,
  isForbidden: false,
  isBridge: false,
  maxSimultaneousOfType: 0,
  maxSimultaneousBySuperweaponRule: false,
  maxSimultaneousLinkKey: null,
  factoryExitWidth: 0,
  factoryExtraBibWidth: 0,
  transportSlots: 0,
  skillPointValue: null,
  fence: null,
  enterGuard: false,
  hijackGuard: false,
  dock: null,
} as const satisfies Partial<TemplateDef>;

// ---- compiled M5 ruleset kinds (SimContent), in sim units where a unit conversion applies

/**
 * 2050 player effects (docs/plans/2050-generals-build.md section 3, item 5): what owning a player upgrade does to its owner's production, read at the moment of use from the upgrades the player
 * holds (no state of its own). `cost` and `buildTime` change what the objects they select cost and take to build; `percent` is as authored (25 = 25 percent more, -25 = a quarter off), and an
 * entry selects an object by any of `kinds` (EA kind names, as the Oil Refinery's table does) or its template in `objects`. `factors` are named per-player multipliers a faction mechanic reads
 * through `playerFactor` (`air.rearm`, `mesh.reach`, `mesh.bonus`). Absent from every Zero Hour upgrade.
 */
export interface PlayerEffectChange { readonly kinds?: readonly string[]; readonly objects?: readonly string[]; readonly percent: number }
export interface PlayerEffectsDef {
  readonly cost?: readonly PlayerEffectChange[];
  readonly buildTime?: readonly PlayerEffectChange[];
  /** Kiln generals: the batch size of a unit the player's factories make, by template (the Host's Levy 3). Read at queue time before the factory's own modifier; absent for every Zero Hour upgrade. */
  readonly quantity?: readonly PlayerEffectQuantity[];
  readonly factors?: Readonly<Record<string, number>>;
}
/** The Null Directive's power ledger (`PlayerState.nullGrid`): raw unit draws by size class (small = kind `infantry`, large = kind `largeFrame`, other), the raw plant output, and what was last put into the grid. */
/** The size class of a unit's draw (`upkeep` size argument): small = kind `infantry`, large = kind `largeFrame`; omitted for the rest. */
export type UpkeepSize = 'small' | 'large';
export interface NullGridLedger {
  rawSmall: number; rawLarge: number; rawOther: number; rawPlant: number;
  appliedDraw: number; appliedOutput: number;
}
export interface PlayerEffectQuantity { readonly object: string; readonly quantity: number }
export interface UpgradeDef {
  readonly id: string;
  readonly type: 'player' | 'object';
  readonly cost: { readonly money: number; readonly buildTimeSec: number };
  readonly builtin: boolean;
  /** 2050 only (a player upgrade): see `PlayerEffectsDef`. Absent for Zero Hour. */
  readonly playerEffects?: PlayerEffectsDef;
}
export interface ScienceDef {
  readonly id: string;
  readonly prerequisites: readonly string[];
  readonly purchaseCost: number;
  readonly grantable: boolean;
  /** Sciences that cannot be held together with this one (2050 promotion cards: take one of two). The importer never writes it; empty for Zero Hour. */
  readonly excludes: readonly string[];
  /**
   * 2050 generals (docs/plans/2050-generals-build.md amendment 1): owning this science grants these player upgrades and these other sciences, once, at the moment it is added to the player
   * (`Economy.addScience`). A granted science is added directly: it need not be on the player's ladder and costs nothing. Absent for Zero Hour.
   */
  readonly grantsUpgrades?: readonly string[];
  readonly grantsSciences?: readonly string[];
}
export interface CommandSetDef { readonly id: string; readonly slots: readonly { readonly slot: number; readonly command: string }[] }
export interface CommandDef {
  readonly id: string;
  /** `unitBuild`, `dozerConstruct`, `playerUpgrade`, `objectUpgrade`, `sell`, `setRallyPoint`, `evacuate`, `exitContainer`, ... */
  readonly action: string;
  readonly object: string | null;
  readonly upgrade: string | null;
  readonly specialPower: string | null;
  readonly sciences: readonly string[];
  readonly weaponSlot: WeaponSlot | null;
  readonly options: readonly string[];
}
export interface CrateDef {
  readonly id: string;
  /** 0..1. */
  readonly creationChance: number;
  readonly veterancyLevel: VeterancyLevel | null;
  readonly killedByType: readonly string[];
  readonly killerScience: string | null;
  readonly ownedByMaker: boolean;
  readonly crates: readonly { readonly object: string; readonly weight: number }[];
}
export interface FactionDef {
  readonly id: string;
  readonly side: string;
  readonly playable: boolean;
  readonly startMoney: number;
  readonly startingBuilding: string | null;
  readonly startingUnits: readonly string[];
  readonly intrinsicSciences: readonly string[];
  // Milestone 6b (gen.rules/4): empty / null for a ruleset that predates them.
  /** The science-purchase command sets by rank (`PurchaseScienceCommandSetRank1/3/8`; rank 5 is the "Rank8" set). */
  readonly purchaseScienceSets: readonly PurchaseSetDef[];
  /** `SpecialPowerShortcutCommandSet`: the shortcut bar's command set. */
  readonly powerShortcutSet: string | null;
  /** 2050 (docs/components/power-upkeep.md): present = the faction's brown-out has tiers by deficit (demand minus supply); absent = the single brown-out. */
  readonly brownoutTiers?: { readonly fireDeficit: number; readonly offlineDeficit: number };
  /**
   * 2050: optional. The faction's own rank table (skill points to rank, purchase points per rank) in place of the ruleset's `gameData.ranks`. Absent: the ruleset's table (every Zero Hour
   * faction). Read through `rankTableOf` (player/ranks.ts), never as `gameData.ranks` directly.
   */
  readonly ranks?: readonly RankDef[];
  /**
   * 2050 generals (docs/plans/2050-generals-build.md section 3): optional, absent for every faction without generals (all of Zero Hour). Each is a player upgrade granted at tick 0 and the
   * promotion ladder it brings: a player who owns `upgrade` has `purchaseScienceSets` as its ladder in place of the faction's own (`activePurchaseSets`, player/science.ts).
   */
  readonly generals?: readonly GeneralDef[];
}
/** One rung of a promotion ladder: the command set of purchase buttons that opens at `rank`. Zero Hour's sets are ranks 1, 3 and 5; 2050 may use 1 to 5. */
export interface PurchaseSetDef { readonly rank: 1 | 2 | 3 | 4 | 5; readonly commandSet: string }
/** A general of a faction: the player upgrade that makes a player that general, and that general's own ladder. */
export interface GeneralDef { readonly id: string; readonly label: string; readonly upgrade: string; readonly purchaseScienceSets: readonly PurchaseSetDef[] }
/**
 * A special power template (EA `SpecialPowerTemplate`, SpecialPower.cpp:195-212) in sim units. `id` is the ruleset id (`zh.SuperweaponParticleUplinkCannon`), `power` the engine enum name. A
 * ruleset that predates gen.rules/4 has the first six fields from the pack and 0 / false for the others.
 */
export interface SpecialPowerDef {
  readonly id: string;
  readonly power: string;
  /** `ReloadTime` in ticks. */
  readonly reloadTicks: number;
  readonly requiredScience: string | null;
  /** `PublicTimer`: every player sees the countdown of a structure with this power. */
  readonly publicTimer: boolean;
  /** `SharedSyncedTimer`: the countdown lives on the player, so every module of the power shares it. */
  readonly sharedSynced: boolean;
  readonly detectionTicks: number;
  readonly viewObjectTicks: number;
  readonly viewObjectRange: number;
  /** `RadiusCursorRadius`: the targeting radius (EA's AI reads it for superweapons). */
  readonly radiusCursorRadius: number;
  /** `ShortcutPower`. */
  readonly shortcut: boolean;
}

/** Object creation list: the steps of plan 6.3, durations converted to ticks. */
export interface OclDef { readonly id: string; readonly steps: readonly OclStep[] }
export type OclStep =
  | {
    readonly kind: 'createObject';
    readonly objects: readonly string[];
    readonly count: number;
    readonly disposition: readonly string[];
    readonly dispositionIntensity: number;
    readonly offset: Vec3;
    readonly minHealthFraction: number;
    readonly maxHealthFraction: number;
    readonly minLifetimeTicks: number;
    readonly maxLifetimeTicks: number;
    readonly containInsideSourceObject: boolean;
    readonly inheritsVeterancy: boolean;
    readonly skipIfSignificantlyAirborne: boolean;
    readonly requiresLivePlayer: boolean;
    readonly preserveLayer: boolean;
    readonly invulnerableTicks: number;
    readonly spreadFormation: boolean;
    // Additive (WP-C, refinements of the step in gen.rules/2): absent on hand-built test content, then the nugget's constructor values.
    /** Random-force dispositions: magnitude range and pitch range in radians. */
    readonly force?: { readonly minMagnitude: number; readonly maxMagnitude: number; readonly minPitchRad: number; readonly maxPitchRad: number };
    /** Spin rates in radians per tick; -1 = not given (derived from the intensity). */
    readonly spinRate?: number;
    readonly yawRate?: number;
    readonly rollRate?: number;
    readonly pitchRate?: number;
    readonly orientInForceDirection?: boolean;
    readonly formation?: { readonly minDistanceA: number; readonly minDistanceB: number; readonly maxDistance: number };
    readonly putInContainer?: string | null;
    readonly ignorePrimaryObstacle?: boolean;
    readonly diesOnBadLand?: boolean;
  }
  | { readonly kind: 'fireWeapon'; readonly weapon: string }
  | { readonly kind: 'applyRandomForce'; readonly spinRate: number; readonly minForce: number; readonly maxForce: number; readonly minPitchRad: number; readonly maxPitchRad: number }
  | { readonly kind: 'attack'; readonly numberOfShots: number; readonly weaponSlot: WeaponSlot; readonly deliveryDecalRadius: number }
  | OclDeliverPayloadStep;

/**
 * Milestone 6b: the `DeliverPayload` nugget (ObjectCreationList.cpp:249, DeliverPayloadAIUpdate.cpp:60) in sim units (ticks, radians per tick). WP-A runs it (`ocl/deliverPayload.ts`):
 * it creates `formationSize` transports at the map edge toward the target, loads the payload and gives them a `deliverPayload` AI.
 */
export interface OclDeliverPayloadStep {
  readonly kind: 'deliverPayload';
  readonly transport: string | null;
  readonly startAtPreferredHeight: boolean;
  readonly startAtMaxSpeed: boolean;
  readonly formationSize: number;
  readonly formationSpacing: number;
  readonly weaponConvergenceFactor: number;
  readonly weaponErrorRadius: number;
  readonly delayDeliveryMaxTicks: number;
  readonly payload: readonly { readonly object: string; readonly count: number }[];
  readonly deliveryDistance: number;
  readonly preOpenDistance: number;
  readonly maxAttempts: number;
  readonly dropDelayTicks: number;
  readonly dropOffset: Vec3;
  readonly dropVariance: Vec3;
  readonly inheritTransportVelocity: boolean;
  readonly exitPitchRatePerTick: number;
  readonly parachuteDirectly: boolean;
  readonly visibleItemsDroppedPerInterval: number;
  readonly visibleNumBones: number;
  readonly visiblePayloadTemplateName: string | null;
  readonly visiblePayloadWeaponTemplate: string | null;
  readonly selfDestructObject: boolean;
  readonly fireWeapon: boolean;
  readonly diveStartDistance: number;
  readonly diveEndDistance: number;
  readonly strafingWeaponSlot: WeaponSlot | null;
  readonly strafeLength: number;
  readonly putInContainer: string | null;
}

// ---- Milestone 6: the compiled skirmish AI (plan 6.4). Engine vocabulary only; durations are in ticks.

/** One per faction (ruleset kind `skirmishAi`, keyed by the faction id), and in a 2050 ruleset one more per general (keyed `<faction id>|<general upgrade id>`, `aiPlanKey`). */
export interface SkirmishAiDef {
  readonly faction: string;
  /** 2050 generals: the player upgrade of the general this plan is for; absent in the faction's own plan and in every Zero Hour plan. */
  readonly general?: string;
  readonly sideInfo: { readonly gatherers: { readonly easy: number; readonly normal: number; readonly hard: number }; readonly baseDefense: string | null; readonly skillSets: readonly (readonly string[])[] };
  readonly buildList: readonly { readonly template: string; readonly pos: Vec2; readonly angleDeg: number; readonly rebuilds: number; readonly initiallyBuilt: boolean; readonly automatic: boolean }[];
  readonly teams: readonly AiTeamDef[];
  /** Flattened; group activity is folded into `active`. */
  readonly scripts: readonly AiScriptDef[];
  readonly objectLists: readonly { readonly name: string; readonly templates: readonly string[] }[];
  readonly attackPrioritySets: readonly { readonly name: string; readonly defaultPriority: number; readonly entries: readonly { readonly template: string; readonly priority: number }[] }[];
  /** The import ledger copy for the runtime report. */
  readonly unsupported: readonly { readonly kind: string; readonly scripts: number }[];
  /**
   * 2050 (docs/plans/2050-ai-roster.md): the doctrine layer. Present only in a plan the 2050 compiler wrote; the Zero Hour importer never writes it. A plan whose `features` is empty
   * (or with no block) runs and hashes as the plan engine alone.
   */
  readonly doctrine?: AiDoctrineDef;
  /**
   * 2050 (FI-6): `"derived"` = a delayed script's first evaluation frame is derived from the controller's seed word and the script's name (`derivedOffset`), with no draw from the stream, so a plan
   * that gains a script moves no other script's offset. Never written by the Zero Hour importer: those plans draw their offsets in file order, as EA's engine does.
   */
  readonly scriptOffsets?: 'derived';
  /** 2050 (FI-6): the base centre and radius pinned in build-list coordinates, instead of the mean of every build-list entry. Placed with the entries (same translation and rotation). Never written by the importer. */
  readonly center?: Vec2;
  readonly radius?: number;
}
/** The switches of the doctrine layer, each on its own so one can be tried alone. */
export type DoctrineFeature = 'ledger' | 'composition' | 'abilities' | 'powers' | 'purchases' | 'support';
export interface AiDoctrineDef { readonly features: readonly DoctrineFeature[] }
export interface AiTeamDef {
  readonly name: string;
  readonly units: readonly { readonly template: string; readonly min: number; readonly max: number }[];
  readonly priority: number;
  readonly successIncrease: number;
  readonly failureDecrease: number;
  readonly maxInstances: number;
  readonly productionCondition: string | null;
  readonly onCreate: string | null;
  readonly genericHooks: readonly string[];
  readonly initialIdleTicks: number;
  readonly autoReinforce: boolean;
  readonly recruitable: boolean;
  readonly executeActionsOnCreate: boolean;
  readonly aggressiveness: number;
  // Milestone 6 integration: the team keys EA's `TeamTemplateInfo` reads that WP-C's importer carries (docs/components/skirmish-ai.md, "Team events").
  /** `teamOnDestroyedScript`: runs once when the live members fall to the `destroyedThreshold` share. */
  readonly onDestroyed: string | null;
  /** `teamOnIdleScript`: runs while every live member has been idle for two team-state passes. */
  readonly onIdle: string | null;
  /** `teamEnemySightedScript` / `teamAllClearScript`: run when a member first sees an enemy, and when none does any more. */
  readonly enemySighted: string | null;
  readonly allClear: string | null;
  /** `teamOnUnitDestroyedScript`: runs each time a member dies. */
  readonly onUnitDestroyed: string | null;
  /** `teamAttackCommonTarget`: a hunting team picks one victim together. */
  readonly attackCommonTarget: boolean;
  /** `teamDestroyedThreshold`: share of the members that must be lost before `onDestroyed` fires (0..1). */
  readonly destroyedThreshold: number;
  /** `teamIsSingleton`: at most one instance exists. */
  readonly singleton: boolean;
}
export interface AiScriptDef {
  readonly name: string;
  readonly active: boolean;
  readonly oneShot: boolean;
  readonly difficulties: readonly Difficulty[];
  readonly subroutine: boolean;
  /** `DelayEvaluation` seconds x 30; 0 = every tick. */
  readonly delayTicks: number;
  /** An OR of ANDs. */
  readonly when: readonly (readonly AiCondition[])[];
  readonly then: readonly AiAction[];
  readonly otherwise: readonly AiAction[];
}
export type AiCondition = { readonly kind: string; readonly args: readonly AiArg[] };
export type AiAction = { readonly kind: string; readonly args: readonly AiArg[] };
export type AiArg =
  | number | string | boolean
  | { readonly cmp: 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne' }
  | { readonly area: AreaToken }
  | { readonly player: PlayerToken }
  | { readonly team: TeamToken };
export type AreaToken = 'myInner' | 'myOuter' | 'enemyInner' | 'enemyOuter' | { readonly map: string };
export type PlayerToken = 'this' | 'enemy' | 'neutral' | { readonly named: string };
export type TeamToken = 'this' | 'default' | { readonly named: string };

/** What the AI debug panel shows (plan 7.1 `aiDebug`; WP-A fills it in `aiplayer/debug.ts`, WP-D draws it). */
export interface AiDebugView {
  readonly player: PlayerIndex;
  readonly difficulty: Difficulty;
  readonly counters: readonly { readonly name: string; readonly value: number }[];
  readonly flags: readonly { readonly name: string; readonly value: boolean }[];
  readonly timers: readonly { readonly name: string; readonly ticksLeft: number }[];
  /** The number of the last launched attack wave (0 before the first). */
  readonly wave: number;
  readonly teams: readonly { readonly name: string; readonly instance: number; readonly state: 'queued' | 'active'; readonly members: number }[];
  readonly nextBuild: string | null;
  readonly unsupportedKinds: readonly string[];
}

/** The core roster (decision M6-D4): ruleset ids that may be built and researched. Everything else is `notInRoster`. */
export interface Roster {
  readonly objects: ReadonlySet<string>;
  readonly upgrades: ReadonlySet<string>;
}

/** Compiled content. Built once at load; immutable. */
export interface SimContent {
  /** FNV-1a 32 over the canonical v1 JSON, 8 hex digits; goes into scenario results. */
  readonly contentHash: string;
  readonly templates: readonly TemplateDef[];
  readonly gameData: GameData;
  /** Template by ruleset id. */
  template(id: string): TemplateDef | undefined;
  // Additive (WP-A): compiled lookups for weapons, armours and locomotors by ruleset id. Absent on hand-built test content.
  readonly weapons?: ReadonlyMap<string, WeaponDef>;
  readonly armors?: ReadonlyMap<string, ArmorDef>;
  readonly locomotors?: ReadonlyMap<string, LocomotorDef>;
  // Milestone 5 (plan 5.6): always present; empty for rulesets that predate them (`EMPTY_ECONOMY_CONTENT`).
  readonly upgrades: ReadonlyMap<string, UpgradeDef>;
  readonly sciences: ReadonlyMap<string, ScienceDef>;
  readonly commandSets: ReadonlyMap<string, CommandSetDef>;
  readonly commands: ReadonlyMap<string, CommandDef>;
  readonly crates: ReadonlyMap<string, CrateDef>;
  readonly ocls: ReadonlyMap<string, OclDef>;
  readonly factions: ReadonlyMap<string, FactionDef>;
  // Milestone 6b: always present; empty for rulesets that predate gen.rules/4 (the powers of a v3 pack carry only the first six fields).
  readonly specialPowers: ReadonlyMap<string, SpecialPowerDef>;
  // Milestone 6 (plan 6.4, 6.6): always present; empty / null for rulesets that predate them (`EMPTY_ECONOMY_CONTENT`).
  /** The skirmish AI of each faction, by faction id. */
  readonly skirmishAi: ReadonlyMap<string, SkirmishAiDef>;
  /** The roster filter, or null for no filter. */
  readonly roster: Roster | null;
}

/** The M5 `SimContent` maps for hand-built test content: `{ ...EMPTY_ECONOMY_CONTENT }`. */
export const EMPTY_ECONOMY_CONTENT = {
  upgrades: new Map<string, UpgradeDef>(),
  sciences: new Map<string, ScienceDef>(),
  commandSets: new Map<string, CommandSetDef>(),
  commands: new Map<string, CommandDef>(),
  crates: new Map<string, CrateDef>(),
  ocls: new Map<string, OclDef>(),
  factions: new Map<string, FactionDef>(),
  specialPowers: new Map<string, SpecialPowerDef>(),
  skirmishAi: new Map<string, SkirmishAiDef>(),
  roster: null,
} as const;

// ---------------------------------------------------------------------------------------------------------
// Players (plan 5.8)

export interface PlayerSetup {
  index: PlayerIndex;
  faction: string;
  color: number;
  /** Relations to other players. Applied symmetrically; later entries win. Unlisted pairs are `neutral`. */
  relations?: readonly { with: PlayerIndex; relation: Relationship }[];
  // Milestone 5: initial state (defaults: human, no money, no sciences, rank 1).
  type?: 'human' | 'computer';
  money?: number;
  sciences?: readonly string[];
  rank?: number;
  upgrades?: readonly string[];
  // Milestone 6
  /** The skirmish AI difficulty of a `computer` player that has a controller. */
  difficulty?: Difficulty;
  /** Optional per-player handicap (a game's easier levels). Absent means none; see `PlayerAssist`. */
  assist?: PlayerAssist;
}

/**
 * Per-player bonuses a game's setup may grant. Setup configuration like `difficulty`: persisted, and hashed only while present, so a world
 * that sets none hashes exactly as before. `income` is an integer multiplier on payments; the others are factors of at least 1.
 */
export interface PlayerAssist {
  /** Multiplies money paid for supply, hack, bounty and crate (integer, at least 1). */
  income: number;
  /** Divides build and research time (at least 1). */
  buildTime: number;
  /** Divides damage this player's objects take from enemies (at least 1). */
  armor: number;
  /** Multiplies damage this player's objects deal to enemies (at least 1). */
  damage: number;
  /** Multiplies the range of this player's weapons (at least 1). */
  range: number;
  /** Multiplies how far this player's objects see: the shroud they clear (at least 1). */
  sight: number;
  /**
   * Fight factors aimed at single opponents (the 2050 game's Easy help against the Easy AI alone). When present, damage between this player and another player reads that player's row
   * here (`damage`: dealt to its objects, `armor`: taken from its objects) and a player with no row counts as 1; the top-level `armor` and `damage` are then not used for fights.
   * Absent: they apply against every enemy, with no extra float operation, so a world that sets none hashes and plays as before. Hashed and persisted only while present.
   */
  versus?: readonly PlayerAssistVersus[];
}

/** One opponent's row of `PlayerAssist.versus` (factors of at least 1, as the top-level ones). */
export interface PlayerAssistVersus {
  player: PlayerIndex;
  armor: number;
  damage: number;
}

/** Everything the sim keeps per player (plan 5.2). Mutated through the `Economy` service; all of it is hashed. */
export interface PlayerState {
  readonly index: PlayerIndex;
  readonly faction: string;
  readonly color: number;
  type: 'human' | 'computer';
  /** Integer. */
  money: number;
  energyProduction: number;
  energyConsumption: number;
  brownOut: boolean;
  /**
   * 2050 (docs/components/power-upkeep.md): the tier of a brown-out for a faction whose data gives `brownoutTiers`: 0 not browned out, 1 any deficit, 2 a deficit of `fireDeficit` or more, 3 of
   * `offlineDeficit` or more. Always absent or 0 for every other faction. Hashed only while above 0.
   */
  brownoutTier?: 0 | 1 | 2 | 3;
  /**
   * 2050 Scrap (docs/components/scrap.md): the second resource of a faction whose content has wrecks, an integer. Absent or 0 for every other player; hashed only while above 0, so every other
   * world hashes as before.
   */
  scrap?: number;
  radarCount: number;
  radarDisableProofCount: number;
  radarDisabled: boolean;
  /** Owned (completed) player upgrade ids (drive `playerUpgrade` weapon and armour set conditions and the upgrade mux). Hashed sorted. */
  readonly upgrades: Set<string>;
  readonly upgradesInProduction: Set<string>;
  readonly sciences: Set<string>;
  /** 1-based rank level. */
  rankLevel: number;
  skillPoints: number;
  sciencePurchasePoints: number;
  skillPointsModifier: number;
  kills: number;
  losses: number;
  /** Set for a computer player with a controller (Milestone 6). Configuration: not part of the state hash. */
  difficulty: Difficulty | null;
  /** Setup configuration (`PlayerSetup.assist`); null for every player that has none. Hashed only while set. */
  assist: PlayerAssist | null;
  // GLA milestone
  /** EA `Energy::m_powerSabotagedTillFrame`: while `tick` is below it the supply ratio is 0 and the player is browned out. 0 = not sabotaged. Hashed only while non-zero. */
  powerSabotagedUntil: number;
  /** The player's tunnel network (EA `TunnelTracker`): every tunnel and the one shared passenger list. Hashed only while it has a tunnel or a passenger. */
  readonly tunnels: PlayerTunnels;
  /**
   * EA `Player::m_cashBountyPercent` (WP-A, additive): the share of an enemy kill's cost the player is paid, as a fraction (0.05 is 5 %). The highest level of `power.cashBounty` the player has
   * ever held (EA only raises it). Absent or 0 = none; hashed only while above 0, so every other world hashes as before.
   */
  cashBountyPercent?: number;
  /** EA `Player::m_logicalRetaliationModeEnabled`: set by the `setRetaliation` command (the human's options menu choice); off at the start. Hashed only while on. */
  retaliation?: boolean;
  /**
   * 2050 Null Directive cards (docs/components/null-cards.md): the one record of the timed power effects Lean Draw and Overclock, present only from the first launch until the last
   * effect has ended. Absent for every other player and every other game; hashed only while present.
   */
  powerCards?: PowerCards;
  /**
   * 2050 Total Network (docs/components/total-network.md): the first tick the power is over. While the tick is below it every unit of the player counts as linked to the Mesh (`networkLinked`,
   * player/factors.ts). Present only from a launch until the tick it ends; absent for every other player and every other game; hashed only while present.
   */
  totalNetworkUntil?: number;
  /**
   * 2050 Stand Fast (docs/components/stand-fast.md): the first tick the power is over. While the tick is below it every hard-light wall and dome of the player (the objects that carry `standFast`)
   * has twice its health (`combat/standFast.ts`). Present only from a launch until the tick it ends; absent for every other player and every other game; hashed only while present.
   */
  standFastUntil?: number;
  /**
   * 2050 Unbroken (the Ironclad capstone): the first tick the power is over. While the tick is below it the player's `unbroken` vehicles cannot drop below 1 health. Present only from a launch
   * until the tick it ends; absent for every other player and every other game; hashed only while present.
   */
  unbrokenUntil?: number;
  /**
   * 2050 Total Mobilisation (the Host capstone): the first tick the power is over. While the tick is below it the player's `mobilise` producers make free Levy batches. Present only from a launch
   * until the tick it ends; absent for every other player and every other game; hashed only while present.
   */
  mobiliseUntil?: number;
  /**
   * 2050 Rapid Print Surge (the Null Directive capstone): the first tick the surge is over. While the tick is below it a producer marked `printSurge` advances its front unit entry four frames a tick.
   * Present only from a launch until the tick it ends; absent for every other player and every other game; hashed only while present.
   */
  printSurgeUntil?: number;
  /**
   * 2050 Foreclosure (the Null Directive capstone): the first tick the card is over. While the tick is below it every unpowered enemy structure takes `percentPerSecond` of its health each second.
   * Present only from a launch until the tick it ends; absent for every other player and every other game; hashed only while present.
   */
  foreclosureUntil?: number;
  /**
   * 2050 Null Directive power ledger (docs/plans/2050-generals-null-build.md 1.2): the raw unit draws by size class, the raw plant output, and the draw and output last put into the demand and supply.
   * Present only for a player who owns an upgrade naming an `upkeep`, `upkeep.small`, `upkeep.large` or `power.output` factor; absent for everyone else and hashed only while present.
   */
  nullGrid?: NullGridLedger;
}

/**
 * The timed effects of the Null Directive's three power cards, per player (`PlayerState.powerCards`). Every `...Until` is the first tick the effect is over (0: it never ran); an effect is on
 * for ticks from its launch tick to `until - 1`. While the record exists the economy keeps the raw totals here and writes the effective ones to `energyProduction` / `energyConsumption`.
 */
export interface PowerCards {
  /** Lean Draw: while the tick is below it, half of the draw of the player's units (not structures) is off its demand. */
  leanUntil: number;
  /** Overclock: while the tick is below it, the plants' output is doubled. */
  overclockUntil: number;
  /** Overclock's price: from `overclockUntil` while the tick is below this, the plants' output is 0. */
  offlineUntil: number;
  /** The plants' output with no card applied (what `energyProduction` would be). */
  rawProduction: number;
  /** The demand with no card applied (what `energyConsumption` would be). */
  rawConsumption: number;
  /** The part of `rawConsumption` that units draw (a structure's draw is not Lean Draw's). */
  unitDraw: number;
}

/**
 * The per-player tunnel network (EA `TunnelTracker`, `TunnelTracker.cpp`; docs/components/tunnels.md). One shared contain list, one capacity (`gameData.maxTunnelCapacity`) for
 * ALL the player's tunnels. The `container.tunnel` module (WP-B) delegates to it; the tracker does the cave-in, the "entered by" re-pointing and the healing.
 */
export interface PlayerTunnels {
  /** The player's tunnel objects in creation order (EA `m_tunnelIDs`). */
  tunnelIds(): readonly ObjectId[];
  /** The passengers in entry order (EA `m_containList`). */
  contained(): readonly ObjectId[];
  /** The tick a passenger entered (EA `getContainedByFrame`), or undefined for an object that is not inside. */
  containedSince(id: ObjectId): number | undefined;
  /** `gameData.maxTunnelCapacity` (default 10). */
  capacity(): number;
  /** The number of passengers (EA `getContainCount`). */
  used(): number;
  /** EA `isValidContainerFor`: not an aircraft; with `checkCapacity` also room left in the SHARED capacity. */
  isValidContainerFor(obj: SimObject, checkCapacity: boolean): boolean;
  /** EA `addToContainList`: the passenger joins the shared list (the caller has made the `containedBy` link). False, with no change, when the object is already inside. */
  add(obj: SimObject, tick: number): boolean;
  /** EA `removeFromContain`: the passenger leaves the shared list. No-op for an object that is not inside. */
  remove(id: ObjectId): void;
  /** EA `onTunnelCreated`: a tunnel joined the network (the `container.tunnel` module calls it when the building completes). */
  onCreated(tunnel: SimObject): void;
  /**
   * EA `onTunnelDestroyed`: a tunnel left. When it was the last, every passenger is destroyed (cave-in, `caveIn` event, no death, no kill credit) and the list is emptied; otherwise
   * every passenger whose `containedBy` was the dead tunnel is re-pointed at the first remaining tunnel.
   */
  onDestroyed(tunnel: SimObject): void;
  /**
   * EA `healObjects` / `healObject`, once per update of the network: a passenger inside for `framesForFullHeal` ticks or more is healed to full, any other by
   * `maxHealth / framesForFullHeal` (as if it had been at 0 health). Passengers without a body are skipped.
   */
  heal(framesForFullHeal: number): void;
  /** Called once by `createWorld`: the world the tracker kills, heals and reads the game data through. */
  bind(world: World): void;
  writeHash(h: HashWriter): void;
}

// ---------------------------------------------------------------------------------------------------------
// Map interface (plan 8). Owner of the implementations: WP-B.

export interface WaterArea { polygon: readonly Vec2[]; height: number }
export interface MapPlacement {
  /** Ruleset id. */
  template: string;
  pos: Vec3;
  yaw: number;
  owner: string | null;
  /** Milestone 6b: the placement's map name (EA object name); `World.named` finds the object created from it. */
  name?: string;
  /** The map object's own uniform scale (MIN_OBJECT_SCALE to MAX_OBJECT_SCALE; absent: 1). The created object's geometry (radii and height) is multiplied by it. */
  scale?: number;
}
/**
 * `labels` are the path labels (`Center1`, `Flank2`, `BackDoor1`) a waypoint belongs to; `links` name the waypoints it leads to
 * (EA waypoint links, both ways when `biDirectional`). Absent on maps that have none (Milestone 6, additive).
 */
export interface MapWaypoint { name: string; pos: Vec3; labels?: readonly string[]; links?: readonly string[]; biDirectional?: boolean }
/** A polygon trigger (`InnerPerimeter1`, `CombatZone`, water). World units, the polygon is closed implicitly. */
export interface MapArea { name: string; points: readonly Vec2[]; water: boolean; river: boolean }

export interface MapSource {
  readonly id: string;
  /** World units between height samples. */
  readonly cellSize: 10;
  /** Height-sample grid size. */
  readonly samples: { x: number; y: number };
  /** World bounds of the playable (logical) area. */
  readonly extent: { lo: Vec2; hi: Vec2 };
  /** Including border, for pathfinding. */
  readonly fullExtent: { lo: Vec2; hi: Vec2 };
  /** World z at sample (i, j). */
  height(i: number, j: number): number;
  /** Stored cell bit, or null to derive it from corner heights (plan 3.3). */
  cliff(i: number, j: number): boolean | null;
  readonly water: readonly WaterArea[];
  readonly placements: readonly MapPlacement[];
  /** Start positions are `player1Start` ... */
  readonly waypoints: readonly MapWaypoint[];
  /** Polygon triggers (gen.map/1 `areas`); absent or empty on gen.map/0 maps. */
  readonly areas?: readonly MapArea[];
  /** Milestone 6b (gen.map/2): the name of the map's civilian player, whose objects are neutral; absent or null when the map has none. */
  readonly civilianPlayer?: string | null;
  /** Milestone 3b (gen.map/3): the bridges the map file places between two points. Landmark bridges are placements with a `bridge` component instead. */
  readonly bridges?: readonly MapBridge[];
  /** Milestone 3b: the towers and scaffold objects of each bridge template, by template id (roads.json; a landmark bridge's own id is a template). */
  readonly bridgeTemplates?: Readonly<Record<string, MapBridgeTemplate>>;
}

/** What a bridge needs besides its deck: the corner tower objects and the scaffold objects a repair raises. Object ids, null for none. */
export interface MapBridgeTemplate {
  towers: { fromLeft: string | null; fromRight: string | null; toLeft: string | null; toRight: string | null };
  scaffold: string | null;
  scaffoldSupport: string | null;
}

/**
 * A bridge the map file places (gen.map/3 `bridges` joined with the template's `roads.json` facts by the adapter, so the sim reads no model):
 * the end points are on the terrain, the deck floats `BRIDGE_FLOAT_AMOUNT` above it, and the deck is `(maxY - minY) * scale` wide.
 */
export interface MapBridge {
  /** `zh.<BridgeTemplate>`: the template of roads.json (also the key into the renderer's bridge models). */
  template: string;
  from: Vec2;
  to: Vec2;
  /** The first point's `objectName`, when set. */
  name?: string;
  /** The first point's initial health in percent, when set. */
  healthPercent?: number;
  /** An overpass: the ground under the deck stays walkable, so the analyser's deck test lets a clear point under it through. */
  overpass?: boolean;
  scale: number;
  minY: number;
  maxY: number;
}

/** Ground queries over a `MapSource`. Owner: WP-B (`map/terrain.ts`). */
export interface Terrain {
  /** Ground height at a world point by triangle interpolation. */
  heightAt(x: number, y: number): number;
  /**
   * Milestone 3b (EA `TerrainLogic::getLayerHeight`): the height of the surface a ground object stands on: the terrain on layer 0, the higher of the terrain and the
   * deck of the layer's bridge elsewhere. `clip` false extends the deck plane past its edges. Absent in a terrain stub with no bridges (the ground height).
   */
  layerHeightAt?(x: number, y: number, layer: number, clip?: boolean): number;
  /** The layer whose surface is nearest the point's z (EA `getLayerForDestination`); 0 when there are no bridges. */
  layerForDestination?(x: number, y: number, z: number): number;
  /** The highest layer at or below the point's z (EA `getHighestLayerForDestination`). */
  highestLayerForDestination?(x: number, y: number, z: number, onlyHealthyBridges?: boolean): number;
  normalAt(x: number, y: number): Vec3;
  isUnderWater(x: number, y: number): boolean;
}

// ---------------------------------------------------------------------------------------------------------
// Cross-package interfaces fixed in phase 0 (plan 15)

/** Surfaces a locomotor can cross. */
export type Surface = 'ground' | 'water' | 'cliff' | 'air' | 'rubble';

export type LocomotionState = 'idle' | 'waitingForPath' | 'moving' | 'arrived' | 'blocked' | 'unreachable';

export interface LocomotionGoal {
  pos: Vec2;
  /** `path`: request a path; `direct`: straight line (aircraft, scripted moves). */
  mode: 'path' | 'direct';
  /** Arrived when within this distance of the goal. */
  arriveWithin: number;
  /** Speed cap per tick, defaults to the locomotor's maximum. */
  desiredSpeed?: number;
  /** Attack movement: path to within weapon range of this object. */
  attackTarget?: ObjectId;
}

/** WP-B -> WP-A. The slot `obj.slots.locomotion`. */
export interface Locomotion {
  setGoal(goal: LocomotionGoal): void;
  clearGoal(): void;
  state(): LocomotionState;
  faceTowards(yaw: number): void;
  /** Smoothed path nodes currently followed (empty when none). */
  path(): readonly Vec3[];
  /** Switches to the template's named locomotor set (`normal`, `normalUpgraded`, `taxiing` ...); a no-op for an unknown name. The goal is kept. */
  useSet(name: string): void;
  /**
   * EA `AIUpdateInterface::setLocomotorUpgrade` (`LocomotorSetUpgrade`): from now on a request for the `normal` set means `normalUpgraded` (when the
   * template has one), and an object on either of the two switches over at once.
   */
  setUpgraded(upgraded: boolean): void;
  /** EA `AIUpdateInterface::getCurLocomotorSpeed`: the current locomotor's top speed for the body's damage state (a group moves at its slowest member's). */
  maxSpeed?(): number;
}

export type PathHandle = number;
export type PathStatus = 'pending' | 'ready' | 'unreachable' | 'failed';

export interface PathRequestOptions {
  surfaces: readonly Surface[];
  /** `move`: reach the goal; `attack`: stop within `attackDistance` of the goal (plan 7.3). */
  mode: 'move' | 'attack';
  attackDistance?: number;
  attackTarget?: ObjectId;
  /** Unit diameter in cells; defaults to the game-data diameter for the object's kind. */
  diameter?: number;
}

export interface PathResult {
  /** Smoothed nodes, start first. */
  nodes: readonly Vec3[];
  /** Raw A* nodes, for the debug overlay. */
  raw: readonly Vec3[];
  /** The goal after snapping to the closest reachable cell. */
  goal: Vec2;
  /** True when the search ran out of budget or the goal was unreachable and the path leads to the closest point. */
  partial: boolean;
}

/** WP-B -> WP-A, WP-C. `World.services.pathfinder`. */
export interface Pathfinder {
  request(obj: SimObject, goal: Vec2, opts: PathRequestOptions): PathHandle;
  status(handle: PathHandle): PathStatus;
  /** Takes a `ready` result (once); null otherwise. */
  take(handle: PathHandle): PathResult | null;
  cancel(handle: PathHandle): void;
  reachable(a: Vec2, b: Vec2, surfaces: readonly Surface[]): boolean;
  /** Claims the cell at `goal` for `obj`; returns the (possibly shifted) free goal. */
  claimGoal(obj: SimObject, goal: Vec2): Vec2;
  releaseGoal(obj: SimObject): void;
  debugGrid(): DebugGrid;
  /** Scheduler step 3: serve queued requests under the 5,000-cell budget. */
  step(): void;
  /** Called by the world when an object is destroyed (frees its goal and position cells). */
  removeObject(id: ObjectId): void;
  /** The request queue, for the state hash. */
  writeHash(h: HashWriter): void;
}

export interface TargetQuery {
  /** Extra filter ANDed with "an enemy of the seeker that it can attack". */
  filter?: (candidate: SimObject) => boolean;
}

/** WP-C -> WP-A. */
export interface Targeting {
  /** Closest enemy within `range` that `obj` can attack, ordered by (distance^2, id); null when none. */
  find(obj: SimObject, range: number, query?: TargetQuery): SimObject | null;
  /**
   * `find` for a unit that chooses its own target (idle acquisition, the attack-move scan): a 2050 seeker ranks by threat (tier 0 armed and able to attack it, 1 armed but unable, 2 the rest),
   * then distance, then id, and a seeker that cannot move only takes what a weapon can fire on now (`combat/threat.ts`). Every other seeker gets exactly what `find` returns.
   */
  findRanked(obj: SimObject, range: number, query?: TargetQuery): SimObject | null;
}

/** WP-C -> WP-A. `World.services.combat`. */
export interface Combat {
  readonly targeting: Targeting;
  /** Scheduler step 6: deal delayed damage due this tick. */
  step(): void;
  /**
   * GLA milestone (EA `AIUpdateInterface::transferAttack` over every object, as `RebuildHoleExposeDie` and `Object::onDie` do): every unit attacking `from` attacks `to` instead.
   * Returns how many units were re-aimed.
   */
  transferAttackers(from: ObjectId, to: ObjectId): number;
  /** Pending delayed damage, for the state hash. */
  writeHash(h: HashWriter): void;
}

export type DistanceType = 'center2d' | 'center3d' | 'boundingCircle2d' | 'boundingSphere3d';

/** WP-A. `World.services.partition` (plan 5.6). */
export interface Partition {
  insert(obj: SimObject): void;
  remove(obj: SimObject): void;
  /** Whether `obj` is bucketed here (a rider inside a container, a latched or tapping object has been removed). */
  tracks(obj: SimObject): boolean;
  /** Re-bucket one object immediately (create, teleport). */
  update(obj: SimObject): void;
  /**
   * Scheduler step 4: re-bucket objects that moved and, when `collide` is given, run the collide pass for them
   * (decision M5-D10): every mover that `collide.mover` accepts is paired with each object `collide.other` accepts whose 2D
   * bounding circle it overlaps, in ascending id, and `overlap(mover, other)` is called. A pair in which both moved is dispatched once, from the lower id.
   */
  step(collide?: CollideHook): void;
  /** Objects within `radius` of `pos`, sorted by (distance^2, id). */
  inRange(pos: Vec3, radius: number, type: DistanceType, filter?: (o: SimObject) => boolean): SimObject[];
  closest(pos: Vec3, radius: number, type: DistanceType, filter?: (o: SimObject) => boolean): SimObject | null;
  /** Distance between two objects by the given measure (plan 3.5). */
  distance(a: SimObject, b: SimObject, type: DistanceType): number;
  /** Superseded in Milestone 6 by `VisionService.isVisible` (WP-D moves the callers, then this stays true for tools). Always true. */
  visibleTo(player: PlayerIndex, obj: SimObject): boolean;
}

/** The player economy: money, energy, brown-out, radar, upgrades, sciences, rank (plan 5.2). Real in phase 0 (`player/economy.ts`); WP-A completes it behind this interface. */
export interface Economy {
  canAfford(p: PlayerIndex, amount: number): boolean;
  /** False (and no change) when the player has less than `amount`. */
  withdraw(p: PlayerIndex, amount: number, reason: MoneyReason): boolean;
  deposit(p: PlayerIndex, amount: number, reason: MoneyReason): void;
  /** EA `getEnergySupplyRatio`: production / consumption as a float32; consumption 0 returns the production itself (so 0 / 0 is 0). */
  supplyRatio(p: PlayerIndex): number;
  /** Radar count above 0 and not disabled (a disable-proof radar ignores brown-out). */
  hasRadar(p: PlayerIndex): boolean;
  addRadar(p: PlayerIndex, disableProof: boolean, on: boolean): void;
  /** Adds (`on`) or removes the template's `energy.bonus` to the owner's production (control rods, overcharge). */
  addPowerBonus(obj: SimObject, on: boolean): void;
  /** 2050 (`powerUpkeep`): puts (`on`) or takes back an object's `draw` in its owner's demand; a negative draw is supply. The brown-out is re-evaluated. */
  upkeep(owner: PlayerIndex, draw: number, on: boolean, unit?: boolean, size?: UpkeepSize): void;
  /** 2050 (`exchange` source `lease`): takes `amount` of production off the owner's grid (`on`) or puts it back; the brown-out is re-evaluated. The caller keeps the pairing: one `on` for each `off`, with the same owner. */
  leaseProduction(owner: PlayerIndex, amount: number, on: boolean): void;
  /**
   * 2050 Null Directive cards (docs/components/null-cards.md). Each starts its effect for `seconds` from this tick and re-evaluates the brown-out; a second launch while one runs keeps the later end.
   * Lean Draw halves the units' draw (`PowerCards.leanUntil`). Overclock doubles the plants' output for `seconds`, then takes it to 0 for
   * `offlineSeconds`; it returns false (nothing started) while a previous Overclock or its offline time is still running.
   */
  startPowerCard(p: PlayerIndex, card: 'leanDraw' | 'overclock', seconds: number, offlineSeconds: number): boolean;
  /** Adds the upgrade to the player's completed set, then runs `updateUpgradeModules` on every owned object. */
  addPlayerUpgrade(p: PlayerIndex, upgrade: string): void;
  removePlayerUpgrade(p: PlayerIndex, upgrade: string): void;
  addScience(p: PlayerIndex, science: string): void;
  /**
   * Milestone 6b (EA `Player::attemptToPurchaseScience`): buys `science` with purchase points when `canPurchaseScience` allows; emits `sciencePurchased` and then the
   * `scienceGranted` of `addScience`. Returns the refusal, or null on success.
   */
  purchaseScience(p: PlayerIndex, science: string): CommandRejectReason | null;
  /** Adds skill points (times the player's modifier, ceil), capped at the last rank; rank-ups grant their sciences and purchase points. */
  addSkillPoints(p: PlayerIndex, n: number): void;
  /** EA `Player::addSkillPointsForKill` (called from `scoreTheKill` for an enemy kill): the victim's skill value at its veterancy level; none under construction. */
  addSkillPointsForKill(killer: SimObject, victim: SimObject): void;
  calcCostToBuild(p: PlayerIndex, template: TemplateDef): number;
  /** Frames, float32 per operation (plan 3.2). A unit template includes the low-energy penalty; an upgrade does not. */
  calcTimeToBuild(p: PlayerIndex, item: TemplateDef | UpgradeDef): number;
  /** Objects joining or leaving a player's energy (create, complete, destroy). Called by the world; a disabled producer is skipped (EA `friend_adjustPowerForPlayer`). */
  objectEnergy(obj: SimObject, joining: boolean): void;
  /** A producer's disabled state changed: removes (`becomingDisabled`) or restores its production. Called by `World.setDisabled`. */
  producerDisabledEdge(obj: SimObject, becomingDisabled: boolean): void;
  /**
   * GLA milestone (EA `SabotagePowerPlantCrateCollide`): the player's power is off until tick `until` (`PlayerState.powerSabotagedUntil`): `supplyRatio` is 0, the player is
   * browned out (radar and every `powered` object off), and `sabotaged` is emitted by the caller. A later call keeps the LATER tick.
   */
  sabotagePower(p: PlayerIndex, until: number): void;
  /** Scheduler step 4c (`Player::update`): a sabotage whose tick has passed ends and the brown-out is re-evaluated. */
  step(): void;
}

/** WP-C. `World.services.ocl`. Phase 0 stub emits `oclRequested` and creates nothing. */
export interface OclRuntime {
  /** Runs the creation list; returns the ids it created. */
  run(ocl: string, ctx: {
    source: SimObject | null; pos: Vec3; yaw: number; owner: PlayerIndex; target?: ObjectId;
    /**
     * Milestone 6b (additive, WP-A): EA's second coordinate of `ObjectCreationList::create(ocl, obj, primary, secondary, angle, createOwner)`. `pos` is the primary one (where a
     * `createObject` appears, where a `deliverPayload` transport enters); `secondary` is where it is going (the target of a payload). Absent, it is `pos`.
     */
    secondary?: Vec3;
    /** Milestone 6b (additive, WP-A): EA's `createOwner` (default true). False: a `deliverPayload` step uses `source` itself as its transport (`USE_OWNER_OBJECT`). */
    createOwner?: boolean;
  }): ObjectId[];
}

export type BuildCheck = 'terrain' | 'clearPath' | 'noOverlap' | 'noEnemyOverlap' | 'shroud' | 'ownDoorMayBeBlocked';
export type LegalBuildCode = 'ok' | 'restrictedTerrain' | 'notFlatEnough' | 'objectsInTheWay' | 'noClearPath' | 'tooCloseToSupplies' | 'shroud' | 'genericFailure';
/** Why a site is blocked, for the placement ghost: the footprint (or bib) overlaps `id`; the ghost's own exit lane hits `id`; `id`'s exit lane is hit by the ghost (or its lane); the supply border of `id`. */
export type PlacementBlockerKind = 'footprint' | 'ownLane' | 'theirLane' | 'supply';
/** A factory exit lane on the ground: a rectangle of half-length `halfLen` along `yaw` and half-width `halfWid` across it. */
export interface ExitLane { readonly x: number; readonly y: number; readonly yaw: number; readonly halfLen: number; readonly halfWid: number }
/** One object responsible for a refused site. `lane` is that object's exit lane when `kind` is `theirLane`. */
export interface PlacementBlocker { readonly id: ObjectId; readonly kind: PlacementBlockerKind; readonly lane?: ExitLane }
/** The answer of `explainPlacement`: the same code `isLegalToBuild` gives, who is in the way, and the ghost's own exit lane when its template has one. */
export interface PlacementExplanation { readonly code: LegalBuildCode; readonly blockers: readonly PlacementBlocker[]; readonly ownLane: ExitLane | null }
/** Pathfinding cells (cell coordinates) a footprint covers. */
export type FootprintCells = readonly { readonly cx: number; readonly cy: number }[];

/** WP-B. `World.services.buildAssistant` (EA `BuildAssistant`). */
export interface BuildAssistant {
  isLegalToBuild(builder: SimObject | null, template: string, pos: Vec2, yaw: number, flags: readonly BuildCheck[]): LegalBuildCode;
  /** Starts a sale (plan 3.4 row 6). */
  sell(obj: SimObject): boolean;
  cancelConstruction(obj: SimObject): boolean;
  footprint(template: string, pos: Vec2, yaw: number): FootprintCells;
  /** Scheduler step 5b: advances the sell list. */
  step(): void;
  /** Objects being sold, for the state hash. */
  writeHash(h: HashWriter): void;
}

/** WP-B. `World.services.resources` (EA `ResourceGatheringManager`). */
export interface ResourceManager {
  addWarehouse(o: SimObject): void;
  removeWarehouse(o: SimObject): void;
  addCenter(p: PlayerIndex, o: SimObject): void;
  removeCenter(p: PlayerIndex, o: SimObject): void;
  bestWarehouse(truck: SimObject): SimObject | null;
  bestCenter(truck: SimObject): SimObject | null;
  writeHash(h: HashWriter): void;
}

export interface FindPositionOptions {
  minRadius: number;
  maxRadius: number;
  startAngle?: number | 'random';
  /** The position must be reachable by this object's locomotor from where it stands. */
  pathableFrom?: SimObject;
  ignore?: ObjectId;
  surfaces?: readonly Surface[];
  noObjectOverlap?: boolean;
  /** The shape tried at each sample (default EA's sphere of radius 5); the skirmish start passes the unit's own footprint so a unit never starts inside a building. */
  probe?: Geometry;
  /** Spots the caller turns down besides the checks above: a candidate within `reach` of one of these points is skipped (2050: beside a unit the overlap check cannot see, a Ghost or an aircraft). Absent for every Zero Hour caller. */
  avoid?: readonly { x: number; y: number; reach: number }[];
  /** Turns down any cell the pathfinder does not call clear (water, cliff, a structure's footprint, rubble, a bridge's edge), not only cliff and impassable ones. Absent for every Zero Hour caller. */
  clearCellsOnly?: boolean;
  /**
   * With `pathableFrom`: turns down a spot the object could not get within this distance of. The zones call a pocket between two buildings reachable, but a mover several cells wide does not
   * fit in it, and the pathfinder moves a goal there (`adjustDestination`) to the nearest cell that does, which can be far away. Absent for every Zero Hour caller.
   */
  arriveWithin?: number;
}

export interface CollideHook {
  /** False for objects that must not be dispatched as the moving side (immobile, `noCollisions`, contained, destroyed). */
  mover(obj: SimObject): boolean;
  /** False for objects that must not be dispatched as the other side (`noCollisions`, contained, destroyed); immobile ones are fine. */
  other(obj: SimObject): boolean;
  overlap(mover: SimObject, other: SimObject): void;
}

/** Subsystems the world delegates to. Each is optional in `SimConfig`; using a missing one throws (M5 services have phase 0 defaults). */
export interface Services {
  readonly terrain: Terrain;
  readonly pathfinder: Pathfinder;
  readonly combat: Combat;
  readonly partition: Partition;
  // Milestone 5
  readonly economy: Economy;
  readonly ocl: OclRuntime;
  readonly buildAssistant: BuildAssistant;
  readonly resources: ResourceManager;
  // Milestone 6: phase 0 defaults (everything visible, nobody defeated) that WP-D replaces
  readonly vision: VisionService;
  readonly victory: VictoryService;
  // Milestone 6b: real from phase 0 (power/kernel.ts)
  readonly powers: PowerService;
}

// ---------------------------------------------------------------------------------------------------------
// Vision and victory (Milestone 6, plan 6.3). WP-D implements both; the phase 0 stubs say everything is visible and nobody is defeated.

export type CellShroud = 'clear' | 'fogged' | 'shrouded';
/**
 * `fogged` = the last-seen ghost of a structure; `hidden` = not sent to the viewer; `obscured` (open map, docs/plans/base-shield.md) = inside an enemy base shield with no looker of the viewer's on its ground:
 * sent as a blurred shape without health, and neither auto-targeted nor a legal target of a command.
 */
export type ObjectSight = 'visible' | 'fogged' | 'hidden' | 'obscured';

/** A structure as its viewer last saw it. */
export interface GhostObject {
  readonly id: ObjectId;
  readonly template: TemplateDef;
  readonly owner: PlayerIndex;
  readonly pos: Vec3;
  readonly yaw: number;
  /** 0..1 */
  readonly health: number;
  /** `SimObject.constructionPercent` when last seen. */
  readonly construction: number;
}

/** A standing base shield (`VisionService.shields`). */
export interface BaseShieldView { readonly id: ObjectId; readonly owner: PlayerIndex; readonly cx: number; readonly cy: number; readonly r: number; readonly broken: number }

/** One standing damage dome (`VisionService.domes`, docs/components/dome-shield.md): the carrier, its owner, the centre (the carrier's place, world units, exact each tick), the radius in world units and the pool as a share of the capacity (0..1). `capacity` is the pool's maximum in points, present only while Stand Fast raises it (the doubled value; absent otherwise, when it is the carrier's configured capacity). */
export interface DomeView { readonly id: ObjectId; readonly owner: PlayerIndex; readonly x: number; readonly y: number; readonly radius: number; readonly charge: number; readonly capacity?: number }

export interface VisionService {
  readonly cellsX: number;
  readonly cellsY: number;
  /** World units per cell (the partition cell size, stock 40). */
  readonly cellSize: number;
  cell(player: PlayerIndex, cx: number, cy: number): CellShroud;
  /** Includes the stealth rule (a stealthed, undetected enemy is `hidden`). A structure the player saw and no longer sees is `fogged`. */
  sightOf(player: PlayerIndex, obj: SimObject): ObjectSight;
  /** Replaces `Partition.visibleTo`: true when `sightOf` is `visible`. */
  isVisible(player: PlayerIndex, obj: SimObject): boolean;
  /** True when the player has ever had a look at the object's cell (or the object). */
  everSeen(player: PlayerIndex, obj: SimObject): boolean;
  /** Clears every cell for `player`; `permanent` keeps them clear (a defeated player sees the whole map). */
  revealAll(player: PlayerIndex, permanent: boolean): void;
  /** The viewer's ghosts that are drawn now: structures last seen and not currently visible (alive or not), in ascending id. */
  ghosts(player: PlayerIndex): readonly GhostObject[];
  /** The viewer's shroud as a grid (`SHROUD_*` bytes, a fresh array the caller may keep). On an open map (`gameData.vision.mode`) a cell is `clear` or `fogged`, and `fogged` means obscured: under an enemy base shield with none of the viewer's looks on it. */
  grid(player: PlayerIndex): ShroudGrid;
  /** Open map only: the base shields standing at the last step, ascending object id: the building, its owner, its centre cell, its radius in cells and the players (bit n = player n) it is broken for (a scan clears it). Optional: a stand-in service may leave it out. */
  shields?(): readonly BaseShieldView[];
  /** The damage domes standing now (a Canopy's `domeShield`), ascending carrier id, read from the world as it stands after the step (not at cell resolution; any map). Not a shield: it hides no ground and is in no grid. Optional: a stand-in service may leave it out. */
  domes?(): readonly DomeView[];
  /** Scheduler step 4: apply looks, undo expired ones, update ghosts. */
  step(): void;
  /** Called by `World.create` once the object is registered: it looks at once, as EA's does on creation (`Object::onPartitionCellChange`), not at the next step. Optional: a stand-in service may leave it out. */
  onObjectCreated?(obj: SimObject): void;
  /** All vision state that affects the simulation joins the world hash (decision M6-D10). Ghost tables are presentation and are not hashed. */
  writeHash(h: HashWriter): void;
}

/** Ways to win (docs/plans/ways-to-win.md): the win conditions a match may use. 'annihilation' is the skirmish rule every game has. */
export type VictoryMode = 'annihilation' | 'decapitation' | 'domination';
/** Why a player fell or a game ended. 'annihilation' is the last alliance standing; 'surrender' a `surrender` command. */
export type VictoryCause = 'annihilation' | 'surrender' | 'decapitation' | 'domination' | 'mission';

/** A running domination hold (`VictoryService.domination`): the side holding the ground and the ticks it started and wins on. */
export interface DominationView {
  /** Lowest-index holder of the holding side. */ readonly holder: PlayerIndex;
  /** Standing players allied to `holder`, holder included, ascending. */ readonly side: readonly PlayerIndex[];
  readonly since: number;   // tick the hold began
  readonly endsAt: number;  // tick it wins on: since + holdTicks
}

/** The tunable win rules (`VICTORY_RULES` in victory/rules.ts). */
export interface VictoryRules { readonly decapitation: 'anyHq' | 'startingHq'; readonly dominationHoldSeconds: number }

export interface VictoryService {
  isDefeated(player: PlayerIndex): boolean;
  /** The surviving alliance's members once only one alliance is left, else null. */
  winners(): PlayerIndex[] | null;
  /** Scheduler step 7: evaluate defeat and victory, emit `playerDefeated` / `gameOver`, destroy a defeated player's units. */
  step(): void;
  writeHash(h: HashWriter): void;
  /** Ways to win: the player gives up (the `surrender` command). Optional: stand-in services may leave it out. */
  surrender?(player: PlayerIndex): void;
  /** True when the ordinary defeat can befall this player: it has owned a counting structure, and so has another. Optional: stand-in services may leave it out. */
  decides?(player: PlayerIndex): boolean;
  /** Campaign: the mission ends. `winners` win and every other standing player is defeated; the game over carries cause 'mission'. Called by `mission.end`. Optional: stand-in services may leave it out. */
  declare?(winners: readonly PlayerIndex[]): void;
  /** Ways to win: the running domination hold, or null when none runs. Optional: stand-in services may leave it out. */
  domination?(): DominationView | null;
  /** Ways to win: a unit or structure `from` was replaced by `to` (a new id, the same thing), so a follow-up such as a hold keeps track of it. Optional. */
  followReplaced?(from: ObjectId, to: ObjectId): void;
}

// ---------------------------------------------------------------------------------------------------------
// Special powers (Milestone 6b, plan 5.2; docs/components/special-powers.md). The kernel is real from phase 0 (`power/kernel.ts`); WP-A, B and C write the module types that register
// a `PowerSlot` and do the effect.

/** Who asked for the power: the player's command, the skirmish AI, or a script. */
export type PowerSource = 'player' | 'ai' | 'script';

/** What a power module supplies to the kernel when it registers. */
export interface PowerModuleHooks {
  /**
   * EA `initiateIntentToDoSpecialPower` + the module's effect: start the power. `false` means the module could not start it (EA's `valid` false); the kernel then neither
   * recharges nor emits `specialPowerFired`. A module with `startsAttack` hands the target to an update module (`SpecialPowerUpdateSlot`) and calls `PowerSlot.markTriggered`
   * itself, later (EA: `UpdateModuleStartsAttack`).
   */
  initiate(target: PowerTarget, source: PowerSource): boolean | void;
}

export interface PowerRegisterOptions {
  /** `UpdateModuleStartsAttack`: the update module, not the kernel, triggers the power (and its recharge). */
  startsAttack?: boolean;
  /** `StartsPaused`: the timer waits for `upgrade.unpausePower`. */
  startsPaused?: boolean;
  /** `ScriptedSpecialPowerOnly`: no player button and never the most-ready shortcut source. */
  scriptOnly?: boolean;
  /** Engine extension (the 2050 hack uplink): the module starts locked: never ready, not on the public timer list, `onSpecialPowerCreation` does nothing, until `unlock`. */
  locked?: boolean;
  /** Engine extension (the Fray Mirage's Project): the power is ready the moment its object is built, and again only after a use's reload; without it a built object charges its reload first. */
  readyAtStart?: boolean;
}

/** One special-power module of one object (EA `SpecialPowerModule`): its timer state and the operations of SpecialPowerModule.cpp. */
export interface PowerSlot {
  readonly def: SpecialPowerDef;
  readonly object: SimObject;
  readonly startsAttack: boolean;
  readonly scriptOnly: boolean;
  /** `m_availableOnFrame`: the tick the module is ready when it has not been paused. */
  readonly availableTick: number;
  /** `m_pausedCount`: pauses are counted, so two unpauses are needed after two pauses. */
  readonly pausedCount: number;
  /** `SpecialPowerModule::isReady`: a shared-synced power is ready by the player's table (a pause does not stop it, as in EA), any other when not paused and the tick has come. */
  isReady(): boolean;
  /** `getPercentReady`: 0..1, 1 = ready. A paused module reports its percent at the moment it was paused (0.99999 when it was ready). */
  percentReady(): number;
  /** `getReadyFrame`: the tick the module is (or would be) ready; a paused or disabled module's tick runs away by the ticks spent paused. */
  readyTick(): number;
  /** Engine extension: the module is waiting for `unlock` (see `PowerRegisterOptions.locked`). */
  readonly locked: boolean;
  /** Engine extension: ends the lock. The power is activated as by `onSpecialPowerCreation` (recharging, joining the public timer list), then made ready now when `readyNow`. */
  unlock(readyNow: boolean): void;
  /** `pauseCountdown`. */
  pause(on: boolean): void;
  /** `startPowerRecharge`: ready `reloadTicks` from now (the player's table for a shared-synced power). */
  startRecharge(): void;
  /** `setReadyFrame`: a script (or `onScienceGranted`) sets the tick directly. */
  setReadyTick(tick: number): void;
  /** `onSpecialPowerCreation`: the power was just activated (a building finished, a science bought): recharge, a shared power ready at once, paused if `StartsPaused`. */
  onSpecialPowerCreation(): void;
  /**
   * `doSpecialPower*`: a refused (false) when paused or the object is disabled; otherwise the module's `initiate`, then, unless the module `startsAttack`, `markTriggered` at once.
   * Availability (science, target kind, readiness) is checked by the caller (`commands/availability.ts`); the kernel does not repeat it.
   */
  initiate(target: PowerTarget, source: PowerSource): boolean;
  /** `triggerSpecialPower`: emits `specialPowerFired`, makes the view object, then recharges (in that order, EA's "do BEFORE recharge"). `to` (a line power's far end) only rides on the event. */
  markTriggered(pos?: Vec2, target?: ObjectId, to?: Vec2): void;
}

/** A module as the snapshot and the shortcut bar read it. */
export interface PowerTimerView { player: PlayerIndex; power: string; source: ObjectId; readyTick: number; paused: boolean; unpowered: boolean; percent: number }

/** `World.powers` / `Services.powers`: every module, the shared-synced table of each player, the science wake-up. */
export interface PowerService {
  /**
   * Registers a module (EA `SpecialPowerModule` constructor). `powerId` is a `SimContent.specialPowers` id; an unknown id registers nothing (null). A module on a finished object of a
   * power that is not shared-synced starts recharging now; one with `startsPaused` is paused.
   */
  register(object: SimObject, powerId: string, hooks: PowerModuleHooks, opts?: PowerRegisterOptions): PowerSlot | null;
  unregister(slot: PowerSlot): void;
  /** The object's modules in registration order. */
  slotsOf(object: SimObject): readonly PowerSlot[];
  /** The modules of `powerId` on the player's live, finished objects, in ascending object id (then registration order). */
  modulesOf(player: PlayerIndex, powerId: string): readonly PowerSlot[];
  /** EA `findMostReadyShortcutSpecialPowerOfType`: the module a shortcut button fires, or null. */
  mostReady(player: PlayerIndex, powerId: string): PowerSlot | null;
  /** EA `Player::addScience`'s wake-up: every module of the player whose required science is `science` is activated and made ready now. Called by `Economy.addScience`. */
  onScienceGranted(player: PlayerIndex, science: string): void;
  /** `SpecialPowerCreate::onBuildComplete`: `onSpecialPowerCreation` on every module of the object. */
  onSpecialPowerCreation(object: SimObject): void;
  /** The player's shared-synced ready tick for a power (the table of `Player::getOrStartSpecialPowerReadyFrame`), or null when it has no entry yet. */
  sharedReadyTick(player: PlayerIndex, powerId: string): number | null;
  /** Every module of the player (read-only view of its timers), ascending object id. */
  viewOf(player: PlayerIndex): readonly PowerTimerView[];
  /** The public-timer modules of structures, every player, ascending (player, object id). */
  publicTimers(): readonly PowerTimerView[];
  /** A module's object left the world. */
  onObjectRemoved(id: ObjectId): void;
  /** Scheduler step 6c: a module whose readiness flipped to ready emits `specialPowerReady` once. */
  step(): void;
  /**
   * Milestone 6b (additive, WP-A): EA `Object::setDisabledUntil`: the disabled `type` is set now and cleared when the world reaches tick `until` (the object is enabled in the tick `until`
   * runs). A later call for the same object and type keeps the LATER tick (EA never shortens). It lives here because this service already has a per-tick step and a hash; the EMP pulse, the
   * leaflet drop and the hackers use it.
   */
  setDisabledUntil(obj: SimObject, type: DisabledType, until: number): void;
  writeHash(h: HashWriter): void;
}

// ---------------------------------------------------------------------------------------------------------
// UI queries (plan 5.7): pure functions of the world in `ui/query.ts`, called by the worker after each step.

export type ButtonState = 'active' | 'restricted' | 'hidden' | 'cantAfford' | 'queued';

export interface CommandButtonView {
  /** 1-based slot of the command set. */
  slot: number;
  /** Command id. */
  command: string;
  action: string;
  state: ButtonState;
  /** 2050: the toggle's mode is active. */
  lit?: boolean;
  /** 0..100 for a button whose upgrade or unit is in production. */
  progress?: number;
  /** Queued count for unit buttons. */
  count?: number;
  hotkeyLabel?: string;
  /** Why a `restricted`/`cantAfford`/`hidden` button is not active. */
  reason?: CommandRejectReason;
  /** 2050: with `reason` `needsUpgrade`, the id of the player upgrade the button's unit or structure waits for (the bar words it, "Requires Aggressive mode"). A power toggle with reason `prerequisites` names its upgrade here too (Lease Power). */
  requires?: string;
  /** With reason `prerequisites` or `needsUpgrade` on a button that builds or trains an object: every prerequisite still unmet, in the template's order (the bar words them, "Requires Vigil promotion (Rank 1) · Ops Center"); a met one is never listed. */
  missing?: MissingPrerequisite[];
  /** An `exitContainer` button of an occupied slot: the passenger it lets out and its template (the bar draws that template's button image). */
  passenger?: ObjectId;
  passengerTemplate?: string;
}

export interface QueueView {
  producer: ObjectId;
  entries: readonly ProductionEntryView[];
  rally: Vec2 | null;
  /** How many entries this producer's queue holds: the game's `queueLimit` or the producer's `MaxQueueEntries`. */
  maxEntries: number;
}

export interface InspectView {
  id: ObjectId;
  health: number;
  maxHealth: number;
  /** `CONSTRUCTION_COMPLETE` when finished. */
  construction: number;
  boxes: number;
  passengers: readonly ObjectId[];
  rally: Vec2 | null;
  disabled: readonly DisabledType[];
  /** Guard Area: the circle this object is guarding (present only while it is). */
  zone?: { x: number; y: number; radius: number };
  /** The radius a plain Guard click covers for this object (its vision times the guard inner modifier); absent for an object that cannot guard. */
  guardRadius?: number;
  /** Shift-queued orders still to run, as the ground points they head for, in order (present only while there are some). Read only: not hashed, not saved. */
  queue?: readonly Vec2[];
  /** The patrol loop's points while this object patrols (present only while it does). Read only: not hashed, not saved. */
  patrol?: readonly Vec2[];
  /** 2050 refill station: aircraft assigned to the field, its capacity, its pads and who is waiting for one. Absent for every other object. Read only. */
  parking?: InspectParkingView;
  /** 2050 refill station: this aircraft's place in its field's line for a pad. Absent unless it is waiting now. Read only: derived from the saved line, never stored twice. */
  waiting?: InspectWaitView;
  /** An aircraft with a limited load: the rounds left in it (the weapon that goes home to refill first), and whether it is being filled now. Absent for every other object. Read only. */
  ammo?: InspectAmmoView;
}

export interface InspectAmmoView {
  remaining: number;
  clipSize: number;
  /** On the ground with the clip short of full: its field is putting rounds back. */
  rearming: boolean;
}

/** The airfield count and wait status the info panel draws (`airfield/parkingPlace.ts` `parkingReport`). */
export interface InspectParkingView {
  assigned: number;
  /** The 2050 capacity, or the pads when the content sets no capacity key (a refill station defaults to one aircraft per pad). */
  capacity: number | null;
  pads: number;
  occupied: number;
  waitingService: number;
  waitingPark: number;
}

/** A waiting aircraft's class and place in its airfield's line (`airfield/parkingPlace.ts` `waitingStatus`), 1 = next for a pad. */
export interface InspectWaitView {
  state: 'service' | 'park';
  position: number;
  total: number;
}

// ---------------------------------------------------------------------------------------------------------
// The world (plan 5.3, 5.7)

// ---------------------------------------------------------------------------------------------------------
// Controllers (Milestone 6, decisions M6-D1 and M6-D2; docs/components/controllers.md)

/**
 * A read-only handle on one object for a controller: every field is read-only at the type level and, in tests, behind a proxy that
 * throws on writes (`SimConfig.guardControllers`). Methods stay callable; mutating through one is caught by command-replay equivalence.
 */
export type ObjectView = DeepReadonly<SimObject>;

/** Read-only slices of the services a controller needs, taking and returning views. Implemented in `core/readonlyView.ts`. */
export interface WorldQueries {
  inRange(pos: Vec3, radius: number, type: DistanceType, filter?: (o: ObjectView) => boolean): ObjectView[];
  closest(pos: Vec3, radius: number, type: DistanceType, filter?: (o: ObjectView) => boolean): ObjectView | null;
  distance(a: ObjectView, b: ObjectView, type: DistanceType): number;
  heightAt(x: number, y: number): number;
  canAfford(p: PlayerIndex, amount: number): boolean;
  supplyRatio(p: PlayerIndex): number;
  hasRadar(p: PlayerIndex): boolean;
  calcCostToBuild(p: PlayerIndex, template: TemplateDef): number;
  calcTimeToBuild(p: PlayerIndex, item: TemplateDef | UpgradeDef): number;
  isLegalToBuild(builder: ObjectView | null, template: string, pos: Vec2, yaw: number, flags: readonly BuildCheck[]): LegalBuildCode;
  /** Whether building there leaves units a way out of each of the player's ground factories near it (path/exits.ts). */
  keepsExitsOpen(owner: PlayerIndex, template: TemplateDef, pos: Vec2, yaw: number): boolean;
  reachable(a: Vec2, b: Vec2, surfaces: readonly Surface[]): boolean;
  /** A live mover's normal move route, with destination adjustment but without claiming a cell. */
  previewMove(obj: ObjectView, goal: Vec2): PathResult | null;
  /** The command-availability verdicts the control bar and the handlers share (decision M5-D1); the AI builds and trains through the same ones. */
  canMakeUnit(builder: ObjectView, template: TemplateDef): CommandRejectReason | null;
  canStartBuild(dozer: ObjectView, template: TemplateDef): CommandRejectReason | null;
  canResearch(obj: ObjectView, upgrade: UpgradeDef): CommandRejectReason | null;
  buttonStatus(obj: ObjectView, cmd: CommandDef): { state: ButtonState; reason?: CommandRejectReason };
  /** The target half of `source`'s button for `power` (the verdict `specialPower` gives an AI order): null when `target` fits, else the refusal. A source with no such button: `notInCommandSet`. A point (a `Vec2`) is a position target (a Blink). */
  powerTargetVerdict(player: PlayerIndex, source: ObjectView, power: string, target: ObjectView | Vec2, to?: Vec2): CommandRejectReason | null;
  /** 2050 (FI-7 A3): the same verdict for a selection power (Recall), whose target is a list of object ids. */
  selectionPowerVerdict(player: PlayerIndex, source: ObjectView, power: string, objs: readonly number[]): CommandRejectReason | null;
  /** The refusal for `actor` entering `target` with the enter kind (the verdict an `enterAndCollide` order and its contact give, `enterCollideVerdict`): null when it would be accepted. */
  enterVerdict(actor: ObjectView, target: ObjectView, kind: EnterCollideKind): CommandRejectReason | null;
  /** The roster filter: true when no roster is set or the id is in it. */
  inRoster(kind: 'object' | 'upgrade', id: string): boolean;
  /** Milestone 6b (WP-D, additive): why `player` cannot buy `science` now (`canPurchaseScience`: `alreadyOwned`, `prerequisites`, `notBuildable`, `noPurchasePoints`), or null. The AI's skill sets and the promotion panel use it. */
  canPurchaseScience(player: PlayerIndex, science: string): CommandRejectReason | null;
}

/**
 * What a controller sees of the world: facts, no levers. Every change it wants goes through `ControllerCtx.issue` as a command.
 * There is deliberately no logic rng here: a controller draws from `ControllerCtx.rng`, its own stream.
 */
/** The mission as the rest of the world reads it (`World.mission()`, `UiState.mission`): each objective's state and how the mission ended. */
export interface MissionView {
  readonly id: string;
  /** `tally`: how far a counted objective is (`MissionObjective.tally`). */
  readonly objectives: readonly { readonly id: string; readonly state: ObjectiveState; readonly tally?: { readonly done: number; readonly need: number } }[];
  /** null while it plays. */
  readonly ended: 'win' | 'lose' | null;
  /** The mission's started timers and the tick each ends. Absent when the mission declares no timers. */
  readonly timers?: readonly { readonly id: string; readonly end: number }[];
}

/** The mission's own changing state (`World.missionState`): objective states, each team's recorded members, and how it ended. Plain data, so a checkpoint saves it as it is. */
export interface MissionWorldState {
  /** Every objective of the compiled mission, in its order. */
  objectives: { id: string; state: ObjectiveState }[];
  /** Every team of the compiled mission (start groups first, then spawned teams), with the ids of the units made for it. */
  teams: { id: string; members: ObjectId[] }[];
  /** null while the mission plays. */
  ended: 'win' | 'lose' | null;
  /** Started timers and the tick each ends. Absent when the mission declares no timers; hashed (behind a tag) only when present. */
  timers?: { id: string; end: number }[];
}

/** What a mission director is handed each step (step 0, before the controllers). */
export interface MissionDirectorCtx {
  readonly tick: number;
  /** The world as it was at the start of the tick, read-only. */
  readonly world: ReadonlyWorldView;
  /** The director's own stream (`createRng(seed ^ DIRECTOR_SALT)`), part of the director's hash. Not the logic stream. */
  readonly rng: Rng;
  /** Queues a command now, source 'ai', applied first in step 1 in issue order. The only way a director changes the world. */
  issue(command: Command): void;
  /** Emits a `mission*` event; any other type throws. */
  emit(event: SimEventInput): void;
}

/** The mission director (not a `Controller`: it acts for every player). One per world, in its own kernel slot that runs first in step 0. */
export interface MissionDirector {
  step(ctx: MissionDirectorCtx): void;
  /** Folded into `World.controllersHash()` behind a tag, only when a director exists. */
  writeHash(h: HashWriter): void;
}

export interface ReadonlyWorldView {
  /** Campaign: the mission view, or null when the world has no mission. Optional: stand-in views may leave it out. */
  mission?(): MissionView | null;
  /** Campaign: the object ids the mission recorded for a team (placed at the start or spawned), empty before the team exists. Optional: stand-in views may leave it out. */
  teamMembers?(team: string): readonly ObjectId[];
  /** The template a packed object unpacks into (a Caravan made from a Hideout: `u2050.Hideout`), or null. Optional: stand-in views may leave it out. */
  packedAs?(id: ObjectId): string | null;
  readonly tick: number;
  readonly seed: number;
  readonly content: SimContent;
  readonly map: MapSource;
  readonly gameData: GameData;
  /** `World.noRushTicks`: the AI players' no-rush window, or null. */
  readonly noRushTicks: number | null;
  readonly players: readonly DeepReadonly<PlayerState>[];
  get(id: ObjectId): ObjectView | undefined;
  /** Live objects in ascending id. */
  objects(): readonly ObjectView[];
  /** The objects of `objects()` that `owner` owns, in ascending id (`World.objectsOf`). A derived, live list: do not keep one across a create, a destroy or an owner change. */
  objectsOf(owner: PlayerIndex): readonly ObjectView[];
  relationship(a: PlayerIndex, b: PlayerIndex): Relationship;
  readonly vision: Pick<VisionService, 'cellsX' | 'cellsY' | 'cellSize' | 'cell' | 'isVisible' | 'everSeen'> & { sightOf(player: PlayerIndex, obj: ObjectView): ObjectSight };
  readonly victory: Pick<VictoryService, 'isDefeated' | 'winners' | 'domination'>;
  /** The win condition of the match (`World.victoryMode`). */
  readonly victoryMode: VictoryMode;
  readonly queries: WorldQueries;
  /** Milestone 6b (WP-D, additive): a named map object (`World.named`); the scripts' `NAMED_NOT_DESTROYED` and `TEAM_ENTER_NAMED` read it. */
  named(name: string): ObjectView | undefined;
  /** Milestone 6b (WP-D, additive): the read half of the power service (a controller fires powers by command, never through a slot). */
  readonly powers: Pick<PowerService, 'modulesOf' | 'mostReady' | 'sharedReadyTick' | 'viewOf' | 'publicTimers'>;
}

export interface ControllerCtx {
  readonly tick: number;
  readonly world: ReadonlyWorldView;
  /**
   * The controller's own deterministic stream, seeded from the world seed and the player index; its state is part of `controllersHash()`.
   * It is not the logic stream: a draw from the logic stream by a controller would change the world hash, and a replay with the controllers off
   * would then diverge (decision M6-D1).
   */
  readonly rng: Rng;
  /**
   * GLA milestone (additive, WP-C): the events of the previous step, in emission order (what `StepResult.events` handed out), so a controller can answer "did that power fire" for the
   * scripts' `PLAYER_TRIGGERED_SPECIAL_POWER` and `PLAYER_COMPLETED_SPECIAL_POWER`. Empty on the first tick; absent in a hand-built context. Read-only facts: no lever.
   */
  readonly events?: readonly SimEvent[];
  /** Stamps the command for this tick (applied first in step 1, before human commands) and logs it with source `ai`. Throws for a command of another player. */
  issue(command: Command): void;
  /** Emits an `ai*` event for this tick. */
  emit(event: AiEventInput): void;
}

/** The computer player of one skirmish slot. Runs in tick step 0. */
export interface Controller {
  readonly player: PlayerIndex;
  /** May call `ctx.issue` and `ctx.emit`; must not mutate the world. Called once per tick, in ascending player order. */
  update(ctx: ControllerCtx): void;
  /** All controller state, in a fixed order (hashed separately from the world). */
  writeHash(h: HashWriter): void;
}

/** What a scenario or the skirmish setup passes to build a computer player's controller (`EngineParts.controllers`); null leaves the player without one. */
export interface AiPlayerConfig {
  difficulty: Difficulty;
  /** Attack teams are built at this percentage of their listed size (for example 70). Absent: full size. */
  teamSizePct?: number;
  /** Balance harness (docs/plans/2050-ai-roster.md RU7): play the hand-written plan alone. The plan's `doctrine` block, if it carries one, is dropped. Absent: the plan as compiled. */
  classic?: boolean;
  /** Balance harness: switch exactly these doctrine features on for this player, whatever the compiled plan says. Ignored with `classic`. Absent: the plan as compiled. */
  doctrine?: readonly DoctrineFeature[];
}
export type ControllerFactory = (player: PlayerIndex, config: AiPlayerConfig, world: World) => Controller | null;

export interface SimConfig {
  /** Campaign: the compiled mission (`compileMission`). Absent: no director, and the game hashes as before. */
  mission?: CompiledMission;
  seed: number;
  content: SimContent;
  map: MapSource;
  players: readonly PlayerSetup[];
  /** Component factories to register (the world builds components from the template in ruleset order). */
  factories?: readonly ComponentFactory[];
  /** Subsystem implementations; omit those not needed. */
  services?: Partial<Services>;
  /** Accept `debug.*` commands. */
  debugCommands?: boolean;
  /** Milestone 6, tests: hand controllers a view behind a proxy that throws on writes (the purity test, plan 11). */
  guardControllers?: boolean;
  /** Milestone 7: live content. Absent, `overlay.apply` is refused `overlaysDisabled` and the hash carries no content bytes. */
  live?: LiveConfig;
  /**
   * Game setup, "Build queue size": one limit for every producer's queue, replacing each `MaxQueueEntries` (docs/components/production.md). A positive integer; absent is
   * the ruleset's own limits (stock 9) and the hash carries no byte for it, so only a game that sets it hashes differently.
   */
  queueLimit?: number;
  /**
   * Game setup, "No rush": the first this many ticks of game time the skirmish AI players do not attack (`aiplayer/noRush.ts`; docs/components/skirmish-ai.md). A positive integer; absent is
   * no window and the hash carries no byte for it, so only a game that sets it hashes differently. Human players are not restricted.
   */
  noRushTicks?: number;
  /**
   * Game setup, "Limit Superweapons" (Zero Hour's `GameInfo` superweapon restriction, EA `Player::canBuildMoreOfType`): how many superweapons (templates with `maxSimultaneousBySuperweaponRule`,
   * pooled under one link key) a player may hold or have queued at once. 0 or absent is no limit, and the hash carries no byte for it, so only a game that sets it hashes differently.
   */
  superweaponRestriction?: number;
  /**
   * Game setup, "Superweapons: None": no player, human or computer, may build a superweapon (a template with `maxSimultaneousBySuperweaponRule`): `canBuildMoreOfType` refuses it with `maxSimultaneous`
   * whatever the restriction. Only `true` has an effect; `false` or absent is as before, and the hash carries no byte for it, so only a game that sets it hashes differently.
   */
  noSuperweapons?: boolean;
  /**
   * Ways to win (docs/plans/ways-to-win.md): how the game is won. Absent is 'annihilation' (the last alliance standing). The hash carries no byte for 'annihilation', so a
   * game that does not set a mode hashes as before.
   */
  victoryMode?: VictoryMode;
}

/** Options of `World.create` (all optional). */
export interface CreateOptions {
  /** Create the object under construction at 0 %: status `underConstruction`, health 1 is the builder's job, no energy, no upgrade modules. */
  underConstruction?: boolean;
  producer?: ObjectId | null;
  /** Milestone 6b: the object's name (a map placement's, a scenario object's); `World.named` finds it. */
  name?: string;
  /** A uniform multiplier on the object's geometry (radii and height), applied before any component is built, so the footprint, the spatial index and every reader of `obj.geometry` see the scaled size. Absent or 1: the template's own. */
  scale?: number;
}

export interface StepOptions {
  /** Compute the state hash after the tick. */
  hash?: boolean;
}

export interface StepResult {
  /** The tick that just ran. */
  tick: number;
  /** Events since the previous step (including those from setup before the first step), in emission order. */
  events: readonly SimEvent[];
  /** FNV-1a 32 state hash after the tick, when requested. */
  hash: number | null;
}

export interface World {
  /** Campaign: installs the mission director (`createMissionDirector(world)`); it runs first in step 0. Optional until the kernel has it. */
  setDirector?(director: MissionDirector | null): void;
  /** Campaign: the mission view, or null without a mission. */
  mission?(): MissionView | null;
  /** Campaign: the compiled mission this world was made with (`SimConfig.mission`), or absent. WU A addition to the WU0 contract: the director and the handlers read the mission through it. */
  readonly missionSpec?: CompiledMission;
  /** Campaign: the mission's changing state, or absent without a mission. Written by the `mission.*` handlers and `placeMission` only; the kernel keeps it as `ws.mission` and hashes and saves it. WU A addition to the WU0 contract. */
  readonly missionState?: MissionWorldState;
  /** Current tick: 0 before the first `step`. */
  readonly tick: number;
  readonly seed: number;
  readonly content: SimContent;
  readonly map: MapSource;
  readonly gameData: GameData;
  /** The logic stream. Presentation uses its own `client` stream (owned by the app). */
  readonly rng: Rng;
  readonly registry: ComponentRegistry;
  readonly services: Services;
  /** Indexed by `PlayerIndex`; player 0 is neutral and always exists. */
  readonly players: readonly PlayerState[];
  // Milestone 6
  readonly vision: VisionService;
  readonly victory: VictoryService;
  /** Milestone 7: the live-content configuration the world was created with, or null (then `overlay.apply` is refused `overlaysDisabled`). */
  readonly live: LiveConfig | null;
  /** The game-wide queue limit the world was created with (`SimConfig.queueLimit`), or null for each producer's own `MaxQueueEntries`. */
  readonly queueLimit: number | null;
  /** The no-rush window the world was created with (`SimConfig.noRushTicks`): AI players do not attack before this tick. Null for none. */
  readonly noRushTicks: number | null;
  /** The superweapon restriction the world was created with (`SimConfig.superweaponRestriction`): the most superweapons a player may hold at once; null or 0 is no limit. */
  readonly superweaponRestriction: number | null;
  /** The world was created with `SimConfig.noSuperweapons`: no player may build a superweapon. */
  readonly noSuperweapons: boolean;
  /** The win condition the world was created with (`SimConfig.victoryMode`; 'annihilation' when absent). */
  readonly victoryMode: VictoryMode;
  /** Milestone 6b: the special-power kernel (timers, the shared-synced tables, the science wake-up). */
  readonly powers: PowerService;
  /** Milestone 7: the content provenance. Before any `overlay.apply`: `{ startContentHash: content.contentHash, stackHash: null, liveDiffHash: null, applies: 0 }`. */
  contentState(): ContentState;
  /** Registers the controller of a computer player (one per player). Controllers run in step 0 in ascending player order. */
  addController(controller: Controller): void;
  /**
   * Removes the controller of `player` (the "start in progress" handover: an AI played the person's side up to a tick, then the person takes it). The player's state is left as it is; the
   * caller makes it a human one. Returns whether there was a controller. Controllers hash without it from then on.
   */
  removeController(player: PlayerIndex): boolean;
  /** FNV-1a 32 over every controller's state and its private rng, in player order. Separate from `hash()` (decision M6-D1). */
  controllersHash(): number;

  /**
   * Builds components in ruleset order, runs `onCreate`, buckets, emits `objectCreated`. Throws on an unknown template or player.
   * A finished object (the default) joins its owner's energy and runs `updateUpgradeModules`; `onBuildComplete` is a separate
   * step (`buildComplete`) the caller takes: the scenario runner, map and skirmish setup, production and the OCL runtime.
   */
  create(templateId: string, owner: PlayerIndex, pos: Vec3, yaw: number, opts?: CreateOptions): SimObject;
  get(id: ObjectId): SimObject | undefined;
  /** Live objects in ascending id (destroyed-but-not-yet-removed objects included until the end of the tick). */
  objects(): readonly SimObject[];
  /**
   * The objects `objects()` holds that `owner` owns, that were made from template `id`, or that carry a component of `componentType`: each in ascending id, the same members `objects()` would give
   * a filter on that. Derived (never hashed or saved), right after create, removal, `changeOwner` and a load. A live list: do not keep one across a call that creates, destroys or hands over an object.
   */
  objectsOf(owner: PlayerIndex): readonly SimObject[];
  objectsOfTemplate(id: string): readonly SimObject[];
  objectsWith(componentType: string): readonly SimObject[];
  /** Marks the object `destroyed` and queues its removal at the end of the tick (step 5). Idempotent. */
  destroy(id: ObjectId): void;
  /**
   * Milestone 6b: the live object with this name, or undefined. EA keeps the FIRST object created under a name (`ScriptEngine::addObjectToCache` ignores a later one) and gives
   * the name to a later object only once the first is dead (the "reassigning dead object's name" path), so this is the lowest-id live object with the name. A name is looked up
   * exactly (case and spaces as written).
   */
  named(name: string): SimObject | undefined;
  /** Milestone 6b: EA `transferObjectName`: `to` takes over `from`'s name (`from` loses it). A no-op when `from` has none. */
  transferName(from: SimObject, to: SimObject): void;
  /**
   * Milestone 6b (docs/components/owner-change.md): the owner change of EA `Object::setTeam` / `defect` / `onCapture`, real from phase 0. In order: a `defect` first cancels and refunds the
   * object's production; its power and radar contributions and its destroyed-brown-out flag leave the old owner; `owner` switches; the contributions join the new owner (a brown-out
   * of the new owner disables a `powered` object); every component's `onOwnerChanged`; the AI is told to go idle (`onCapture`); the vision pass moves the looks at its next step; the
   * `ownerChanged` event. A no-op for an unknown player, the same owner, or a destroyed object. Returns whether the owner changed.
   */
  changeOwner(obj: SimObject, player: PlayerIndex, reason: OwnerChangeReason): boolean;
  /** Delegates to the victim's body (`attemptDamage`); no-op without one. */
  damage(victim: ObjectId, info: DamageInfo): void;
  /** Death sequence (plan 5.7): status and condition `dying`, `onDie` on every component in module order, `objectDied` event. Idempotent. */
  kill(victim: ObjectId, info: DeathInfo): void;
  /** Calls `onDamage` / `onDamageState` / `onVeterancy` on every component of the object in module order. */
  notifyDamage(obj: SimObject, info: DamageInfo): void;
  notifyDamageState(obj: SimObject, from: DamageState, to: DamageState): void;
  notifyVeterancy(obj: SimObject, level: VeterancyLevel): void;
  /** Wakes a sleeping component so it runs on the next tick. */
  wake(obj: SimObject, component: Component): void;
  /** Wakes the component `ticks` (>= 1) from now, unless it is due sooner. `wake` stays "next tick". */
  wakeIn(obj: SimObject, component: Component, ticks: number): void;
  /** Sets or clears one disabled type. On the object's overall edge: `onDisabledEdge` on every component, and a producer's power is re-counted. */
  setDisabled(obj: SimObject, type: DisabledType, on: boolean): void;
  /** EA `Object::updateUpgradeModules`: runs every upgrade module the object's mask (player upgrades + object upgrades) now satisfies. Not while under construction. */
  updateUpgradeModules(obj: SimObject): void;
  /** Adds an object upgrade, then `updateUpgradeModules`. */
  giveObjectUpgrade(obj: SimObject, upgrade: string): void;
  /** Removes an object upgrade and resets the modules it triggered. */
  removeObjectUpgrade(obj: SimObject, upgrade: string): void;
  /** The shared end of a dozer build and an instant placement (plan 3.4 row 2): percent -1, status and conditions cleared, power counted, `onBuildComplete`, `updateUpgradeModules`, `constructionCompleted`. */
  completeConstruction(obj: SimObject, builder: SimObject | null): void;
  /** Runs the create modules' `onBuildComplete` once for the object (idempotent). `replacement` (2050 pack and unpack, FI-6c-13a): the object replaces a built one rather than being built, so its one-shot `spawn` (the free starting units) does not run again. */
  buildComplete(obj: SimObject, replacement?: boolean): void;
  /** Registers the behaviour `AiSlot.dock` / `enter` / ... run for a kind (`dock`, `enter`, `dozer`, ...). Later registrations replace earlier ones. */
  registerAiBehaviour(kind: string, factory: AiBehaviourFactory): void;
  aiBehaviour(kind: string): AiBehaviourFactory | undefined;
  relationship(a: PlayerIndex, b: PlayerIndex): Relationship;
  emit(event: SimEventInput): void;
  /** Stamps the command for the next tick, as issued by `source` (default `player`). Controller commands are issued through `ControllerCtx.issue` instead. */
  /** `silent`: run the command but keep it out of the command log (a unit's own AI issuing it; see `CommandQueue.push`). */
  enqueue(command: Command, source?: CommandSource, silent?: boolean): void;
  registerCommandHandler(type: CommandType, handler: CommandHandler): void;
  /** Every applied command so far, in application order. */
  commandLog(): readonly LoggedCommand[];
  /** Advances one tick in scheduler order (plan 5.3). */
  step(opts?: StepOptions): StepResult;
  /** FNV-1a 32 state hash of the current state (plan 5.5). */
  hash(): number;
  // Save/load stage 2 (docs/plans/save-load.md section 10)
  /**
   * The per-world state of a module that is not a component or a service (what a module-level `WeakMap<World, ...>` used to hold): `init` makes it on first use,
   * later calls return the same value. It is part of every checkpoint, so it must be plain data, ids, registered class instances or references to the world's objects.
   */
  persistent<T>(key: string, init: () => T): T;
  /** A full-state checkpoint between two ticks (persist/checkpoint.ts). */
  checkpoint(options?: import('./persist/checkpoint').CheckpointOptions): import('./persist/checkpoint').WorldCheckpoint;
  /**
   * Writes a checkpoint into this world, which must be fresh (tick 0) from the same setup as the saved one. Throws `CheckpointRefused` (then the world is unusable
   * and the caller replays instead): a different format or shape, or hashes that differ after the restore.
   */
  restore(checkpoint: import('./persist/checkpoint').WorldCheckpoint, options?: import('./persist/checkpoint').RestoreOptions): void;
}
