// Mission 2.3 "Burned Out": the scripted player for the headless tests. The start path is the shared `startMission` of missionHost.ts.
import { startMission } from './missionHost';
import type { Options, Run } from './missionHost';
import { idsOf, order, owned } from './missionDriver';
import type { Pt } from './missionDriver';

export const ID = 'burned-out';

export const startBurned = (o: Options): Promise<Run> => startMission(ID, o);

/** The two pockets the mission rings (burned-out.json, areas marlPit and millrace). */
export const MARL: Pt = { x: 720, y: 2050 };
export const MILL: Pt = { x: 1250, y: 2480 };

const HIDEOUT = 'u2050.Hideout';
const mine = (run: Run, template: string) => owned(run, 1).filter((o) => o.template.id === template);

/** The press of the Hideout's own pack button, as a player gives it. */
export function packHideout(run: Run): boolean {
  const h = mine(run, HIDEOUT)[0];
  if (h === undefined) return false;
  run.host.handle({ t: 'command', command: { type: 'specialPower', player: 1, objects: [h.id], power: 'u2050.Ability_HideoutPack' } as never });
  return true;
}

export function unpackCaravan(run: Run): boolean {
  const c = idsOf(run, 'Caravan');
  if (c.length === 0) return false;
  run.host.handle({ t: 'command', command: { type: 'specialPower', player: 1, objects: c, power: 'u2050.Ability_CaravanUnpack' } as never });
  return true;
}

/**
 * The scripted player for the win: at `packAt` the Hideout packs; the Caravan is ordered to `pocket` (re-ordered every 10 s), the army (Partisans, Razors) goes ahead and stays in
 * the pocket, and once the Caravan is within 60 of its goal it unpacks. Nothing else: no building, no fight beyond what the escort meets on the road.
 */
export function driveBurned(run: Run, tick: number, pocket: Pt, packAt = 5 * 30): void {
  if (tick === packAt) { packHideout(run); return; }
  if (tick < packAt || tick % 300 !== 0) return;
  const caravans = mine(run, 'u2050.Caravan');
  const escort = owned(run, 1).filter((o) => !o.template.kinds.includes('structure') && o.template.id !== 'u2050.Caravan' && !o.template.kinds.includes('aircraft'));
  if (caravans.length > 0) {
    const c = caravans[0]!;
    if (Math.hypot(c.pos.x - pocket.x, c.pos.y - pocket.y) < 60) { unpackCaravan(run); return; }
    order(run, [c.id], pocket);
  }
  if (escort.length > 0) order(run, escort.map((o) => o.id), pocket, 'attackMove');
}

