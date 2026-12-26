// Owner: WP-C (Milestone 4); Milestone 6b phase 0 added the `enslave` seam in `doStuff` and the `deliverPayload` dispatch (WP-A fills `deliverPayload.ts`). The object creation list runtime (plan 6.3, docs/components/ocl.md): `World.services.ocl`.
// Ports EA `ObjectCreationList.cpp`: `GenericObjectCreationNugget::reallyCreate` / `doStuffToObj` (createObject),
// `FireWeaponNugget`, `ApplyRandomForceNugget` and `AttackNugget`. `deliverPayload` is M6; `createDebris` is skin.
// Every random draw comes from the logic stream, in EA's order, so a replay is exact.

import type { Component, FindPositionOptions, ObjectId, OclDef, OclRuntime, OclStep, PlayerIndex, SimObject, Vec3, World } from '../contracts';
import { restHeight } from '../airfield/deck';
import { hasStatus } from '../core/status';
import { neutralBonus } from '../combat/bonuses';
import { makeDamageInfo } from '../combat/damage';
import { isLifetimeOverride } from '../combat/lifetime';
import { dealWeaponDamage } from '../combat/radiusDamage';
import { runFireOcl } from '../combat/detonation';
import { centerOf } from '../combat/geom';
import { bodyOf, experienceOf, projectileOf, weaponsOf } from '../combat/slots';
import { PI, TWO_PI, atan2, cos, sin } from '../math/dmath';
import { findPositionAround, findPositionAroundZ } from '../spatial/findPosition';
import { runDeliverPayload } from './deliverPayload';
import { tagTrackedByPower } from '../power/creator';

type CreateStep = Extract<OclStep, { kind: 'createObject' }>;

/** What a caller hands `run`. The position and yaw are where the list is centred (the source's own for an object call). */
export type OclRunContext = Parameters<OclRuntime['run']>[1];

/** The force `mag * (cos p cos a, cos p sin a, sin p)`: a vector of length `mag` at compass angle `a` and elevation `p`. */
export function forceVector(angle: number, pitch: number, mag: number): Vec3 {
  return { x: mag * cos(pitch) * cos(angle), y: mag * cos(pitch) * sin(angle), z: mag * sin(pitch) };
}

/** EA `calcRandomForce` (ObjectCreationList.cpp:599): draws angle, pitch and magnitude in that order. */
export function calcRandomForce(world: World, minMag: number, maxMag: number, minPitch: number, maxPitch: number): Vec3 {
  const angle = world.rng.real(0, TWO_PI);
  const pitch = world.rng.real(minPitch, maxPitch);
  const mag = world.rng.real(minMag, maxMag);
  return forceVector(angle, pitch, mag);
}

/** Ground height under a point; 0 on a world built without a terrain service (hand-built test worlds). */
export function groundHeight(world: World, x: number, y: number): number {
  try {
    return world.services.terrain.heightAt(x, y);
  } catch {
    return 0;
  }
}

/** EA `Thing::isSignificantlyAboveTerrain`: higher than 9 x |gravity| above the ground. */
export function isSignificantlyAboveTerrain(world: World, obj: SimObject): boolean {
  return obj.pos.z - restHeight(world, obj, groundHeight(world, obj.pos.x, obj.pos.y)) > -9 * world.gameData.gravity; // an aircraft on a 2050 airfield's deck is not significantly above it
}

/** Moves an object and re-buckets it at once. */
export function placeObject(world: World, obj: SimObject, x: number, y: number, z: number): void {
  obj.pos.x = x;
  obj.pos.y = y;
  obj.pos.z = z;
  world.services.partition.update(obj);
}

/** EA `isPlayerActive` is "not dead"; the sim has no dead flag, so a player is active while it owns a live object [unverified]. */
function playerIsActive(world: World, p: PlayerIndex): boolean {
  if (world.players[p] === undefined) return false;
  for (const o of world.objects()) if (o.owner === p && !hasStatus(o.status, 'destroyed')) return true;
  return false;
}

interface Run {
  readonly world: World;
  readonly ctx: OclRunContext;
  readonly source: SimObject | null;
  readonly created: ObjectId[];
}

const has = (step: CreateStep, name: string): boolean => step.disposition.includes(name);

function rotated(step: CreateStep, yaw: number): Vec3 {
  const c = cos(yaw);
  const s = sin(yaw);
  return { x: step.offset.x * c - step.offset.y * s, y: step.offset.x * s + step.offset.y * c, z: step.offset.z };
}

