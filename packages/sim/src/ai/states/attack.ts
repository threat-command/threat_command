// Attack (plan 6.3, EA `AIAttackState` and its approach / aim / fire sub-states) as a reusable `Engagement`:
//   approach: out of weapon range -> path toward the target (pursue) or give up when pursuit is not allowed;
//   engage:   in range -> stop moving, aim (turret, else the body), fire when the weapon is ready and aligned.
// An engagement ends when the target is gone, cannot be attacked, leaves the exit radius, or the give-up tick passes
// (EA `ExitConditions`). Parents (attackObject, attackPosition, attackMove, guard) decide what happens next.

import type { HashWriter, ObjectId, SimObject, Target, Vec2, WeaponSlot } from '../../contracts';
import { attackStep } from '../../combat/attack';
import { weaponsOf } from '../../combat/slots';
import { jetAttackStep } from '../jet/aim';
import { FIGHT_BACK_CHASE, canFireNow, cannotMove, closingDistance, is2050, threatTier } from '../../combat/threat';
import { dist2dSq } from '../../math/vec';
import { boundingCircleRadius } from '../../spatial/geometry';
import type { AiEnv, AiState, Retargetable, StateResult } from '../machine';
import { CONTINUE, FAILURE, SUCCESS, hashTarget, holdPosition, isAlive, targetPos } from '../machine';
import { persistClasses } from '../../persist/registry';

export interface ExitConditions {
  /** Give up when the target is farther than `radius` from `center` (EA ATTACK_ExitIfOutsideRadius). */
  center: Vec2 | null;
  radiusSq: number;
  /** Give up at this tick (EA ATTACK_ExitIfExpiredDuration); null = never. */
  giveUpTick: number | null;
}

export const NO_EXIT: ExitConditions = { center: null, radiusSq: 0, giveUpTick: null };

export interface EngageOptions {
  /** Chase a target that is out of range. False for idle-acquired targets of a human player (EA WITHIN_ATTACK_RANGE). */
  canPursue: boolean;
  exit: ExitConditions;
  /**
   * 2050 (docs/decisions.md, "2050 units fight back", rule B): the engagement may switch target in place, without leaving its state. Set for a target the unit chose itself or was sent to by
   * retaliation, and for an order of a skirmish AI; left off for a person's attack order and for attack-ground, which keep their target until it dies.
   */
  repick?: boolean;
  /** 2050 fight-back (rule C): follow the target at most `FIGHT_BACK_CHASE` past the weapon's reach, measured from where the unit stands when the fight starts. */
  leash?: boolean;
  /** 2050: the target is an order of a skirmish AI; once a threat it was switched to is dead or gone, the engagement goes back to it if it still exists. */
  ordered?: boolean;
}

/** 2050 (rule B): a unit on a target that cannot hurt it looks for one that can every this many ticks, staggered by object id. */
export const REPICK_TICKS = 30;

/** 2050 (rule B): a tier 0 target that has not hit the unit for this many ticks gives way to a tier 0 shooter that has just hit it. */
export const TARGET_HIT_TICKS = 90;

/** Whether an engagement of this unit may switch targets (2050 only; a jet keeps its run). */
export const repickOn = (env: AiEnv): boolean => is2050(env.obj) && !env.cfg.jet;

export type EngagementStatus = 'continue' | 'done';

/** Re-issue the approach goal at most this often, and only when the target moved this far. */
const REAIM_TICKS = 10;
const REAIM_DISTANCE_SQ = 25;

export class Engagement implements Retargetable {
  target: Target | null = null;
  options: EngageOptions = { canPursue: true, exit: NO_EXIT };
  private slot: WeaponSlot | null = null;
  private approaching = false;
  private lastGoal: Vec2 | null = null;
  private lastGoalTick = 0;
  /** 2050: the unit may follow its target as far as `radiusSq` from (`cx`, `cy`), whatever `canPursue` says (a fight-back, or a switch to a shooter). Null: no leash. */
  private leash: { cx: number; cy: number; radiusSq: number } | null = null;
  /** 2050: the ordered target of a skirmish AI's attack order, to go back to when the threat it was switched to is over. 0: none. */
  private home: ObjectId | 0 = 0;
  /** 2050: the tick the current target last hit this unit (seen by `threatened`); -1 when it has not since the target was taken. */
  private lastHit = -1;

  start(env: AiEnv, target: Target, options: EngageOptions): boolean {
    this.target = target;
    this.options = options;
    this.slot = null;
    this.approaching = false;
    this.lastGoal = null;
    this.lastGoalTick = -1000;
    this.leash = null;
    this.lastHit = -1;
    this.home = options.repick === true && options.ordered === true && target.kind === 'object' ? target.id : 0;
    if (!this.valid(env)) {
      this.target = null;
      this.home = 0;
      return false;
    }
    if (options.leash === true && target.kind === 'object') this.setLeash(env, target.id);
    env.machine.engagements.add(this);
    return true;
  }

