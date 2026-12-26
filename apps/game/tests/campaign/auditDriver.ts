// The scripted player for mission 4.2 (docs/plans/campaign-act4.md section 2): the autopilot builds for slot 1, and this driver gives the orders a person gives to hunt the four Fray cells:
// the armed units and the Audit go into a fault ring together, stand there until the cell is marked and the army has killed it, then on to the next ring. When the last cell breaks cover
// the army chases it. The cells are the script player's (owner 3); a cell's units are found by where they stood at the start.
import type { World } from '@threat-command/sim';
import type { Run } from './missionHost';
import { missionDoc } from './missionHost';
import { order, owned } from './missionDriver';
import type { Pt } from './missionDriver';
export const ID = 'audit';

type GameObject = ReturnType<World['objects']>[number];
export type Cell = 'A' | 'B' | 'C' | 'D';
export const CELLS: Cell[] = ['A', 'B', 'C', 'D'];
const area = (id: string): Pt => { const a = missionDoc(ID).areas.find((x) => x.id === id)!; return { x: a.circle[0], y: a.circle[1] }; };
/** The fault rings (the army's destinations) and the cells' own points, from the mission file. */
export const FAULT: Record<Cell, Pt> = { A: area('faultA'), B: area('faultB'), C: area('faultC'), D: area('faultD') };
export const CELL_AT: Record<Cell, Pt> = { A: area('cellA'), B: area('cellB'), C: area('cellC'), D: area('cellD') };
export const HOME: Pt = area('home');

/** The Fray script player's units that stood at each cell at the start, by id (a cell's team, as the director recorded it). Taken once, at tick 0. */
export function cellMembers(run: Run): Map<number, Cell> {
  const out = new Map<number, Cell>();
  for (const o of owned(run, 3)) {
    const c = CELLS.slice().sort((a, b) => Math.hypot(CELL_AT[a].x - o.pos.x, CELL_AT[a].y - o.pos.y) - Math.hypot(CELL_AT[b].x - o.pos.x, CELL_AT[b].y - o.pos.y))[0]!;
    out.set(o.id, c);
  }
  return out;
}
/** The live members of each cell, from a `cellMembers` taken at the start. */
export function cellsAlive(run: Run, members: Map<number, Cell>): Record<Cell, GameObject[]> {
  const out: Record<Cell, GameObject[]> = { A: [], B: [], C: [], D: [] };
  for (const o of owned(run, 3)) { const c = members.get(o.id); if (c !== undefined) out[c].push(o); }
  return out;
}
export const standing = (alive: Record<Cell, GameObject[]>): Cell[] => CELLS.filter((c) => alive[c].length > 0);

const hunter = (o: GameObject): boolean => !o.template.kinds.includes('structure') && ((o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable')) || o.template.id === 'u2050.Audit');
/** How near an Audit must stand to see a stealthed unit (its detection range is 300; a margin is kept). */
const REACH = 250;
export const hunters = (run: Run): GameObject[] => owned(run, 1).filter(hunter);


/**
 * Given every 5 s. `route` is the order the rings are taken in. The armed units attack-move to the first ring whose cell still stands and stay there (re-sent every 5 s); once three cells are down
 * they go for the fourth's units wherever they are. The Audit and the Mites walk with the army, never ahead of it. A hidden cell is not shot at by itself: once an Audit stands within its
 * reach of one of the cell's units, the army is sent at that unit with a direct attack, one at a time. Returns the cell it is working on, or null when none stands.
 */
export function driveAudit(run: Run, tick: number, members: Map<number, Cell>, route: Cell[] = CELLS): Cell | null {
  if (tick % 150 !== 0) return null;
  const alive = cellsAlive(run, members);
  const left = standing(alive);
  const all = hunters(run);
  const army = all.filter((o) => o.template.kinds.includes('canAttack'));
  const escort = all.filter((o) => !o.template.kinds.includes('canAttack'));
  if (left.length === 0 || army.length === 0) return null;
  const next = route.find((c) => left.includes(c))!;
  const live = alive[next];
  const goal = left.length === 1 ? { x: live.reduce((a, o) => a + o.pos.x, 0) / live.length, y: live.reduce((a, o) => a + o.pos.y, 0) / live.length } : FAULT[next];
  // the escort walks to the army's third unit nearest the goal (a point the army stands on, so it can be reached), never to the front
  const byGoal = [...army].sort((a, b) => Math.hypot(a.pos.x - goal.x, a.pos.y - goal.y) - Math.hypot(b.pos.x - goal.x, b.pos.y - goal.y));
  const stand = byGoal[Math.min(byGoal.length - 1, Math.floor(byGoal.length / 3))]!;
  order(run, escort.map((o) => o.id), { x: stand.pos.x, y: stand.pos.y }, 'move');
  const audits = escort.filter((o) => o.template.id === 'u2050.Audit');
  const seen = live.find((t) => audits.some((a) => Math.hypot(a.pos.x - t.pos.x, a.pos.y - t.pos.y) < REACH));
  if (seen !== undefined) {
    run.host.handle({ t: 'command', command: { type: 'attackObject', player: 1, objects: army.map((o) => o.id), target: seen.id } });
    return next;
  }
  order(run, army.map((o) => o.id), goal, 'attackMove');
  return next;
}
