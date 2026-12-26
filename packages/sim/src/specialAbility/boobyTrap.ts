// `checkAndDetonateBoobyTrap(host, victim)` (EA `Object::checkAndDetonateBoobyTrap`, Object.cpp:932-975). Spec: docs/components/booby-trap.md. Plan: docs/plans/milestone-gla.md sections 3.2, 5.8.
//
// A Rebel's `boobyTrap` ability makes a sticky bomb (template kind `boobyTrap`) that rides its target (`StickyBomb.init`): the target gets the status `boobyTrapped`, and the bomb's
// `producer` is the target. The trap goes off when somebody does something to the target:
//   - a unit enters it (`contain/open.ts` and `contain/garrison` `add`, EA OpenContain.cpp:289);
//   - an infantry capture, TNT / timed / booby-trap placement or remote charge reaches it (`specialAbility/index.ts`, SpecialAbilityUpdate.cpp:1022, 1337, 1437, 1534);
//   - a Terrorist turns it into a car bomb (`infiltrate/carBomb.ts`, ConvertToCarBombCrateCollide.cpp:121);
//   - it dies (the bomb notices the loss of its host, `StickyBomb.update`: EA calls the check from `Object::onDie`, Object.cpp:4575).
// The scan finds the bomb within `BOOBY_TRAP_SCAN_RANGE` + the host's bounding radius whose producer is the host; "friends don't touch friends' boobies": a victim allied with the bomb's
// owner does not set it off. Detonation is the sticky bomb's (damage ring by the host's size, the status cleared, the bomb dies).

import type { SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { boundingCircleRadius } from '../spatial/geometry';

/** EA `BOOBY_TRAP_SCAN_RANGE`. */
export const BOOBY_TRAP_SCAN_RANGE = 25;

interface Detonator { detonate(): void }

/** The booby trap on `host`, or null: the nearest sticky bomb of kind `boobyTrap` in scan range whose producer is the host. */
export function boobyTrapOn(world: Pick<World, 'services'>, host: SimObject): SimObject | null {
  return world.services.partition.closest(host.pos, BOOBY_TRAP_SCAN_RANGE + boundingCircleRadius(host.geometry), 'center2d', (o) => o.template.kinds.includes('boobyTrap') && o.producer === host.id);
}

/**
 * Whether `host` was booby trapped and the trap went off now (`victim` is whoever triggered it, null for a death). False when it is not trapped, when the trap is a friend's of the victim, or
 * when the host carries the status but the bomb is out of reach (EA looks only within scan range).
 */
export function checkAndDetonateBoobyTrap(world: World, host: SimObject, victim: SimObject | null): boolean {
  if (!hasStatus(host.status, 'boobyTrapped')) return false;
  const bomb = boobyTrapOn(world, host);
  if (bomb === null) return false;
  const sticky = bomb.components.find((c) => c.type === 'stickyBomb') as (typeof bomb.components[number] & Detonator) | undefined;
  if (sticky === undefined) return false;
  if (victim !== null && (bomb.owner === victim.owner || world.relationship(bomb.owner, victim.owner) === 'allies')) return false; // "Friends don't touch friends boobies."
  world.emit({ type: 'boobyTrapDetonated', target: host.id, victim: victim === null ? null : victim.id });
  sticky.detonate(); // "Booby Trapped status will be cleared by stickybomb, as they set it"
  return true;
}