  /** The leash of a fight: from where the unit stands now (kept from the first one of this engagement), the target's reach plus `FIGHT_BACK_CHASE`. A unit that cannot move has none. */
  private setLeash(env: AiEnv, id: ObjectId): void {
    const weapons = env.weapons();
    const other = env.world.get(id);
    if (this.slot === null || weapons === undefined || other === undefined || cannotMove(env.obj)) return;
    const reach = weapons.rangeOf(this.slot) + FIGHT_BACK_CHASE + boundingCircleRadius(env.obj.geometry) + boundingCircleRadius(other.geometry);
    this.leash = { cx: this.leash?.cx ?? env.obj.pos.x, cy: this.leash?.cy ?? env.obj.pos.y, radiusSq: reach * reach };
  }

  /**
   * 2050 (rule B, on damage): `shooter` has just hit the unit. A hit by the current target is noted (`lastHit`). When the shooter is a tier 0 threat the unit can fire on from where it
   * stands, the engagement switches to it in place if the current target is a worse tier, is out of firing range, or has not hit the unit in the last `TARGET_HIT_TICKS` (so a unit turns
   * on whoever is hitting it, and does not swap between two enemies that both are). A shooter only reachable within the leash is taken over a worse-tier target alone. Returns whether it switched.
   */
  threatened(env: AiEnv, shooter: SimObject): boolean {
    const t = this.target;
    if (this.options.repick !== true || t === null || t.kind !== 'object') return false;
    if (t.id === shooter.id) {
      this.lastHit = env.tick;
      return false;
    }
    const current = env.world.get(t.id);
    if (current === undefined || threatTier(env.obj, shooter) !== 0) return false;
    const currentTier = threatTier(env.obj, current);
    if (canFireNow(env.obj, shooter)) {
      const hitRecently = this.lastHit >= 0 && env.tick - this.lastHit < TARGET_HIT_TICKS;
      if (currentTier === 0 && canFireNow(env.obj, current) && hitRecently) return false;
    } else {
      const close = cannotMove(env.obj) ? null : closingDistance(env.obj, shooter);
      if (close === null || close > FIGHT_BACK_CHASE || currentTier === 0) return false;
    }
    if (!this.switchTo(env, shooter)) return false;
    this.lastHit = env.tick; // the shooter has just hit the unit
    return true;
  }

  /** Points the engagement at `other` in place (the state it belongs to does not change). Keeps the old target when `other` cannot be attacked. */
  private switchTo(env: AiEnv, other: SimObject): boolean {
    const before = { target: this.target, slot: this.slot };
    this.target = { kind: 'object', id: other.id };
    this.lastGoal = null;
    this.lastGoalTick = -1000;
    if (!this.valid(env)) {
      this.target = before.target;
      this.slot = before.slot;
      return false;
    }
    this.setLeash(env, other.id);
    return true;
  }

  /** 2050 (rule B, on a timer): while the target is tier 1 or 2, look for a tier 0 one and switch to it. A unit on a tier 0 target never scans. */
  private rescan(env: AiEnv): void {
    const t = this.target;
    const weapons = env.weapons();
    if (t === null || t.kind !== 'object' || weapons === undefined) return;
    const current = env.world.get(t.id);
    if (current === undefined || threatTier(env.obj, current) === 0) return;
    const range = weapons.maxRange();
    if (range <= 0) return;
    const best = env.world.services.combat.targeting.findRanked(env.obj, range);
    if (best !== null && best.id !== current.id && threatTier(env.obj, best) === 0 && this.switchTo(env, best)) this.lastHit = -1;
  }

  /** The ordered target of a skirmish AI's attack order, when the engagement is on something else and the order's target still lives: back to it. */
  private returnHome(env: AiEnv): boolean {
    const t = this.target;
    const home = this.home;
    if (home === 0 || t === null || t.kind !== 'object' || t.id === home || !isAlive(env.world, home)) return false;
    const before = { target: this.target, slot: this.slot };
    this.target = { kind: 'object', id: home };
    this.leash = null;
    this.lastHit = -1;
    this.lastGoal = null;
    this.lastGoalTick = -1000;
    if (this.valid(env)) return true;
    this.target = before.target;
    this.slot = before.slot;
    return false;
  }

  /** GLA milestone (`transferAttack`): the victim `from` is gone; keep fighting, at `to`. The weapon slot is chosen again and the approach goal is re-issued. */
  retarget(from: ObjectId, to: ObjectId): boolean {
    if (this.home === from) this.home = to;
    const t = this.target;
    if (t === null || t.kind !== 'object' || t.id !== from) return false;
    this.target = { kind: 'object', id: to };
    this.lastHit = -1;
    this.slot = null;
    this.lastGoal = null;
    this.lastGoalTick = -1000;
    return true;
  }

