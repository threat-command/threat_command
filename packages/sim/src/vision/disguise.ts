// What a viewer perceives of a disguised object (GLA milestone phase 0; EA `StealthUpdate::isDisguised` and `Object::getRelationship` against a disguised object). Phase 0 writes the
// perception function so the scenario `disguise` check, the snapshot and the milestone's targeting changes all ask ONE place; WP-C (disguise) owns this file afterwards and the
// weapon/auto-acquire/AI-victim rules that call it (plan 5.6, mutation 16). The disguise state itself is the stealth module's (`slots.disguise`, WP-C).
//
// Rule (plan 5.6): to a viewer that is the object's owner, or an ally of the owner, the object is itself (they see through the disguise). To anybody else it is an object of the
// disguise's player with the disguise's template. The MODEL drawn is the disguise for everyone (the snapshot carries it); this function is about who the object IS to a viewer.

import type { PlayerIndex, SimObject, TemplateDef, World } from '../contracts';
import { hasStatus } from '../core/status';

export interface Perceived {
  readonly template: TemplateDef;
  readonly player: PlayerIndex;
  /** Set by the 2050 Fray's `wreckGuise` only: the unit shows as a neutral wreck, and an enemy does not pick it by itself. The Bomb Truck's disguise carries no mark. */
  readonly guise?: 'wreck';
}

/** The template and player `viewer` takes `obj` to be, or null when `viewer` sees it as it is (not disguised, or the viewer is the owner or an ally of it). */
export function perceivedAs(world: Pick<World, 'relationship'>, viewer: PlayerIndex, obj: SimObject): Perceived | null {
  const shown = obj.slots.disguise?.disguised() ?? null;
  if (shown === null) return null;
  if (viewer === obj.owner || world.relationship(viewer, obj.owner) === 'allies') return null;
  return shown;
}

/** The disguise EA's attack rules read (`isDisguised`, `getDisguisedPlayerIndex`: the template is set from the moment a disguise is ordered), or null. Found by component type so combat does not import the stealth module. */
export function disguiseIntent(obj: SimObject): Perceived | null {
  for (const c of obj.components) {
    if (c.type !== 'stealth') continue;
    const m = c as unknown as { disguiseOf?(): Perceived | null };
    return m.disguiseOf?.() ?? null;
  }
  return null;
}

/**
 * EA `WeaponSet::getAbleToAttackSpecificObject` (WeaponSet.cpp:496-520): a stealthed, undetected victim cannot be attacked, except a DISGUISER (the Bomb Truck): it is attackable unless it is
 * disguised as a unit the attacker does not take for an enemy ("our stealthed and undetected object is disguised as a unit not perceived to be our enemy"). Not disguised, it is attackable.
 * Plan 5.6, mutation 16: with this rule dropped an enemy that should see a friendly tank shoots it.
 */
export function stealthPreventsAttack(world: Pick<World, 'relationship'>, attacker: SimObject, victim: SimObject): boolean {
  if (!hasStatus(victim.status, 'stealthed') || hasStatus(victim.status, 'detected')) return false;
  if (!victim.template.kinds.includes('disguiser')) return true;
  const d = disguiseIntent(victim);
  if (d === null) return false;
  return world.relationship(attacker.owner, d.player) !== 'enemies';
}

/** True when `viewer` takes `obj` for a scrap heap (the Fray's `wreckGuise`): its auto-acquire (combat/targeting.ts) skips it. An explicit attack order is not affected. */
export function wreckGuisedFor(world: Pick<World, 'relationship'>, viewer: PlayerIndex, obj: SimObject): boolean {
  return perceivedAs(world, viewer, obj)?.guise === 'wreck';
}
