// Owner: WP-C (Milestone 6b). `spawn` in its continuous mode (EA `SpawnBehavior`, SpawnBehavior.cpp:62-1060): the module keeps `spawnNumber` slaves alive, makes the first ones at once
// (`InitialBurst`), makes a replacement `SpawnReplaceDelay` after each dies, may take back orphans of its template (`CanReclaimOrphans`), may let new ones bud out of the existing ones
// (`ExitByBudding`), may be a nexus whose health is the sum of its slaves' (`AggregateHealth`), and kills them with it (`SpawnedRequireSpawner`). Every slave is told who its master is
// (`Slaved.onEnslave`). Spec: docs/components/spawn.md.
//
// THE M8 HOOK. EA's `SpawnBehavior` has no upgrade hook; the Drone Operator (docs/units/drone-operator.md) needs "+2 drones per operator" from an upgrade. The module reads an optional
// config field `spawnCountUpgrades: [{ upgrade, add }]` (absent = none, which is every stock Zero Hour object, so it is inert on stock data): `capacity()` is `spawnNumber` plus the `add` of
// every listed upgrade the object or its player owns, re-read every spawn tick; when it grows the module queues the extra slaves for the next spawn tick. A drone's
// `SpawnReplaceDelay` (`spawnReplaceDelayMs`) is the "rapid fabrication" knob. The descriptor field itself is added to the `spawn` descriptor by the importer's v4 mapper (WP-D) or by M8.
//
// Deviations: a slave dying is noticed when its `Slaved.onDie` runs (precise) or at the next spawn tick (any other slave); `ExitByBudding` places the newcomer at the nearest existing slave
// (or the master) instead of EA's exit-module budding; the slaves' selection sharing is client-side; `SlavesHaveFreeWill` has no sim effect beyond the slave's own AI.

