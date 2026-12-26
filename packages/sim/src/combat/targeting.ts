// Owner: WP-C. Automatic target acquisition (EA AIUpdateInterface::getMoodTarget, plan 6.2 "Targeting").
// `find` returns the closest enemy the seeker can attack with some weapon, within `range` of its centre,
// ordered by (distance^2, id). It does not check weapon range: the AI approaches the target.
// Spec: docs/components/targeting.md

import { WEAPON_SLOTS } from '../contracts';
import type { SimObject, Target, Targeting, TargetQuery } from '../contracts';
import { hasStatus } from '../core/status';
import type { CombatRuntime } from './runtime';
import { boundingCircleRadius, circleDistance2d } from './geom';
import { hasKindTarget, KIND_ACQUIRE_REACH } from './kindTargets';
import { wreckGuisedFor } from '../vision/disguise';
import { neutralMaySee, objectiveHostility } from '../objectives/hostility';
import { quietOpeningForbids } from './quietOpening';
import { is2050, rankThreat } from './threat';
import { weaponsOf } from './slots';

/** True when `candidate` is something `seeker` may auto-target: alive, an enemy, attackable, seen by its owner if that is a human (or the seeker is a 2050 unit), and hittable by one of its weapons. */
export function canAutoTarget(rt: CombatRuntime, seeker: SimObject, candidate: SimObject): boolean {
  if (candidate === seeker) return false;
  if (hasStatus(candidate.status, 'destroyed') || hasStatus(candidate.status, 'dying')) return false;
  if (candidate.template.kinds.includes('unattackable')) return false;
  if (hasStatus(candidate.status, 'noAttackFromAi')) return false; // WeaponSet.cpp:479: "this object is not currently auto-acquireable" (a mine)
  if (hasStatus(candidate.status, 'masked')) return false; // GLA milestone: a hole whose worker is rebuilding (EA `OBJECT_STATUS_MASKED`): the focus is the rebuilding site
  const world = rt.world();
  if (candidate.slots.disguise !== undefined && wreckGuisedFor(world, seeker.owner, candidate)) return false; // 2050 Fray Mirage: to an enemy it is a scrap heap, which nothing picks by itself (an explicit order still lands)
  // 2050 objectives (docs/components/objective.md): an objective structure also fires on players that are not its enemies (everyone while unheld; everyone but the holder's side when its config says so).
  const enemies = world.relationship(seeker.owner, candidate.owner) === 'enemies';
  const objective = enemies ? 'none' : objectiveHostility(world, seeker, candidate);
  if (!enemies && objective === 'none') return false;
  if (objective === 'unheld' && !neutralMaySee(world, candidate)) return false; // player 0 has no sight: range alone, less a hidden or shielded target
  // Milestone 6 (EA `AIUpdate.cpp:4634`, flag `AI::UNFOGGED`): shroud limits what a HUMAN player's units pick for themselves; the computer players' do not.
  // 2050 (review step 2, task F): the 2050 game's units need a spotter whoever owns them, so a computer-owned Longbow no longer shells what none of its side sees. Zero Hour keeps EA's exemption.
  // Open map (2050 base shield, docs/plans/base-shield.md): the test applies to every seeker, whoever owns it: nothing under an enemy shield is acquired without a unit of the seeker's side near.
  if (objective !== 'unheld' && (world.gameData.vision.mode === 'open' || world.players[seeker.owner]?.type === 'human' || seeker.template.id.startsWith('u2050.')) && !world.vision.isVisible(seeker.owner, candidate)) return false;
  // No-rush window: a computer player's units pick no enemy computer unit outside their own ground (combat/quietOpening.ts).
  if (quietOpeningForbids(world, seeker, candidate)) return false;
  const weapons = weaponsOf(seeker);
  if (weapons === undefined) return false;
  const target: Target = { kind: 'object', id: candidate.id };
  return weapons.chooseFor(target) !== null;
}

// persist: derived - the combat runtime, reachable as services.combat.runtime
export function createTargeting(rt: CombatRuntime): Targeting {
  /** The search of `obj` for an enemy it may auto-target within `range` of its centre (plus a garrison's and a kind-target weapon's reach): the radius and the filter. */
  function search(obj: SimObject, range: number, query: TargetQuery | undefined): { radius: number; accept: (o: SimObject) => boolean } {
    const world = rt.world();
    const extra = query?.filter;
    // a unit in an enclosing garrison shoots from the best fire point, up to the building's radius from its middle (the weapon test measures from that point)
    const carrier = obj.containedBy === null ? undefined : world.get(obj.containedBy);
    const reach = carrier?.slots.garrison?.bestFirePosition === undefined ? 0 : boundingCircleRadius(carrier.geometry);
    // 2050: a unit with a kind-target weapon (the Auger's drill, the Phalanx's hammer) judges reach from the edge of the victim, since the middle of a structure is out of a short weapon's reach
    // while its wall is not; a unit without one searches exactly as before.
    const weapons = weaponsOf(obj);
    const kindReach = weapons !== undefined && WEAPON_SLOTS.some((s) => hasKindTarget(weapons.def(s)));
    return {
      radius: range + reach + (kindReach ? KIND_ACQUIRE_REACH : 0),
      accept: (o) => canAutoTarget(rt, obj, o) && (extra === undefined || extra(o)) && (!kindReach || circleDistance2d(obj, o) <= range + reach),
    };
  }
  const find = (obj: SimObject, range: number, query?: TargetQuery): SimObject | null => {
    const { radius, accept } = search(obj, range, query);
    return rt.world().services.partition.closest(obj.pos, radius, 'center2d', accept);
  };
  return {
    find,
    findRanked(obj: SimObject, range: number, query?: TargetQuery): SimObject | null {
      if (!is2050(obj)) return find(obj, range, query); // every other ruleset: the nearest, at the cost it always had
      const { radius, accept } = search(obj, range, query);
      return rankThreat(obj, rt.world().services.partition.inRange(obj.pos, radius, 'center2d', accept));
    },
  };
}
