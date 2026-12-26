// The scripted player for the finale "Restore" (docs/plans/campaign-act4.md section 2, MF): the autopilot builds and fights for slot 1, and this driver gives the orders it does not
// know, as a person would give them: the armed units go to the relay hall at about 1:15 (the optional relay objective), and once both feeds are down the army attack-moves at the core.
import type { Run } from './missionHost';
import { objectiveStates, order, owned } from './missionDriver';
export const ID = 'restore';

/** The relay hall (area `relay` in the mission) and the core (area `core`), as the mission places them. */
export const RELAY = { x: 1987.1, y: 2611.2 };
export const CORE = { x: 3000, y: 5500 };
/** 1:15 in ticks: the starting group reaches the relay hall about then (plan section 2, first minute). */
export const RELAY_AT = 2250;
/** The army is re-sent at the core this often once the feeds are down. */
const PUSH_EVERY = 900;

/** Slot 1's armed units: what the driver sends. */
const armed = (run: Run): number[] => owned(run, 1).filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack')).map((o) => o.id);

/** The tick each run last sent the army at the core (per run, so two runs in one file do not share it). */
const lastPush = new WeakMap<Run, number>();

/** Called every tick: the relay order once at 1:15, then the army at the core whenever both feeds are down (every 30 seconds). */
export function driveRestore(run: Run, tick: number): void {
  if (tick === RELAY_AT) order(run, armed(run), RELAY, 'attackMove');
  if (tick >= RELAY_AT && objectiveStates(run)['feeds'] === 'complete' && tick - (lastPush.get(run) ?? -Infinity) >= PUSH_EVERY) {
    lastPush.set(run, tick);
    order(run, armed(run), CORE, 'attackMove');
  }
}
