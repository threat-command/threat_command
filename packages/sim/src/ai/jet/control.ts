// Owner: WP-B (Milestone 6). `ai.jet`: the fixed-wing jet's brain and the helicopter's return to a pad (EA `JetAIUpdate`, JetAIUpdate.cpp, 2,629 lines).
//
// Structure (behaviour, not EA's classes): the ground AI machine of `ai/basic.ts` runs the orders a jet gets in the air (move, attack, guard); this
// controller wraps its `AiSlot` and adds what makes a jet a jet:
//   - a parked jet cannot fly an order, so the order is kept as the "pending command" and the take-off sequence runs first; the pending
//     command runs when the sequence leaves the machine idle (JetAIUpdate::aiDoCommand 2402);
//   - a flight sequence, one `AiBehaviour` named `jetFlight` made of EA's states (taxi from the hangar, await the runway, taxi to take-off,
//     pause, take off, return for landing, await the runway, land, taxi to parking, orient, reload ammo, and the two dead-airfield states);
//   - the per-tick `update` that decides when an idle jet heals, takes off again, returns for ammo, or returns because it has been idle too long.
// A helicopter (`needsRunway` false) runs the same controller with EA's `HeliAIStateMachine` transitions: no runway, vertical take-off and landing.
// Spec: docs/components/jet-ai.md

import type { AiBehaviour, AiBehaviourEnv, AiCommandSource, AiSlot, Component, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, Vec2, Vec3, World } from '../../contracts';
import { ablativeRenew } from '../../combat/ablativeLayer';
import { countermeasuresOf } from '../../combat/countermeasures';
import { weaponsOf } from '../../combat/slots';
import { hasStatus, setCondition, setStatus } from '../../core/status';
import { atan2, cos, hypot, sin } from '../../math/dmath';
import { normalizeAngle } from '../../math/angles';
import type { LocomotionGoalEx, LocomotionImpl } from '../../move/locomotion';
import { findPositionAround } from '../../spatial/findPosition';
import { groundHeight } from '../../ocl/runtime';
import { parkingOf, registerJetHook } from '../../airfield';
import type { JetHook, PPInfo, ParkingRuntime } from '../../airfield';
import { CONTINUE, FAILURE, SUCCESS } from '../machine';
import { is2050 } from '../retaliate';
import type { AiBuild } from '../basic';
import { WEAPON_SLOTS } from '../../contracts';
import type { JetConfig } from './config';
import { persistClasses } from '../../persist/registry';
import { playerFactor } from '../../player/factors';

// ---- states ----------------------------------------------------------------------------------------------------------------------

export type FlightState =
  | 'taxiFromHangar' | 'takeoffAwait' | 'taxiToTakeoff' | 'pauseBeforeTakeoff' | 'takingOff'
  | 'returning' | 'landingAwait' | 'landing' | 'taxiFromLanding' | 'orient' | 'reload' | 'returnDead' | 'circleDead'
  | 'fieldLand'; // new states go last: the index is hashed

export const FLIGHT_STATES: readonly FlightState[] = [
  'taxiFromHangar', 'takeoffAwait', 'taxiToTakeoff', 'pauseBeforeTakeoff', 'takingOff',
  'returning', 'landingAwait', 'landing', 'taxiFromLanding', 'orient', 'reload', 'returnDead', 'circleDead', 'fieldLand',
];

type Next = FlightState | 'idle';

/** `JetAIStateMachine::JetAIStateMachine` (JetAIUpdate.cpp:1589): where each state goes on success and on failure. */
const JET_NEXT: Readonly<Record<FlightState, readonly [Next, Next]>> = {
  returning: ['landingAwait', 'returnDead'],
  takeoffAwait: ['taxiToTakeoff', 'idle'],
  taxiToTakeoff: ['pauseBeforeTakeoff', 'idle'],
  pauseBeforeTakeoff: ['takingOff', 'idle'],
  takingOff: ['idle', 'idle'],
  landingAwait: ['landing', 'idle'],
  landing: ['taxiFromLanding', 'idle'],
  taxiFromLanding: ['orient', 'idle'],
  taxiFromHangar: ['orient', 'idle'],
  orient: ['reload', 'idle'],
  reload: ['idle', 'idle'],
  returnDead: ['circleDead', 'returnDead'],
  circleDead: ['idle', 'idle'],
  fieldLand: ['idle', 'idle'],
};

/** `HeliAIStateMachine::HeliAIStateMachine` (JetAIUpdate.cpp:1626): the await states are `SuccessState`, there is no runway and no taxi except out of the hangar. */
const HELI_NEXT: Readonly<Record<FlightState, readonly [Next, Next]>> = {
  returning: ['landingAwait', 'returnDead'],
  takeoffAwait: ['takingOff', 'idle'],
  takingOff: ['idle', 'idle'],
  landingAwait: ['orient', 'idle'],
  orient: ['landing', 'idle'],
  landing: ['reload', 'idle'],
  reload: ['idle', 'idle'],
  returnDead: ['circleDead', 'returnDead'],
  circleDead: ['idle', 'idle'],
  taxiFromHangar: ['idle', 'idle'],
  // unused by a helicopter
  taxiToTakeoff: ['idle', 'idle'],
  pauseBeforeTakeoff: ['idle', 'idle'],
  taxiFromLanding: ['idle', 'idle'],
  fieldLand: ['idle', 'idle'],
};

/**
 * A fixed-wing jet on a 2050 airfield with `padFlight` (`ParkingDef.padFlight`): it never taxis, waits for a runway or turns on the deck. It takes off by rising off its pad
 * (`takingOff` with `padLeg`) and lands by coming down onto its own pad (`landing` with `padLeg`), then runs `orient` where it stands. Every other edge is the jet's.
 */
const PAD_NEXT: Readonly<Record<FlightState, readonly [Next, Next]>> = {
  ...JET_NEXT,
  takeoffAwait: ['takingOff', 'idle'],
  landing: ['orient', 'idle'],
};

// ---- commands ----------------------------------------------------------------------------------------------------------------------

type CmdKind = 'move' | 'attackMove' | 'attackObject' | 'attackPosition' | 'guardPosition' | 'guardObject' | 'stop' | 'enter' | 'followPath' | 'guardZone';
const CMD_KINDS: readonly CmdKind[] = ['move', 'attackMove', 'attackObject', 'attackPosition', 'guardPosition', 'guardObject', 'stop', 'enter', 'followPath', 'guardZone']; // new kinds go last: the index is hashed

interface Cmd {
  kind: CmdKind;
  x: number;
  y: number;
  id: number;
  source: AiCommandSource;
  points?: readonly Vec2[];
  /** `guardZone`: the circle's radius around (x, y). */
  radius?: number;
}

/** Arrival tolerance of a taxi leg, world units. */
const TAXI_ARRIVE = 1;
/** EA `THRESH` of the helicopter take-off and landing legs. */
const HELI_LEG_THRESHOLD = 3;
const PI = Math.PI;
/** Ticks between looks for a new airfield while circling a dead one (EA `HOW_OFTEN_TO_CHECK`). */
const AIRFIELD_CHECK_TICKS = 30;
const FACE_THRESHOLD = 0.035;
/** Route nodes this close to the aircraft are already reached (world units). */
const ROUTE_SKIP = 6;
/** 2050 rough field (FI-6b-7): an out-of-ammo jet looks for an airfield slot within this distance, squared (1500). */
const ROUGH_AIRFIELD_RANGE_SQ = 1500 * 1500;
/** A fixed-wing jet is over its field spot, and starts to come straight down, when it is this near (squared; 60, a little wider than its turning circle). */
const FIELD_JET_ARRIVE_SQ = 60 * 60;
/** The farthest the rough-field spot lies from the jet (200): the search is centred 100 toward its HQ with radius 100. */
const ROUGH_SPOT_SHIFT = 100;
const ROUGH_SPOT_RADIUS = 100;
/** A rough-field reload takes this many times the Airstrip's (25 percent speed). */
const ROUGH_RELOAD_SLOWDOWN = 4;
/** 2050 refill station: an aircraft waiting for a pad circles or hovers once it is this near the deck (60, a little wider than a jet's turning circle). */
const PAD_WAIT_HOLD = 60;
/** 2050 pad flight: the most a jet turns on the spot in the air over its pad, radians a tick (about 3 degrees; 180 in two seconds). */
const PAD_TURN_PER_TICK = 0.05;
/** A landing jet closes on its pad's column by at most this share of the way left each tick, and never by more than its last step (`padLegUpdate`). */
const PAD_CLOSE_FRACTION = 0.5;
/** Within this of the column a landing jet is on it: its last step is this short, and it is then set exactly on the column. */
const PAD_CLOSE_EPS = 0.01;
/** 2050 pad flight: no two rises on one airfield start within this many ticks of each other. Aircraft ordered up together lift in pad order, one gap apart (a lone rise never waits). */
const LIFT_GAP = 15;

/** The intersection of two infinite lines in 2D (EA `intersectInfiniteLine2D`, JetAIUpdate.cpp:448): through a with direction ao, through c with direction co. */
export function intersectInfiniteLine2D(ax: number, ay: number, ao: number, cx: number, cy: number, co: number): Vec2 | null {
  const bx = ax + cos(ao);
  const by = ay + sin(ao);
  const dx = cx + cos(co);
  const dy = cy + sin(co);
  const denom = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (denom === 0) return null; // parallel
  const r = ((ay - cy) * (dx - cx) - (ax - cx) * (dy - cy)) / denom;
  return { x: ax + r * (bx - ax), y: ay + r * (by - ay) };
}

const stdDiff = (a: number, b: number): number => normalizeAngle(a - b);

// ---- the controller --------------------------------------------------------------------------------------------------------------------

// persist: shell - filled by the constructor, so a load's rebuilt object registers its own controller
const controls = new WeakMap<SimObject, JetControl>();

/** The jet controller of an aircraft, if it has one. */
export function jetControlOf(obj: SimObject): JetControl | undefined {
  return controls.get(obj);
}

export class JetControl implements JetHook {
  // EA `JetAIUpdate` flags
  allowAir = false;
  takeoffInProgress = false;
  landingInProgress = false;
  taxiInProgress = false;
  allowCircling = false;
  hasPending = false;
  hasProducerLocation = false;
  useSpecialReturnLoco = false;
  allowInterruptForReload = false;

  producerLocation: Vec3 = { x: 0, y: 0, z: 0 };
  private mostRecent: Cmd | null = null;
  private attackLocoExpire = 0;
  private attackersMissExpire = 0;
  private returnToBaseTick = 0;
  private wasEngaged = false;
  private landingPad: Vec3 = { x: 0, y: 0, z: 0 };
  /** 2050 line run (FI-6a-10): the aircraft keeps its attack locomotor set whatever it is doing, for as long as the run lasts. Only `lineRun` sets it; no Zero Hour order does. */
  private holdAttack = false;

