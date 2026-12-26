// Owner: WP-C. `spawn` (EA `SpawnBehavior`, SpawnBehavior.cpp:62-1060). Two classes with one factory:
//   - `OneShotSpawn` (`OneShot = Yes`, :200-273, 604-751): once the object is complete it makes `spawnNumber` objects, cycling through its template list, each leaving
//     through the object's exit module (a supply center's free harvester). Unchanged since Milestone 5, so every earlier hash holds.
//   - `ContinuousSpawn` (Milestone 6b): keeps `spawnNumber` slaves alive: the initial burst, `SpawnReplaceDelay` after each death, orphan reclaim, exit by budding, aggregate health,
//     `SpawnedRequireSpawner`, and the count the M8 Drone Operator needs to change by upgrade (`spawnCountUpgrades`, below).
// Spec: docs/components/spawn.md.

import type { SpawnConfig } from '@threat-command/packs/sim';
import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, HashWriter, ObjectId, SimObject, Sleep, UpdateContext } from '../contracts';
import { moduleKey } from '../combat/slots';
import { hasStatus } from '../core/status';
import { findPositionAround } from '../spatial/findPosition';
import { ContinuousSpawn } from './spawnSlaves';
import type { ContinuousSpawnConfig } from './spawnSlaves';
import { persistClasses } from '../persist/registry';

/** EA `SPAWN_UPDATE_RATE`: ticks between spawn attempts (LOGICFRAMES_PER_SECOND / 2). */
export const SPAWN_UPDATE_RATE = 15;

class OneShotSpawn implements Component {
  readonly type = 'spawn';
  private armed = false;
  private remaining: number;
  private nextTemplate = 0;
  private readonly ids: ObjectId[] = [];

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: SpawnConfig) {
    this.remaining = cfg.oneShot ? cfg.spawnNumber : 0;
  }

  /** The object was completed: from now on the spawner tries every `SPAWN_UPDATE_RATE` ticks until its batch is out. */
  onBuildComplete(ctx: Ctx): void {
    if (!this.cfg.oneShot || this.cfg.spawnTemplates.length === 0) return;
    this.armed = true;
    ctx.world.wake(this.obj, this);
  }

  /** EA `shouldTryToSpawn`: not under construction, not being sold, not neutral. */
  private mayTry(): boolean {
    return !hasStatus(this.obj.status, 'underConstruction') && !hasStatus(this.obj.status, 'sold') && this.obj.owner !== 0;
  }

  update(ctx: UpdateContext): Sleep {
    if (!this.armed || this.remaining <= 0) return SLEEP_FOREVER;
    if (this.mayTry()) {
      while (this.remaining > 0 && this.createSpawn(ctx)) this.remaining--;
    }
    return this.remaining > 0 ? SPAWN_UPDATE_RATE : SLEEP_FOREVER;
  }

  /** EA `createSpawn`: reserve a door, make the object, let the exit module place it. False when there is no free door. */
  private createSpawn(ctx: UpdateContext): boolean {
    const { world } = ctx;
    const id = this.cfg.spawnTemplates[this.nextTemplate % this.cfg.spawnTemplates.length] as string;
    const template = world.content.template(id);
    if (template === undefined) {
      this.nextTemplate++;
      return true; // a template the content lacks is skipped, not retried forever
    }
    const exit = this.obj.slots.exit;
    const door = exit === undefined ? 0 : exit.reserveDoor(template);
    if (door === null) return false;
    const spawn = world.create(id, this.obj.owner, { x: this.obj.pos.x, y: this.obj.pos.y, z: this.obj.pos.z }, this.obj.yaw);
    spawn.producer = this.obj.id;
    this.nextTemplate++;
    this.ids.push(spawn.id);
    if (exit !== undefined) {
      exit.exitObject(spawn, door);
      world.buildComplete(spawn);
    } else {
      // No exit module to place it (a hand-built ruleset): beside the spawner, and a harvester goes to work at once.
      const reach = Math.max(this.obj.geometry.majorRadius, this.obj.geometry.minorRadius);
      const at = findPositionAround(world, this.obj.pos, { minRadius: reach, maxRadius: reach + 20 });
      if (at !== null) {
        spawn.pos.x = at.x;
        spawn.pos.y = at.y;
        spawn.pos.z = at.z;
        world.services.partition.update(spawn);
      }
      world.buildComplete(spawn);
      spawn.slots.supplyTruck?.startGathering();
    }
    return true;
  }

  /** EA `onDie`: the spawned objects forget their producer; with `spawnedRequireSpawner` they die with it. */
  onDie(ctx: Ctx): void {
    for (const id of this.ids) {
      const s = ctx.world.get(id);
      if (s === undefined) continue;
      s.producer = null;
      if (this.cfg.spawnedRequireSpawner && !hasStatus(s.status, 'dying') && !hasStatus(s.status, 'destroyed')) s.slots.body?.kill();
    }
  }

  writeHash(h: HashWriter): void {
    h.bool(this.armed);
    h.i32(this.remaining);
    h.u32(this.nextTemplate);
    h.u32(this.ids.length);
    for (const id of this.ids) h.u32(id);
  }
}

export const spawnFactory: ComponentFactory = {
  type: 'spawn',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as SpawnConfig;
    if (cfg.oneShot) return new OneShotSpawn(moduleKey(obj, ctx, 'spawn'), obj, cfg);
    return new ContinuousSpawn(moduleKey(obj, ctx, 'spawn'), obj, config as ContinuousSpawnConfig, ctx.world);
  },
};

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(OneShotSpawn);
