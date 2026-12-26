// Owner: WP-C. The container module (EA `OpenContain` and its subclasses `TransportContain`, `OverlordContain`, `HelixContain`;
// plan 6.10; docs/components/contain.md, overlord-contain.md). One class serves the three engine types, switched by `mode`:
//   transport  OpenContain plus slots, own-units-only, held riders, exit delay, initial payload, rider healing
//   overlord   a transport whose first portable-structure rider takes over: once it rides, the container's contain calls go
//              to the rider's own contain (infantry get into the bunker), and the rider's experience goes to the Overlord
//   helix      a transport that also carries one portable structure outside the passenger list
//   heal       EA `HealContain` (a barracks): an OpenContain, so not owner-bound and not slot-bound, that heals each rider over
//              `timeForFullHeal` and lets it out at full health (docs/components/heal-contain.md)
// Riders leave the partition while inside, are held, and follow the container's position every tick.

import type { Component, ComponentFactory, Ctx, HashWriter, ObjectId, PhysicsSlot, SimObject, Sleep, UpdateContext, Vec3, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { DAMAGE_HEALING, DAMAGE_UNRESISTABLE, makeDamageInfo } from '../combat/damage';
import { bodyOf, experienceOf, moduleKey, weaponsOf } from '../combat/slots';
import { hasStatus, setCondition } from '../core/status';
import { TWO_PI, atan2, cos, sin } from '../math/dmath';
import type { LocomotionImpl } from '../move/locomotion';
import { isSignificantlyAboveTerrain, placeObject } from '../ocl/runtime';
import { effectivelyDead } from '../heal/wake';
import { pilotRulesOn } from '../pilot/killPilot';
import { checkAndDetonateBoobyTrap } from '../specialAbility/boobyTrap';
import { enteringTarget as enteringOf } from './enter';
import { exitBehaviourFactory } from './exit';
import { findPositionAround } from '../spatial/findPosition';
import { boundingCircleRadius } from '../spatial/geometry';
import type { ContainCoreRuntimeConfig, ContainHelixRuntimeConfig, ContainMode, ContainOverlordRuntimeConfig, ContainTransportRuntimeConfig, OpenContainSlot, TransportKeysRuntime } from './types';
import { persistClasses } from '../persist/registry';

export type RuntimeConfig = ContainCoreRuntimeConfig & Partial<Omit<ContainTransportRuntimeConfig, keyof ContainCoreRuntimeConfig>>
  & Partial<Omit<ContainOverlordRuntimeConfig, keyof ContainCoreRuntimeConfig>> & Partial<Omit<ContainHelixRuntimeConfig, keyof ContainCoreRuntimeConfig>>
  & { timeForFullHealTicks?: number } & Partial<TransportKeysRuntime>;

const containOf = (o: SimObject | undefined): OpenContainSlot | undefined => o?.slots.contain as OpenContainSlot | undefined;
const isDead = (o: SimObject): boolean => hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed') || effectivelyDead(o);
const hasKind = (o: SimObject, kind: string): boolean => o.template.kinds.includes(kind);

/** Object-local point to world, rotated by the container's yaw. */
export function toWorld(c: SimObject, p: { x: number; y: number; z: number } | null): Vec3 {
  if (p === null) return { x: c.pos.x, y: c.pos.y, z: c.pos.z };
  const cs = cos(c.yaw);
  const sn = sin(c.yaw);
  return { x: c.pos.x + p.x * cs - p.y * sn, y: c.pos.y + p.x * sn + p.y * cs, z: c.pos.z + p.z };
}

export class OpenContain implements Component, OpenContainSlot {
  readonly type: string;
  protected readonly list: ObjectId[] = [];
  private extraSlotsInUse = 0;
  private frameExitNotBusy = 0;
  private whichExitPath = 1;
  private doorCloseCountdown = 0;
  protected payloadCreated = false;
  private redirectionActive = false;
  private portable = 0;
  private landRequested = false;
  private allowedToFire: boolean;
  /** Riders that want in or out (EA `m_objectEnterExitInfo`): id -> 1 enter, 2 exit. */
  private readonly wanting = new Map<ObjectId, 1 | 2>();
  /** Heal mode: the tick each rider went in (EA `getContainedByFrame`). */
  private readonly enteredAt = new Map<ObjectId, number>();

  constructor(
    type: string,
    readonly key: string,
    readonly mode: ContainMode,
    protected readonly obj: SimObject,
    protected readonly cfg: RuntimeConfig,
    protected readonly world: World,
  ) {
    this.type = type;
    this.allowedToFire = cfg.passengersAllowedToFire;
  }

  /**
   * A container with riders on their way in does not step aside for them: EA tells the rider's pathfinder to ignore the container
   * (`ignoreObstacle`), where here the pathfinder would ask an idle ally in the way to move (`AiSlot.moveOutOfTheWay`).
   */
  onCreate(): void {
    const ai = this.obj.slots.ai;
    if (ai === undefined) return;
    const aside = ai.moveOutOfTheWay.bind(ai);
    ai.moveOutOfTheWay = (from, how): void => {
      if (this.wanting.size === 0) aside(from, how);
    };
  }

  // ---- the redirect of an Overlord that carries a bunker ----

  private redirect(): OpenContainSlot | null {
    if (this.mode !== 'overlord' || !this.redirectionActive || this.list.length < 1) return null;
    return containOf(this.world.get(this.list[0] as ObjectId)) ?? null;
  }

  protected get riders(): SimObject[] {
    const out: SimObject[] = [];
    for (const id of this.list) {
      const o = this.world.get(id);
      if (o !== undefined) out.push(o);
    }
    return out;
  }

  // ---- ContainSlot ----

  capacity(): number {
    return this.redirect()?.capacity() ?? this.cfg.containMax;
  }

  used(): number {
    return this.redirect()?.used() ?? this.list.length + this.extraSlotsInUse;
  }

  passengers(): readonly ObjectId[] {
    const r = this.redirect();
    return r === null ? [...this.list] : r.passengers();
  }

  isOverlordStyle(): boolean {
    return this.mode === 'overlord';
  }

  hasObjectsWaiting(): boolean {
    return this.wanting.size > 0;
  }

  passengersAllowedToFire(): boolean {
    return this.allowedToFire;
  }

  setPassengersAllowedToFire(on: boolean): void {
    this.allowedToFire = on;
  }

  /** EA `OpenContain::isValidContainerFor` + `TransportContain::isValidContainerFor` (+ the Overlord and Helix overrides). */
  canContain(rider: SimObject): boolean {
    const r = this.redirect();
    if (r !== null) return r.canContain(rider);
    return this.valid(rider, true);
  }

  protected valid(rider: SimObject, checkCapacity: boolean): boolean {
    if (rider === this.obj || isDead(rider) || rider.containedBy !== null) return false;
    // EA `TransportContain::isValidContainerFor` (TransportContain.cpp 171-183): a paratrooper is an infantry in a parachute, and a plane that is handed the parachute judges the first object
    // INSIDE it (a Ranger, a Crusader), not the zero-slot chute, whose own kinds, owner and slot count would refuse it. A plain OpenContain (the barracks) does not look inside.
    if (this.mode !== 'heal' && rider.slots.contain?.isSpecialZeroSlotContainer?.() === true) {
      const inside = rider.slots.contain.passengers()[0];
      const first = inside === undefined ? undefined : this.world.get(inside);
      if (first !== undefined) rider = first;
    }
    if (this.mode === 'helix' && hasKind(rider, 'portableStructure') && this.portable === 0) return true;
    const cfg = this.cfg;
    if (!cfg.allowInsideKindOf.some((k) => hasKind(rider, k))) return false;
    if (cfg.forbidInsideKindOf.some((k) => hasKind(rider, k))) return false;
    // the rider's relationship to the container
    const rel = this.world.relationship(rider.owner, this.obj.owner);
    if (rel === 'allies' && !cfg.allowAlliesInside) return false;
    if (rel === 'enemies' && !cfg.allowEnemiesInside) return false;
    if (rel === 'neutral' && !cfg.allowNeutralInside) return false;
    // a plain OpenContain (the barracks) takes any allowed rider while there is room
    if (this.mode === 'heal') return !checkCapacity || this.list.length < cfg.containMax;
    // transports: only your own units, and only things that take a slot
    if (rider.owner !== this.obj.owner) return false;
    const slots = rider.template.transportSlots;
    if (slots === 0) return false;
    if (checkCapacity) return this.extraSlotsInUse + this.list.length + slots <= cfg.containMax;
    return true;
  }

  add(rider: SimObject): boolean {
    const r = this.redirect();
    if (r !== null) return r.add(rider);
    if (!this.valid(rider, true)) return false;
    this.beforeAdd(rider);
    const world = this.world;
    const me = this.obj;
    if (checkAndDetonateBoobyTrap(world, me, rider) && (effectivelyDead(me) || effectivelyDead(rider))) return false; // EA OpenContain.cpp:289: "Whoops, I was mined. Cancel if I (or they) am now dead."

    if (this.mode === 'helix' && hasKind(rider, 'portableStructure') && this.portable === 0) {
      // the portable structure is not a passenger: it rides outside the list, held by the helicopter
      this.portable = rider.id;
      this.enclose(rider);
      world.setDisabled(rider, 'held', true);
      world.wake(me, this);
      return true;
    }

    this.list.push(rider.id);
    if (this.mode === 'heal') this.enteredAt.set(rider.id, world.tick);
    this.enclose(rider);
    // onContaining
    world.setDisabled(rider, 'held', true);
    this.extraSlotsInUse += rider.template.transportSlots - 1;
    if (this.list.length === 1) setCondition(me.conditions, 'loaded');
    if (this.mode === 'overlord' && hasKind(rider, 'portableStructure')) {
      this.redirectionActive = true;
      if (this.cfg.experienceSinkForRider !== false) experienceOf(rider)?.setExperienceSink(me.id);
    }
    if (this.cfg.armedRidersUpgradeMyWeaponSet === true) this.letRidersUpgradeWeaponSet();
    this.afterAdd(rider);
    for (const c of rider.components) c.onContained?.({ tick: world.tick, world, self: rider }, me.id);
    world.emit({ type: 'contained', container: me.id, passenger: rider.id });
    world.wake(me, this);
    return true;
  }

  /** EA `addOrRemoveObjFromWorld(rider, false)` and the first redeploy: the rider leaves the partition and sits at the container. */
  private enclose(rider: SimObject): void {
    const world = this.world;
    rider.containedBy = this.obj.id;
    world.services.partition.remove(rider);
    rider.pos.x = this.obj.pos.x;
    rider.pos.y = this.obj.pos.y;
    rider.pos.z = this.obj.pos.z;
    rider.slots.locomotion?.clearGoal();
    rider.slots.physics?.scrub();
  }

  remove(rider: SimObject, exitPos?: { x: number; y: number }): void {
    const r = this.redirect();
    if (r !== null) return r.remove(rider, exitPos);
    if (!this.release(rider)) return;
    if (exitPos !== undefined) placeObject(this.world, rider, exitPos.x, exitPos.y, rider.pos.z);
  }

  /** EA `removeFromContain` + `TransportContain::onRemoving`. False when `rider` is not inside. */
  protected release(rider: SimObject): boolean {
    const world = this.world;
    const me = this.obj;
    if (rider.containedBy !== me.id) return false;
    if (rider.id === this.portable) {
      this.portable = 0;
    } else {
      const i = this.list.indexOf(rider.id);
      if (i < 0) return false;
      this.list.splice(i, 1);
      this.enteredAt.delete(rider.id);
      this.extraSlotsInUse -= rider.template.transportSlots - 1;
      if (this.list.length === 0) {
        setCondition(me.conditions, 'loaded', false);
        if (this.mode === 'overlord') this.redirectionActive = false;
      }
    }
    rider.containedBy = null;
    rider.layer = me.layer;
    rider.pos.x = me.pos.x;
    rider.pos.y = me.pos.y;
    rider.pos.z = me.pos.z;
    world.services.partition.insert(rider);
    world.setDisabled(rider, 'held', false);
    if (this.mode === 'overlord' && hasKind(rider, 'portableStructure')) experienceOf(rider)?.setExperienceSink(null);

    const bone = this.cfg.exitBone;
    if (bone !== null) {
      const p = toWorld(me, bone);
      placeObject(world, rider, p.x, p.y, p.z);
    }
    this.frameExitNotBusy = world.tick + this.cfg.exitDelayTicks;
    if (this.cfg.armedRidersUpgradeMyWeaponSet === true) this.letRidersUpgradeWeaponSet();
    if (isDead(me)) { if (this.cfg.throwRidersClearOnDeath === true) this.throwClear(rider); else this.scatter(rider); }
    if (this.mode === 'transport') this.applyExitKeys(rider);
    this.afterRelease(rider);
    for (const c of rider.components) c.onContained?.({ tick: world.tick, world, self: rider }, null);
    world.emit({ type: 'released', container: me.id, passenger: rider.id });
    return true;
  }

  // ---- hooks for the containers built on this one (the Combat Bike's `riderChange`): called around the base add and release, no-ops here ----

  /** Before `rider` joins the list (EA: between `isValidContainerFor` and `addToContainList`). */
  protected beforeAdd(_rider: SimObject): void {}

  /** After `rider` joined (EA `onContaining`). */
  protected afterAdd(_rider: SimObject): void {}

  /** After `rider` left (EA `onRemoving`). */
  protected afterRelease(_rider: SimObject): void {}

  /**
   * The gen.rules/5 `TransportContain` keys that act when a rider is put out (EA `TransportContain::onRemoving`, TransportContain.cpp:353-411). Each key is optional and off when absent, so a
   * gen.rules/4 transport behaves as before. `scatterNearbyOnExit` and `exitPitchRate` have no effect here: EA's TransportContain reads the first only in its parse table and the pitch is
   * presentation (the sim keeps no body pitch).
   */
  private applyExitKeys(rider: SimObject): void {
    const cfg = this.cfg;
    const me = this.obj;
    if (cfg.orientLikeContainerOnExit === true) rider.yaw = me.yaw;
    if (cfg.keepContainerVelocityOnExit === true) {
      const parent = me.slots.physics;
      const child = rider.slots.physics as (PhysicsSlot & { applyMotiveForce?(f: Vec3): void }) | undefined;
      if (parent !== undefined && child?.applyMotiveForce !== undefined) {
        // EA: force = the container's velocity x the rider's mass; the rider's acceleration is then the container's velocity
        child.applyMotiveForce({ x: parent.velocity.x * child.mass, y: parent.velocity.y * child.mass, z: parent.velocity.z * child.mass });
      }
    }
    // "AI might need help using this transport in a good way. Make the passengers aggressive": the sim's unit AI has no attitude (the mood matrix is not ported), so the closest effect is that a
    // rider put out IDLE (a dead, sold or emptied transport; one walking out through the door is busy) goes for the nearest enemy in its weapon range at once instead of at its next mood check
    // (`wakeUpAndAttemptToTarget` is not enough: the AI machine's own sleep still holds it)
    if (cfg.goAggressiveOnExit === true && rider.slots.ai?.isIdle() === true) {
      const range = weaponsOf(rider)?.maxRange() ?? 0;
      const target = range > 0 ? this.world.services.combat.targeting.find(rider, range) : null;
      if (target !== null) rider.slots.ai.attackObject(target.id);
    }
  }

  private faceRidersAtVictims(): void {
    for (const rider of this.riders) {
      if (!this.passengerMayFire(rider)) continue;
      const victim = rider.slots.ai?.currentVictim?.();
      const target = victim?.kind === 'object' ? this.world.get(victim.id) : undefined;
      if (target !== undefined) rider.yaw = atan2(target.pos.y - rider.pos.y, target.pos.x - rider.pos.x);
    }
  }

  /** The weapon-bonus conditions this container hands to its riders (`WeaponBonusPassedToPassengers`: the container's whole set), or none. */
  passedBonusConditions(): readonly string[] {
    if (this.cfg.weaponBonusPassedToPassengers !== true) return [];
    return weaponsOf(this.obj)?.bonusConditions() ?? [];
  }

  /** EA `scatterToNearbyPosition`: a dead container drops its riders at a random spot just outside it. */
  private scatter(rider: SimObject): void {
    const world = this.world;
    const me = this.obj;
    const angle = world.rng.real(0, TWO_PI);
    const g = me.geometry;
    const minR = g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius;
    const dist = world.rng.real(minR, minR + minR / 2);
    const x = me.pos.x + dist * cos(angle);
    const y = me.pos.y + dist * sin(angle);
    rider.yaw = angle;
    if (rider.slots.ai !== undefined) {
      placeObject(world, rider, me.pos.x, me.pos.y, me.pos.z);
      rider.slots.ai.moveTo({ x, y });
    } else {
      placeObject(world, rider, x, y, me.pos.z);
    }
  }

  /**
   * 2050 (`throwRidersClearOnDeath`, the Fray Ark): a destroyed transport puts a rider on a free spot of its own around the wreck, so no two riders share a spot and none stands in the wreck
   * or on ground it blocks. The ring starts outside both the transport's and the rider's footprint; each rider starts at its own angle (the riders still inside count down, so the angles
   * differ without any stored state) and the probe is the rider's own shape, so a rider placed earlier in the same tick is an obstacle to the next. Nothing is done to the rider's health.
   * If the ring is full the search widens, and last of all the rider scatters as in any dead transport.
   */
  private throwClear(rider: SimObject): void {
    const world = this.world;
    const me = this.obj;
    const min = boundingCircleRadius(me.geometry) + boundingCircleRadius(rider.geometry);
    const slots = Math.max(this.cfg.containMax, 1);
    const startAngle = me.yaw + (this.list.length * TWO_PI) / slots;
    const base = { startAngle, ignore: me.id, pathableFrom: rider, probe: rider.geometry } as const;
    const spot = findPositionAround(world, me.pos, { ...base, minRadius: min, maxRadius: min * 3, clearCellsOnly: true })
      ?? findPositionAround(world, me.pos, { ...base, minRadius: min, maxRadius: min * 8 });
    if (spot === null) { this.scatter(rider); return; }
    rider.yaw = atan2(spot.y - me.pos.y, spot.x - me.pos.x);
    placeObject(world, rider, spot.x, spot.y, spot.z);
  }

  private letRidersUpgradeWeaponSet(): void {
    // EA: an infantry rider with a damaging, non-contact weapon makes the transport use its upgraded weapon set
    const viable = this.riders.some((r) => hasKind(r, 'infantry') && (weaponsOf(r)?.maxRange() ?? 0) > 0);
    this.obj.slots.weapons?.setWeaponSetCondition('playerUpgrade', viable);
  }

  // ---- leaving ----

  evacuate(): void {
    const r = this.redirect();
    if (r !== null) return r.evacuate();
    for (const rider of this.riders) this.orderExit(rider);
  }

  /** EA `aiEvacuateInstantly` / `removeAllContained`: everyone is put out at once, at the container, with no exit walk. */
  evacuateInstantly(): void {
    const r = this.redirect();
    if (r !== null) return r.evacuateInstantly?.();
    for (const rider of [...this.riders]) this.release(rider);
  }

  /** EA `orderAllPassengersToExit` for one rider: riders without AI cannot be ordered and stay. */
  private orderExit(rider: SimObject): void {
    if (rider.slots.ai === undefined || rider.containedBy !== this.obj.id) return;
    rider.slots.ai.run(exitBehaviourFactory(rider, this.world, { target: this.obj.id }), 'ai');
  }

  /** The exit command for one passenger. */
  exitOne(rider: SimObject): void {
    const r = this.redirect();
    if (r !== null) return r.exitOne(rider);
    this.orderExit(rider);
  }

  isExitBusy(): boolean {
    // `DelayExitInAir` (TransportContain.cpp:637): riders wait while the container is above the ground
    if (this.cfg.delayExitInAir === true && isSignificantlyAboveTerrain(this.world, this.obj)) return true;
    return this.world.tick < this.frameExitNotBusy;
  }

  isFreeToExit(): boolean {
    const world = this.world;
    const landing = world.aiBehaviour('land');
    const me = this.obj;
    // only a Chinook (`ai.chinook`) lands for its riders (EA `ChinookAIUpdate::getAiFreeToExit`); other aircraft containers let them out at once
    if (landing === undefined || !hasKind(me, 'aircraft') || !me.components.some((c) => c.type === 'ai.chinook') || !isSignificantlyAboveTerrain(world, me)) {
      this.landRequested = false;
      return true;
    }
    if (!this.landRequested) {
      this.landRequested = true;
      me.slots.ai?.run(landing(me, world, {}), 'ai');
    }
    return false;
  }

  /** EA `exitObjectViaDoor` (OpenContain.cpp:939-1053): out, onto the next exit path's start, and on to its end. */
  exitObjectViaDoor(rider: SimObject): void {
    if (!this.release(rider)) return;
    const world = this.world;
    const me = this.obj;
    this.doorCloseCountdown = this.cfg.doorOpenTimeTicks;
    if (this.doorCloseCountdown > 0) {
      setCondition(me.conditions, 'door1Closing', false);
      setCondition(me.conditions, 'door1Opening');
      world.wake(me, this);
    }
    const n = this.cfg.numberOfExitPaths;
    if (n <= 0) return;
    const path = this.cfg.exitPaths[(n > 1 ? this.whichExitPath : 1) - 1];
    if (n > 1) this.whichExitPath = (this.whichExitPath % n) + 1; // cycles 1..n
    const start = toWorld(me, path?.start ?? null);
    const end = toWorld(me, path?.end ?? null);
    rider.yaw = me.yaw;
    rider.layer = me.layer;
    placeObject(world, rider, start.x, start.y, start.z);
    // twice, in case units stack up for a moment (EA: "Do it twice")
    rider.slots.ai?.followPath([{ x: end.x, y: end.y }, { x: end.x, y: end.y }], 'ai');
  }

  setWanting(rider: SimObject, wants: 'enter' | 'exit' | null): void {
    const r = this.redirect();
    if (r !== null && wants === 'enter') return r.setWanting(rider, wants);
    if (wants === null) this.wanting.delete(rider.id);
    else this.wanting.set(rider.id, wants === 'enter' ? 1 : 2);
    if (wants !== null) this.world.wake(this.obj, this);
  }

  // ---- firing ----

  passengerMayFire(rider: SimObject): boolean {
    if (this.mode === 'helix' && this.portable === rider.id) return !this.nested(); // riders (gattling cannons) always fire
    if (!this.allowedToFire) return false;
    if (this.mode === 'overlord') {
      if (!hasKind(rider, 'infantry') && !hasKind(rider, 'portableStructure')) return false;
      return !this.nested();
    }
    if (!hasKind(rider, 'infantry')) return false;
    if (this.mode === 'helix') return !this.nested();
    // riding on an Overlord: the Overlord decides
    const outer = containOf(this.obj.containedBy === null ? undefined : this.world.get(this.obj.containedBy));
    if (outer !== undefined && outer.isOverlordStyle()) return outer.passengerMayFire(rider);
    return true;
  }

  private nested(): boolean {
    return this.obj.containedBy !== null;
  }

  // ---- collide: the other half of entering ----

  onCollide(ctx: Ctx, other: SimObject): void {
    if (other.slots.ai === undefined) return;
    // only things trying to enter us; a container that is flying cannot be walked into
    if (enteringOf(other) !== this.obj.id) return;
    if (isSignificantlyAboveTerrain(ctx.world, this.obj)) return;
    // units of several players do not share a container: the others are told to leave
    for (const rider of this.riders) if (rider.owner !== other.owner) this.orderExit(rider);
    this.add(other);
  }

  // ---- life cycle ----

  onBuildComplete(ctx: Ctx): void {
    if (this.payloadCreated) return;
    this.payloadCreated = true;
    const world = ctx.world;
    const makes: string[] = [];
    const t = this.cfg.initialPayload;
    if (t !== undefined && t !== null) for (let i = 0; i < t.count; i++) makes.push(t.object);
    const p = this.cfg.payloadTemplateName;
    if (p !== undefined && p !== null) makes.push(p);
    for (const id of makes) {
      if (world.content.template(id) === undefined) continue;
      const payload = world.create(id, this.obj.owner, { x: this.obj.pos.x, y: this.obj.pos.y, z: this.obj.pos.z }, this.obj.yaw);
      world.buildComplete(payload);
      if (!this.add(payload)) world.destroy(payload.id);
    }
  }

  onSold(): void {
    this.evacuate(); // EA `onSelling`: an OpenContain tells everyone to leave
  }

  /** EA `OpenContain::processDamageToContained`: every rider takes `fraction` of its max health, unresistable (burned when the container says so); at 100 % the ones that live are killed. */
  processDamageToContained(fraction: number): void {
    const me = this.obj;
    for (const rider of this.riders) {
      const body = bodyOf(rider);
      if (body === undefined) continue;
      body.attemptDamage(makeDamageInfo({
        source: me.id, sourcePlayer: me.owner, damageType: DAMAGE_UNRESISTABLE, deathType: this.cfg.burnedDeathToUnits ? 'burned' : 'normal', amount: body.maxHealth * fraction,
      }));
      if (!isDead(rider) && fraction === 1) body.kill(me.id);
    }
  }

  /** EA `OpenContain::onDie`: damage the riders, kill those that cannot get out, then put everyone out. */
  onDie(ctx: Ctx): void {
    const world = ctx.world;
    const me = this.obj;
    this.redirectionActive = false; // let death happen without the bunker looking for us
    if (this.mode === 'overlord' || this.mode === 'helix') {
      const rider = this.mode === 'helix' ? world.get(this.portable) : world.get(this.list[0] ?? 0);
      if (rider !== undefined && hasKind(rider, 'portableStructure')) bodyOf(rider)?.kill(me.id);
    }
    const pct = this.cfg.damagePercentToUnits / 100; // the ruleset keeps the INI's percent: 100 is 100%
    if (pct > 0) this.processDamageToContained(pct);
    if (this.mode === 'transport' && this.cfg.destroyRidersWhoAreNotFreeToExit === true) {
      // EA `TransportContain::killRidersWhoAreNotFreeToExit`: "If we cannot exit this guy legally, kill the bastard before removeAllContained forces him out" (this key: destroy, no death)
      for (const rider of [...this.riders]) {
        if (this.riderFreeToExit(rider)) continue;
        this.release(rider);
        world.destroy(rider.id);
      }
    }
    for (const rider of [...this.riders]) this.release(rider);
    const portable = world.get(this.portable);
    if (portable !== undefined) this.release(portable);
  }

  /**
   * EA `TransportContain::isSpecificRiderFreeToExit` (TransportContain.cpp:560-592): a container in the air lets anyone out; a rider with no AI cannot walk; a rider whose
   * locomotor cannot cross the ground under the container (a non-amphibious unit over water) cannot get to it. (Cliffs and layers, which EA's `validMovementTerrain` also checks, are not.)
   */
  private riderFreeToExit(rider: SimObject): boolean {
    const me = this.obj;
    if (hasKind(me, 'aircraft') && isSignificantlyAboveTerrain(this.world, me)) return true;
    if (rider.slots.ai === undefined) return false;
    const loco = rider.slots.locomotion as LocomotionImpl | undefined;
    if (loco === undefined) return false;
    return !this.world.services.terrain.isUnderWater(me.pos.x, me.pos.y) || loco.surfaces.includes('water');
  }

  update(ctx: UpdateContext): Sleep {
    const world = ctx.world;
    const me = this.obj;
    // riders that died or went away inside leave the list
    for (const id of [...this.list]) {
      const rider = world.get(id);
      if (rider === undefined || hasStatus(rider.status, 'destroyed')) {
        this.list.splice(this.list.indexOf(id), 1);
        if (rider !== undefined) this.extraSlotsInUse -= rider.template.transportSlots - 1;
        if (this.list.length === 0) {
          setCondition(me.conditions, 'loaded', false);
          if (this.mode === 'overlord') this.redirectionActive = false;
        }
      }
    }
    for (const id of [...this.wanting.keys()]) {
      const w = world.get(id);
      if (w === undefined || isDead(w)) this.wanting.delete(id);
    }
    // riders follow the container (EA `redeployOccupants`); a Helix's portable structure follows it exactly
    const lift = this.mode === 'helix' ? 8 : 0;
    for (const rider of this.riders) {
      rider.pos.x = me.pos.x;
      rider.pos.y = me.pos.y;
      rider.pos.z = me.pos.z + lift;
    }
    const portable = world.get(this.portable);
    if (portable !== undefined) {
      portable.pos.x = me.pos.x;
      portable.pos.y = me.pos.y;
      portable.pos.z = me.pos.z;
      portable.yaw = me.yaw;
    }
    // gen.rules/5 transports (the Battle Bus bunker, the Technical): a rider that may fire shoots without turning, so it is turned at its victim here. The held rider's own locomotion is not
    // updated, and `combat/attack.ts` waits for the body to face the target; an older transport keeps its riders as they are (the stock rules' recorded hashes).
    if (this.mode === 'transport' && this.list.length > 0 && pilotRulesOn(world)) this.faceRidersAtVictims();
    // HealContain: every rider heals max / timeForFullHeal per tick and leaves through the door at full health (HealContain.cpp:62-100)
    if (this.mode === 'heal') {
      const frames = this.cfg.timeForFullHealTicks ?? 0;
      for (const rider of this.riders) {
        const body = bodyOf(rider);
        if (body === undefined) continue;
        const done = world.tick - (this.enteredAt.get(rider.id) ?? world.tick) >= frames;
        const amount = done ? body.maxHealth : body.maxHealth / frames;
        body.attemptDamage(makeDamageInfo({ source: me.id, sourcePlayer: me.owner, damageType: DAMAGE_HEALING, deathType: 'none', amount }));
        if (done) this.exitObjectViaDoor(rider);
      }
    }
    // rider healing (TransportContain `HealthRegen%PerSec`, converted to percent per tick)
    const regen = this.cfg.healthRegenPercentPerTick ?? 0;
    if (regen > 0) {
      for (const rider of this.riders) {
        const body = bodyOf(rider);
        if (body !== undefined && body.health < body.maxHealth) {
          body.attemptDamage(makeDamageInfo({ source: me.id, sourcePlayer: me.owner, damageType: DAMAGE_HEALING, amount: (body.maxHealth * regen) / 100 }));
        }
      }
    }
    if (this.doorCloseCountdown > 0) {
      this.doorCloseCountdown--;
      if (this.doorCloseCountdown === 0) {
        setCondition(me.conditions, 'door1Opening', false);
        setCondition(me.conditions, 'door1Closing');
      }
    }
    const busy = this.list.length > 0 || this.portable !== 0 || this.wanting.size > 0 || this.doorCloseCountdown > 0;
    return busy ? 1 : SLEEP_FOREVER;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.list.length);
    for (const id of this.list) h.u32(id);
    h.i32(this.extraSlotsInUse);
    h.f64(this.frameExitNotBusy);
    h.u32(this.whichExitPath);
    h.u32(this.doorCloseCountdown);
    h.bool(this.payloadCreated);
    h.bool(this.redirectionActive);
    h.u32(this.portable);
    h.bool(this.landRequested);
    h.bool(this.allowedToFire);
    const ids = [...this.wanting.keys()].sort((a, b) => a - b);
    h.u32(ids.length);
    for (const id of ids) {
      h.u32(id);
      h.u8(this.wanting.get(id) as number);
    }
    if (this.mode === 'heal') for (const id of this.list) h.f64(this.enteredAt.get(id) ?? 0); // appended only in heal mode, so every other mode hashes as before
  }
}

function factory(type: string, mode: ContainMode): ComponentFactory {
  return {
    type,
    phase: 'final',
    status: 'ported',
    // riders are held, and a bunker carried by an Overlord is held too: the container still has to move its own riders
    disabledTypesToProcess: ['held'],
    create(obj, config, ctx): Component {
      const c = new OpenContain(type, moduleKey(obj, ctx, type), mode, obj, config as RuntimeConfig, ctx.world);
      obj.slots.contain = c;
      return c;
    },
  };
}

export const containTransportFactory = factory('container.transport', 'transport');
export const containOverlordFactory = factory('container.overlord', 'overlord');
export const containHelixFactory = factory('container.helix', 'helix');
export const containHealFactory = factory('container.heal', 'heal');
/** Milestone 6b (WP-C): `container.internetHack` is a transport whose riders start hacking (`ai.hackInternet`'s `onContained`), contain/internetHack.ts. */
export const containInternetHackFactory = factory('container.internetHack', 'transport');

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(OpenContain);