/** EA `doStuffToObj`: lifetime, offset, health, veterancy, then every disposition in EA's fixed order, then containment. */
function doStuff(run: Run, step: CreateStep, obj: SimObject, at: Vec3): void {
  const { world, source, ctx } = run;
  obj.producer = source?.id ?? null;

  if (step.maxLifetimeTicks > 0) {
    for (const c of obj.components as Component[]) {
      if (isLifetimeOverride(c)) c.setLifetimeRange(world, step.minLifetimeTicks, step.maxLifetimeTicks);
    }
  }

  const off = rotated(step, ctx.yaw);
  const chunk: Vec3 = { x: at.x + off.x, y: at.y + off.y, z: at.z + off.z };

  // the draw happens whether or not the object has a body
  const healthFraction = world.rng.real(step.minHealthFraction, step.maxHealthFraction);
  const body = bodyOf(obj);
  if (body !== undefined && healthFraction !== 1) body.changeHealth(healthFraction * body.maxHealth - body.health);

  // "If they have a SlavedUpdate, then I have to tell them who their daddy is from now on." (ObjectCreationList.cpp:1009; Milestone 6b seam: the slave modules are WP-C's)
  if (obj.slots.slaved !== undefined) obj.slots.slaved.onEnslave(source);

  if (step.inheritsVeterancy && source !== null) {
    const xp = experienceOf(obj);
    if (xp !== undefined && xp.trainable) xp.setLevel(experienceOf(source)?.level ?? 'regular');
  }

  const physics = obj.slots.physics;

  if (has(step, 'inheritVelocity') && source !== null) {
    const sp = source.slots.physics;
    if (sp !== undefined && physics !== undefined) physics.applyForce({ x: sp.velocity.x, y: sp.velocity.y, z: sp.velocity.z });
  }

  if (has(step, 'likeExisting')) {
    obj.yaw = ctx.yaw;
    placeObject(world, obj, chunk.x, chunk.y, chunk.z);
  }

  if (has(step, 'onGroundAligned')) {
    obj.yaw = world.rng.real(0, TWO_PI);
    obj.layer = 'ground';
    placeObject(world, obj, chunk.x, chunk.y, groundHeight(world, chunk.x, chunk.y));
  }

  let orientation = ctx.yaw;
  if (has(step, 'sendItOut')) {
    obj.yaw = world.rng.real(0, TWO_PI);
    placeObject(world, obj, chunk.x, chunk.y, groundHeight(world, chunk.x, chunk.y));
    if (physics !== undefined) {
      const horiz = 4 * step.dispositionIntensity;
      const force = { x: world.rng.real(-horiz, horiz), y: world.rng.real(-horiz, horiz), z: 0 };
      physics.applyForce(force);
      if (step.orientInForceDirection === true) orientation = atan2(force.y, force.x);
    }
  }

  const flying = has(step, 'sendItFlying');
  const up = has(step, 'sendItUp');
  if (flying || up || has(step, 'randomForce')) {
    placeObject(world, obj, chunk.x, chunk.y, chunk.z);
    if (physics !== undefined) {
      const spin = step.spinRate !== undefined && step.spinRate >= 0 ? step.spinRate : (PI / 32) * step.dispositionIntensity;
      const yawRate = step.yawRate !== undefined && step.yawRate >= 0 ? step.yawRate : spin;
      const rollRate = step.rollRate !== undefined && step.rollRate >= 0 ? step.rollRate : spin;
      const pitchRate = step.pitchRate !== undefined && step.pitchRate >= 0 ? step.pitchRate : spin;
      // The spin rates are drawn to keep the stream aligned; PhysicsSlot has no angular state to give them to (docs/components/ocl.md R14).
      world.rng.real(-yawRate, yawRate);
      world.rng.real(-rollRate, rollRate);
      world.rng.real(-pitchRate, pitchRate);
      let force: Vec3;
      if (flying) {
        const horiz = 4 * step.dispositionIntensity;
        const vert = 3 * step.dispositionIntensity;
        force = { x: world.rng.real(-horiz, horiz), y: world.rng.real(-horiz, horiz), z: world.rng.real(vert * 0.33, vert) };
      } else if (up) {
        const horiz = 2 * step.dispositionIntensity;
        const vert = 4 * step.dispositionIntensity;
        force = { x: world.rng.real(-horiz, horiz), y: world.rng.real(-horiz, horiz), z: world.rng.real(vert * 0.75, vert) };
      } else {
        const f = step.force ?? { minMagnitude: 0, maxMagnitude: 0, minPitchRad: 0, maxPitchRad: 0 };
        force = calcRandomForce(world, f.minMagnitude, f.maxMagnitude, f.minPitchRad, f.maxPitchRad);
      }
      physics.applyForce(force);
      if (step.orientInForceDirection === true) orientation = atan2(force.y, force.x);
      obj.yaw = orientation;
    }
  }

  if (has(step, 'whirling') && physics !== undefined) {
    const i = step.dispositionIntensity;
    world.rng.real(-i, i);
    world.rng.real(-i, i);
    world.rng.real(-i, i);
  }

  if (step.containInsideSourceObject && source !== null) {
    const contain = source.slots.contain;
    if (contain !== undefined && contain.canContain(obj)) contain.add(obj);
    else world.destroy(obj.id); // EA stillborns it: nothing may be left hanging
  }

  if (step.diesOnBadLand === true && !hasStatus(obj.status, 'destroyed')) badLand(world, obj);
}

