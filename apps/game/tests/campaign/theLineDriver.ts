// The scripted player for mission 3.3 (docs/plans/campaign-act3.md section 2): there is no base and no autopilot, so this driver is the whole player, and it plays the way the plan says a person
// should. One army cannot beat the whole crew (two escorts, two Assemblers, the guns of a relay) and cannot be on both branches, so it does not rush the crew. It waits on the south motorway,
// past the cannon's reach, with the Forge Crawler behind it building Rams; when an Assembler comes within reach it kills it, and then it goes after the other one wherever it has got to.
import type { World } from '@threat-command/sim';
import type { Run } from './missionHost';
import { owned } from './missionDriver';
export const ID = 'the-line';

type GameObject = ReturnType<World['objects']>[number];
export const ASSEMBLER = 'u2050.Assembler';
const CRAWLER = 'u2050.ForgeCrawler';
/** Where the army waits for the south branch: the south motorway north of the south stop, well out of the cannon's reach (the cannon stands at 2400,3857, range 480). */
export const STAGE = { x: 2400, y: 2950 };
/** An Assembler this close to the army's centre is attacked. */
export const REACH = 450;

/** The machine's live Assemblers (the script player is slot 2). */
export const assemblers = (run: Run): GameObject[] => owned(run, 2).filter((o) => o.template.id === ASSEMBLER);
export const crawlerOf = (run: Run): GameObject | undefined => owned(run, 1).find((o) => o.template.id === CRAWLER);
/** Slot 1's armed, moving units: the army (the Crawler is unarmed, and a structure never moves). */
export const armyOf = (run: Run): GameObject[] => owned(run, 1).filter((o) => !o.template.kinds.includes('structure') && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable'));
const centreOf = (os: GameObject[]) => ({ x: os.reduce((a, o) => a + o.pos.x, 0) / os.length, y: os.reduce((a, o) => a + o.pos.y, 0) / os.length });

/**
 * The player's orders, given every 10 s. `train` queues one Ram at the Crawler (the way a person queues it, with no other building standing). Returns what the army was sent at: an Assembler,
 * 'stage' when it waits, or null when nothing is left to give orders to.
 */
export function driveLine(run: Run, opts: { train?: boolean } = {}): GameObject | 'stage' | null {
  const { host } = run;
  const army = armyOf(run);
  if (army.length === 0) return null;
  const c = centreOf(army);
  const targets = assemblers(run);
  const near = targets.filter((a) => Math.hypot(a.pos.x - c.x, a.pos.y - c.y) < REACH);
  // one Assembler left: it is the only thing there is to do, wherever it is; two: wait for one to come to the army
  const target = targets.length === 1 ? targets[0] : [...near].sort((a, b) => Math.hypot(a.pos.x - c.x, a.pos.y - c.y) - Math.hypot(b.pos.x - c.x, b.pos.y - c.y))[0];
  const to = target === undefined ? STAGE : { x: target.pos.x, y: target.pos.y };
  host.handle({ t: 'command', command: { type: 'attackMove', player: 1, objects: army.map((o) => o.id), to } });
  const crawler = crawlerOf(run);
  if (crawler !== undefined) {
    // the Crawler follows 150 units behind the army's centre, towards the base it came from, and builds as it goes
    host.handle({ t: 'command', command: { type: 'move', player: 1, objects: [crawler.id], to: { x: c.x, y: Math.min(3150, c.y + 150) } } });
    if (opts.train === true) host.handle({ t: 'command', command: { type: 'train', player: 1, objects: [crawler.id], template: 'u2050.Ram', count: 1 } });
  }
  return target ?? 'stage';
}
