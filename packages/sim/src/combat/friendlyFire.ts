// Friendly fire (2050 `gameData.friendlyFire: false`; solar.io, 2026-12-12: "ignore friendly fire. Wrecks should be able to be destroyed by anyone though").
// With the switch off, damage that comes from a weapon, a projectile, a blast, a line or pierce hit or a damaging field does nothing to an object of the source player's own side or of an
// ally. It is asked first in `Body.attemptDamage` (the one funnel every hit reaches) and again at the top of the wrappers that sit in front of it (shield, lattice), so a refused hit
// neither drains a shield pool nor reaches a lattice neighbour, and notifies nothing: no retaliation, no poison, no ignition, no veterancy.
//
// What the rule leaves alone, each a line below:
//   - healing in every form (the type is `healing`);
//   - damage not attributed to a player, and damage that is not a weapon's: Kiln Heat (no source player), an object's own death sequence, riders dying with their transport or building,
//     crush, Lattice sharing, the debug damage command (none of them carries a weapon id);
//   - a unit's own self-destruction (the source is the victim: suicide weapons, a Trojan's Detonate killing itself);
//   - the abilities below, whose written cost is that they reach the owner's side too;
//   - neutral objects (player 0: wrecks, map props), whoever shoots them, and enemies.
// Zero Hour and the test-native ruleset leave `friendlyFire` out and keep EA's rule: friends take damage.

import type { DamageInfo, PlayerIndex, SimObject, World } from '../contracts';
import { DAMAGE_HEALING } from './damage';

/**
 * ABILITY COSTS: the weapons of two 2050 abilities that are written to hurt the owner's side too. They stay as they are while `ABILITY_COSTS_HIT_FRIENDS` is true; set it to false to put
 * them under the rule as well (the Trojan's pulse then disables only enemies and neutrals, Deep Bore hurts only enemy and neutral units).
 *   - Trojan Pulse: "disables every object within 120 for 8 seconds, its own side included" (u2050 scenario units/fray/trojan-pulse.json; the pulse is a field fired by `TrojanPulseHit`);
 *   - Deep Bore: takes a fifth of the health of every ground unit on its line (packages/sim/tests/combat/bore.test.ts); every bore hit carries the `DeepBoreCollapse` weapon id.
 */
export const ABILITY_COSTS_HIT_FRIENDS = true;
export const ABILITY_COST_WEAPONS: ReadonlySet<string> = new Set([
  'u2050.Weapon_TrojanBlast',
  'u2050.Weapon_TrojanPulseHit',
  'u2050.Weapon_DeepBoreCollapse',
]);

/** True when `gameData.friendlyFire` is off in this world. */
export function friendlyFireOff(world: World): boolean {
  return world.gameData?.friendlyFire === false;
}

/** Whether a hit of this kind is subject to the rule at all: a weapon's damage or a field's, not healing, not a named ability cost. */
function isShot(info: DamageInfo): boolean {
  if (info.damageType === DAMAGE_HEALING) return false;
  if (info.weapon === null && info.laidBy === undefined) return false;
  if (ABILITY_COSTS_HIT_FRIENDS && info.weapon !== null && ABILITY_COST_WEAPONS.has(info.weapon)) return false;
  return true;
}

/**
 * True when the damage must be dropped: friendly fire is off, the hit is a shot, it is not a unit's own self-destruction, and the victim belongs to the player whose shot it is or to an ally.
 * `laidBy` names the player whose field or poison or fire it is when the hit carries no source player (the later ticks of a field's effect).
 */
export function friendlyFireBlocked(world: World, victim: SimObject, info: DamageInfo): boolean {
  if (!friendlyFireOff(world)) return false;
  if (!isShot(info)) return false;
  if (info.laidBy === undefined && info.source !== null && info.source === victim.id) return false; // a burning object's own ticks name `laidBy`, so they are not a self-destruction
  const by: PlayerIndex | null = info.sourcePlayer ?? info.laidBy ?? null;
  if (by === null || victim.owner === 0) return false; // environment, and the neutral player's objects: a wreck is hit by anyone
  return world.relationship(victim.owner, by) === 'allies';
}
