// Owner: WP-B (Milestone 6). `parkingPlace`: an airfield's parking slots, runways and helicopter pad (EA `ParkingPlaceBehavior`,
// ParkingPlaceBehavior.cpp:80-1101). It is the airfield's production exit (there is no exit module on an airfield): a new jet appears at
// the hangar start of a free slot and taxis to its parking spot, a helicopter appears on the pad. It keeps the slot reservations, one
// runway reservation at a time with a one-deep take-off queue, and heals the aircraft parked on it.
// Spec: docs/components/parking-place.md. Geometry comes from the template (`TemplateDef.parking`, from the model's bones, plan 3.6).

import type { Component, ComponentFactory, HashWriter, InspectWaitView, ObjectId, ParkingDef, ParkingSlot, SimObject, TemplateDef, Vec2, Vec3, World } from '../contracts';
import { hasStatus } from '../core/status';
import { atan2, cos, sin } from '../math/dmath';
import { groundHeight } from '../combat/geom';
import { deckUnder, dropDeck } from './deck';
import type { ExitRuntime } from '../production/runtime';
import { inertComponent } from '../production/production';
import { persistClasses } from '../persist/registry';

/** EA `HEAL_RATE_FRAMES = LOGICFRAMES_PER_SECOND / 5`: parked aircraft are healed in pulses, not every tick. */
export const HEAL_RATE_TICKS = 6;
/** `ExitDoorType` DOOR_NONE_NEEDED: an aircraft that needs no slot (a helicopter produced on the pad). */
export const DOOR_NONE_NEEDED = -1;
/** EA `APPROACH_DIST` (ParkingPlaceBehavior.cpp:402): the landing approach point lies this share of the runway length beyond its end. */
export const APPROACH_DIST = 0.75;
/** 2050 content kind: an aircraft that is never counted against a field's `capacity` and never refused by a full field (a gunship that does not come home to the field to rearm). */
export const UNCAPPED_KIND = 'uncappedAtAirfield';
/** 2050 refill station: ticks an aircraft waiting for a pad may go without asking again before it drops out of the line (a waiter asks every tick). */
const WAIT_STALE_TICKS = 4;

/** Where things are for one reserved slot, world space (EA `PPInfo`). */
export interface PPInfo {
  parkingSpace: Vec3;
  parkingOrientation: number;
  runwayPrep: Vec3;
  runwayStart: Vec3;
  runwayEnd: Vec3;
  runwayApproach: Vec3;
  runwayExit: Vec3;
  hangarInternal: Vec3;
  hangarInternalOrient: number;
  runwayTakeoffDist: number;
}

/** What an airfield holds, for its info panel (2050 refill station only; null at a Zero Hour airfield). */
export interface ParkingReport {
  /** Aircraft whose home this airfield is: parked, airborne, waiting for a pad or still in its production queue. */
  assigned: number;
  /** The 2050 capacity; a refill station with no key reports its pad count, and a Zero Hour field reports nothing at all. */
  capacity: number | null;
  /** The physical service pads (`slots.length`). */
  pads: number;
  /** Pads an aircraft holds or is about to hold. */
  occupied: number;
  /** Aircraft waiting for a pad because they need repair or rearm. */
  waitingService: number;
  /** Aircraft waiting for a pad with nothing to be served (full ammo and health). */
  waitingPark: number;
}

