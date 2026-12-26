// 2.2 Rail Ghosts' scripted orders for slot 1 (content/campaign/act2/rail-ghosts.json): the strike group goes down the central road to the roundhouse and waits in a line's cutting, outside
// the signal tower's ring, for the train it means to take. The road from the drop to the roundhouse is the only way that keeps clear of the map's neutral Drone Towers and Misfire Cannons.
import type { Run } from './missionHost';
import { order, owned } from './missionDriver';
import type { Pt } from './missionDriver';

export type Line = 'e' | 'w';
/** The cuttings (areas of the mission file) and the signal towers (rings of 500), the drop, and the spot on the central road the group passes through. */
export const CUT: Record<Line, Pt> = { e: { x: 3450, y: 2850 }, w: { x: 2550, y: 2850 } };
export const TOWER: Record<Line, Pt> = { e: { x: 4150, y: 2900 }, w: { x: 1850, y: 2900 } };
export const RING = 500;
export const DROP: Pt = { x: 3000, y: 800 };
export const ROAD: Pt = { x: 3000, y: 2400 };
/** A corner no train or garrison comes near, for the player who hides. */
export const HIDE: Pt = { x: 3000, y: 5000 };

/** The trains' lines and departure seconds, in the file's order. */
export const TIMETABLE: { line: Line; at: number }[] = [
  { line: 'e', at: 90 }, { line: 'w', at: 150 }, { line: 'e', at: 210 }, { line: 'w', at: 270 }, { line: 'e', at: 330 }, { line: 'w', at: 390 }, { line: 'e', at: 450 }, { line: 'w', at: 510 },
];

/** Slot 1's strike group (everything but the Caravan). */
export const strike = (run: Run) => owned(run, 1).filter((o) => !o.template.kinds.includes('structure') && o.template.id !== 'u2050.Caravan');
/** The Caravan, packed or not (an unpacked one is a Cache). */
export const caravan = (run: Run) => owned(run, 1).filter((o) => o.template.id === 'u2050.Caravan' || o.template.id === 'u2050.Cache');
/** The Kiln's Haulers alive. */
export const haulers = (run: Run) => owned(run, 2).filter((o) => o.template.id === 'u2050.Hauler');

/** The cutting the group stands in, by the second it is left for the next: `from` is the game second each stop starts. */
export interface RailPlan { stops: { line: Line; from: number }[] }
/** Easy's win: the east line's trains at 1:30, 3:30 and 5:30. */
export const EASY_PLAN: RailPlan = { stops: [{ line: 'e', from: 0 }] };

/** Moves the strike group down the road, then attack-moves it to the plan's current cutting, re-sent every 5 s so units that fought on come back to it. */
export function driveRail(run: Run, tick: number, plan: RailPlan): void {
  if (tick % 150 !== 0) return;
  const sec = tick / 30;
  const ids = strike(run).map((o) => o.id);
  if (sec < 30) { order(run, ids, ROAD, 'move'); return; }
  const stop = [...plan.stops].reverse().find((s) => sec >= s.from) ?? plan.stops[0]!;
  order(run, ids, CUT[stop.line], 'attackMove');
}

/** Packs the Cache into a Caravan (the same command the panel's button sends). */
export function packCache(run: Run): void {
  for (const c of caravan(run).filter((o) => o.template.id === 'u2050.Cache')) run.host.handle({ t: 'command', command: { type: 'specialPower', player: 1, objects: [c.id], power: 'u2050.Ability_CachePack' } as never });
}

/** The other way to lose: the group runs to the south yard, the Cache packs and follows once it is a Caravan (6 s), and they stay there until the timetable ends. */
export function driveHide(run: Run, tick: number): void {
  if (tick === 0) { packCache(run); order(run, strike(run).map((o) => o.id), HIDE); }
  if (tick === 300) order(run, caravan(run).map((o) => o.id), HIDE);
}
