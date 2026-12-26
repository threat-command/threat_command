// `CrateCollide::isValidToExecute` (EA CrateCollide.cpp:122-164), the base of every infiltrate module (hijack, car bomb, the seven sabotage collides). The object with the module is the
// "crate" (the Hijacker, the Terrorist, the Saboteur) and `other` is what it touched. The seam (`contain/enterCollide.ts`) has already checked the relation, finished construction and the
// unmanned flag; this adds EA's base rules and the modules' own, in EA's order. Spec: docs/components/enter-collide.md "Modules".

import type { CommandRejectReason, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';

/** The `CrateCollideConfigV5` fields (`RequiredKindOf`, `ForbiddenKindOf`, `ForbidOwnerPlayer`, `BuildingPickup`, `HumanOnly`, `PickupScience`). */
export interface CrateRuntimeConfig {
  forbidOwnerPlayer: boolean;
  buildingPickup: boolean;
  humanOnly: boolean;
  pickupScience: string | null;
  requiredKindOf: readonly string[];
  forbiddenKindOf: readonly string[];
}

export const effectivelyDead = (o: SimObject): boolean => hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');

export const hasKind = (o: SimObject, kind: string): boolean => o.template.kinds.includes(kind);

/**
 * EA `CrateCollide::isValidToExecute`, in order: the ground never picks up a crate; "nothing neutral" (the neutral player, index 0, owns unmanned and unowned objects); a unit has an AI
 * (a structure passes with `BuildingPickup`); the kind masks (`isKindOfMulti`: every required kind, none forbidden); not dead; "crates cannot be claimed while in the air, except by
 * buildings"; `ForbidOwnerPlayer`; `HumanOnly`; `PickupScience`; not a parachute.
 */
export function crateRefusal(world: World, actor: SimObject, other: SimObject, cfg: CrateRuntimeConfig): CommandRejectReason | null {
  if (other.owner === 0) return 'invalidTarget';
  const validBuildingAttempt = cfg.buildingPickup && hasKind(other, 'structure');
  if (other.slots.ai === undefined && !validBuildingAttempt) return 'invalidTarget';
  if (!cfg.requiredKindOf.every((k) => hasKind(other, k)) || cfg.forbiddenKindOf.some((k) => hasKind(other, k))) return 'invalidTarget';
  if (effectivelyDead(other)) return 'invalidTarget';
  if (actor.slots.physics?.isAirborne() === true && !validBuildingAttempt) return 'invalidTarget';
  if (cfg.forbidOwnerPlayer && actor.owner === other.owner) return 'invalidTarget';
  if (cfg.humanOnly && world.players[other.owner]?.type !== 'human') return 'invalidTarget';
  if (cfg.pickupScience !== null && world.players[other.owner]?.sciences.has(cfg.pickupScience) !== true) return 'invalidTarget';
  if (hasKind(other, 'parachute')) return 'invalidTarget';
  return null;
}

/** EA `Relationship r = getObject()->getRelationship( other ); if( r != ENEMIES )`. */
export const isEnemy = (world: World, actor: SimObject, other: SimObject): boolean => world.relationship(actor.owner, other.owner) === 'enemies';

/** Experience level order, for "the highest level of the two" (`MAX(a, b)`). */
export const LEVELS = ['regular', 'veteran', 'elite', 'heroic'] as const;
