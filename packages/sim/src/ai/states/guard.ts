// guard (plan 6.3, EA `AIGuard.cpp` AIGuardMachine): idle -> inner -> outer -> return -> idle.
//   idle:   scan every GuardEnemyScanRate for an enemy within the inner range (vision x inner modifier) of the guard point;
//   inner:  engage it; leave when the target is outside the inner range or gone;
//   outer:  keep engaging while the target is within the outer range (vision x outer modifier); give up after
//           GuardChaseUnitsDuration ticks since the target was last inside the inner range;
//   return: walk back to the guard point, rescanning every GuardEnemyReturnScanRate (a found target restarts `inner`).
// `guardObject` guards a unit: the guard point follows it.
// Guard Area (the 2050 game, `radius` in the argument; not in EA): the guard point is the centre of a circle. The unit walks to a random point inside it, stands a few seconds, walks to another
// (a patrol drawn from the sim's rng), engages an enemy inside the circle or within its own weapon range, chases it at most `zoneChaseMargin` past the edge, then goes back to roaming.
// Retaliation (EA `AIGuardRetaliate.cpp`, `ActiveBody::attemptDamage`'s friends call): the same machine started on the aggressor, at the unit's own position: it goes straight to the
// outer phase after the aggressor, walks back to its post, and then leaves the machine (AI idle) instead of staying on guard.

import type { GuardMode, HashWriter, SimObject, Vec2 } from '../../contracts';
import { hasStatus } from '../../core/status';
import { dist2dSq } from '../../math/vec';
import type { AiEnv, AiState, StateResult } from '../machine';
import { CONTINUE, FAILURE, SUCCESS, holdPosition, isAlive } from '../machine';
import { Engagement, repickOn } from './attack';
import { scanFor } from '../../combat/threat';
import type { ExitConditions } from './attack';
import { issueMove } from './moveTo';
import { persistClasses } from '../../persist/registry';
import { extendedRetaliation } from '../retaliate';

/** 2050 retaliation: how far past the aggressor's distance at the start of the chase the unit keeps after it before giving up. */
const RETALIATION_CHASE_MARGIN = 60;

export interface GuardArg { at?: Vec2; object?: number; mode?: GuardMode; /** Guard Area: the circle's radius around `at`. */ radius?: number; /** Retaliation: the unit that hurt a friend, to fight first. */ aggressor?: number }

type Phase = 'idle' | 'inner' | 'outer' | 'return';
const PHASES: readonly Phase[] = ['idle', 'inner', 'outer', 'return'];

/** EA moves the guard point of an object guard when the guardee moved more than two cells (20 units). */
const GUARDEE_MOVE_SQ = 4 * 10 * 10;

/** Guard Area: a roaming unit stands this many ticks (30 per second) at each point it reaches, drawn between the two. */
export const ZONE_DWELL_MIN = 60;
export const ZONE_DWELL_MAX = 210;
/** Guard Area: the roam points lie within this share of the radius, so a unit's body stays inside the circle. */
const ZONE_ROAM_SHARE = 0.85;
/** Guard Area: how far past the circle's edge a unit follows an enemy (half the radius, between 40 and 100 world units). */
export function zoneChaseMargin(radius: number): number {
  return Math.min(100, Math.max(40, radius * 0.5));
}

export class GuardState implements AiState {
  readonly name = 'guard' as const;
  readonly engagement = new Engagement();
  private phase: Phase = 'idle';
  private point: Vec2 = { x: 0, y: 0 };
  private guardee: number | null = null;
  private guardeePoint: Vec2 = { x: 0, y: 0 };
  private nemesis: number | null = null;
  private mode: GuardMode = 'normal';
  /** Guard Area: the circle's radius around `point` (0 for a plain guard), the roam point being walked to and the tick of the next walk. */
  private radius = 0;
  private dest: Vec2 = { x: 0, y: 0 };
  private nextRoam = 0;
  /** Retaliation: started on an aggressor; the machine ends (AI idle) once the unit is back at its post. */
  private retaliate = false;
  private done = false;

  /** GLA milestone (`transferAttack`): the nemesis the guard is chasing follows the transfer. */
  transferAttack(from: number, to: number): void {
    if (this.nemesis === from) this.nemesis = to;
  }

  private nextScan = 0;
  private exit_: ExitConditions = { center: null, radiusSq: 0, giveUpTick: null };

  enter(env: AiEnv, arg: unknown): StateResult {
    const a = arg as GuardArg;
    this.guardee = a.object ?? null;
    this.mode = a.mode ?? 'normal';
    this.radius = a.radius ?? 0;
    this.retaliate = a.aggressor !== undefined;
    this.done = false;
    if (this.guardee !== null) {
      const o = env.world.get(this.guardee);
      if (o === undefined) return FAILURE;
      this.point = { x: o.pos.x, y: o.pos.y };
    } else {
      this.point = { ...(a.at as Vec2) };
    }
    this.guardeePoint = { ...this.point };
    this.nemesis = null;
    if (a.aggressor !== undefined) {
      this.nemesis = a.aggressor;
      this.startOuter(env);
      return CONTINUE;
    }
    // EA's machine runs inner -> outer -> return before it idles (AIGuard.cpp:182-192): with no enemy at hand the unit WALKS to the guard point, and only then holds it.
    // (Starting at idle left a unit ordered to guard a spot standing where it was.)
    this.startReturn(env);
    return CONTINUE;
  }

