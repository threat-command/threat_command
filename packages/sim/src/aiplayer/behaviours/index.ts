// What a script does to a team: the orders (`TEAM_GUARD_AREA`, `TEAM_HUNT`, `TEAM_ATTACK_AREA`, the approach paths, stop, merge, move towards an object type) as commands to the
// members. A team is the AI's own bookkeeping (a list of object ids); its units hold the orders themselves, in their unit AI states (`ai/states/hunt.ts`, `guardArea.ts`, the M4
// states). Ports `ScriptActions.cpp` `doTeamGuardArea` 1970, `doTeamHunt` 2009, `doTeamAttackArea` 1411, `doTeamFollowSkirmishApproachPath` 1680,
// `doTeamMoveToSkirmishApproachPath` 1743, `doTeamStop` 4561, `doMergeTeamIntoTeam` 3159, `doTeamMoveTowardsNearestObjectType` 5240. Docs: docs/components/ai-teams.md.

import type { ObjectId, ObjectView, Vec2 } from '../../contracts';
import { closestOnPath, walkPath } from '../world';
import { pointInPolygon } from '../../map/areas';
import type { AiPlayer } from '../player';
import type { TeamInstance } from '../state';
import { typeIds } from '../conditions';
import { areaPolygon } from '../world';
import type { AreaToken } from '../../contracts';
import { hasObjectives, LANE_MEMO_TICKS, leastExposedLane, stagingWaypoint } from '../doctrine/objectives';
import { GUN_MARGIN } from '../doctrine/taps';

export type TeamRef = TeamInstance | 'default';

/** The ids of the team's live members that can take orders (they have a unit AI), ascending. */
function orderable(ai: AiPlayer, team: TeamRef): ObjectId[] {
  return ai.teams.membersOf(team).filter((o) => o.slots.ai !== undefined).map((o) => o.id);
}

function centroid(members: readonly ObjectView[]): Vec2 | null {
  if (members.length === 0) return null;
  let x = 0;
  let y = 0;
  for (const o of members) {
    x += o.pos.x;
    y += o.pos.y;
  }
  return { x: x / members.length, y: y / members.length };
}

export function teamGuardArea(ai: AiPlayer, team: TeamRef, area: string | null): void {
  const ids = orderable(ai, team);
  if (ids.length === 0 || area === null) return;
  ai.issue({ type: 'guardArea', player: ai.player, objects: ids, area }, team);
  ai.teams.ordered(team);
}

/** `teamAttackCommonTarget` of the team's template: only a real team instance has one (the default team has none). */
const commonTarget = (ai: AiPlayer, team: TeamRef): boolean => team !== 'default' && ai.teams.def(team).attackCommonTarget === true;

export function teamHunt(ai: AiPlayer, team: TeamRef): void {
  const ids = orderable(ai, team);
  if (ids.length === 0) return;
  ai.issue(commonTarget(ai, team) ? { type: 'hunt', player: ai.player, objects: ids, commonTarget: true } : { type: 'hunt', player: ai.player, objects: ids }, team);
  ai.teams.ordered(team);
}

export function teamAttackArea(ai: AiPlayer, team: TeamRef, area: string | null): void {
  const ids = orderable(ai, team);
  if (ids.length === 0 || area === null) return;
  ai.issue(commonTarget(ai, team) ? { type: 'attackArea', player: ai.player, objects: ids, area, commonTarget: true } : { type: 'attackArea', player: ai.player, objects: ids, area }, team);
  ai.teams.ordered(team);
}

/**
 * The labelled approach path to the enemy's start (`Center2`, `Flank2`, ...): the label with the enemy's start index plus one. `team` picks the enemy (its weighted target, 2050). On a map with a
 * capturable structure (O10c), the lane the map offers for that enemy with the least path inside the guns' reach replaces the script's (`leastExposedLane`). The choice is made at the team's first
 * order for the enemy and kept on the team (`lane`) while orders along it keep coming within `LANE_MEMO_TICKS`, so the follow after the move, a wave that is ordered again, and a structure that
 * changes hands in between never move a march to another lane. A new enemy, or a long pause, chooses again.
 */