/** `DiesOnBadLand`: water under a ground object, or a spot off the map, kills it. Cliffs and impassable cells need the pathfinder grid [unverified]. */
function badLand(world: World, obj: SimObject): void {
  let wet = false;
  try {
    wet = obj.layer === 'ground' && world.services.terrain.isUnderWater(obj.pos.x, obj.pos.y);
  } catch {
    wet = false;
  }
  const ext = world.map.extent;
  const off = obj.pos.x < ext.lo.x || obj.pos.y < ext.lo.y || obj.pos.x > ext.hi.x || obj.pos.y > ext.hi.y;
  if (wet) {
    bodyOf(obj)?.attemptDamage(makeDamageInfo({ source: null, sourcePlayer: null, damageType: 'water', deathType: 'flooded', amount: 999999 }));
  } else if (off) {
    bodyOf(obj)?.kill();
  }
}

/** How far from the point a 2050 unit may be set down when the point is taken: far enough for the biggest group an ability makes (Ghost Army, ten) to find room. */
export const UNIT_SPOT_REACH = 150;
/** How far above or below the point a ground unit may be set down (a plateau beside it is further up than any slope a unit would be set on). */
const UNIT_SPOT_LEVEL = 30;

/** A 2050 unit (not a structure, a missile or a helper): the objects whose resting spots are kept apart. */
function isUnit2050(obj: SimObject): boolean {
  const kinds = obj.template.kinds;
  return obj.template.id.startsWith('u2050.') && kinds.includes('selectable') && !kinds.includes('structure');
}

/** A pile of scrap a power sets down (Scrap Rain): not a unit, but several made at one point are spread like units, or they lie on top of each other. */
function isPile2050(obj: SimObject): boolean {
  return obj.template.id.startsWith('u2050.') && obj.template.kinds.includes('wreck');
}

const airborne = (o: SimObject): boolean => o.layer === 'air' || o.template.kinds.includes('aircraft');

/**
 * `findPositionAround` options that find a spot this unit's own body fits on (and that ignore the unit itself). A unit that has no collision (the Ghost) is invisible to the overlap
 * check, so the ones made by this same list are kept apart through `avoid`; an aircraft is kept clear of the other aircraft only, whatever stands on the ground below it.
 */
export function unitSpot(world: World, obj: SimObject, at: Vec3, made: readonly ObjectId[]): FindPositionOptions {
  const mine = obj.geometry.majorRadius;
  const flying = airborne(obj);
  // the unit's neighbours that count: for an aircraft the other aircraft of its own side near the point (never an enemy's: where the unit lands must not give away an aircraft its owner
  // cannot see); for a unit on the ground the ones this list made that have no collision, and its scrap piles (kept a full pile apart, so each reads as its own heap)
  const near: SimObject[] = [];
  if (flying) near.push(...world.services.partition.inRange(at, UNIT_SPOT_REACH + mine + 60, 'center2d', (o) => airborne(o) && o !== obj && world.relationship(obj.owner, o.owner) === 'allies'));
  else {
    for (const id of made) {
      const o = world.get(id);
      if (o !== undefined && o !== obj && (hasStatus(o.status, 'noCollisions') || isPile2050(o))) near.push(o);
    }
  }
  const avoid = near.filter((o) => o.containedBy === null && !hasStatus(o.status, 'destroyed')).map((o) => ({ x: o.pos.x, y: o.pos.y, reach: mine + o.geometry.majorRadius }));
  return { minRadius: 0, maxRadius: 0, probe: obj.geometry, ignore: obj.id, surfaces: flying ? ['air'] : ['ground'], ...(flying ? { noObjectOverlap: false } : {}), avoid };
}