  stop(env: AiEnv): void {
    env.machine.engagements.delete(this);
    this.target = null;
    this.approaching = false;
    this.lastGoal = null;
    this.leash = null;
    this.lastHit = -1;
    this.home = 0;
    holdPosition(env);
  }

  private valid(env: AiEnv): boolean {
    const t = this.target;
    const weapons = env.weapons();
    if (t === null || weapons === undefined) return false;
    if (t.kind === 'object' && !isAlive(env.world, t.id)) return false;
    this.slot = weapons.chooseFor(t);
    return this.slot !== null;
  }

  update(env: AiEnv): EngagementStatus {
    const t = this.target;
    if (t === null) return 'done';
    const exit = this.options.exit;
    if (exit.giveUpTick !== null && env.tick >= exit.giveUpTick) return this.finish(env);
    if (exit.center !== null) {
      const p = targetPos(env.world, t);
      if (p === null) return this.finish(env);
      if (dist2dSq(p.x, p.y, exit.center.x, exit.center.y) > exit.radiusSq) return this.finish(env);
    }
    if (this.leash !== null) {
      const p = targetPos(env.world, t);
      if (p === null || dist2dSq(p.x, p.y, this.leash.cx, this.leash.cy) > this.leash.radiusSq) return this.finish(env);
    }
    if (!this.valid(env)) return this.finish(env);
    if (this.options.repick === true && (env.tick + env.obj.id) % REPICK_TICKS === 0) this.rescan(env);
    const weapons = env.weapons();
    const slot = this.slot;
    const aim = this.target; // the scan above may have switched it
    if (weapons === undefined || slot === null || aim === null) return this.finish(env);

    if (!weapons.inRange(slot, aim)) {
      if (!this.options.canPursue && this.leash === null) return this.finish(env);
      return this.approach(env, aim, weapons.rangeOf(slot)) ? 'continue' : this.finish(env);
    }
    // In range: stop and fight (a fixed-wing jet cannot stop: it keeps flying at the target and fires as it lines up, ai/jet/aim.ts).
    if (this.approaching && !env.cfg.jet) {
      holdPosition(env);
      this.approaching = false;
      this.lastGoal = null;
    }
    // Aim (turret, else the body), pre-attack delay and fire are combat's single attack step.
    const p = targetPos(env.world, aim);
    if (p === null) return this.finish(env);
    if (env.cfg.jet) {
      this.flyAt(env, p);
      jetAttackStep(env.obj, aim, p);
    } else {
      attackStep(env.obj, aim, p);
    }
    return 'continue';
  }

  /** A jet's aim: keep the goal on the target's position (re-issued when it moved, or when the last one was reached). */
  private flyAt(env: AiEnv, p: Vec2): void {
    const loco = env.loco();
    if (loco === undefined) return;
    this.approaching = true;
    const stale = this.lastGoal === null || dist2dSq(p.x, p.y, this.lastGoal.x, this.lastGoal.y) > REAIM_DISTANCE_SQ || loco.state() === 'arrived' || loco.state() === 'idle';
    if (!stale) return;
    loco.setGoal({ pos: { x: p.x, y: p.y }, mode: 'direct', arriveWithin: 1 });
    this.lastGoal = { x: p.x, y: p.y };
    this.lastGoalTick = env.tick;
  }

  private finish(env: AiEnv): EngagementStatus {
    if (this.returnHome(env)) return 'continue'; // 2050: a skirmish AI's ordered target, after the threat it turned on is over
    this.stop(env);
    return 'done';
  }

  /** Path toward the target until within weapon range. Returns false when the unit cannot move. */
  private approach(env: AiEnv, t: Target, range: number): boolean {
    const loco = env.loco();
    if (loco === undefined) return false;
    const p = targetPos(env.world, t);
    if (p === null) return false;
    const stale =
      this.lastGoal === null ||
      (env.tick - this.lastGoalTick >= REAIM_TICKS && dist2dSq(p.x, p.y, this.lastGoal.x, this.lastGoal.y) > REAIM_DISTANCE_SQ) ||
      loco.state() === 'arrived' ||
      loco.state() === 'idle';
    if (stale) {
      // Arrival is measured center-to-center: weapon range is boundary-to-boundary (plan 3.5).
      const rTarget = t.kind === 'object' ? boundingCircleRadius((env.world.get(t.id) ?? env.obj).geometry) : 0;
      const arrive = Math.max(1, range - 1 + boundingCircleRadius(env.obj.geometry) + rTarget);
      loco.setGoal({
        pos: p,
        mode: env.cfg.heli || env.obj.layer === 'air' ? 'direct' : 'path',
        arriveWithin: arrive,
        ...(t.kind === 'object' ? { attackTarget: t.id } : {}),
      });
      this.lastGoal = p;
      this.lastGoalTick = env.tick;
      this.approaching = true;
    }
    return loco.state() !== 'unreachable';
  }

