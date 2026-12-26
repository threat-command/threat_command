// A save keeps its campaign mission (docs/formats/save.md `start.mission`): the compiled mission inline, so a load plays the version the save was made on.
// Pure; the launcher reads it back and passes it to `launch` as `SkirmishSetup.mission`.
import { MISSION_DIFFICULTIES } from '@threat-command/packs/sim';
import type { MissionStart } from '@threat-command/packs/sim';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The `start.mission` of a save's start descriptor: null when the save has none (a plain skirmish), or throws when it has one that is not a compiled mission this build reads. */
export function missionStartOf(start: Readonly<Record<string, unknown>>): MissionStart | null {
  const m = start.mission;
  if (m === undefined || m === null) return null;
  const bad = (why: string): never => { throw new Error(`save: start.mission is not a mission this build reads (${why})`); };
  if (!isObject(m)) return bad('not an object');
  const c = m.mission;
  if (typeof m.id !== 'string' || !MISSION_DIFFICULTIES.includes(m.difficulty as never) || !isObject(c)) return bad('shape');
  if (c.schema !== 'gen.mission/0') return bad('schema');
  if (c.id !== m.id || c.difficulty !== m.difficulty) return bad('id or difficulty differs from the compiled mission');
  if (typeof c.hash !== 'number' || !Array.isArray(c.players) || !Array.isArray(c.triggers) || !Array.isArray(c.areas) || !Array.isArray(c.objectives)) return bad('compiled mission');
  return m as unknown as MissionStart;
}
