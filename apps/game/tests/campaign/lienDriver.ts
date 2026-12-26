// The scripted player for mission 4.3 (docs/plans/campaign-act4.md section 2, 4.3): the autopilot builds and fights for slot 1, and this driver gives the orders it does not know. From the
// start the armed army attack-moves to the north-west lien point and stays in it until the hold completes (30 s); then it gathers and goes for Argent's yard, the side whose power the hold cut.
import type { Run } from './missionHost';
import { missionDoc } from './missionHost';
import { MINUTE, objectiveStates, owned } from './missionDriver';
export const ID = 'lien';

const centreOf = (area: string): { x: number; y: number } => {
  const a = (missionDoc(ID).areas ?? []).find((x) => x.id === area);
  if (a === undefined) throw new Error(`no area "${area}" in the mission`);
  return { x: a.circle[0], y: a.circle[1] };
};

const armed = (o: ReturnType<Run['world']['objects']>[number]): boolean => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable');

/** The army gathers until it is this big before it goes for the yard, and comes back to gather again when fewer than `SPENT` of it are left: fed in as they are built, the units die on the way one by one. */
const MUSTER = 16;
const SPENT = 8;
/** It does not wait for ever: after this long it goes with what it has, and a yard down to its last buildings is finished off by whatever is left. */
const PATIENCE = 2 * MINUTE;
const LAST_FEW = 3;
/** Each game's push: whether the army is out, and since when it has been gathering. */
const pushes = new WeakMap<Run, { out: boolean; since: number }>();

/**
 * The push, given every 10 s: the armed units of slot 1 attack-move to the lien point while it is not held. After that they gather at home, then attack-move together to the standing building of
 * Argent's nearest them (every one must fall to defeat the side). Returns where they were sent: the lien's area, `home`, or `argent`.
 */
export function pushLien(run: Run): string {
  const { host, world } = run;
  const units = owned(run, 1).filter(armed);
  const held = objectiveStates(run).lienA === 'complete';
  let to = held ? 'home' : 'lienA';
  let at = centreOf(to);
  if (held) {
    const push = pushes.get(run) ?? { out: false, since: world.tick };
    pushes.set(run, push);
    const yard = world.objects().filter((o) => o.owner === 2 && o.template.kinds.includes('mpCountForVictory'));
    const finish = yard.length <= LAST_FEW;
    const go = units.length > 0 && (finish || (push.out ? units.length >= SPENT : units.length >= MUSTER || world.tick - push.since >= PATIENCE));
    if (push.out && !go) push.since = world.tick;
    push.out = go;
    if (go && yard.length > 0) {
      const cx = units.reduce((a, o) => a + o.pos.x, 0) / units.length;
      const cy = units.reduce((a, o) => a + o.pos.y, 0) / units.length;
      const target = yard.reduce((a, b) => (Math.hypot(b.pos.x - cx, b.pos.y - cy) < Math.hypot(a.pos.x - cx, a.pos.y - cy) ? b : a));
      to = 'argent';
      at = { x: target.pos.x, y: target.pos.y };
    }
  }
  if (units.length > 0) host.handle({ t: 'command', command: { type: 'attackMove', player: 1, objects: units.map((o) => o.id), to: at } });
  return to;
}
