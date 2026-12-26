// The dock base shared by the three dock kinds: EA `DockUpdate` (DockUpdate.cpp), docs/components/dock.md.
//
// A dock owns a queue of approach positions (the `DockWaiting01..N` bones, or a growing list when the dock is dynamic),
// admits one docker at a time (the "active docker"), and gives that docker its three positions: enter (`DockStart`),
// dock (`DockAction`) and exit (`DockEnd`). The bones come from the config's `geometry` (object-local, read from the model
// by the importer); a dock without bones is "dynamic": dockers dock where they stand, and an aircraft docks at the dock's
// own position. An approach position is the bone moved into the world and snapped to a free, reachable spot with
// `findPositionAround` (radius 0 to 100). Ground dockers whose bone lies inside an obstacle (a building footprint) cannot be
// driven there (ground locomotion refuses obstacle cells), so such a position falls back to "where the docker stands" as for a
// dock without bones; aircraft fly in as EA's do.

import type { DockGeometryDef, DockSlot, HashWriter, ObjectId, SimObject, Vec2, Vec3, World } from '../contracts';
import { setCondition } from '../core/status';
import { cellTypeAt } from '../construction/queries';
import { PATH_CELL_OBSTACLE } from '../contracts';
import { cos, sin } from '../move/trig';
import { findPositionAround } from '../spatial/findPosition';
import { persistClasses } from '../persist/registry';

/** `NumberApproachPositions -1`: no fixed queue, positions are added as dockers arrive. */
export const DYNAMIC_APPROACH = -1;

export interface DockConfig {
  numberApproachPositions: number;
  allowsPassthrough: boolean;
  geometry: DockGeometryDef | null;
}

/** What the docker's behaviour needs beyond the contract's `DockSlot`. */
export interface DockSlotImpl extends DockSlot {
  /** `isClearToAdvance(docker, index)`: the docker owns the slot, has reached it, and the slot before it is free. */
  isClearToAdvance(docker: SimObject, index: number): boolean;
  /** EA `isRallyPointAfterDockType`: docks send their docker to a rally point after the exit (none of the three kinds do). */
  readonly rallyPointAfterDock: boolean;
}

const isZero = (v: Vec3 | null): boolean => v === null || (v.x === 0 && v.y === 0 && v.z === 0);

/** The state and rules every dock kind shares. `action` is the kind's own. */
export class DockCore {
  readonly numberApproach: number;
  private owners: ObjectId[] = [];
  private reached: boolean[] = [];
  /** Object-local `DockWaiting` positions (all zero for a dock with no bones). */
  private approach: Vec3[] = [];
  private activeDocker: ObjectId = 0;
  private dockerInside = false;
  private crippled = false;
  private readonly enterBone: Vec3 | null;
  private readonly dockBone: Vec3 | null;
  private readonly exitBone: Vec3 | null;
  private readonly boneCount: number;

  constructor(private readonly obj: SimObject, private readonly world: World, private readonly cfg: DockConfig) {
    this.numberApproach = cfg.numberApproachPositions;
    const g = cfg.geometry;
    this.enterBone = g?.start ?? null;
    this.dockBone = g?.action ?? null;
    this.exitBone = g?.end ?? null;
    const dynamic = cfg.numberApproachPositions === DYNAMIC_APPROACH;
    const bones = dynamic || g === null ? [] : g.waiting.slice(0, cfg.numberApproachPositions);
    this.boneCount = bones.length;
    const size = dynamic ? 0 : cfg.numberApproachPositions;
    for (let i = 0; i < size; i++) {
      this.owners.push(0);
      this.reached.push(false);
      this.approach.push(bones[i] ?? { x: 0, y: 0, z: 0 });
    }
  }

  get docker(): ObjectId {
    return this.activeDocker;
  }

  get passthrough(): boolean {
    return this.cfg.allowsPassthrough;
  }

  /** Object-local to world (`Object::convertBonePosToWorldPos`). */
  private toWorld(local: Vec3): Vec3 {
    const c = cos(this.obj.yaw);
    const s = sin(this.obj.yaw);
    return { x: this.obj.pos.x + local.x * c - local.y * s, y: this.obj.pos.y + local.x * s + local.y * c, z: this.obj.pos.z + local.z };
  }

  isClearToApproach(docker: SimObject): boolean {
    if (this.numberApproach === DYNAMIC_APPROACH) return true;
    for (const o of this.owners) if (o === 0 || o === docker.id) return true;
    return false;
  }

