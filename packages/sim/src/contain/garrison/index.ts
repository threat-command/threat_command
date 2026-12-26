// `container.garrison` (EA `GarrisonContain`, GarrisonContain.cpp, on top of `OpenContain`). Spec: docs/components/garrison.md.
//
// A garrison is a building that infantry walk into and fire out of: the Fire Base, the civilian buildings of the stock maps (1,777 placements on 61 of 64 maps), the Oil Refinery.
//   - Admission (`isValidContainerFor`): the rider's kind is allowed and not forbidden, its relationship to the building is allowed (`AllowAlliesInside` / `AllowEnemiesInside` /
//     `AllowNeutralInside`), the building has health and is not really damaged (unless it is `garrisonableUntilDestroyed`), the rider is not `noGarrison`, and there is room (`ContainMax`).
//   - Whose building it is: while anyone is inside, the building belongs to the first occupant's player (`recalcApparentControllingPlayer` -> `setTeam`; here `World.changeOwner`); the
//     original owner is remembered and restored when the last occupant leaves. A building holding only stealth units (`stealthGarrison` kind) that no detector has found shows its
//     original owner to everyone who is not the occupants' ally (`apparentOwnerFor`).
//   - Fire points: an enclosing garrison puts each occupant that has a target on the free `FIREPOINT` bone (per damage state: pristine, damaged, really damaged) nearest the target, takes it
//     back to the centre when it stops attacking or the target is out of range from the point, and shuffles it to a nearer free point as the target moves (matchObjectsToGarrisonPoints:
//     removeInvalid, addValid, trackTargets). A garrison that is not enclosing (the Fire Base) keeps each occupant at a fixed station; the INI's STATION bones are not in the ruleset, so the
//     n-th occupant stands on the n-th pristine fire point (or the centre when there are none).
//   - Occupants are held, may always fire (unless the building is subdued), get the `garrisoned` weapon bonus, and heal `maxHealth / TimeForFullHeal` per tick when `HealObjects` is set.
//   - Leaving: evacuate and `exit` take occupants out one by one (the `exit` behaviour); a sold building empties at once (`onSelling`), a dead one damages occupants by
//     `DamagePercentToUnits` and empties; a building that falls to really damaged empties itself unless it is `garrisonableUntilDestroyed`. An evacuee stands on a free spot around the
//     building (`validateRallyPoint`: radius from the bounding circle to 1.8 times it).
//   - `DAMAGE_KILL_GARRISONED` (the Microwave Tank) kills `floor(amount)` occupants unless `ImmuneToClearBuildingAttacks`.
// Deviations: no muzzle-flash effect objects (presentation); `MobileGarrison` is carried but no stock object is mobile; occupant positions inside the building are hashed.

import { SLEEP_FOREVER } from '../../contracts';
import type { Component, ComponentFactory, Ctx, DamageInfo, DamageState, HashWriter, ObjectId, PlayerIndex, SimObject, Sleep, Target, UpdateContext, World } from '../../contracts';
import { disabledBit } from '@threat-command/packs/sim';
import { DAMAGE_HEALING, DAMAGE_UNRESISTABLE, makeDamageInfo } from '../../combat/damage';
import { bodyOf, moduleKey, weaponsOf } from '../../combat/slots';
import { hasStatus, setCondition, setStatus } from '../../core/status';
import { effectivelyDead } from '../../heal/wake';
import { checkAndDetonateBoobyTrap } from '../../specialAbility/boobyTrap';
import { atan2, cos, sin } from '../../math/dmath';
import { placeObject } from '../../ocl/runtime';
import { findPositionAround } from '../../spatial/findPosition';
import { boundingCircleRadius } from '../../spatial/geometry';
import { enteringTarget } from '../enter';
import { exitBehaviourFactory } from '../exit';
import type { ContainCoreRuntimeConfig, ContainMode, OpenContainSlot } from '../types';
import { persistClasses } from '../../persist/registry';
import { garrisonSurviveOf } from './survive';

type P3 = { x: number; y: number; z: number };

