// Shared set-up for the mission director tests (docs/plans/campaign.md section 6): a flat u2050 world with a compiled mission, three players (slot 1 Argent, slot 2 Kiln,
// slot 3 a Kiln script player allied to slot 2), the director installed, and a Command Hub for each slot player so the victory service has someone to count.
import { compileMission } from '@threat-command/packs/sim';
import type { MissionDoc } from '@threat-command/packs/sim';
import type { LoggedCommand, MissionDirector, PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { compileContent, createMissionDirector, createSim, flat, placeMission, realParts, rulesetFromFiles } from '../../src';
import { loadU2050Files } from '../fixtures/u2050';

/** The default mission: no triggers, no teams. Tests spread their own into it. */
export function missionDoc(over: Partial<MissionDoc> = {}): MissionDoc {
  return {
    schema: 'gen.mission/0', id: 'test', version: 1, number: 'T.1', act: 0, words: 'test', map: { core: 'flat' }, difficulty: { default: 'easy' }, setup: { cash: 0 },
    players: [
      { slot: 1, kind: 'human', faction: 'u2050.FactionArgent', general: 'g', start: 1, team: 1 },
      { slot: 2, kind: 'ai', faction: 'u2050.FactionKiln', general: 'g', start: 2, team: 2, level: { easy: 'easy', normal: 'normal', hard: 'hard' } },
      { slot: 3, kind: 'script', faction: 'u2050.FactionKiln', team: 2, colorOf: 2 },
    ],
    areas: [{ id: 'landing', circle: [600, 600, 100] }, { id: 'ridge', circle: [1500, 600, 100] }],
    units: [], teams: [], objectives: [], triggers: [],
    ...over,
  };
}

export interface MissionWorld {
  world: World;
  events: SimEvent[];
  hubs: Record<number, SimObject>;
  make(template: string, owner: number, x: number, y: number): SimObject;
  run(n: number): SimEvent[];
  ofType<T extends SimEvent['type']>(type: T): Extract<SimEvent, { type: T }>[];
}

export interface MissionWorldOptions {
  /** Install the mission director (default true). Off: a replay of its commands. */
  director?: boolean;
  /** Run the director (and any controller) on the guarded read-only view. */
  guard?: boolean;
  /** Replaces the real director (a test director that misbehaves). */
  with?: (world: World) => MissionDirector;
  seed?: number;
}

const players: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'allies' }] },
  { index: 3, faction: 'u2050.FactionKiln', color: 2, money: 0 },
];

export function missionWorld(doc: MissionDoc, opts: MissionWorldOptions = {}): MissionWorld {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = flat(300, 300, 0);
  const parts = realParts(map, content);
  const world = createSim({
    seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true,
    mission: compileMission(doc),
    ...(opts.guard === true ? { guardControllers: true } : {}),
  });
  parts.bind?.(world);
  const events: SimEvent[] = [];
  const make = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = world.create(template, owner, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  const hubs: Record<number, SimObject> = { 1: make('u2050.CommandHub', 1, 300, 300), 2: make('u2050.CommandHub', 2, 2200, 2200) };
  placeMission(world);
  if (opts.director !== false) world.setDirector?.(opts.with === undefined ? createMissionDirector(world) : opts.with(world));
  const run = (n: number): SimEvent[] => {
    const out: SimEvent[] = [];
    for (let i = 0; i < n; i++) {
      const r = world.step();
      events.push(...r.events);
      out.push(...r.events);
    }
    return out;
  };
  return { world, events, hubs, make, run, ofType: (type) => events.filter((e): e is never => e.type === type) as never };
}

export const issued = (g: MissionWorld): LoggedCommand[] => [...g.world.commandLog()];
