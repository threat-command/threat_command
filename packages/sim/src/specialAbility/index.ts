// Owner: WP-C (Milestone 6b). `specialAbility` (EA `SpecialAbilityUpdate`, SpecialAbilityUpdate.cpp:106-2078) and `stickyBomb` (EA `StickyBombUpdate`). Spec: docs/components/special-ability.md.
// One update module serves one special power (a Black Lotus carries three). `power.ability` (WP-A) hands the intent to it through the object's `specialPowerUpdate` slot; the module
// then runs EA's steps: approach, face, unpack, prepare, trigger, pack, finish. The mode (capture, hack, charges ...) is the `power` token of the special-power template.
// Deviations from EA are listed in the spec: the unit turns to face its target at its locomotor's turn rate (`Locomotion.faceTowards`, EA `AIFaceState`), the variation factor draws no random number (the descriptor has no such field and EA's
// stock value is 0), laser objects and particle systems are skin. GLA modes (milestone GLA, WP-C): `disguiseAsVehicle` hands the target to the stealth module (`disguiseAsObject`) and
// `boobyTrap` marks the target (`boobyTrapped`, `specialAbility/boobyTrap.ts`); the abilities that touch a target run `checkAndDetonateBoobyTrap` first (SpecialAbilityUpdate.cpp:1022 the start of
// an infantry capture, 1337 placing TNT / timed charges / a booby trap, 1437 the capture itself, 1534 remote charges): a trapped building blows up in the face of whoever approaches it.

import type { SpecialAbilityConfig } from '@threat-command/packs/sim';
import { SLEEP_FOREVER } from '../contracts';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, DamageInfo, HashWriter, ObjectId, PowerSlot, PowerTarget, SimObject, Sleep, UpdateContext, Vec2, Vec3, World } from '../contracts';
import { bodyOf, experienceOf, moduleKey, weaponsOf } from '../combat/slots';
import { circleDistance2d } from '../combat/geom';
import { killObject } from '../combat/lifetime';
import { disableUntil } from '../combat/timedDisable';
import { is2050 } from '../combat/threat';
import { hasStatus, setStatus } from '../core/status';
import { boundingCircleRadius } from '../spatial/geometry';
import { addSpecialPowerUpdate, specialPowerUpdatesOf } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { parkAi, idleAi, effectivelyDead, liveObject } from './busy';
import { atan2, cos, hypot, sin } from '../math/dmath';
import { normalizeAngle } from '../math/angles';
import { stealthOf } from '../vision/stealth';
import { checkAndDetonateBoobyTrap } from './boobyTrap';
import { chargeRiderOf } from './chargeRider';
import { captureStandGoal, standPointReachable } from './captureApproach';
import { objectiveConfigOf } from '../objectives';
import { noteHostileAct } from '../combat/wreckGuise';
import { persistClasses } from '../persist/registry';

/** The config after `convertUnits`: every `*Ms` field is `*Ticks`. */
export type SpecialAbilityRuntimeConfig = Omit<SpecialAbilityConfig,
  'preparationTimeMs' | 'unpackTimeMs' | 'packTimeMs' | 'persistentPrepTimeMs' | 'preTriggerUnstealthTimeMs' | 'effectDurationMs'> & {
  preparationTimeTicks: number; unpackTimeTicks: number; packTimeTicks: number; persistentPrepTimeTicks: number; preTriggerUnstealthTimeTicks: number; effectDurationTicks: number;
};

/** EA `AIFaceState` REL_THRESH (about 2 degrees): the unit counts as facing its target within this angle. */
export const FACE_THRESHOLD = 0.035;
/** Ticks after which a unit that is still turning goes on anyway. */
const FACE_TIMEOUT_TICKS = 90;
/** EA `SPECIAL_ABILITY_HUGE_DISTANCE`: an abort range this large means "no abort range". */
export const HUGE_DISTANCE = 10000000;
/** A start range of 0 means "touch the target"; our footprints never overlap exactly, so touching is within this boundary distance. */
export const TOUCH_DISTANCE = 2;
/** One pathfinding cell: how close to a range edge a unit that has stopped walking counts as being in range. */
export const CELL_SLOP = 10;
/**
 * A 2050 infantry capture whose walk ends out of range gives up once it has made no headway for this long,
 * moving no farther than `STUCK_PROGRESS` from where the watch began (the 2050 dock's jam window: 3 s, 6 units,
 * `ai/dock/index.ts`). A healthy walk resets it as it moves, and one re-path is not a give-up.
 */
const STUCK_WATCH_TICKS = 90;
const STUCK_PROGRESS = 6;

// EA `PackingState`.
const NONE = 0;
const PACKING = 1;
const UNPACKING = 2;
const PACKED = 3;
const UNPACKED = 4;

/** The EA special-power types this module has behaviour for, by the importer's `power` token. */
const MODE_CAPTURE = ['infantryCaptureBuilding', 'blackLotusCaptureBuilding'] as const;
const EXCLUSIVE_MODES = ['blackLotusDisableVehicleHack', 'blackLotusStealCashHack', 'blackLotusCaptureBuilding', 'remoteCharges', 'timedCharges', 'infantryCaptureBuilding', 'boobyTrap'] as const;

/** The sticky bomb of an object, or undefined. */
export function stickyBombOf(o: SimObject): StickyBomb | undefined {
  return o.components.find((c): c is StickyBomb => c.type === 'stickyBomb');
}

