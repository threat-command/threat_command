// Owner: WP-C (Milestone 6b). `projectileStream` (EA `ProjectileStreamUpdate`, ProjectileStreamUpdate.cpp:47-207): the Dragon tank's flame, the Inferno cannon's burst. A weapon with a
// `ProjectileStreamName` (the weapon's native field `projectileStreamName`) makes one stream object per firer and slot; every projectile it fires is added to the stream, which only
// remembers their ids (a circular list of 20, with a hole where the target changed so the drawn line breaks) and draws nothing itself: the client reads `points()`. The stream
// dies when its projectiles are gone and its owner is. Spec: docs/components/projectile-stream.md.

import type { Component, ComponentFactory, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, Vec3, WeaponSlot, World } from '../contracts';
import { hasStatus } from '../core/status';
import { moduleKey } from './slots';
import { persistClasses } from '../persist/registry';

/** EA `MAX_PROJECTILE_STREAM`. */
export const MAX_PROJECTILE_STREAM = 20;

const alive = (world: World, id: ObjectId): SimObject | undefined => {
  const o = id === 0 ? undefined : world.get(id);
  return o === undefined || hasStatus(o.status, 'destroyed') ? undefined : o;
};

export class ProjectileStream implements Component {
  readonly type = 'projectileStream';
  /** Oldest first; 0 is a hole (the stream broke there). */
  private ids: ObjectId[] = [];
  private owner: ObjectId = 0;
  private targetObject: ObjectId = 0;
  private targetPos: Vec3 | null = null;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly world: World) {}

  /** EA `addProjectile`. */
  addProjectile(sourceId: ObjectId, newId: ObjectId, victimId: ObjectId | null, victimPos: Vec3 | null): void {
    if (this.owner === 0) this.owner = sourceId; // "Don't cross the streams!"
    if (victimId !== null && victimId !== 0) {
      if (victimId !== this.targetObject) {
        this.ids.push(0); // "Changed targets, insert a hole to break the stream"
        this.targetObject = victimId;
      }
      this.targetPos = null;
    } else if (victimPos !== null) {
      const p = this.targetPos;
      if (p === null || p.x !== victimPos.x || p.y !== victimPos.y || p.z !== victimPos.z) {
        this.ids.push(0);
        this.targetPos = { x: victimPos.x, y: victimPos.y, z: victimPos.z };
      }
      this.targetObject = 0;
    }
    this.ids.push(newId);
    while (this.ids.length > MAX_PROJECTILE_STREAM - 1) this.ids.shift(); // the list is a ring of 20 that must not fill
    this.world.wake(this.obj, this);
  }

  update(_ctx: UpdateContext): Sleep {
    // cullFrontOfList: "Chew off the front if they are gone. Don't chew on the middle, as bad ones there are just a break in the chain"
    while (this.ids.length > 0 && alive(this.world, this.ids[0] as ObjectId) === undefined) this.ids.shift();
    // considerDying: "If I have no projectiles to watch, and my master is dead, then yes, I want to die"
    if (this.ids.length === 0 && this.owner !== 0 && alive(this.world, this.owner) === undefined) this.world.destroy(this.obj.id);
    return this.ids.length === 0 ? 15 : 1; // an empty stream only waits to learn that its owner died (a new projectile wakes it)
  }

  /** The points of the line for the client (EA `getAllPoints`): holes are (0, 0, 0); a projectile near its vehicle's roof is lifted to the roof. */
  points(): readonly Vec3[] {
    const owner = alive(this.world, this.owner);
    return this.ids.map((id) => {
      const p = alive(this.world, id);
      if (p === undefined) return { x: 0, y: 0, z: 0 };
      let z = p.pos.z;
      if (owner !== undefined && owner.template.kinds.includes('vehicle')) {
        const dx = owner.pos.x - p.pos.x;
        const dy = owner.pos.y - p.pos.y;
        const top = owner.pos.z + owner.geometry.height + 0.5;
        if (Math.sqrt(dx * dx + dy * dy) <= owner.geometry.majorRadius * 1.5) z = Math.max(z, top);
      }
      return { x: p.pos.x, y: p.pos.y, z };
    });
  }

  length(): number {
    return this.ids.length;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.ids.length);
    for (const id of this.ids) h.u32(id);
    h.u32(this.owner);
    h.u32(this.targetObject);
    h.bool(this.targetPos !== null);
    if (this.targetPos !== null) {
      h.f64(this.targetPos.x);
      h.f64(this.targetPos.y);
      h.f64(this.targetPos.z);
    }
  }
}

/** The stream module of an object, or undefined. */
export function streamOf(o: SimObject): ProjectileStream | undefined {
  return o.components.find((c): c is ProjectileStream => c instanceof ProjectileStream);
}


/**
 * Called by the weapon code after a projectile was launched from a weapon with a stream template: finds the firer's stream for that slot (or makes one at the firer's position) and adds
 * the projectile. The cache is derived (a lookup of an object by id), so it is not hashed; a missing or dead stream is made again.
 */
export function trackProjectileStream(world: World, source: SimObject, slot: WeaponSlot, templateId: string, projectile: SimObject, victimId: ObjectId | null, victimPos: Vec3 | null): void {
  if (world.content.template(templateId) === undefined) return;
  // save/load stage 2: per-world state (`World.persistent`): a load that lost it would make a second stream for the same weapon
  const byKey = world.persistent('combat.projectileStreams', () => new Map<string, ObjectId>());
  const key = `${source.id}:${slot}`;
  let stream = alive(world, byKey.get(key) ?? 0);
  if (stream === undefined) {
    stream = world.create(templateId, source.owner, { x: source.pos.x, y: source.pos.y, z: source.pos.z }, source.yaw);
    world.buildComplete(stream);
    byKey.set(key, stream.id);
  }
  streamOf(stream)?.addProjectile(source.id, projectile.id, victimId, victimPos);
}

export const projectileStreamFactory: ComponentFactory = {
  type: 'projectileStream',
  phase: 'normal',
  status: 'ported',
  create(obj, _config, ctx): Component {
    return new ProjectileStream(moduleKey(obj, ctx, 'projectileStream'), obj, ctx.world);
  },
};

export const projectileStreamFactories: readonly ComponentFactory[] = [projectileStreamFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(ProjectileStream);