  writeHash(h: HashWriter): void {
    hashTarget(h, this.target);
    h.bool(this.options.canPursue);
    h.f64(this.options.exit.radiusSq);
    h.f64(this.options.exit.giveUpTick ?? -1);
    if (this.options.exit.center !== null) {
      h.f64(this.options.exit.center.x);
      h.f64(this.options.exit.center.y);
    }
    h.str(this.slot ?? '');
    h.bool(this.approaching);
    h.f64(this.lastGoalTick);
    if (this.options.repick === true || this.leash !== null || this.home !== 0) { // 2050 re-picking only, so every other world hashes as before
      h.u8(0xa2);
      h.u8(this.options.repick === true ? 1 : 0);
      h.u32(this.home);
      h.f64(this.lastHit);
      if (this.leash === null) {
        h.u8(0);
      } else {
        h.u8(1);
        h.f64(this.leash.cx);
        h.f64(this.leash.cy);
        h.f64(this.leash.radiusSq);
      }
    }
  }
}

export interface AttackObjectArg {
  target: number;
  canPursue: boolean;
  /** True when the idle mood check picked the target (the unit returns to idle afterwards, as does any attack). */
  acquired?: boolean;
  /** 2050 (see `EngageOptions`): the engagement may switch target, follow within a leash, come back to an ordered target. */
  repick?: boolean;
  leash?: boolean;
  ordered?: boolean;
}

/** `attackObject`: the explicit command and the idle auto-acquire both land here. */
export class AttackObjectState implements AiState {
  readonly name = 'attackObject' as const;
  readonly engagement = new Engagement();
  private acquired = false;

  enter(env: AiEnv, arg: unknown): StateResult {
    const a = arg as AttackObjectArg;
    this.acquired = a.acquired === true;
    const ok = this.engagement.start(env, { kind: 'object', id: a.target }, { canPursue: a.canPursue, exit: NO_EXIT, ...(a.repick === true ? { repick: true } : {}), ...(a.leash === true ? { leash: true } : {}), ...(a.ordered === true ? { ordered: true } : {}) });
    return ok ? CONTINUE : FAILURE;
  }

  update(env: AiEnv): StateResult {
    return this.engagement.update(env) === 'done' ? SUCCESS : CONTINUE;
  }

  exit(env: AiEnv): void {
    this.engagement.stop(env);
  }

  writeHash(h: HashWriter): void {
    this.engagement.writeHash(h);
    h.bool(this.acquired);
  }
}

/** `attackPosition`: force fire at the ground. Runs until told otherwise; moves into range when needed. */
export class AttackPositionState implements AiState {
  readonly name = 'attackPosition' as const;
  readonly engagement = new Engagement();
  /** GLA milestone (EA `Weapon::setMaxShotCount`): the attack ends after this many shots of the unit; 0 = no limit. */
  private maxShots = 0;
  private startShots = 0;

  enter(env: AiEnv, arg: unknown): StateResult {
    const a = arg as { to: Vec2; maxShots?: number };
    const to = a.to;
    this.maxShots = a.maxShots !== undefined && a.maxShots > 0 ? a.maxShots : 0;
    this.startShots = this.maxShots > 0 ? (weaponsOf(env.obj)?.shotsFired ?? 0) : 0;
    const z = env.world.services.terrain.heightAt(to.x, to.y);
    const ok = this.engagement.start(env, { kind: 'position', pos: { x: to.x, y: to.y, z } }, { canPursue: true, exit: NO_EXIT });
    return ok ? CONTINUE : FAILURE;
  }

  update(env: AiEnv): StateResult {
    if (this.maxShots > 0 && (weaponsOf(env.obj)?.shotsFired ?? 0) - this.startShots >= this.maxShots) return SUCCESS; // the shots are fired: the order is done (exit() stops the engagement)
    return this.engagement.update(env) === 'done' ? SUCCESS : CONTINUE;
  }

  exit(env: AiEnv): void {
    this.engagement.stop(env);
    this.maxShots = 0;
  }

  writeHash(h: HashWriter): void {
    this.engagement.writeHash(h);
    if (this.maxShots > 0) { h.u8(0x5d); h.u32(this.maxShots); h.u32(this.startShots); } // GLA milestone: written only while a shot limit is in force
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Engagement, AttackObjectState, AttackPositionState);
