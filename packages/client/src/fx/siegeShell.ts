// The capturable cannon's shot (docs/client/fx.md "Objective structures"). Its weapons fly no projectile object: the sim lands the damage ceil(distance / 9) ticks after the shot, on the victim
// wherever it is by then, and its `weaponDetonated` says where (packages/sim/tests/objectives/cannonFlight.test.ts). The client plays the shot at once (muzzle flash, smoke, recoil and the lobbed
// shell of `gen.fx.Fire.Siege`) and flies the shell for exactly that many ticks, its landing point on the victim as drawn; the blast plays when the sim's `weaponDetonated` arrives, and the shell
// ends there. The flight itself is a tracer of `fxList.ts` with a `flight` (`FxPlayAt.flight`); `dispatch.ts` gives it one for these weapons and lands it on the blast.
interface V3 { readonly x: number; readonly y: number; readonly z: number }

/** The weapons whose shell flies for the sim's time: the misfire cannon's unheld and held shells. */
export const SIEGE_WEAPONS: ReadonlySet<string> = new Set(['u2050.Weapon_ObjMisfireShell', 'u2050.Weapon_ObjAccurateShell']);

/**
 * The shell's tracer in `gen.fx.Fire.Siege` (`tools/world/make-generic-look.ts` reads these): units per tick, body length, width, arc as a fraction of the distance. `speed` is also the sim's:
 * the two weapons' `projectileSpeed` 270 a second over 30 ticks (content/packs/u2050-rules/rules/weapons.json; siegeShell.test.ts fails when they part).
 */
export const SIEGE_SHELL = { speed: 9, length: 16, width: 11, arc: 0.3 } as const;

/** Ticks over which a shell whose victim died in flight swings its landing point onto the point the victim stood at the shot (where the sim then lands it), or fewer if it lands sooner. */
export const SIEGE_RETARGET_TICKS = 6;

/**
 * Ticks from the shot to the blast: the sim's `ceil(distance3d(cannon, victim at the shot) / projectileSpeed)` (weaponSet.ts, the delayed damage of a weapon with no projectile object), at
 * least one. `from` is the cannon's position (its origin, not the muzzle) and `to` the victim's position or the ground target, as the sim has them.
 */
export function siegeFlightTicks(from: V3, to: V3): number {
  const dx = to.x - from.x; const dy = to.y - from.y; const dz = to.z - from.z;
  return Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy + dz * dz) / SIEGE_SHELL.speed));
}