  private innerRange(env: AiEnv): number {
    if (this.radius > 0) return this.radius;
    return env.vision() * env.world.gameData.guardInnerModifierHuman;
  }

  private outerRange(env: AiEnv): number {
    if (this.radius > 0) return this.radius + zoneChaseMargin(this.radius);
    return env.vision() * env.world.gameData.guardOuterModifierHuman;
  }

  private center(env: AiEnv): Vec2 {
    if (this.guardee !== null) {
      const o = env.world.get(this.guardee);
      if (o !== undefined) return { x: o.pos.x, y: o.pos.y };
    }
    return this.point;
  }

  private toIdle(env: AiEnv): void {
    if (this.retaliate) this.done = true;
    this.phase = 'idle';
    holdPosition(env);
    this.nextScan = env.tick + env.world.rng.int(0, env.world.gameData.guardEnemyScanTicks);
    if (this.radius > 0) this.nextRoam = env.tick + env.world.rng.int(ZONE_DWELL_MIN, ZONE_DWELL_MAX);
  }

  /** Guard Area: a point of the circle, by rejection sampling in its bounding square (no trigonometry), from the sim's rng. */
  private pickRoamPoint(env: AiEnv): Vec2 {
    const r = this.radius * ZONE_ROAM_SHARE;
    const rng = env.world.rng;
    for (let i = 0; i < 8; i++) {
      const x = rng.real(-r, r);
      const y = rng.real(-r, r);
      if (x * x + y * y <= r * r) return { x: this.point.x + x, y: this.point.y + y };
    }
    return { x: this.point.x, y: this.point.y };
  }

  /** Closest attackable enemy of the guard point within the inner range (EA `lookForInnerTarget`). */
  private lookForInnerTarget(env: AiEnv): boolean {
    const weapons = env.weapons(); // persist: transient - read by the scan filters below, within this call only
    if (weapons === undefined) return false;
    const c = this.center(env);
    let found: SimObject | null = scanFor(
      env.world,
      env.obj,
      { x: c.x, y: c.y, z: 0 },
      this.innerRange(env),
      (o) =>
        o.id !== env.obj.id &&
        env.world.relationship(env.obj.owner, o.owner) === 'enemies' &&
        isAlive(env.world, o.id) &&
        weapons.chooseFor({ kind: 'object', id: o.id }) !== null &&
        (this.mode !== 'flyingUnitsOnly' || hasStatus(o.status, 'airborneTarget')),
    ); // a 2050 unit ranks by threat, then distance
    if (found === null && this.radius > 0) {
      // Guard Area: an enemy within reach of this unit's own weapon counts too, wherever the unit stands in the circle
      const reach = weapons.maxRange();
      const outer = this.outerRange(env);
      const outerSq = outer * outer;
      found = scanFor(
        env.world,
        env.obj,
        { x: env.obj.pos.x, y: env.obj.pos.y, z: 0 },
        reach,
        (o) =>
          o.id !== env.obj.id &&
          env.world.relationship(env.obj.owner, o.owner) === 'enemies' &&
          isAlive(env.world, o.id) &&
          weapons.chooseFor({ kind: 'object', id: o.id }) !== null &&
          dist2dSq(o.pos.x, o.pos.y, c.x, c.y) <= outerSq,
      );
    }
    if (found === null) return false;
    this.nemesis = found.id;
    return true;
  }

  /**
   * Leaving the walk back to the post (or the approach of the last engagement) for a fight: EA's states stop the unit on exit (`AIGuardInnerState::onEnter` starts from a halted
   * unit). An engagement that begins with its target already in range never sets a goal of its own, so without this the unit kept walking to its post with the enemy in range,
   * and a moving unit does not fire: "stuck walking away and not firing" (report 20261031-195418).
   */
  private startFight(env: AiEnv): void {
    holdPosition(env);
  }

  private startInner(env: AiEnv): void {
    this.startFight(env);
    this.phase = 'inner';
    const c = this.center(env);
    const r = this.innerRange(env);
    this.exit_ = { center: c, radiusSq: r * r, giveUpTick: null };
    if (this.nemesis === null || !this.engagement.start(env, { kind: 'object', id: this.nemesis }, { canPursue: true, exit: this.exit_, ...(repickOn(env) ? { repick: true } : {}) })) {
      this.startOuter(env);
    }
  }

