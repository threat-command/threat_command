// 1.3 Pine Recon's scripted orders for slot 1 (docs/plans/campaign-rework.md 2.2): the Lantern and the squad, and the air-only attempt the mission must not reward.
import type { Run } from './missionHost';
import { objectiveStates, order, owned } from './missionDriver';
import type { Pt } from './missionDriver';

/** The three battery clearings (areas `batA`, `batC`, `batB`) and the fall-back clearing (`fall`), as in content/campaign/act1/pine-recon.json. */
export const BAT: Record<'A' | 'B' | 'C', Pt> = { A: { x: 800, y: 2200 }, B: { x: 2600, y: 1500 }, C: { x: 1700, y: 2500 } };
export const FALL: Pt = { x: 2500, y: 2400 };
export const DROP: Pt = { x: 720, y: 720 };
/** The order a person would take them in: the west road first, then the north road, then the east. */
const ORDER: ('A' | 'C' | 'B')[] = ['A', 'C', 'B'];

/** The roads, as the map's own path probe finds them (drop to A, A to C, and C to the fall-back clearing, where the east battery is after A's mark). Every third cell of the route, about 170 apart. */
const ROUTE: Record<'A' | 'C' | 'B', Pt[]> = {
  A: [{ x: 725, y: 725 }, { x: 735, y: 895 }, { x: 745, y: 1065 }, { x: 755, y: 1235 }, { x: 765, y: 1405 }, { x: 775, y: 1575 }, { x: 755, y: 1745 }, { x: 755, y: 1915 }, { x: 785, y: 2065 }, { x: 805, y: 2205 }],
  C: [{ x: 935, y: 2255 }, { x: 1075, y: 2295 }, { x: 1205, y: 2345 }, { x: 1345, y: 2385 }, { x: 1475, y: 2435 }, { x: 1615, y: 2475 }, { x: 1705, y: 2505 }],
  B: [{ x: 1865, y: 2485 }, { x: 2025, y: 2465 }, { x: 2185, y: 2445 }, { x: 2345, y: 2425 }, { x: 2505, y: 2405 }],
};

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
/** Each battery's Pyre ids, fixed from the first look (the clearings are far apart, so the nearest clearing names the battery). */
const batteries = new WeakMap<Run, Record<'A' | 'B' | 'C', number[]>>();
function teamIds(run: Run, team: string): number[] {
  if (team === 'lantern') return owned(run, 1).filter((o) => o.template.id.endsWith('ForwardRelay')).map((o) => o.id);
  let b = batteries.get(run);
  if (b === undefined) {
    b = { A: [], B: [], C: [] };
    for (const o of owned(run, 2).filter((x) => x.template.id.endsWith('Pyre'))) {
      const at = { x: o.pos.x, y: o.pos.y };
      const nearest = (Object.keys(BAT) as ('A' | 'B' | 'C')[]).sort((x, y) => dist(at, BAT[x]) - dist(at, BAT[y]))[0]!;
      b[nearest].push(o.id);
    }
    batteries.set(run, b);
  }
  return b[team.slice(-1) as 'A' | 'B' | 'C'];
}
const liveOf = (run: Run, ids: number[]) => run.world.objects().filter((o) => ids.includes(o.id));

/** The live Pyres of a battery, from the world. */
export const pyresOf = (run: Run, bat: 'A' | 'B' | 'C') => liveOf(run, teamIds(run, `battery${bat}`));

/** Where a battery is now: the mean of its live Pyres, or its clearing when none are left. */
export function batteryAt(run: Run, bat: 'A' | 'B' | 'C'): Pt {
  const p = pyresOf(run, bat);
  if (p.length === 0) return BAT[bat];
  return { x: p.reduce((s, o) => s + o.pos.x, 0) / p.length, y: p.reduce((s, o) => s + o.pos.y, 0) / p.length };
}

