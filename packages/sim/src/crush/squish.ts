// Owner: WP-C (Milestone 6). squish (EA `SquishCollide`, SquishCollide.cpp:67-135; docs/components/squish.md): the collide check of an infantry
// object. A crusher (crusher level above 0) that is not this object's ally, whose body really touches it (the victim counts as a circle of
// radius 1.0) and that is moving toward it, kills it with `crush` damage and the `crushed` death type.
//
// The crusher level decides who may squish (a level 0 object never does). EA compares crusher and crushable levels only for vehicle-on-vehicle
// crushing (`PhysicsBehavior::checkForOverlapCollision`), which M6 does not port (the core roster has no crushable vehicle).

import { disabledBit } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, Geometry, HashWriter, SimObject, World } from '../contracts';
import { makeDamageInfo } from '../combat/damage';
import { HUGE_DAMAGE_AMOUNT } from '../combat/radiusDamage';
import { moduleKey } from '../combat/slots';
import { objectExt, setObjectExt } from '../core/objects';
import { hasBit, hasStatus } from '../core/status';
import { cos, sin } from '../math/dmath';
import { persistClasses } from '../persist/registry';

/** The object-level crusher level (2050 Ram charge, docs/components/ram-charge.md), on the object (`SimObject.ext`) so a checkpoint keeps it; absent everywhere in a Zero Hour world. */
export const CRUSHER_LEVEL_EXT = 'crusherLevel';

/** EA `getCrusherLevel()`: the template's `CrusherLevel` (0 when the template has no crush data), or the level the object was given for now (`setCrusherLevelOverride`). */
export const crusherLevelOf = (o: SimObject): number => objectExt<number>(o, CRUSHER_LEVEL_EXT) ?? o.template.crush?.crusherLevel ?? 0;

/** 2050 only: gives the object a crusher level in place of its template's (`null` takes it away again). */
export function setCrusherLevelOverride(o: SimObject, level: number | null): void {
  setObjectExt(o, CRUSHER_LEVEL_EXT, level === null ? undefined : level);
}

/**
 * EA `Object::canCrushOrSquish(victim, TEST_CRUSH_OR_SQUISH)`: the crusher's own view of the victim decides (allies never), the crusher needs a level
 * above 0, and the victim is either squishable (it has a `squish` module) or of a lower crushable level than the crusher's level. Used by the
 * locomotion, which drives through such enemies instead of waiting for them, and by the pathfinder's unit checks (`path/astar.ts`).
 */
export function canCrushOrSquish(world: World, crusher: SimObject, victim: SimObject): boolean {
  const level = crusherLevelOf(crusher);
  if (level <= 0 || world.relationship(crusher.owner, victim.owner) === 'allies') return false;
  if (hasBit(crusher.disabled, disabledBit('unmanned'))) return false;
  return victim.components.some((c) => c.type === 'squish') || level > (victim.template.crush?.crushableLevel ?? 0);
}

/**
 * EA `geomCollidesWithGeom(crusher, victim shrunk to radius 1)`, in 2D: the distance from the victim's centre to the crusher's footprint is at
 * most 1.0. A box crusher is an oriented rectangle (its yaw), a round one a circle.
 */
export function bodyTouches(crusher: SimObject, victim: SimObject): boolean {
  const dx = victim.pos.x - crusher.pos.x;
  const dy = victim.pos.y - crusher.pos.y;
  const g: Geometry = crusher.geometry;
  if (g.shape === 'box') {
    const c = cos(-crusher.yaw);
    const s = sin(-crusher.yaw);
    const lx = dx * c - dy * s;
    const ly = dx * s + dy * c;
    const ex = Math.max(Math.abs(lx) - g.majorRadius, 0);
    const ey = Math.max(Math.abs(ly) - g.minorRadius, 0);
    return ex * ex + ey * ey <= 1;
  }
  const r = g.majorRadius + 1;
  return dx * dx + dy * dy <= r * r;
}

class Squish implements Component {
  readonly type = 'squish';
  constructor(readonly key: string, private readonly obj: SimObject) {}

  /** The collide pass calls this on the victim's side with the overlapping object as `other`. */
  onCollide(ctx: Ctx, other: SimObject): void {
    const self = this.obj;
    const world = ctx.world;
    if (hasStatus(self.status, 'dying') || hasStatus(self.status, 'destroyed')) return;
    // S1: the crusher's view of the victim counts (a reversal of the usual situation); allies never squish each other
    if (crusherLevelOf(other) <= 0 || world.relationship(other.owner, self.owner) === 'allies') return;
    // an unmanned vehicle (its crew booted out by a sniper) cannot crush troops
    if (hasBit(other.disabled, disabledBit('unmanned'))) return;
    const physics = other.slots.physics;
    if (physics === undefined) return;
    // S2: the bodies really touch
    if (!bodyTouches(other, self)) return;
    // S3: only when the crusher is moving toward the victim
    const toX = self.pos.x - other.pos.x;
    const toY = self.pos.y - other.pos.y;
    if (!(toX * physics.velocity.x + toY * physics.velocity.y > 0)) return;
    // S4: crush damage that always kills
    world.damage(self.id, makeDamageInfo({ source: other.id, sourcePlayer: other.owner, damageType: 'crush', deathType: 'crushed', amount: HUGE_DAMAGE_AMOUNT }));
  }

  writeHash(_h: HashWriter): void {}
}

export const squishFactory: ComponentFactory = {
  type: 'squish',
  phase: 'normal',
  status: 'ported',
  create(obj, _config, ctx): Component {
    return new Squish(moduleKey(obj, ctx, 'squish'), obj);
  },
};

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Squish);
