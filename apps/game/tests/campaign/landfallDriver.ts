// The scripted help the autopilot needs on top of its own play (docs/plans/campaign.md section 6): its builds never include the Depot that Landfall's `established` trigger asks
// for (it spends its cash on its own list first), and it does not finish the fight in the Kiln yard on its own.
import type { World } from '@threat-command/sim';
import type { Run } from './landfallHost';

const mine = (w: World, owner: number) => w.objects().filter((o) => o.owner === owner);

/**
 * One try at the structures `established` wants, in order: the Mason is ordered to build the first one that has none yet (even a half-built one counts) at the `n`th spot of a ring
 * round the Command Hub. A try can be refused (the Mason is busy, the prerequisite is still going up); the caller tries again. False once the Depot stands.
 */
export function tryEstablish(run: Run, n: number): boolean {
  const { world, host } = run;
  const owned = mine(world, 1);
  const next = ['u2050.FusionPlant', 'u2050.Depot'].find((t) => !owned.some((o) => o.template.id === t));
  if (next === undefined) return false;
  const mason = owned.find((o) => o.template.id === 'u2050.Mason');
  const hub = owned.find((o) => o.template.id === 'u2050.CommandHub');
  if (mason === undefined || hub === undefined) return true;
  const a = n * 0.9;
  const r = 90 + 8 * (n % 12);
  host.handle({ t: 'command', command: { type: 'build', player: 1, objects: [mason.id], template: next, pos: { x: hub.pos.x + Math.cos(a) * r, y: hub.pos.y + Math.sin(a) * r }, yaw: 0 } });
  return true;
}

/** Every armed unit of slot 1 attack-moves to a point; returns how many were ordered. */
export function attackMoveArmy(run: Run, at: { x: number; y: number }): number {
  const { world, host } = run;
  const army = mine(world, 1).filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable'));
  if (army.length === 0) return 0;
  host.handle({ t: 'command', command: { type: 'attackMove', player: 1, objects: army.map((o) => o.id), to: { x: at.x, y: at.y } } });
  return army.length;
}

/** Slot 1's Wardens take a neutral structure of that template: the capture order, given as a person gives it. False when there is no Warden or no such structure. */
export function captureWith(run: Run, template: string, count = 99): boolean {
  const { world, host } = run;
  const wardens = mine(world, 1).filter((o) => o.template.id === 'u2050.Warden').slice(0, count).map((o) => o.id);
  const first = mine(world, 1).find((o) => o.id === wardens[0]);
  const target = world.objects().filter((o) => o.template.id === template && o.owner !== 1).sort((a, b) => Math.hypot(a.pos.x - (first?.pos.x ?? 0), a.pos.y - (first?.pos.y ?? 0)) - Math.hypot(b.pos.x - (first?.pos.x ?? 0), b.pos.y - (first?.pos.y ?? 0)))[0];
  if (first === undefined || target === undefined) return false;
  host.handle({ t: 'command', command: { type: 'specialPower', player: 1, objects: wardens, power: 'u2050.Ability_WardenCapture', target: target.id } as never });
  return true;
}

/** Slot 1's armed units attack-move to the slot-2 object nearest to the army (a straggler away from the yard included). False when there is no army or nothing of slot 2 left. */
export function huntNearest(run: Run): boolean {
  const { world } = run;
  const army = mine(world, 1).filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable'));
  const foes = mine(world, 2).filter((o) => !o.template.kinds.includes('projectile') && !o.template.kinds.includes('unattackable')); // a neutral-map structure Kiln has taken can be retaken, never destroyed
  if (army.length === 0 || foes.length === 0) return false;
  const cx = army.reduce((a, o) => a + o.pos.x, 0) / army.length;
  const cy = army.reduce((a, o) => a + o.pos.y, 0) / army.length;
  const nearest = foes.reduce((a, b) => (Math.hypot(b.pos.x - cx, b.pos.y - cy) < Math.hypot(a.pos.x - cx, a.pos.y - cy) ? b : a));
  return attackMoveArmy(run, nearest.pos) > 0;
}