/** The runtime view of an airfield's parking place (`obj.slots.parking` and `obj.slots.exit` are this object). */
export interface ParkingRuntime extends ParkingSlot, ExitRuntime {
  readonly def: ParkingDef;
  /** True when `id` holds a slot (EA `hasReservedSpace`). */
  hasReservedSpace(id: ObjectId): boolean;
  /** Index of the slot `id` holds, or -1. */
  spaceIndex(id: ObjectId): number;
  /** Reserves a slot for `id` (the one it already holds, else the first free); null when every slot is taken. `parkingOffset` pushes the parking spot along its orientation. */
  reserveSpace(id: ObjectId, parkingOffset: number): PPInfo | null;
  /** 2050 refill station: an order took `id` out of the line for a pad (it joins again at the back when it comes home). */
  dropWaiter(id: ObjectId): void;
  /** 2050 refill station: what this airfield holds for its info panel; null at a Zero Hour airfield. */
  parkingReport(): ParkingReport | null;
  /** 2050 refill station: where `id` stands in the line for a pad (1 = next), or null when it is not waiting. Read from the line's own order, never stored a second time. */
  waitingStatus(id: ObjectId): InspectWaitView | null;
  /** The slot data of the slot `id` holds, without reserving; null when it holds none. */
  info(id: ObjectId, parkingOffset?: number): PPInfo | null;
  releaseSpace(id: ObjectId): void;
  /** EA `reserveRunway`: true when `id` now holds the runway of its slot; a take-off that finds it busy joins the queue (one deep) and gets false. */
  reserveRunway(id: ObjectId, forLanding: boolean): boolean;
  releaseRunway(id: ObjectId): void;
  /** The holder of the runway `index` (0 = nobody). */
  runwayReservation(index: number): ObjectId;
  runwayCount(): number;
  /** Hands the runway `id` holds to the aircraft queued behind it for take-off. */
  transferRunwayReservationToNextInLineForTakeoff(id: ObjectId): void;
  /** Starts or stops healing a parked aircraft. */
  setHealee(obj: SimObject, on: boolean): void;
  readonly approachHeight: number;
  readonly landingDeckHeightOffset: number;
  /** The helicopter pad in world space, or null when the model has none. */
  heliPad(): Vec3 | null;
  /** Kills every aircraft sitting on the ground at this airfield (EA `killAllParkedUnits`, on its death). */
  killAllParkedUnits(): void;
  /** The airfield's own position (what a returning aircraft aims at when it has no slot geometry). */
  readonly airfield: SimObject;
}

interface Space { objectId: ObjectId; reservedForExit: boolean }
/**
 * An aircraft in line for a pad (refill station only): the tick it first asked (`since`, the queue's arrival tick), the tick it last asked, and whether it needs service.
 * The line is ordered service first, then by `since`, then by object id, so every machine serves it in the same order.
 */
interface Waiter { id: ObjectId; since: number; seen: number; service: boolean }
interface Runway { inUseBy: ObjectId; nextInLine: ObjectId; wasInLine: boolean }

/** The line's order: service aircraft ahead of parkers, then the tick each first asked, then the object id. */
function waiterOrder(a: Waiter, b: Waiter): number {
  return (a.service === b.service ? 0 : a.service ? -1 : 1) || a.since - b.since || a.id - b.id;
}

/** The aircraft's bearing of the ground leg a slot's aircraft taxis last: hangar start to parking spot (or along the runway when they coincide). */
function parkingBearing(def: ParkingDef, i: number): number {
  const s = def.slots[i] as ParkingDef['slots'][number];
  const dx = s.parking.x - s.hangar.x;
  const dy = s.parking.y - s.hangar.y;
  if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) return atan2(dy, dx);
  const r = def.runways[s.runway];
  return r === undefined ? 0 : atan2(r.end.y - r.start.y, r.end.x - r.start.x);
}

/**
 * 2050 refill station (`ParkingDef.refillStation`, written only by 2050 data; Zero Hour airfields never take the branches marked `refill`): the airfield may own up to
 * `def.capacity` aircraft (or, when the content sets no capacity, as many as it has pads) but has only `def.slots.length` pads, and a pad is a place to refill and be repaired, not a home.
 * A produced aircraft leaves whether or not a pad is free (it holds an extra "launch" space, past the pads, from its creation to its take-off; with no rally point it then joins
 * the park queue and holds over the field). An aircraft that comes back for ammo or repair and finds every pad taken waits in line (`reserveSpace` answers null and it asks again
 * every tick) and takes a pad in queue order: service (repair or rearm) strictly before idle parking, each first asked first, ties by object id. A fully served parked aircraft makes
 * way only for an aircraft that needs service (`evictForWaiters`); idle parkers wait without churning the pads.
 */
class ParkingPlace implements Component, ParkingRuntime {
  readonly type = 'parkingPlace';
  private readonly spaces: Space[];
  private readonly runways: Runway[];
  private readonly healing: { id: ObjectId }[] = [];
  private nextHealTick = Number.POSITIVE_INFINITY;
  private rallyPos: Vec2 | null = null;
  /** The slot `reserveDoor` just reserved (what `createPoint` answers for), -2 = none, `DOOR_NONE_NEEDED` = the pad. */
  private pendingDoor = -2;
  /** Refill station: the aircraft in line for a pad, service first then parkers, each first asked first (ties by id). Always empty at a Zero Hour airfield. */
  private waiters: Waiter[] = [];
  /** Refill station: parked aircraft told to make way (still holding their pads until they take off). */
  private vacating: ObjectId[] = [];

