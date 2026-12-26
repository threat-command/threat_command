// Owner: WP-A. Holes and rebuild (GLA milestone): a dying GLA structure leaves a hole (`holeCreated`, `World.transferName`, `combat.transferAttackers`, booby traps move to the site); after
// `WorkerRespawnDelay` the hole spawns a worker that reconstructs the building (`rebuildStarted`, `reconstructing`, `masked`) until `rebuilt`.
// Engine types: `death.rebuildHole`, `rebuildHole`. EA: RebuildHoleExposeDie.cpp:84-160, RebuildHoleBehavior.cpp:120-362 and the RECONSTRUCTING branch of `Object::onDie` (Object.cpp:4637).
// Spec: docs/components/rebuild-hole.md. Plan: docs/plans/milestone-gla.md sections 3.2, 5.3.
//
//   death.rebuildHole  on the structure. When a player-owned structure that is not under construction dies it makes `holeName` at its place, with its heading and its geometry (the hole keeps
//                      the room the rebuild needs), gives it the structure's script name, sets its health to `holeMaxHealth`, starts the hole's rebuild process with the structure's template, and
//                      hands every attacker of the structure to the hole. A structure that is a RECONSTRUCTING site (the hole's worker was building it) makes no hole; it tells the hole it
//                      was lost (the wait starts again) and gives its attackers back to the hole.
//   rebuildHole        on the hole. `WorkerRespawnDelay` after the process starts, and after every loss of the worker or of the site, it makes `WorkerObjectName` (unselectable), who `construct`s the
//                      template with `isRebuild` (free, status `reconstructing`, producer = the hole) or resumes the site that is there. While a site stands the hole is `masked`: nobody selects
//                      or targets it. The hole heals `HoleHealthRegen%PerSecond` of its maximum a second. When the site completes the hole's name passes to it and the hole and the worker go.

import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { isDieApplicable } from '../combat/death/common';
import type { DieMuxConfig } from '../combat/death/common';
import { moduleKey } from '../combat/slots';
import { hasStatus, setStatus } from '../core/status';
import { findPositionAround } from '../spatial/findPosition';
import { boundingCircleRadius } from '../spatial/geometry';
import { persistClasses } from '../persist/registry';

/** `DeathRebuildHoleConfig` after `convertUnits` (nothing in it carries a unit suffix). `transferAttackers` is EA's own default-true key; the importer does not map it. */
interface DeathRebuildHoleRuntime extends DieMuxConfig {
  holeName: string;
  holeMaxHealth: number;
  transferAttackers?: boolean;
}

/** `RebuildHoleConfig` after `convertUnits`: `workerRespawnDelayMs` is `workerRespawnDelayTicks`; the regen percent is the INI's as written (0.5 = 0.5 %, the `PerSecond` suffix is not a unit key). */
interface RebuildHoleRuntime {
  workerObjectName: string;
  workerRespawnDelayTicks: number;
  holeHealthRegenPercentPerSecond: number;
}

const isGone = (world: World, id: ObjectId): boolean => {
  const o = world.get(id);
  return o === undefined || hasStatus(o.status, 'destroyed');
};

/** What a hole offers its structure and the tests. */
export interface RebuildHoleModule {
  /** EA `startRebuildProcess(rebuild, spawnerID)`: remember what to build, drop the worker, and start the respawn wait. */
  startRebuildProcess(template: string, spawner: ObjectId): void;
  readonly workerId: ObjectId;
  readonly reconstructingId: ObjectId;
  /** Ticks left of the respawn wait (0 = not waiting). */
  readonly waitTicks: number;
  readonly rebuildTemplate: string | null;
}

/** The `rebuildHole` module of an object, or undefined. */
export function rebuildHoleOf(o: SimObject | undefined): (Component & RebuildHoleModule) | undefined {
  if (o === undefined) return undefined;
  for (const c of o.components) if (c.type === 'rebuildHole') return c as Component & RebuildHoleModule;
  return undefined;
}

/**
 * The hole whose worker is building `site`. EA finds it through `getProducerID()` (the hole sets itself as the site's producer); the dozer here re-asserts itself as the producer of what it
 * builds on every work tick, so the producer is only the first guess and the hole's own record of its site (`reconstructingId`) decides.
 */
export function holeOfSite(world: World, site: SimObject): SimObject | undefined {
  const guess = site.producer === null ? undefined : world.get(site.producer);
  if (rebuildHoleOf(guess)?.reconstructingId === site.id) return guess;
  for (const o of world.objects()) if (!hasStatus(o.status, 'destroyed') && rebuildHoleOf(o)?.reconstructingId === site.id) return o;
  return undefined;
}

/**
 * EA `RebuildHoleBehavior::transferBombs`: every sticky bomb (a `mine`-kind object) whose target is the hole is retargeted at the site (`StickyBomb.targetObject` / `setTargetObject`, WP-C;
 * `tests/rebuild/boobyTrapTransfer.test.ts`). A bomb component without the pair is left alone.
 */
