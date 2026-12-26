// Z behaviour of a locomotor (plan 6.2; EA `Locomotor::handleBehaviorZ`, `calcLiftToUseAtPt`, `getSurfaceHtAtPt`).
//
//  noZMotiveForce                      ground units: gravity and ground contact decide Z
//  seaLevel                            Z is the water surface under the object, else the ground
//  fixedSurfaceRelativeHeight          Z is set to preferredHeight above the surface (water or ground), no physics
//  fixedAbsoluteHeight                 Z is set to preferredHeight
//  fixedRelativeToGroundAndBuildings   Z is set to preferredHeight above the ground (buildings are not modelled)
//  surfaceRelativeHeight               lift force steers Z toward preferredHeight above the surface (water or ground)
//  absoluteHeight                      lift force steers Z toward preferredHeight
//  relativeToHighestLayer              the lift force steers Z toward preferredHeight above the highest layer under the object: the deck of a bridge it is over, else the
//                                      terrain (EA `Z_SMOOTH_RELATIVE_TO_HIGHEST_LAYER`: the object's own layer, or the highest layer at or below it when it is on the ground)
//
// "Lift" aircraft are driven by a vertical force: the desired acceleration is the one that reaches the target
// height with zero velocity in one tick, limited by what the engine can brake (net lift going down, gravity
// going up), then gravity is added back so the physics step produces exactly that acceleration.

import type { SimObject } from '../contracts';
import type { Locomotor } from './locomotor';
import type { MoveEnv } from './locomotor';

/** Height of the surface under a point: the water surface where there is water over the ground, else the ground. */
export function surfaceHeightAt(env: MoveEnv, x: number, y: number): number {
  const water = env.terrain.waterHeightAt(x, y);
  return water !== null ? water : env.terrain.heightAt(x, y);
}

/**
 * Lift force per unit mass to apply at the current Z so the object settles at `preferredHeight` (EA
 * `calcLiftToUseAtPt`). `gravity` is negative.
 */
export function liftToUse(loco: Locomotor, env: MoveEnv, curZ: number, preferredHeight: number): number {
  const gravity = env.gravity;
  const maxGrossLift = loco.maxLift(env.damageState);
  let maxNetLift = maxGrossLift + gravity;
  if (maxNetLift < 0) maxNetLift = 0;
  const velZ = env.physics.velocity.z;
  const maxAccel = loco.ultraAccurate ? (velZ < 0 ? 2 * maxNetLift : -2 * maxNetLift) : velZ < 0 ? maxNetLift : gravity;
  let desiredAccel: number;
  if (Math.abs(maxAccel) > 0.001) {
    const deltaZ = preferredHeight - curZ;
    const brakeDist = (velZ * velZ) / Math.abs(maxAccel);
    if (Math.abs(brakeDist) > Math.abs(deltaZ)) desiredAccel = maxAccel;
    else if (Math.abs(velZ) > loco.def.speedLimitZ) desiredAccel = loco.def.speedLimitZ - velZ;
    else desiredAccel = 2 * (deltaZ - velZ);
  } else {
    desiredAccel = 0;
  }
  let lift = desiredAccel - gravity;
  if (loco.ultraAccurate) {
    if (lift > 3 * maxGrossLift) lift = 3 * maxGrossLift;
    else if (lift < -maxGrossLift) lift = -maxGrossLift;
  } else if (lift > maxGrossLift) lift = maxGrossLift;
  else if (lift < 0) lift = 0;
  return lift;
}

/**
 * Applies the locomotor's Z behaviour for this tick. Returns true when the locomotor must keep being called
 * every tick (hovering or flying), false when resting on the ground is enough.
 */
export function handleBehaviorZ(loco: Locomotor, env: MoveEnv, goalZ: number): boolean {
  const obj: SimObject = env.obj;
  const pos = obj.pos;
  switch (loco.def.zAxis) {
    case 'noZMotiveForce':
      return false;
    case 'seaLevel': {
      const water = env.terrain.waterHeightAt(pos.x, pos.y);
      pos.z = water !== null ? water : env.terrain.heightAt(pos.x, pos.y);
      return true;
    }
    case 'fixedSurfaceRelativeHeight':
      pos.z = loco.preferredHeight + surfaceHeightAt(env, pos.x, pos.y);
      return true;
    case 'fixedAbsoluteHeight':
      pos.z = loco.preferredHeight;
      return true;
    case 'fixedRelativeToGroundAndBuildings':
      pos.z = loco.preferredHeight + env.terrain.heightAt(pos.x, pos.y);
      return true;
    case 'relativeToHighestLayer': {
      if (loco.preferredHeight !== 0 || loco.preciseZ) {
        const t = env.terrain;
        // a flier on the ground layer looks for the highest bridge deck at or below it; one already on a layer keeps it. The deck height is read even off the
        // edge of the deck (clip false), so it does not drop as the object slides past the end.
        let layer = obj.pathLayer;
        if (layer === 0 && t.highestLayerForDestination !== undefined) layer = t.highestLayerForDestination(pos.x, pos.y, pos.z);
        const surface = t.layerHeightAt !== undefined ? t.layerHeightAt(pos.x, pos.y, layer, false) : t.heightAt(pos.x, pos.y);
        let preferred = loco.preferredHeight + surface;
        if (loco.preciseZ) preferred = goalZ;
        const delta = (preferred - pos.z) * loco.preferredHeightDamping;
        preferred = pos.z + delta;
        const lift = liftToUse(loco, env, pos.z, preferred);
        if (lift !== 0) env.physics.applyMotiveForce({ x: 0, y: 0, z: lift * env.physics.mass });
      }
      return true;
    }
    case 'surfaceRelativeHeight':
    case 'absoluteHeight': {
      if (loco.preferredHeight !== 0 || loco.preciseZ) {
        const surfaceRel = loco.def.zAxis !== 'absoluteHeight';
        let preferred = loco.preferredHeight + (surfaceRel ? surfaceHeightAt(env, pos.x, pos.y) : 0);
        if (loco.preciseZ) preferred = goalZ;
        const delta = (preferred - pos.z) * loco.preferredHeightDamping;
        preferred = pos.z + delta;
        const lift = liftToUse(loco, env, pos.z, preferred);
        if (lift !== 0) env.physics.applyMotiveForce({ x: 0, y: 0, z: lift * env.physics.mass });
      }
      return true;
    }
  }
}
