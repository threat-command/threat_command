// Owner: WP-A (Milestone 6b). The Neutron Missile and what comes with it (docs/components/superweapons.md):
//   missileLauncherBuilding   EA `MissileLauncherBuildingUpdate.cpp`: the launcher's silo doors open `DoorOpenTime` before the power is ready, wait `DoorWaitOpenTime` after it is used, and close
//   neutronMissile            EA `NeutronMissileUpdate.cpp`: the projectile. Up out of the silo on a fixed climb curve, a straight run, a turn toward a point `TargetFromDirectlyAbove` over the
//                             target, then straight down onto it at half speed (no locomotor: a force-and-damping flight of its own)
//   slowDeath.neutronMissile  EA `NeutronMissileSlowDeathBehavior`: up to nine blasts (inner radius full damage, falling to a minimum at the outer radius), each at its own delay after the death
//   neutronBlast              EA `NeutronBlastBehavior`: when the object dies, infantry within the radius die, containers' passengers die, vehicles lose their crews and go neutral (the Nuke Cannon shell)
// The weapon that carries the missile is the launcher's `NeutronMissileWeapon` through the OCL `FireWeapon` step; the missile is a `projectile` slot (`LaunchableProjectile`).
// Differences from EA, in the spec: the scorch marks, the FX and the push force are presentation (EA comments the push force out); the topple of trees is not ported; a blast fires when its
// delay in ticks has been reached (EA: strictly passed in real frames, which is the same except for a whole-frame delay, where EA waits one frame more); a missile that dies on its
// way down (HeightDie) stops where it died (EA keeps flying a few frames until it is below the terrain).

import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, PowerSlot, SimObject, Sleep, UpdateContext, Vec3, WeaponDef, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { makeDamageInfo } from '../combat/damage';
import { claimDeath, isDieApplicable } from '../combat/death/common';
import type { DieMuxConfig } from '../combat/death/common';
import { boundingSphereRadius } from '../spatial/geometry';
import { bodyOf, moduleKey } from '../combat/slots';
import type { LaunchableProjectile, ProjectileLaunch } from '../combat/slots';
import { hasStatus, setCondition } from '../core/status';
import { effectivelyDead } from '../heal/wake';
import { acos, cos, sin } from '../math/dmath';
import { groundHeight, isSignificantlyAboveTerrain, placeObject } from '../ocl/runtime';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import { withState } from '../persist/registry';

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// missileLauncherBuilding

interface LauncherRuntime { specialPower: string | null; doorOpenTimeTicks: number; doorWaitOpenTimeTicks: number; doorCloseTimeTicks: number }
type Door = 'closed' | 'opening' | 'open' | 'waitingToClose' | 'closing';
const DOORS: readonly Door[] = ['closed', 'opening', 'open', 'waitingToClose', 'closing'];

export interface LauncherHandle { door(): Door }
// persist: shell - filled by the factory, so a load's rebuilt object registers its own handle
const launchers = new WeakMap<SimObject, LauncherHandle>();
export const missileLauncherOf = (obj: SimObject): LauncherHandle | undefined => launchers.get(obj);

