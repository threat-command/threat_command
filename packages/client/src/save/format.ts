// The saved-game document `gen.save/2` (docs/formats/save.md, docs/plans/save-load.md): how the game started, the sim's command log and hash checkpoints, the viewer's camera
// and selection, and the metadata the save screens list. At heart a replay: a load starts the same game and the sim worker replays the log to the save tick. Stage 2 adds
// full-state checkpoints (`sim.state`), which a load of the same build restores instead of replaying; any other build, or a refused checkpoint, falls back to the replay.
// `gen.save/1` (no `sim.state`) still loads. Pure and browser-safe. `start` belongs to the game that made the save (its launcher reads it); everything else is checked here.

export const SAVE_SCHEMA = 'gen.save/2';
/** The schemas this build reads: stage 1's replay saves, and stage 2's with checkpoints. */
export const SAVE_SCHEMAS = ['gen.save/1', 'gen.save/2'] as const;
/** The export file's extension: one JSON document, the thumbnail inline. */
export const SAVE_FILE_EXT = '.tcsave';

export type SaveKind = 'manual' | 'autosave' | 'quicksave';

/** One command as the world logged it: the tick it was applied on, who issued it, the command itself (the sim's `Command`, kept opaque here). */
export interface SaveCommandV1 { tick: number; source: 'player' | 'ai'; command: { type: string; player: number; [k: string]: unknown } }

export interface SavePlayerV1 { player: number; kind: 'human' | 'ai'; difficulty: string | null; faction: string; color: number; start: number; team?: number }

export interface SaveMetaV1 {
  /** What the list shows; the player may rename it. */
  title: string;
  kind: SaveKind;
  /** The game the save belongs to (`zh`, `2050`, `fixture`): the save screens of one game list only its saves. */
  game: string;
  map: { id: string; label: string; logicHash: string | null };
  players: SavePlayerV1[];
  /** The game was the guided first game (docs/plans/first-game.md); absent on every other save and on saves from before the mark. */
  guided?: true;
  /** The save tick (30 per second). */
  tick: number;
  /** Wall-clock time of the save, ISO 8601. */
  savedAt: string;
  /** The build that made it (`__GEN_BUILD__.id`); informational, a different build still loads a save whose hashes agree. */
  build: string | null;
}

/**
 * One full-state checkpoint (save/load stage 2): the sim worker's checkpoint JSON (`{ world, host }`) at `tick`, gzip-compressed and base64-encoded. `hash` and `controllersHash`
 * are the world's at `tick` (the restore must give them); `bytes` is the JSON's length, `packed` the compressed size.
 */
export interface SaveCheckpointV2 { tick: number; hash: string; controllersHash: string; bytes: number; packed: number; data: string }

/** `sim.state`: the checkpoints, ascending tick, and the build they belong to. A load takes them only when its sim version and checkpoint format are these. */
export interface SaveStateV2 {
  /** A hash of the sim's sources (the worker's `virtual:gen-sim-version`). */
  simVersion: string;
  /** The checkpoint layout (`CHECKPOINT_FORMAT` of @threat-command/sim). */
  format: number;
  encoding: 'json+gzip+base64';
  checkpoints: SaveCheckpointV2[];
}

export interface SaveSimV1 {
  tick: number;
  /** `SimContent.contentHash` of the compiled ruleset after the start overlays. */
  contentHash: string;
  hash: string;
  controllersHash: string;
  checkpointEvery: number;
  checkpoints: [number, string][];
  log: SaveCommandV1[];
  /** Commands queued for the tick after the save. */
  pending: SaveCommandV1[];
  /** gen.save/2: the full-state checkpoints; absent in a gen.save/1 document and in a save whose checkpoint could not be made. */
  state?: SaveStateV2;
}

export interface SaveClientV1 {
  camera: { x: number; y: number; zoom: number; yaw: number; pitchDeg?: number };
  selection: number[];
  /** Control groups 1-9 by number. */
  groups: Record<string, number[]>;
  /** The camera bookmarks 1-4 by number (2050 K3; absent in a save made before them, and then there are none). */
  bookmarks?: Record<string, { x: number; y: number; zoom: number; yaw: number; pitchDeg?: number }>;
  speed: number;
}

export interface SaveV1 {
  schema: (typeof SAVE_SCHEMAS)[number];
  meta: SaveMetaV1;
  /** How the game started, for the game's own launcher: `kind` names it (`setup.skirmish`, `2050.skirmish`, `fixture.skirmish`); the rest is that launcher's. */
  start: { kind: string } & Record<string, unknown>;
  sim: SaveSimV1;
  client: SaveClientV1;
}

/** The export file: the save with its thumbnail as a data URL (null when it had none). */
export type SaveFileV1 = SaveV1 & { thumbnail: string | null };