export const lantern = (run: Run) => liveOf(run, teamIds(run, 'lantern'))[0];
const isAir = (id: string): boolean => id.endsWith('Kite') || id.endsWith('Shade');
const squadIds = (run: Run): number[] => owned(run, 1).filter((o) => !o.template.kinds.includes('structure') && !o.template.id.endsWith('ForwardRelay') && !isAir(o.template.id)).map((o) => o.id);
const airIds = (run: Run): number[] => owned(run, 1).filter((o) => isAir(o.template.id)).map((o) => o.id);
const kiteIds = (run: Run): number[] => owned(run, 1).filter((o) => o.template.id.endsWith('Kite')).map((o) => o.id);

const progress = new WeakMap<Run, { leg: string; k: number; sent: number }>();

/**
 * A reasonable win, as a person would play it. The squad and the Lantern go along each road together, from waypoint to waypoint (about 170 apart). Within 450 of a battery the squad
 * attack-moves one waypoint ahead and the Lantern follows one waypoint behind it, so the squad fights inside the Lantern's light. The last waypoint is the battery. The batteries go in the order
 * A, C, B. Orders go out when a waypoint changes and every 5 seconds, not every half second: a unit whose route is re-requested every half second never gets off the mark. The Kites go on to
 * the battery; the Shade stays at the drop. `withLantern: false` leaves the Lantern at the drop.
 */
export function driveLantern(run: Run, tick: number, withLantern = true): void {
  if (tick % 15 !== 0) return;
  const fresh = tick % 150 === 0;
  const st = objectiveStates(run);
  const next = ORDER.find((b) => st[`mark${b}`] === 'active');
  if (next === undefined) return;
  let pr = progress.get(run);
  if (pr === undefined || pr.leg !== next) { pr = { leg: next, k: 0, sent: -1 }; progress.set(run, pr); }
  const target = batteryAt(run, next);
  const lan = withLantern ? lantern(run) : undefined;
  const squad = squadIds(run);
  const road = ROUTE[next];
  const mine = liveOf(run, squad);
  const way = [...road, target];
  const approach = road.findIndex((p) => dist(p, target) < 450);
  const stage = approach < 0 ? road.length - 1 : approach;
  const k = Math.min(pr.k, way.length - 1);
  const wp = way[k]!;
  if (fresh) order(run, kiteIds(run), { x: target.x - 100, y: target.y - 100 });
  // the squad and the Lantern go to the same waypoint (the squad fighting once it is within 450 of the battery); the last one is the battery
  if (fresh || pr.sent !== k) {
    order(run, squad, wp, k >= stage ? 'attackMove' : 'move');
    if (lan !== undefined) order(run, [lan.id], k >= stage && k > 0 ? way[k - 1]! : wp);
    pr.sent = k;
  }
  const near = mine.filter((o) => dist({ x: o.pos.x, y: o.pos.y }, wp) < 220).length;
  if (k < way.length - 1 && near * 2 >= mine.length && (lan === undefined || dist({ x: lan.pos.x, y: lan.pos.y }, k >= stage && k > 0 ? way[k - 1]! : wp) < 200)) pr.k++;
}

const careful = new WeakMap<Run, { leg: 'A' | 'B' | 'C'; k: number }>();
/** How far from the nearest guard the group stands while the Conductors' drones wear it down: outside a Thresher's 190, with the Pyres' shells inside the Lantern's point defence. */
const STAND = 220;

/**
 * The careful win Normal asks for (its guards are twice Easy's): the same roads and order as `driveLantern`, but the whole group moves together, the Kites included. The Shade spends its one strike on
 * the first guard it meets. While a guard is near, the group stands off at `STAND`, the Conductors send their drones in and wait for them to be rebuilt, and everybody shoots a guard that comes out. With
 * the guard dead the group closes on the guns, the Lantern first, which is also the uplink. With two or fewer of the squad left the Lantern goes on alone.
 */
