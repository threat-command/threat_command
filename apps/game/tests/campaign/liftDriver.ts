// 1.4 Lift's scripted orders for slot 1 (docs/plans/campaign-rework.md 2.3): the escort goes one waypoint ahead of the convoy it is leading, and holds it until the convoy has moved up.
import type { Run } from './missionHost';
import { order, owned } from './missionDriver';
import type { Pt } from './missionDriver';

export interface Waypoint extends Pt { id: string; r: number }
/** The waypoints (areas of content/campaign/act1/lift.json), by id. */
export const WP: Record<string, Waypoint> = Object.fromEntries([
  ['quay', 800, 4000, 300], ['causeway', 680, 3350, 150], ['yard', 950, 2800, 200], ['sheds', 1250, 2100, 220], ['bridgeS', 1470, 1770, 150], ['northq', 1750, 1300, 200],
  ['westq', 700, 2000, 200], ['hcauseway', 650, 1425, 150], ['headland', 1000, 900, 200], ['ecauseway', 1400, 700, 150], ['harbour', 1800, 650, 300],
].map(([id, x, y, r]) => [id as string, { id: id as string, x: x as number, y: y as number, r: r as number }]));
export type Road = 'bridge' | 'head';
/** A convoy's waypoints, quay to harbour, for each road. */
export const ROAD: Record<Road, string[]> = {
  bridge: ['quay', 'causeway', 'yard', 'sheds', 'bridgeS', 'northq', 'harbour'],
  head: ['quay', 'causeway', 'yard', 'westq', 'hcauseway', 'headland', 'ecauseway', 'harbour'],
};
export const CONVOYS = ['A', 'B', 'C'] as const;
export type Convoy = (typeof CONVOYS)[number];

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
const inside = (p: Pt, w: Waypoint): boolean => dist(p, w) <= w.r;

/** The Darts of each convoy: the 15 are made in file order, five a convoy, so the ids sorted give A, B, C. Fixed from the first look. */
const groups = new WeakMap<Run, Record<Convoy, number[]>>();
export function convoyIds(run: Run): Record<Convoy, number[]> {
  let g = groups.get(run);
  if (g === undefined) {
    const ids = owned(run, 2).filter((o) => o.template.id.endsWith('Dart')).map((o) => o.id).sort((a, b) => a - b);
    g = { A: ids.slice(0, 5), B: ids.slice(5, 10), C: ids.slice(10, 15) };
    groups.set(run, g);
  }
  return g;
}
/** The live trucks of a convoy. */
export const trucks = (run: Run, c: Convoy) => run.world.objects().filter((o) => convoyIds(run)[c].includes(o.id));
/** How many of a convoy's trucks stand in a waypoint. */
export const inWaypoint = (run: Run, c: Convoy, wp: string): number => trucks(run, c).filter((o) => inside({ x: o.pos.x, y: o.pos.y }, WP[wp]!)).length;
/** Live trucks in the harbour, all convoys. */
export const harbourCount = (run: Run): number => (['A', 'B', 'C'] as Convoy[]).reduce((n, c) => n + inWaypoint(run, c, 'harbour'), 0);

export const escortIds = (run: Run): number[] => owned(run, 1).filter((o) => !o.template.id.endsWith('Comet')).map((o) => o.id);

export interface LiftPlan {
  /** The road each convoy takes. */
  road: (c: Convoy, run: Run) => Road;
  /** The convoy the escort leads now, or undefined to hold at the quay. */
  lead: (run: Run) => Convoy | undefined;
  /** The furthest waypoint the escort goes to (index into the road), or the whole road. */
  stopAt?: string;
}

const state = new WeakMap<Run, { sent: string; wave: number }>();

/**
 * The escort's order, every half second, but a move is only sent when its waypoint changes and every 5 seconds (a route re-requested every half second never gets a unit off the mark).
 * The escort goes to the waypoint after the one the lead convoy's front truck stands in, and fights there (attack-move). The front truck is the furthest waypoint of the road with a truck of the convoy in it.
 */
export function driveLift(run: Run, tick: number, plan: LiftPlan): void {
  if (tick % 15 !== 0) return;
  const lead = plan.lead(run);
  const escort = escortIds(run);
  const st = state.get(run) ?? { sent: '', wave: 0 };
  state.set(run, st);
  let goal: string;
  if (lead === undefined) goal = 'quay';
  else {
    const road = ROAD[plan.road(lead, run)];
    let front = 0;
    road.forEach((id, i) => { if (inWaypoint(run, lead, id) > 0) front = Math.max(front, i); });
    let next = Math.min(front + 1, road.length - 1);
    if (plan.stopAt !== undefined) next = Math.min(next, road.indexOf(plan.stopAt));
    goal = road[next]!;
  }
  if (goal !== st.sent || tick % 150 === 0) {
    const menders = owned(run, 1).filter((o) => o.template.id.endsWith('Mender')).map((o) => o.id);
    const w = WP[goal]!;
    order(run, escort.filter((id) => !menders.includes(id)), w, 'attackMove');
    order(run, menders, w, 'attackMove');
    st.sent = goal;
  }
}

/** The usual plan: the escort leads convoy A, then B, then C, each to the end of its road; A takes the bridge road and the others the headland road (the wake closes the first, after the machines move). */
export const standardPlan = (roads: Record<Convoy, Road>): LiftPlan => ({
  road: (c, run) => (['westq', 'hcauseway', 'headland', 'ecauseway'].some((id) => inWaypoint(run, c, id) > 0) ? 'head' : ['sheds', 'bridgeS', 'northq'].some((id) => inWaypoint(run, c, id) > 0) ? 'bridge' : roads[c]),
  lead: (run) => CONVOYS.find((c) => { const n = trucks(run, c).length; return n > 0 && inWaypoint(run, c, 'harbour') < n; }),
});