  constructor(readonly key: string, readonly airfield: SimObject, readonly def: ParkingDef, private readonly world: World) {
    this.spaces = def.slots.map(() => ({ objectId: 0, reservedForExit: false }));
    this.runways = def.runways.map(() => ({ inUseBy: 0, nextInLine: 0, wasInLine: false }));
    airfield.slots.parking = this;
    airfield.slots.exit = this;
  }

  /** True for a 2050 refill station. */
  private get refill(): boolean {
    return this.def.refillStation === true;
  }

  /** The pads: the first `pads` spaces. A refill station's extra spaces past them are launch spaces, laid over the geometry of pad `i % pads`. */
  private get pads(): number {
    return this.def.slots.length;
  }

  /** The aircraft the field may hold (2050 content), or undefined when the old rule applies. A refill station with no `capacity` key holds one aircraft per pad. */
  private get capacity(): number | undefined {
    return this.def.capacity ?? (this.refill ? this.pads : undefined);
  }

  /**
   * Aircraft whose home is this airfield: parked, airborne, waiting for a pad or in production. Aircraft of the field's side only, so a captured field's former owner's aircraft
   * do not count against the captor's build limit.
   */
  private assignedCount(): number {
    const owner = this.airfield.owner;
    let n = 0;
    for (const o of this.world.objects()) {
      if (o.producer !== this.airfield.id || this.deadOrGone(o.id)) continue;
      if (o.owner !== owner && this.world.relationship(o.owner, owner) !== 'allies') continue;
      if (o.template.kinds.includes(UNCAPPED_KIND)) continue;
      n++;
    }
    // a unit still in the field's production queue is assigned too, so a queue cannot overfill the field past its capacity
    const production = this.airfield.slots.production;
    if (production !== undefined) for (const e of production.entries()) if (e.kind === 'unit' && !this.world.content.template(e.ref)?.kinds.includes(UNCAPPED_KIND)) n++;
    return n;
  }

  /** 2050 refill station: does `id` need repair or rearm (a service waiter), or is it only looking for a place to park (a park waiter)? */
  private serviceNeedOf(id: ObjectId): boolean {
    const o = this.world.get(id);
    return o === undefined ? false : (jetHook(o)?.needsService() ?? false);
  }

  private slotOf(i: number): ParkingDef['slots'][number] {
    return this.def.slots[i % this.pads] as ParkingDef['slots'][number];
  }

  get approachHeight(): number {
    return this.def.approachHeight;
  }

  get landingDeckHeightOffset(): number {
    return this.def.landingDeckHeightOffset;
  }

  // ---- geometry ----------------------------------------------------------------------------------------------------------------

  /** Object-local point to world (rotate by the airfield's yaw, translate). */
  private toWorld(p: Vec3): Vec3 {
    const o = this.airfield;
    const c = cos(o.yaw);
    const s = sin(o.yaw);
    const deck = this.def.deckHeight;
    return { x: o.pos.x + p.x * c - p.y * s, y: o.pos.y + p.x * s + p.y * c, z: deck === undefined ? o.pos.z + p.z : o.pos.z + p.z + deck };
  }

  /** The airfield's own position, on its deck when it has one (what stands in for a point of the geometry the model lacks). */
  private centre(): Vec3 {
    const deck = this.def.deckHeight;
    return deck === undefined ? { ...this.airfield.pos } : { x: this.airfield.pos.x, y: this.airfield.pos.y, z: this.airfield.pos.z + deck };
  }

  /**
   * The height an aircraft created or placed at `at` (a point of the geometry, in world space) stands at. Zero Hour: the terrain under it plus the point's offset from the airfield's own height.
   * A deck (2050): the deck's own plane, `at.z` (the terrain beneath a deck is not what the aircraft rests on).
   */
  private standAt(at: Vec3): number {
    return this.def.deckHeight === undefined ? groundHeight(this.world, at.x, at.y, at.z) + (at.z - this.airfield.pos.z) : at.z;
  }

  private bearingToWorld(local: number): number {
    return local + this.airfield.yaw;
  }

