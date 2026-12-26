// The scripted player for mission 3.5 "Deep Bore" (docs/plans/campaign-act3.md section 2): the autopilot builds and fights for slot 1, and this driver gives the orders it does not know,
// as a person would give them: the silo's Deep Bore, drawn through the grid hub's cores the moment its button is ready (a line through two cores first, the third on the second charge), and the
// army attack-moved at any strike team that comes for the silo.
import { commandButtons } from '@threat-command/sim';
import type { World } from '@threat-command/sim';
import type { Run } from './missionHost';
import { missionDoc } from './missionHost';
import { owned } from './missionDriver';
export const ID = 'deep-bore';

const KILN = 1;
const SILO = 'u2050.FusionSilo';
const CORE = 'u2050.Core';
const POWER = 'u2050.Power_DeepBore';
const COMMAND = 'u2050.Cmd_PowerDeepBore';
/** The mission's own grid cores (`objects` under team `hub`), by their place on the map. */
const HUB_AT = (missionDoc(ID).objects ?? []).filter((o) => o.team === 'hub').map((o) => ({ x: o.at[0], y: o.at[1] }));
const SILO_AT = (missionDoc(ID).objects ?? []).find((o) => o.team === 'silo');
/** The button's cap on a drawn line. */
const MAX_LINE = 1200;
/** How far a line starts short of its first core, and how far a pair may sit apart and still be reached: the bore collapses within 50 of the path, so a core up to about 80 past the end is hit. */
const LINE_BACK = 100;
const REACH_SLACK = 20;

type GameObject = ReturnType<World['objects']>[number];
export interface Line { a: { x: number; y: number }; b: { x: number; y: number }; covers: number[] }

/** The grid cores as the world has them, with the index each has in the mission's list (a core's index is its place in `HUB_AT`). */
export function coresOf(run: Run): { o: GameObject; i: number }[] {
  const out: { o: GameObject; i: number }[] = [];
  for (const o of run.world.objects()) {
    if (o.template.id !== CORE) continue;
    const i = HUB_AT.findIndex((p) => Math.hypot(o.pos.x - p.x, o.pos.y - p.y) < 5);
    if (i >= 0 && o.owner === 3) out.push({ o, i });
  }
  return out;
}

/** The silo of slot 1, or undefined once it is gone. */
export function siloOf(run: Run): GameObject | undefined {
  return owned(run, KILN).find((o) => o.template.id === SILO);
}

/** Whether the silo's Deep Bore button is ready (the reload is over, the silo is powered and free). */
export function boreReady(run: Run): boolean {
  const silo = siloOf(run);
  if (silo === undefined) return false;
  return commandButtons(run.world, KILN, [silo.id]).find((b) => b.command === COMMAND)?.state === 'active';
}

/**
 * The line through the cores still standing, as a person draws it: through the two nearest the silo when two are left together, else the one left, from a point short of it, in the direction
 * from its nearest neighbour. `covers` lists the mission's core indices the line passes through. A line is at most 1,200 long (the button's cap).
 */
export function lineFor(alive: { i: number }[]): Line | null {
  if (alive.length === 0) return null;
  const pts = alive.map((c) => HUB_AT[c.i] as { x: number; y: number });
  // the pair of standing cores nearest each other that one line of 1,200 can reach (the line starts a little short of the first and runs past the second, within the bore's reach)
  let best: { p: { x: number; y: number }; q: { x: number; y: number }; ids: number[]; d: number } | null = null;
  for (let s = 0; s < alive.length; s++) for (let t = s + 1; t < alive.length; t++) {
    const d = Math.hypot(pts[s]!.x - pts[t]!.x, pts[s]!.y - pts[t]!.y);
    if (d <= MAX_LINE + REACH_SLACK && (best === null || d < best.d)) best = { p: pts[s]!, q: pts[t]!, ids: [alive[s]!.i, alive[t]!.i], d };
  }
  if (best !== null) {
    const u = { x: (best.q.x - best.p.x) / best.d, y: (best.q.y - best.p.y) / best.d };
    const back = best.d <= 1000 ? LINE_BACK : REACH_SLACK;
    const a = { x: best.p.x - u.x * back, y: best.p.y - u.y * back };
    const reach = Math.min(MAX_LINE, best.d + back + LINE_BACK);
    return { a, b: { x: a.x + u.x * reach, y: a.y + u.y * reach }, covers: best.ids };
  }
  // one core left: a line through it from the side of the silo, so the charge runs over it
  const p = pts[0]!;
  const u = { x: SILO_POINT.x - p.x, y: SILO_POINT.y - p.y };
  const len = Math.hypot(u.x, u.y) || 1;
  const v = { x: u.x / len, y: u.y / len };
  const a = { x: p.x + v.x * LINE_BACK, y: p.y + v.y * LINE_BACK };
  return { a, b: { x: a.x - v.x * 300, y: a.y - v.y * 300 }, covers: [alive[0]!.i] };
}

/** Draws the Deep Bore along the line (the press is refused while a run is under way, so the caller checks `boreReady`). */
export function fireBore(run: Run, line: Line): void {
  const silo = siloOf(run);
  if (silo === undefined) return;
  run.host.handle({ t: 'command', command: { type: 'specialPower', player: KILN, objects: [silo.id], power: POWER, pos: { x: line.a.x, y: line.a.y }, to: { x: line.b.x, y: line.b.y } } as never });
}

/** The silo's position for the strike teams' target (the mission's own point). */
export const SILO_POINT = { x: SILO_AT?.at[0] ?? 0, y: SILO_AT?.at[1] ?? 0 };

/**
 * The push, called before every tick: the Deep Bore fires at the cores still standing on the tick it is ready (a line through two of them first), as a person presses it. It cannot wait for
 * a slower beat, because slot 1's autopilot also presses this button, at base structures of its own choosing, and whichever comes first spends the five-minute reload (it can still win a
 * same-tick race, and a power hack on the plants cancels a run under way: the driver then fires again on the next reload). Every 30 ticks the
 * armed units of slot 1 attack-move at the nearest machine unit within 1,500 of the silo, so a strike team that comes for it meets the army. Returns the line fired, or null.
 */
export function pushBore(run: Run, tick: number): Line | null {
  let fired: Line | null = null;
  if (boreReady(run)) {
    const line = lineFor(coresOf(run));
    if (line !== null) { fireBore(run, line); fired = line; }
  }
  if (tick % 30 === 0) defendSilo(run);
  return fired;
}

/** The army (armed, not structures) attack-moves at the nearest slot-3 unit to the silo when one is within 1,500 of it. */
export function defendSilo(run: Run): void {
  const silo = siloOf(run);
  if (silo === undefined) return;
  const raiders = run.world.objects().filter((o) => o.owner === 3 && !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && Math.hypot(o.pos.x - SILO_POINT.x, o.pos.y - SILO_POINT.y) < 1500);
  if (raiders.length === 0) return;
  const target = raiders.sort((a, b) => Math.hypot(a.pos.x - SILO_POINT.x, a.pos.y - SILO_POINT.y) - Math.hypot(b.pos.x - SILO_POINT.x, b.pos.y - SILO_POINT.y))[0]!;
  const army = owned(run, KILN).filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable'));
  if (army.length === 0) return;
  run.host.handle({ t: 'command', command: { type: 'attackMove', player: KILN, objects: army.map((o) => o.id), to: { x: target.pos.x, y: target.pos.y } } });
}

/** The cores alive, for a test's log: owner and place. */
export const describeCores = (run: Run): string => coresOf(run).map((c) => `${c.i}:${c.o.owner}`).join(' ');