function approachLabel(ai: AiPlayer, label: string, team: TeamRef, mid: Vec2): string | null {
  const start = ai.enemy.startIndexOf(ai.enemy.waveTarget(team));
  if (start < 0) return null;
  if (!hasObjectives(ai)) return `${label}${start + 1}`;
  const kept = team === 'default' ? undefined : team.lane;
  if (kept !== undefined && kept.target === start + 1 && kept.role === label && ai.tick - kept.tick <= LANE_MEMO_TICKS) {
    kept.tick = ai.tick;
    return kept.label;
  }
  const lane = leastExposedLane(ai, label, start + 1, mid, GUN_MARGIN);
  if (team !== 'default') team.lane = { target: start + 1, role: label, label: lane, tick: ai.tick };
  return lane;
}

/** `SKIRMISH_FOLLOW_APPROACH_PATH`: follow the enemy's approach path from the waypoint nearest the team's middle. */
export function teamFollowApproachPath(ai: AiPlayer, team: TeamRef, label: string, asGroup: boolean, attack = false): void {
  const ids = orderable(ai, team);
  const members = ai.teams.membersOf(team);
  const mid = centroid(members);
  const path = mid === null ? null : approachLabel(ai, label, team, mid);
  if (ids.length === 0 || mid === null || path === null) return;
  const way = closestOnPath(ai.w, path, mid);
  if (way === undefined) return;
  // EA `checkBridges` (ScriptActions.cpp:1728): a broken bridge on the way is queued for a dozer, and the order is given all the same
  const first = ids.length > 0 ? ai.w.get(ids[0] as number) : undefined;
  if (first !== undefined) ai.bridges.checkBridges(first, walkPath(ai.w, way));
  ai.issue({ type: 'followPath', player: ai.player, objects: ids, path, asGroup, ...(attack ? { attack: true } : {}) }, team);
  ai.teams.ordered(team);
}

/** `SKIRMISH_MOVE_TO_APPROACH_PATH`: move to the waypoint of the enemy's approach path nearest the team's middle. */
export function teamMoveToApproachPath(ai: AiPlayer, team: TeamRef, label: string, attack = false): void {
  const ids = orderable(ai, team);
  const mid = centroid(ai.teams.membersOf(team));
  const path = mid === null ? null : approachLabel(ai, label, team, mid);
  if (ids.length === 0 || mid === null || path === null) return;
  const to = stagingWaypoint(ai, path, mid, GUN_MARGIN); // the nearest waypoint, or the nearest one outside the guns' reach when that one is inside it (O10c)
  if (to === undefined) return;
  ai.issue({ type: attack ? 'attackMove' : 'move', player: ai.player, objects: ids, to }, team);
  ai.teams.ordered(team);
}

/** `TEAM_STOP` and `TEAM_STOP_AND_DISBAND` (the units go back to the default team, free to be recruited). */
export function teamStop(ai: AiPlayer, team: TeamRef, disband: boolean): void {
  const ids = orderable(ai, team);
  if (ids.length > 0) {
    ai.issue({ type: 'stop', player: ai.player, objects: ids }, team);
    ai.teams.ordered(team);
  }
  if (disband && team !== 'default') {
    team.recruitable = true;
    ai.teams.merge(team, 'default');
  }
}

export function teamMergeInto(ai: AiPlayer, src: TeamRef, dst: TeamRef): void {
  if (src === 'default' || src === dst) return;
  ai.teams.merge(src, dst);
}

/** `TEAM_MOVE_TOWARDS_NEAREST_OBJECT_TYPE`: the nearest object of a type (or of an object list) inside an area, from the team's first member. */
export function teamMoveTowardsNearestObjectType(ai: AiPlayer, team: TeamRef, type: string, area: AreaToken | undefined): void {
  const ids = orderable(ai, team);
  const members = ai.teams.membersOf(team);
  const first = members[0];
  if (ids.length === 0 || first === undefined) return;
  const poly = area === undefined ? null : areaPolygon(ai, area);
  const wanted = typeIds(ai, type);
  let best: ObjectView | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const o of ai.w.objects()) {
    if (!wanted.includes(o.template.id)) continue;
    if (poly !== null && !pointInPolygon(o.pos, poly)) continue;
    const d = (o.pos.x - first.pos.x) * (o.pos.x - first.pos.x) + (o.pos.y - first.pos.y) * (o.pos.y - first.pos.y);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  if (best === null) return;
  ai.issue({ type: 'move', player: ai.player, objects: ids, to: { x: best.pos.x, y: best.pos.y } }, team);
  ai.teams.ordered(team);
}

export function teamApplyAttackPriority(ai: AiPlayer, team: TeamRef, set: string | null): void {
  const ids = orderable(ai, team);
  if (ids.length === 0) return;
  ai.issue({ type: 'setAttackPriority', player: ai.player, objects: ids, set });
}

