// The scripted player for mission 2.4 (docs/plans/campaign-act2.md section 2): the autopilot builds and fights for slot 1, and this driver gives the one order the autopilot does not know, a Partisan's capture of a dam hall, as a person would give it.
import type { World } from '@threat-command/sim';
import type { Run } from './missionHost';
import { missionDoc } from './missionHost';
import { owned } from './missionDriver';
export const ID = 'turbine-hall';

type GameObject = ReturnType<World['objects']>[number];
const HALL = 'u2050.obj.SolarTower';
const PARTISAN = 'u2050.Partisan';
/** The mission's own halls (`objects` under team `halls`), by their place on the map: the map's solar towers are not part of the mission. */
const HALL_AT = (missionDoc(ID).objects ?? []).filter((o) => o.team === 'halls').map((o) => ({ x: o.at[0], y: o.at[1] }));

/** The mission's halls as the world has them. */
export function hallsOf(run: Run): GameObject[] {
  return run.world.objects().filter((o) => o.template.id === HALL && HALL_AT.some((p) => Math.hypot(o.pos.x - p.x, o.pos.y - p.y) < 5));
}

/**
 * The push, given every 10 s: the armed units of slot 1 attack-move to the free hall nearest their centre (the guards on a hall fall to the army), and the Partisans take that hall.
 * Once slot 1 holds three, the army attack-moves to the held hall nearest its centre instead, so the AIs cannot take one back unanswered. Returns the hall it went for, or null.
 */
export function pushHalls(run: Run, perHall = 3): GameObject | null {
  const { host } = run;
  const halls = hallsOf(run);
  const army = owned(run, 1).filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable'));
  if (army.length === 0 || halls.length === 0) return null;
  const cx = army.reduce((a, o) => a + o.pos.x, 0) / army.length;
  const cy = army.reduce((a, o) => a + o.pos.y, 0) / army.length;
  const byDistance = (a: GameObject, b: GameObject) => Math.hypot(a.pos.x - cx, a.pos.y - cy) - Math.hypot(b.pos.x - cx, b.pos.y - cy);
  const held = halls.filter((h) => h.owner === 1);
  const free = halls.filter((h) => h.owner !== 1).sort(byDistance);
  const target = held.length >= 3 ? held.sort(byDistance)[0] : free[0];
  if (target === undefined) return null;
  const partisans = army.filter((o) => o.template.id === PARTISAN);
  const rest = army.filter((o) => o.template.id !== PARTISAN);
  if (rest.length > 0) host.handle({ t: 'command', command: { type: 'attackMove', player: 1, objects: rest.map((o) => o.id), to: { x: target.pos.x, y: target.pos.y } } });
  if (target.owner !== 1 && partisans.length > 0) {
    const takers = [...partisans].sort((a, b) => Math.hypot(a.pos.x - target.pos.x, a.pos.y - target.pos.y) - Math.hypot(b.pos.x - target.pos.x, b.pos.y - target.pos.y)).slice(0, perHall);
    host.handle({ t: 'command', command: { type: 'specialPower', player: 1, objects: takers.map((p) => p.id), power: 'u2050.Ability_PartisanCapture', target: target.id } as never });
  }
  return target;
}

/**
 * The capture order, given to the two Partisans nearest each hall that slot 1 does not hold and that no Partisan of slot 1 is already at (the capture is `specialPower` with the
 * Partisan's capture ability, the way the player's command gives it). Returns how many halls were ordered.
 */
export function captureHalls(run: Run, perHall = 2): number {
  const { host } = run;
  const halls = hallsOf(run).filter((h) => h.owner !== 1);
  const partisans = owned(run, 1).filter((o) => o.template.id === PARTISAN);
  let ordered = 0;
  const used = new Set<number>();
  for (const hall of halls) {
    if (partisans.some((p) => Math.hypot(p.pos.x - hall.pos.x, p.pos.y - hall.pos.y) < 60)) continue;
    const near = partisans
      .filter((p) => !used.has(p.id))
      .sort((a, b) => Math.hypot(a.pos.x - hall.pos.x, a.pos.y - hall.pos.y) - Math.hypot(b.pos.x - hall.pos.x, b.pos.y - hall.pos.y))
      .slice(0, perHall);
    if (near.length === 0) continue;
    near.forEach((p) => used.add(p.id));
    host.handle({ t: 'command', command: { type: 'specialPower', player: 1, objects: near.map((p) => p.id), power: 'u2050.Ability_PartisanCapture', target: hall.id } as never });
    ordered++;
  }
  return ordered;
}