export const missileLauncherBuildingFactory: ComponentFactory = {
  type: 'missileLauncherBuilding',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as LauncherRuntime;
    const world = ctx.world;
    const st = {
      door: 'closed' as Door,
      timeout: 0,
      timeoutState: 'closed' as Door,
      slot: null as PowerSlot | null,
    };
    const power = (): PowerSlot | null => {
      if (st.slot === null && cfg.specialPower !== null) st.slot = world.powers.slotsOf(obj).find((s) => s.def.id === cfg.specialPower) ?? null;
      return st.slot;
    };

    const switchTo = (dst: Door): void => {
      if (st.door === dst) return;
      const now = world.tick;
      const sp = power();
      for (const c of ['door1WaitingToClose', 'door1Closing', 'door1Opening', 'door1WaitingOpen']) setCondition(obj.conditions, c, false);
      switch (dst) {
        case 'closed':
          st.timeout = 0;
          st.timeoutState = 'closed';
          break;
        case 'opening':
          setCondition(obj.conditions, 'door1Opening');
          st.timeout = (sp?.readyTick() ?? 0) - 1; // fully open one tick before the power is ready
          st.timeoutState = 'open';
          break;
        case 'open':
          setCondition(obj.conditions, 'door1WaitingOpen');
          st.timeout = 0;
          st.timeoutState = 'open';
          break;
        case 'waitingToClose':
          setCondition(obj.conditions, 'door1WaitingToClose');
          st.timeout = now + cfg.doorWaitOpenTimeTicks;
          st.timeoutState = 'closing';
          break;
        case 'closing': {
          setCondition(obj.conditions, 'door1Closing');
          st.timeout = now + cfg.doorCloseTimeTicks;
          const delta = Math.trunc((sp?.readyTick() ?? now) - now); // `Int delta = getReadyFrame() - now`
          if (st.timeout > now + Math.trunc(delta / 2)) st.timeout = now + Math.trunc(delta / 2); // closed by the time half the recharge has gone
          st.timeoutState = 'closed';
          break;
        }
        default:
          break;
      }
      st.door = dst;
    };

    launchers.set(obj, { door: () => st.door });
    return withState({
      type: 'missileLauncherBuilding',
      key: moduleKey(obj, ctx, 'missileLauncherBuilding'),
      onCreate() {
        if (cfg.specialPower === null) return;
        // `initiateIntentToDoSpecialPower`: the launch makes the doors start to close after the wait
        addSpecialPowerUpdate(obj, {
          serves: (p) => p === cfg.specialPower,
          initiate: () => {
            switchTo('waitingToClose');
            return true;
          },
        });
      },
      update(): Sleep {
        if (hasStatus(obj.status, 'underConstruction')) return 1;
        const sp = power();
        if (sp === null) return 1;
        const now = world.tick;
        const readyTick = sp.readyTick();
        const whenToStartOpening = readyTick >= cfg.doorOpenTimeTicks ? readyTick - cfg.doorOpenTimeTicks : 0;
        if (st.timeout !== 0 && now > st.timeout) switchTo(st.timeoutState);
        if (st.door !== 'open' && sp.isReady()) switchTo('open'); // "had to POP the door open!"
        else if (st.door === 'closed' && now >= whenToStartOpening) switchTo('opening');
        return 1;
      },
      writeHash(h: HashWriter) {
        h.u8(DOORS.indexOf(st.door));
        h.f64(st.timeout);
        h.u8(DOORS.indexOf(st.timeoutState));
      },
    }, st);
  },
};

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// neutronMissile

interface MissileRuntime {
  distanceToTravelBeforeTurning: number;
  maxTurnRateRadPerTick: number;
  forwardDamping: number;
  relativeSpeed: number;
  targetFromDirectlyAbove: number;
  specialAccelFactor: number;
  specialSpeedTimeTicks: number;
  specialSpeedHeight: number;
  specialJitterDistance: number;
}

/** EA `STRAIGHT_DOWN_SLOW_FACTOR`. */
const STRAIGHT_DOWN_SLOW_FACTOR = 0.5;
type MissileState = 'prelaunch' | 'launch' | 'attack' | 'dead';
const MSTATES: readonly MissileState[] = ['prelaunch', 'launch', 'attack', 'dead'];

export interface NeutronMissileHandle {
  state(): MissileState;
  /** The point above the target it first flies to. */
  intermediate(): Vec3;
  reachedIntermediate(): boolean;
  /** The ground point it was fired at; null before the launch (it holds the point through its blasts). */
  aim(): Vec3 | null;
}
// persist: shell - filled by the factory, so a load's rebuilt object registers its own handle
const missiles = new WeakMap<SimObject, NeutronMissileHandle>();
export const neutronMissileOf = (obj: SimObject): NeutronMissileHandle | undefined => missiles.get(obj);

