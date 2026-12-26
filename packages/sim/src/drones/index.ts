// Owner: WP-C (Milestone 6b). The slaved framework (EA `SlavedUpdate`, SlavedUpdate.cpp:64-751): a drone, or any object made by a master (an OCL `createObject`, `spawn`), follows it, guards its
// area, flies to its master's target and destination, repairs it, and is freed or crashes when the master is gone. Fills `slots.slaved`; the OCL runtime's `enslave` seam
// (`ocl/runtime.ts`, ObjectCreationList.cpp:1009) and `ocl/spawn.ts` call `onEnslave`. Spec: docs/components/slaved.md. The M8 Drone Operator's hook is documented there.
// Deviations: the arm's model conditions are presentation (the repair state machine keeps EA's timings); the prone reaction (`onSlaverDamage`) and the stealth grant belong to GLA / WP-B.

import type { SlavedConfig } from '@threat-command/packs/sim';
import { disabledBit } from '@threat-command/packs/sim';
import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, HashWriter, ObjectId, SimObject, SlavedSlot, Sleep, UpdateContext, Vec2, World } from '../contracts';
import { circleDistance2d, circleToPoint2d } from '../combat/geom';
import { auraCovers } from '../combat/aura';
import { DAMAGE_HEALING, makeDamageInfo } from '../combat/damage';
import { bodyOf, moduleKey, weaponsOf } from '../combat/slots';
import { setStatus } from '../core/status';
import { spawnOf } from '../ocl/spawnSlaves';
import { effectivelyDead, liveObject } from '../specialAbility/busy';
import { cos, hypot, sin } from '../math/dmath';
import { persistClasses } from '../persist/registry';

/** The config after `convertUnits`: `repairMinReadyTimeMs` ... are ticks, `repairWhenBelowHealthPercent` a fraction. */
export type SlavedRuntimeConfig = Omit<SlavedConfig, 'repairMinReadyTimeMs' | 'repairMaxReadyTimeMs' | 'repairMinWeldTimeMs' | 'repairMaxWeldTimeMs' | 'repairWhenBelowHealthPercent'> & {
  repairMinReadyTimeTicks: number; repairMaxReadyTimeTicks: number; repairMinWeldTimeTicks: number; repairMaxWeldTimeTicks: number; repairWhenBelowHealthFraction: number;
};

/** EA `SLAVED_UPDATE_RATE` (LOGICFRAMES_PER_SECOND / 4, integer division): ticks between decisions while not repairing. */
export const SLAVED_UPDATE_RATE = 7;
/** EA `STRAY_MULTIPLIER`: a slave farther than this many guard ranges from its master goes home whatever it is doing. */
const STRAY_MULTIPLIER = 2;
/** EA `CLOSE_ENOUGH`: an idle slave within this of its guard point stays where it is. */
const CLOSE_ENOUGH = 15;
/** EA `closeEnough` for the repair: within 12 units of the master. */
const REPAIR_REACH = 12;

// EA `RepairStates`.
const R_NONE = 0;
const R_UNPACKING = 1;
const R_READY = 2;
const R_EXTENDING = 3;
const R_WELDING = 4;
const R_RETRACTING = 5;
const R_PACKING = 6;

/** The slaved module of an object, or undefined (the M8 spawn hook and the tests use it). */
export function slavedOf(o: SimObject): Slaved | undefined {
  return o.components.find((c): c is Slaved => c.type === 'slaved');
}

/** The live objects whose slaved module names `master`, in ascending id. */
export function slavesOf(world: World, master: SimObject): SimObject[] {
  return world.objects().filter((o) => !effectivelyDead(o) && o.slots.slaved?.master === master.id);
}