  /** Where `docker` waits for slot `index`: the bone moved into the world, then snapped to a free spot it can reach (DockUpdate.cpp:446). */
  private computeApproach(index: number, docker: SimObject): Vec2 {
    const w = this.toWorld(this.approach[index] as Vec3);
    if (this.boneCount === 0) {
      // a boneless dock leans toward the docker
      const dx = docker.pos.x - this.obj.pos.x;
      const dy = docker.pos.y - this.obj.pos.y;
      const dz = docker.pos.z - this.obj.pos.z;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len > 0) {
        const scale = this.obj.geometry.majorRadius / 2 / len;
        w.x += dx * scale;
        w.y += dy * scale;
        w.z += dz * scale;
      }
    }
    const air = docker.layer === 'air';
    const found = findPositionAround(this.world, w, { minRadius: 0, maxRadius: 100, pathableFrom: docker, startAngle: 'random', ...(air ? { ignore: this.obj.id } : {}) });
    return found !== null ? { x: found.x, y: found.y } : { x: w.x, y: w.y };
  }

  reserveApproach(docker: SimObject): { pos: Vec2; index: number } | null {
    for (let i = 0; i < this.owners.length; i++) {
      if (this.owners[i] === docker.id) return { pos: this.computeApproach(i, docker), index: i };
      if (this.owners[i] === 0) {
        this.owners[i] = docker.id;
        return { pos: this.computeApproach(i, docker), index: i };
      }
    }
    if (this.numberApproach === DYNAMIC_APPROACH) {
      this.owners.push(docker.id);
      this.reached.push(false);
      this.approach.push({ x: 0, y: 0, z: 0 });
      const i = this.owners.length - 1;
      return { pos: this.computeApproach(i, docker), index: i };
    }
    return null;
  }

  advanceApproach(docker: SimObject, index: number): { pos: Vec2; index: number } | null {
    if (index <= 0) return null;
    if (this.owners[index - 1] !== 0) return null;
    const prev = index - 1;
    this.owners[prev] = docker.id;
    this.reached[prev] = false;
    this.owners[index] = 0;
    this.reached[index] = false;
    return { pos: this.computeApproach(prev, docker), index: prev };
  }

  isClearToAdvance(docker: SimObject, index: number): boolean {
    if (index < 0) return false;
    return this.owners[index] === docker.id && this.reached[index] === true && index > 0 && this.owners[index - 1] === 0;
  }

  isClearToEnter(docker: SimObject): boolean {
    return docker.id === this.activeDocker;
  }

  /** A bone position for `docker`, or the docker's own spot when the dock has no usable bone (DockUpdate.cpp:234-312). */
  private place(bone: Vec3 | null, docker: SimObject, airAtDock: boolean): Vec3 {
    const zero: Vec3 = { x: 0, y: 0, z: 0 };
    if (isZero(this.enterBone)) return airAtDock && docker.layer === 'air' ? { x: this.obj.pos.x, y: this.obj.pos.y, z: this.obj.pos.z } : { x: docker.pos.x, y: docker.pos.y, z: docker.pos.z };
    const w = this.toWorld(bone ?? zero);
    // ground dockers cannot be driven into a footprint: dock where they stand
    if (docker.layer !== 'air' && cellTypeAt(this.world, w.x, w.y) === PATH_CELL_OBSTACLE) return { x: docker.pos.x, y: docker.pos.y, z: docker.pos.z };
    return w;
  }

  enterPos(docker: SimObject): Vec3 {
    return this.place(this.enterBone, docker, true);
  }

  dockPos(docker: SimObject): Vec3 {
    return this.place(this.dockBone, docker, false);
  }

  exitPos(docker: SimObject): Vec3 {
    return this.place(this.exitBone, docker, false);
  }

  /** Sets and clears the docking model conditions on the dock and on the docker (`clearAndSetModelCondition...` in DockUpdate.cpp:314-406). */
  private conditions(docker: SimObject, set: readonly string[], clear: readonly string[]): void {
    for (const o of [this.obj, docker]) {
      for (const n of clear) setCondition(o.conditions, n, false);
      for (const n of set) setCondition(o.conditions, n, true);
    }
  }

  onApproachReached(docker: SimObject): void {
    const i = this.owners.indexOf(docker.id);
    if (i >= 0) this.reached[i] = true;
  }

  onEnterReached(docker: SimObject): void {
    this.conditions(docker, ['dockingBeginning', 'docking'], ['dockingEnding']);
    this.dockerInside = true;
    const i = this.owners.indexOf(docker.id);
    if (i >= 0) {
      this.owners[i] = 0;
      this.reached[i] = false;
    }
    this.world.emit({ type: 'docked', docker: docker.id, dock: this.obj.id });
  }

  onDockReached(docker: SimObject): void {
    this.conditions(docker, ['dockingActive'], ['dockingBeginning']);
  }

  onExitReached(docker: SimObject): void {
    this.conditions(docker, ['dockingEnding'], ['dockingActive', 'docking']);
    this.dockerInside = false;
    if (docker.id === this.activeDocker) {
      this.activeDocker = 0;
      this.world.emit({ type: 'undocked', docker: docker.id, dock: this.obj.id });
    }
  }

  cancel(docker: SimObject): void {
    for (let i = 0; i < this.owners.length; i++) {
      if (this.owners[i] === docker.id) {
        this.owners[i] = 0;
        this.reached[i] = false;
      }
    }
    if (this.activeDocker === docker.id) {
      this.activeDocker = 0;
      this.dockerInside = false;
      this.conditions(docker, [], ['dockingEnding', 'dockingBeginning', 'dockingActive', 'docking']);
      this.world.emit({ type: 'undocked', docker: docker.id, dock: this.obj.id });
    }
  }

  /** The kind's hook when the dock is crippled (a docker inside is killed, one still approaching is told to try later). */
  setCrippled(on: boolean): void {
    this.crippled = on;
  }

  /** `DockUpdate::update`: admits the first docker that has reached its approach position, once the dock is free. */
  update(): void {
    if (this.activeDocker === 0 && !this.crippled) {
      for (let i = 0; i < this.reached.length; i++) {
        if (this.reached[i]) {
          this.activeDocker = this.owners[i] as number;
          return;
        }
      }
    }
  }

  writeHash(h: HashWriter): void {
    h.u32(this.owners.length);
    for (let i = 0; i < this.owners.length; i++) {
      h.u32(this.owners[i] as number);
      h.bool(this.reached[i] as boolean);
    }
    h.u32(this.activeDocker);
    h.bool(this.dockerInside);
    h.bool(this.crippled);
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(DockCore);