  heliPad(): Vec3 | null {
    return this.def.heliPad === null ? null : this.toWorld(this.def.heliPad);
  }

  // ---- reservations -------------------------------------------------------------------------------------------------------------

  /** Frees the slots and runways of aircraft that died or vanished (EA `purgeDead`). */
  private purgeDead(): void {
    for (const sp of this.spaces) {
      if (sp.objectId !== 0 && this.deadOrGone(sp.objectId)) {
        sp.objectId = 0;
        sp.reservedForExit = false;
      }
    }
    for (const r of this.runways) {
      if (r.inUseBy !== 0 && this.deadOrGone(r.inUseBy)) {
        r.inUseBy = 0;
        r.wasInLine = false;
      }
      if (r.nextInLine !== 0 && this.deadOrGone(r.nextInLine)) r.nextInLine = 0;
    }
    if (this.refill) this.purgeRefill();
    const before = this.healing.length;
    for (let i = this.healing.length - 1; i >= 0; i--) if (this.deadOrGone((this.healing[i] as { id: ObjectId }).id)) this.healing.splice(i, 1);
    if (this.healing.length !== before) this.resetHealClock();
  }

  /** Refill station: drops waiters that died or stopped asking, evictions that finished, and the empty launch spaces at the end. */
  private purgeRefill(): void {
    const now = this.world.tick;
    if (this.waiters.length > 0) {
      const before = this.waiters.length;
      this.waiters = this.waiters.filter((w) => now - w.seen <= WAIT_STALE_TICKS && !this.deadOrGone(w.id));
      if (this.waiters.length !== before) this.sortWaiters();
    }
    if (this.vacating.length > 0) this.vacating = this.vacating.filter((id) => this.padIndex(id) >= 0);
    while (this.spaces.length > this.pads) {
      const last = this.spaces[this.spaces.length - 1] as Space;
      if (last.objectId !== 0 || last.reservedForExit) break;
      this.spaces.pop();
    }
  }

  /** The index of the pad `id` holds (not a launch space), or -1. */
  private padIndex(id: ObjectId): number {
    const i = this.spaceIndex(id);
    return i >= 0 && i < this.pads ? i : -1;
  }