export const neutronMissileFactory: ComponentFactory = {
  type: 'neutronMissile',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as MissileRuntime;
    const world = ctx.world;
    const st = {
      state: 'prelaunch' as MissileState,
      launcher: null as ObjectId | null,
      weaponId: '',
      target: { x: 0, y: 0, z: 0 } as Vec3,
      intermed: { x: 0, y: 0, z: 0 } as Vec3,
      reached: true,
      armed: false,
      launched: false,
      aim: null as Vec3 | null,
      noTurnLeft: cfg.distanceToTravelBeforeTurning,
      vel: { x: 0, y: 0, z: 0 } as Vec3,
      dir: { x: 0, y: 0, z: 1 } as Vec3, // the missile sits on end in its silo: its nose up
      heightAtLaunch: 0,
      frameAtLaunch: 0,
    };

    const detonate = (): void => {
      bodyOf(obj)?.kill(); // kill, not destroy: its die modules run (the slow death with the blasts)
      st.state = 'dead';
    };

    const unit = (x: number, y: number, z: number): Vec3 => {
      const l = Math.sqrt(x * x + y * y + z * z);
      return l > 0 ? { x: x / l, y: y / l, z: z / l } : st.dir;
    };

    /** EA `calcTransform`: turn the heading toward the goal by at most `maxTurnRate` radians (the stock 7,200 degrees per second is 4.19 per tick, so it turns at once). */
    const turnToward = (goal: Vec3): void => {
      const want = unit(goal.x - obj.pos.x, goal.y - obj.pos.y, goal.z - obj.pos.z);
      const c = Math.max(-1, Math.min(1, st.dir.x * want.x + st.dir.y * want.y + st.dir.z * want.z));
      const angle = acos(c);
      if (Math.abs(angle) < cfg.maxTurnRateRadPerTick) {
        st.dir = want;
        return;
      }
      // rotate `dir` toward `want` by the limit about their common perpendicular (the plane of the two)
      const px = want.x - st.dir.x * c;
      const py = want.y - st.dir.y * c;
      const pz = want.z - st.dir.z * c;
      const pl = Math.sqrt(px * px + py * py + pz * pz);
      if (pl === 0) return;
      const cs = cos(cfg.maxTurnRateRadPerTick);
      const sn = sin(cfg.maxTurnRateRadPerTick);
      st.dir = unit(st.dir.x * cs + (px / pl) * sn, st.dir.y * cs + (py / pl) * sn, st.dir.z * cs + (pz / pl) * sn);
    };

    const doLaunch = (): void => {
      if (!st.launched) {
        const l = st.launcher === null ? undefined : world.get(st.launcher);
        // "if our launch vehicle is gone, destroy ourselves"
        if (l === undefined) {
          st.launcher = null;
          world.destroy(obj.id);
          return;
        }
        st.launched = true;
        if (cfg.targetFromDirectlyAbove !== 0) st.reached = false;
        st.heightAtLaunch = obj.pos.z;
        st.frameAtLaunch = world.tick;
      }
      // "fall": the launcher's velocity carries it for the tick
      placeObject(world, obj, obj.pos.x + st.vel.x, obj.pos.y + st.vel.y, obj.pos.z + st.vel.z);
      st.state = 'attack';
      st.armed = true;
    };

    const doAttack = (): void => {
      let speed = cfg.relativeSpeed;
      if (cfg.targetFromDirectlyAbove !== 0 && st.reached) speed *= STRAIGHT_DOWN_SLOW_FACTOR;
      if (!(st.noTurnLeft > 0)) turnToward(st.reached ? st.target : st.intermed); // a heading held for the first `DistanceToTravelBeforeTurning`
      const ax = speed * st.dir.x - cfg.forwardDamping * st.vel.x;
      const ay = speed * st.dir.y - cfg.forwardDamping * st.vel.y;
      const az = speed * st.dir.z - cfg.forwardDamping * st.vel.z;
      st.vel = { x: st.vel.x + ax, y: st.vel.y + ay, z: st.vel.z + az };
      const now = world.tick;
      let nx = obj.pos.x;
      let ny = obj.pos.y;
      let nz = obj.pos.z;
      if (cfg.specialSpeedTimeTicks > 0 && now <= st.frameAtLaunch + cfg.specialSpeedTimeTicks) {
        const elapsed = now - st.frameAtLaunch;
        if (elapsed < cfg.specialSpeedTimeTicks) {
          // the climb out of the silo: a fixed curve in height, whatever the dynamics say
          const timeFrac = elapsed / cfg.specialSpeedTimeTicks;
          const accelFactor = Math.max(cfg.specialAccelFactor, 0.01);
          const newZ = st.heightAtLaunch + (((accelFactor * timeFrac) * (accelFactor * timeFrac)) / accelFactor) * cfg.specialSpeedHeight;
          st.vel = { x: 0, y: 0, z: newZ - obj.pos.z };
          if (cfg.specialJitterDistance > 0) {
            // the jitter is drawn on the (client) instance matrix; its two logic-stream draws are kept so the stream stays aligned with EA's
            world.rng.real(-1, 1);
            world.rng.real(-1, 1);
          }
        }
      }
      nx += st.vel.x;
      ny += st.vel.y;
      nz += st.vel.z;
      placeObject(world, obj, nx, ny, nz);
    };

    const missile: Component & LaunchableProjectile = withState({
      type: 'neutronMissile',
      key: moduleKey(obj, ctx, 'neutronMissile'),
      get launcher() {
        return st.launcher;
      },
      get weapon() {
        return st.weaponId;
      },
      get aimPoint() {
        return st.aim;
      },
      launch(args: ProjectileLaunch) {
        st.launcher = args.launcher;
        st.weaponId = args.weapon.id;
        const l = world.get(args.launcher);
        const v = l?.slots.physics?.velocity;
        st.vel = v === undefined ? { x: 0, y: 0, z: 0 } : { x: v.x, y: v.y, z: v.z };
        const v0 = args.victim === null ? undefined : world.get(args.victim);
        st.target = v0 !== undefined ? { x: v0.pos.x, y: v0.pos.y, z: v0.pos.z } : { x: args.destination.x, y: args.destination.y, z: args.destination.z };
        // "CalcTarget will add half the target's height. But in this case, we are aiming at the ground": the point is the ground one
        st.intermed = { x: st.target.x, y: st.target.y, z: st.target.z + cfg.targetFromDirectlyAbove };
        st.aim = { ...st.target };
        st.state = 'launch';
        world.wake(obj, missile);
      },
      update(u: UpdateContext): Sleep {
        if (st.state === 'prelaunch' || st.state === 'dead' || hasStatus(obj.status, 'dying') || hasStatus(obj.status, 'destroyed')) return SLEEP_FOREVER;
        void u;
        if (!st.reached) {
          // reached the point above the target: it stands there and turns straight down at half the speed it had
          const dx = obj.pos.x - st.intermed.x;
          const dy = obj.pos.y - st.intermed.y;
          const dz = obj.pos.z - st.intermed.z;
          const bound = boundingSphereRadius(obj.geometry);
          if (dx * dx + dy * dy + dz * dz <= bound * bound) {
            st.reached = true;
            placeObject(world, obj, st.intermed.x, st.intermed.y, st.intermed.z);
            const v = Math.sqrt(st.vel.x * st.vel.x + st.vel.y * st.vel.y + st.vel.z * st.vel.z);
            st.vel = { x: 0, y: 0, z: -v * STRAIGHT_DOWN_SLOW_FACTOR };
          }
        }
        const old = { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z };
        const valid = st.state === 'attack';
        if (st.state === 'launch') doLaunch();
        else if (st.state === 'attack') doAttack();
        if (st.noTurnLeft > 0 && valid) {
          const ex = obj.pos.x - old.x;
          const ey = obj.pos.y - old.y;
          const ez = obj.pos.z - old.z;
          st.noTurnLeft -= Math.sqrt(ex * ex + ey * ey + ez * ez);
        }
        // "if we're not above the terrain, we collided with the ground"
        if (st.state === 'attack' && obj.pos.z <= groundHeight(world, obj.pos.x, obj.pos.y) && st.armed) detonate();
        return 1;
      },
      // `projectileHandleCollision`: an armed warhead blows up on a structure that is not its launcher (the weapon collides with structures)
      onCollide(c: Ctx, other: SimObject) {
        if (!st.armed || st.state === 'dead' || other.id === st.launcher) return;
        if (!other.template.kinds.includes('structure')) return;
        // EA's collision is 3-D; the collide pass is a 2-D circle test, so a warhead high above a roof (it flies in at 500) does not strike it
        if (obj.pos.z > other.pos.z + other.geometry.height + boundingSphereRadius(obj.geometry)) return;
        void c;
        detonate();
      },
      writeHash(h: HashWriter) {
        h.u8(MSTATES.indexOf(st.state));
        h.u32(st.launcher ?? 0);
        for (const v of [st.target, st.intermed, st.vel, st.dir]) {
          h.f64(v.x);
          h.f64(v.y);
          h.f64(v.z);
        }
        h.bool(st.reached);
        h.bool(st.armed);
        h.bool(st.launched);
        h.f64(st.noTurnLeft);
        h.f64(st.heightAtLaunch);
        h.f64(st.frameAtLaunch);
      },
    }, st);
    obj.slots.projectile = missile;
    missiles.set(obj, { state: () => st.state, intermediate: () => ({ ...st.intermed }), reachedIntermediate: () => st.reached, aim: () => (st.state === 'prelaunch' ? null : { ...st.target }) });
    return missile;
  },
};

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// slowDeath.neutronMissile

