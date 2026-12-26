// The scripted player for mission 2.5 "Contagion" (docs/plans/campaign-act2.md section 2): the autopilot builds and fights for slot 1, and this driver gives the orders it does not know,
// as a person would give them: the Workshop and the Hailstorm (the Tinker builds them), the walk to the Core's side of the map, the Contagion press on the Core's guard, and the army put on
// the Core after it.
import { commandButtons, hasStatus } from '@threat-command/sim';
import type { SimObject, World } from '@threat-command/sim';
import type { Run } from './missionHost';
import { owned } from './missionDriver';
export const ID = 'contagion';

const CORE = 'u2050.Core';
const HAILSTORM = 'u2050.Hailstorm';
const WORKSHOP = 'u2050.Workshop';
const TINKER = 'u2050.Tinker';
const HIDEOUT = 'u2050.Hideout';
const POWER = 'u2050.Power_Contagion';
const COMMAND = 'u2050.Cmd_PowerContagion';
const ND = 2;
const FRAY = 1;

/** The Null Directive's live Core, or undefined once it is gone. */
export function coreOf(world: World): SimObject | undefined {
  return world.objects().find((o) => o.owner === ND && o.template.id === CORE && !hasStatus(o.status, 'destroyed'));
}

/** One try at the next building of the chain (the Workshop, then the Hailstorm), placed on a ring round the Hideout. A try can be refused (the Tinker is busy, the Workshop is still going up); the caller tries again. */
export function tryBuildHailstorm(run: Run, n: number): void {
  const { host } = run;
  const mine = owned(run, FRAY);
  const next = [WORKSHOP, HAILSTORM].find((t) => !mine.some((o) => o.template.id === t));
  if (next === undefined) return;
  const tinker = mine.find((o) => o.template.id === TINKER);
  const hq = mine.find((o) => o.template.id === HIDEOUT);
  if (tinker === undefined || hq === undefined) return;
  const a = n * 0.9;
  const r = 150 + 8 * (n % 12);
  host.handle({ t: 'command', command: { type: 'build', player: FRAY, objects: [tinker.id], template: next, pos: { x: hq.pos.x + Math.cos(a) * r, y: hq.pos.y + Math.sin(a) * r }, yaw: 0 } });
}

/** The press of the Hailstorm's Contagion button on the Core, when the button is active (the reload is over). False when it was not pressed. */
export function pressContagion(run: Run): boolean {
  const { world, host } = run;
  const hailstorm = owned(run, FRAY).find((o) => o.template.id === HAILSTORM);
  const core = coreOf(world);
  if (hailstorm === undefined || core === undefined) return false;
  const button = commandButtons(world, FRAY, [hailstorm.id]).find((b) => b.command === COMMAND);
  if (button?.state !== 'active') return false;
  host.handle({ t: 'command', command: { type: 'specialPower', player: FRAY, objects: [hailstorm.id], power: POWER, pos: { x: core.pos.x, y: core.pos.y } } as never });
  return true;
}

const armyOf = (run: Run): SimObject[] => owned(run, FRAY).filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable'));

/** The whole army attack-moved at the Core, ready or not. Nothing when the Core or the army is gone. */
export function chargeCore(run: Run): void {
  const core = coreOf(run.world);
  const army = armyOf(run);
  if (core === undefined || army.length === 0) return;
  run.host.handle({ t: 'command', command: { type: 'attackMove', player: FRAY, objects: army.map((o) => o.id), to: { x: core.pos.x, y: core.pos.y } } });
}

/** The Easy test's player (contagion.headless.test.ts), kept as it was: on Easy `playContagion` wins before the Contagion has ever recharged, so it would prove nothing about the press.
 * Outside the base shield (its radius is 400 round the Core), where the army waits for the Contagion. */
export const STAGING = { x: 3000, y: 4550 };

/**
 * Slot 1's armed units: wait at the staging point until the Contagion has been pressed (its seed opens the shield over the Core and shuts the guard down), then attack-move at
 * the Core. Returns 'attack', 'stage' or 'none' (no Core or no army), as the army was ordered.
 */
export function driveArmy(run: Run, go: boolean): 'attack' | 'stage' | 'none' {
  const { world, host } = run;
  const core = coreOf(world);
  const army = owned(run, FRAY).filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable'));
  if (core === undefined || army.length === 0) return 'none';
  const to = go ? { x: core.pos.x, y: core.pos.y } : STAGING;
  host.handle({ t: 'command', command: { type: go ? 'attackMove' : 'move', player: FRAY, objects: army.map((o) => o.id), to } });
  return go ? 'attack' : 'stage';
}

/** Where the army gathers, in front of the Hideout. */
const HOME = { x: 3000, y: 1100 };
/** The way to the Core's side of the map: through the two west valleys, clear of the strike waves' road, to a point west of the Core. */
const ROUTE = [{ x: 1095, y: 1900 }, { x: 1095, y: 4100 }, { x: 2400, y: 5150 }];
/** The army sets out once the Hailstorm stands and this many armed units are waiting; with fewer than `ABORT` left it gathers again. */
const MIN_ARMY = 30;
const ABORT = 8;
/** A leg is done when this share of the army is within `ARRIVED` of its point. */
const SHARE = 0.6;
const ARRIVED = 450;
/** How long after a press the army goes for the Core itself. */
const AFTER_PRESS = 60 * 30;

export interface Plan { leg: number; presses: number[] }
export const newPlan = (): Plan => ({ leg: -1, presses: [] });

/**
 * One tick of the winning player, called before the sim steps. It builds the Hailstorm; gathers at home; walks the whole army to the Core's side of the map; presses the Contagion on the
 * Core as the army comes up to it; then, once a unit of its own sees the Core, puts every unit on the Core itself. Units trained on the way are sent along with the rest.
 */
export function playContagion(run: Run, t: number, plan: Plan): void {
  const { world, host } = run;
  if (t % 30 === 0) tryBuildHailstorm(run, t / 30);
  const core = coreOf(world);
  const army = armyOf(run);
  const last = plan.presses[plan.presses.length - 1];
  const pressed = last !== undefined && world.tick - last < AFTER_PRESS;
  if (t % 90 === 0 && core !== undefined && army.length > 0) {
    if (plan.leg < 0 && army.length >= MIN_ARMY && owned(run, FRAY).some((o) => o.template.id === HAILSTORM)) plan.leg = 0;
    else if (plan.leg >= 0 && army.length < ABORT) plan.leg = -1;
    const point = ROUTE[plan.leg];
    if (point !== undefined && army.filter((o) => Math.hypot(o.pos.x - point.x, o.pos.y - point.y) < ARRIVED).length >= army.length * SHARE) plan.leg++;
    const objects = army.map((o) => o.id);
    const to = plan.leg < 0 ? HOME : plan.leg >= ROUTE.length || pressed ? { x: core.pos.x, y: core.pos.y } : ROUTE[plan.leg]!;
    host.handle({ t: 'command', command: { type: plan.leg < 0 ? 'move' : 'attackMove', player: FRAY, objects, to } });
    if (plan.leg >= ROUTE.length && pressed && world.vision.isVisible(FRAY, core)) host.handle({ t: 'command', command: { type: 'attackObject', player: FRAY, objects, target: core.id } });
  }
  const near = core !== undefined && army.some((o) => Math.hypot(o.pos.x - core.pos.x, o.pos.y - core.pos.y) < 900);
  if (t % 30 === 0 && plan.leg >= ROUTE.length - 1 && near && pressContagion(run)) plan.presses.push(world.tick);
}