export interface GarrisonRuntimeConfig extends ContainCoreRuntimeConfig {
  immuneToClearBuildingAttacks: boolean;
  isEnclosingContainer: boolean;
  mobileGarrison: boolean;
  initialRoster: { object: string; count: number } | null;
  healObjects: boolean;
  timeForFullHealTicks: number;
  firePoints: { pristine: P3[]; damaged: P3[]; reallyDamaged: P3[] };
}

const hasKind = (o: SimObject, kind: string): boolean => o.template.kinds.includes(kind);
const dead = (o: SimObject): boolean => hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed') || effectivelyDead(o);
const dist2 = (a: P3, b: P3): number => ((a.x - b.x) * (a.x - b.x)) + ((a.y - b.y) * (a.y - b.y)) + ((a.z - b.z) * (a.z - b.z));

/** The garrison module of an object, if it has one. */
export function garrisonOf(o: SimObject | undefined): (OpenContainSlot & GarrisonControls) | undefined {
  return o?.slots.garrison as (OpenContainSlot & GarrisonControls) | undefined;
}

/** What the rest of the engine asks of a garrison beyond the contract slot. */
export interface GarrisonControls {
  count(): number;
  readonly immuneToClearBuildingAttacks: boolean;
  /** Occupants that have `stealthGarrison` kind (EA `getStealthUnitsContained`). */
  stealthUnitsContained(): number;
  /** EA `getApparentControllingPlayer(observer)`. */
  apparentOwnerFor(observer: PlayerIndex): PlayerIndex;
  /** EA `recalcApparentControllingPlayer`. */
  recalcApparentOwner(): void;
  /** 2050 hold-to-claim: the owner the structure has when nobody is inside (while anyone is, it belongs to the first occupant's player). */
  baseOwner(): PlayerIndex;
  /** 2050 hold-to-claim: the structure is `player`'s for good, so it stays so when the garrison empties. */
  settleOwner(player: PlayerIndex): void;
  /** The fire point index each occupant stands on (-1 at the centre), in occupant order; for tests and the debug overlay. */
  firePointIndexes(): readonly number[];
}