interface BlastRuntime {
  enabled: boolean;
  delayTicks: number;
  innerRadius: number;
  outerRadius: number;
  maxDamage: number;
  minDamage: number;
}
interface SlowDeathNeutronRuntime extends DieMuxConfig {
  destructionDelayTicks: number;
  blasts: readonly BlastRuntime[];
  ocl: { location: string; ocl: string } | null;
}

/** EA `BEGIN_MIDPOINT_RATIO` and `END_MIDPOINT_RATIO`: the midpoint effect falls between 35 % and 65 % of the death. */
const BEGIN_MIDPOINT_RATIO = 0.35;
const END_MIDPOINT_RATIO = 0.65;

export interface NeutronDeathHandle {
  activated(): boolean;
  /** The blasts done so far, by index. */
  done(): readonly boolean[];
  /** The widest blast's outer radius (0 with no blast): the ground the missile's owner may see through an enemy base shield while it flies and blasts. */
  reach(): number;
}
// persist: shell - filled by the factory, so a load's rebuilt object registers its own handle
const deaths = new WeakMap<SimObject, NeutronDeathHandle>();
export const neutronDeathOf = (obj: SimObject): NeutronDeathHandle | undefined => deaths.get(obj);

/** One blast: EA `doBlast`. The damage falls off linearly from `maxDamage` at the inner radius to `minDamage` (at least) at the outer. */
export function blastDamage(b: { innerRadius: number; outerRadius: number; maxDamage: number; minDamage: number }, dist: number): number {
  if (dist <= b.innerRadius) return b.maxDamage;
  const percent = 1 - (dist - b.innerRadius) / (b.outerRadius - b.innerRadius + 0.01);
  const amount = b.maxDamage * percent;
  return amount < b.minDamage ? b.minDamage : amount;
}