  private startOuter(env: AiEnv): void {
    // "patrol" mode does not follow targets outside the guard area (AIGuardOuterState::onEnter, AIGuard.cpp:512)
    if (this.mode === 'withoutPursuit') { this.startReturn(env); return; }
    this.startFight(env);
    this.phase = 'outer';
    const c = this.center(env);
    let r = this.outerRange(env);
    // 2050 retaliation: the aggressor was picked by the retaliation reach (ai/retaliate.ts), which can lie beyond this unit's own outer range; the chase must not end before it starts.
    if (this.retaliate && extendedRetaliation(env.world, env.obj) && this.nemesis !== null) {
      const n = env.world.get(this.nemesis);
      if (n !== undefined) r = Math.max(r, Math.sqrt(dist2dSq(n.pos.x, n.pos.y, c.x, c.y)) + RETALIATION_CHASE_MARGIN);
    }
    this.exit_ = { center: c, radiusSq: r * r, giveUpTick: env.tick + env.world.gameData.guardChaseTicks };
    if (this.nemesis === null || !isAlive(env.world, this.nemesis) || !this.engagement.start(env, { kind: 'object', id: this.nemesis }, { canPursue: true, exit: this.exit_, ...(repickOn(env) ? { repick: true } : {}) })) {
      this.startReturn(env);
    }
  }

  private startReturn(env: AiEnv): void {
    this.phase = 'return';
    this.nemesis = null;
    this.engagement.stop(env);
    this.nextScan = env.tick + env.world.rng.int(0, env.world.gameData.guardEnemyReturnScanTicks);
    const c = this.center(env);
    this.point = this.guardee === null ? this.point : c;
    if (this.radius > 0) this.dest = this.pickRoamPoint(env);
    issueMove(env, this.radius > 0 ? this.dest : this.guardee === null ? this.point : c);
  }

  update(env: AiEnv): StateResult {
    if (this.done) return SUCCESS;
    switch (this.phase) {
      case 'idle': {
        if (env.tick < this.nextScan) return this.nextScan - env.tick;
        this.nextScan = env.tick + env.world.gameData.guardEnemyScanTicks;
        if (this.lookForInnerTarget(env)) {
          this.startInner(env);
          return CONTINUE;
        }
        if (this.radius > 0 && env.tick >= this.nextRoam) {
          this.startReturn(env);
          return CONTINUE;
        }
        if (this.guardee !== null) {
          const o = env.world.get(this.guardee);
          if (o === undefined || !isAlive(env.world, this.guardee)) return FAILURE;
          if (dist2dSq(o.pos.x, o.pos.y, this.guardeePoint.x, this.guardeePoint.y) > GUARDEE_MOVE_SQ) {
            this.guardeePoint = { x: o.pos.x, y: o.pos.y };
            this.startReturn(env);
            return CONTINUE;
          }
        }
        return Math.max(1, this.nextScan - env.tick);
      }
      case 'inner':
        if (this.engagement.update(env) === 'continue') return CONTINUE;
        this.startOuter(env);
        return CONTINUE;
      case 'outer': {
        // While the target stays within the inner range the give-up clock restarts (EA AIGuardOuterState::update).
        const t = this.engagement.target;
        if (t !== null && t.kind === 'object') {
          const o = env.world.get(t.id);
          const c = this.center(env);
          const r = this.innerRange(env);
          if (o !== undefined) {
            this.exit_.center = c;
            if (dist2dSq(o.pos.x, o.pos.y, c.x, c.y) <= r * r) this.exit_.giveUpTick = env.tick + env.world.gameData.guardChaseTicks;
          }
        }
        if (this.engagement.update(env) === 'continue') return CONTINUE;
        this.startReturn(env);
        return CONTINUE;
      }
      case 'return': {
        if (env.tick >= this.nextScan) {
          this.nextScan = env.tick + env.world.gameData.guardEnemyReturnScanTicks;
          if (this.lookForInnerTarget(env)) {
            this.startInner(env);
            return CONTINUE;
          }
        }
        const loco = env.loco();
        if (loco === undefined) {
          this.toIdle(env);
          return CONTINUE;
        }
        const s = loco.state();
        if (s === 'arrived' || s === 'unreachable') {
          this.toIdle(env);
          return CONTINUE;
        }
        if (s === 'idle') issueMove(env, this.radius > 0 ? this.dest : this.center(env));
        return CONTINUE;
      }
    }
  }

  exit(env: AiEnv): void {
    this.retaliate = false;
    this.done = false;
    this.radius = 0;
    this.engagement.stop(env);
    holdPosition(env);
  }

  writeHash(h: HashWriter): void {
    h.u8(PHASES.indexOf(this.phase));
    if (this.retaliate) h.u8(3); // written only for a retaliating guard, so every other world hashes as before
    if (this.mode !== 'normal') h.u8(this.mode === 'withoutPursuit' ? 1 : 2);
    h.f64(this.point.x);
    h.f64(this.point.y);
    if (this.radius > 0) { // a Guard Area only, so every other world hashes as before
      h.u8(4);
      h.f64(this.radius);
      h.f64(this.dest.x);
      h.f64(this.dest.y);
      h.f64(this.nextRoam);
    }
    h.f64(this.guardee ?? 0);
    h.f64(this.guardeePoint.x);
    h.f64(this.guardeePoint.y);
    h.f64(this.nemesis ?? 0);
    h.f64(this.nextScan);
    h.f64(this.exit_.radiusSq);
    h.f64(this.exit_.giveUpTick ?? -1);
    this.engagement.writeHash(h);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(GuardState);