/**
 * Where a 2050 unit is set down near `at` with `opts`. A unit on the ground goes on plain ground on the level of the point, so not into water, onto a cliff, into a building's footprint
 * or up on the plateau beside a cliff; a point with no such ground near it (a pocket the search cannot leave) gets the plain search.
 */
export function findUnitSpot(world: World, obj: SimObject, at: Vec3, opts: FindPositionOptions): Vec3 | null {
  if (airborne(obj)) return findPositionAround(world, at, opts);
  const clear = { ...opts, clearCellsOnly: true };
  return findPositionAroundZ(world, at, clear, UNIT_SPOT_LEVEL) ?? findPositionAround(world, at, clear) ?? findPositionAround(world, at, opts);
}

function runCreateObject(run: Run, step: CreateStep): void {
  const { world, ctx, source } = run;
  if (step.objects.length === 0) return;
  if (step.skipIfSignificantlyAirborne && source !== null && isSignificantlyAboveTerrain(world, source)) return;
  if (step.requiresLivePlayer && (source === null || !playerIsActive(world, source.owner))) return;

  const at: Vec3 = { x: ctx.pos.x, y: ctx.pos.y, z: ctx.pos.z };
  let container: SimObject | null = null;
  if (step.putInContainer !== undefined && step.putInContainer !== null && step.putInContainer !== '') {
    if (world.content.template(step.putInContainer) === undefined) return;
    container = world.create(step.putInContainer, ctx.owner, at, ctx.yaw);
    world.buildComplete(container);
    container.producer = source?.id ?? null;
    run.created.push(container.id);
  }

  for (let n = 0; n < step.count; n++) {
    const pick = world.rng.int(0, step.objects.length - 1);
    const id = step.objects[pick] as string;
    if (world.content.template(id) === undefined) continue;
    const obj = world.create(id, ctx.owner, at, ctx.yaw);
    world.buildComplete(obj);
    obj.producer = source?.id ?? null;
    run.created.push(obj.id);
    if (step.preserveLayer && source !== null && container === null && source.layer !== 'ground') obj.layer = source.layer;
    if (container !== null && container.slots.contain !== undefined && container.slots.contain.canContain(obj)) container.slots.contain.add(obj);

    let where = at;
    const unit = isUnit2050(obj);
    const spread = unit || (step.spreadFormation && isPile2050(obj));
    if (step.spreadFormation) {
      const f = step.formation ?? { minDistanceA: 0, minDistanceB: 0, maxDistance: 0 };
      const minRadius = world.rng.real(f.minDistanceA, f.minDistanceB);
      // a 2050 unit is spread by its own body, not by the 5-unit probe every Zero Hour object is placed with: two of them never come to rest overlapped
      where = (spread ? findUnitSpot(world, obj, at, { ...unitSpot(world, obj, at, run.created), minRadius, maxRadius: f.maxDistance }) : findPositionAround(world, at, { minRadius, maxRadius: f.maxDistance })) ?? at;
    } else if (unit) {
      // a 2050 unit made at a point that another unit already holds (the second Levy of a Conscription, the Kites of a Relay Drop) takes the nearest free spot beside it
      where = findUnitSpot(world, obj, at, { ...unitSpot(world, obj, at, run.created), maxRadius: UNIT_SPOT_REACH, startAngle: 0 }) ?? at;
    }
    // Zero Hour objects stay where they were made unless a disposition places them (their recorded runs depend on it); a 2050 unit or scrap pile goes to the spot it was given
    if (spread && (where.x !== at.x || where.y !== at.y)) placeObject(world, obj, where.x, where.y, obj.layer === 'ground' ? groundHeight(world, where.x, where.y) : obj.pos.z);
    doStuff(run, step, obj, where);
  }
  if (container !== null) doStuff(run, step, container, at);
}