  /** Indices of the pads no aircraft holds or has been promised (refill station). */
  private freePads(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.pads; i++) {
      const sp = this.spaces[i] as Space;
      if (sp.objectId === 0 && !sp.reservedForExit) out.push(i);
    }
    return out;
  }

  private deadOrGone(id: ObjectId): boolean {
    const o = this.world.get(id);
    return o === undefined || hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');
  }

  hasReservedSpace(id: ObjectId): boolean {
    return id !== 0 && this.spaces.some((s) => s.objectId === id);
  }

  spaceIndex(id: ObjectId): number {
    return id === 0 ? -1 : this.spaces.findIndex((s) => s.objectId === id);
  }

  /** EA `hasAvailableSpaceFor`: a pad aircraft always fits; anything else needs a slot that is neither held nor reserved for an exit. With 2050 `capacity` (a refill station's absent key means its pad count), the field takes aircraft while fewer than that many are assigned, pad or launch space; an aircraft of the `uncappedAtAirfield` kind is always taken and never counted. */
  hasAvailableSpaceFor(template: TemplateDef): boolean {
    const cap = this.capacity;
    if (cap !== undefined) return template.kinds.includes(UNCAPPED_KIND) || this.assignedCount() < cap;
    if (template.kinds.includes('producedAtHelipad')) return true;
    for (const sp of this.spaces) {
      const free = sp.objectId === 0 || this.deadOrGone(sp.objectId); // const: peek at the dead, purge later
      if (free && !sp.reservedForExit) return true;
    }
    return false;
  }

  reserveSpace(id: ObjectId, parkingOffset: number): PPInfo | null {
    this.purgeDead();
    let i = this.spaceIndex(id);
    if (i < 0) {
      i = this.refill ? this.takePad(id) : this.spaces.findIndex((s) => s.objectId === 0 && !s.reservedForExit);
      if (i < 0) return null; // nothing available
    }
    const sp = this.spaces[i] as Space;
    sp.objectId = id;
    sp.reservedForExit = false;
    return this.infoOf(i, id, parkingOffset);
  }

  /**
   * Refill station: `id` asks for a pad. It joins the line (or renews its place) and gets the first free pad when enough are free for everyone ahead of it and itself; -1 when it
   * must wait. Service aircraft are ahead of parkers; each class is first-asked-first, ties by object id.
   */
  private takePad(id: ObjectId): number {
    const now = this.world.tick;
    let w = this.waiters.find((x) => x.id === id);
    if (w === undefined) {
      w = { id, since: now, seen: now, service: this.serviceNeedOf(id) };
      this.waiters.push(w);
    } else {
      w.seen = now;
      w.service = this.serviceNeedOf(id);
    }
    this.sortWaiters();
    const free = this.freePads();
    const rank = this.waiters.indexOf(w);
    if (rank >= free.length) return -1;
    this.waiters.splice(rank, 1);
    return free[0] as number;
  }

  /** The line's order: service first, then the tick it first asked, then the object id. */
  private sortWaiters(): void {
    this.waiters.sort(waiterOrder);
  }

  waitingStatus(id: ObjectId): InspectWaitView | null {
    if (!this.refill) return null;
    const w = this.waiters.find((x) => x.id === id);
    if (w === undefined) return null;
    // derive the place from the same comparator the line itself uses, so the panel and the service order cannot drift apart
    const order = [...this.waiters].sort(waiterOrder);
    return { state: w.service ? 'service' : 'park', position: order.indexOf(w) + 1, total: order.length };
  }

  /** Refill station: an order takes the aircraft out of the line now; it joins at the back when it comes home. */
  dropWaiter(id: ObjectId): void {
    if (this.waiters.length === 0) return;
    const at = this.waiters.findIndex((w) => w.id === id);
    if (at >= 0) this.waiters.splice(at, 1);
  }

  /** 2050 refill station: what the field holds, for its info panel. Null at a Zero Hour airfield, so its panel is unchanged. */
  parkingReport(): ParkingReport | null {
    if (!this.refill && this.capacity === undefined) return null;
    let occupied = 0;
    for (let i = 0; i < this.pads; i++) if ((this.spaces[i] as Space).objectId !== 0) occupied++;
    let waitingService = 0;
    for (const w of this.waiters) if (w.service) waitingService++;
    return {
      assigned: this.assignedCount(),
      capacity: this.capacity ?? null,
      pads: this.pads,
      occupied,
      waitingService,
      waitingPark: this.waiters.length - waitingService,
    };
  }

  info(id: ObjectId, parkingOffset = 0): PPInfo | null {
    const i = this.spaceIndex(id);
    return i < 0 ? null : this.infoOf(i, id, parkingOffset);
  }

  private infoOf(i: number, id: ObjectId, parkingOffset: number): PPInfo {
    const slot = this.slotOf(i);
    const rw = this.def.runways[slot.runway] as ParkingDef['runways'][number];
    const orient = this.bearingToWorld(parkingBearing(this.def, i % this.pads));
    const parking = this.toWorld(slot.parking);
    if (parkingOffset !== 0) {
      parking.x += parkingOffset * cos(orient);
      parking.y += parkingOffset * sin(orient);
    }
    const start = this.toWorld(rw.start);
    const end = this.toWorld(rw.end);
    const reach = this.def.approachDist ?? APPROACH_DIST;
    const approach: Vec3 = {
      x: end.x + (end.x - start.x) * reach,
      y: end.y + (end.y - start.y) * reach,
      z: end.z + this.def.approachHeight + this.def.landingDeckHeightOffset,
    };
    const prep = this.toWorld(slot.prep);
    const runway = this.runways[slot.runway] as Runway;
    // EA calcPPInfo:417: an aircraft that waited in the take-off queue starts from its prep point, not the runway's start
    const runwayStart = runway.inUseBy === id && runway.wasInLine ? prep : start;
    const dx = start.x - end.x;
    const dy = start.y - end.y;
    const dz = start.z - end.z;
    return {
      parkingSpace: parking,
      parkingOrientation: orient,
      runwayPrep: prep,
      runwayStart,
      runwayEnd: end,
      runwayApproach: approach,
      runwayExit: { ...approach },
      hangarInternal: this.toWorld(slot.hangar),
      hangarInternalOrient: orient,
      runwayTakeoffDist: Math.sqrt(dx * dx + dy * dy + dz * dz),
    };
  }

  releaseSpace(id: ObjectId): void {
    this.purgeDead();
    for (const sp of this.spaces) {
      if (sp.objectId === id) {
        sp.objectId = 0;
        sp.reservedForExit = false;
      }
    }
  }

  // ---- runways -------------------------------------------------------------------------------------------------------------------

  runwayCount(): number {
    return this.runways.length;
  }

  runwayReservation(index: number): ObjectId {
    this.purgeDead();
    return this.runways[index]?.inUseBy ?? 0;
  }

  reserveRunway(id: ObjectId, forLanding: boolean): boolean {
    this.purgeDead();
    const i = this.spaceIndex(id);
    if (i < 0) return false; // only aircraft with a reserved slot reserve runways
    const r = this.runways[this.slotOf(i).runway];
    if (r === undefined) return false;
    if (r.inUseBy === id) return true;
    if (r.inUseBy === 0) {
      r.inUseBy = id;
      if (r.nextInLine === id) {
        r.nextInLine = 0;
        r.wasInLine = true;
      } else {
        r.wasInLine = false;
      }
      return true;
    }
    if (!forLanding && r.nextInLine === 0) {
      r.nextInLine = id; // wait your turn: queued, but this call still says no
      return false;
    }
    return false;
  }

  releaseRunway(id: ObjectId): void {
    this.purgeDead();
    for (const r of this.runways) {
      if (r.inUseBy === id) {
        r.inUseBy = 0;
        r.wasInLine = false;
      }
      if (r.nextInLine === id) r.nextInLine = 0;
    }
  }

  transferRunwayReservationToNextInLineForTakeoff(id: ObjectId): void {
    this.purgeDead();
    for (const r of this.runways) {
      if (r.inUseBy === id && r.nextInLine !== 0) {
        r.inUseBy = r.nextInLine;
        r.wasInLine = true;
        r.nextInLine = 0;
      }
    }
  }

  // ---- healing --------------------------------------------------------------------------------------------------------------------

  setHealee(obj: SimObject, on: boolean): void {
    const at = this.healing.findIndex((h) => h.id === obj.id);
    if (on) {
      if (at >= 0) return;
      this.healing.push({ id: obj.id });
      this.resetHealClock();
    } else if (at >= 0) {
      this.healing.splice(at, 1);
      this.resetHealClock();
    }
  }

  private resetHealClock(): void {
    this.nextHealTick = this.healing.length === 0 ? Number.POSITIVE_INFINITY : this.world.tick + HEAL_RATE_TICKS;
  }

  // ---- production exit (ExitRuntime) ------------------------------------------------------------------------------------------------

  /** EA `reserveDoorForExit`: a pad aircraft needs none; anything else takes the first free slot, held until `exitObject` fills it. */
  reserveDoor(template: TemplateDef): number | null {
    this.purgeDead();
    if (template.kinds.includes('producedAtHelipad')) {
      this.pendingDoor = DOOR_NONE_NEEDED;
      return DOOR_NONE_NEEDED;
    }
    if (this.refill) return this.reserveRefillDoor();
    const i = this.spaces.findIndex((s) => s.objectId === 0 && !s.reservedForExit);
    if (i < 0) return null;
    (this.spaces[i] as Space).reservedForExit = true;
    this.pendingDoor = i;
    return i;
  }

  /** Refill station: a free pad no waiting aircraft is owed goes to the new aircraft; otherwise it gets a launch space and leaves without a pad. Never null. */
  private reserveRefillDoor(): number {
    const free = this.freePads();
    let i: number;
    if (free.length > this.waiters.length) {
      i = free[0] as number;
    } else {
      i = this.spaces.findIndex((s, at) => at >= this.pads && s.objectId === 0 && !s.reservedForExit);
      if (i < 0) {
        this.spaces.push({ objectId: 0, reservedForExit: false });
        i = this.spaces.length - 1;
      }
    }
    (this.spaces[i] as Space).reservedForExit = true;
    this.pendingDoor = i;
    return i;
  }

  /** Where the aircraft that was just given a door appears: the pad, or the hangar start of its slot. */
  createPoint(): Vec3 {
    const at = this.pendingDoor === DOOR_NONE_NEEDED
      ? (this.heliPad() ?? this.centre())
      : this.pendingDoor >= 0 ? this.toWorld(this.slotOf(this.pendingDoor).hangar) : this.centre();
    return { x: at.x, y: at.y, z: this.standAt(at) };
  }

  exitObject(unit: SimObject, door: number): void {
    const jet = jetHook(unit);
    // 2050 pad flight: a fixed-wing aircraft is made on its pad (or above its column, with every pad taken), not in the hangar start
    const padFlight = this.def.padFlight !== undefined && door !== DOOR_NONE_NEEDED && (jet?.runway ?? false);
    const launch = this.refill && door >= this.pads;
    if (door !== DOOR_NONE_NEEDED) {
      const sp = this.spaces[door];
      if (sp !== undefined && sp.objectId === 0 && sp.reservedForExit) {
        sp.objectId = unit.id;
        sp.reservedForExit = false;
      }
    }
    const offset = jet?.parkingOffset ?? 0;
    let hangar: Vec3;
    let hangarOrient: number;
    let parkingSpace: Vec3;
    if (door === DOOR_NONE_NEEDED) {
      const pad = this.heliPad() ?? this.centre();
      hangar = pad;
      parkingSpace = pad;
      hangarOrient = this.airfield.yaw;
    } else {
      const reserved = this.reserveSpace(unit.id, offset);
      if (reserved === null) {
        hangar = this.centre();
        parkingSpace = this.centre();
        hangarOrient = this.airfield.yaw;
      } else if (padFlight) {
        // the pad itself, at its parking heading
        hangar = reserved.parkingSpace;
        parkingSpace = reserved.parkingSpace;
        hangarOrient = reserved.parkingOrientation;
      } else {
        hangar = reserved.hangarInternal;
        parkingSpace = reserved.parkingSpace;
        hangarOrient = reserved.hangarInternalOrient;
      }
    }
    unit.pos.x = hangar.x;
    unit.pos.y = hangar.y;
    unit.pos.z = this.standAt(hangar) + (padFlight && launch ? this.def.padFlight?.clearHeight ?? 0 : 0);
    unit.yaw = hangarOrient;
    this.world.services.partition.update(unit);
    jet?.exitedProduction(this.airfield, parkingSpace, door === DOOR_NONE_NEEDED, this.rallyPos, launch);
  }

  setRally(pos: Vec2 | null): void {
    this.rallyPos = pos === null ? null : { x: pos.x, y: pos.y };
  }

  rally(): Vec2 | null {
    return this.rallyPos === null ? null : { ...this.rallyPos };
  }

  naturalRally(): Vec2 {
    const p = this.heliPad() ?? this.airfield.pos;
    return { x: p.x, y: p.y };
  }

  // ---- hooks ---------------------------------------------------------------------------------------------------------------------

  killAllParkedUnits(): void {
    this.purgeDead();
    for (const sp of this.spaces) {
      if (sp.objectId === 0) continue;
      const o = this.world.get(sp.objectId);
      if (o === undefined || hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying')) continue;
      const aboveGround = o.pos.z > (deckUnder(this.airfield, o) ?? groundHeight(this.world, o.pos.x, o.pos.y, o.pos.z)) + 0.001;
      if (aboveGround && !(jetHook(o)?.takeoffOrLandingInProgress() ?? false)) continue; // flying ones keep flying
      o.slots.body?.kill();
    }
    this.purgeDead();
  }

  onDie(): void {
    this.killAllParkedUnits();
    dropDeck(this.world, this.airfield);
  }

  /** `World.destroy` (a sale, a removal): the aircraft standing on the deck come down to the ground (`dropDeck`). */
  onDestroy(): void {
    dropDeck(this.world, this.airfield);
  }

  /**
   * Refill station: more aircraft need service than pads are free or being freed, so the first parked aircraft that has nothing left to be served is told to make way.
   * Idle parkers never evict a parked aircraft: a pad held by a fully served aircraft stays its home until a service waiter needs it.
   */
  private evictForWaiters(): void {
    const serviceWaiters = this.waiters.reduce((n, w) => n + (w.service ? 1 : 0), 0);
    if (serviceWaiters === 0) return;
    const incoming = this.freePads().length + this.vacating.length;
    if (serviceWaiters <= incoming) return;
    for (let i = 0; i < this.pads; i++) {
      const sp = this.spaces[i] as Space;
      if (sp.objectId === 0 || this.vacating.includes(sp.objectId)) continue;
      const o = this.world.get(sp.objectId);
      const hook = o === undefined ? undefined : jetHook(o);
      if (hook === undefined || !hook.canVacate()) continue;
      this.vacating.push(sp.objectId);
      hook.vacate();
      return;
    }
  }

  update(): number {
    this.purgeDead();
    if (this.refill) this.evictForWaiters();
    const now = this.world.tick;
    if (now >= this.nextHealTick) {
      this.nextHealTick = now + HEAL_RATE_TICKS;
      const amount = HEAL_RATE_TICKS * this.def.healPerTick;
      for (const h of this.healing) {
        const o = this.world.get(h.id);
        o?.slots.body?.heal(amount);
      }
    }
    return 1;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.spaces.length);
    for (const sp of this.spaces) {
      h.u32(sp.objectId);
      h.bool(sp.reservedForExit);
    }
    h.u32(this.runways.length);
    for (const r of this.runways) {
      h.u32(r.inUseBy);
      h.u32(r.nextInLine);
      h.bool(r.wasInLine);
    }
    h.u32(this.healing.length);
    for (const e of this.healing) h.u32(e.id);
    h.f64(this.nextHealTick === Number.POSITIVE_INFINITY ? -1 : this.nextHealTick);
    h.bool(this.rallyPos !== null);
    h.f64(this.rallyPos?.x ?? 0);
    h.f64(this.rallyPos?.y ?? 0);
    if (this.refill) {
      h.u32(this.waiters.length);
      for (const w of this.waiters) {
        h.u32(w.id);
        h.u32(w.seen);
        h.u32(w.since);
        h.u8(w.service ? 1 : 0);
      }
      h.u32(this.vacating.length);
      for (const id of this.vacating) h.u32(id);
    }
  }
}