class Garrison implements Component, OpenContainSlot, GarrisonControls {
  readonly type = 'container.garrison';
  readonly mode: ContainMode = 'garrison';
  private readonly list: ObjectId[] = [];
  private readonly enteredAt = new Map<ObjectId, number>();
  /** Occupant id per fire point (0 = free), sized to the largest point list. */
  private readonly occupant: number[];
  private readonly wanting = new Map<ObjectId, 1 | 2>();
  private originalOwner: PlayerIndex | null = null;
  private hideFromNonAllies = false;
  private frameExitNotBusy = 0;
  private payloadCreated = false;
  private world: World;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: GarrisonRuntimeConfig, world: World) {
    this.world = world;
    const n = Math.max(cfg.firePoints.pristine.length, cfg.firePoints.damaged.length, cfg.firePoints.reallyDamaged.length);
    this.occupant = new Array<number>(n).fill(0);
  }

  get immuneToClearBuildingAttacks(): boolean {
    return this.cfg.immuneToClearBuildingAttacks;
  }

  // ---- ContainSlot ----

  capacity(): number { return this.cfg.containMax; }
  used(): number { return this.list.length; }
  count(): number { return this.list.length; }
  passengers(): readonly ObjectId[] { return [...this.list]; }
  isOverlordStyle(): boolean { return false; }
  hasObjectsWaiting(): boolean { return this.wanting.size > 0; }
  passengersAllowedToFire(): boolean { return true; }
  setPassengersAllowedToFire(): void {}
  apparentOwner(): PlayerIndex | null { return this.list.length === 0 ? null : this.obj.owner; }
  isExitBusy(): boolean { return this.world.tick < this.frameExitNotBusy; }
  isFreeToExit(): boolean { return true; }

  /** EA `GarrisonContain::isPassengerAllowedToFire`: always, unless the building itself is subdued. */
  passengerMayFire(_rider: SimObject): boolean {
    return ((this.obj.disabled[0] ?? 0) & (1 << disabledBit('subdued'))) === 0;
  }

  canContain(rider: SimObject): boolean {
    return this.valid(rider, true);
  }

  /** 2050 hold-to-claim: a Levy whose owner has the claim on this structure open may enter it though it is neutral to them (combat/claims.ts). Only a 2050 world ever has a claim open. */
  private claimerOf(rider: SimObject): boolean {
    const board = (this.world.services.combat as { runtime?: { claims?: { admits(building: ObjectId, rider: SimObject): boolean } } }).runtime?.claims;
    return board?.admits(this.obj.id, rider) === true;
  }

  /** EA `OpenContain::isValidContainerFor` + `GarrisonContain::isValidContainerFor`. */
  private valid(rider: SimObject, checkCapacity: boolean): boolean {
    const me = this.obj;
    if (rider === me || dead(rider) || rider.containedBy !== null) return false;
    const cfg = this.cfg;
    if (!cfg.allowInsideKindOf.some((k) => hasKind(rider, k)) || cfg.forbidInsideKindOf.some((k) => hasKind(rider, k))) return false;
    const rel = this.world.relationship(rider.owner, me.owner);
    if (rel === 'allies' && !cfg.allowAlliesInside) return false;
    if (rel === 'enemies' && !cfg.allowEnemiesInside) return false;
    if (rel === 'neutral' && !cfg.allowNeutralInside && !this.claimerOf(rider)) return false;
    const body = bodyOf(me);
    if (body !== undefined && body.kind !== 'inactive') {
      if (body.health <= 0) return false; // zero-health buildings are not garrisonable
      if (body.damageState() === 'reallyDamaged' && !hasKind(me, 'garrisonableUntilDestroyed')) return false;
    }
    if (hasKind(rider, 'noGarrison')) return false;
    return !checkCapacity || this.list.length < cfg.containMax;
  }

  // ---- fire points ----

  private pointsNow(): readonly P3[] {
    const s: DamageState = bodyOf(this.obj)?.damageState() ?? 'pristine';
    return s === 'pristine' ? this.cfg.firePoints.pristine : s === 'damaged' ? this.cfg.firePoints.damaged : this.cfg.firePoints.reallyDamaged;
  }

  /** An object-local point to the world (turned by the building's yaw). */
  private toWorld(p: P3): P3 {
    const c = cos(this.obj.yaw);
    const s = sin(this.obj.yaw);
    return { x: this.obj.pos.x + p.x * c - p.y * s, y: this.obj.pos.y + p.x * s + p.y * c, z: this.obj.pos.z + p.z };
  }

  /** EA `findClosestFreeGarrisonPointIndex`: the free point nearest `target`, or -1. */
  private closestFree(target: P3): number {
    const pts = this.pointsNow();
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    for (let i = 0; i < pts.length; i++) {
      if ((this.occupant[i] ?? 0) !== 0) continue;
      const d = dist2(target, this.toWorld(pts[i] as P3));
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  private pointOf(id: ObjectId): number {
    return this.occupant.indexOf(id);
  }

  private putAt(rider: SimObject, index: number): void {
    const p = this.toWorld(this.pointsNow()[index] as P3);
    rider.pos.x = p.x;
    rider.pos.y = p.y;
    rider.pos.z = p.z;
    this.occupant[index] = rider.id;
  }

  private removeFromPoint(rider: SimObject): void {
    const i = this.pointOf(rider.id);
    if (i < 0) return;
    this.occupant[i] = 0;
    rider.pos.x = this.obj.pos.x;
    rider.pos.y = this.obj.pos.y;
    rider.pos.z = this.obj.pos.z;
  }

  /** What the occupant is shooting at: its AI's engagement target. */
  private victimOf(rider: SimObject): Target | null {
    return rider.slots.ai?.currentVictim?.() ?? null;
  }

  private targetPos(t: Target): P3 | null {
    if (t.kind === 'position') return t.pos;
    const o = this.world.get(t.id);
    return o === undefined || hasStatus(o.status, 'destroyed') ? null : o.pos;
  }

  /** EA `matchObjectsToGarrisonPoints`. */
  private matchObjectsToPoints(): void {
    const riders = this.riders();
    if (this.cfg.isEnclosingContainer) {
      if (this.pointsNow().length === 0) return;
      // removeInvalidObjectsFromGarrisonPoints
      for (const r of riders) {
        if (this.pointOf(r.id) < 0) continue;
        const victim = this.victimOf(r);
        let valid = victim !== null;
        if (victim !== null && victim.kind === 'object') {
          const w = weaponsOf(r);
          const slot = w?.chooseFor(victim) ?? null;
          valid = w !== undefined && slot !== null && w.inRange(slot, victim);
        }
        if (!valid) this.removeFromPoint(r);
      }
      // addValidObjectsToGarrisonPoints
      for (const r of riders) {
        if (this.pointOf(r.id) >= 0) continue;
        const v = this.victimOf(r);
        const at = v === null ? null : this.targetPos(v);
        if (at === null) continue;
        const i = this.closestFree(at);
        if (i >= 0) this.putAt(r, i);
      }
      // trackTargets
      for (const r of riders) {
        const mine = this.pointOf(r.id);
        if (mine < 0) continue;
        const v = this.victimOf(r);
        const at = v === null ? null : this.targetPos(v);
        if (at === null) continue;
        const i = this.closestFree(at);
        if (i < 0) continue;
        const here = dist2(at, r.pos);
        if (dist2(at, this.toWorld(this.pointsNow()[i] as P3)) < here) {
          this.removeFromPoint(r);
          this.putAt(r, i);
        }
      }
      return;
    }
    // not enclosing: everybody stays on their pre-assigned station
    const pts = this.cfg.firePoints.pristine;
    riders.forEach((r, n) => {
      const p = pts[n];
      const w = p === undefined ? { x: this.obj.pos.x, y: this.obj.pos.y, z: this.obj.pos.z } : this.toWorld(p);
      r.pos.x = w.x;
      r.pos.y = w.y;
      r.pos.z = w.z;
    });
  }

  private riders(): SimObject[] {
    const out: SimObject[] = [];
    for (const id of this.list) {
      const o = this.world.get(id);
      if (o !== undefined) out.push(o);
    }
    return out;
  }

  // ---- admission and leaving ----

  add(rider: SimObject): boolean {
    if (!this.valid(rider, true)) return false;
    const world = this.world;
    const me = this.obj;
    if (checkAndDetonateBoobyTrap(world, me, rider) && (effectivelyDead(me) || effectivelyDead(rider))) return false; // GarrisonContain is an OpenContain: OpenContain.cpp:289
    this.list.push(rider.id);
    this.enteredAt.set(rider.id, world.tick);
    rider.containedBy = me.id;
    world.services.partition.remove(rider);
    rider.pos.x = me.pos.x;
    rider.pos.y = me.pos.y;
    rider.pos.z = me.pos.z;
    rider.slots.locomotion?.clearGoal();
    rider.slots.physics?.scrub();
    world.setDisabled(rider, 'held', true); // objects inside a building are held
    setStatus(me.status, 'canAttack'); // "the building can now attack, since it has soldiers inside of it"
    setStatus(me.status, 'garrisoned');
    setCondition(me.conditions, 'garrisoned');
    weaponsOf(rider)?.setBonusCondition('garrisoned', true); // "give the object a garrisoned version of its weapon"
    for (const c of rider.components) c.onContained?.({ tick: world.tick, world, self: rider }, me.id);
    world.emit({ type: 'contained', container: me.id, passenger: rider.id });
    world.emit({ type: 'garrisoned', building: me.id, unit: rider.id, entered: true });
    this.recalcApparentOwner();
    world.wake(me, this);
    return true;
  }

  remove(rider: SimObject, exitPos?: { x: number; y: number }): void {
    if (!this.release(rider)) return;
    if (exitPos !== undefined) placeObject(this.world, rider, exitPos.x, exitPos.y, rider.pos.z);
  }

  /** EA `removeFromContain` + `GarrisonContain::onRemoving`. False when the rider is not inside. */
  private release(rider: SimObject, scatterOnDeath = true): boolean {
    const world = this.world;
    const me = this.obj;
    const i = this.list.indexOf(rider.id);
    if (i < 0 || rider.containedBy !== me.id) return false;
    this.list.splice(i, 1);
    this.enteredAt.delete(rider.id);
    const p = this.pointOf(rider.id);
    if (p >= 0) this.occupant[p] = 0;
    rider.containedBy = null;
    rider.layer = me.layer;
    rider.pos.x = me.pos.x;
    rider.pos.y = me.pos.y;
    rider.pos.z = me.pos.z;
    world.services.partition.insert(rider);
    weaponsOf(rider)?.setBonusCondition('garrisoned', false);
    world.setDisabled(rider, 'held', false);
    if (this.list.length === 0) {
      setStatus(me.status, 'canAttack', false);
      setStatus(me.status, 'garrisoned', false);
      setCondition(me.conditions, 'garrisoned', false);
      this.hideFromNonAllies = false;
    } else if (this.stealthUnitsContained() !== this.list.length) {
      this.hideFromNonAllies = false;
    }
    this.frameExitNotBusy = world.tick;
    if (scatterOnDeath) this.placeAround(rider);
    for (const c of rider.components) c.onContained?.({ tick: world.tick, world, self: rider }, null);
    world.emit({ type: 'released', container: me.id, passenger: rider.id });
    world.emit({ type: 'garrisoned', building: me.id, unit: rider.id, entered: false });
    this.recalcApparentOwner();
    return true;
  }

  /** An evacuee stands on a free spot around the building (EA `validateRallyPoint`: from the bounding circle to 1.8 times it). */
  private placeAround(rider: SimObject): void {
    const world = this.world;
    const me = this.obj;
    const min = boundingCircleRadius(me.geometry);
    const spot = findPositionAround(world, me.pos, { minRadius: min, maxRadius: min * 1.8, startAngle: me.yaw, ignore: me.id, pathableFrom: rider, probe: rider.geometry });
    const to = spot ?? { x: me.pos.x + min * 1.2 * cos(me.yaw), y: me.pos.y + min * 1.2 * sin(me.yaw), z: me.pos.z };
    rider.yaw = me.yaw;
    placeObject(world, rider, to.x, to.y, to.z);
  }

  /** EA `exitObjectViaDoor`: out, onto a free spot around the building, and a trivial follow-path so the pathfinder takes over. */
  exitObjectViaDoor(rider: SimObject): void {
    if (!this.release(rider, true)) return;
    rider.slots.ai?.followPath([{ x: rider.pos.x, y: rider.pos.y }], 'ai');
  }

  setWanting(rider: SimObject, wants: 'enter' | 'exit' | null): void {
    if (wants === null) this.wanting.delete(rider.id);
    else this.wanting.set(rider.id, wants === 'enter' ? 1 : 2);
    if (wants !== null) this.world.wake(this.obj, this);
  }

  evacuate(): void {
    for (const rider of this.riders()) this.orderExit(rider);
  }

  exitOne(rider: SimObject): void {
    this.orderExit(rider);
  }

  private orderExit(rider: SimObject): void {
    if (rider.containedBy !== this.obj.id) return;
    if (rider.slots.ai === undefined) { this.release(rider); return; }
    rider.slots.ai.run(exitBehaviourFactory(rider, this.world, { target: this.obj.id }), 'ai');
  }

  /** EA `removeAllContained`: everyone out at once. */
  private removeAll(): void {
    for (const rider of this.riders()) this.release(rider, true);
  }

  // ---- ownership ----

  stealthUnitsContained(): number {
    let n = 0;
    for (const r of this.riders()) if (hasKind(r, 'stealthGarrison')) n++;
    return n;
  }

  apparentOwnerFor(observer: PlayerIndex): PlayerIndex {
    const me = this.obj;
    if (this.hideFromNonAllies && this.originalOwner !== null && this.world.relationship(me.owner, observer) !== 'allies' && observer !== me.owner) return this.originalOwner;
    return me.owner;
  }

  baseOwner(): PlayerIndex {
    return this.originalOwner ?? this.obj.owner;
  }

  settleOwner(player: PlayerIndex): void {
    this.originalOwner = this.list.length > 0 ? player : null;
  }

  /** EA `recalcApparentControllingPlayer`: the building belongs to its first occupant's player; empty, it goes back to the owner it had. */
  recalcApparentOwner(): void {
    const me = this.obj;
    const world = this.world;
    if (this.originalOwner === null) this.originalOwner = me.owner; // "record original team first time through"
    if (this.list.length > 0) {
      const first = world.get(this.list[0] as ObjectId);
      if (first === undefined) return;
      const detected = hasStatus(first.status, 'detected');
      this.hideFromNonAllies = !detected && this.stealthUnitsContained() === this.list.length;
      if (first.owner !== me.owner) world.changeOwner(me, first.owner, 'capture');
    } else {
      if (this.originalOwner !== me.owner) world.changeOwner(me, this.originalOwner, 'revert');
      this.originalOwner = null;
      this.hideFromNonAllies = false;
    }
  }

  /** EA `calcBestGarrisonPosition`: the rider's own point, else the free one nearest the target. */
  bestFirePosition(rider: SimObject, target: P3): P3 | null {
    if (!this.cfg.isEnclosingContainer || rider.containedBy !== this.obj.id) return null;
    const pts = this.pointsNow();
    const mine = this.pointOf(rider.id);
    if (mine >= 0) return this.toWorld(pts[mine] as P3);
    const i = this.closestFree(target);
    return i < 0 ? null : this.toWorld(pts[i] as P3);
  }

  firePointIndexes(): readonly number[] {
    return this.list.map((id) => this.pointOf(id));
  }

  // ---- damage ----

  /** EA `DAMAGE_KILL_GARRISONED`. */
  killOccupants(count: number, killer: ObjectId | null): number {
    if (this.cfg.immuneToClearBuildingAttacks || this.list.length === 0) return 0;
    let killed = 0;
    for (const rider of this.riders()) {
      if (killed >= count) break;
      if (dead(rider)) continue;
      if (garrisonSurviveOf(rider)?.clearImmune() === true) continue; // FI-6c-2 Hard Cover: a Fray occupant whose owner holds the upgrade is not cleared
      bodyOf(rider)?.kill(killer);
      killed++;
    }
    return killed;
  }

  onDamageState(_ctx: Ctx, _from: DamageState, to: DamageState): void {
    // a building that falls to really damaged lets everyone out, unless it can be garrisoned until it is destroyed (GarrisonContain.cpp:1748)
    if (to === 'reallyDamaged' && !hasKind(this.obj, 'garrisonableUntilDestroyed') && this.list.length > 0) this.evacuate();
  }

  onSold(): void {
    this.removeAll(); // GarrisonContain::onSelling
  }

  /** EA `OpenContain::onDie`: damage the occupants by `DamagePercentToUnits`, then put everyone out. */
  onDie(_ctx: Ctx, _info: { damage: DamageInfo }): void {
    const pct = this.cfg.damagePercentToUnits / 100;
    if (pct > 0) {
      for (const rider of this.riders()) {
        const body = bodyOf(rider);
        if (body === undefined) continue;
        if (garrisonSurviveOf(rider) !== undefined) continue; // FI-6c-2: a Fray occupant is put out alive when the building falls
        body.attemptDamage(makeDamageInfo({
          source: this.obj.id, sourcePlayer: this.obj.owner, damageType: DAMAGE_UNRESISTABLE, deathType: this.cfg.burnedDeathToUnits ? 'burned' : 'normal', amount: body.maxHealth * pct,
        }));
        if (!dead(rider) && pct === 1) body.kill(this.obj.id);
      }
    }
    this.removeAll();
  }

  onBuildComplete(ctx: Ctx): void {
    if (this.payloadCreated) return;
    this.payloadCreated = true;
    const roster = this.cfg.initialRoster;
    if (roster === null) return;
    for (let i = 0; i < roster.count; i++) {
      if (ctx.world.content.template(roster.object) === undefined) break;
      const payload = ctx.world.create(roster.object, this.obj.owner, { x: this.obj.pos.x, y: this.obj.pos.y, z: this.obj.pos.z }, this.obj.yaw);
      ctx.world.buildComplete(payload);
      if (!this.add(payload)) ctx.world.destroy(payload.id);
    }
  }

  // ---- onCollide: the other half of entering ----

  onCollide(ctx: Ctx, other: SimObject): void {
    if (other.slots.ai === undefined || !isEntering(other, this.obj.id)) return;
    this.add(other);
    void ctx;
  }

  update(ctx: UpdateContext): Sleep {
    const world = ctx.world;
    const me = this.obj;
    // dead occupants leave the container (GarrisonContain::update)
    for (const id of [...this.list]) {
      const rider = world.get(id);
      if (rider === undefined) {
        this.list.splice(this.list.indexOf(id), 1);
        this.enteredAt.delete(id);
        const p = this.occupant.indexOf(id);
        if (p >= 0) this.occupant[p] = 0;
        this.recalcApparentOwner();
      } else if (dead(rider)) {
        this.release(rider, false);
      }
    }
    for (const id of [...this.wanting.keys()]) {
      const w = world.get(id);
      if (w === undefined || dead(w)) this.wanting.delete(id);
    }
    // occupants sit in the middle of the building until a fire point is theirs, and (held, so their locomotion does not turn them) face what they shoot at at once
    for (const r of this.riders()) {
      r.slots.physics?.scrub(); // a held unit has no motion of its own: whatever it carried in decays to nothing
      if (this.cfg.isEnclosingContainer && this.pointOf(r.id) < 0) {
        r.pos.x = me.pos.x;
        r.pos.y = me.pos.y;
        r.pos.z = me.pos.z;
      }
    }
    this.matchObjectsToPoints();
    if (this.cfg.isEnclosingContainer) {
      for (const r of this.riders()) {
        const i = this.pointOf(r.id);
        if (i < 0) continue;
        const p = this.toWorld(this.pointsNow()[i] as P3);
        r.pos.x = p.x;
        r.pos.y = p.y;
        r.pos.z = p.z;
      }
    }
    for (const r of this.riders()) {
      const v = this.victimOf(r);
      const at = v === null ? null : this.targetPos(v);
      if (at !== null) r.yaw = atan2(at.y - r.pos.y, at.x - r.pos.x);
    }
    // healObjects
    if (this.cfg.healObjects && this.cfg.timeForFullHealTicks > 0) {
      const frames = this.cfg.timeForFullHealTicks;
      for (const rider of this.riders()) {
        const body = bodyOf(rider);
        if (body === undefined) continue;
        const done = world.tick - (this.enteredAt.get(rider.id) ?? world.tick) >= frames;
        body.attemptDamage(makeDamageInfo({ source: me.id, sourcePlayer: me.owner, damageType: DAMAGE_HEALING, deathType: 'none', amount: done ? body.maxHealth : body.maxHealth / frames }));
      }
    }
    if (this.cfg.mobileGarrison && !hasStatus(me.status, 'immobile')) {
      for (const rider of this.riders()) {
        rider.pos.x = me.pos.x;
        rider.pos.y = me.pos.y;
      }
    }
    return this.list.length > 0 || this.wanting.size > 0 ? 1 : SLEEP_FOREVER;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.list.length);
    for (const id of this.list) {
      h.u32(id);
      h.f64(this.enteredAt.get(id) ?? 0);
    }
    h.u32(this.occupant.length);
    for (const o of this.occupant) h.u32(o);
    h.i32(this.originalOwner ?? -1);
    h.bool(this.hideFromNonAllies);
    h.f64(this.frameExitNotBusy);
    h.bool(this.payloadCreated);
    const ids = [...this.wanting.keys()].sort((a, b) => a - b);
    h.u32(ids.length);
    for (const id of ids) {
      h.u32(id);
      h.u8(this.wanting.get(id) as number);
    }
  }
}

/** The container a unit is walking into (set by the `enter` behaviour, `contain/enter.ts`). */
const isEntering = (unit: SimObject, container: ObjectId): boolean => enteringTarget(unit) === container;

export const garrisonFactory: ComponentFactory = {
  type: 'container.garrison',
  phase: 'final',
  status: 'ported',
  // occupants are held; the building keeps them in order while it is, itself, disabled
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx): Component {
    const g = new Garrison(moduleKey(obj, ctx, 'container.garrison'), obj, config as GarrisonRuntimeConfig, ctx.world);
    obj.slots.contain = g;
    obj.slots.garrison = g;
    return g;
  },
};

export const garrisonFactories: readonly ComponentFactory[] = [garrisonFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Garrison);