class SpecialAbility implements Component, SpecialPowerUpdate {
  readonly type = 'specialAbility';
  readonly mode: string;
  active = false;
  private prepTicks = 0;
  private animTicks = 0;
  private targetId: ObjectId = 0;
  private targetPos: Vec3 | null = null;
  private noTargetCommand = false;
  private packState = NONE;
  private facingInitiated = false;
  private facingComplete = false;
  /** A unit that cannot reach the heading (no turn rate) goes on after this tick, so an ability never stalls on facing. */
  private facingDeadline = 0;
  private withinRange = false;
  /** Whether a move toward the target was ordered (EA reads `ai->isIdle()` instead; our parked AI is never idle). */
  private approaching = false;
  /**
   * A 2050 infantry capture out of range: where the walk last made headway and since when. Armed when the walk
   * comes to rest out of range and cleared with the ability. Hashed only while armed, so every other ability
   * and every healthy capture keeps its old hash.
   */
  private watchArmed = false;
  private watchX = 0;
  private watchY = 0;
  private watchSince = 0;
  /**
   * How this activation's walk stands, decided once at the first approach: `none` before it, `radial` when the stock
   * point is usable (the old walk, re-aimed as before), `oneShot` when `captureStandGoal` chose a point around a 2050
   * objective. A one-shot point is walked to once and never re-aimed: the objective does not move, and re-aiming round
   * it is what held a capturer at a bay corner for ever. Only `oneShot` is written to the hash; `radial` and `none`
   * write nothing, so every other ability and every healthy objective walk keeps its old hash.
   */
  private captureApproach: 'none' | 'radial' | 'oneShot' = 'none';
  private approachGoal: Vec2 = { x: 0, y: 0 };
  private specialObjects: ObjectId[] = [];

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: SpecialAbilityRuntimeConfig, private readonly world: World) {
    this.mode = (cfg.specialPower === null ? undefined : world.content.specialPowers.get(cfg.specialPower)?.power) ?? '';
  }

  // ---- the SpecialPowerUpdate interface (what `power.ability` calls) ----
  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /**
   * 2050: the Breaker's Thermite Charge (`tankHunterTntAttack` whose special object rides its target, `chargeRider`) is planted on a ground vehicle only: not a structure, a soldier or an
   * aircraft. Every other mode, Zero Hour's Tank Hunter TNT included (a `stickyBomb` charge, which EA plants on buildings too), takes the target the button's own options allow, as before.
   */
  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    if (this.mode !== 'tankHunterTntAttack' || !this.ridesCharge()) return null;
    const t = target.obj === undefined ? undefined : this.world.get(target.obj);
    const k = t?.template.kinds;
    return t === undefined || k === undefined || !k.includes('vehicle') || k.includes('aircraft') || t.layer === 'air' ? 'invalidTarget' : null;
  }

  /** The special object is a 2050 `chargeRider` (the Breaker's Thermite Charge), not one of Zero Hour's `stickyBomb` charges. */
  private ridesCharge(): boolean {
    const special = this.cfg.specialObject === null ? undefined : this.world.content.template(this.cfg.specialObject);
    return special?.components.some((c) => c.type === 'chargeRider') ?? false;
  }

  /** EA `initiateIntentToDoSpecialPower`. */
  initiate(_power: string, target: PowerTarget): boolean {
    const obj = this.obj;
    const ai = obj.slots.ai;
    if (ai === undefined) return false; // "Clear any old AI before starting this special ability"
    const cfg = this.cfg;
    const targetObj = target.obj === undefined ? undefined : this.world.get(target.obj);
    this.validateSpecialObjects();
    // The availability rules of `canDoSpecialPowerAtObject`: no second charge on one target, no more charges than the unit may place.
    if (targetObj !== undefined && cfg.specialObject !== null && (this.mode === 'remoteCharges' || this.mode === 'timedCharges' || this.mode === 'tankHunterTntAttack')) {
      if (cfg.uniqueSpecialObjectTargets && this.findSpecialObjectWithProducer(targetObj.id) !== undefined) return false;
      if (cfg.specialObjectsPersistent && this.specialObjects.length >= cfg.maxSpecialObjects) return false;
    }
    // ActionManager.cpp:1699: a Bomb Truck copies a ground vehicle only (not an aircraft, a boat or a cliff jumper)
    if (this.mode === 'disguiseAsVehicle') {
      const k = targetObj?.template.kinds;
      if (targetObj === undefined || k === undefined || !k.includes('vehicle') || k.includes('aircraft') || k.includes('boat') || k.includes('cliffJumper') || stealthOf(obj) === undefined) return false;
    }
    this.targetId = targetObj?.id ?? 0;
    this.targetPos = targetObj === undefined && target.pos !== undefined ? { x: target.pos.x, y: target.pos.y, z: 0 } : null;
    this.prepTicks = 0;
    this.animTicks = 0;
    this.packState = PACKED;
    this.facingInitiated = false;
    this.facingComplete = false;
    this.withinRange = false;
    this.approaching = false;
    this.captureApproach = 'none';
    this.watchArmed = false;
    this.watchSince = 0;
    parkAi(obj);
    this.noTargetCommand = targetObj === undefined && this.targetPos === null;
    if (cfg.unpackTimeTicks === 0 || (this.noTargetCommand && cfg.skipPackingWithNoTarget)) this.packState = UNPACKED; // "setting it to unpacked will skip step 2"
    this.active = true;
    // Mutually exclusive abilities of the same unit stop now.
    for (const u of specialPowerUpdatesOf(obj)) {
      if (u !== this && u instanceof SpecialAbility && (EXCLUSIVE_MODES as readonly string[]).includes(u.mode)) u.onExit(false);
    }
    this.world.wake(obj, this);
    return true;
  }

  /** EA `isPowerCurrentlyInUse` without a command button: in range and not idle in a packing state. */
  isPowerCurrentlyInUse(): boolean {
    return this.packState !== NONE && this.withinRange;
  }

  specialObjectCount(): number {
    return this.specialObjects.length;
  }

  // ---- the update (EA update(), :192) ----
  update(ctx: UpdateContext): Sleep {
    const { world } = ctx;
    const obj = this.obj;
    const cfg = this.cfg;
    this.validateSpecialObjects();
    if (effectivelyDead(obj)) {
      this.onExit(true);
      return this.sleepTime();
    }
    if (!this.active) return this.sleepTime();
    const ai = obj.slots.ai;
    if (ai === undefined || ai.lastCommandSource() !== 'ai') {
      // "if( ai->getLastCommandSource() != CMD_FROM_AI )": the player gave another order
      this.onExit(false);
      return this.sleepTime();
    }
    if (obj.slots.locomotion?.state() === 'moving' && this.isPowerCurrentlyInUse() && !this.facingInitiated && (MODE_CAPTURE as readonly string[]).includes(this.mode)) {
      this.onExit(false); // a capture is broken by movement, as by a direct command
      return this.sleepTime();
    }
    if (this.handlePackingProcessing()) return this.sleepTime();

    let abort = false;
    const target = liveObject(world, this.targetId);
    /** A 2050 objective taken by infantry: it never moves, so the approach is aimed once and never re-aimed. */
    const objectiveCapture = this.mode === 'infantryCaptureBuilding' && target !== undefined && objectiveConfigOf(target.template) !== null;
    if (this.targetId !== 0) {
      const raw = world.get(this.targetId);
      if (raw !== undefined && effectivelyDead(raw)) abort = true;
      else if (target !== undefined) abort = this.targetBreaksAbility(target) || abort;
    }
    const slot = this.mySlot();
    if (abort || slot === undefined) {
      idleAi(obj); // EA aiIdle(CMD_FROM_AI), SpecialAbilityUpdate.cpp:335
      this.onExit(false);
      return this.sleepTime();
    }

    if (this.prepTicks !== 0) {
      // PREPARING: "The special ability has fired, now continue to process until it expires"
      let slotReady = true;
      if (this.isPersistent() && cfg.persistenceRequiresRecharge) slotReady = slot.isReady() && slot.readyTick() < world.tick;
      if (slotReady) this.prepTicks--;
      if (this.prepTicks === 0) {
        this.triggerAbilityEffect(slot); // STEP 4 -- TRIGGER (with preparation)
        if (this.isPersistent()) {
          this.resetPreparation();
          if (cfg.persistenceRequiresRecharge) slot.startRecharge();
        } else {
          this.endPreparation();
          if (this.needToPack()) this.startPacking(); // STEP 5
          else this.finishAbility(); // STEP 6
        }
      } else if (!this.continuePreparation(slot)) {
        this.endPreparation();
        if (this.needToPack()) this.startPacking();
        else this.finishAbility();
      }
    } else if (this.isWithinStartAbilityRange(this.movementEnded())) {
      this.withinRange = true;
      if (!this.isFacing() && this.needToFace()) {
        this.startFacing();
        return this.sleepTime();
      }
      if (this.needToUnpack()) {
        this.startUnpacking(); // STEP 2
        return this.sleepTime();
      }
      if (this.packState === UNPACKED) {
        this.startPreparation(slot); // STEP 3
        if (this.prepTicks === 0 && this.active) {
          this.triggerAbilityEffect(slot); // STEP 4 -- TRIGGER (skipping preparation)
          if (this.isPersistent() && cfg.persistenceRequiresRecharge) {
            this.resetPreparation();
            slot.startRecharge();
            return this.sleepTime();
          }
          this.endPreparation();
          if (this.needToPack()) this.startPacking();
          else this.finishAbility();
        }
      }
    } else if (!this.approaching) {
      this.approachTarget(); // STEP 1 -- APPROACH
    } else if (this.approachGivesUp()) {
      // A 2050 infantry capture that cannot reach its target lets go instead of re-pathing for ever.
      idleAi(obj);
      this.onExit(false);
    } else if (objectiveCapture && this.captureApproach === 'oneShot') {
      // A stand point chosen around the structure is walked to once: the objective does not move, so there is nothing
      // to re-aim at, and when the walk has ended and the unit is still out of range, let go instead of pushing at
      // the target for ever.
      if (ai.isIdle()) {
        idleAi(obj);
        this.onExit(false);
      }
    } else if (this.approachStalled(ai.isIdle())) {
      this.approachTarget();
    } else {
      this.followMovingTarget();
    }
    return this.sleepTime();
  }

  private sleepTime(): Sleep {
    return this.active || this.cfg.alwaysValidateSpecialObjects ? 1 : SLEEP_FOREVER;
  }

  /** Whether the approach came to an end without getting in range (EA: the AI is idle again). */
  private approachStalled(idle: boolean): boolean {
    return idle;
  }

  /**
   * A 2050 infantry capture that has come to rest out of range gives up after `STUCK_WATCH_TICKS` with no headway
   * (no more than `STUCK_PROGRESS` from where the watch began), so an approach blocked at the start or obstructed
   * after it was accepted ends by itself instead of re-pathing for ever. A walk that keeps moving restarts the
   * watch, so one re-path is not a give-up; Zero Hour captures and every other mode are untouched.
   */
  private approachGivesUp(): boolean {
    if (this.mode !== 'infantryCaptureBuilding' || !is2050(this.obj)) return false;
    const p = this.obj.pos;
    if (!this.watchArmed) {
      if (!this.movementEnded()) return false;
      const t = liveObject(this.world, this.targetId);
      if (t === undefined) return false;
      // A stop that can still walk to its stand point is the ordinary re-path, not a blocked approach: only a
      // stop whose point no static route reaches opens the watch. The static test includes the unit's own stand
      // cell (a wreck or rubble under it fails the real path request at the start), and a walk the locomotor
      // itself reports unreachable opens the watch too. (A one-shot point is the one it was given.)
      const goal = this.captureApproach === 'oneShot' ? this.approachGoal : this.goalFor(t);
      const walkUnreachable = this.obj.slots.locomotion?.state() === 'unreachable';
      if (!walkUnreachable && standPointReachable(this.world, this.obj, goal)) return false;
      this.watchArmed = true;
      this.watchX = p.x;
      this.watchY = p.y;
      this.watchSince = this.world.tick;
      return false;
    }
    const dx = p.x - this.watchX;
    const dy = p.y - this.watchY;
    if (dx * dx + dy * dy > STUCK_PROGRESS * STUCK_PROGRESS) {
      // Headway: the walk is healthy again, so the watch is no state at all until it next comes to rest.
      this.watchArmed = false;
      this.watchSince = 0;
      return false;
    }
    return this.world.tick - this.watchSince >= STUCK_WATCH_TICKS;
  }

  /** The per-target abort rules of update() (:264-327). */
  private targetBreaksAbility(target: SimObject): boolean {
    const hidden = hasStatus(target.status, 'stealthed') && !hasStatus(target.status, 'detected');
    switch (this.mode) {
      case 'infantryCaptureBuilding':
      case 'blackLotusCaptureBuilding':
      case 'hackerDisableBuilding':
        if (this.world.relationship(this.obj.owner, target.owner) === 'allies' && target.owner !== 0) return true; // "captured by a colleague"
        return hidden && this.prepTicks === 0;
      case 'blackLotusStealCashHack':
      case 'boobyTrap':
        return hidden && this.prepTicks === 0;
      case 'remoteCharges':
      case 'timedCharges':
        return !this.needToUnpack() && hidden && this.prepTicks === 0;
      case 'missileDefenderLaserGuidedMissiles':
        if (target.template.kinds.includes('structure')) return true;
        return hidden;
      case 'blackLotusDisableVehicleHack':
        return hidden;
      default:
        return false;
    }
  }

  // ---- steps ----
  private isWithinStartAbilityRange(movementEnded: boolean): boolean {
    if (this.withinRange) return true; // "Only get within range once."
    const d = this.distanceToTarget();
    if (d === null) return true; // "No position, so this step is useless"
    const range = this.cfg.startAbilityRange;
    // Our pathfinder snaps a goal to its 10-unit cell, so a unit that has come to rest within one cell of the range has got as close as it can (EA walks it up to the object itself).
    const slop = movementEnded ? CELL_SLOP : 0;
    if (range === 0) return d <= TOUCH_DISTANCE + slop; // contact class: the unit must be touching its target
    return d <= range + slop;
  }

  /** The walk toward the target has come to rest (arrived, or as near as the pathfinder will take it). */
  private movementEnded(): boolean {
    if (!this.approaching) return false;
    const s = this.obj.slots.locomotion?.state();
    return s === 'arrived' || s === 'unreachable' || s === 'idle';
  }

  private isWithinAbortRange(): boolean {
    const d = this.distanceToTarget();
    if (d === null) return true;
    return d <= Math.max(this.cfg.abilityAbortRange, this.cfg.startAbilityRange === 0 ? TOUCH_DISTANCE : 0);
  }

  /** Boundary distance (bounding circles) to the target object or position; null when there is none. */
  private distanceToTarget(): number | null {
    const t = this.world.get(this.targetId);
    if (t !== undefined) return circleDistance2d(this.obj, t);
    if (this.targetPos !== null) {
      const dx = this.targetPos.x - this.obj.pos.x;
      const dy = this.targetPos.y - this.obj.pos.y;
      return Math.max(0, Math.sqrt(dx * dx + dy * dy) - boundingCircleRadius(this.obj.geometry));
    }
    return null;
  }

  /** The point to walk to: just inside the start range of the target, on the side we come from. */
  private goalFor(t: SimObject): Vec2 {
    const me = this.obj;
    const dx = me.pos.x - t.pos.x;
    const dy = me.pos.y - t.pos.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const reach = boundingCircleRadius(t.geometry) + boundingCircleRadius(me.geometry) + (this.cfg.startAbilityRange === 0 ? 0 : this.cfg.startAbilityRange * 0.5);
    return { x: t.pos.x + (dx / len) * reach, y: t.pos.y + (dy / len) * reach };
  }

  private approachTarget(): boolean {
    const ai = this.obj.slots.ai;
    if (ai === undefined) return false;
    const t = liveObject(this.world, this.targetId);
    if (t !== undefined) {
      const radial = this.goalFor(t);
      // The stand point of a 2050 objective is chosen once, at the first walk; a later re-aim (the old idle retry)
      // keeps the stock point, so a healthy objective capture walks exactly as it always did.
      if (this.mode === 'infantryCaptureBuilding' && objectiveConfigOf(t.template) !== null && this.captureApproach === 'none') {
        // A 2050 objective: stand on ground the unit can use and reach, or let go now. A missing stand point means
        // the walk cannot end in range, so retrying the stock radial point would only push at the target for ever.
        const stand = captureStandGoal(this.world, this.obj, t, this.cfg.startAbilityRange, CELL_SLOP, radial);
        if (stand === null) {
          idleAi(this.obj);
          this.onExit(false);
          return false;
        }
        this.captureApproach = stand === radial ? 'radial' : 'oneShot';
        this.approachGoal = stand;
      } else {
        this.approachGoal = radial;
      }
      ai.followPath([this.approachGoal], 'ai');
      this.approaching = true;
      return true;
    }
    if (this.targetPos !== null) {
      this.approachGoal = { x: this.targetPos.x, y: this.targetPos.y };
      ai.followPath([this.approachGoal], 'ai');
      this.approaching = true;
      return true;
    }
    return false;
  }

  /** A target that walked away: the walk is re-aimed every 15 ticks (EA `aiMoveToObject` tracks it). */
  private followMovingTarget(): void {
    const t = liveObject(this.world, this.targetId);
    if (t === undefined || this.world.tick % 15 !== 0) return;
    const goal = this.goalFor(t);
    if (Math.abs(goal.x - this.approachGoal.x) + Math.abs(goal.y - this.approachGoal.y) < 10) return;
    this.approachGoal = goal;
    this.obj.slots.ai?.followPath([goal], 'ai');
  }

  /** Stops walking and waits (EA `aiBusy`). */
  private stand(): void {
    parkAi(this.obj);
  }

  /** EA `startFacing`: stand still and turn toward the target (`aiFaceObject` / `aiFacePosition`) at the locomotor's turn rate. */
  private startFacing(): void {
    this.stand();
    this.facingInitiated = true;
    const p = this.facePoint();
    const loco = this.obj.slots.locomotion;
    if (p === null) {
      this.facingComplete = true; // nothing to face
    } else if (loco === undefined) {
      this.obj.yaw = atan2(p.y - this.obj.pos.y, p.x - this.obj.pos.x); // nothing can turn the body: it simply faces
      this.facingComplete = true;
    } else {
      this.facingComplete = false;
      this.facingDeadline = this.world.tick + FACE_TIMEOUT_TICKS;
      loco.faceTowards(atan2(p.y - this.obj.pos.y, p.x - this.obj.pos.x));
    }
  }

  private facePoint(): Vec2 | null {
    const t = this.world.get(this.targetId);
    return t !== undefined ? t.pos : this.targetPos;
  }

  /** EA `isFacing`: true while the turn started by `startFacing` is under way; it completes when the heading is within `FACE_THRESHOLD` (EA waits for the AI to go idle, `AIFaceState`). */
  private isFacing(): boolean {
    if (!this.facingInitiated || this.facingComplete) return false;
    const p = this.facePoint();
    if (p === null) {
      this.facingComplete = true;
      return false;
    }
    const bearing = atan2(p.y - this.obj.pos.y, p.x - this.obj.pos.x);
    if (Math.abs(normalizeAngle(bearing - this.obj.yaw)) <= FACE_THRESHOLD || this.world.tick >= this.facingDeadline) {
      this.facingComplete = true;
      return false;
    }
    this.obj.slots.locomotion?.faceTowards(bearing);
    return true;
  }

  private needToFace(): boolean {
    if (this.obj.slots.ai === undefined || !this.cfg.needToFaceTarget) return false;
    return !this.facingInitiated || !this.facingComplete;
  }

  private needToUnpack(): boolean {
    if (this.packState !== PACKED) return false;
    if (this.cfg.skipPackingWithNoTarget && this.noTargetCommand) return false;
    return this.cfg.unpackTimeTicks > 0;
  }

  private needToPack(): boolean {
    if (this.packState !== UNPACKED) return false;
    if (this.cfg.skipPackingWithNoTarget && this.noTargetCommand) return false;
    return this.cfg.packTimeTicks > 0;
  }

  private startUnpacking(): void {
    this.packState = UNPACKING;
    this.animTicks = this.cfg.unpackTimeTicks;
    this.stand();
  }

  private startPacking(): void {
    this.packState = PACKING;
    this.animTicks = this.cfg.packTimeTicks;
    this.stand();
  }

  /** EA `handlePackingProcessing`: counts the animation down; true while packing or unpacking still runs, or when the pack just ended the ability. */
  private handlePackingProcessing(): boolean {
    if (this.animTicks <= 0) return false;
    this.animTicks--;
    if (this.animTicks === 0) {
      if (this.packState === UNPACKING) {
        if (this.cfg.flipOwnerAfterUnpacking) this.obj.yaw += Math.PI; // "FlipObjectAfterUnpacking"
        this.packState = UNPACKED;
      } else if (this.packState === PACKING) {
        this.packState = PACKED;
        this.finishAbility();
        return true;
      }
      return false;
    }
    // "the ability to disable stealth before triggering"
    if (this.cfg.loseStealthOnTrigger && this.animTicks < this.cfg.preTriggerUnstealthTimeTicks) this.markDetected();
    return true;
  }

  private markDetected(): void {
    if (hasStatus(this.obj.status, 'stealthed')) setStatus(this.obj.status, 'detected', true);
  }

  /** EA `startPreparation` (:987). */
  private startPreparation(slot: PowerSlot): void {
    const cfg = this.cfg;
    const world = this.world;
    this.prepTicks = cfg.preparationTimeTicks;
    const t = liveObject(world, this.targetId);
    switch (this.mode) {
      case 'missileDefenderLaserGuidedMissiles':
        if (t !== undefined) this.createSpecialObject();
        break;
      case 'infantryCaptureBuilding':
        if (t !== undefined && world.relationship(this.obj.owner, t.owner) === 'allies' && t.owner !== 0) return; // captured by a colleague: nothing starts
        if (t !== undefined && checkAndDetonateBoobyTrap(world, t, this.obj) && effectivelyDead(t)) return; // SpecialAbilityUpdate.cpp:1022: "Whoops, it was mined. Cancel if it is now dead"
        break;
      case 'hackerDisableBuilding':
      case 'blackLotusCaptureBuilding':
      case 'blackLotusDisableVehicleHack':
      case 'blackLotusStealCashHack':
        if (t !== undefined) {
          if (world.relationship(this.obj.owner, t.owner) === 'allies' && t.owner !== 0) return;
          this.createSpecialObject(); // the laser / binary stream
        }
        break;
      default:
        break;
    }
    this.noteHostile(t);
    // "Trigger the reset timer on the special power because we're officially starting it now!"
    slot.markTriggered(undefined, this.targetId === 0 ? undefined : this.targetId);
    parkAi(this.obj);
    setStatus(this.obj.status, 'usingAbility', true);
  }

  /** A capture, hack or charge laid on a target that is not the caster's or an ally's is a hostile act: a Mirage cover on the caster ends and is not renewed while it goes on. */
  private noteHostile(t: SimObject | undefined): void {
    if (t === undefined || t.owner === this.obj.owner || this.world.relationship(this.obj.owner, t.owner) === 'allies') return;
    noteHostileAct(this.obj, this.world.tick);
  }

  /** EA `continuePreparation` (:1150); false aborts. */
  private continuePreparation(slot: PowerSlot): boolean {
    const cfg = this.cfg;
    if (cfg.abilityAbortRange < HUGE_DISTANCE && !this.isWithinAbortRange()) return false;
    switch (this.mode) {
      case 'missileDefenderLaserGuidedMissiles':
      case 'blackLotusDisableVehicleHack': {
        const t = liveObject(this.world, this.targetId);
        if (t === undefined) return false;
        if (this.world.relationship(this.obj.owner, t.owner) === 'allies' && t.owner !== 0) return false;
        break;
      }
      case 'infantryCaptureBuilding':
      case 'blackLotusCaptureBuilding': {
        const t = liveObject(this.world, this.targetId);
        if (t === undefined) return false;
        if (this.world.relationship(this.obj.owner, t.owner) === 'allies' && t.owner !== 0) return false;
        // "these keep resetting the recharge timer while in use ... only for infantry capture"
        if (this.mode === 'infantryCaptureBuilding') slot.startRecharge();
        this.noteHostile(t);
        break;
      }
      default:
        break;
    }
    return true;
  }

  /** EA `triggerAbilityEffect` (:1264). */
  private triggerAbilityEffect(slot: PowerSlot): void {
    const { world, obj, cfg } = this;
    // Experience and skill points for triggering (:1272-1289).
    if (cfg.awardXpForTriggering > 0) {
      experienceOf(obj)?.addScaled(cfg.awardXpForTriggering);
      world.services.economy.addSkillPoints(obj.owner, cfg.awardXpForTriggering);
    }
    let loseStealth = true;
    const target = liveObject(world, this.targetId);
    switch (this.mode) {
      case 'missileDefenderLaserGuidedMissiles': {
        if (target === undefined) break;
        const weapons = weaponsOf(obj);
        if (weapons !== undefined && weapons.def('secondary') !== null) {
          // "lock it just till the weapon is empty or the attack is done", and shoot: the AI order of EA is a direct shot here (see the header)
          weapons.lockWeapon('secondary', 'temporary');
          if (weapons.ready('secondary') && weapons.inRange('secondary', { kind: 'object', id: target.id })) weapons.fire('secondary', { kind: 'object', id: target.id });
        }
        break;
      }
      case 'helixNapalmBomb':
      case 'blackMarketNuke':
        this.createSpecialObject(); // "Couldn't be simpler... the special object is the bomb"
        break;
      case 'tankHunterTntAttack':
      case 'timedCharges':
      case 'boobyTrap': {
        if (target === undefined) return;
        if (this.mode === 'tankHunterTntAttack' && this.ridesCharge()) {
          // 2050: the Breaker's charge rides its target (`chargeRider`); Zero Hour's Tank Hunter TNT is a `stickyBomb`, as the charges below
          const rider = this.createSpecialObject();
          if (rider !== undefined) chargeRiderOf(rider)?.init(target);
          break;
        }
        if (checkAndDetonateBoobyTrap(world, target, obj) && (effectivelyDead(target) || effectivelyDead(obj))) return;
        const charge = this.createSpecialObject();
        stickyBombOf(charge ?? obj)?.init(target, obj);
        break;
      }
      case 'disguiseAsVehicle': {
        // SpecialAbilityUpdate.cpp:1597: the update's disguise call on the target
        if (target !== undefined) stealthOf(obj)?.disguiseAsObject(target, 'orders');
        break;
      }
      case 'hackerDisableBuilding':
      case 'blackLotusDisableVehicleHack': {
        if (target === undefined) return;
        if (world.relationship(obj.owner, target.owner) === 'allies' && target.owner !== 0) return;
        disableUntil(world, target, 'hacked', world.tick + cfg.effectDurationTicks);
        break;
      }
      case 'infantryCaptureBuilding':
      case 'blackLotusCaptureBuilding': {
        if (target === undefined) return;
        if (world.relationship(obj.owner, target.owner) === 'allies' && target.owner !== 0) return;
        if (checkAndDetonateBoobyTrap(world, target, obj) && (effectivelyDead(target) || effectivelyDead(obj))) return;
        // "Just in case we are capturing a building which is already garrisoned by others": the garrison is emptied and the building is not taken
        const garrison = target.slots.garrison;
        if (garrison !== undefined) {
          garrison.evacuate();
          break;
        }
        world.changeOwner(target, obj.owner, 'capture');
        // "only for black lotus, not infantry capture which resets in continuePreparation()"
        if (this.mode === 'blackLotusCaptureBuilding') slot.startRecharge();
        break;
      }
      case 'blackLotusStealCashHack': {
        if (target === undefined) return;
        const econ = world.services.economy;
        const have = world.players[target.owner]?.money ?? 0;
        const cash = Math.min(cfg.effectValue === 0 ? 1000 : cfg.effectValue, have);
        if (cash > 0 && econ.withdraw(target.owner, cash, 'steal')) econ.deposit(obj.owner, cash, 'steal');
        break;
      }
      case 'remoteCharges': {
        if (this.targetId === 0 && this.targetPos === null) {
          // "If there is no target object nor position, then we are detonating the existing charges."
          for (const id of this.specialObjects) {
            const charge = world.get(id);
            const bomb = charge === undefined ? undefined : stickyBombOf(charge);
            if (bomb !== undefined) {
              bomb.detonate();
              loseStealth = false;
            }
          }
        } else {
          if (target === undefined) return;
          if (checkAndDetonateBoobyTrap(world, target, obj) && (effectivelyDead(target) || effectivelyDead(obj))) return;
          const charge = this.createSpecialObject();
          if (charge !== undefined) stickyBombOf(charge)?.init(target, obj);
        }
        break;
      }
      default:
        break;
    }
    if (cfg.loseStealthOnTrigger && loseStealth) this.markDetected();
  }

  // ---- special objects ----
  private createSpecialObject(): SimObject | undefined {
    const { world, obj, cfg } = this;
    if (cfg.specialObject === null || world.content.template(cfg.specialObject) === undefined) return undefined;
    if (this.specialObjects.length === cfg.maxSpecialObjects) {
      if (cfg.specialObjectsPersistent) return undefined; // "don't allow any more to be created"
      this.killSpecialObjects();
    }
    const special = world.create(cfg.specialObject, obj.owner, { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z }, obj.yaw);
    world.buildComplete(special);
    this.specialObjects.push(special.id);
    // "So we can get experience from it when it blows up"
    const xp = experienceOf(special);
    xp?.setExperienceSink(obj.id);
    return special;
  }

  private killSpecialObjects(): void {
    for (const id of this.specialObjects) {
      const o = this.world.get(id);
      if (o !== undefined) this.world.destroy(id);
    }
    this.specialObjects = [];
    if (this.mode === 'missileDefenderLaserGuidedMissiles') {
      // "The instant we remove the laser, reset the weaponset!"
      const w = weaponsOf(this.obj);
      if (w !== undefined) w.releaseWeaponLock('temporary');
    }
  }

  private validateSpecialObjects(): void {
    if (this.specialObjects.length === 0) return;
    this.specialObjects = this.specialObjects.filter((id) => {
      const o = this.world.get(id);
      return o !== undefined && !hasStatus(o.status, 'destroyed');
    });
  }

  private findSpecialObjectWithProducer(targetId: ObjectId): SimObject | undefined {
    for (const id of this.specialObjects) {
      const o = this.world.get(id);
      if (o !== undefined && o.producer === targetId) return o;
    }
    return undefined;
  }

  private endPreparation(): void {
    setStatus(this.obj.status, 'usingAbility', false);
    switch (this.mode) {
      case 'missileDefenderLaserGuidedMissiles':
      case 'hackerDisableBuilding':
      case 'blackLotusDisableVehicleHack':
      case 'blackLotusCaptureBuilding':
      case 'blackLotusStealCashHack':
      case 'infantryCaptureBuilding':
        this.killSpecialObjects();
        break;
      default:
        break; // "No, don't delete placed charges."
    }
  }

  private isPersistent(): boolean {
    return this.cfg.persistentPrepTimeTicks > 0;
  }

  private resetPreparation(): void {
    this.prepTicks = this.cfg.persistentPrepTimeTicks;
  }

  /** EA `finishAbility` (:1757). */
  private finishAbility(): void {
    const { obj, cfg, world } = this;
    this.withinRange = false;
    this.packState = NONE;
    const validTarget = this.targetPos !== null || this.targetId !== 0;
    const ai = obj.slots.ai;
    if (cfg.fleeRangeAfterCompletion > 0 && validTarget && ai !== undefined) {
      // flee along the facing, away from the bomb just planted (toward it when the unit flips after unpacking)
      const dir = { x: cos(obj.yaw), y: sin(obj.yaw) };
      const sign = cfg.flipOwnerAfterUnpacking ? 1 : -1;
      let pos: Vec2 = { x: obj.pos.x + sign * dir.x * cfg.fleeRangeAfterCompletion, y: obj.pos.y + sign * dir.y * cfg.fleeRangeAfterCompletion };
      // "not good to run back towards the previous mine we just planted": steer around our own mines
      const mine = world.services.partition.closest({ x: pos.x, y: pos.y, z: 0 }, cfg.fleeRangeAfterCompletion, 'center2d', (o) => o.owner === obj.owner && o.template.kinds.includes('mine'));
      if (mine !== null) {
        const mx = pos.x - mine.pos.x;
        const my = pos.y - mine.pos.y;
        const len = Math.sqrt(mx * mx + my * my) || 1;
        pos = { x: mine.pos.x + (mx / len) * cfg.fleeRangeAfterCompletion, y: mine.pos.y + (my / len) * cfg.fleeRangeAfterCompletion };
      }
      ai.followPath([pos], 'ai');
    } else if (ai !== undefined) {
      idleAi(obj); // EA aiIdle(CMD_FROM_AI), SpecialAbilityUpdate.cpp:1834
    }
    this.onExit(false);
  }

  /** EA `onExit` (:603): the ability is over (or was interrupted). `cleanup` is true when the owner died. */
  onExit(cleanup: boolean): void {
    const cfg = this.cfg;
    setStatus(this.obj.status, 'usingAbility', false);
    this.endPreparation();
    if (!cfg.specialObjectsPersistent || (cleanup && !cfg.specialObjectsPersistWhenOwnerDies)) this.killSpecialObjects();
    if (this.active && cfg.specialPower !== null) this.world.emit({ type: 'specialAbilityEnded', player: this.obj.owner, power: cfg.specialPower, source: this.obj.id });
    this.active = false;
    this.withinRange = false;
    this.packState = NONE;
    this.approaching = false;
    this.captureApproach = 'none';
    this.watchArmed = false;
    this.watchSince = 0;
  }

  onDie(): void {
    this.onExit(true);
  }

  writeHash(h: HashWriter): void {
    h.bool(this.active);
    h.u32(this.prepTicks);
    h.u32(this.animTicks);
    h.u32(this.targetId);
    h.bool(this.targetPos !== null);
    if (this.targetPos !== null) {
      h.f64(this.targetPos.x);
      h.f64(this.targetPos.y);
    }
    h.bool(this.noTargetCommand);
    h.u8(this.packState);
    h.bool(this.facingInitiated);
    h.bool(this.facingComplete);
    h.u32(this.facingDeadline);
    h.bool(this.withinRange);
    h.bool(this.approaching);
    // The no-progress watch is state only while an armed 2050 capture has one; a healthy walk arms nothing, so
    // every other ability and every healthy capture keeps its old hash.
    if (this.watchArmed) {
      h.bool(true);
      h.u32(this.watchSince);
      h.f64(this.watchX);
      h.f64(this.watchY);
    }
    // The stand point chosen around a 2050 objective is state only when it is one (nothing is written for `none` or
    // `radial`, so every other ability and every healthy objective walk keeps its old hash).
    if (this.captureApproach === 'oneShot') {
      h.bool(true);
      h.f64(this.approachGoal.x);
      h.f64(this.approachGoal.y);
    }
    h.u32(this.specialObjects.length);
    for (const id of this.specialObjects) h.u32(id);
  }

  private mySlot(): PowerSlot | undefined {
    return this.cfg.specialPower === null ? undefined : this.world.powers.slotsOf(this.obj).find((s) => s.def.id === this.cfg.specialPower);
  }
}

