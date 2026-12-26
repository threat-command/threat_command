// Look milestone, phase 0 (docs/plans/milestone-look.md 5.2, decision L-D4): the `weaponDetonated` event. A weapon's blast landed at a point: where a
// projectile detonated, or where an instant weapon hit. Output only. The client plays `ProjectileDetonationFX` from it; the sim never reads it back and
// events are not in the state hash, so emitting it moves no golden hash.
import type { ObjectId, SimObject, Vec3, WeaponDef, World } from '../contracts';
import { veterancyOf } from './slots';

/**
 * Emits `weaponDetonated`. `source` is the firing object (null when the projectile outlived it), `veteran` is whether that object is veteran or better
 * when the blast lands (false once it is gone). The position is copied, so later movement of the caller's vector never reaches the event.
 */
export function emitWeaponDetonated(world: World, weaponId: string, source: ObjectId | null, pos: Vec3): void {
  const src = source === null ? undefined : world.get(source);
  world.emit({ type: 'weaponDetonated', weapon: weaponId, source, pos: { x: pos.x, y: pos.y, z: pos.z }, veteran: src !== undefined && veterancyOf(src) !== 'regular' });
}

/** EA Weapon.cpp 967-973: a weapon's `fireOcl` is created at the firer when the weapon fires (`at` moves it, for a firer that is the projectile EA fires from). Every pack's weapons; a weapon with no list, or a firer that is gone, does nothing. */
export function runFireOcl(world: World, def: WeaponDef, source: SimObject | undefined, at?: Vec3): void {
  const ocl = def.native['fireOcl'];
  if (typeof ocl !== 'string' || ocl === '' || source === undefined) return;
  const p = at ?? source.pos;
  world.services.ocl.run(ocl, { source, pos: { x: p.x, y: p.y, z: p.z }, yaw: source.yaw, owner: source.owner });
}

/** EA Weapon.cpp 967-973: a weapon's `projectileDetonationOcl` is created at the projectile when it detonates (call before the projectile is removed). Every pack's weapons. */
export function runDetonationOcl(world: World, def: WeaponDef, projectile: SimObject): void {
  const ocl = def.native['projectileDetonationOcl'];
  if (typeof ocl !== 'string' || ocl === '') return;
  world.services.ocl.run(ocl, { source: projectile, pos: { x: projectile.pos.x, y: projectile.pos.y, z: projectile.pos.z }, yaw: projectile.yaw, owner: projectile.owner });
}
