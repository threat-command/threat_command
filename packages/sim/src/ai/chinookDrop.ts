// Owner: WP-C (Milestone 6b). The Combat Chinook's rappel (EA `ChinookAIUpdate::privateCombatDrop` and `ChinookCombatDropState`, ChinookAIUpdate.cpp:343-675, 1225-1254): the `combatDrop`
// command flies the helicopter to a position (or over a building), holds it there (`held`), and drops its riders that `canRappel` down ropes, `numRopes` at a time, each rope waiting a random
// `PerRopeDelayMin..Max` between riders. A rider reaches the ground at `RappelSpeed`, then goes into the building it was dropped on, if any. The Chinook loses its supply boxes for the job.
// It is not a separate component type: the drop is part of `ai.chinook` (`supply/chinook.ts` builds a `ChinookDrop` when the config has `numRopes`). Spec: docs/components/chinook-drop.md.
// Deviations: the rope drawables are skin (a rope's length and speed are not simulated; `WaitForRopesToDrop` is not in the descriptor); the rope start and drop points are spread
// round the helicopter (the model's `RopeStart` / `RopeEnd` bones are not read); the rider leaves through the container's `remove` (its `exitOne` would land the helicopter first).

import type { AiChinookConfigV4 } from '@threat-command/packs/sim';
import type { AiBehaviour, AiBehaviourEnv, HashWriter, ObjectId, SimObject, Vec2, World } from '../contracts';
import { PI } from '../math/dmath';
import { cos, sin } from '../move/trig';
import { groundHeight, placeObject } from '../ocl/runtime';
import { hasStatus, setStatus } from '../core/status';
import { effectivelyDead, liveObject } from '../specialAbility/busy';
import { CONTINUE, SUCCESS } from './machine';
import { persistClasses, recipe } from '../persist/registry';

/** The config after `convertUnits`: the rope delays are ticks. `rappelSpeed` is units a second (converted here). */
export type ChinookDropConfig = Omit<AiChinookConfigV4, 'perRopeDelayMinMs' | 'perRopeDelayMaxMs'> & { perRopeDelayMinTicks: number; perRopeDelayMaxTicks: number };

/** How close (2D) to the drop point the helicopter must be to start dropping. */
const ARRIVE_DISTANCE = 20;

interface Rope { nextDrop: number; rappellers: ObjectId[]; dx: number; dy: number }

/** EA `MAX_TO_KILL` of `AIRappelState`: a rider dropped into an enemy-held building kills up to two occupants; killing two kills the rider too. */
const MAX_TO_KILL = 2;

/**
 * EA `AIRappelState` (AIStates.cpp:505-650): the rider comes down at `speed` a tick to the ground, or to the roof of the building it was dropped on, and lands. On a building it kills up to
 * two enemies inside (and dies itself when it kills two), else goes in; when the building cannot take it, it is put on the ground beside it and walks off.
 */
function buildRappel(targetId: ObjectId, speedPerTick: number): AiBehaviour {
  return {
    name: 'rappel',
    onEnter(env: AiBehaviourEnv) {
      setStatus(env.obj.status, 'noCollisions', true);
      return CONTINUE;
    },
    update(env: AiBehaviourEnv) {
      const { obj, world } = env;
      let target = liveObject(world, targetId);
      if (target !== undefined && !target.template.kinds.includes('structure')) target = undefined;
      const ground = groundHeight(world, obj.pos.x, obj.pos.y);
      // "if bldg is destroyed, just head for the ground"; a building is landed on at the top of its footprint
      const destZ = target === undefined ? ground : ground + target.geometry.height;
      const z = Math.max(destZ, obj.pos.z - speedPerTick);
      placeObject(world, obj, obj.pos.x, obj.pos.y, z);
      if (z > destZ) return CONTINUE;
      if (target === undefined) obj.layer = 'ground';
      setStatus(obj.status, 'noCollisions', false);
      const contain = target?.slots.contain;
      if (target !== undefined && contain !== undefined) {
        let killed = 0;
        for (const id of [...contain.passengers()]) {
          if (killed >= MAX_TO_KILL) break;
          const occupant = world.get(id);
          if (occupant !== undefined && world.relationship(obj.owner, occupant.owner) === 'enemies') {
            occupant.slots.body?.kill(obj.id);
            killed++;
          }
        }
        if (killed === MAX_TO_KILL) {
          obj.slots.body?.kill(null); // "Killing SELF in combat drop!"
        } else if (contain.canContain(obj)) {
          obj.layer = target.layer;
          contain.add(obj);
        } else {
          // "a full building: place the guy on the ground nearby" and walk him off
          obj.layer = 'ground';
          const a = world.rng.real(PI, 2 * PI);
          const off = Math.min(obj.geometry.majorRadius, target.geometry.majorRadius);
          const sx = target.pos.x + off * cos(a);
          const sy = target.pos.y + off * sin(a);
          placeObject(world, obj, sx, sy, groundHeight(world, sx, sy));
          obj.slots.ai?.moveTo({ x: sx + 20 * cos(a), y: sy + 20 * sin(a) });
        }
      }
      return SUCCESS;
    },
    onExit(env: AiBehaviourEnv) {
      setStatus(env.obj.status, 'noCollisions', false);
    },
    writeHash(h: HashWriter) {
      h.u32(targetId);
    },
  };
}
/** Save/load stage 2: made through a recipe, so a load rebuilds it from its arguments. */
const rappelBehaviour = recipe('ai.rappel', buildRappel);