export function driveCareful(run: Run, tick: number): void {
  if (tick % 15 !== 0) return;
  const lan = lantern(run);
  if (lan === undefined) return;
  const st = objectiveStates(run);
  const next = ORDER.find((b) => st[`mark${b}`] === 'active');
  let pr = careful.get(run);
  if (pr === undefined) { pr = { leg: ORDER[0]!, k: 0 }; careful.set(run, pr); }
  const mine = liveOf(run, squadIds(run));
  const fighters = [...mine.map((o) => o.id), ...kiteIds(run)];
  const attack = (ids: number[], target: number): void => run.host.handle({ t: 'command', command: { type: 'attackObject', player: 1, objects: ids, target } });
  const foes = owned(run, 2).filter((o) => o.template.kinds.includes('canAttack') && !o.template.kinds.includes('projectile')).sort((a, b) => dist(a.pos, lan.pos) - dist(b.pos, lan.pos));
  const guards = foes.filter((o) => !o.template.id.endsWith('Pyre') && dist(o.pos, lan.pos) < 700);
  if (guards.length > 0 && tick % 150 === 0) {
    const shade = owned(run, 1).filter((o) => o.template.id.endsWith('Shade')).map((o) => o.id);
    if (shade.length > 0) attack(shade, (guards.find((o) => o.template.id.endsWith('Thresher')) ?? guards[0]!).id);
  }
  if (guards.length > 0 && mine.length > 0) {
    if (tick % 60 !== 0) return;
    const centre = { x: mine.reduce((s, o) => s + o.pos.x, 0) / mine.length, y: mine.reduce((s, o) => s + o.pos.y, 0) / mine.length };
    const g = guards.reduce((a, b) => (dist(b.pos, centre) < dist(a.pos, centre) ? b : a));
    const d = dist(g.pos, centre);
    if (d < 170) { attack(fighters, g.id); order(run, [lan.id], centre); return; }
    const hold = { x: g.pos.x + ((centre.x - g.pos.x) / d) * STAND, y: g.pos.y + ((centre.y - g.pos.y) / d) * STAND };
    const conductors = mine.filter((o) => o.template.id.endsWith('Conductor'));
    const drones = owned(run, 1).filter((o) => o.template.id.endsWith('SwarmDrone')).length;
    order(run, [...mine.filter((o) => !conductors.includes(o)).map((o) => o.id), ...kiteIds(run)], hold);
    order(run, [lan.id], hold);
    for (const c of conductors) if (drones >= conductors.length * 3 && dist(c.pos, g.pos) < 700) attack([c.id], g.id); else order(run, [c.id], hold);
    return;
  }
  const near = foes.find((o) => dist(o.pos, lan.pos) < 400);
  if (near !== undefined && mine.length > 2) {
    if (tick % 150 === 0) { order(run, fighters, near.pos, 'attackMove'); order(run, [lan.id], batteryAt(run, pr.leg)); }
    return;
  }
  if (next === undefined) return;
  if (next !== pr.leg) { pr.leg = next; pr.k = 0; }
  const way = [...ROUTE[next], batteryAt(run, next)];
  const k = Math.min(pr.k, way.length - 1);
  const wp = way[k]!;
  if (tick % 75 === 0) { order(run, fighters, wp, 'attackMove'); order(run, [lan.id], wp); }
  if (k < way.length - 1 && (mine.length <= 2 || mine.filter((o) => dist(o.pos, wp) < 200).length * 4 >= mine.length * 3) && dist(lan.pos, wp) < 220) pr.k++;
}

/**
 * The air-only attempt (the old exploit): the Kites and the Shade fly to every position in turn, with the Lantern and the squad left at the drop. Re-ordered every half second.
 */
export function driveAirOnly(run: Run, tick: number): void {
  if (tick % 15 !== 0) return;
  const st = objectiveStates(run);
  const next = ORDER.find((b) => st[`mark${b}`] === 'active') ?? 'A';
  order(run, airIds(run), batteryAt(run, next));
}