export class SaveFormatError extends Error {
  constructor(message: string) { super(message); this.name = 'SaveFormatError'; }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isHex8 = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}$/.test(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

function commandsOk(v: unknown, what: string): SaveCommandV1[] {
  if (!Array.isArray(v)) throw new SaveFormatError(`the save's ${what} is not a list`);
  let last = 0;
  for (const [i, c] of v.entries()) {
    if (!isObj(c) || !isInt(c.tick) || (c.source !== 'player' && c.source !== 'ai') || !isObj(c.command) || typeof c.command.type !== 'string' || typeof c.command.player !== 'number') {
      throw new SaveFormatError(`the save's ${what} has a bad entry at ${i}`);
    }
    if (c.tick < last) throw new SaveFormatError(`the save's ${what} is out of tick order at ${i}`);
    last = c.tick;
  }
  return v as SaveCommandV1[];
}

/**
 * A save document checked and typed. Throws `SaveFormatError` with a sentence the player can read: not a save, a save of a newer format, or a broken one. The `start` block is
 * only checked for its `kind`; the game's launcher checks the rest.
 */
export function parseSave(input: string | Uint8Array | unknown): SaveV1 {
  let v: unknown = input;
  if (typeof input === 'string' || input instanceof Uint8Array) {
    const text = typeof input === 'string' ? input : new TextDecoder().decode(input);
    try { v = JSON.parse(text); } catch { throw new SaveFormatError('this is not a saved game (not JSON)'); }
  }
  if (!isObj(v) || typeof v.schema !== 'string') throw new SaveFormatError('this is not a saved game');
  if (!(SAVE_SCHEMAS as readonly string[]).includes(v.schema)) {
    const m = /^gen\.save\/(\d+)$/.exec(v.schema);
    if (m !== null && Number(m[1]) > 2) throw new SaveFormatError(`this save was made by a newer build (${v.schema}); this build reads ${SAVE_SCHEMAS.join(' and ')}`);
    throw new SaveFormatError(`this is not a saved game (${v.schema})`);
  }
  const { meta, start, sim, client } = v;
  if (!isObj(meta) || typeof meta.title !== 'string' || typeof meta.game !== 'string' || !isInt(meta.tick) || typeof meta.savedAt !== 'string' || !isObj(meta.map) || !Array.isArray(meta.players)) {
    throw new SaveFormatError('the save has no readable description (meta)');
  }
  if (meta.kind !== 'manual' && meta.kind !== 'autosave' && meta.kind !== 'quicksave') throw new SaveFormatError(`the save's kind "${String(meta.kind)}" is unknown`);
  if (!isObj(start) || typeof start.kind !== 'string' || start.kind === '') throw new SaveFormatError('the save does not say how its game started');
  if (!isObj(sim) || !isInt(sim.tick) || typeof sim.contentHash !== 'string' || !isHex8(sim.hash) || !isHex8(sim.controllersHash) || !isInt(sim.checkpointEvery) || sim.checkpointEvery === 0 || !Array.isArray(sim.checkpoints)) {
    throw new SaveFormatError('the save\'s game state (sim) is broken');
  }
  if (sim.tick !== meta.tick) throw new SaveFormatError(`the save's tick does not agree with itself (${sim.tick} and ${meta.tick})`);
  for (const cp of sim.checkpoints) if (!Array.isArray(cp) || cp.length !== 2 || !isInt(cp[0]) || !isHex8(cp[1])) throw new SaveFormatError('the save has a broken checkpoint');
  commandsOk(sim.log, 'command log');
  commandsOk(sim.pending, 'pending commands');
  if (!isObj(client) || !isObj(client.camera) || !Array.isArray(client.selection) || !isObj(client.groups) || typeof client.speed !== 'number') throw new SaveFormatError('the save\'s view (client) is broken');
  if (sim.state !== undefined) {
    if (v.schema === 'gen.save/1') throw new SaveFormatError('a gen.save/1 document has no checkpoints (sim.state)');
    stateOk(sim.state, sim.tick as number);
  }
  return v as unknown as SaveV1;
}

/** `sim.state` of a gen.save/2 document. A broken one refuses the whole save: a load could fall back to the replay, but a save that lies about itself is not trusted. */
function stateOk(st: unknown, tick: number): void {
  if (!isObj(st) || typeof st.simVersion !== 'string' || !isInt(st.format) || st.encoding !== 'json+gzip+base64' || !Array.isArray(st.checkpoints)) throw new SaveFormatError('the save\'s checkpoints (sim.state) are broken');
  let last = -1;
  for (const [i, c] of st.checkpoints.entries()) {
    if (!isObj(c) || !isInt(c.tick) || !isHex8(c.hash) || !isHex8(c.controllersHash) || !isInt(c.bytes) || !isInt(c.packed) || typeof c.data !== 'string') throw new SaveFormatError(`the save's checkpoint ${i} is broken`);
    if (c.tick <= last || c.tick > tick) throw new SaveFormatError(`the save's checkpoint ${i} is out of order (tick ${c.tick})`);
    last = c.tick;
  }
}

/** The game time of a tick as the screens show it: `12:05`, or `1:02:07` past an hour. */
export function gameClock(tick: number): string {
  const s = Math.floor(tick / 30);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** The default title of a save: the map and the game time (EA's save description defaults to the map name and the date). */
export function defaultTitle(mapLabel: string, tick: number, kind: SaveKind = 'manual'): string {
  const what = kind === 'autosave' ? 'Autosave' : kind === 'quicksave' ? 'Quicksave' : mapLabel;
  return kind === 'manual' ? `${what} ${gameClock(tick)}` : `${what}: ${mapLabel} ${gameClock(tick)}`;
}
