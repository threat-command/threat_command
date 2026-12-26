// Creating a mission team's units (docs/plans/campaign.md section 3): shared by the start placement and the `mission.spawnTeam` handler.
// persist-file: transient - pure helpers; the ids they make are recorded in the mission state

import type { CompiledMission, MissionObject } from '@threat-command/packs/sim';
import type { ObjectId, Vec3, World } from '../contracts';
import { findPositionAround } from '../spatial/findPosition';

const MAX_SPREAD = 150;

/**
 * Creates `units` of `owner` around the centre of the area `at`, one after another, each at the first free ground spot `findPositionAround` finds (a fixed start
 * angle, so it draws nothing from any rng: the same world gives the same layout). The first unit stands on the centre when it is free. Returns the new ids in creation order.
 */
export function createUnits(world: World, spec: CompiledMission, owner: number, at: string, units: readonly { template: string; count: number }[]): ObjectId[] {
  const area = spec.areas.find((a) => a.id === at);
  if (area === undefined) return [];
  const centre: Vec3 = { x: area.x, y: area.y, z: world.services.terrain.heightAt(area.x, area.y) };
  const made: ObjectId[] = [];
  for (const u of units) {
    for (let i = 0; i < u.count; i++) {
      const spot = findPositionAround(world, centre, { minRadius: 0, maxRadius: Math.max(20, Math.min(area.r, MAX_SPREAD)), startAngle: 0, surfaces: ['ground'], noObjectOverlap: true }) ?? centre;
      const unit = world.create(u.template, owner, { x: spot.x, y: spot.y, z: spot.z }, 0);
      world.buildComplete(unit); // like every other creation path: special powers and drone spawns start in `onBuildComplete`
      made.push(unit.id);
    }
  }
  return made;
}

/**
 * Creates single objects at the exact point they name (a structure, or a unit that must stand where it is put), complete: `world.buildComplete`, like the map's own
 * objects. Nothing is searched for: the file's point is the object's position. Returns the new ids in creation order.
 */
export function createObjects(world: World, objects: readonly MissionObject[]): ObjectId[] {
  const made: ObjectId[] = [];
  for (const o of objects) {
    if (world.content.template(o.template) === undefined) continue;
    const obj = world.create(o.template, o.owner, { x: o.at[0], y: o.at[1], z: world.services.terrain.heightAt(o.at[0], o.at[1]) }, o.yaw ?? 0);
    world.buildComplete(obj);
    made.push(obj.id);
  }
  return made;
}