export function transferBoobyTraps(world: World, hole: SimObject, site: SimObject): number {
  let moved = 0;
  for (const o of world.objects()) {
    if (!o.template.kinds.includes('mine') || hasStatus(o.status, 'destroyed')) continue;
    for (const c of o.components) {
      const bomb = c as unknown as { targetObject?(): ObjectId; setTargetObject?(site: SimObject): void };
      if (typeof bomb.targetObject === 'function' && typeof bomb.setTargetObject === 'function' && bomb.targetObject() === hole.id) {
        bomb.setTargetObject(site);
        moved++;
      }
    }
  }
  return moved;
}

class RebuildHole implements Component, RebuildHoleModule {
  readonly type = 'rebuildHole';
  workerId: ObjectId = 0;
  reconstructingId: ObjectId = 0;
  waitTicks = 0;
  rebuildTemplate: string | null = null;
  private spawnerId: ObjectId = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: RebuildHoleRuntime, private readonly world: World) {}

  /** EA `newWorkerRespawnProcess(existingWorker)`: the worker goes, the wait starts, and the hole is "here again" (unmasked). */
  private newWorkerRespawnProcess(existing: SimObject | undefined): void {
    if (existing !== undefined) this.world.destroy(existing.id);
    this.workerId = 0;
    this.waitTicks = this.cfg.workerRespawnDelayTicks;
    setStatus(this.obj.status, 'masked', false);
  }

  startRebuildProcess(template: string, spawner: ObjectId): void {
    this.rebuildTemplate = template;
    this.spawnerId = spawner;
    this.newWorkerRespawnProcess(this.workerId === 0 ? undefined : this.world.get(this.workerId)); // "Kill the worker if we have one"
    this.world.wake(this.obj, this);
  }

  update(ctx: UpdateContext): Sleep {
    const { world, obj, cfg } = this;
    if (hasStatus(obj.status, 'dying') || hasStatus(obj.status, 'destroyed')) return SLEEP_FOREVER;

    let worker: SimObject | undefined;
    if (this.workerId !== 0) {
      worker = isGone(world, this.workerId) ? undefined : world.get(this.workerId);
      if (worker === undefined) this.newWorkerRespawnProcess(undefined); // the worker is no longer there: the wait starts again
    }
    let reconstructing: SimObject | undefined;
    if (this.reconstructingId !== 0) {
      reconstructing = isGone(world, this.reconstructingId) ? undefined : world.get(this.reconstructingId);
      if (reconstructing === undefined) {
        // the site is gone: the worker goes, the wait starts again
        this.newWorkerRespawnProcess(worker);
        worker = undefined;
        this.reconstructingId = 0;
      }
    }

    // time to make a worker?
    if (worker === undefined && this.waitTicks > 0 && --this.waitTicks === 0) reconstructing = this.spawnWorker(reconstructing);

    // holes heal when they sit around: (percent / 30 ticks) of the maximum, as float32
    const body = obj.slots.body;
    if (body !== undefined && body.health < body.maxHealth) {
      body.heal(Math.fround(Math.fround(Math.fround(cfg.holeHealthRegenPercentPerSecond / 100) / 30) * body.maxHealth), obj.id);
    }

    // the site is done: the name passes on, the worker and the hole go
    if (reconstructing !== undefined && !hasStatus(reconstructing.status, 'underConstruction')) {
      world.transferName(obj, reconstructing);
      const w = this.workerId === 0 ? undefined : world.get(this.workerId);
      if (w !== undefined) world.destroy(w.id);
      this.workerId = 0;
      world.emit({ type: 'rebuilt', structure: reconstructing.id, template: reconstructing.template.id, owner: reconstructing.owner });
      world.destroy(obj.id);
      return SLEEP_FOREVER;
    }
    void ctx;
    return 1;
  }

  /** EA `update`'s worker block (RebuildHoleBehavior.cpp:228-304). Returns the site the worker builds or resumes. */
  private spawnWorker(site: SimObject | undefined): SimObject | undefined {
    const { world, obj, cfg } = this;
    if (world.content.template(cfg.workerObjectName) === undefined) return site;
    // EA puts the worker on the hole's own position. The pathfinder here cannot walk a unit out of a structure footprint (the hole and the site share one), so the worker appears at the nearest
    // free spot beside the hole instead (the same fallback `spawn` uses for a producer with no exit).
    const reach = boundingCircleRadius(obj.geometry);
    const beside = findPositionAround(world, obj.pos, { minRadius: reach, maxRadius: reach + 30 }) ?? obj.pos;
    const worker = world.create(cfg.workerObjectName, obj.owner, { x: beside.x, y: beside.y, z: beside.z }, 0);
    world.buildComplete(worker);
    this.workerId = worker.id;
    const dozer = worker.slots.dozer;
    if (dozer === undefined || this.rebuildTemplate === null) return site;
    let target = site;
    if (target === undefined) {
      const made = dozer.construct(this.rebuildTemplate, { x: obj.pos.x, y: obj.pos.y }, obj.yaw, true);
      if (!made.ok) return site;
      target = world.get(made.structure);
    } else {
      dozer.resume(target.id);
    }
    if (target === undefined) return site;
    // "Just like the building transfers attackers to the hole when it creates us, we need to transfer attackers to our replacement building before we mask ourselves"
    world.services.combat.transferAttackers(obj.id, target.id);
    this.reconstructingId = target.id;
    // "Hacking the building to set the hole as the producer... so if the site dies, we can transfer the attack back to the hole"
    target.producer = obj.id;
    setStatus(worker.status, 'unselectable'); // the player may not select or order the worker
    setStatus(obj.status, 'masked'); // nor select or target the hole: the focus is the site
    transferBoobyTraps(world, obj, target);
    world.emit({ type: 'rebuildStarted', hole: obj.id, worker: worker.id, template: target.template.id });
    return target;
  }

  /** EA `onDie`: the generated worker goes, then the hole itself. */
  onDie(ctx: Ctx, _info: DeathInfo): void {
    if (this.workerId !== 0) {
      const w = ctx.world.get(this.workerId);
      if (w !== undefined) ctx.world.destroy(w.id);
      this.workerId = 0;
    }
    ctx.world.destroy(ctx.self.id);
  }

  writeHash(h: HashWriter): void {
    h.u32(this.workerId);
    h.u32(this.reconstructingId);
    h.u32(this.spawnerId);
    h.u32(this.waitTicks);
    h.str(this.rebuildTemplate ?? '');
  }
}