export class Slaved implements Component, SlavedSlot {
  readonly type = 'slaved';
  private slaver: ObjectId = 0;
  private offsetX = 0;
  private offsetY = 0;
  private framesToWait = 0;
  private repairState = R_NONE;
  private repairing = false;
  /** This slave was sent at its master's victim by `fireAt` (so it stands down when the master does). */
  private firing = false;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: SlavedRuntimeConfig, private readonly world: World) {}

  get master(): ObjectId | null {
    return this.slaver === 0 ? null : this.slaver;
  }

  /** Where this drone stands from its pinned point (read by the master's other drones, `pickOffset`). */
  currentOffset(): Vec2 {
    return { x: this.offsetX, y: this.offsetY };
  }

  /**
   * Sets the offset a drone aims for at `radius` from its pinned point, at the angle `a` that was drawn for it (EA draws one random angle per decision, and the draw is kept). A 2050
   * drone whose spot would lie within a body width of another drone of the same master (the ring is small, a random angle often lands beside a sibling) is turned to the nearest of
   * sixteen angles where it does not, so a swarm that comes home, or goes out to a target, does not fly in a heap; with no such angle it takes the roomiest. Zero Hour's drones
   * keep their drawn angle.
   */
  private pickOffset(a: number, radius: number): void {
    const { world, obj } = this;
    let best = a;
    if (obj.template.id.startsWith('u2050.') && this.slaver !== 0) {
      const master = world.get(this.slaver);
      const kin = master === undefined ? [] : slavesOf(world, master).filter((o) => o !== obj);
      const gap = (obj.geometry.majorRadius * 2) * 1.4;
      const roomAt = (angle: number): number => {
        const x = radius * cos(angle);
        const y = radius * sin(angle);
        let room = Infinity;
        for (const o of kin) {
          const w = (o.slots.slaved as Slaved).currentOffset();
          room = Math.min(room, hypot(w.x - x, w.y - y));
        }
        return room;
      };
      let roomiest = -1;
      for (let k = 0; k < 16; k++) {
        const angle = a + (k * 2 * Math.PI) / 16;
        const room = roomAt(angle);
        if (room >= gap) {
          best = angle;
          roomiest = Infinity;
          break;
        }
        if (room > roomiest) {
          roomiest = room;
          best = angle;
        }
      }
    }
    this.offsetX = radius * cos(best);
    this.offsetY = radius * sin(best);
  }

  /** EA `onEnslave` -> `startSlavedEffects`. */
  onEnslave(master: SimObject | null): void {
    if (master === null) return;
    this.slaver = master.id;
    // "Decide where our pinned stray point is"
    const a = this.world.rng.real(0, 2 * Math.PI);
    this.pickOffset(a, this.cfg.guardMaxRange);
    setStatus(this.obj.status, 'unselectable', true); // "mark selves as not selectable"
    this.world.wake(this.obj, this);
  }

  /** EA `stopSlavedEffects`. */
  private stopEffects(): void {
    this.slaver = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    setStatus(this.obj.status, 'unselectable', false);
    this.world.setDisabled(this.obj, 'held', false);
  }

  update(ctx: UpdateContext): Sleep {
    const { world } = ctx;
    const me = this.obj;
    const cfg = this.cfg;
    if (this.repairState !== R_NONE && this.framesToWait > 0) this.framesToWait--;
    if (this.slaver === 0) return SLEEP_FOREVER; // freed, or not enslaved yet (`onEnslave` wakes it)
    const ai = me.slots.ai;
    const loco = me.slots.locomotion;
    if (ai === undefined || loco === undefined) return SLEEP_FOREVER;

    const master = liveObject(world, this.slaver);
    if (master === undefined || isUnmanned(master)) {
      this.stopEffects();
      // "Killing is lame. Let's disable the drone so it crashes instead": an unmanned drone falls and dies on the ground; a slaved object that is not a flyer is just freed.
      world.setDisabled(me, 'unmanned', true);
      ai.stop();
      if (me.template.kinds.includes('drone') || me.layer === 'air') bodyOf(me)?.kill(null);
      return SLEEP_FOREVER;
    }
    if (world.relationship(master.owner, me.owner) !== 'allies') world.changeOwner(me, master.owner, 'defect'); // "slaver must have been hijacked or something.. we will join his team"
    if (cfg.stayOnSameLayerAsMaster) me.layer = master.layer;

    // "Clear the drone spotting bonus to the master. Up to the drone to satisfy the conditions to set it again for the next update."
    weaponsOf(master)?.setBonusCondition('droneSpotting', false);

    const goal = master.slots.ai?.goal();
    let target = goal !== undefined && goal.kind === 'attackObject' ? liveObject(world, goal.target) : undefined;
    if (cfg.fireAtMasterTarget === true && target === undefined) {
      // 2050: a master that is engaging something on its own (an idle unit that acquired a target) is attacking it as much as one that was ordered to
      const v = master.slots.ai?.engagedVictim?.() ?? master.slots.ai?.currentVictim?.() ?? null;
      if (v !== null && v.kind === 'object') target = liveObject(world, v.id);
    }

    // The master's health matters only to a slave that can repair (EA: 100 otherwise).
    let healthPercent = 100;
    if (cfg.repairRatePerSecond > 0) {
      const body = bodyOf(master);
      if (body !== undefined) healthPercent = Math.trunc((body.health / body.maxHealth) * 100);
    }

    if (healthPercent <= Math.round(cfg.repairWhenBelowHealthFraction * 100)) {
      this.doRepair(master, ai, healthPercent);
      return 1; // 1ST PRIORITY: repair the master
    }
    // 2050 Mesh (docs/components/mesh.md): an armed slave that stands outside every joined aura stands down and flies home to its master.
    if (cfg.attackWithinAura === true && !auraCovers(world, me.owner, me.pos)) {
      this.endRepair();
      this.firing = false;
      const home: Vec2 = { x: master.pos.x + this.offsetX, y: master.pos.y + this.offsetY };
      if (hypot(home.x - me.pos.x, home.y - me.pos.y) > CLOSE_ENOUGH) ai.moveTo(home);
      else if (!ai.isIdle()) ai.stop();
      return this.nextWake();
    }
    if (cfg.attackRange > 0 && target !== undefined) {
      this.endRepair();
      if (cfg.fireAtMasterTarget === true && this.fireAt(target, ai)) return this.nextWake(); // 2ND PRIORITY: shoot the master's victim
      this.doAttack(master, target, ai); // 2ND PRIORITY: fly to the master's victim
      return this.nextWake();
    }
    if (this.firing) {
      // the master has nothing to shoot any more: "orderSlavesToGoIdle", then the guard below brings the slave home
      this.firing = false;
      ai.stop();
    }
    if (cfg.scoutRange > 0) {
      const path = master.slots.locomotion?.path();
      const last = path !== undefined && path.length > 0 && master.slots.locomotion?.state() === 'moving' ? path[path.length - 1] : undefined;
      if (last !== undefined) {
        const far = circleToPoint2d(master, last);
        if (far > cfg.guardMaxRange * 0.5) {
          this.endRepair();
          this.doScout(master, { x: last.x, y: last.y }, ai); // 3RD PRIORITY: hover above the master's destination
          return this.nextWake();
        }
      }
    }
    if (healthPercent < 100) {
      this.doRepair(master, ai, healthPercent); // 3RD PRIORITY: repair the master (idle)
      return 1;
    }
    // update our "pinned" location based on where our master is
    const pinned: Vec2 = { x: master.pos.x + this.offsetX, y: master.pos.y + this.offsetY };
    if (cfg.guardMaxRange > 0) {
      const dx = pinned.x - me.pos.x;
      const dy = pinned.y - me.pos.y;
      if (ai.isIdle() && Math.sqrt(dx * dx + dy * dy) > CLOSE_ENOUGH) {
        this.endRepair();
        this.doGuard(pinned, ai); // 3RD PRIORITY: guard the master's area
      } else if (hypot(master.pos.x - me.pos.x, master.pos.y - me.pos.y) > STRAY_MULTIPLIER * cfg.guardMaxRange) {
        this.endRepair();
        this.doGuard(pinned, ai); // "I'm too far away, no matter what I'm doing."
      }
    }
    return this.nextWake();
  }

  private nextWake(): Sleep {
    return this.repairState === R_NONE ? SLAVED_UPDATE_RATE : 1;
  }

  /**
   * An armed slave (the Conductor's swarm drones, the Strike and Repair escort drones) fires at its master's victim: EA orders slaves without free will to attack
   * what the master was ordered to attack (`SpawnBehavior::orderSlavesToAttackTarget`, AIGroup.cpp:2181). The sim has no such order, so the slave takes it from its master's goal.
   * False when the slave cannot hurt the target (no weapon, or one that does not reach this kind of target): it flies to it instead, as EA's unarmed scouts do.
   */
  private fireAt(target: SimObject, ai: NonNullable<SimObject['slots']['ai']>): boolean {
    if (weaponsOf(this.obj)?.chooseFor({ kind: 'object', id: target.id }) == null) return false;
    const goal = ai.goal();
    if (!(goal.kind === 'attackObject' && goal.target === target.id)) ai.attackObject(target.id);
    this.firing = true;
    return true;
  }

  /** EA `doAttackLogic` (:290). */
  private doAttack(master: SimObject, target: SimObject, ai: NonNullable<SimObject['slots']['ai']>): void {
    const { cfg, obj: me, world } = this;
    const dist = circleToPoint2d(me, target.pos);
    let ax: number;
    let ay: number;
    if (dist > cfg.attackRange) {
      // "The distance is too far, so calculate the best allowable position": attackRange from the master toward the target
      const vx = target.pos.x - master.pos.x;
      const vy = target.pos.y - master.pos.y;
      const len = hypot(vx, vy) || 1;
      ax = master.pos.x + (vx / len) * cfg.attackRange;
      ay = master.pos.y + (vy / len) * cfg.attackRange;
    } else {
      ax = target.pos.x;
      ay = target.pos.y;
    }
    if (cfg.attackWanderRange > 0) {
      const a = world.rng.real(0, 2 * Math.PI);
      this.pickOffset(a, cfg.attackWanderRange);
      ax += this.offsetX;
      ay += this.offsetY;
    }
    ai.moveTo({ x: ax, y: ay });
    if (dist < cfg.distToTargetToGrantRangeBonus) weaponsOf(master)?.setBonusCondition('droneSpotting', true); // "grant our master extended weapon range!"
  }

  /** EA `doScoutLogic` (:354). */
  private doScout(master: SimObject, dest: Vec2, ai: NonNullable<SimObject['slots']['ai']>): void {
    const { cfg, obj: me, world } = this;
    const dist = circleToPoint2d(me, { x: dest.x, y: dest.y, z: 0 });
    let sx: number;
    let sy: number;
    if (dist > cfg.scoutRange) {
      const vx = dest.x - master.pos.x;
      const vy = dest.y - master.pos.y;
      const len = hypot(vx, vy) || 1;
      sx = master.pos.x + (vx / len) * cfg.scoutRange;
      sy = master.pos.y + (vy / len) * cfg.scoutRange;
    } else {
      sx = dest.x;
      sy = dest.y;
    }
    if (cfg.scoutWanderRange > 0) {
      const a = world.rng.real(0, 2 * Math.PI);
      this.pickOffset(a, cfg.scoutWanderRange);
      sx += this.offsetX;
      sy += this.offsetY;
    }
    ai.moveTo({ x: sx, y: sy });
  }

  /** EA `doGuardLogic` (:410): with a wander range the point is re-drawn on the guard-range circle (EA uses `GuardMaxRange` here, not the wander range). */
  private doGuard(pinned: Vec2, ai: NonNullable<SimObject['slots']['ai']>): void {
    const { cfg, world } = this;
    let px = pinned.x;
    let py = pinned.y;
    if (cfg.guardWanderRange > 0) {
      const a = world.rng.real(0, 2 * Math.PI);
      this.pickOffset(a, cfg.guardMaxRange);
      px += this.offsetX;
      py += this.offsetY;
    }
    ai.moveTo({ x: px, y: py });
  }

  /** EA `doRepairLogic` (:437). */
  private doRepair(master: SimObject, ai: NonNullable<SimObject['slots']['ai']>, _healthPercent: number): void {
    const { cfg, obj: me } = this;
    const closeEnough = circleDistance2d(me, master) < REPAIR_REACH;
    if (closeEnough) {
      switch (this.repairState) {
        case R_NONE:
          this.setRepairState(R_READY);
          break;
        case R_READY:
        case R_EXTENDING:
          if (this.framesToWait === 0) this.setRepairState(R_WELDING);
          break;
        case R_UNPACKING:
        case R_WELDING:
        case R_RETRACTING:
          if (this.framesToWait === 0) this.setRepairState(R_READY);
          break;
        default:
          break;
      }
    } else {
      this.repairing = false;
      ai.moveTo({ x: master.pos.x, y: master.pos.y }); // too far to repair: get closer (the altitude is the locomotor's)
      if (this.framesToWait === 0) this.setRepairState(R_READY);
    }
    if (closeEnough && this.repairing) {
      bodyOf(master)?.attemptDamage(makeDamageInfo({ source: me.id, sourcePlayer: me.owner, damageType: DAMAGE_HEALING, deathType: 'none', amount: cfg.repairRatePerSecond / 30 }));
    }
  }

  /** EA `endRepair` (:523). */
  private endRepair(): void {
    if (this.repairState !== R_NONE) {
      this.repairState = R_NONE;
      this.framesToWait = SLAVED_UPDATE_RATE;
      this.repairing = false;
    }
    this.obj.slots.locomotion?.useSet('normal');
  }

  /** EA `setRepairState` (:565): the frames are EA's; the arm's animation is presentation. */
  private setRepairState(next: number): void {
    const { cfg, world } = this;
    if (next === this.repairState) return;
    switch (next) {
      case R_UNPACKING:
      case R_PACKING:
        this.framesToWait = 15;
        break;
      case R_READY:
        switch (this.repairState) {
          case R_NONE:
            this.repairState = R_UNPACKING; // "We're not in a repair state -- so assume we need to unpack"
            this.framesToWait = 15;
            break;
          case R_WELDING:
            this.repairState = R_RETRACTING; // "retract before going into ready state"
            this.framesToWait = 5;
            this.moveToNewRepairSpot();
            break;
          default:
            this.repairState = R_READY;
            this.framesToWait = world.rng.int(cfg.repairMinReadyTimeTicks, Math.max(cfg.repairMinReadyTimeTicks, cfg.repairMaxReadyTimeTicks));
            break;
        }
        break;
      case R_WELDING:
        if (this.repairState === R_READY) {
          this.repairState = R_EXTENDING;
          this.framesToWait = 5;
        } else {
          this.repairState = R_WELDING;
          this.framesToWait = world.rng.int(cfg.repairMinWeldTimeTicks, Math.max(cfg.repairMinWeldTimeTicks, cfg.repairMaxWeldTimeTicks));
          this.repairing = true; // "Don't actually start healing until we fire our first sparks"
        }
        break;
      default:
        break;
    }
  }

  /** EA `moveToNewRepairSpot` (:674): a new point on the repair-range circle around the master, flown to with the panic locomotor set. */
  private moveToNewRepairSpot(): void {
    const master = liveObject(this.world, this.slaver);
    const ai = this.obj.slots.ai;
    if (master === undefined || ai === undefined || this.cfg.repairRange <= 0) return;
    const a = this.world.rng.real(0, 2 * Math.PI);
    this.obj.slots.locomotion?.useSet('panic');
    ai.moveTo({ x: master.pos.x + this.cfg.repairRange * cos(a), y: master.pos.y + this.cfg.repairRange * sin(a) });
  }

  /** EA `onSlaverDie`: the master died (it told us): stop following it. */
  onSlaverDie(): void {
    this.stopEffects();
  }

  /** A dying slave tells its master's spawn module at once, so the replacement delay counts from the death (EA `Object::onDie` -> `onSpawnDeath`). */
  onDie(): void {
    setStatus(this.obj.status, 'unselectable', false);
    const master = this.world.get(this.obj.producer ?? this.slaver);
    spawnOf(master)?.onSpawnDeath(this.obj.id);
  }

  writeHash(h: HashWriter): void {
    h.u32(this.slaver);
    h.f64(this.offsetX);
    h.f64(this.offsetY);
    h.i32(this.framesToWait);
    h.u8(this.repairState);
    h.bool(this.repairing);
    if (this.cfg.fireAtMasterTarget === true) h.bool(this.firing); // 2050 only: Zero Hour's hash is unchanged
  }
}

const UNMANNED_BIT = 1 << disabledBit('unmanned');
/** EA `isDisabledByType(DISABLED_UNMANNED)`: a sniped vehicle is as good as dead to its slaves. */
function isUnmanned(o: SimObject): boolean {
  return ((o.disabled[0] ?? 0) & UNMANNED_BIT) !== 0;
}

export const slavedFactory: ComponentFactory = {
  type: 'slaved',
  phase: 'normal',
  status: 'ported',
  // EA: a slave keeps working while it is held (`getDisabledTypesToProcess` is default none for SlavedUpdate); a disabled drone sleeps in place.
  create(obj, config, ctx): Component {
    const s = new Slaved(moduleKey(obj, ctx, 'slaved'), obj, config as SlavedRuntimeConfig, ctx.world);
    obj.slots.slaved = s;
    return s;
  },
};

export const droneFactories: readonly ComponentFactory[] = [slavedFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Slaved);