// ---------------------------------------------------------------------------------------------------------
// stickyBomb (EA StickyBombUpdate.cpp)

interface StickyBombRuntimeConfig { offsetZ: number; geometryBasedDamageWeapon: string | null }

export class StickyBomb implements Component {
  readonly type = 'stickyBomb';
  private targetId: ObjectId = 0;
  private armed = false;
  /** A booby trap outlives the loss of its host long enough to go off (EA's check runs in `Object::onDie`): the host's last place and size. Hashed only for a booby trap. */
  private hostX = 0;
  private hostY = 0;
  private hostZ = 0;
  private hostRadius = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: StickyBombRuntimeConfig, private readonly world: World) {}

  /** EA `initStickyBomb` (:97): the bomb rides its target. A building keeps the bomb on the ground where the bomber stood, so a mine-clearing unit can reach it. */
  init(target: SimObject, bomber: SimObject | null): void {
    this.targetId = target.id;
    this.armed = true;
    this.obj.producer = target.id; // "Set the target as the producer ID -- so we can access it from other areas"
    const pos = this.obj.pos;
    if (target.template.kinds.includes('immobile') && bomber !== null) {
      pos.x = bomber.pos.x;
      pos.y = bomber.pos.y;
      pos.z = 0;
    } else {
      pos.x = target.pos.x;
      pos.y = target.pos.y;
      pos.z = target.pos.z + this.cfg.offsetZ; // "ride on the roof of the truck/tank"
    }
    this.world.services.partition.update(this.obj);
    if (this.isBoobyTrap()) {
      // StickyBombUpdate.cpp:152: "This kind of sticky bomb needs to set a status, so the poor victim can trigger us from assorted places"
      setStatus(target.status, 'boobyTrapped');
      this.rememberHost(target);
    }
    this.world.wake(this.obj, this);
  }

  private isBoobyTrap(): boolean {
    return this.obj.template.kinds.includes('boobyTrap');
  }

  /** EA `StickyBombUpdate::getTargetObject`: the object the bomb rides, 0 when it is gone. `transferBoobyTraps` (rebuild/index.ts) reads it. */
  targetObject(): ObjectId {
    return this.world.get(this.targetId) === undefined ? 0 : this.targetId;
  }

  /**
   * EA `StickyBombUpdate::setTargetObject` (StickyBombUpdate.cpp:225): only the target id changes. `RebuildHoleBehavior::transferBombs` uses it to move a bomb that rides a rebuild hole to the
   * site its worker starts. EA does not touch the bomb's producer or the new host's status, so the site is not a trapped host (`Object::checkAndDetonateBoobyTrap` needs both) and the moved trap
   * never goes off: it follows the site and goes quietly with it.
   */
  setTargetObject(site: SimObject | null): void {
    this.targetId = site === null ? 0 : site.id;
  }

  private rememberHost(target: SimObject): void {
    this.hostX = target.pos.x;
    this.hostY = target.pos.y;
    this.hostZ = target.pos.z;
    this.hostRadius = boundingCircleRadius(target.geometry);
  }

  update(): Sleep {
    if (!this.armed) return SLEEP_FOREVER;
    const target = this.world.get(this.targetId);
    if (this.isBoobyTrap() && this.obj.producer === this.targetId && (target === undefined || effectivelyDead(target))) {
      // (a trap moved to a rebuild site is no longer its host's producer: EA's onDie check cannot find it, the generic branch below removes it)
      // the host died (EA: `Object::onDie` calls `checkAndDetonateBoobyTrap(NULL)`): the trap blows up where it stood
      this.world.emit({ type: 'boobyTrapDetonated', target: this.targetId, victim: null });
      this.detonate();
      return SLEEP_FOREVER;
    }
    if (target !== undefined) {
      if (this.isBoobyTrap()) this.rememberHost(target);
      if (effectivelyDead(target)) {
        this.world.destroy(this.obj.id); // "If the target is dead, then" the bomb goes with it
        return 1;
      }
      if (!target.template.kinds.includes('immobile')) {
        this.obj.pos.x = target.pos.x;
        this.obj.pos.y = target.pos.y;
        this.obj.pos.z = target.pos.z + this.cfg.offsetZ;
        this.world.services.partition.update(this.obj);
      }
    }
    return 1;
  }

  /** EA `detonate` (:231): the geometry-based damage weapon hurts everything around the victim (radius grows with its size), then the bomb dies and its death module fires. */
  detonate(): void {
    const { world, cfg, obj } = this;
    const victim = world.get(this.targetId);
    const weapon = cfg.geometryBasedDamageWeapon === null ? undefined : world.content.weapons?.get(cfg.geometryBasedDamageWeapon);
    // a booby trap whose host is already gone blows up at the host's last place and size
    const gone = victim === undefined && this.isBoobyTrap() && this.armed;
    if (weapon !== undefined && (victim !== undefined || gone)) {
      const where = victim?.pos ?? { x: this.hostX, y: this.hostY, z: this.hostZ };
      const ring = victim === undefined ? this.hostRadius : boundingCircleRadius(victim.geometry);
      const primaryR = weapon.primaryRadius + ring;
      const secondaryR = weapon.secondaryRadius + ring;
      const radius = Math.max(primaryR, secondaryR);
      for (const v of world.services.partition.inRange(where, radius, 'boundingSphere3d')) {
        const dx = v.pos.x - where.x;
        const dy = v.pos.y - where.y;
        const dz = v.pos.z - where.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const amount = d <= primaryR ? weapon.primaryDamage : weapon.secondaryDamage;
        const info: DamageInfo = { source: obj.id, sourcePlayer: obj.owner, damageType: weapon.damageType, deathType: weapon.deathType, amount, weapon: weapon.id };
        bodyOf(v)?.attemptDamage(info);
      }
    }
    // StickyBombUpdate.cpp:279: the booby trap's status leaves the host with the bomb
    if (this.isBoobyTrap() && victim !== undefined) setStatus(victim.status, 'boobyTrapped', false);
    killObject(world, obj); // "Most things just fire weapons in their death modules"
  }

  onDie(): void {
    this.armed = false;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.targetId);
    h.bool(this.armed);
    if (this.armed && this.isBoobyTrap()) {
      h.f64(this.hostX);
      h.f64(this.hostY);
      h.f64(this.hostZ);
      h.f64(this.hostRadius);
    }
  }
}

export const specialAbilityFactory: ComponentFactory = {
  type: 'specialAbility',
  phase: 'normal',
  status: 'partial',
  // The ability is driven by player orders and runs under a parked AI; a held unit does not act.
  create(obj, config, ctx): Component {
    const ability = new SpecialAbility(moduleKey(obj, ctx, 'specialAbility'), obj, config as SpecialAbilityRuntimeConfig, ctx.world);
    addSpecialPowerUpdate(obj, ability);
    return Object.assign(ability, { onCreate: (_c: Ctx) => undefined });
  },
};

export const stickyBombFactory: ComponentFactory = {
  type: 'stickyBomb',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new StickyBomb(moduleKey(obj, ctx, 'stickyBomb'), obj, config as StickyBombRuntimeConfig, ctx.world);
  },
};

export const specialAbilityFactories: readonly ComponentFactory[] = [specialAbilityFactory, stickyBombFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(SpecialAbility, StickyBomb);