export const slowDeathNeutronMissileFactory: ComponentFactory = {
  type: 'slowDeath.neutronMissile',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: 'all',
  create(obj, config, ctx): Component {
    const cfg = config as SlowDeathNeutronRuntime;
    const world = ctx.world;
    // an empty list is EA's default ("all"), not "none"
    const filter: DieMuxConfig = {
      ...(cfg.deathTypes !== undefined && cfg.deathTypes.length > 0 ? { deathTypes: cfg.deathTypes } : {}),
      ...(cfg.veterancyLevels !== undefined && cfg.veterancyLevels.length > 0 ? { veterancyLevels: cfg.veterancyLevels } : {}),
      ...(cfg.exemptStatus !== undefined && cfg.exemptStatus.length > 0 ? { exemptStatus: cfg.exemptStatus } : {}),
      ...(cfg.requiredStatus !== undefined && cfg.requiredStatus.length > 0 ? { requiredStatus: cfg.requiredStatus } : {}),
    };
    const st = {
      activated: false,
      activation: 0,
      destruction: 0,
      midpoint: 0,
      midpointDone: false,
      completed: cfg.blasts.map(() => false) as boolean[],
    };

    const doBlast = (b: BlastRuntime): void => {
      if (!(b.outerRadius > 0)) return;
      const pos = obj.pos;
      for (const other of world.services.partition.inRange(pos, b.outerRadius, 'center2d')) {
        const dx = other.pos.x - pos.x;
        const dy = other.pos.y - pos.y;
        const dz = other.pos.z - pos.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz); // `forceVector.length()`: the 3-D distance, though the range test was 2-D
        const amount = blastDamage(b, dist);
        if (amount !== 0) bodyOf(other)?.attemptDamage(makeDamageInfo({ source: obj.id, sourcePlayer: obj.owner, damageType: 'explosion', deathType: 'exploded', amount }));
      }
    };

    const c: Component = withState({
      type: 'slowDeath.neutronMissile',
      key: moduleKey(obj, ctx, 'slowDeath.neutronMissile'),
      onDie(cx: Ctx, info: DeathInfo) {
        if (!isDieApplicable(filter, cx.self, info.damage)) return;
        if (!claimDeath(cx.self)) return;
        if (st.activated) return;
        const now = world.tick;
        const d = cfg.destructionDelayTicks;
        const lo = Math.trunc(BEGIN_MIDPOINT_RATIO * d);
        const hi = Math.trunc(END_MIDPOINT_RATIO * d);
        st.midpoint = now + (hi > lo ? world.rng.int(lo, hi) : lo);
        st.destruction = now + d;
        st.activated = true;
        st.activation = 0;
        world.wake(obj, c);
      },
      update(u: UpdateContext): Sleep {
        if (!st.activated) return SLEEP_FOREVER;
        const now = u.tick;
        // "when we become activated we want to do a few things": record the frame
        if (st.activation === 0) st.activation = now;
        for (let i = 0; i < cfg.blasts.length; i++) {
          const b = cfg.blasts[i] as BlastRuntime;
          if (!b.enabled || st.completed[i] === true) continue;
          if (now - st.activation >= b.delayTicks) {
            doBlast(b);
            st.completed[i] = true;
          }
        }
        if (!st.midpointDone && now >= st.midpoint) {
          st.midpointDone = true;
          if (cfg.ocl !== null) world.services.ocl.run(cfg.ocl.ocl, { source: obj, pos: { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z }, yaw: obj.yaw, owner: obj.owner });
        }
        if (now >= st.destruction) {
          world.destroy(obj.id);
          return SLEEP_FOREVER;
        }
        return 1;
      },
      writeHash(h: HashWriter) {
        h.bool(st.activated);
        h.f64(st.activation);
        h.f64(st.destruction);
        h.f64(st.midpoint);
        h.bool(st.midpointDone);
        for (const done of st.completed) h.bool(done);
      },
    }, st);
    deaths.set(obj, { activated: () => st.activated, done: () => [...st.completed], reach: () => cfg.blasts.reduce((m, b) => Math.max(m, b.outerRadius), 0) });
    return c;
  },
};

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// neutronBlast