// ---- the jet's side of the exit -----------------------------------------------------------------------------------------------------

/** What the parking place asks of an aircraft's AI when it produces or frees it (implemented by `ai/jet`, found through `registerJetHook`). */
export interface JetHook {
  readonly parkingOffset: number;
  /** True for a fixed-wing aircraft (it takes a runway; a helicopter does not). A 2050 `padFlight` airfield makes only these on their pads. */
  readonly runway: boolean;
  /** The aircraft left the factory at its hangar start: taxi to `parkingSpace` (or take off from the pad toward `rally`). */
  exitedProduction(airfield: SimObject, parkingSpace: Vec3, fromPad: boolean, rally: Vec2 | null, launch?: boolean): void;
  takeoffOrLandingInProgress(): boolean;
  /** Refill station: true when the aircraft needs repair or rearm, so its place in line is ahead of aircraft that only want somewhere to park. */
  needsService(): boolean;
  /** Refill station: true when the aircraft is parked on a pad with nothing left to be served (full ammo, full health, no order waiting), so the pad can be handed on. */
  canVacate(): boolean;
  /** Refill station: the aircraft takes off to make room for one in line. */
  vacate(): void;
}

// persist: shell - filled by the jet controller's constructor, so a load's rebuilt object registers its own hook
const hooks = new WeakMap<SimObject, JetHook>();

/** `ai/jet` registers each aircraft's hook at creation; the parking place reads it. (A weak map keeps `SimObject` free of the module.) */
export function registerJetHook(obj: SimObject, hook: JetHook): void {
  hooks.set(obj, hook);
}

function jetHook(obj: SimObject): JetHook | undefined {
  return hooks.get(obj);
}

export function parkingOf(obj: SimObject): ParkingRuntime | undefined {
  const p = obj.slots.parking as ParkingRuntime | undefined;
  return p !== undefined && 'reserveSpace' in p ? p : undefined;
}

export const parkingPlaceFactory: ComponentFactory = {
  type: 'parkingPlace',
  phase: 'normal',
  status: 'ported',
  create(obj, _config, ctx): Component {
    const key = ctx.template.components.find((c) => c.type === 'parkingPlace')?.key ?? 'parkingPlace';
    const def = ctx.template.parking;
    // A gen.rules/2 pack carries the module with an empty config and no geometry: inert, as before (the airfield produces nothing, plan 3.6).
    if (def === undefined || def === null || def.slots.length === 0 || def.runways.length === 0) return inertComponent('parkingPlace', key);
    return new ParkingPlace(key, obj, def, ctx.world);
  },
};

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(ParkingPlace);
