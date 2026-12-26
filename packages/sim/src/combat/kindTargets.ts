// Owner: 2050 (docs/plans/null-directive-completion.md WP3 and WP4). Kind targets: a weapon's `targets` may name a victim kind, `structure`, `vehicle`, `machine` or `drone` (docs/components/cover-shield.md, "Kind targets").
// Such a token hits only a victim of that kind, so a weapon that lists `["structure"]` (the Auger's drill) or `["vehicle"]` (the Phalanx's hammer) is never chosen against anything else, by an order
// or by auto-acquisition. `machine` (any machine: a Null Directive machine infantry or a drone) is the Mire's corroding spray's, with `structure` and `vehicle`. `drone` is the one kind an aircraft may carry: the Stratos' light gun names it to hit drones in the air and refuse every other aircraft (the drone anti-mask is
// `airborneVehicle`, which a plain `ground` token cannot reach). Zero Hour's anti-mask names never include them, so a weapon that does not list one behaves exactly as before.

import type { SimObject, WeaponDef } from '../contracts';

/** The victim kinds a weapon's `targets` may name. */
export const KIND_TARGETS: readonly string[] = ['structure', 'vehicle', 'drone', 'machine'];

/** True when the token names a victim kind and the victim is of it; the ground kinds need the victim on the ground (`masks` are its anti-masks), a drone may fly. */
export function kindTargetHit(token: string, victim: SimObject, masks: readonly string[]): boolean {
  if (!KIND_TARGETS.includes(token) || !victim.template.kinds.includes(token)) return false;
  return token === 'drone' || masks.includes('ground');
}

/** True when the weapon names a victim kind among its targets. */
export function hasKindTarget(def: WeaponDef | null): boolean {
  return def !== null && def.targets.some((t) => KIND_TARGETS.includes(t));
}

/** How far past its weapon range an auto-acquiring unit with a kind-target weapon looks, so that a victim whose middle is far off but whose edge is in reach is found (a structure's radius). */
export const KIND_ACQUIRE_REACH = 100;
