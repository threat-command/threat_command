import { outcomeFor } from '@threat-command/client/ui/endStats';
import type { SaveStart } from '../save/types';
import type { ReplayFinish, ReplayTape, SkirmishSlotSetup } from '../sim/protocol';
import { LOCAL_PLAYER } from '../sim/protocol';
import type { ReplayEntry } from './port';

export const REPLAY_SCHEMA = 'gen.replay/0';
export interface ReplayRecord {
  readonly schema: typeof REPLAY_SCHEMA;
  readonly entry: ReplayEntry;
  readonly start: SaveStart;
  readonly finish: ReplayFinish;
}

export const OTHER_VERSION = 'This replay was recorded with a different version of the simulation and cannot be played.';

export function recordReplay(id: string, start: SaveStart, finish: ReplayFinish, finishedAt: string): ReplayRecord {
  const slots = finish.setup.skirmish.slots ?? [];
  return {
    schema: REPLAY_SCHEMA, start: structuredClone(start), finish,
    entry: {
      id, finishedAt, mapLabel: start.map.label, tick: finish.tape.tick,
      players: slots.map((slot: SkirmishSlotSetup, i) => ({ player: i + 1, faction: slot.faction, team: slot.team ?? 0,
        ...(slot.general === undefined ? {} : { general: slot.general }), ...(slot.difficulty === null ? {} : { difficulty: slot.difficulty }) })),
      result: finish.winners.length === 0 ? 'draw' : outcomeFor(LOCAL_PLAYER, finish.winners),
      ...(start['guided'] === true ? { guided: true as const } : {}),
    },
  };
}

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const hash = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}$/.test(v);
const tick = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

function validTape(t: unknown): t is ReplayTape {
  if (!object(t) || !tick(t.tick) || !hash(t.hash) || !hash(t.controllersHash) || typeof t.contentHash !== 'string' || t.contentHash === '' || typeof t.simVersion !== 'string') return false;
  const end = t.tick;
  let last = 0;
  if (!Array.isArray(t.log) || !t.log.every((c: unknown) => {
    if (!object(c) || !tick(c.tick) || c.tick < last || c.tick > end || (c.source !== 'ai' && c.source !== 'player') || !object(c.command) || typeof c.command.type !== 'string') return false;
    last = c.tick;
    return true;
  })) return false;
  last = 0;
  return Array.isArray(t.checkpoints) && t.checkpoints.every((c: unknown) => {
    if (!Array.isArray(c) || c.length !== 2 || !tick(c[0]) || c[0] <= last || c[0] > end || !hash(c[1])) return false;
    last = c[0];
    return true;
  });
}

export function readReplay(value: unknown, id: string, simVersion: string): ReplayRecord {
  if (!object(value)) throw new Error('This replay is damaged and cannot be opened.');
  if (value.schema !== REPLAY_SCHEMA) throw new Error('This replay format is not supported by this version of the game.');
  const { entry, start, finish } = value;
  if (!object(entry) || entry.id !== id || typeof entry.mapLabel !== 'string' || typeof entry.finishedAt !== 'string' || !Array.isArray(entry.players) ||
      !object(start) || start.kind !== '2050.skirmish' || !object(start.setup) || !Array.isArray(start.slots) || !object(start.map) || typeof start.map.id !== 'string' ||
      typeof start.map.logicHash !== 'string' || !/^[a-f\d]{64}$/.test(start.map.logicHash) ||
      !object(finish) || !validTape(finish.tape) || entry.tick !== finish.tape.tick || !object(finish.setup) || !Number.isSafeInteger(finish.setup.seed) ||
      !object(finish.setup.skirmish) || !Array.isArray(finish.setup.skirmish.slots) || !Array.isArray(finish.winners) || !Array.isArray(finish.stats)) {
    throw new Error('This replay is damaged and cannot be opened.');
  }
  if (finish.tape.simVersion !== simVersion) throw new Error(OTHER_VERSION);
  return value as unknown as ReplayRecord;
}