interface BlastObjectRuntime { blastRadius: number; affectAirborne: boolean; affectAllies: boolean }

export const neutronBlastFactory: ComponentFactory = {
  type: 'neutronBlast',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as BlastObjectRuntime;
    const world = ctx.world;
    const toObject = (o: SimObject): void => {
      if (o === obj) return;
      if (!cfg.affectAllies && world.relationship(obj.owner, o.owner) === 'allies') return;
      if (o.template.kinds.includes('infantry')) bodyOf(o)?.kill(obj.id);
      const contain = o.slots.contain;
      if (contain !== undefined) {
        for (const id of [...contain.passengers()]) {
          const p = world.get(id);
          if (p !== undefined) bodyOf(p)?.kill(obj.id); // `killAllContained`
        }
      }
      if (o.template.kinds.includes('vehicle') && !o.template.kinds.includes('drone')) {
        if (o.template.kinds.includes('cliffJumper')) {
          bodyOf(o)?.kill(obj.id);
        } else {
          // the crew dies: the vehicle is left unmanned, stops, and belongs to nobody
          world.setDisabled(o, 'unmanned', true);
          o.slots.ai?.stop();
          world.changeOwner(o, 0, 'script');
        }
      }
    };
    return {
      type: 'neutronBlast',
      key: moduleKey(obj, ctx, 'neutronBlast'),
      onDie() {
        for (const o of world.services.partition.inRange(obj.pos, cfg.blastRadius, 'center2d', (x) => !effectivelyDead(x))) {
          if (cfg.affectAirborne || (!o.template.kinds.includes('aircraft') && !isSignificantlyAboveTerrain(world, o))) toObject(o);
        }
      },
      writeHash() {},
    };
  },
};

export const neutronFactories: readonly ComponentFactory[] = [missileLauncherBuildingFactory, neutronMissileFactory, slowDeathNeutronMissileFactory, neutronBlastFactory];
export type { WeaponDef, World };
