// The scripted player for mission 4.1 "Boot" (docs/plans/campaign-act4.md section 2). The autopilot cannot play this one (it works from a Core, and slot 1 starts with one Assembler), so
// this driver gives every order, as a person would: the Assembler builds a Core, a Fabricator and the Reactors, one at a time, on the nearest spot the placement ghost shows green
// (`checkPlacement`), away from the neutral Drone Tower on the hamlet's edge (range 180). A Reactor goes up whenever the grid is short, which is what the fault countdown asks for.
// The base grows at the hamlet beside the substation, or, for `site: 'hollow'`, after the Assembler has walked to the hollow.
import { checkPlacement, hasStatus } from '@threat-command/sim';
import type { Run } from './missionHost';
import { missionDoc } from './missionHost';
import { order, owned } from './missionDriver';
export const ID = 'boot';

const ASSEMBLER = 'u2050.Assembler';
const CORE = 'u2050.Core';
const FABRICATOR = 'u2050.Fabricator';
const REACTOR = 'u2050.Reactor';
/** The map's neutral Drone Tower on the south edge of the hamlet: it fires on anything within its 180 range, so nothing is built within 260 of it. */
const TOWER = { x: 1826.5, y: 1027.5 };
const KEEP_OFF = 260;
/** The least gap between a new building's centre and anything slot 1 owns, builder included. */
const GAP = 95;
const doc = missionDoc(ID);
const area = (id: string): { x: number; y: number } => { const c = (doc.areas ?? []).find((a) => a.id === id)?.circle; return { x: c?.[0] ?? 0, y: c?.[1] ?? 0 }; };
/** The two places to grow the base: the placed Reactor's hamlet, or the hollow at the start. */
export const SITES = { hamlet: area('substation'), hollow: area('hollow') };
export type Site = keyof typeof SITES;

export interface PowerNow { production: number; consumption: number; brownOut: boolean }
/** Slot 1's power as the world has it. */
export const powerOf = (run: Run): PowerNow => { const p = run.world.players[1]!; return { production: p.energyProduction, consumption: p.energyConsumption, brownOut: p.brownOut }; };

/** How many of a template slot 1 has, finished or still going up. */
export const countOf = (run: Run, template: string): number => owned(run, 1).filter((o) => o.template.id === template).length;
/** How many of a template slot 1 has finished. */
export const standingOf = (run: Run, template: string): number => owned(run, 1).filter((o) => o.template.id === template && !hasStatus(o.status, 'underConstruction')).length;
/** Whether the boot objective's list stands: a Core, a Fabricator and four Reactors. */
export const booted = (run: Run): boolean => standingOf(run, CORE) >= 1 && standingOf(run, FABRICATOR) >= 1 && standingOf(run, REACTOR) >= 4;

/** The nearest spot to `centre` the ghost shows green for `template`, at least `KEEP_OFF` from the Drone Tower, or null. `skip` passes over that many good spots first (a refused spot is not asked twice). */
export function spotFor(run: Run, builder: number, template: string, centre: { x: number; y: number }, skip: number): { x: number; y: number } | null {
  let left = skip;
  for (let i = 0; i < 40; i++) {
    const r = 70 + 28 * i;
    for (let j = 0; j < 16; j++) {
      const a = j * (Math.PI / 8) + i * 0.4;
      const p = { x: centre.x + Math.cos(a) * r, y: centre.y + Math.sin(a) * r };
      if (Math.hypot(p.x - TOWER.x, p.y - TOWER.y) < KEEP_OFF) continue;
      // leave a lane round everything slot 1 owns, so the Assembler is never walled in by its own buildings
      if (owned(run, 1).some((o) => Math.hypot(p.x - o.pos.x, p.y - o.pos.y) < GAP)) continue;
      if (checkPlacement(run.world, 1, builder, template, p, 0) !== 'ok') continue;
      if (left-- > 0) continue;
      return p;
    }
  }
  return null;
}

/** How long an order may stand with nothing placed before the driver tries another spot (the Assembler walks to the spot first). */
const PATIENCE = 20 * 30;

/**
 * The person at the keyboard: one build order at a time, the Core first, then a Reactor, then the Fabricator, then the Reactors up to four, and one Reactor more while the grid is short.
 * An order stands until its building is placed; if nothing is placed within 20 seconds the spot was refused and the next try takes the next spot. Call `push` every half second or so.
 */
export class BootPlayer {
  private pending: { template: string; had: number; since: number } | null = null;
  private skip = 0;
  private walked = false;
  /** Every order given, as `[tick, template]`, for a test's log. */
  readonly orders: [number, string][] = [];
  constructor(private readonly site: Site = 'hamlet') {}

  push(run: Run): string | null {
    const mine = owned(run, 1);
    const asm = mine.find((o) => o.template.id === ASSEMBLER);
    if (asm === undefined) return null;
    const centre = SITES[this.site];
    // the hollow is shrouded until the Assembler is there: walk first, build once it stands in the ring
    if (this.site === 'hollow' && Math.hypot(asm.pos.x - centre.x, asm.pos.y - centre.y) > 150) {
      if (!this.walked) { order(run, [asm.id], centre, 'move'); this.walked = true; }
      return null;
    }
    if (this.pending !== null) {
      if (countOf(run, this.pending.template) > this.pending.had) { this.pending = null; this.skip = 0; }
      else if (run.world.tick - this.pending.since < PATIENCE) return null;
      else { this.pending = null; this.skip++; }
    }
    if (mine.some((o) => o.template.kinds.includes('structure') && hasStatus(o.status, 'underConstruction'))) return null;
    const reactors = countOf(run, REACTOR);
    const power = powerOf(run);
    const next = countOf(run, CORE) < 1 ? CORE
      : reactors < (this.site === 'hamlet' ? 2 : 1) ? REACTOR
      : countOf(run, FABRICATOR) < 1 ? FABRICATOR
      : reactors < 4 ? REACTOR
      : power.brownOut || power.production < power.consumption ? REACTOR
      : null;
    if (next === null) return null;
    const at = spotFor(run, asm.id, next, centre, this.skip);
    if (at === null) return null;
    run.host.handle({ t: 'command', command: { type: 'build', player: 1, objects: [asm.id], template: next, pos: at, yaw: 0 } });
    this.pending = { template: next, had: countOf(run, next), since: run.world.tick };
    this.orders.push([run.world.tick, next]);
    return next;
  }
}
