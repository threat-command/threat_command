// The mission director (docs/plans/campaign.md section 3). WU0 pinned the entry points; WU A built them.

import type { CompiledMission } from '@threat-command/packs/sim';
import type { World } from '../contracts';
import { setOverrideTheft } from '../combat/override';
import { createObjects, createUnits } from './place';

export { createMissionDirector, DIRECTOR_SALT } from './director';
export { registerMissionHandlers } from './handlers';
export { initialMissionState, missionViewOf, teamMembersOf, writeMissionState } from './state';

/**
 * Start placement: creates each `units` group of the mission and records the team ids. Runs after `startSkirmish`, in setup, the way `spawnMapObjects` does; a load
 * rebuilds the world through the same path before it restores. Does nothing for a world without a mission.
 */
export function placeMission(world: World): void {
  const spec: CompiledMission | undefined = world.missionSpec;
  const state = world.missionState;
  if (spec === undefined || state === undefined) return;
  // the theft switch is the mission's own (`setup.overrideTheft`); a mission without it writes nothing, so its hash is as before. A load restores the ledger over this.
  if (spec.setup.overrideTheft !== undefined) setOverrideTheft(world, spec.setup.overrideTheft);
  // the map's neutral objects this mission leaves out (the map's objects are spawned before this runs); destroyed, not killed: nothing of them happens in the match
  for (const w of spec.without ?? []) {
    for (const o of world.objects()) if (o.owner === 0 && o.template.id === w.template && (o.pos.x - w.at[0]) * (o.pos.x - w.at[0]) + (o.pos.y - w.at[1]) * (o.pos.y - w.at[1]) < 1) world.destroy(o.id);
  }
  // exact-point objects first (a structure is complete and a power source powers a defence placed with it), then the unit groups.
  // A `later` object is not placed here: its team's `placeObjects` places it mid-mission (campaign act 3, A5).
  for (const o of spec.objects ?? []) {
    if (o.later === true) continue;
    const record = state.teams.find((t) => t.id === o.team);
    if (record === undefined || world.players[o.owner] === undefined) continue;
    record.members.push(...createObjects(world, [o]));
  }
  for (const group of spec.units) {
    const record = state.teams.find((t) => t.id === group.team);
    if (record === undefined || world.players[group.owner] === undefined) continue;
    record.members.push(...createUnits(world, spec, group.owner, group.at, group.units));
  }
}
