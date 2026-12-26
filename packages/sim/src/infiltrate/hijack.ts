// Hijack: an enemy vehicle changes owner and the Hijacker rides inside it (`infiltrate.hijack`, EA ConvertToHijackedVehicleCrateCollide.cpp:68-262) until the vehicle is gone, when the
// `hijacker` update (EA HijackerUpdate.cpp:68-160) puts him back on the ground, by parachute from the air. Fills `slots.infiltrate` through `attachInfiltrate`.
// Engine types: `hijacker`, `infiltrate.hijack`. Spec: docs/components/hijack.md. Plan: docs/plans/milestone-gla.md sections 3.2, 5.7.
//
// The Hijacker is not a passenger in EA and is not one here: it is hidden (statuses `noCollisions`, `masked`, `unselectable`, out of the partition) and follows the vehicle each tick. A
// vehicle with no `death.ejectPilot` module cannot give him back, so he is used up on contact. Deviations: the vehicle's vision and shroud range are not lent to it (the sim has no per-object
// range); the radar infiltration blip and the EVA line are presentation.

import type { Component, ComponentFactory, Ctx, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { experienceOf, moduleKey } from '../combat/slots';
import { hasStatus, setStatus } from '../core/status';
import { IDLE_AI } from '../specialAbility/busy';
import { attachInfiltrate } from './slot';
import { LEVELS, crateRefusal, effectivelyDead, hasKind, isEnemy } from './crate';
import type { CrateRuntimeConfig } from './crate';
import { persistClasses } from '../persist/registry';

interface HijackerRuntimeConfig { parachuteName: string | null }

/** The state a rider keeps while it follows its vehicle (EA m_targetID, m_ejectPos, m_isInVehicle, m_wasTargetAirborne). */
export interface HijackerModule {
  /** The vehicle the hijacker rides, or 0. */
  vehicle(): ObjectId;
  /** EA `setTargetObject` + `setIsInVehicle`: hide the actor and make it follow `vehicle`. */
  ride(vehicle: SimObject): void;
}

export function hijackerOf(o: SimObject): (Component & HijackerModule) | undefined {
  return o.components.find((c) => c.type === 'hijacker') as (Component & HijackerModule) | undefined;
}

const HIDDEN = ['noCollisions', 'masked', 'unselectable'] as const;

class Hijacker implements Component, HijackerModule {
  readonly type = 'hijacker';
  private targetId: ObjectId = 0;
  private ejectX = 0;
  private ejectY = 0;
  private ejectZ = 0;
  private wasAirborne = false;
  private inVehicle = false;
  private world: World | undefined;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: HijackerRuntimeConfig) {}

  onCreate(ctx: Ctx): void {
    this.world = ctx.world;
  }

  vehicle(): ObjectId {
    return this.inVehicle ? this.targetId : 0;
  }

  ride(vehicle: SimObject): void {
    const world = this.world as World;
    this.targetId = vehicle.id;
    this.inVehicle = true;
    this.ejectX = vehicle.pos.x;
    this.ejectY = vehicle.pos.y;
    this.ejectZ = vehicle.pos.z;
    this.wasAirborne = vehicle.slots.physics?.isAirborne() === true;
    for (const s of HIDDEN) setStatus(this.obj.status, s);
    this.obj.slots.ai?.run(IDLE_AI, 'ai'); // "By setting him to idle, we will prevent him from entering the target after this gets called."
    world.services.partition.remove(this.obj); // "remove rider from partition manager"
    this.obj.pos.x = vehicle.pos.x;
    this.obj.pos.y = vehicle.pos.y;
    this.obj.pos.z = vehicle.pos.z;
    world.wake(this.obj, this);
  }

  update(ctx: UpdateContext): Sleep {
    if (!this.inVehicle) return SLEEP_FOREVER;
    const me = this.obj;
    const world = ctx.world;
    const target = world.get(this.targetId);
    if (target !== undefined && !hasStatus(target.status, 'destroyed')) {
      // "Continually reset position of hijacker to match the position of the target."
      me.pos.x = target.pos.x;
      me.pos.y = target.pos.y;
      me.pos.z = target.pos.z;
      this.wasAirborne = target.slots.physics?.isAirborne() === true;
      this.ejectX = target.pos.x;
      this.ejectY = target.pos.y;
      this.ejectZ = target.pos.z;
      // "if while I am driving this American war vehicle, I gain skill points, I get to keep them when I wreck the vehicle"
      const a = experienceOf(me);
      const b = experienceOf(target);
      if (a !== undefined && b !== undefined) {
        const level = LEVELS[Math.max(LEVELS.indexOf(a.level), LEVELS.indexOf(b.level))] as (typeof LEVELS)[number];
        if (a.level !== level) a.setLevel(level);
        if (b.level !== level) b.setLevel(level);
      }
      return 1;
    }
    // "the car we have been 'driving' is dead now, and has safely ejected us": back on the ground
    for (const s of HIDDEN) setStatus(me.status, s, false);
    me.pos.x = this.ejectX;
    me.pos.y = this.ejectY;
    me.pos.z = this.ejectZ;
    world.services.partition.update(me);
    me.slots.ai?.run(IDLE_AI, 'ai');
    if (this.wasAirborne && this.cfg.parachuteName !== null && world.content.template(this.cfg.parachuteName) !== undefined) {
      const chute = world.create(this.cfg.parachuteName, me.owner, { x: this.ejectX, y: this.ejectY, z: this.ejectZ }, 0);
      world.buildComplete(chute);
      if (chute.slots.contain?.canContain(me) === true) chute.slots.contain.add(me);
    }
    this.targetId = 0;
    this.inVehicle = false;
    this.wasAirborne = false;
    return SLEEP_FOREVER;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.targetId);
    h.bool(this.inVehicle);
    if (!this.inVehicle) return;
    h.f64(this.ejectX);
    h.f64(this.ejectY);
    h.f64(this.ejectZ);
    h.bool(this.wasAirborne);
  }
}

