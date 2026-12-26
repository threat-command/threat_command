// The scripted player for mission 4.5 "Hold the Load" (docs/plans/campaign-act4.md section 2): the autopilot builds and fights for slot 1, and this driver gives the orders a person gives once the
// strikes are named. Every 5 s the whole army is attack-moved to the green the next strike names (from its warning on) and stays there until the strike is over; between strikes it goes on to the green
// of the strike after. A green is only defended if the army can reach it: `give` lists the greens it never goes to, so a test can write nodes off on purpose. The strikes' order and targets are read
// from the mission file.
// Argent's Needles (cloaked snipers, one shot kills an infantry unit) are what beats this army: two of them can empty it. So the driver also answers them as a person would, by training Audits (the
// faction's detector) to walk with the army, and by ordering the units near a Needle that shows itself to attack it.
import { hasStatus } from '@threat-command/sim';
import type { World } from '@threat-command/sim';
import type { Run } from './missionHost';
import { missionDoc } from './missionHost';
import { order, owned, timerEnd } from './missionDriver';
import type { Pt } from './missionDriver';
export const ID = 'hold-the-load';

type GameObject = ReturnType<World['objects']>[number];
const doc = missionDoc(ID);
const area = (id: string): Pt => { const a = doc.areas.find((x) => x.id === id)!; return { x: a.circle[0], y: a.circle[1] }; };
/** The six nodes, by the area each stands in. */
export const NODES = ['wren', 'tarn', 'sedge', 'cairn', 'pike', 'hob'];
export const NODE_AT: Record<string, Pt> = Object.fromEntries(NODES.map((n) => [n, area(n)]));

/** The strikes in the order the file times them: the warning timer, the launch timer and the node each names (from the warning's ping). */
export interface Strike { warn: string; go: string; node: string }
export const STRIKES: Strike[] = [1, 2, 3, 4].map((n) => ({ warn: `warn${n}`, go: `go${n}`, node: ((doc.triggers.find((t) => t.id === `warn${n}`)!.do.find((a) => a.type === 'ping')) as { to: string }).to }))
  .concat([{ warn: 'warnJoint', go: 'goJoint', node: ((doc.triggers.find((t) => t.id === 'warnJoint')!.do.find((a) => a.type === 'ping')) as { to: string }).to }]);

/** The nodes slot 1 still owns (a node is a Reactor of the player's team `grid`, standing on its green). */
export function nodesHeld(run: Run): string[] {
  const reactors = owned(run, 1).filter((o) => o.template.id === 'u2050.Reactor');
  return NODES.filter((n) => reactors.some((o) => Math.hypot(o.pos.x - NODE_AT[n]!.x, o.pos.y - NODE_AT[n]!.y) < 60));
}

const isArmy = (o: GameObject): boolean => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable');
export const armyOf = (run: Run): GameObject[] => owned(run, 1).filter(isArmy);

/** How long a strike's green stays the army's after the launch (a strike takes a minute or so to arrive and be beaten). */
const STAY = 90 * 30;
/** The warning is read this long before the launch the file names (45 s, and 60 s for the joint strike). */
export function target(run: Run, give: string[] = []): { strike: Strike; node: string } | null {
  const now = run.world.tick;
  for (const s of STRIKES) {
    const go = timerEnd(run, s.go);
    const warn = timerEnd(run, s.warn);
    if (go === undefined || warn === undefined) return null;
    if (now > go + STAY) continue;
    if (now < warn - 600) return null;
    if (give.includes(s.node)) continue;
    return { strike: s, node: s.node };
  }
  return null;
}

/** Between strikes: the green of the next strike still to come that the army defends, or null after the last. The army goes there early and does not stand idle, where the autopilot would march it at Argent's guns. */
export function nextGreen(run: Run, give: string[] = []): string | null {
  const held = nodesHeld(run);
  return STRIKES.find((s) => !give.includes(s.node) && held.includes(s.node) && run.world.tick <= (timerEnd(run, s.go) ?? -Infinity) + STAY)?.node ?? null;
}

/** How many Audits the driver keeps with the army. */
const AUDITS = 4;
/** An army unit this close to a Needle in sight is ordered onto it (a Needle shoots from 300). */
const HUNT = 450;
const auditsOf = (run: Run): GameObject[] => owned(run, 1).filter((o) => o.template.id === 'u2050.Audit');
/** Enemy Needles a player can see: not cloaked, or found by a detector. */
const needlesSeen = (run: Run): GameObject[] => [2, 3, 4, 5].flatMap((p) => owned(run, p)).filter((o) => o.template.id === 'u2050.Needle' && (!hasStatus(o.status, 'stealthed') || hasStatus(o.status, 'detected')));

function trainAudit(run: Run): void {
  const fabricator = owned(run, 1).find((o) => o.template.id === 'u2050.Fabricator');
  if (fabricator !== undefined && auditsOf(run).length < AUDITS) run.host.handle({ t: 'command', command: { type: 'train', player: 1, objects: [fabricator.id], template: 'u2050.Audit' } });
}

function huntNeedles(run: Run): void {
  for (const needle of needlesSeen(run)) {
    const near = armyOf(run).filter((o) => Math.hypot(o.pos.x - needle.pos.x, o.pos.y - needle.pos.y) < HUNT);
    if (near.length > 0) run.host.handle({ t: 'command', command: { type: 'attackObject', player: 1, objects: near.map((o) => o.id), target: needle.id } });
  }
}

const median = (xs: number[]): number => xs.sort((a, b) => a - b)[xs.length >> 1]!;

/** Given every tick; moves the army every 5 s, answers Needles halfway between, trains an Audit every 15 s while short. Returns the green the army was sent to, or null. */
export function driveHold(run: Run, tick: number, give: string[] = []): string | null {
  if (tick % 150 === 75) huntNeedles(run);
  if (tick % 150 !== 0) return null;
  const army = armyOf(run);
  if (army.length === 0) return null;
  if (tick % 450 === 0) trainAudit(run);
  const audits = auditsOf(run).map((o) => o.id);
  const node = target(run, give)?.node ?? nextGreen(run, give);
  if (node === null) {
    order(run, audits, { x: median(army.map((o) => o.pos.x)), y: median(army.map((o) => o.pos.y)) });
    return null;
  }
  order(run, [...army.map((o) => o.id), ...audits], NODE_AT[node]!, 'attackMove');
  return node;
}
