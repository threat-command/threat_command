// The mission's world state (docs/plans/campaign.md section 3): the record the kernel keeps as `ws.mission`, its hash and the read-only view of it.
// Plain data only, so a checkpoint saves it as it is. Written by the `mission.*` handlers and `placeMission` only.
// persist-file: transient - pure helpers over the state record; the record itself lives in the kernel (`ws.mission`)

import type { CompiledMission, ObjectiveState } from '@threat-command/packs/sim';
import type { HashWriter, MissionView, MissionWorldState } from '../contracts';

/** The state a mission starts in: objectives at their start state, one empty team per start group and per spawned team (a name used twice is one team). */
export function initialMissionState(spec: CompiledMission): MissionWorldState {
  const teams: MissionWorldState['teams'] = [];
  for (const id of [...spec.units.map((g) => g.team), ...spec.teams.map((t) => t.id), ...(spec.objects ?? []).map((o) => o.team)]) {
    if (!teams.some((t) => t.id === id)) teams.push({ id, members: [] });
  }
  // timers exist in the state only when the mission declares some, so every other mission's state (and hash, and checkpoint) is what it was
  return { objectives: spec.objectives.map((o) => ({ id: o.id, state: o.start })), teams, ended: null, ...(spec.timers === undefined || spec.timers.length === 0 ? {} : { timers: [] }) };
}

const OBJECTIVE_CODE: Record<ObjectiveState, number> = { hidden: 0, active: 1, complete: 2, failed: 3 };

/** Folds the state into the world hash (the caller writes the tag and the mission's own hash first). */
export function writeMissionState(h: HashWriter, state: MissionWorldState): void {
  h.u32(state.objectives.length);
  for (const o of state.objectives) h.u8(OBJECTIVE_CODE[o.state]);
  h.u32(state.teams.length);
  for (const t of state.teams) {
    h.u32(t.members.length);
    for (const id of t.members) h.u32(id);
  }
  h.u8(state.ended === null ? 0 : state.ended === 'win' ? 1 : 2);
  if (state.timers !== undefined) {
    h.u8(0x74);
    h.u32(state.timers.length);
    for (const t of state.timers) { h.str(t.id); h.u32(t.end); }
  }
}

/** A team that has had members and has no more than `left` of them live (the `teamDestroyed` condition). */
export const teamWrecked = (members: number, live: number, left = 0): boolean => members > 0 && live <= left;

/** A counted objective's progress: how many of the `teamDestroyed` hold in the `atLeast` that sets its flag, and how many the flag needs. Undefined when this difficulty has no such trigger. */
function tallyOf(spec: CompiledMission, state: MissionWorldState, flag: string, live: (id: number) => boolean): { done: number; need: number } | undefined {
  const c = spec.triggers.find((t) => t.do.some((a) => a.type === 'setFlag' && a.name === flag))?.when[0];
  if (c?.type !== 'atLeast') return undefined;
  const done = c.of.filter((x) => {
    if (x.type !== 'teamDestroyed') return false;
    const members = teamMembersOf(state, x.team);
    return teamWrecked(members.length, members.filter(live).length, x.left);
  }).length;
  return { done, need: c.count };
}

/** What the rest of the world reads (`World.mission()`): a copy, so a reader cannot change the state. `live` says whether an object is still standing (a counted objective asks). */
export function missionViewOf(spec: CompiledMission, state: MissionWorldState, live: (id: number) => boolean): MissionView {
  return {
    id: spec.id,
    objectives: state.objectives.map((o) => {
      const flag = spec.objectives.find((s) => s.id === o.id)?.tally;
      const tally = flag === undefined ? undefined : tallyOf(spec, state, flag, live);
      return { id: o.id, state: o.state, ...(tally === undefined ? {} : { tally }) };
    }),
    ended: state.ended,
    ...(state.timers === undefined ? {} : { timers: state.timers.map((t) => ({ id: t.id, end: t.end })) }),
  };
}

/** The ids recorded for a team (empty when it has none yet or the mission has no such team). */
export const teamMembersOf = (state: MissionWorldState, team: string): readonly number[] => state.teams.find((t) => t.id === team)?.members ?? [];