export class ChinookDrop {
  /** 0 idle, 1 flying to the drop point, 2 dropping. */
  private phase = 0;
  private target: ObjectId = 0;
  private dest: Vec2 = { x: 0, y: 0 };
  private ropes: Rope[] = [];

  constructor(private readonly obj: SimObject, private readonly world: World, private readonly cfg: ChinookDropConfig, private readonly wake: () => void) {}

  /** True from the order to the last rider on the ground. */
  active(): boolean {
    return this.phase !== 0;
  }

  /** EA `privateCombatDrop`: a drop on a building (`targetId`) or at a position. */
  begin(targetId: ObjectId | null, pos: Vec2 | null): boolean {
    const { obj, world } = this;
    const ai = obj.slots.ai;
    const target = targetId === null ? undefined : liveObject(world, targetId);
    const where = target !== undefined ? { x: target.pos.x, y: target.pos.y } : pos;
    if (where === null || ai === undefined) return false;
    this.target = target?.id ?? 0;
    this.dest = { x: where.x, y: where.y };
    this.ropes = [];
    this.phase = 1;
    ai.moveTo(this.dest);
    this.wake();
    return true;
  }

  /** One tick; returns the ticks until it must run again. */
  update(): number {
    const { obj, world, cfg } = this;
    if (this.phase === 0) return 0;
    if (effectivelyDead(obj)) {
      this.finish(true);
      return 0;
    }
    if (this.phase === 1) {
      const dx = this.dest.x - obj.pos.x;
      const dy = this.dest.y - obj.pos.y;
      const high = obj.pos.z - groundHeight(world, obj.pos.x, obj.pos.y) >= cfg.minDropHeight;
      if (Math.sqrt(dx * dx + dy * dy) <= ARRIVE_DISTANCE && high) this.startDropping();
      return 1;
    }
    const now = world.tick;
    // eliminate "done" rappellers: dead, or on the ground
    for (const rope of this.ropes) {
      rope.rappellers = rope.rappellers.filter((id) => {
        const r = world.get(id);
        return r !== undefined && !effectivelyDead(r) && r.pos.z - groundHeight(world, r.pos.x, r.pos.y) > 0.01;
      });
    }
    let inUse = 0;
    for (const rope of this.ropes) {
      if (now >= rope.nextDrop) {
        const rider = this.nextRappeller();
        if (rider !== undefined) {
          obj.slots.contain?.remove(rider, { x: obj.pos.x + rope.dx, y: obj.pos.y + rope.dy });
          rider.layer = 'air';
          placeObject(world, rider, obj.pos.x + rope.dx, obj.pos.y + rope.dy, obj.pos.z);
          rider.slots.ai?.run(rappelBehaviour(this.target, cfg.rappelSpeed / 30), 'ai');
          rope.rappellers.push(rider.id);
          rope.nextDrop = now + this.delay();
        }
      }
      if (rope.rappellers.length > 0) inUse++;
    }
    if (inUse === 0 && this.nextRappeller() === undefined) {
      this.finish(false); // "we're done!"
      return 0;
    }
    return 1;
  }

