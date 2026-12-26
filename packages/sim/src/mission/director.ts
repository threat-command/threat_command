// The mission director (docs/plans/campaign.md section 3). A sim step-0 actor in its own kernel slot (`ws.director`), not a `Controller`: it acts for every player.
// It reads the world only through the read-only view, issues its commands through `ctx.issue` (source 'ai', applied first in step 1, in issue order), and keeps what it
// changes in one record that a checkpoint saves and `writeHash` folds into `controllersHash()`.
//
// Each tick: held orders first (an `orderTeam` that waited for its team), then each trigger in file order that has not fired: when all its conditions hold, it
// fires, once, and its actions run in order. World state, objective states included, is read as it was at the start of the tick (commands apply in step 1);
// flags set by an earlier trigger are seen by later triggers in the same tick.

import type { CompiledMission } from '@threat-command/packs/sim';
import type { HashWriter, MissionDirector, MissionDirectorCtx, World } from '../contracts';
import { withState } from '../persist/registry';
import { issueOrder, runAction } from './actions';
import type { DirectorState } from './actions';
import type { Condition } from '@threat-command/packs/sim';
import { TICKS_PER_SECOND } from '../contracts';
import { allConditions, areaHasNow, brownoutNow, holds, ownsNow } from './conditions';

type TimedArea = Extract<Condition, { type: 'areaHas' | 'owns' | 'brownout' | 'all' }> & { forSeconds: number };
/** A hold: a top-level `areaHas`, `owns`, `brownout` or `all` with `forSeconds`. */
const timedArea = (c: Condition): c is TimedArea => (c.type === 'areaHas' || c.type === 'owns' || c.type === 'brownout' || c.type === 'all') && c.forSeconds !== undefined;
const nowHolds = (c: TimedArea, ctx: MissionDirectorCtx, st: DirectorState, spec: CompiledMission): boolean => {
  if (c.type === 'all') return holds(c, ctx, st, spec);
  if (c.type === 'owns') return ownsNow(c, ctx);
  if (c.type === 'brownout') return brownoutNow(c, ctx);
  return areaHasNow(c, ctx, spec);
};

/** Mixed into the world seed for the director's own rng stream. No `controllerSeed(player)` equals it (a test walks the players). */
export const DIRECTOR_SALT = 0x6d697373;

/** The players a `noKills` names anywhere in the mission's triggers (inside `not` and `any` too), in slot order. */
function noKillsPlayers(spec: CompiledMission): number[] {
  const players = spec.triggers.flatMap((t) => allConditions(t.when)).flatMap((c) => (c.type === 'noKills' ? [c.player] : []));
  return [...new Set(players)].sort((a, b) => a - b);
}

/** Builds the director of the world's compiled mission. It keeps no reference to the world: the mission is copied out once, and everything else comes from `ctx.world`. */
export function createMissionDirector(world: World): MissionDirector {
  const spec: CompiledMission | undefined = world.missionSpec;
  if (spec === undefined) throw new Error('createMissionDirector: the world has no mission (SimConfig.mission)');
  const st: DirectorState = { fired: [], flags: [], held: [] };
  // the record of holds exists only when a trigger lists a timed areaHas, owns or brownout (its hash bytes and checkpoint field are then written; otherwise nothing changes)
  if (spec.triggers.some((t) => t.when.some(timedArea))) st.holds = [];
  // a kill watch for each player a noKills names, only then (as with the holds): from the mission's first tick, when nobody has killed anything yet
  const watched = noKillsPlayers(spec);
  if (watched.length > 0) st.kills = watched.map((player) => ({ player, count: 0, since: world.tick }));

  /** Moves the trigger's timed conditions on by this tick: a hold begins when the test first holds (and starts its shown timer), and breaks the tick it fails (and clears it). */
  const updateHolds = (trigger: CompiledMission['triggers'][number], ctx: MissionDirectorCtx): void => {
    const holding = st.holds;
    if (holding === undefined) return;
    trigger.when.forEach((c, index) => {
      if (!timedArea(c)) return;
      const at = holding.findIndex((h) => h.trigger === trigger.id && h.index === index);
      if (nowHolds(c, ctx, st, spec)) {
        if (at >= 0) return;
        holding.push({ trigger: trigger.id, index, since: ctx.tick });
        if (c.timer !== undefined) ctx.issue({ type: 'mission.timer', player: 0, timer: c.timer, seconds: c.forSeconds });
      } else if (at >= 0) {
        holding.splice(at, 1);
        if (c.timer !== undefined) ctx.issue({ type: 'mission.timer', player: 0, timer: c.timer, seconds: null });
        // a hold over several tests says which one broke it, where the mission names a line for it
        const failed = c.type === 'all' ? c.of.find((x) => !holds(x, ctx, st, spec)) : undefined;
        if (failed !== undefined && (failed.type === 'owns' || failed.type === 'areaHas') && failed.brokenSay !== undefined) ctx.emit({ type: 'missionSay', line: failed.brokenSay });
      }
    });
  };
  const holdDone = (trigger: CompiledMission['triggers'][number], index: number, c: TimedArea, tick: number): boolean => {
    const h = st.holds?.find((x) => x.trigger === trigger.id && x.index === index);
    return h !== undefined && tick >= h.since + Math.round(c.forSeconds * TICKS_PER_SECOND);
  };

  return withState({
    step(ctx: MissionDirectorCtx): void {
      if (ctx.world.mission?.()?.ended != null) return; // the mission is over: nothing left to decide
      // orders that waited for their team; the ones still waiting stay, in order
      const waiting: DirectorState['held'] = [];
      for (const held of st.held) if (issueOrder(ctx, spec, held) === 'wait') waiting.push(held);
      st.held.length = 0;
      st.held.push(...waiting);
      // a player's kill count that rose since the last tick restarts its quiet spell
      for (const watch of st.kills ?? []) {
        const count = ctx.world.players[watch.player]?.kills ?? 0;
        if (count !== watch.count) { watch.count = count; watch.since = ctx.tick; }
      }
      for (const trigger of spec.triggers) {
        if (st.fired.includes(trigger.id)) continue;
        updateHolds(trigger, ctx); // before the check below: `every` stops at the first false condition, and a hold listed after it must still reset
        if (!trigger.when.every((c, i) => (timedArea(c) ? holdDone(trigger, i, c, ctx.tick) : holds(c, ctx, st, spec)))) continue;
        st.fired.push(trigger.id);
        if (st.holds !== undefined) st.holds = st.holds.filter((h) => h.trigger !== trigger.id);
        const spawned: string[] = [];
        for (const action of trigger.do) runAction(action, ctx, spec, st, spawned);
      }
    },
    writeHash(h: HashWriter): void {
      h.u32(st.fired.length);
      for (const id of st.fired) h.str(id);
      h.u32(st.flags.length);
      for (const f of st.flags) h.str(f);
      h.u32(st.held.length);
      for (const o of st.held) {
        h.str(o.team); h.str(o.order); h.str(o.to);
        if (o.via !== undefined) { h.u8(0x76); h.u32(o.via.length); for (const v of o.via) h.str(v); } // a route, written only when the order has one
      }
      if (st.holds !== undefined) { h.u8(0x68); h.u32(st.holds.length); for (const x of st.holds) { h.str(x.trigger); h.u32(x.index); h.u32(x.since); } } // written only by a mission with a timed areaHas or owns
      if (st.kills !== undefined) { h.u8(0x6b); h.u32(st.kills.length); for (const k of st.kills) { h.u32(k.player); h.u32(k.count); h.u32(k.since); } } // written only by a mission with a noKills
    },
  }, st);
}
