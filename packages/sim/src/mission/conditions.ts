// The mission conditions this landing has (docs/plans/campaign.md section 2). Each reads the world through the director's read-only view, as it was at the start of
// the tick, plus the director's own flags. Pure: no writes, no rng.
// persist-file: transient - pure functions over the view and the director's record

import type { CompiledMission, Condition } from '@threat-command/packs/sim';
import { hasStatus } from '../core/status';
import { TICKS_PER_SECOND } from '../contracts';
import type { BitWords, MissionDirectorCtx, ObjectId, ObjectView } from '../contracts';
import { kindsCountForVictory } from '../victory';
import { teamWrecked } from './state';

/** A player's kill count as the director last saw it, and the tick it last rose (`noKills`). */
export interface KillWatch { player: number; count: number; since: number }

/** What the conditions read besides the world: the flags the triggers have set, and the kill watches (present only in a mission with a `noKills`). */
export interface ConditionState { readonly flags: readonly string[]; readonly kills?: readonly KillWatch[] }

const down = (o: ObjectView): boolean => hasStatus(o.status as unknown as BitWords, 'destroyed') || hasStatus(o.status as unknown as BitWords, 'dying');

/**
 * What a `standing` or `pingStanding` names: with `player`, the player's objects that keep it in the game, as the victory service counts them (`countsForVictory`),
 * in ascending id; with `team`, the team's live members, in the order recorded.
 */
export function standingOf(world: MissionDirectorCtx['world'], named: { player?: number; team?: string }): ObjectView[] {
  if (named.team !== undefined) {
    const members: ObjectView[] = [];
    for (const id of world.teamMembers?.(named.team) ?? []) {
      const o = world.get(id);
      if (o !== undefined && !down(o)) members.push(o);
    }
    return members;
  }
  return named.player === undefined ? [] : world.objectsOf(named.player).filter((o) => !down(o) && kindsCountForVictory(o.template.kinds));
}

/** Every condition in a list, the ones inside `not` and `any` included, each after the one that holds it. */
export function allConditions(list: readonly Condition[]): Condition[] {
  const out: Condition[] = [];
  for (const c of list) {
    out.push(c);
    if (c.type === 'not') out.push(...allConditions([c.of]));
    else if (c.type === 'any' || c.type === 'atLeast' || c.type === 'all') out.push(...allConditions(c.of));
  }
  return out;
}

/** The live objects among `ids` (a team's recorded members), in the order recorded. */
export function liveMembers(world: Pick<MissionDirectorCtx['world'], 'get'>, ids: readonly ObjectId[]): ObjectId[] {
  const live: ObjectId[] = [];
  for (const id of ids) {
    const o = world.get(id);
    if (o !== undefined && !down(o)) live.push(id);
  }
  return live;
}

/** Kinds that are not a thing standing in the world: a shell or missile in flight, a wreck, a prop. `areaHas` does not count them. */
const NOT_STANDING = ['projectile', 'smallMissile', 'artilleryShell', 'ballisticMissile', 'wreck', 'prop'];

/** Live, finished, standing objects among `objects` whose position lies inside the circle (aircraft overhead count: the test is on the map plane). */
function countInside(objects: readonly ObjectView[], area: { x: number; y: number; r: number }): number {
  let n = 0;
  for (const o of objects) {
    if (down(o) || hasStatus(o.status as unknown as BitWords, 'underConstruction')) continue;
    if (o.template.kinds.some((k) => NOT_STANDING.includes(k))) continue;
    const dx = o.pos.x - area.x;
    const dy = o.pos.y - area.y;
    if (dx * dx + dy * dy <= area.r * area.r) n++;
  }
  return n;
}

