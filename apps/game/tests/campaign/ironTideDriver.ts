// The scripted player for mission 3.2 (docs/plans/campaign-act3.md section 2): the autopilot builds and fights for slot 1, and this driver gives the one order it does not know, to
// push the armed column at the nearest crossing that is not yet broken, so the guard falls to the column and a unit stands on the crossing.
import type { World } from '@threat-command/sim';
import type { Run } from './missionHost';
import { missionDoc } from './missionHost';
import { objectiveStates, owned } from './missionDriver';
export const ID = 'iron-tide';

type GameObject = ReturnType<World['objects']>[number];

/** The four crossings: the objective id that a break completes, and the centre of its area (`crossC23` and so on in the mission file). */
const CROSSINGS: { objective: string; at: { x: number; y: number } }[] = (missionDoc(ID).areas ?? [])
  .filter((a) => a.id.startsWith('cross'))
  .map((a) => ({ objective: `cross${a.id.slice('crossC'.length)}`, at: { x: a.circle[0], y: a.circle[1] } }));

const armed = (o: GameObject): boolean => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable');

/**
 * The push, given every 10 s: the armed units of slot 1 attack-move to the unbroken crossing nearest their centre. Returns the crossing's objective id, or null once all four are broken.
 */
export function pushCrossings(run: Run): string | null {
  const { host } = run;
  const states = objectiveStates(run);
  const open = CROSSINGS.filter((c) => states[c.objective] !== 'complete');
  const army = owned(run, 1).filter(armed);
  if (army.length === 0 || open.length === 0) return null;
  const cx = army.reduce((a, o) => a + o.pos.x, 0) / army.length;
  const cy = army.reduce((a, o) => a + o.pos.y, 0) / army.length;
  const dist = (p: { x: number; y: number }) => Math.hypot(p.x - cx, p.y - cy);
  const target = [...open].sort((a, b) => dist(a.at) - dist(b.at))[0]!;
  host.handle({ t: 'command', command: { type: 'attackMove', player: 1, objects: army.map((o) => o.id), to: { x: target.at.x, y: target.at.y } } });
  return target.objective;
}
