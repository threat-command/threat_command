// The `mission.*` command handlers (docs/plans/campaign.md section 3). The gate that keeps anyone but the director from issuing them is in `applyCommand`
// (`missionOnly`); these only run for a command that passed it. They are registered only in a world that has a mission, so every other world lists the same handlers as before.
// persist-file: transient - registration only; the state they change is the kernel's `ws.mission`

import { TICKS_PER_SECOND } from '../contracts';
import type { Command, PlayerIndex, World } from '../contracts';
import { createObjects, createUnits } from './place';

/** Win: slot 1 and its allies among the slot players. Lose: the slot players that are not slot 1's allies. */
function slotsOf(world: World, result: 'win' | 'lose'): PlayerIndex[] {
  const spec = world.missionSpec;
  if (spec === undefined) return [];
  const slots = spec.players.filter((p) => p.kind !== 'script').map((p) => p.slot);
  const withOne = (p: PlayerIndex): boolean => p === 1 || world.relationship(1, p) === 'allies';
  return slots.filter((p) => (result === 'win' ? withOne(p) : !withOne(p)));
}

/** Ends the running mission with this result; nothing when there is none or it has ended. */
export function endMission(w: World, result: 'win' | 'lose'): void {
  const state = w.missionState;
  if (state === undefined || state.ended !== null) return;
  state.ended = result;
  w.services.victory.declare?.(slotsOf(w, result));
}

export function registerMissionHandlers(world: World): void {
  world.registerCommandHandler('mission.spawnTeam', (w: World, c: Command) => {
    const spec = w.missionSpec;
    const state = w.missionState;
    if (c.type !== 'mission.spawnTeam' || spec === undefined || state === undefined || state.ended !== null) return;
    const team = spec.teams.find((t) => t.id === c.team);
    const record = state.teams.find((t) => t.id === c.team);
    if (team === undefined || record === undefined || w.players[team.owner] === undefined) return;
    record.members.push(...createUnits(w, spec, team.owner, c.at, team.units));
  });
  // The team's `later` objects, in file order, at their exact points (campaign act 3, A5). The validator allows one `placeObjects` per team, so nothing is recorded to say it ran.
  world.registerCommandHandler('mission.placeObjects', (w: World, c: Command) => {
    const spec = w.missionSpec;
    const state = w.missionState;
    if (c.type !== 'mission.placeObjects' || spec === undefined || state === undefined || state.ended !== null) return;
    const record = state.teams.find((t) => t.id === c.team);
    if (record === undefined) return;
    const later = (spec.objects ?? []).filter((o) => o.later === true && o.team === c.team && w.players[o.owner] !== undefined);
    record.members.push(...createObjects(w, later));
  });
  world.registerCommandHandler('mission.objective', (w: World, c: Command) => {
    const state = w.missionState;
    if (c.type !== 'mission.objective' || state === undefined || state.ended !== null) return;
    const objective = state.objectives.find((o) => o.id === c.id);
    if (objective === undefined || objective.state === c.state) return;
    objective.state = c.state;
    w.emit({ type: 'missionObjective', id: c.id, state: c.state });
  });
  world.registerCommandHandler('mission.timer', (w: World, c: Command) => {
    const state = w.missionState;
    if (c.type !== 'mission.timer' || state === undefined || state.timers === undefined || state.ended !== null) return;
    if (!(w.missionSpec?.timers ?? []).some((t) => t.id === c.timer)) return;
    if (c.seconds === null) { // the clear (a broken hold's shown timer): the timer is as it was before it started
      const at = state.timers.findIndex((t) => t.id === c.timer);
      if (at >= 0) state.timers.splice(at, 1);
      return;
    }
    const end = w.tick + Math.max(0, Math.round(c.seconds * TICKS_PER_SECOND));
    const running = state.timers.find((t) => t.id === c.timer);
    if (running === undefined) state.timers.push({ id: c.timer, end });
    else running.end = end; // starting a running timer restarts it
  });
  world.registerCommandHandler('mission.powerCut', (w: World, c: Command) => {
    const state = w.missionState;
    if (c.type !== 'mission.powerCut' || state === undefined || state.ended !== null) return;
    if (w.players[c.target] === undefined || !(c.seconds > 0)) return;
    // the Blackout's arithmetic (hack/blackout.ts): off on ticks T .. T+length-1, back on at T+length
    w.services.economy.sabotagePower(c.target, w.tick + Math.max(1, Math.round(c.seconds * TICKS_PER_SECOND)) - 1);
  });
  world.registerCommandHandler('mission.end', (w: World, c: Command) => {
    if (c.type === 'mission.end') endMission(w, c.result);
  });
}
