// Car bomb: a Terrorist walks into a neutral or allied vehicle; the vehicle changes to the Terrorist's owner, gains the car-bomb weapon set and the status `isCarBomb`, and the Terrorist is used
// up (`carBombMade`). A booby trap on the vehicle goes off first. Engine type: `infiltrate.carBomb`. EA: ConvertToCarBombCrateCollide.cpp:58-155. Spec: docs/components/car-bomb.md.
// Plan: docs/plans/milestone-gla.md sections 3.2, 5.7. The relation (neutral or allied) is the button's, checked by the seam; this module checks the vehicle.
//
// Deviation: the vehicle is not lent the Terrorist's vision and shroud range (the sim has no per-object range).

import type { Component, ComponentFactory, SimObject, World } from '../contracts';
import { experienceOf, moduleKey, weaponsOf } from '../combat/slots';
import { setStatus, hasStatus } from '../core/status';
import { checkAndDetonateBoobyTrap } from '../specialAbility/boobyTrap';
import { attachInfiltrate } from './slot';
import { LEVELS, crateRefusal, effectivelyDead, hasKind } from './crate';
import type { CrateRuntimeConfig } from './crate';

/** The weapon-set flag that turns a vehicle into a car bomb (EA `WEAPONSET_CARBOMB`). */
export const CAR_BOMB_FLAG = 'carBomb';

/** EA `isValidToExecute` (:58-105): not dead, not an aircraft or a boat, not a car bomb already, and a template with a car-bomb weapon set that is not in use yet. */
export function carBombRefusal(world: World, actor: SimObject, other: SimObject, cfg: CrateRuntimeConfig): ReturnType<typeof crateRefusal> {
  const base = crateRefusal(world, actor, other, cfg);
  if (base !== null) return base;
  if (effectivelyDead(other)) return 'invalidTarget';
  if (hasKind(other, 'aircraft') || hasKind(other, 'boat')) return 'invalidTarget'; // "Can't make carbombs out of planes and boats!"
  if (hasStatus(other.status, 'isCarBomb')) return 'invalidTarget'; // "oops, sorry, I'll convert the next one"
  // "Check to see if this other object has a carbomb weapon set that isn't in use": the template has a set that needs the flag, and the flag is not on yet
  const sets = other.template.weaponSets;
  if (sets === undefined || !sets.some((s) => s.conditions.includes(CAR_BOMB_FLAG))) return 'invalidTarget';
  if (weaponsOf(other)?.hasWeaponSetCondition?.(CAR_BOMB_FLAG) === true) return 'invalidTarget';
  return null;
}

function convert(world: World, actor: SimObject, target: SimObject): boolean {
  // "Whoops, it was mined. Cancel if it or us is now dead."
  if (checkAndDetonateBoobyTrap(world, target, actor) && (effectivelyDead(target) || effectivelyDead(actor))) return false;
  weaponsOf(target)?.setWeaponSetCondition(CAR_BOMB_FLAG, true);
  world.changeOwner(target, actor.owner, 'defect'); // `other->defect( team, 0 )`
  world.transferName(actor, target); // "transfer the terrorist name to the car... so the designer can control the car with their scripts"
  setStatus(target.status, 'isCarBomb');
  const a = experienceOf(actor);
  const b = experienceOf(target);
  if (a !== undefined && b !== undefined && b.level !== a.level) b.setLevel(LEVELS[LEVELS.indexOf(a.level)] as (typeof LEVELS)[number]); // `exp->setVeterancyLevel( obj's level )`
  world.emit({ type: 'carBombMade', vehicle: target.id, by: actor.id });
  world.destroy(actor.id); // `CrateCollide::onCollide` destroys the crate when the behaviour returns true
  return true;
}

export const carBombCollideFactory: ComponentFactory = {
  type: 'infiltrate.carBomb',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as CrateRuntimeConfig;
    const world = ctx.world;
    return {
      type: 'infiltrate.carBomb',
      key: moduleKey(obj, ctx, 'infiltrate.carBomb'),
      onCreate() {
        attachInfiltrate(obj, {
          kind: 'carBomb',
          validate: (target) => carBombRefusal(world, obj, target, cfg),
          execute: (target) => convert(world, obj, target),
        });
      },
      writeHash() {},
    };
  },
};

export const carBombFactories: readonly ComponentFactory[] = [carBombCollideFactory];