/** The instantaneous test of an `areaHas`: what the condition says before any `forSeconds`. */
export function areaHasNow(c: Extract<Condition, { type: 'areaHas' }>, ctx: MissionDirectorCtx, spec: CompiledMission): boolean {
  const world = ctx.world;
  const area = spec.areas.find((a) => a.id === c.area);
  if (area === undefined) return false;
  if (c.team !== undefined) {
    const members: ObjectView[] = [];
    for (const id of world.teamMembers?.(c.team) ?? []) {
      const o = world.get(id);
      if (o !== undefined) members.push(o);
    }
    return countInside(members, area) >= c.count;
  }
  if (c.player === undefined) return false;
  const mine = c.template === undefined ? world.objectsOf(c.player) : world.objectsOf(c.player).filter((o) => o.template.id === c.template);
  return countInside(mine, area) >= c.count;
}

/** The instantaneous test of an `owns`: what the condition says before any `forSeconds`. With `team`, the team's live, finished members the player owns now (a captured member counts for its new owner). */
export function ownsNow(c: Extract<Condition, { type: 'owns' }>, ctx: MissionDirectorCtx): boolean {
  const world = ctx.world;
  const finished = (o: ObjectView): boolean => !down(o) && !hasStatus(o.status as unknown as BitWords, 'underConstruction');
  let n = 0;
  if (c.team !== undefined) {
    for (const id of world.teamMembers?.(c.team) ?? []) {
      const o = world.get(id);
      if (o !== undefined && o.owner === c.player && finished(o)) n++;
    }
    return n >= c.count;
  }
  // live and finished: a structure still under construction does not count
  for (const o of world.objectsOf(c.player)) if (finished(o) && (o.template.id === c.template || (c.packed === true && world.packedAs?.(o.id) === c.template))) n++;
  return n >= c.count;
}

/** The instantaneous test of a `brownout`: the player's flag as the tick starts, whatever the deficit (`brownOut`). What the condition says before any `forSeconds`. */
export function brownoutNow(c: Extract<Condition, { type: 'brownout' }>, ctx: MissionDirectorCtx): boolean {
  return ctx.world.players[c.player]?.brownOut === true; // a timed one is judged by the director, which keeps its hold (director.ts)
}

export function holds(c: Condition, ctx: MissionDirectorCtx, st: ConditionState, spec: CompiledMission): boolean {
  const world = ctx.world;
  switch (c.type) {
    case 'time':
      return ctx.tick >= c.atLeast * TICKS_PER_SECOND;
    case 'brownout':
      return brownoutNow(c, ctx); // a timed one is judged by the director, which keeps its hold (director.ts); nested in any/not/atLeast the validator refuses it
    case 'owns':
      return ownsNow(c, ctx); // a timed one is judged by the director, which keeps its hold (director.ts); nested in any/not the validator refuses it
    case 'teamDestroyed': {
      const members = world.teamMembers?.(c.team) ?? [];
      return teamWrecked(members.length, liveMembers(world, members).length, c.left);
    }
    case 'playerDefeated':
      return world.victory.isDefeated(c.player);
    case 'objective':
      return world.mission?.()?.objectives.find((o) => o.id === c.id)?.state === c.is;
    case 'flag':
      return st.flags.includes(c.name);
    case 'not':
      return !holds(c.of, ctx, st, spec);
    case 'any':
      return c.of.some((x) => holds(x, ctx, st, spec));
    case 'areaHas':
      return areaHasNow(c, ctx, spec); // a timed one is judged by the director, which keeps its hold (director.ts); nested in any/not the validator refuses it
    case 'all':
      return c.of.every((x) => holds(x, ctx, st, spec)); // the director keeps its hold (director.ts); the validator lets it stand only at the top of a "when"
    case 'atLeast':
      return c.of.filter((x) => holds(x, ctx, st, spec)).length >= c.count; // pure: a timed condition inside is refused by the validator
    case 'timerDone': {
      const timer = world.mission?.()?.timers?.find((t) => t.id === c.timer);
      return timer !== undefined && ctx.tick >= timer.end;
    }
    case 'standing': {
      const n = standingOf(world, c).length;
      return n >= 1 && n <= c.atMost;
    }
    case 'noKills': {
      // the director moves the watch on before any trigger is checked (director.ts)
      const watch = st.kills?.find((k) => k.player === c.player);
      return watch !== undefined && ctx.tick - watch.since >= Math.round(c.forSeconds * TICKS_PER_SECOND);
    }
  }
}