  private delay(): number {
    const { cfg, world } = this;
    return cfg.perRopeDelayMinTicks === cfg.perRopeDelayMaxTicks ? cfg.perRopeDelayMinTicks : world.rng.int(cfg.perRopeDelayMinTicks, cfg.perRopeDelayMaxTicks);
  }

  /** EA `getPotentialRappeller`: the first rider that can rappel. */
  private nextRappeller(): SimObject | undefined {
    for (const id of this.obj.slots.contain?.passengers() ?? []) {
      const r = this.world.get(id);
      if (r !== undefined && r.template.kinds.includes('canRappel')) return r;
    }
    return undefined;
  }

  /** EA `onEnter` of the drop state: the helicopter is held, loses its supplies, and its ropes get their first delays. */
  private startDropping(): void {
    const { obj, world, cfg } = this;
    this.phase = 2;
    world.setDisabled(obj, 'held', true);
    obj.slots.ai?.stop(); // the helicopter hovers where it is
    while (obj.slots.supplyTruck?.loseOneBox() === true) { /* "A chinook given combat drop duty also loses his supplies." */ }
    this.ropes = [];
    const n = Math.max(1, cfg.numRopes);
    for (let i = 0; i < n; i++) {
      const a = (2 * PI * i) / n;
      // "info.nextDropTime = now + GameLogicRandomValue(min, max) - min"
      this.ropes.push({ nextDrop: world.tick + this.delay() - cfg.perRopeDelayMinTicks, rappellers: [], dx: 8 * cos(a), dy: 8 * sin(a) });
    }
  }

  /** The helicopter died: any riders on ropes let go. */
  onDie(): void {
    if (this.phase !== 0) this.finish(true);
  }

  /** EA `onExit`: the helicopter is free again; if it died, the riders on ropes let go (idle). */
  private finish(died: boolean): void {
    const { obj, world } = this;
    if (hasStatus(obj.status, 'destroyed') === false) world.setDisabled(obj, 'held', false);
    if (died) {
      for (const rope of this.ropes) {
        for (const id of rope.rappellers) world.get(id)?.slots.ai?.stop();
      }
    }
    this.ropes = [];
    this.phase = 0;
  }

  writeHash(h: HashWriter): void {
    if (this.phase === 0) return; // an idle Chinook hashes as before
    h.u8(this.phase);
    h.u32(this.target);
    h.f64(this.dest.x);
    h.f64(this.dest.y);
    h.u32(this.ropes.length);
    for (const r of this.ropes) {
      h.u32(r.nextDrop);
      h.u32(r.rappellers.length);
      for (const id of r.rappellers) h.u32(id);
    }
  }
}

// persist: shell - filled by the factory, so a load's rebuilt object registers its own drop
const drops = new WeakMap<SimObject, ChinookDrop>();

/** The combat-drop logic of a Chinook, or undefined (no `numRopes` in its config). */
export function chinookDropOf(o: SimObject): ChinookDrop | undefined {
  return drops.get(o);
}

/** Called by `ai.chinook`'s factory: builds the drop when the config carries the rope fields. */
export function attachChinookDrop(obj: SimObject, world: World, config: unknown, wake: () => void): ChinookDrop | null {
  const cfg = config as Partial<ChinookDropConfig>;
  if (typeof cfg.numRopes !== 'number' || cfg.numRopes <= 0) return null;
  const drop = new ChinookDrop(obj, world, cfg as ChinookDropConfig, wake);
  drops.set(obj, drop);
  return drop;
}

/** The `combatDrop` command: each named Chinook starts its drop. */
export function registerCombatDrop(world: World): void {
  world.registerCommandHandler('combatDrop', (w, command) => {
    if (command.type !== 'combatDrop') return;
    for (const id of command.objects) {
      const o = w.get(id);
      if (o === undefined) continue;
      const drop = chinookDropOf(o);
      if (drop === undefined) continue;
      drop.begin(command.target ?? null, command.pos === undefined ? null : { x: command.pos.x, y: command.pos.y });
    }
  });
}

export const chinookDropFactories: readonly never[] = [];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(ChinookDrop);