import type { SpawnConfig } from '@threat-command/packs/sim';
import { SLEEP_FOREVER } from '../contracts';
import type { Component, Ctx, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { bodyOf, experienceOf } from '../combat/slots';
import { hasStatus } from '../core/status';
import { findPositionAround } from '../spatial/findPosition';
import { persistClasses } from '../persist/registry';
import { playerFactor } from '../player/factors';

/** EA `SPAWN_UPDATE_RATE`: ticks between spawn attempts. */
export const SPAWN_UPDATE_RATE = 15;
/** EA `SPAWN_DELAY_MIN_FRAMES`. */
const SPAWN_DELAY_MIN = 16;

export interface SpawnCountUpgrade { upgrade: string; add: number }
/** The config after `convertUnits` plus the optional M8 field. */
export type ContinuousSpawnConfig = Omit<SpawnConfig, 'spawnReplaceDelayMs'> & { spawnReplaceDelayTicks: number; spawnCountUpgrades?: readonly SpawnCountUpgrade[] };

const dead = (o: SimObject): boolean => hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');

/** The continuous `spawn` module of an object, or undefined (a one-shot or none). */
export function spawnOf(o: SimObject | undefined): ContinuousSpawn | undefined {
  return o?.components.find((c): c is ContinuousSpawn => c instanceof ContinuousSpawn);
}

export class ContinuousSpawn implements Component {
  readonly type = 'spawn';
  private ids: ObjectId[] = [];
  /** Ticks a replacement may be made after (EA `m_replacementTimes`: made when the current tick is greater). */
  private replacements: number[] = [];
  private nextTemplate = 0;
  private burstInited = false;
  private initialBurstCountdown: number;
  private active = true;
  private spawnCount = 0;
  private everSpawned = false;
  /** Slots filled or pending: `spawnNumber` at the start, raised to `capacity()` when an upgrade adds drones. */
  private committed: number;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: ContinuousSpawnConfig, private readonly world: World) {
    this.initialBurstCountdown = cfg.initialBurst;
    this.committed = cfg.spawnNumber;
  }

  /** `spawnNumber` plus the upgrades' additions that the object or its player owns now (the M8 hook; equals `spawnNumber` on every stock object). */
  capacity(): number {
    let n = this.cfg.spawnNumber;
    const owned = this.world.players[this.obj.owner]?.upgrades;
    for (const u of this.cfg.spawnCountUpgrades ?? []) if (this.obj.upgrades.has(u.upgrade) || owned?.has(u.upgrade) === true) n += u.add;
    return n;
  }

  /** The live slaves, in the order they were made. */
  slaves(): readonly ObjectId[] {
    return this.ids;
  }

  private mayTry(): boolean {
    const o = this.obj;
    return this.active && !hasStatus(o.status, 'underConstruction') && !hasStatus(o.status, 'sold') && o.owner !== 0; // EA `shouldTryToSpawn`
  }

  update(ctx: UpdateContext): Sleep {
    const { world } = ctx;
    this.prune();
    if (this.cfg.aggregateHealth) this.computeAggregate();
    if (!this.burstInited) {
      this.burstInited = true;
      const runtimeProduced = this.obj.producer !== null; // "produced by a production module, rather than a script or worldbuilder"
      for (let i = 0; i < this.cfg.spawnNumber; i++) {
        // EA pushes `runtimeProduced` (0 or 1) for a burst and the list index otherwise: a spawn is made once the tick is greater than its entry
        this.replacements.push(this.cfg.initialBurst > 0 ? (runtimeProduced ? 1 : 0) : i);
      }
    }
    // the M8 hook: more slots than before
    const cap = this.capacity();
    while (this.committed < cap) {
      this.replacements.push(world.tick);
      this.committed++;
    }
    if (this.mayTry()) {
      const keep: number[] = [];
      for (const t of this.replacements) {
        if (world.tick > t && this.createSpawn(ctx)) continue;
        keep.push(t);
      }
      this.replacements = keep;
    }
    return this.cfg.aggregateHealth ? 1 : SPAWN_UPDATE_RATE;
  }

  /** EA `createSpawn` (:604). False when no door is free. */
  private createSpawn(ctx: UpdateContext): boolean {
    const { world, obj, cfg } = this;
    const exit = obj.slots.exit;
    const door = exit === undefined ? 0 : exit.reserveDoor(world.content.template(cfg.spawnTemplates[0] ?? '') ?? obj.template);
    if (door === null) return false;
    let spawn: SimObject | undefined;
    let reclaimed = false;
    if (cfg.canReclaimOrphans) {
      spawn = this.reclaimOrphan();
      reclaimed = spawn !== undefined;
    }
    if (spawn === undefined) {
      const id = cfg.spawnTemplates[this.nextTemplate % Math.max(1, cfg.spawnTemplates.length)];
      this.nextTemplate++;
      if (id === undefined || world.content.template(id) === undefined) return true; // a template the content lacks is skipped, not retried for ever
      spawn = world.create(id, obj.owner, { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z }, obj.yaw);
    }
    spawn.producer = obj.id;
    // "If they have a SlavedUpdate, then I have to tell them who their daddy is from now on."
    spawn.slots.slaved?.onEnslave(obj);
    this.ids.push(spawn.id);
    if (!reclaimed) {
      if (cfg.exitByBudding) {
        this.bud(spawn);
        world.buildComplete(spawn);
      } else if (exit !== undefined) {
        exit.exitObject(spawn, door);
        world.buildComplete(spawn);
      } else {
        const reach = Math.max(obj.geometry.majorRadius, obj.geometry.minorRadius);
        const at = findPositionAround(world, obj.pos, { minRadius: reach, maxRadius: reach + 25 });
        if (at !== null) {
          spawn.pos.x = at.x;
          spawn.pos.y = at.y;
          spawn.pos.z = at.z;
          world.services.partition.update(spawn);
        }
        world.buildComplete(spawn);
      }
    }
    if (this.initialBurstCountdown > 0) this.initialBurstCountdown--;
    this.spawnCount++;
    this.everSpawned = true;
    void ctx;
    return true;
  }

  /** "Budding": the newcomer appears at the slave nearest the master, or at the master itself. */
  private bud(spawn: SimObject): void {
    let host: SimObject | undefined;
    let best = Infinity;
    for (const id of this.ids) {
      const s = this.world.get(id);
      if (s === undefined || s === spawn || dead(s)) continue;
      const d = (s.pos.x - this.obj.pos.x) * (s.pos.x - this.obj.pos.x) + (s.pos.y - this.obj.pos.y) * (s.pos.y - this.obj.pos.y);
      if (d < best) {
        best = d;
        host = s;
      }
    }
    const at = host ?? this.obj;
    spawn.pos.x = at.pos.x;
    spawn.pos.y = at.pos.y;
    spawn.pos.z = at.pos.z;
    this.world.services.partition.update(spawn);
  }

  /** EA `reclaimOrphanSpawn` (:571): the nearest object of the owner with one of our templates and no producer. */
  private reclaimOrphan(): SimObject | undefined {
    const { world, obj, cfg } = this;
    let best: SimObject | undefined;
    let bestD = 99999999.9;
    for (const o of world.objects()) {
      if (o.owner !== obj.owner || o.producer !== null || dead(o) || !cfg.spawnTemplates.includes(o.template.id)) continue;
      const d = (o.pos.x - obj.pos.x) * (o.pos.x - obj.pos.x) + (o.pos.y - obj.pos.y) * (o.pos.y - obj.pos.y);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  /** Forgets slaves that are gone and queues their replacements (a slave that told us itself is already forgotten). */
  private prune(): void {
    for (const id of [...this.ids]) {
      const s = this.world.get(id);
      if (s === undefined || dead(s)) this.onSpawnDeath(id);
    }
  }

  /** EA `onSpawnDeath` (:754): a replacement is due `SpawnReplaceDelay` after now. */
  onSpawnDeath(deadId: ObjectId): void {
    const i = this.ids.indexOf(deadId);
    if (i < 0) return;
    this.ids.splice(i, 1);
    // 2050 trait cards: the owner's `drone.replace` factor shortens (below 1) or lengthens the wait; 1 for every player whose upgrades name none (and in every Zero Hour pack)
    const factor = playerFactor(this.world, this.obj.owner, 'drone.replace');
    const delay = factor === 1 ? this.cfg.spawnReplaceDelayTicks : Math.max(1, Math.round(this.cfg.spawnReplaceDelayTicks * factor));
    this.replacements.push(this.world.tick + delay);
    this.spawnCount--;
    this.world.wake(this.obj, this);
    if (this.spawnCount === 0 && this.cfg.aggregateHealth && this.everSpawned) {
      // "I'm dead without my spawn"
      this.world.destroy(this.obj.id);
    }
  }

  /** EA `computeAggregateStates` (:863): the nexus's health is its slaves' summed health over a full house; veterancy is shared up. */
  private computeAggregate(): void {
    const body = bodyOf(this.obj);
    if (body === undefined) return;
    let health = 0;
    let max = 0;
    let n = 0;
    for (const id of this.ids) {
      const s = this.world.get(id);
      const b = s === undefined ? undefined : bodyOf(s);
      if (s === undefined || b === undefined || dead(s)) continue;
      health += b.health;
      max += b.maxHealth;
      n++;
    }
    if (n > 0) {
      const perfect = (max / n) * this.cfg.spawnNumber;
      body.changeHealth((health / perfect) * body.maxHealth - body.health);
    } else {
      body.changeHealth(-body.health);
    }
  }

  /** EA `onDie` (:142): the slaves are told, and killed when they cannot live without their master. */
  onDie(_ctx: Ctx): void {
    for (const id of [...this.ids]) {
      const s = this.world.get(id);
      if (s === undefined) continue;
      s.producer = null; // "our spawner has died, we must invalidate the ID now in the spawned object"
      const slaved = s.slots.slaved as { onSlaverDie?: () => void } | undefined;
      slaved?.onSlaverDie?.();
      if (this.cfg.spawnedRequireSpawner && !dead(s)) bodyOf(s)?.kill(null);
    }
    this.active = false;
  }

  /** EA `onDamage` goes to the slaves' prone reaction (GLA); the experience of a nexus is shared up by `computeAggregate` in EA, here only on a rank-up. */
  onVeterancy(): void {
    const level = experienceOf(this.obj)?.level;
    if (level === undefined || !this.cfg.aggregateHealth) return;
    for (const id of this.ids) {
      const x = this.world.get(id) === undefined ? undefined : experienceOf(this.world.get(id) as SimObject);
      if (x !== undefined && x.level !== level) x.setLevel(level);
    }
  }

  writeHash(h: HashWriter): void {
    h.bool(this.active);
    h.bool(this.burstInited);
    h.bool(this.everSpawned);
    h.i32(this.initialBurstCountdown);
    h.i32(this.spawnCount);
    h.u32(this.nextTemplate);
    h.u32(this.committed);
    h.u32(this.ids.length);
    for (const id of this.ids) h.u32(id);
    h.u32(this.replacements.length);
    for (const t of this.replacements) h.i32(t);
  }
}

void SLEEP_FOREVER;

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(ContinuousSpawn);