export const hijackerFactory: ComponentFactory = {
  type: 'hijacker',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new Hijacker(moduleKey(obj, ctx, 'hijacker'), obj, config as HijackerRuntimeConfig);
  },
};

/** EA `ConvertToHijackedVehicleCrateCollide::isValidToExecute` (:68-141) after the base rules. */
export function hijackRefusal(world: World, actor: SimObject, other: SimObject, cfg: CrateRuntimeConfig): ReturnType<typeof crateRefusal> {
  const base = crateRefusal(world, actor, other, cfg);
  if (base !== null) return base;
  if (effectivelyDead(other)) return 'invalidTarget'; // "can't hijack a dead vehicle"
  if (hasKind(other, 'immuneToCapture')) return 'invalidTarget'; // "Prevent hijackers from being able to hijack battle buses"
  if (hasKind(other, 'aircraft') || hasKind(other, 'boat')) return 'invalidTarget'; // "Can't hijack planes and boats!"
  if (hasKind(other, 'drone')) return 'invalidTarget'; // "Can't hijack drones!"
  if (hasStatus(other.status, 'hijacked')) return 'invalidTarget'; // "oops, sorry, I'll jack the next one"
  if (!isEnemy(world, actor, other)) return 'invalidTarget'; // "Only hijack enemy objects"
  // "do not jack vehicles that may carry hostile passengers": an empty transport may be taken
  if (hasKind(other, 'transport') && (other.slots.contain?.used() ?? 0) > 0) return 'invalidTarget';
  return null;
}

/** EA `executeCrateBehavior` (:144-262). True when the hijack happened. */
function hijack(world: World, actor: SimObject, target: SimObject): boolean {
  const from = target.owner;
  world.changeOwner(target, actor.owner, 'hijack'); // `other->setTeam( obj->getControllingPlayer()->getDefaultTeam() )`
  setStatus(target.status, 'hijacked'); // "I claim this car in the name of the GLA"
  target.slots.ai?.run(IDLE_AI, 'ai'); // aiMoveToPosition(own position) then aiIdle(CMD_FROM_AI)
  target.slots.dozer?.cancelTask(); // "make him stop all his dozer tasks, so the previous owner does not benefit"
  world.transferName(actor, target); // "transfer the hijacker's name to the car"
  // "highest level" of the two: both are set to it
  const a = experienceOf(actor);
  const b = experienceOf(target);
  if (a !== undefined && b !== undefined) {
    const level = LEVELS[Math.max(LEVELS.indexOf(a.level), LEVELS.indexOf(b.level))] as (typeof LEVELS)[number];
    if (a.level !== level) a.setLevel(level);
    if (b.level !== level) b.setLevel(level);
  }
  world.emit({ type: 'hijacked', vehicle: target.id, by: actor.id, from, to: actor.owner });
  const rider = hijackerOf(actor);
  const canEject = target.components.some((c) => c.type === 'death.ejectPilot');
  if (!canEject || rider === undefined) {
    world.destroy(actor.id); // "targetCanEject" false: the hijacker is used up
    return true;
  }
  rider.ride(target);
  return true;
}

export const hijackCollideFactory: ComponentFactory = {
  type: 'infiltrate.hijack',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as CrateRuntimeConfig;
    const world = ctx.world;
    return {
      type: 'infiltrate.hijack',
      key: moduleKey(obj, ctx, 'infiltrate.hijack'),
      onCreate() {
        attachInfiltrate(obj, {
          kind: 'hijack',
          validate: (target) => hijackRefusal(world, obj, target, cfg),
          execute: (target) => hijack(world, obj, target),
        });
      },
      writeHash() {},
    };
  },
};

export const hijackFactories: readonly ComponentFactory[] = [hijackerFactory, hijackCollideFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Hijacker);