  // the flight sequence
  private flightState: FlightState | null = null;
  private startState: FlightState = 'takeoffAwait';
  private readonly behaviour: AiBehaviour;
  // per-state data
  private taxiRetries = 0;
  private pauseWhen = 0;
  private pauseWhenTransfer = 0;
  private pauseWaitedFor = 0;
  private pauseResetTimer = false;
  private pauseAfterburners = false;
  private pauseFace: Vec2 = { x: 0, y: 0 };
  private takeoffMaxLift = 0;
  private legPath: [Vec3, Vec3] = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];
  private legIndex = 0;
  private legLanding = false;
  private reloadTime = 0;
  private reloadDone = 0;
  private circleCheck = 0;
  private returnGoal: Vec3 = { x: 0, y: 0, z: 0 };
  private goalIssued = false;
  // 2050 field landing (FI-6a-9, `landAt`): where it came down, how high above the ground it hovered (the take-off rises back to it), and the two phases. All false/zero unless `cfg.fieldLanding`.
  private fieldSpot: Vec3 = { x: 0, y: 0, z: 0 };
  private fieldRise = 0;
  private fieldLanded = false;
  private fieldRising = false;
  /** 2050 tether (FI-6b-3): a harpoon holds the aircraft on the ground, so no order lifts it. Set and cleared only by `holdDown`. */
  private fieldHold = false;
  // 2050 rough field (FI-6b-7): set when `landAt` was taken to reload in the open; `roughBegun` once the slow reload clock runs (its times are `reloadTime` / `reloadDone`). False unless `cfg.roughField`.
  private roughActive = false;
  private roughBegun = false;
  /** 2050 refill station: the aircraft is on its way back for ammo or repair and every pad is taken, so it holds near the deck and asks again every tick. Never set at a Zero Hour airfield. */
  private padWait = false;
  /** 2050 refill station: this aircraft rose from its pad to free it for one in line (`vacate`) and holds over the deck with no order of its own: it is waiting in the air for a pad. Cleared by any order and when it starts home. */
  private vacated = false;
  /** The order in hand is a hunt or an attack-area (`wrapSlot.run`), which the AiSlot keeps and `mostRecent` does not: a seek is an attack order for the Comet's cover (`onBombingOrder`). Cleared by any other order. */
  private seeking = false;
  /** 2050 refill station: the airfield this aircraft belongs to is a refill station. Kept after the airfield is lost, to tell its loss from a Zero Hour airfield's (which is not handled). False unless the data has `refillStation`. */
  private refillHome = false;
  /** 2050 pad flight: a rise off the pad or a landing onto it is in progress (`padLegEnter`). Its column (the pad's parking point) and the height it flies to are `padSpot` and `padTop`. False unless `padJet`. */
  private padLeg = false;
  private padSpot: Vec3 = { x: 0, y: 0, z: 0 };
  private padTop = 0;
  /** The horizontal step a landing jet last made on its way in to the column (`padLegUpdate`); -1 before the close starts. Each step is no longer than the one before. */
  private padCloseStep = -1;
  /** The heading a landing jet holds through its close (`padCloseUpdate`). */
  private padCloseYaw = 0;
  /** 2050 pad flight: the tick this jet's rise started, -1 until it has risen (a rise is ordered by the take-off; see `liftDue`). */
  private liftTick = -1;
  /** 2050 pad flight: this jet is ordered up and waiting on its pad for its turn to rise (`liftDue`). */
  private liftWaiting = false;

  constructor(
    readonly obj: SimObject,
    private readonly world: World,
    readonly cfg: JetConfig,
    private readonly base: AiBuild,
    private readonly baseSlot: AiSlot,
  ) {
    this.behaviour = {
      name: 'jetFlight',
      onEnter: () => this.enterFlight(this.startState),
      update: () => this.updateFlight(),
      onExit: () => this.leaveFlight(),
      writeHash: (h) => this.writeFlightHash(h),
    };
    controls.set(obj, this);
    registerJetHook(obj, this);
  }

  get parkingOffset(): number {
    return this.cfg.parkingOffset;
  }

  get runway(): boolean {
    return this.cfg.needsRunway;
  }

  private get next(): Readonly<Record<FlightState, readonly [Next, Next]>> {
    if (!this.cfg.needsRunway) return HELI_NEXT;
    return this.padJet ? PAD_NEXT : JET_NEXT;
  }

  /** 2050 pad flight: a fixed-wing aircraft whose airfield has `padFlight` (a helicopter, and every Zero Hour aircraft, never). */
  private get padJet(): boolean {
    return this.cfg.needsRunway && this.pp()?.def.padFlight !== undefined;
  }

  private get isPadKind(): boolean {
    return this.obj.template.kinds.includes('producedAtHelipad');
  }

  /** True when this aircraft's airfield is a 2050 refill station (its pads are for refilling, not homes; `airfield/parkingPlace.ts`). */
  private get refill(): boolean {
    return this.pp()?.def.refillStation === true;
  }

  /** True when the airfield this aircraft belongs to still stands and is on its side (an allied airfield; a captured, sold or destroyed one is not). */
  private homeStands(): boolean {
    const a = this.airfieldObj(this.obj.producer);
    if (a === undefined) return false;
    return a.owner === this.obj.owner || this.world.relationship(this.obj.owner, a.owner) === 'allies';
  }

  /** 2050 refill station: the aircraft belonged to a refill station that is gone or no longer on its side. Never true for a Zero Hour airfield. */
  private stationLost(): boolean {
    return this.refillHome && !this.homeStands();
  }

  /** Name of the flight state being run, or null (tests, the debug overlay). */
  currentFlightState(): FlightState | null {
    return this.flightState;
  }

  /** The tick this jet's rise off its pad started, or -1 if it has not risen (2050 pad flight). */
  liftStartedAt(): number {
    return this.liftTick;
  }

  private dead(): boolean {
    return hasStatus(this.obj.status, 'dying') || hasStatus(this.obj.status, 'destroyed');
  }

  private loco(): LocomotionImpl | undefined {
    return this.obj.slots.locomotion as LocomotionImpl | undefined;
  }

  private airfieldObj(id: ObjectId | null): SimObject | undefined {
    if (id === null || id === 0) return undefined;
    const a = this.world.get(id);
    if (a === undefined || hasStatus(a.status, 'destroyed') || hasStatus(a.status, 'dying') || hasStatus(a.status, 'sold')) return undefined;
    return a;
  }

  /** The parking place of the airfield this aircraft belongs to (EA `getPP(getProducerID())`). */
  private pp(): ParkingRuntime | undefined {
    const a = this.airfieldObj(this.obj.producer);
    return a === undefined ? undefined : parkingOf(a);
  }

  private airborne(): boolean {
    return hasStatus(this.obj.status, 'airborneTarget');
  }

  // ---- producer and locomotor set ----------------------------------------------------------------------------------------------------

  /** EA `getProducerLocation`: once, remember where home is; an aircraft with no slot at an airfield (placed on the map, a pad helicopter) may fly. */
  ensureProducer(): void {
    if (this.hasProducerLocation) return;
    const a = this.airfieldObj(this.obj.producer);
    this.producerLocation = a === undefined ? { ...this.obj.pos } : { ...a.pos };
    const pp = this.pp();
    if (pp === undefined || !pp.hasReservedSpace(this.obj.id)) {
      this.allowAir = true;
      this.chooseLoco('normal');
    } else {
      this.allowAir = false;
      this.chooseLoco('taxiing');
    }
    this.hasProducerLocation = true;
  }

  /** EA `JetAIUpdate::chooseLocomotorSet`. */
  chooseLoco(wanted: string): void {
    let name = wanted;
    if (!this.allowAir) name = 'taxiing';
    else if (this.attackLocoExpire !== 0 || this.holdAttack) name = this.cfg.attackLocomotorType;
    else if (this.useSpecialReturnLoco) name = this.cfg.returnForAmmoLocomotorType;
    this.loco()?.useSet(name);
  }

  private locoFlags(precise: boolean): void {
    const l = this.loco()?.locomotor;
    if (l === undefined) return;
    l.preciseZ = precise;
    l.ultraAccurate = precise;
  }

  /** EA `setLocomotorGoalNone`: a jet in a take-off or landing sequence keeps flying straight; otherwise no goal (the wings circle). */
  goalNone(): void {
    const loco = this.loco();
    if (loco === undefined) return;
    if ((this.takeoffInProgress || this.landingInProgress) && this.allowAir && !this.allowCircling) {
      const o = this.obj;
      this.setGoal({ pos: { x: o.pos.x + cos(o.yaw) * 1000, y: o.pos.y + sin(o.yaw) * 1000 }, mode: 'direct', arriveWithin: 1, explicit: true });
    } else {
      loco.clearGoal();
    }
  }

  private setGoal(g: LocomotionGoalEx): void {
    this.loco()?.setGoal(g);
  }

  /**
   * Drops leading route nodes the aircraft is already at: a flight route starts at the aircraft's own position, and a zero-length first leg has no
   * heading (the follower would steer at it forever, or loop round to find it).
   */
  private route(nodes: readonly Vec3[], within = ROUTE_SKIP, dropBehind = false): Vec3[] {
    const out = [...nodes];
    const hx = cos(this.obj.yaw);
    const hy = sin(this.obj.yaw);
    while (out.length > 1) {
      const n = out[0] as Vec3;
      const dx = n.x - this.obj.pos.x;
      const dy = n.y - this.obj.pos.y;
      // a node behind a flying aircraft would make the follower think the leg has not started and turn it round to chase it
      const behind = dropBehind && dx * hx + dy * hy < 0;
      if (dx * dx + dy * dy > within * within && !behind) break;
      out.shift();
    }
    return out;
  }

  // ---- orders ------------------------------------------------------------------------------------------------------------------------

  /** EA `aiDoCommand`: take-off and landing are not interrupted, a parked jet takes off first, an idle one in the air goes home. */
  submit(cmd: Cmd): void {
    if (this.fieldHold) return; // held on the ground by a tether (FI-6b-3): the order is lost, as it is for any disabled unit
    this.seeking = false;
    if (cmd.source !== 'ai') this.vacated = false; // an order of a commander ends the wait; the jet's own pending move (`vacate`, a re-submitted order) carries source 'ai'
    this.ensureProducer();
    this.pp()?.dropWaiter(this.obj.id); // 2050 refill station: an order takes it out of the line for a pad; it joins again at the back when it comes home
    this.mostRecent = cmd;
    if (this.takeoffInProgress || this.landingInProgress) {
      this.hasPending = true; // wait for the sequence to finish
      return;
    }
    if (this.roughActive && this.fieldLanded && !this.fieldRising) {
      this.hasPending = true; // reloading in the open is "doing nothing" too: the order waits for the reload
      return;
    }
    if (cmd.kind === 'stop' && this.flightState === 'reload') {
      this.hasPending = true; // being told to idle while reloading is ignored for now: reloading is "doing nothing"
      return;
    }
    if (cmd.kind === 'stop' && this.airborne() && !this.isPadKind && this.cfg.needsRunway) {
      this.startFlight('returning');
      return;
    }
    if (!this.allowAir && cmd.kind !== 'stop') {
      if (cmd.kind === 'enter' && this.isParkedAt(cmd.id)) return;
      this.hasPending = true;
      this.startFlight(this.fieldLanded ? 'takingOff' : 'takeoffAwait'); // a field-landed aircraft rises where it stands: no runway to wait for
      return;
    }
    this.allowInterruptForReload = cmd.kind === 'guardPosition' || cmd.kind === 'guardZone' || cmd.kind === 'guardObject';
    this.hasPending = false;
    this.execute(cmd);
  }

  /**
   * EA `aiDoCommand` for an order that is not one of the `AiSlot` verbs (`hunt`, `attackArea`, `guardArea` go straight to `AiSlot.run`): a jet that may not fly yet (parked, taxiing,
   * rolling out) must not run it, or it replaces the take-off and the jet hunts across the ground on its taxi locomotor. It takes off instead, and the order is dropped: the
   * computer player and the hunt button give it again once the jet is up. True when the order was taken here.
   */
  holdSeekOrder(): boolean {
    if (this.fieldHold) return true;
    this.ensureProducer();
    // a pad rise or landing sets allowAir while the jet still stands on its pad (`padLegEnter`): the sequence in hand finishes first
    if (this.padJet && (this.takeoffInProgress || this.landingInProgress)) return true;
    if (this.allowAir) return false;
    if (this.takeoffInProgress || this.landingInProgress) return true; // the sequence in hand finishes first
    this.hasPending = false;
    this.startFlight(this.fieldLanded ? 'takingOff' : 'takeoffAwait');
    return true;
  }

  private execute(cmd: Cmd): void {
    const b = this.baseSlot;
    switch (cmd.kind) {
      case 'move': b.moveTo({ x: cmd.x, y: cmd.y }); break;
      case 'attackMove': b.attackMove({ x: cmd.x, y: cmd.y }); break;
      case 'attackObject': b.attackObject(cmd.id); break;
      case 'attackPosition': b.attackPosition({ x: cmd.x, y: cmd.y }); break;
      case 'guardPosition': b.guardPosition({ x: cmd.x, y: cmd.y }); break;
      case 'guardZone': b.guardZone?.({ x: cmd.x, y: cmd.y }, cmd.radius ?? 0); break;
      case 'guardObject': b.guardObject(cmd.id); break;
      case 'stop': b.stop(); break;
      case 'enter': this.land(cmd.id, cmd.source); break;
      case 'followPath': b.followPath(cmd.points ?? [], cmd.source); break;
    }
  }

  private isParkedAt(airfieldId: ObjectId): boolean {
    return !this.allowAir && !this.fieldLanded && !this.isPadKind && this.obj.producer === airfieldId && this.airfieldObj(airfieldId) !== undefined;
  }

  /**
   * True when an order to land at `airfield` would come to nothing because it is full: asked when the order is given, so it is refused there and a parked jet stays parked,
   * and again by `land`. A 2050 capacity field takes no newcomer past its capacity; otherwise a runway aircraft needs a free slot, unless a refill station queues it.
   */
  refusedByFull(airfield: SimObject): boolean {
    const pp = parkingOf(airfield);
    if (pp === undefined || this.obj.producer === airfield.id) return false;
    if (pp.def.capacity !== undefined) return !pp.hasAvailableSpaceFor(this.obj.template);
    return !this.isPadKind && pp.def.refillStation !== true && !pp.hasReservedSpace(this.obj.id) && !pp.hasAvailableSpaceFor(this.obj.template);
  }

  /** EA `doLandingCommand`: land at `airfieldId` (it becomes this aircraft's home when it has room). */
  private land(airfieldId: ObjectId, source: AiCommandSource): void {
    const a = this.airfieldObj(airfieldId);
    const pp = a === undefined ? undefined : parkingOf(a);
    if (a === undefined || pp === undefined) return;
    if (this.refusedByFull(a)) return; // filled up since the order was given (another jet took the last slot while this one took off)
    if (this.isPadKind) {
      const spot = findPositionAround(this.world, a.pos, { minRadius: 0, maxRadius: Math.max(a.geometry.majorRadius, a.geometry.minorRadius) * 10 });
      this.landingPad = spot === null ? { ...a.pos } : spot;
    } else if (pp.reserveSpace(this.obj.id, this.cfg.parkingOffset) === null && pp.def.refillStation !== true) {
      return; // no slot of its own to be had (a refill station queues it instead: `returning` waits for a pad)
    }
    const old = this.pp();
    if (old !== undefined && old !== pp) old.releaseSpace(this.obj.id);
    this.obj.producer = airfieldId;
    this.useSpecialReturnLoco = false;
    this.allowInterruptForReload = false;
    this.startFlight('returning', source);
  }

  // ---- hooks from the parking place --------------------------------------------------------------------------------------------------

  exitedProduction(airfield: SimObject, parkingSpace: Vec3, fromPad: boolean, rally: Vec2 | null, launch = false): void {
    this.obj.producer = airfield.id;
    this.hasProducerLocation = false;
    this.ensureProducer();
    if (this.padJet) {
      this.exitedPad(airfield, rally, launch);
      return;
    }
    if (launch) {
      // 2050 refill station with every pad taken: it takes off from where it was made. With a rally point it goes there; with none it joins the park queue (a `land` on its
      // own airfield waits for a pad in the air), so a finished aircraft with nowhere to go hovers until a spot frees instead of flying off.
      this.obj.layer = 'ground';
      this.mostRecent = rally === null
        ? { kind: 'enter', x: airfield.pos.x, y: airfield.pos.y, id: airfield.id, source: 'ai' }
        : { kind: 'move', x: rally.x, y: rally.y, id: 0, source: 'ai' };
      this.hasPending = true;
      this.startFlight('takeoffAwait', 'ai');
    } else if (fromPad) {
      // EA exitObjectViaDoor: a pad aircraft goes to the rally point, else to its own spot, as an ordinary (AI) move
      const to = rally ?? { x: parkingSpace.x, y: parkingSpace.y };
      this.submit({ kind: 'move', x: to.x, y: to.y, id: 0, source: 'ai' });
    } else {
      this.obj.layer = 'ground';
      // A rally point on a hangar exit was dropped here (the pad branch above honoured it), so a Mantis taxied out, took off and hovered over the deck.
      // The move waits as the pending order: `update` runs it once the taxi and take-off are done, as for any order given during a take-off.
      if (rally !== null && !this.cfg.needsRunway) {
        this.mostRecent = { kind: 'move', x: rally.x, y: rally.y, id: 0, source: 'ai' };
        this.hasPending = true;
      }
      this.startFlight('taxiFromHangar', 'ai');
    }
  }

  /**
   * 2050 pad flight: a new fixed-wing aircraft is made on its pad and parked there at once (no taxi from the hangar, no runway). With every pad taken it is made in the air above
   * its slot's column (`ParkingPlace.exitObject`): it holds no pad, and its order (the rally point, else the park queue) is pending until it is idle.
   */
  private exitedPad(airfield: SimObject, rally: Vec2 | null, launch: boolean): void {
    if (launch) {
      this.pp()?.releaseSpace(this.obj.id);
      this.obj.layer = 'air';
      this.allowAir = true;
      this.chooseLoco('normal');
      this.mostRecent = rally === null
        ? { kind: 'enter', x: airfield.pos.x, y: airfield.pos.y, id: airfield.id, source: 'ai' }
        : { kind: 'move', x: rally.x, y: rally.y, id: 0, source: 'ai' };
      this.hasPending = true;
      return;
    }
    // parked on its pad, as a jet is made (the rally point is for a helicopter, as on a runway airfield)
    this.obj.layer = 'ground';
    this.startFlight('orient', 'ai');
  }

  takeoffOrLandingInProgress(): boolean {
    return this.takeoffInProgress || this.landingInProgress;
  }

  /** 2050 refill station: true when the aircraft needs repair or rearm, so it is a service waiter and not an idle parker. */
  needsService(): boolean {
    const body = this.obj.slots.body;
    if (body !== undefined && body.health < body.maxHealth) return true;
    const weapons = weaponsOf(this.obj);
    return weapons !== undefined && weapons.outOfReturnToBaseAmmo();
  }

  /** 2050 refill station: parked on a pad with full ammo and health and nothing to do, so its pad can go to an aircraft that is waiting for one. */
  canVacate(): boolean {
    const obj = this.obj;
    if (this.allowAir || this.fieldLanded || this.isPadKind || this.hasPending || this.flightState !== null || this.takeoffInProgress || this.landingInProgress) return false;
    if (!hasStatus(obj.status, 'parked') || !this.baseSlot.isIdle()) return false;
    const body = obj.slots.body;
    if (body !== undefined && body.health < body.maxHealth) return false;
    const weapons = weaponsOf(obj);
    if (weapons !== undefined) {
      for (const slot of WEAPON_SLOTS) {
        const { remaining, clipSize } = weapons.ammoOf(slot);
        if (clipSize > 0 && remaining !== clipSize) return false;
      }
    }
    return true;
  }

  /** 2050 refill station: takes off, then holds over its airfield (the move claims its own spot), so the pad is free for the next in line. */
  vacate(): void {
    const af = this.airfieldObj(this.obj.producer);
    this.mostRecent = af === undefined ? null : { kind: 'move', x: af.pos.x, y: af.pos.y, id: 0, source: 'ai' };
    this.hasPending = this.mostRecent !== null;
    this.startFlight('takeoffAwait', 'ai');
    this.vacated = true;
  }

  /** A hunt or an attack-area order came in (`wrapSlot.run`): `seek` true, any other behaviour false. */
  noteSeek(seek: boolean): void {
    this.seeking = seek;
    this.vacated = false; // any order of a commander ends the wait over the deck
  }

  /**
   * The aircraft is on a bombing order (the Comet's cover, `combat/dropCover.ts`): an attack on an object or on a place, or a hunt or attack-area, that is under way or waiting for the pad rise to end.
   * A move, an attack-move, a guard, a stop or no order is not one, and neither is an order that has run out (the machine is idle again).
   */
  onBombingOrder(): boolean {
    if (this.vacated) return false;
    const kind = this.mostRecent?.kind;
    const attack = this.seeking || kind === 'attackObject' || kind === 'attackPosition';
    return attack && (this.hasPending || this.takeoffInProgress || !this.baseSlot.isIdle());
  }

  /** 2050 refill station: the aircraft rose to free its pad for one in line and has had no order since (`dropCover` reads it: waiting in the air for a pad is not a sortie to bomb). */
  isVacated(): boolean {
    return this.vacated;
  }

  // ---- the per-tick update (EA JetAIUpdate::update) ----------------------------------------------------------------------------------

  update(ctx: UpdateContext): Sleep {
    const now = ctx.tick;
    this.ensureProducer();
    const obj = this.obj;
    const pp = this.pp();
    const baseIdle = this.baseSlot.isIdle();
    const reloading = this.flightState === 'reload';
    const engaged = this.isEngaged();

    // a jet whose attack ended because its victim is gone goes home at once (EA notifyVictimIsDead, AIStates.cpp:5534-5648)
    if (this.cfg.needsRunway && this.wasEngaged && !engaged && baseIdle && this.mostRecent?.kind === 'attackObject') {
      const victim = this.world.get(this.mostRecent.id);
      if (victim === undefined || hasStatus(victim.status, 'dying') || hasStatus(victim.status, 'destroyed')) this.returnToBaseTick = now;
    }
    this.wasEngaged = engaged;

    if (this.homeStands()) {
      if (pp !== undefined) this.refillHome = pp.def.refillStation === true;
    } else if (this.refillHome && baseIdle) {
      this.leaveLostStation();
    }

    if (baseIdle || reloading) {
      const weapons = weaponsOf(obj);
      const outOfAmmo = weapons !== undefined && weapons.outOfReturnToBaseAmmo();
      if (pp !== undefined) {
        if (!this.allowAir && !this.fieldLanded && !this.hasPending && this.isPadKind && (obj.slots.body?.health ?? 0) === (obj.slots.body?.maxHealth ?? 0)) {
          // completely healed on the pad: take off again
          pp.setHealee(obj, false);
          this.allowAir = true;
          this.startFlight('takeoffAwait');
        } else {
          pp.setHealee(obj, !this.allowAir && !this.fieldLanded); // an aircraft that came down in the field is not on the pad
        }
      }
      if (outOfAmmo && this.allowAir) {
        this.returnToBaseTick = 0;
        this.useSpecialReturnLoco = true;
        if (!this.tryRoughField()) this.startFlight('returning');
      } else if (this.hasPending && !reloading && !this.roughActive) {
        this.returnToBaseTick = 0;
        const cmd = this.mostRecent;
        this.hasPending = false;
        if (cmd !== null) this.submit(cmd);
      } else if (this.returnToBaseTick !== 0 && now >= this.returnToBaseTick && this.allowAir) {
        this.returnToBaseTick = 0;
        this.useSpecialReturnLoco = false;
        this.startFlight('returning');
      } else if (this.returnToBaseTick === 0 && this.cfg.returnToBaseIdleTicks > 0 && this.allowAir) {
        this.returnToBaseTick = now + this.cfg.returnToBaseIdleTicks;
      }
    } else {
      pp?.setHealee(obj, false);
      this.returnToBaseTick = 0;
      const weapons = weaponsOf(obj);
      if (this.allowInterruptForReload && weapons !== undefined && weapons.outOfReturnToBaseAmmo() && this.allowAir) {
        // out of ammo in the middle of a guard: go and reload, then resume (the guard is the pending command)
        this.useSpecialReturnLoco = true;
        this.allowInterruptForReload = false;
        if (this.tryRoughField()) this.hasPending = true; // landAt cleared it: the guard still resumes after the reload
        else {
          this.hasPending = true;
          this.startFlight('returning');
        }
      }
    }

    if (this.roughActive) this.roughUpdate();

    if (this.cfg.needsRunway) {
      const moving = obj.slots.physics !== undefined && (obj.slots.physics.velocity.x !== 0 || obj.slots.physics.velocity.y !== 0 || obj.slots.physics.velocity.z !== 0);
      setCondition(obj.conditions, 'jetExhaust', moving && this.allowAir);
    }

    // the attack locomotor stays chosen for a while after the shooting stops (EA m_attackLocoExpireFrame); a no-op when it is the normal set
    if (engaged) {
      this.attackLocoExpire = now + this.cfg.attackLocomotorPersistTicks;
      this.attackersMissExpire = now + this.cfg.attackersMissPersistTicks;
    } else {
      if (this.attackLocoExpire !== 0 && now >= this.attackLocoExpire) this.attackLocoExpire = 0;
      if (this.attackersMissExpire !== 0 && now >= this.attackersMissExpire) this.attackersMissExpire = 0;
    }
    if (this.attackLocoExpire !== 0 || this.holdAttack) this.chooseLoco(this.cfg.attackLocomotorType);
    else if (this.useSpecialReturnLoco) this.chooseLoco(this.cfg.returnForAmmoLocomotorType);

    return 1; // a jet never sleeps (EA UPDATE_SLEEP_NONE)
  }

  /**
   * 2050 refill station: this aircraft stands parked on the ground and the airfield it belonged to is gone or no longer on its side (its pads were for refilling, not homes).
   * It takes off and goes to the nearest airfield of its side with room, whether or not it needs service (the field is lost, so it cannot stay). Without one it stays and looks
   * again every `AIRFIELD_CHECK_TICKS`, as before.
   */
  private leaveLostStation(): void {
    const obj = this.obj;
    if (this.allowAir || this.fieldLanded || this.isPadKind || this.hasPending || this.flightState !== null || this.takeoffInProgress || this.landingInProgress) return;
    if (--this.circleCheck > 0) return;
    this.circleCheck = AIRFIELD_CHECK_TICKS;
    const a = this.findAirfield();
    if (a === undefined) return;
    // it takes off from where it stands, then the order lands it at the other airfield (an aircraft out of ammo goes there by the usual return, which looks for one itself)
    this.mostRecent = { kind: 'enter', x: a.pos.x, y: a.pos.y, id: a.id, source: 'ai' };
    this.hasPending = true;
    this.startFlight('takeoffAwait', 'ai');
  }

  private isEngaged(): boolean {
    const s = this.baseSlot.stateName();
    return s === 'attackObject' || s === 'attackPosition' || s === 'attackMove' || s === 'guard';
  }

  /** 2050 line run: holds the attack locomotor set (the Comet's supersonic) on or off, and applies it now. */
  holdAttackLoco(on: boolean): void {
    this.holdAttack = on;
    this.chooseLoco('normal');
  }

  /** True while a line run holds the attack locomotor set. */
  isHoldingAttackLoco(): boolean {
    return this.holdAttack;
  }

  /** True while the aircraft is on its way down to an airfield, or parked and reloading there (a line run is refused then). */
  isReturning(): boolean {
    return this.flightState === 'returning' || this.flightState === 'landingAwait' || this.flightState === 'landing' || this.flightState === 'taxiFromLanding' || this.flightState === 'orient' || this.flightState === 'reload';
  }

  /** EA `getSneakyTargetingOffset`: while the jet has attacked within the miss-persist time, shooters aim this far ahead of it. */
  sneakyOffset(): Vec2 | null {
    if (this.attackersMissExpire === 0 || this.world.tick >= this.attackersMissExpire) return null;
    return { x: cos(this.obj.yaw) * this.cfg.sneakyOffsetWhenAttacking, y: sin(this.obj.yaw) * this.cfg.sneakyOffsetWhenAttacking };
  }

  // ---- the flight sequence -----------------------------------------------------------------------------------------------------------

  /** Starts (or restarts) the sequence at `state`, as the machine's current top-level behaviour. */
  startFlight(state: FlightState, source: AiCommandSource = 'ai'): void {
    if (state === 'returning' || state === 'landing') this.vacated = false;
    this.startState = state;
    this.baseSlot.run(this.behaviour, source);
  }

  private enterFlight(state: FlightState): number {
    this.flightState = state;
    return this.resolve(this.enterState(state));
  }

  private updateFlight(): number {
    if (this.flightState === null) return FAILURE;
    return this.resolve(this.updateState(this.flightState));
  }

  /** The machine left the sequence (finished, or replaced by an order): clean up the state it was in, as every EA state's `onExit` does. */
  private leaveFlight(): void {
    if (this.flightState !== null) {
      this.exitState(this.flightState);
      this.flightState = null;
    }
  }

  /** Follows `defineState(..., onSuccess, onFailure)` until a state wants to keep running or the sequence is over. */
  private resolve(first: number): number {
    let r = first;
    while (r === SUCCESS || r === FAILURE) {
      const cur = this.flightState;
      if (cur === null) return SUCCESS;
      this.exitState(cur);
      const target = this.next[cur][r === SUCCESS ? 0 : 1];
      if (target === 'idle') {
        this.flightState = null;
        return SUCCESS;
      }
      this.flightState = target;
      r = this.enterState(target);
    }
    return CONTINUE;
  }

  private enterState(s: FlightState): number {
    switch (s) {
      case 'taxiFromHangar': return this.taxiEnter('fromHangar');
      case 'taxiToTakeoff': return this.taxiEnter('fromParking');
      case 'taxiFromLanding': return this.taxiEnter('toParking');
      case 'takeoffAwait': return this.cfg.needsRunway && !this.padJet ? this.awaitEnter(false) : SUCCESS;
      case 'landingAwait': return this.cfg.needsRunway && !this.padJet ? this.awaitEnter(true) : SUCCESS;
      case 'pauseBeforeTakeoff': return this.pauseEnter();
      case 'takingOff': return this.fieldLanded ? this.fieldRiseEnter() : this.padJet ? this.padLegEnter(false) : this.cfg.needsRunway ? this.takeoffEnter(false) : this.heliLegEnter(false);
      case 'landing': return this.padJet ? this.padLegEnter(true) : this.cfg.needsRunway ? this.takeoffEnter(true) : this.heliLegEnter(true);
      case 'returning': return this.returningEnter();
      case 'orient': return this.orientEnter();
      case 'reload': return this.reloadEnter();
      case 'returnDead': return this.returnDeadEnter();
      case 'circleDead': return this.circleDeadEnter();
      case 'fieldLand': return this.fieldLandEnter();
    }
  }

  private updateState(s: FlightState): number {
    switch (s) {
      case 'taxiFromHangar': case 'taxiToTakeoff': case 'taxiFromLanding': return this.taxiUpdate();
      case 'takeoffAwait': return this.cfg.needsRunway ? this.awaitUpdate(false) : SUCCESS;
      case 'landingAwait': return this.cfg.needsRunway ? this.awaitUpdate(true) : SUCCESS;
      case 'pauseBeforeTakeoff': return this.pauseUpdate();
      case 'takingOff': if (this.padLeg) return this.padLegUpdate(); if (this.liftWaiting) return this.padLegEnter(false); return this.fieldRising || !this.cfg.needsRunway ? this.heliLegUpdate() : this.takeoffUpdate(false);
      case 'landing': if (this.padLeg) return this.padLegUpdate(); return this.cfg.needsRunway ? this.takeoffUpdate(true) : this.heliLegUpdate();
      case 'returning': return this.returningUpdate();
      case 'orient': return this.orientUpdate();
      case 'reload': return this.reloadUpdate();
      case 'returnDead': return this.returnDeadUpdate();
      case 'circleDead': return this.circleDeadUpdate();
      case 'fieldLand': return this.cfg.needsRunway ? this.fieldJetLandUpdate() : this.heliLegUpdate();
    }
  }

  private exitState(s: FlightState): void {
    switch (s) {
      case 'taxiFromHangar': case 'taxiToTakeoff': case 'taxiFromLanding': this.taxiExit(); break;
      case 'takeoffAwait': case 'landingAwait': if (this.cfg.needsRunway) this.awaitExit(); break;
      case 'pauseBeforeTakeoff': this.takeoffInProgress = false; this.landingInProgress = false; break;
      case 'takingOff': case 'landing':
        if (this.padLeg) this.padLegExit();
        else if (this.fieldRising) this.fieldRiseExit();
        else if (this.cfg.needsRunway) this.takeoffExit(s === 'landing');
        else this.heliLegExit();
        break;
      case 'fieldLand': this.fieldLandExit(); break;
      case 'returning': this.padWait = false; break;
      case 'orient': this.takeoffInProgress = false; this.landingInProgress = false; break;
      case 'reload': this.takeoffInProgress = false; this.landingInProgress = false; break;
      default: break;
    }
  }

  // ---- taxi (JetOrHeliTaxiState) -------------------------------------------------------------------------------------------------------

  private taxiEnter(mode: 'fromHangar' | 'fromParking' | 'toParking'): number {
    const obj = this.obj;
    this.takeoffInProgress = mode !== 'toParking';
    this.landingInProgress = mode === 'toParking';
    this.taxiInProgress = true;
    if (mode === 'toParking') countermeasuresOf(obj)?.reload(); // instantly reload flares
    this.allowAir = false;
    this.chooseLoco('taxiing');
    const pp = this.pp();
    if (pp === undefined) return SUCCESS; // no airfield: skip the step
    const info = pp.reserveSpace(obj.id, this.cfg.parkingOffset);
    if (info === null) return FAILURE; // full?
    let intermediate: Vec3 | null = null;
    const orient = atan2(info.runwayPrep.y - info.parkingSpace.y, info.runwayPrep.x - info.parkingSpace.x);
    if (Math.abs(stdDiff(orient, info.parkingOrientation)) > PI / 128) {
      const p = intersectInfiniteLine2D(info.parkingSpace.x, info.parkingSpace.y, info.parkingOrientation, info.runwayPrep.x, info.runwayPrep.y, info.parkingOrientation + PI / 2);
      if (p !== null) intermediate = { x: p.x, y: p.y, z: (info.parkingSpace.z + info.runwayPrep.z) * 0.5 };
    }
    const nodes: Vec3[] = [];
    if (mode === 'toParking') {
      nodes.push(info.runwayPrep);
      if (intermediate !== null) nodes.push(intermediate);
      nodes.push(info.parkingSpace);
    } else if (mode === 'fromParking') {
      if (intermediate !== null) nodes.push(intermediate);
      nodes.push(info.runwayPrep, info.runwayStart);
    } else {
      nodes.push(info.parkingSpace);
    }
    this.locoFlags(true);
    this.taxiRetries = 0;
    const leg = this.route(nodes, 1);
    const last = leg[leg.length - 1] as Vec3;
    this.setGoal({ pos: { x: last.x, y: last.y }, mode: 'direct', arriveWithin: TAXI_ARRIVE, nodes: leg });
    this.goalIssued = true;
    return CONTINUE;
  }

  private taxiUpdate(): number {
    if (this.dead()) return FAILURE;
    const loco = this.loco();
    if (loco === undefined) return FAILURE;
    switch (loco.state()) {
      case 'arrived': return SUCCESS;
      case 'unreachable': return FAILURE;
      case 'idle': return ++this.taxiRetries > 3 ? FAILURE : CONTINUE;
      default: return CONTINUE;
    }
  }

  private taxiExit(): void {
    this.locoFlags(false);
    this.takeoffInProgress = false;
    this.landingInProgress = false;
    this.taxiInProgress = false;
    this.goalIssued = false;
  }

  // ---- awaiting the runway (JetAwaitingRunwayState) ----------------------------------------------------------------------------------------

  private awaitEnter(landing: boolean): number {
    this.takeoffInProgress = !landing;
    this.landingInProgress = landing;
    this.allowCircling = true;
    return CONTINUE;
  }

  private awaitUpdate(landing: boolean): number {
    if (this.dead()) return FAILURE;
    const pp = this.pp();
    if (pp === undefined) return SUCCESS; // no producer? just skip this step
    // you have to hold a space to reserve a runway
    if (pp.reserveSpace(this.obj.id, this.cfg.parkingOffset) === null) return FAILURE;
    if (pp.reserveRunway(this.obj.id, landing)) return SUCCESS;
    this.goalNone(); // can't get a runway? gotta wait
    return CONTINUE;
  }

  private awaitExit(): void {
    this.takeoffInProgress = false;
    this.landingInProgress = false;
    this.allowCircling = false;
  }

  // ---- the pause before take-off (JetPauseBeforeTakeoffState) ----------------------------------------------------------------------------

  private pauseEnter(): number {
    const obj = this.obj;
    this.takeoffInProgress = true;
    this.landingInProgress = false;
    this.pauseWhen = 0;
    this.pauseWhenTransfer = 0;
    this.pauseWaitedFor = 0;
    this.pauseResetTimer = false;
    this.pauseAfterburners = false;
    const pp = this.pp();
    if (pp === undefined) return SUCCESS;
    const info = pp.reserveSpace(obj.id, this.cfg.parkingOffset);
    if (info === null) return SUCCESS; // full?
    this.pauseFace = { x: info.runwayEnd.x, y: info.runwayEnd.y };
    return CONTINUE;
  }

  /** Another aircraft holds a take-off reservation and is still taxiing to the runway: wait for it (findWaiter). */
  private findWaiter(pp: ParkingRuntime): boolean {
    for (let i = 0; i < pp.runwayCount(); i++) {
      const id = pp.runwayReservation(i);
      if (id === 0 || id === this.obj.id) continue;
      const other = this.world.get(id);
      if (other === undefined) continue;
      if (jetControlOf(other)?.flightState === 'taxiToTakeoff') {
        if (this.pauseWaitedFor === 0) this.pauseWaitedFor = id;
        return true;
      }
    }
    return false;
  }

  private pauseUpdate(): number {
    const obj = this.obj;
    if (this.dead()) return FAILURE;
    // AIFaceState: turn toward the runway's end
    const bearing = atan2(this.pauseFace.y - obj.pos.y, this.pauseFace.x - obj.pos.x);
    const facing = Math.abs(stdDiff(bearing, obj.yaw)) < FACE_THRESHOLD;
    if (!facing) this.loco()?.faceTowards(bearing);
    const pp = this.pp();
    if (pp !== undefined && this.findWaiter(pp)) return CONTINUE;
    const now = this.world.tick;
    if (!this.pauseResetTimer) {
      // we may have had to wait, but now everyone else is ready: restart the countdown
      this.pauseWhen = now + this.cfg.takeoffPauseTicks;
      if (this.pauseWaitedFor === 0) {
        this.pauseWaitedFor = obj.id; // so we don't pick up anyone else
        this.pauseWhenTransfer = now + 1;
      } else {
        this.pauseWhenTransfer = now + 2; // 2 seems odd, but is correct
      }
      this.pauseResetTimer = true;
    }
    if (!this.pauseAfterburners) {
      setCondition(obj.conditions, 'jetAfterburner', true);
      this.pauseAfterburners = true;
    }
    // once the final wait starts, release the runway to the aircraft behind so it can start taxiing
    if (pp !== undefined && now >= this.pauseWhenTransfer) pp.transferRunwayReservationToNextInLineForTakeoff(obj.id);
    if (now >= this.pauseWhen) return facing ? SUCCESS : CONTINUE;
    return CONTINUE;
  }

  // ---- take-off and landing on a runway (JetTakeoffOrLandingState) -------------------------------------------------------------------------

  private takeoffEnter(landing: boolean): number {
    const obj = this.obj;
    if (this.dead()) return FAILURE;
    this.takeoffInProgress = !landing;
    this.landingInProgress = landing;
    this.allowAir = true;
    this.chooseLoco('normal');
    const loco = this.loco();
    if (loco === undefined) return FAILURE;
    const l = loco.locomotor;
    l.setMaxLift(null);
    this.takeoffMaxLift = l.maxLift(obj.slots.body?.damageState() ?? 'pristine');
    if (landing) l.setMaxSpeed(l.minSpeed);
    else l.setMaxLift(0);
    l.preciseZ = true;
    l.ultraAccurate = true;
    const pp = this.pp();
    if (pp === undefined) return SUCCESS; // no airfield? just skip this step
    const info = pp.reserveSpace(obj.id, this.cfg.parkingOffset);
    if (info === null) return FAILURE; // it's full
    // only for landing: a take-off may already have handed the runway to the aircraft behind
    if (landing && !pp.reserveRunway(obj.id, true)) return FAILURE;
    const nodes: Vec3[] = landing
      ? [info.runwayApproach, info.runwayEnd, info.runwayStart]
      : [{ x: info.runwayEnd.x, y: info.runwayEnd.y, z: info.runwayApproach.z }, info.runwayExit];
    const leg = this.route(nodes, ROUTE_SKIP, true);
    const last = leg[leg.length - 1] as Vec3;
    this.setGoal({ pos: { x: last.x, y: last.y }, mode: 'direct', arriveWithin: TAXI_ARRIVE, nodes: leg });
    this.goalIssued = true;
    return CONTINUE;
  }

  private takeoffUpdate(landing: boolean): number {
    const obj = this.obj;
    if (this.dead()) return FAILURE;
    const loco = this.loco();
    if (loco === undefined) return FAILURE;
    const pp = this.pp();
    if (landing) {
      loco.locomotor.setMaxLift(null);
    } else if (pp !== undefined) {
      pp.transferRunwayReservationToNextInLineForTakeoff(obj.id);
      // the nearer the end of the runway, the more lift (EA: not speed, which would lift off too early on a short deck)
      const info = pp.info(obj.id, this.cfg.parkingOffset);
      if (info !== null) {
        const dx = info.runwayEnd.x - obj.pos.x;
        const dy = info.runwayEnd.y - obj.pos.y;
        const dz = info.runwayEnd.z - obj.pos.z;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        let ratio = 1 - dist / info.runwayTakeoffDist;
        ratio *= ratio; // dampen it
        if (ratio < 0) ratio = 0;
        if (ratio > 1) ratio = 1;
        loco.locomotor.setMaxLift(this.takeoffMaxLift * ratio);
      }
    }
    switch (loco.state()) {
      case 'arrived': return SUCCESS;
      case 'unreachable': return FAILURE;
      default: return CONTINUE;
    }
  }

  private takeoffExit(landing: boolean): void {
    const obj = this.obj;
    const wasDone = this.loco()?.state() === 'arrived';
    this.takeoffInProgress = false;
    this.landingInProgress = false;
    setCondition(obj.conditions, 'jetAfterburner', false);
    const l = this.loco()?.locomotor;
    if (l !== undefined) {
      l.preciseZ = false;
      l.ultraAccurate = false;
      if (!this.dead()) l.setMaxLift(null); // don't restore lift if dead: it would fight the slow death
    }
    const pp = this.pp();
    if (!landing) {
      // a refill station's pad is for refilling, not a home: the aircraft gives it up as it leaves, whatever the config says
      if (pp !== undefined && (!this.cfg.keepsParkingSpaceWhenAirborne || pp.def.refillStation === true)) pp.releaseSpace(obj.id);
      setStatus(obj.status, 'parked', false);
      if (wasDone && !this.dead()) {
        obj.layer = 'air';
        this.world.emit({ type: 'tookOff', aircraft: obj.id, airfield: obj.producer ?? 0 });
      }
    } else if (wasDone && !this.dead()) {
      obj.layer = 'ground';
      this.world.emit({ type: 'landed', aircraft: obj.id, airfield: obj.producer ?? 0 });
    }
    pp?.releaseRunway(obj.id);
    this.goalIssued = false;
  }

  // ---- a helicopter's vertical take-off and landing (HeliTakeoffOrLandingState) ------------------------------------------------------------

  private heliLegEnter(landing: boolean): number {
    const obj = this.obj;
    this.takeoffInProgress = !landing;
    this.landingInProgress = landing;
    this.allowAir = true;
    this.chooseLoco('normal');
    this.locoFlags(true);
    this.legLanding = landing;
    const pp = this.pp();
    if (pp === undefined) return SUCCESS;
    let spot: Vec3;
    let approach: Vec3;
    if (this.isPadKind) {
      spot = landing ? { ...this.landingPad } : { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z };
      approach = { x: spot.x, y: spot.y, z: spot.z + pp.approachHeight + pp.landingDeckHeightOffset };
    } else {
      const info = pp.reserveSpace(obj.id, this.cfg.parkingOffset);
      if (info === null) return FAILURE;
      spot = info.parkingSpace;
      approach = { x: spot.x, y: spot.y, z: spot.z + (info.runwayApproach.z - info.runwayEnd.z) };
    }
    this.legPath = landing ? [approach, spot] : [spot, approach];
    this.legIndex = 0;
    this.goalIssued = false;
    return CONTINUE;
  }

  private heliLegUpdate(): number {
    const obj = this.obj;
    if (this.dead()) return FAILURE;
    const target = this.legPath[this.legIndex] as Vec3;
    if (!this.goalIssued) {
      // an explicit goal a hair ahead of the heading: a climb straight up has no bearing and must not swing the nose
      this.setGoal({ pos: { x: target.x + cos(obj.yaw) * 0.5, y: target.y + sin(obj.yaw) * 0.5 }, z: target.z, mode: 'direct', arriveWithin: 1, explicit: true });
      this.goalIssued = true;
    }
    const dx = obj.pos.x - target.x;
    const dy = obj.pos.y - target.y;
    const dz = obj.pos.z - target.z;
    // a fixed-wing jet cannot hover over a field spot: rising it climbs away, so only its height counts (a helicopter, which hovers, is judged on all three; a jet coming down is `fieldJetLandUpdate`)
    const flat = this.cfg.needsRunway && this.fieldRising;
    if ((flat ? 0 : dx * dx + dy * dy) + dz * dz <= HELI_LEG_THRESHOLD * HELI_LEG_THRESHOLD) {
      this.legIndex++;
      this.goalIssued = false;
    }
    return this.legIndex >= 2 ? SUCCESS : CONTINUE;
  }

  private heliLegExit(): void {
    const obj = this.obj;
    const done = this.legIndex >= 2;
    this.takeoffInProgress = false;
    this.landingInProgress = false;
    this.locoFlags(false);
    const l = this.loco()?.locomotor;
    if (l !== undefined && !this.dead()) l.setMaxLift(null);
    const pp = this.pp();
    if (this.legLanding) {
      this.allowAir = false;
      this.chooseLoco('taxiing');
      if (done && !this.dead()) this.world.emit({ type: 'landed', aircraft: obj.id, airfield: obj.producer ?? 0 });
    } else {
      if (pp !== undefined && (!this.cfg.keepsParkingSpaceWhenAirborne || pp.def.refillStation === true) && !this.isPadKind) pp.releaseSpace(obj.id);
      // a 2050 helicopter that rose from its pad is in the air (a Mantis built at the Flight Deck was left in layer `ground`, so Perch was refused for it, `canFieldLand`); Zero Hour content has no `fieldLanding`
      if (done && !this.dead() && this.cfg.fieldLanding) obj.layer = 'air';
      if (done && !this.dead()) this.world.emit({ type: 'tookOff', aircraft: obj.id, airfield: obj.producer ?? 0 });
    }
    this.goalIssued = false;
  }

  // ---- field landing (2050, FI-6a-9) -----------------------------------------------------------------------------------------------------------
  // `landAt` brings the aircraft straight down at a spot of the caller's choosing and leaves it standing there (layer `ground`, so ground weapons hit it); any order that is not a stop then lifts it
  // straight back up to the height it came down from and runs the order. The two legs are the helicopter's vertical legs (`heliLegUpdate`). Shared by the Mantis's Perch, the Breaker's drag-down
  // (6b-3) and the Flint's rough field (6b-7). Only with config `fieldLanding`, which no Zero Hour content writes.

  /**
   * Whether `landAt` would take the aircraft now: configured, in the air, free of any take-off or landing, and not already down. `force` (the Breaker's harpoon, FI-6b-3) lands a helicopter
   * whose config does not name `fieldLanding`; an aircraft that needs a runway never field-lands.
   */
  canFieldLand(force = false): boolean {
    this.ensureProducer();
    return (this.cfg.fieldLanding || (force && !this.cfg.needsRunway)) && !this.dead() && !this.fieldLanded && this.obj.layer === 'air' && this.allowAir && !this.takeoffInProgress && !this.landingInProgress;
  }

  /** True while the aircraft stands on a field spot (landed, and not yet lifting off). */
  isFieldLanded(): boolean {
    return this.fieldLanded;
  }

  /** True from the moment `landAt` was accepted until the aircraft stands (or the leg was lost). */
  isFieldLanding(): boolean {
    return this.flightState === 'fieldLand';
  }

  /** True while a field-landed aircraft rises again. */
  isFieldRising(): boolean {
    return this.fieldRising;
  }

  /** Lands at `spot` (the caller has checked it is legal: `legalLandingSpot`). Replaces what the aircraft was doing. False when `canFieldLand` is false. */
  landAt(spot: Vec3, force = false): boolean {
    if (!this.canFieldLand(force)) return false;
    this.fieldSpot = { x: spot.x, y: spot.y, z: spot.z };
    this.fieldRise = Math.max(0, this.obj.pos.z - groundHeight(this.world, this.obj.pos.x, this.obj.pos.y));
    this.hasPending = false;
    this.startFlight('fieldLand');
    return true;
  }

  /** 2050 tether (FI-6b-3): while on, every order to the aircraft is dropped, so a field-landed one stays down. Clearing it does not lift the aircraft. */
  holdDown(on: boolean): void {
    this.fieldHold = on;
  }

  /** True while a tether holds the aircraft down. */
  isHeldDown(): boolean {
    return this.fieldHold;
  }

  /**
   * The aircraft was just disabled. The controller's update does not run while it is off, but the rough-field reload runs against the world's clock, so it would finish while the Flint is off and
   * it would rise the moment it is back. The clock stops here and starts again from the rounds it has (the clip is kept as the reload filled it). Only a rough field in use is touched.
   */
  disabledEdge(): void {
    if (this.roughActive) this.roughBegun = false;
  }

  /** Lifts a field-landed aircraft straight up with no order to run afterwards. False when it is not standing on a field spot, or while a tether holds it down. */
  takeOff(): boolean {
    if (!this.fieldLanded || this.dead() || this.fieldHold) return false;
    this.hasPending = false;
    this.startFlight('takingOff');
    return true;
  }

  /**
   * A fixed-wing jet coming down on a field spot. It cannot hover, and it turns in a circle wider than the helicopter's arrival test, so it would circle the spot for ever: the first leg ends when it
   * is within `FIELD_JET_ARRIVE` of the spot, and the second brings it straight down with its sideways speed taken off and pinned over the spot (the same magic placement as `orientUpdate`).
   */
  private fieldJetLandUpdate(): number {
    const obj = this.obj;
    if (this.dead()) return FAILURE;
    const spot = this.fieldSpot;
    if (this.legIndex === 0) {
      const dx = obj.pos.x - spot.x;
      const dy = obj.pos.y - spot.y;
      if (dx * dx + dy * dy > FIELD_JET_ARRIVE_SQ) {
        if (!this.goalIssued) {
          this.setGoal({ pos: { x: spot.x, y: spot.y }, z: obj.pos.z, mode: 'direct', arriveWithin: 1, explicit: true });
          this.goalIssued = true;
        }
        return CONTINUE;
      }
      this.legIndex = 1;
      this.goalIssued = false;
    }
    obj.pos.x = spot.x;
    obj.pos.y = spot.y;
    const v = obj.slots.physics?.velocity;
    if (v !== undefined) {
      v.x = 0;
      v.y = 0;
    }
    if (!this.goalIssued) {
      this.setGoal({ pos: { x: spot.x + cos(obj.yaw) * 0.5, y: spot.y + sin(obj.yaw) * 0.5 }, z: spot.z, mode: 'direct', arriveWithin: 1, explicit: true });
      this.goalIssued = true;
    }
    if (obj.pos.z - spot.z <= HELI_LEG_THRESHOLD) {
      this.legIndex = 2;
      return SUCCESS;
    }
    return CONTINUE;
  }

  private fieldLandEnter(): number {
    const obj = this.obj;
    if (this.dead()) return FAILURE;
    this.takeoffInProgress = false;
    this.landingInProgress = true;
    this.locoFlags(true);
    this.legLanding = true;
    const s = this.fieldSpot;
    this.legPath = [{ x: s.x, y: s.y, z: obj.pos.z }, { x: s.x, y: s.y, z: s.z }];
    this.legIndex = 0;
    this.goalIssued = false;
    return CONTINUE;
  }

  private fieldLandExit(): void {
    const obj = this.obj;
    const done = this.legIndex >= 2;
    this.takeoffInProgress = false;
    this.landingInProgress = false;
    this.locoFlags(false);
    const l = this.loco()?.locomotor;
    if (l !== undefined && !this.dead()) l.setMaxLift(null);
    if (done && !this.dead()) {
      this.fieldLanded = true;
      this.allowAir = false;
      obj.layer = 'ground';
      if (this.cfg.needsRunway) {
        // a fixed-wing jet touches down moving: it stops on the spot it was sent to (the same magic placement as `orientUpdate`)
        obj.slots.physics?.scrub();
        obj.pos.x = this.fieldSpot.x;
        obj.pos.y = this.fieldSpot.y;
        obj.pos.z = this.fieldSpot.z;
      }
      if (this.roughActive) setStatus(obj.status, 'noAttack', true); // reloading in the open: it neither fires its first rounds back nor drives off after a target
      this.chooseLoco('taxiing');
      // a unit with no taxiing set keeps its hover locomotor, which would climb back to its preferred height: standing on the field it prefers none
      if (l !== undefined) l.preferredHeight = 0;
    } else {
      this.fieldSpot = { x: 0, y: 0, z: 0 };
      this.fieldRise = 0;
    }
    this.goalIssued = false;
  }

  private fieldRiseEnter(): number {
    const obj = this.obj;
    if (this.roughActive) this.endRough();
    this.fieldLanded = false;
    this.fieldRising = true;
    this.takeoffInProgress = true;
    this.landingInProgress = false;
    this.allowAir = true;
    obj.layer = 'air';
    this.chooseLoco('normal');
    this.locoFlags(true);
    this.legLanding = false;
    this.legPath = [{ x: obj.pos.x, y: obj.pos.y, z: obj.pos.z }, { x: obj.pos.x, y: obj.pos.y, z: groundHeight(this.world, obj.pos.x, obj.pos.y) + this.fieldRise }];
    this.legIndex = 0;
    this.goalIssued = false;
    return CONTINUE;
  }

  private fieldRiseExit(): void {
    this.fieldRising = false;
    this.takeoffInProgress = false;
    this.landingInProgress = false;
    this.locoFlags(false);
    const l = this.loco()?.locomotor;
    if (l !== undefined && !this.dead()) l.setMaxLift(null);
    if (l !== undefined) l.preferredHeight = l.def.preferredHeight;
    this.fieldSpot = { x: 0, y: 0, z: 0 };
    this.fieldRise = 0;
    this.goalIssued = false;
  }

  // ---- rough field (2050, FI-6b-7) ---------------------------------------------------------------------------------------------------------------
  // The Flint out of ammo with no airfield slot within 1500 lands vertically at the nearest legal open spot within 200, toward its HQ, and reloads there at a quarter of the Airstrip's speed,
  // then rises and carries on. Otherwise it goes home as before (and circles a dead airfield). Only with config `roughField` (and `fieldLanding`); no Zero Hour content writes either.

  /** Takes the aircraft down in the open when it is out of ammo and no airfield slot lies within reach. False (nothing changed) when the rule does not apply or no legal spot exists. */
  private tryRoughField(): boolean {
    if (!this.cfg.roughField || !this.canFieldLand()) return false;
    const obj = this.obj;
    const af = this.findAirfield();
    if (af !== undefined) {
      const dx = af.pos.x - obj.pos.x;
      const dy = af.pos.y - obj.pos.y;
      if (dx * dx + dy * dy <= ROUGH_AIRFIELD_RANGE_SQ) return false;
    }
    // its HQ: the lowest-id command centre it owns (the scan is in ascending id order)
    let hq: SimObject | undefined;
    for (const o of this.world.objects()) {
      if (o.owner === obj.owner && o.template.kinds.includes('commandCenter') && !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying') && !hasStatus(o.status, 'underConstruction')) { hq = o; break; }
    }
    let near: Vec2 = { x: obj.pos.x, y: obj.pos.y };
    if (hq !== undefined) {
      const dx = hq.pos.x - obj.pos.x;
      const dy = hq.pos.y - obj.pos.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0) {
        const dist = Math.sqrt(d2);
        const k = Math.min(ROUGH_SPOT_SHIFT, dist) / dist;
        near = { x: obj.pos.x + dx * k, y: obj.pos.y + dy * k };
      }
    }
    const spot = legalLandingSpot(this.world, obj, near, ROUGH_SPOT_RADIUS);
    if (spot === null) return false;
    this.roughActive = true;
    this.roughBegun = false;
    if (!this.landAt(spot)) {
      this.roughActive = false;
      return false;
    }
    return true;
  }

  /** The rough field is over (the Flint rises, died, or lost its landing): the flags and the hold on its fire go. */
  private endRough(): void {
    this.roughActive = false;
    this.roughBegun = false;
    setStatus(this.obj.status, 'noAttack', false);
  }

  /** Each tick while a rough field is in use: once down, runs the slow reload; when every clip is full, rises (the order that came in meanwhile then runs). */
  private roughUpdate(): void {
    if (this.dead()) { this.endRough(); return; }
    if (!this.fieldLanded) {
      if (this.flightState !== 'fieldLand' && !this.fieldRising) this.endRough(); // the landing was lost
      return;
    }
    if (this.fieldRising) return;
    const weapons = weaponsOf(this.obj);
    if (weapons === undefined) { this.endRough(); return; }
    const now = this.world.tick;
    if (!this.roughBegun) {
      let time = 0;
      for (const slot of WEAPON_SLOTS) {
        const { remaining, clipSize } = weapons.ammoOf(slot);
        let rt = weapons.clipReloadTicks(slot);
        if (clipSize > 0) rt = Math.floor((rt * (clipSize - remaining)) / clipSize);
        if (rt > time) time = rt;
      }
      time = this.rearmed(Math.max(1, time) * ROUGH_RELOAD_SLOWDOWN);
      this.reloadTime = time;
      this.reloadDone = time + now;
      this.roughBegun = true;
      return;
    }
    let allDone = true;
    for (const slot of WEAPON_SLOTS) {
      const { clipSize } = weapons.ammoOf(slot);
      if (clipSize === 0) continue;
      if (now >= this.reloadDone) weapons.setClipPercentFull(slot, 1, false);
      else weapons.setClipPercentFull(slot, (this.reloadTime - (this.reloadDone - now)) / this.reloadTime, false);
      if (weapons.ammoOf(slot).remaining !== clipSize) allDone = false;
    }
    if (allDone) {
      this.endRough();
      this.startFlight('takingOff'); // hasPending stays: the order that waited runs once it is up
    }
  }

  // ---- returning for landing (JetOrHeliReturnForLandingState) --------------------------------------------------------------------------------

  /** EA `findSuitableAirfield`: the closest allied airfield that has a slot for this aircraft (reserving it). */
  private findAirfield(): SimObject | undefined {
    let best: SimObject | undefined;
    let bestD = Infinity;
    for (const a of this.world.objects()) {
      if (a.owner === 0 && this.obj.owner !== 0) continue;
      const rel = a.owner === this.obj.owner ? 'allies' : this.world.relationship(this.obj.owner, a.owner);
      if (rel !== 'allies') continue;
      const pp = parkingOf(a);
      if (pp === undefined || hasStatus(a.status, 'underConstruction') || hasStatus(a.status, 'destroyed') || hasStatus(a.status, 'dying') || hasStatus(a.status, 'sold')) continue;
      const dx = a.pos.x - this.obj.pos.x;
      const dy = a.pos.y - this.obj.pos.y;
      const d = dx * dx + dy * dy;
      if (d < bestD || (d === bestD && best !== undefined && a.id < best.id)) {
        // a pad kind (a helicopter) needs no pad, but a 2050 capacity field still limits how many aircraft it may take
        const needsRoom = !this.isPadKind || pp.def.capacity !== undefined;
        if (needsRoom && !pp.hasAvailableSpaceFor(this.obj.template) && !pp.hasReservedSpace(this.obj.id)) continue;
        best = a;
        bestD = d;
      }
    }
    return best;
  }

  private returningEnter(): number {
    const obj = this.obj;
    let pp = this.pp();
    if (pp === undefined) {
      // nuke the producer id, since it's dead, and look for another airfield
      obj.producer = null;
      const a = this.findAirfield();
      pp = a === undefined ? undefined : parkingOf(a);
      if (a === undefined || pp === undefined) return FAILURE;
      obj.producer = a.id;
    }
    this.chooseLoco('normal');
    let goal: Vec3;
    if (this.isPadKind) {
      goal = { ...this.landingPad };
      if (goal.x === 0 && goal.y === 0 && goal.z === 0) {
        const a = this.airfieldObj(obj.producer);
        goal = a === undefined ? { ...obj.pos } : { ...a.pos };
      }
    } else {
      const info = pp.reserveSpace(obj.id, this.cfg.parkingOffset);
      if (info !== null) {
        goal = this.approachGoal(info);
      } else if (pp.def.refillStation === true) {
        // every pad is taken: fly to the deck and hold there, asking again each tick, until it is this aircraft's turn
        this.padWait = true;
        goal = this.padWaitGoal(pp);
      } else {
        return FAILURE;
      }
    }
    this.returnGoal = goal;
    this.setGoal({ pos: { x: goal.x, y: goal.y }, z: goal.z, mode: 'direct', arriveWithin: 1 });
    this.goalIssued = true;
    return CONTINUE;
  }

  /** Where an aircraft waiting for a pad flies to and holds: over the airfield, at the approach height. */
  private padWaitGoal(pp: ParkingRuntime): Vec3 {
    const a = pp.airfield;
    return { x: a.pos.x, y: a.pos.y, z: a.pos.z + pp.approachHeight };
  }

  /** 2050 refill station: asks for a pad again; once it has one the aircraft goes in as any returning aircraft does. Until then it flies to the deck and circles or hovers over it. */
  private padWaitUpdate(loco: LocomotionImpl): number {
    const pp = this.pp();
    if (pp === undefined) return FAILURE;
    const info = pp.reserveSpace(this.obj.id, this.cfg.parkingOffset);
    if (info !== null) {
      this.padWait = false;
      const goal = this.approachGoal(info);
      this.returnGoal = goal;
      this.setGoal({ pos: { x: goal.x, y: goal.y }, z: goal.z, mode: 'direct', arriveWithin: 1 });
      this.goalIssued = true;
      return CONTINUE;
    }
    const hold = this.padWaitGoal(pp);
    const dx = hold.x - this.obj.pos.x;
    const dy = hold.y - this.obj.pos.y;
    if (dx * dx + dy * dy < PAD_WAIT_HOLD * PAD_WAIT_HOLD) this.goalNone(); // over the deck: circle or hover where it is
    else if (loco.state() === 'idle') this.setGoal({ pos: { x: hold.x, y: hold.y }, z: hold.z, mode: 'direct', arriveWithin: 1 });
    return CONTINUE;
  }

  private returningUpdate(): number {
    if (this.dead()) return FAILURE;
    const loco = this.loco();
    if (loco === undefined) return FAILURE;
    if (this.stationLost()) {
      // the refill station died, was sold or was captured on the way (or while this one waited for a pad): give up its pad, and the dead-airfield states look for another airfield
      this.pp()?.releaseSpace(this.obj.id);
      return FAILURE;
    }
    if (this.padWait) return this.padWaitUpdate(loco);
    // a pad jet cannot hover over its pad: it is home once it is within a turning circle of the column, and comes down from there (`padLegEnter`)
    if (this.padJet) {
      const dx = this.returnGoal.x - this.obj.pos.x;
      const dy = this.returnGoal.y - this.obj.pos.y;
      if (dx * dx + dy * dy <= FIELD_JET_ARRIVE_SQ) return SUCCESS;
    }
    switch (loco.state()) {
      case 'arrived': return SUCCESS;
      case 'unreachable': return FAILURE;
      case 'idle':
        this.setGoal({ pos: { x: this.returnGoal.x, y: this.returnGoal.y }, z: this.returnGoal.z, mode: 'direct', arriveWithin: 1 });
        return CONTINUE;
      default: return CONTINUE;
    }
  }

  /** Where a returning aircraft flies to: a pad jet's pad column at the clearing height; a runway jet's approach point; a helicopter's parking point. */
  private approachGoal(info: PPInfo): Vec3 {
    const pad = this.pp()?.def.padFlight;
    if (this.cfg.needsRunway && pad !== undefined) return { x: info.parkingSpace.x, y: info.parkingSpace.y, z: info.parkingSpace.z + pad.clearHeight };
    return this.cfg.needsRunway ? info.runwayApproach : info.parkingSpace;
  }

  // ---- pad flight (2050, ParkingDef.padFlight) ---------------------------------------------------------------------------------------------
  // A fixed-wing aircraft on a pad rises straight up off it to the clearing height (above every tall part of the building) and flies on as a jet does. Home, it comes down onto
  // its pad from there: the last of the way over the pad's column, with its parking heading already set in the air (a turn on the deck would sweep its hull into the next pad's).
  // The position is held on the column, as `fieldJetLandUpdate` holds a jet on its field spot. Nothing taxis on the deck and no runway is reserved.

  /**
   * Starts a rise (`landing` false) or a landing (true) on the aircraft's own pad: the pad it holds (a take-off's is one it is parked on; a landing's was reserved when it turned
   * for home). Fails with no pad to hold.
   */
  private padLegEnter(landing: boolean): number {
    if (this.dead()) return FAILURE;
    const pp = this.pp();
    const pad = pp?.def.padFlight;
    if (pp === undefined || pad === undefined) return FAILURE;
    if (!landing && !this.liftDue(pp)) {
      this.liftWaiting = true; // held on its pad: `takingOff` asks again each tick
      return CONTINUE;
    }
    const info = pp.reserveSpace(this.obj.id, this.cfg.parkingOffset);
    if (info === null) return FAILURE;
    if (!landing) {
      this.liftWaiting = false;
      this.liftTick = this.world.tick;
    }
    this.takeoffInProgress = !landing;
    this.landingInProgress = landing;
    this.allowAir = true;
    this.chooseLoco('normal');
    this.locoFlags(true);
    this.legLanding = landing;
    this.padLeg = true;
    this.padSpot = { x: info.parkingSpace.x, y: info.parkingSpace.y, z: info.parkingSpace.z };
    this.padTop = info.parkingSpace.z + pad.clearHeight;
    this.legIndex = landing ? -1 : 0; // a landing starts by closing on the column (-1), then climbs (0), turns and descends (1)
    this.padCloseStep = -1;
    if (landing) {
      // the speed it came in at is the first close step; the velocity is cleared so the physics does not add it again on the next tick
      const v = this.obj.slots.physics?.velocity;
      this.padCloseStep = v === undefined ? 0 : hypot(v.x, v.y);
      if (v !== undefined) {
        v.x = 0;
        v.y = 0;
      }
      this.padCloseYaw = this.obj.yaw;
      this.loco()?.locomotor.pinSpeed(true); // a wing cannot hover: held still while the close moves it by hand
    }
    this.goalIssued = false;
    return CONTINUE;
  }

  /**
   * One tick of a pad leg, held on the column with no sideways speed. A rise climbs to `padTop`. A landing climbs to `padTop` and turns to the parking heading there (legIndex 0),
   * then comes straight down (legIndex 1).
   */
  private padLegUpdate(): number {
    const obj = this.obj;
    if (this.dead()) return FAILURE;
    const loco = this.loco();
    if (loco === undefined) return FAILURE;
    const spot = this.padSpot;
    const v = obj.slots.physics?.velocity;
    const info = this.pp()?.info(obj.id, this.cfg.parkingOffset);
    if (info === undefined || info === null) return FAILURE;
    if (this.legLanding && this.legIndex === -1) return this.padCloseUpdate(spot);
    obj.pos.x = spot.x;
    obj.pos.y = spot.y;
    if (v !== undefined) {
      v.x = 0;
      v.y = 0;
    }
    if (!this.legLanding) {
      // the parking heading is held: a rise is straight up, not a turn
      this.turnInPlace(info.parkingOrientation);
      if (!this.goalIssued) {
        this.setGoal({ pos: { x: spot.x + cos(obj.yaw) * 0.5, y: spot.y + sin(obj.yaw) * 0.5 }, z: this.padTop, mode: 'direct', arriveWithin: 1, explicit: true });
        this.goalIssued = true;
      }
      if (obj.pos.z >= this.padTop - HELI_LEG_THRESHOLD) {
        this.legIndex = 2;
        return SUCCESS;
      }
      return CONTINUE;
    }
    if (this.legIndex === 0) {
      if (!this.goalIssued) {
        this.setGoal({ pos: { x: spot.x, y: spot.y }, z: this.padTop, mode: 'direct', arriveWithin: 1, explicit: true });
        this.goalIssued = true;
      }
      if (obj.pos.z < this.padTop - HELI_LEG_THRESHOLD) return CONTINUE;
      if (!this.turnInPlace(info.parkingOrientation)) return CONTINUE;
      this.legIndex = 1;
      this.goalIssued = false;
      return CONTINUE;
    }
    this.turnInPlace(info.parkingOrientation);
    if (!this.goalIssued) {
      this.setGoal({ pos: { x: spot.x + cos(obj.yaw) * 0.5, y: spot.y + sin(obj.yaw) * 0.5 }, z: spot.z, mode: 'direct', arriveWithin: 1, explicit: true });
      this.goalIssued = true;
    }
    if (obj.pos.z - spot.z <= HELI_LEG_THRESHOLD) {
      this.legIndex = 2;
      return SUCCESS;
    }
    return CONTINUE;
  }

  /**
   * Pad order and spacing (2050 pad flight): a rise starts only when no other rise on this airfield started within `LIFT_GAP` ticks, and an aircraft waiting for its
   * turn goes after any waiting aircraft on a lower pad (ties by id). A lone rise, with no other rise in the gap and no one waiting ahead, never waits.
   */
  private liftDue(pp: ParkingRuntime): boolean {
    const now = this.world.tick;
    const mine = pp.spaceIndex(this.obj.id);
    let last = -Infinity;
    for (const o of this.world.objects()) {
      if (o.id === this.obj.id || o.producer !== this.obj.producer) continue;
      const jc = jetControlOf(o);
      if (jc === undefined) continue;
      if (jc.liftTick >= 0 && jc.liftTick > last) last = jc.liftTick;
      if (jc.liftWaiting && jc.flightState === 'takingOff') {
        const pad = pp.spaceIndex(o.id);
        const theirs = pad < 0 ? Infinity : pad; // no pad index: sorts after every pad
        if (theirs < mine || (theirs === mine && o.id < this.obj.id)) return false;
      }
    }
    return last === -Infinity || now - last >= LIFT_GAP;
  }

  /**
   * A landing jet's close on its column (legIndex -1), from where `returningUpdate` handed it over. Each tick the jet is moved by hand toward the column by the lesser of half
   * the distance left and its last step, so it slows as it comes and never moves faster than it was already travelling (the first step is the speed it arrived at). The
   * physics is not relied on for this: a pinned locomotor brakes a velocity set here, so a step set as velocity fell far short. The distance halves each tick once the
   * steps are shorter than that, so the close ends within a few ticks of its start (`PAD_CLOSE_EPS`, a last correction well under a unit). Its heading is held (the
   * locomotor would turn it toward the next step) and its velocity is zero, so the physics adds nothing.
   */
  private padCloseUpdate(spot: Vec3): number {
    const obj = this.obj;
    const v = obj.slots.physics?.velocity;
    const l = this.loco()?.locomotor;
    if (this.padCloseStep < 0) this.padCloseStep = v === undefined ? 0 : hypot(v.x, v.y);
    if (v !== undefined) {
      v.x = 0;
      v.y = 0;
    }
    obj.yaw = this.padCloseYaw;
    const dx = spot.x - obj.pos.x;
    const dy = spot.y - obj.pos.y;
    const d = hypot(dx, dy);
    if (d <= PAD_CLOSE_EPS) {
      obj.pos.x = spot.x;
      obj.pos.y = spot.y;
      l?.pinSpeed(false);
      this.legIndex = 0;
      this.goalIssued = false;
      return CONTINUE;
    }
    const step = Math.min(this.padCloseStep, d * PAD_CLOSE_FRACTION);
    this.padCloseStep = step;
    obj.pos.x += (dx / d) * step;
    obj.pos.y += (dy / d) * step;
    this.setGoal({ pos: { x: obj.pos.x, y: obj.pos.y }, z: this.padTop, mode: 'direct', arriveWithin: 1, explicit: true });
    return CONTINUE;
  }

  /** Turns the aircraft on the spot toward `want` by at most `PAD_TURN_PER_TICK` a tick. True once it has that heading (set exactly). */
  private turnInPlace(want: number): boolean {
    const obj = this.obj;
    const d = stdDiff(want, obj.yaw);
    if (Math.abs(d) <= 0.001) {
      obj.yaw = want;
      return true;
    }
    obj.yaw = normalizeAngle(obj.yaw + Math.max(-PAD_TURN_PER_TICK, Math.min(PAD_TURN_PER_TICK, d)));
    return false;
  }

  /**
   * The end of a pad leg. A rise leaves the aircraft in the air over its pad (a jet on a refill station gives the pad up as it leaves, as on a runway). A landing puts it down on its
   * pad, on the ground, at the parking point; `orient` then parks it, its heading already the parking heading.
   */
  private padLegExit(): void {
    const obj = this.obj;
    const done = this.legIndex >= 2;
    this.padLeg = false;
    this.takeoffInProgress = false;
    this.landingInProgress = false;
    this.locoFlags(false);
    const l = this.loco()?.locomotor;
    if (l !== undefined && !this.dead()) l.setMaxLift(null);
    // a landing that ends in its close on the column (the airfield was lost, or the jet was ordered away) still has the locomotor pinned: the jet would hang in the air for good
    if (this.legLanding && this.legIndex < 0) l?.pinSpeed(false);
    const pp = this.pp();
    if (!this.legLanding) {
      if (done && !this.dead()) {
        obj.layer = 'air';
        setStatus(obj.status, 'parked', false);
        this.world.emit({ type: 'tookOff', aircraft: obj.id, airfield: obj.producer ?? 0 });
        if (pp !== undefined && (!this.cfg.keepsParkingSpaceWhenAirborne || pp.def.refillStation === true)) pp.releaseSpace(obj.id);
      } else if (!this.dead() && obj.slots.physics?.isAirborne()) {
        obj.layer = 'air'; // a rise cut short (the airfield was sold or lost) with the jet already off the ground: it is flying, and must not stay in the ground layer
      }
    } else if (done && !this.dead()) {
      obj.slots.physics?.scrub();
      obj.pos.x = this.padSpot.x;
      obj.pos.y = this.padSpot.y;
      obj.pos.z = this.padSpot.z;
      obj.layer = 'ground';
      this.allowAir = false;
      this.loco()?.clearGoal(); // the descent's goal must not carry the aircraft off its pad as it parks
      this.chooseLoco('taxiing');
      this.world.emit({ type: 'landed', aircraft: obj.id, airfield: obj.producer ?? 0 });
    }
    this.goalIssued = false;
  }

  // ---- parking (JetOrHeliParkOrientState) and reloading ------------------------------------------------------------------------------------

  private orientEnter(): number {
    if (this.isPadKind) return SUCCESS;
    this.takeoffInProgress = false;
    this.landingInProgress = true;
    return CONTINUE;
  }

  private orientUpdate(): number {
    const obj = this.obj;
    if (this.dead()) return FAILURE;
    const pp = this.pp();
    if (pp === undefined) return FAILURE;
    const info = pp.reserveSpace(obj.id, this.cfg.parkingOffset);
    if (info === null) return FAILURE;
    if (Math.abs(stdDiff(obj.yaw, info.parkingOrientation)) <= 0.001) {
      setStatus(obj.status, 'parked', true);
      this.world.emit({ type: 'parked', aircraft: obj.id, airfield: obj.producer ?? 0 });
      return SUCCESS;
    }
    // magically position it correctly
    obj.slots.physics?.scrub();
    obj.pos.x = info.parkingSpace.x;
    obj.pos.y = info.parkingSpace.y;
    this.loco()?.faceTowards(info.parkingOrientation);
    return CONTINUE;
  }

  private reloadEnter(): number {
    const obj = this.obj;
    ablativeRenew(obj); // 2050 Ablative Airframes: rearming at the airfield renews the layer
    this.takeoffInProgress = false;
    this.landingInProgress = false;
    this.useSpecialReturnLoco = false;
    const weapons = weaponsOf(obj);
    let time = 0;
    if (weapons !== undefined) {
      for (const slot of WEAPON_SLOTS) {
        const { remaining, clipSize } = weapons.ammoOf(slot);
        let rt = weapons.clipReloadTicks(slot);
        if (clipSize > 0) rt = Math.floor((rt * (clipSize - remaining)) / clipSize); // bias by the amount empty
        if (rt > time) time = rt;
      }
    }
    if (time < 1) time = 1;
    time = this.rearmed(time);
    this.reloadTime = time;
    this.reloadDone = time + this.world.tick;
    return CONTINUE;
  }

  /** 2050 `air.rearm` (a general's player factor): a reload of `time` ticks takes `time / factor`, so 1.33 shortens it by a quarter. A player with no such factor gets `time` back unchanged. */
  private rearmed(time: number): number {
    const factor = playerFactor(this.world, this.obj.owner, 'air.rearm');
    return factor === 1 ? time : Math.max(1, Math.floor(time / factor));
  }

  private reloadUpdate(): number {
    const weapons = weaponsOf(this.obj);
    if (weapons === undefined) return SUCCESS;
    const now = this.world.tick;
    let allDone = true;
    for (const slot of WEAPON_SLOTS) {
      const { remaining, clipSize } = weapons.ammoOf(slot);
      if (clipSize === 0) continue; // an unlimited weapon is never "reloaded"
      if (now >= this.reloadDone) weapons.setClipPercentFull(slot, 1, false);
      else weapons.setClipPercentFull(slot, (this.reloadTime - (this.reloadDone - now)) / this.reloadTime, false);
      if (weapons.ammoOf(slot).remaining !== clipSize) allDone = false;
      void remaining;
    }
    return allDone ? SUCCESS : CONTINUE;
  }

  // ---- the dead airfield -------------------------------------------------------------------------------------------------------------------

  private returnDeadEnter(): number {
    this.returnGoal = { ...this.producerLocation };
    this.setGoal({ pos: { x: this.returnGoal.x, y: this.returnGoal.y }, z: this.returnGoal.z, mode: 'direct', arriveWithin: 1 });
    this.goalIssued = true;
    return CONTINUE;
  }

  private returnDeadUpdate(): number {
    if (this.dead()) return FAILURE;
    const loco = this.loco();
    if (loco === undefined) return FAILURE;
    switch (loco.state()) {
      case 'arrived': return SUCCESS;
      case 'unreachable': return FAILURE;
      default: return CONTINUE;
    }
  }

  private circleDeadEnter(): number {
    const weapons = weaponsOf(this.obj);
    // placed on the map rather than spawned, and merely idle: nothing to circle for
    if (!(weapons?.outOfReturnToBaseAmmo() ?? false) && (this.obj.producer === null || this.obj.producer === 0)) return FAILURE;
    this.goalNone(); // just stay where we are
    this.circleCheck = AIRFIELD_CHECK_TICKS;
    return CONTINUE;
  }

  private circleDeadUpdate(): number {
    const obj = this.obj;
    this.goalNone();
    const rate = this.cfg.outOfAmmoDamagePerSecond;
    if (rate > 0) {
      const body = obj.slots.body;
      if (body !== undefined) {
        // the share per second of the maximum health, per tick (EA: unresistable damage with no source)
        obj.slots.body?.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: (rate / 30) * body.maxHealth, weapon: null });
      }
    }
    if (--this.circleCheck <= 0) {
      this.circleCheck = AIRFIELD_CHECK_TICKS;
      const a = this.findAirfield();
      if (a !== undefined) {
        obj.producer = a.id;
        return SUCCESS;
      }
    }
    return CONTINUE;
  }

  // ---- hash ----------------------------------------------------------------------------------------------------------------------------------

  private writeFlightHash(h: HashWriter): void {
    h.i32(this.flightState === null ? -1 : FLIGHT_STATES.indexOf(this.flightState));
    h.u32(this.taxiRetries);
    h.f64(this.pauseWhen);
    h.f64(this.pauseWhenTransfer);
    h.u32(this.pauseWaitedFor);
    h.u8((this.pauseResetTimer ? 1 : 0) | (this.pauseAfterburners ? 2 : 0) | (this.legLanding ? 4 : 0) | (this.goalIssued ? 8 : 0) | (this.padWait ? 16 : 0) | (this.refillHome ? 32 : 0) | (this.vacated ? 64 : 0) | (this.seeking ? 128 : 0));
    h.f64(this.takeoffMaxLift);
    h.u32(this.legIndex);
    h.f64(this.reloadTime);
    h.f64(this.reloadDone);
    h.i32(this.circleCheck);
  }

  /** Everything this controller keeps. A helicopter that was never near an airfield writes nothing, so its hash is the M4 one. */
  writeHash(h: HashWriter): void {
    if (!this.cfg.needsRunway && this.obj.producer === null && !this.hasPending && this.flightState === null && !this.fieldLanded && !this.fieldRising) return;
    h.u32((this.allowAir ? 1 : 0) | (this.takeoffInProgress ? 2 : 0) | (this.landingInProgress ? 4 : 0) | (this.taxiInProgress ? 8 : 0)
      | (this.allowCircling ? 16 : 0) | (this.hasPending ? 32 : 0) | (this.hasProducerLocation ? 64 : 0) | (this.useSpecialReturnLoco ? 128 : 0)
      | (this.allowInterruptForReload ? 256 : 0));
    h.u32(this.obj.producer ?? 0);
    h.f64(this.attackLocoExpire);
    h.f64(this.attackersMissExpire);
    h.f64(this.returnToBaseTick);
    h.bool(this.wasEngaged);
    h.f64(this.landingPad.x);
    h.f64(this.landingPad.y);
    h.f64(this.landingPad.z);
    h.bool(this.mostRecent !== null);
    if (this.mostRecent !== null) {
      h.u8(CMD_KINDS.indexOf(this.mostRecent.kind));
      h.f64(this.mostRecent.x);
      h.f64(this.mostRecent.y);
      h.u32(this.mostRecent.id);
      h.u8(this.mostRecent.source === 'player' ? 1 : 0);
      if (this.mostRecent.kind === 'guardZone') h.f64(this.mostRecent.radius ?? 0); // a Guard Area only, so every other order hashes as before
    }
    this.writeFlightHash(h);
    // written only while a field landing is in progress or the aircraft stands on one, so every other aircraft hashes as before
    if (this.fieldLanded || this.fieldRising || this.flightState === 'fieldLand' || this.fieldHold) {
      h.u8((this.fieldLanded ? 1 : 0) | (this.fieldRising ? 2 : 0) | (this.fieldHold ? 4 : 0) | (this.roughActive ? 8 : 0) | (this.roughBegun ? 16 : 0));
      h.f64(this.fieldSpot.x);
      h.f64(this.fieldSpot.y);
      h.f64(this.fieldSpot.z);
      h.f64(this.fieldRise);
    }
    if (this.holdAttack) h.u8(1); // a line run only, so every other aircraft hashes as before
    // a pad leg only, so every other aircraft hashes as before
    if (this.padLeg) {
      h.u8(1);
      h.f64(this.padSpot.x);
      h.f64(this.padSpot.y);
      h.f64(this.padSpot.z);
      h.f64(this.padTop);
      h.i32(this.legIndex);
      h.f64(this.padCloseStep);
      h.f64(this.padCloseYaw);
    }
    // a rise on a pad airfield only, so every other aircraft hashes as before
    if (this.liftTick >= 0 || this.liftWaiting) {
      h.u8(2);
      h.i32(this.liftTick);
      h.u8(this.liftWaiting ? 1 : 0);
    }
  }
}

