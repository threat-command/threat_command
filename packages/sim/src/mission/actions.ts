// The mission actions this landing has (docs/plans/campaign.md section 2 and 3). An action changes nothing itself: it issues a command (`mission.*`, or an ordinary unit
// order for the team's owner), emits a `mission*` event, or changes the director's own record. Pure apart from those three.
// persist-file: transient - pure functions over the director's context and record

import type { Action, CompiledMission, Scaled } from '@threat-command/packs/sim';
import type { MissionDirectorCtx } from '../contracts';
import { liveMembers, standingOf } from './conditions';
import type { KillWatch } from './conditions';

/** An `orderTeam` waiting for its team to have members (it came in the same trigger as the spawn, or before it). */
export interface HeldOrder { team: string; order: 'attackMove' | 'move' | 'guard'; to: string; /** Areas to pass through first (only with `move` and `attackMove`). Present only when the order has a route. */ via?: string[] }

/** A number of seconds for the mission's difficulty. */
const scaled = (s: Scaled, spec: CompiledMission): number => (typeof s === 'number' ? s : s[spec.difficulty]);

/** The director's changing record. Plain data: a checkpoint saves it as it is. */
export interface DirectorState {
  /** Ids of the triggers that have fired, in firing order. */
  fired: string[];
  /** Flags the triggers have set, in the order set. */
  flags: string[];
  /** Orders waiting for their team, in the order held. */
  held: HeldOrder[];
  /**
   * Timed `areaHas` and `owns` holds in progress (A2, A7): the trigger, the condition's index in its `when`, and the tick the test began to hold. Present only in a mission that
   * has a timed `areaHas` or `owns`, so every other mission's record, hash and checkpoint are what they were.
   */
  holds?: HoldRecord[];
  /**
   * The kill watch of each player a `noKills` names, in slot order: its kill count as last seen and the tick it last rose (the mission's first tick until then). Present
   * only in a mission that has a `noKills`, so every other mission's record, hash and checkpoint are what they were.
   */
  kills?: KillWatch[];
}

/** A timed `areaHas` or `owns` that is holding right now. */
export interface HoldRecord { trigger: string; index: number; since: number }

/** The owner of a team: a spawned team's, else the start group's. */
const ownerOf = (spec: CompiledMission, team: string): number | undefined =>
  spec.teams.find((t) => t.id === team)?.owner ?? spec.units.find((g) => g.team === team)?.owner;

/**
 * Issues the order to the live members of the team, if it has any recorded. Returns 'issued' (or 'dead': all of them are gone, nothing to order) when the order is
 * finished, or 'wait' when the team has no members yet.
 */
export function issueOrder(ctx: MissionDirectorCtx, spec: CompiledMission, held: HeldOrder): 'issued' | 'dead' | 'wait' {
  const members = ctx.world.teamMembers?.(held.team) ?? [];
  if (members.length === 0) return 'wait';
  const owner = ownerOf(spec, held.team);
  const area = spec.areas.find((a) => a.id === held.to);
  const objects = liveMembers(ctx.world, members);
  if (objects.length === 0 || owner === undefined || area === undefined) return 'dead';
  const to = { x: area.x, y: area.y };
  if (held.order === 'guard') { ctx.issue({ type: 'guardPosition', player: owner, objects, at: to }); return 'issued'; }
  // a route: the first leg now, the rest queued behind it, all in this tick (a queued move/attackMove joins the unit's order queue)
  const legs: { x: number; y: number }[] = [];
  for (const id of held.via ?? []) {
    const via = spec.areas.find((a) => a.id === id);
    if (via === undefined) return 'dead';
    legs.push({ x: via.x, y: via.y });
  }
  legs.push(to);
  legs.forEach((leg, i) => ctx.issue({ type: held.order as 'move' | 'attackMove', player: owner, objects, to: leg, ...(i === 0 ? {} : { queue: true as const }) }));
  return 'issued';
}

/**
 * Runs one action of a trigger that fired. `spawned` lists the teams this trigger has spawned so far: an order for one of them waits for the next tick, when the
 * spawn has been applied and the ids are recorded.
 */
export function runAction(a: Action, ctx: MissionDirectorCtx, spec: CompiledMission, st: DirectorState, spawned: string[]): void {
  switch (a.type) {
    case 'spawnTeam':
      spawned.push(a.team);
      ctx.issue({ type: 'mission.spawnTeam', player: 0, team: a.team, at: a.at });
      return;
    case 'orderTeam': {
      const order: HeldOrder = { team: a.team, order: a.order, to: a.to, ...(a.via === undefined || a.via.length === 0 ? {} : { via: [...a.via] }) };
      if (spawned.includes(a.team) || issueOrder(ctx, spec, order) === 'wait') st.held.push(order);
      return;
    }
    case 'startTimer':
      ctx.issue({ type: 'mission.timer', player: 0, timer: a.timer, seconds: scaled(a.seconds, spec) });
      return;
    case 'powerCut':
      ctx.issue({ type: 'mission.powerCut', player: 0, target: a.player, seconds: scaled(a.seconds, spec) });
      return;
    case 'placeObjects':
      ctx.issue({ type: 'mission.placeObjects', player: 0, team: a.team });
      return;
    case 'camera': {
      const area = spec.areas.find((x) => x.id === a.to);
      if (area !== undefined) ctx.emit({ type: 'missionCamera', x: area.x, y: area.y });
      return;
    }
    case 'ping': {
      const area = spec.areas.find((x) => x.id === a.to);
      if (area !== undefined) ctx.emit({ type: 'missionPing', x: area.x, y: area.y });
      return;
    }
    case 'pingStanding':
      for (const o of standingOf(ctx.world, a)) ctx.emit({ type: 'missionPing', x: o.pos.x, y: o.pos.y });
      return;
    case 'objective':
      ctx.issue({ type: 'mission.objective', player: 0, id: a.id, state: a.state });
      return;
    case 'say':
      ctx.emit({ type: 'missionSay', line: a.line });
      return;
    case 'setFlag':
      if (!st.flags.includes(a.name)) st.flags.push(a.name);
      return;
    case 'end':
      ctx.issue({ type: 'mission.end', player: 0, result: a.result });
      return;
  }
}