const rebuildHoleFactory: ComponentFactory = {
  type: 'rebuildHole',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const c = (config ?? {}) as Partial<RebuildHoleRuntime>;
    return new RebuildHole(moduleKey(obj, ctx, 'rebuildHole'), obj, {
      workerObjectName: c.workerObjectName ?? '',
      workerRespawnDelayTicks: c.workerRespawnDelayTicks ?? 0,
      holeHealthRegenPercentPerSecond: c.holeHealthRegenPercentPerSecond ?? 0,
    }, ctx.world);
  },
};

/** The die half: makes the hole, or (on a RECONSTRUCTING site) gives the site back to the hole. */
class DeathRebuildHole implements Component {
  readonly type = 'death.rebuildHole';
  constructor(readonly key: string, private readonly cfg: DeathRebuildHoleRuntime) {}

  onDie(ctx: Ctx, info: DeathInfo): void {
    const { world, self } = ctx;
    const cfg = this.cfg;
    // `Object::onDie`, whatever the die filter says: a site the hole's worker was building was lost; its attackers return to the hole, and the hole starts waiting for a new worker
    if (hasStatus(self.status, 'reconstructing')) {
      const hole = holeOfSite(world, self);
      const module = rebuildHoleOf(hole);
      if (hole !== undefined && module !== undefined) {
        module.startRebuildProcess(self.template.id, self.id);
        world.services.combat.transferAttackers(self.id, hole.id);
      }
      return;
    }
    if (!isDieApplicable(cfg, self, info.damage)) return;
    // "if we are being constructed from either the first time or from a hole reconstruction we do not spawn a hole"
    if (self.owner === 0 || world.victory.isDefeated(self.owner) || hasStatus(self.status, 'underConstruction')) return;
    if (world.content.template(cfg.holeName) === undefined) return;
    const hole = world.create(cfg.holeName, self.owner, { x: self.pos.x, y: self.pos.y, z: self.pos.z }, self.yaw);
    // "modify the hole extents to be the same as ours because we need to preserve the same amount of space for the rebuilding process"
    hole.geometry = { ...self.geometry };
    world.transferName(self, hole);
    hole.slots.body?.setMaxHealth(cfg.holeMaxHealth, 'sameCurrent');
    world.buildComplete(hole);
    world.emit({ type: 'holeCreated', hole: hole.id, structure: self.template.id, owner: self.owner });
    rebuildHoleOf(hole)?.startRebuildProcess(self.template.id, self.id);
    if (cfg.transferAttackers !== false) world.services.combat.transferAttackers(self.id, hole.id);
  }

  writeHash(_h: HashWriter): void {}
}

const deathRebuildHoleFactory: ComponentFactory = {
  type: 'death.rebuildHole',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const c = (config ?? {}) as Partial<DeathRebuildHoleRuntime>;
    return new DeathRebuildHole(moduleKey(obj, ctx, 'death.rebuildHole'), { ...c, holeName: c.holeName ?? '', holeMaxHealth: c.holeMaxHealth ?? 0 });
  },
};

export const rebuildFactories: readonly ComponentFactory[] = [deathRebuildHoleFactory, rebuildHoleFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(RebuildHole, DeathRebuildHole);