// ---- the slot wrapper ----------------------------------------------------------------------------------------------------------------------

/** The behaviours that send a unit looking for targets (`ai/states/hunt.ts`, `guardArea.ts`): a jet on the ground takes off before it may run one. */
const SEEK_BEHAVIOURS: ReadonlySet<string> = new Set(['hunt', 'attackArea', 'guardArea']);

/** The `AiSlot` a jet exposes: orders go through the controller; everything else is the ground machine's. */
// persist: derived - the jet controller and the machine slot, both reachable (the component's $state and slots)
export function wrapSlot(control: JetControl, base: AiSlot): AiSlot {
  const cmd = (kind: CmdKind, x = 0, y = 0, id = 0, source: AiCommandSource = 'player', points?: readonly Vec2[]): Cmd => ({ kind, x, y, id, source, ...(points === undefined ? {} : { points }) });
  return {
    ...base,
    moveTo: (to) => control.submit(cmd('move', to.x, to.y)),
    attackMove: (to) => control.submit(cmd('attackMove', to.x, to.y)),
    attackObject: (target) => control.submit(cmd('attackObject', 0, 0, target)),
    attackPosition: (to) => control.submit(cmd('attackPosition', to.x, to.y)),
    guardPosition: (at) => control.submit(cmd('guardPosition', at.x, at.y)),
    guardZone: (at, radius) => control.submit({ ...cmd('guardZone', at.x, at.y), radius }),
    guardObject: (target) => control.submit(cmd('guardObject', 0, 0, target)),
    stop: () => control.submit(cmd('stop')),
    moveOutOfTheWay: (from, how) => {
      if (control.allowAir && !control.takeoffInProgress && !control.landingInProgress) base.moveOutOfTheWay(from, how);
    },
    isIdle: () => !control.hasPending && base.isIdle(),
    followPath: (points, source) => control.submit(cmd('followPath', 0, 0, 0, source, points)),
    run: (behaviour, source) => {
      if (is2050(control.obj)) control.noteSeek(behaviour.name === 'hunt' || behaviour.name === 'attackArea'); // 2050 only: a Zero Hour jet's hash stays as recorded
      if (SEEK_BEHAVIOURS.has(behaviour.name) && is2050(control.obj) && control.holdSeekOrder()) return; // 2050 only: Zero Hour's recorded games keep the order
      base.run(behaviour, source);
    },
    enter: (target, source) => control.submit(cmd('enter', 0, 0, target, source)),
  };
}

export type { AiBehaviourEnv, Component, PPInfo };

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
/**
 * A spot an aircraft of `obj`'s shape could stand on, out to `radius` of `near` (the ring search of the jet pack's landing and Blink: a fixed start angle, no random draw), or null.
 * Shared by every caller of `landAt`.
 */
export function legalLandingSpot(world: World, obj: SimObject, near: Vec2, radius: number): Vec3 | null {
  return findPositionAround(world, { x: near.x, y: near.y, z: groundHeight(world, near.x, near.y) }, { minRadius: 0, maxRadius: radius, startAngle: 0, ignore: obj.id, probe: obj.geometry });
}

persistClasses(JetControl);
