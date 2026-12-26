// The scripted player for mission 3.1 (docs/plans/campaign-act3.md section 2): the autopilot builds and fights for slot 1, and this driver gives the orders a person would: hold the crowd at the pit
// until the no-rush time is over and a real army exists, march it as one group on the works, clear the guards, then send a Levy group to every head at once (`Ability_LevyCapture`, which the autopilot
// does not know) and keep the rest inside the ring.
import type { World } from '@threat-command/sim';
import type { Run } from './missionHost';
import { missionDoc } from './missionHost';
import { MINUTE, owned } from './missionDriver';
export const ID = 'redcut';

type GameObject = ReturnType<World['objects']>[number];
const HEAD = 'u2050.obj.SolarTower';
const LEVY = 'u2050.Levy';
const PIT = { x: 1050, y: 3750 };
const RING = { x: 2400, y: 2400 };
/** The army marches once the no-rush time is over and it has this many fighters (not Levies), or at `LATEST` with what there is. */
const ARMY = 20;
const EARLIEST = 6 * MINUTE;
const LATEST = 9 * MINUTE;
/** Machines this near the works are met; further out the army stays where it counts, inside the ring. */
const ENGAGE = 350;
/** The mission's own crusher heads (`objects` under team `works`), by their place on the map: the map has two more solar towers on its west and east edges that are not part of the mission. */
const HEAD_AT = (missionDoc(ID).objects ?? []).filter((o) => o.team === 'works').map((o) => ({ x: o.at[0], y: o.at[1] }));

/** The mission's heads as the world has them. */
export function headsOf(run: Run): GameObject[] {
  return run.world.objects().filter((o) => o.template.id === HEAD && HEAD_AT.some((p) => Math.hypot(o.pos.x - p.x, o.pos.y - p.y) < 5));
}

const armed = (o: GameObject): boolean => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable');
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** The push, given every 10 s. */
export function pushHeads(run: Run): void {
  const { host } = run;
  const heads = headsOf(run);
  const army = owned(run, 1).filter(armed);
  if (army.length === 0 || heads.length === 0) return;
  const levies = army.filter((o) => o.template.id === LEVY && o.containedBy === null);
  const fighters = army.filter((o) => o.template.id !== LEVY);
  const order = (type: 'move' | 'attackMove', units: GameObject[], to: { x: number; y: number }) => {
    if (units.length > 0) host.handle({ t: 'command', command: { type, player: 1, objects: units.map((o) => o.id), to: { x: to.x, y: to.y } } });
  };
  // read from the world alone, so a loaded save is played as the live game is: once an army is out by the works or a head is taken, the march does not turn back
  const out = heads.some((h) => h.owner === 1) || fighters.filter((o) => dist(o.pos, RING) < 900).length >= 5;
  if (!out && run.world.tick < LATEST && (run.world.tick < EARLIEST || fighters.length < ARMY)) { order('attackMove', army.filter((o) => dist(o.pos, PIT) > 300), PIT); return; }
  const foes = run.world.objects().filter((o) => (o.owner === 2 || o.owner === 3) && armed(o) && dist(o.pos, RING) < ENGAGE).sort((a, b) => dist(a.pos, RING) - dist(b.pos, RING));
  const free = heads.filter((h) => h.owner !== 1);
  // the Levies split over the heads still to claim, one group each; a head with machine soldiers beside it waits
  const clear = free.filter((h) => !foes.some((f) => dist(f.pos, h.pos) < 160));
  const claiming = new Set<GameObject>();
  const spare = [...levies];
  clear.forEach((head, i) => {
    const size = Math.ceil(spare.length / (clear.length - i));
    const group = spare.sort((a, b) => dist(a.pos, head.pos) - dist(b.pos, head.pos)).splice(0, Math.min(size, 4));
    if (group.length === 0) return;
    for (const l of group) claiming.add(l);
    host.handle({ t: 'command', command: { type: 'specialPower', player: 1, objects: group.map((p) => p.id), power: 'u2050.Ability_LevyCapture', target: head.id } as never });
  });
  // everyone else goes as one group to whatever is in the ring, and stands in it when nothing is
  const rest = army.filter((o) => !claiming.has(o));
  order('attackMove', rest, foes[0]?.pos ?? RING);
}