function runFireWeapon(run: Run, weapon: string): void {
  const { world, ctx, source } = run;
  if (source === null) return;
  const def = world.content.weapons?.get(weapon);
  if (def === undefined) return;
  // EA `FireWeaponNugget::create` fires at `secondary` (the target of a power; `primary` is where its creation list was placed); a list with no second coordinate has the one
  const at = ctx.secondary ?? ctx.pos;
  const victim = ctx.target === undefined ? undefined : world.get(ctx.target);
  if (def.projectile !== null && world.content.template(def.projectile) !== undefined) {
    // EA `createAndFireTempWeapon` (Weapon.cpp): a weapon with a projectile object launches it (the Nuclear Missile's `FireWeapon` step); only a weapon without one hits at once.
    const proj = world.create(def.projectile, source.owner, centerOf(source), atan2(at.y - source.pos.y, at.x - source.pos.x));
    const slotObj = projectileOf(proj);
    if (slotObj === undefined) {
      world.destroy(proj.id);
      return;
    }
    slotObj.launch({ launcher: source.id, victim: victim?.id ?? null, destination: { x: at.x, y: at.y, z: at.z }, weapon: def, bonusConditions: [] });
    world.emit({ type: 'projectileLaunched', projectile: proj.id, source: source.id, weapon: def.id });
    tagTrackedByPower(proj, source.id); // a power's missile that reports the whole firing's end (`completeWhenLast`; none in Zero Hour)
    runFireOcl(world, def, source);
    return;
  }
  dealWeaponDamage(world, {
    weapon: def, bonus: neutralBonus(), sourceId: source.id, sourcePlayer: source.owner,
    victimId: victim?.id ?? null, pos: { x: at.x, y: at.y, z: at.z }, selfIds: [source.id],
  });
  runFireOcl(world, def, source);
}

function runApplyRandomForce(run: Run, step: Extract<OclStep, { kind: 'applyRandomForce' }>): void {
  const { world, source } = run;
  const physics = source?.slots.physics;
  if (physics === undefined) return;
  physics.applyForce(calcRandomForce(world, step.minForce, step.maxForce, step.minPitchRad, step.maxPitchRad));
  // yaw, roll and pitch rates: drawn for stream alignment, see docs/components/ocl.md R14
  world.rng.real(-step.spinRate, step.spinRate);
  world.rng.real(-step.spinRate, step.spinRate);
  world.rng.real(-step.spinRate, step.spinRate);
}

/**
 * EA `AttackNugget::create` (ObjectCreationList.cpp:187): the weapon slot is locked for the attack ("lock merely fires till the weapon is empty or the attack is done") and the source
 * attacks the position with `NumberOfShots` as its shot limit (`aiAttackPosition(secondary, m_numberOfShots)`): the Scud Storm launches exactly nine missiles.
 */
function runAttack(run: Run, step: Extract<OclStep, { kind: 'attack' }>): void {
  const { world, ctx, source } = run;
  const ai = source?.slots.ai;
  if (ai === undefined || source === null) return;
  const target = ctx.target === undefined ? undefined : world.get(ctx.target);
  weaponsOf(source)?.lockWeapon(step.weaponSlot, 'temporary');
  // EA attacks `secondary`: the target object's place, else the second coordinate (the target of a power; `primary` is where its list was placed, an edge of the map for the Scud Storm), else the one coordinate
  const at = target !== undefined ? target.pos : (ctx.secondary ?? ctx.pos);
  ai.attackPosition({ x: at.x, y: at.y }, step.numberOfShots);
}

function runStep(run: Run, step: OclStep): void {
  switch (step.kind) {
    case 'createObject':
      return runCreateObject(run, step);
    case 'fireWeapon':
      return runFireWeapon(run, step.weapon);
    case 'applyRandomForce':
      return runApplyRandomForce(run, step);
    case 'attack':
      return runAttack(run, step);
    case 'deliverPayload':
      return runDeliverPayload(run.world, run.ctx, step, run.created);
  }
}

export function createOclRuntime(world: World): OclRuntime {
  return {
    run(ocl, ctx) {
      // The M4 request event stays: the client and the M4 tests read it. The steps then run for real.
      if (ctx.source !== null) world.emit({ type: 'oclRequested', source: ctx.source.id, ocl, pos: { ...ctx.pos } });
      const def: OclDef | undefined = world.content.ocls.get(ocl);
      if (def === undefined) return [];
      const run: Run = { world, ctx, source: ctx.source, created: [] };
      for (const step of def.steps) runStep(run, step);
      return run.created;
    },
  };
}
