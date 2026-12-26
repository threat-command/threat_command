// Owner: WP-A. The Stinger Site's exit (GLA milestone): produced objects appear at the model's `SpawnPoint` bones (positions are in the config) and stay there, held.
// Engine type: `productionExit.spawnPoint`. EA: SpawnPointProductionExitUpdate (SpawnPointProductionExitUpdate.cpp:55-170). Spec: docs/components/spawn-point-exit.md. Plan: docs/plans/milestone-gla.md sections 3.2, 5.14.
//
// The importer reads the `SpawnPoint*` bones of the model (object-local positions, `spawnPoints`); EA reads them from the drawable on first use. A door is free while any spawn point has no occupier;
// `exitObjectViaDoor` puts the newcomer on the FIRST free point (the terrain height there, the point's heading), records it as the occupier, and holds it: "You are stuck here, little man"
// (`DISABLED_HELD`: the Stinger soldier shoots from its post and never walks). An occupier that no longer exists frees its point at the next `reserveDoorForExit` (the site's `spawn` module then
// replaces it after `SpawnReplaceDelay`). Deviation: the bone heading is not in the config, so the soldier takes the site's heading.

import type { Component, ComponentFactory, ExitSlot, HashWriter, ObjectId, SimObject, TemplateDef, Vec2, Vec3, World } from '../contracts';
import { groundHeight } from '../combat/geom';
import { moduleKey } from '../combat/slots';
import { hasStatus } from '../core/status';
import { cos, sin } from '../math/dmath';
import { persistClasses } from '../persist/registry';

interface Point3 { x: number; y: number; z: number }

/** `ProductionExitSpawnPointConfig`. */
interface SpawnPointRuntime {
  spawnPointBoneName: string;
  spawnPoints: readonly Point3[];
}

/** Object-local point to world (rotate by the producer's heading, translate). */
function toWorld(obj: SimObject, p: Point3): Vec3 {
  const c = cos(obj.yaw);
  const s = sin(obj.yaw);
  return { x: obj.pos.x + p.x * c - p.y * s, y: obj.pos.y + p.x * s + p.y * c, z: obj.pos.z + p.z };
}

/** What the tests read of the exit. */
export interface SpawnPointExitView {
  /** The occupier of each spawn point (0 = free). */
  occupiers(): readonly ObjectId[];
}

class SpawnPointExit implements Component, ExitSlot, SpawnPointExitView {
  readonly type = 'productionExit.spawnPoint';
  private readonly occupier: ObjectId[];

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: SpawnPointRuntime, private readonly world: World) {
    this.occupier = cfg.spawnPoints.map(() => 0);
    obj.slots.exit = this;
  }

  occupiers(): readonly ObjectId[] {
    return this.occupier;
  }

  /** EA `revalidateOccupiers`: an occupier that is gone frees its point. */
  private revalidate(): void {
    for (let i = 0; i < this.occupier.length; i++) {
      const id = this.occupier[i] as ObjectId;
      if (id === 0) continue;
      const o = this.world.get(id);
      if (o === undefined || hasStatus(o.status, 'destroyed')) this.occupier[i] = 0;
    }
  }

  /** EA `reserveDoorForExit`: DOOR_1 while a point is free, else none. */
  reserveDoor(_template: TemplateDef): number | null {
    this.revalidate();
    return this.occupier.some((id) => id === 0) ? 0 : null;
  }

  exitObject(unit: SimObject, _door: number): void {
    const i = this.occupier.findIndex((id) => id === 0);
    if (i < 0) return; // "A SpawnPoint exit thought it had room but then failed"
    const p = toWorld(this.obj, this.cfg.spawnPoints[i] as Point3);
    unit.pos.x = p.x;
    unit.pos.y = p.y;
    unit.pos.z = groundHeight(this.world, p.x, p.y, this.obj.pos.z); // "make sure the point is on the terrain"
    unit.yaw = this.obj.yaw;
    unit.layer = this.obj.layer;
    this.occupier[i] = unit.id; // "record him as taking this spot"
    this.world.services.partition.update(unit);
    this.world.setDisabled(unit, 'held', true); // "You are stuck here, little man."
  }

  // A spawn-point exit has no rally point: units never leave.
  setRally(_pos: Vec2 | null): void {}
  rally(): Vec2 | null {
    return null;
  }
  naturalRally(): Vec2 {
    return { x: this.obj.pos.x, y: this.obj.pos.y };
  }

  writeHash(h: HashWriter): void {
    h.u32(this.occupier.length);
    for (const id of this.occupier) h.u32(id);
  }
}

const spawnPointExitFactory: ComponentFactory = {
  type: 'productionExit.spawnPoint',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const c = (config ?? {}) as Partial<SpawnPointRuntime>;
    return new SpawnPointExit(moduleKey(obj, ctx, 'productionExit.spawnPoint'), obj, { spawnPointBoneName: c.spawnPointBoneName ?? '', spawnPoints: c.spawnPoints ?? [] }, ctx.world);
  },
};

/** The exit view of an object, or undefined. */
export function spawnPointExitOf(obj: SimObject | undefined): SpawnPointExitView | undefined {
  if (obj === undefined) return undefined;
  for (const c of obj.components) if (c.type === 'productionExit.spawnPoint') return c as unknown as SpawnPointExitView;
  return undefined;
}

export const spawnPointExitFactories: readonly ComponentFactory[] = [spawnPointExitFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(SpawnPointExit);
