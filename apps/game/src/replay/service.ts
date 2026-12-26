import { MemoryContentStore, type ContentStore } from '@threat-command/client/store/contentStore';
import type { ReplayLibrary } from '@threat-command/client/store/replays';
import type { ProfilePort } from '../profile/port';
import type { SaveStart } from '../save/types';
import { LOCAL_PLAYER, type ReplayControl, type ReplayFinish, type ReplayStatus } from '../sim/protocol';
import type { CurrentMatchState, ReplayEntry, ReplayPlayback, ReplayPort, ReplaySpeed, ReplayView } from './port';
import { REPLAY_SCHEMA, readReplay, recordReplay, type ReplayRecord } from './record';

const message = (e: unknown): string => e instanceof Error ? e.message : String(e);
const SESSION_ONLY = 'Browser storage is unavailable. Replays are kept only until this page closes.';
const NOT_RECORDED = 'This match has no recording: a match is recorded when it ends.';
const enc = new TextEncoder();
const dec = new TextDecoder();

/** A replay file's name: "Calder Ford - Victory - 2026-12-17 1957.tcreplay" (the map, the result, when the match ended). */
export function replayFileName(entry: Pick<ReplayEntry, 'mapLabel' | 'result' | 'finishedAt'>): string {
  const at = new Date(entry.finishedAt);
  const two = (n: number): string => String(n).padStart(2, '0');
  const when = Number.isNaN(at.getTime()) ? '' : `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}${two(at.getMinutes())}`;
  const result = entry.result === 'victory' ? 'Victory' : entry.result === 'defeat' ? 'Defeat' : 'Draw';
  const stem = [entry.mapLabel || 'Skirmish', result, when].filter((x) => x !== '').join(' - ').replace(/[^\w .-]+/g, '_').trim();
  return `${stem || 'replay'}.tcreplay`;
}

/** A replay file (a `.tcreplay`, the library's own `gen.replay/0` record) read and checked like a library recording. Throws with the reason it cannot be played. */
/** A replay file larger than this is refused before it is read (a 60-minute game's recording is a few MB). */
export const MAX_REPLAY_FILE_BYTES = 64 * 1024 * 1024;

export async function readReplayFile(file: Blob, simVersion: string): Promise<ReplayRecord> {
  if (file.size > MAX_REPLAY_FILE_BYTES) throw new Error('This file is too large to be a replay.');
  let value: unknown;
  try { value = JSON.parse(dec.decode(new Uint8Array(await file.arrayBuffer()))); } catch { throw new Error('This file is not a replay.'); }
  const id = typeof value === 'object' && value !== null ? (value as { entry?: { id?: unknown } }).entry?.id : undefined;
  if (typeof id !== 'string') throw new Error((value as { schema?: unknown } | null)?.schema === REPLAY_SCHEMA ? 'This replay is damaged and cannot be opened.' : 'This file is not a replay.');
  return readReplay(value, id, simVersion);
}

export class ReplayService implements ReplayPort, ProfilePort {
  private libraryP: Promise<ReplayLibrary<ReplayEntry, Pick<ReplayFinish, 'winners' | 'stats'>>> | null = null;
  private pending: Promise<void> = Promise.resolve();
  private warning: string | null = null;
  private state: ReplayPlayback | null = null;
  private latest: ReplayStatus | null = null;
  private active: ReplayRecord | null = null;
  /** The last match this page recorded, kept so its score screen can save it even when the library could not (too large, or no storage). */
  private last: ReplayRecord | null = null;
  private opening = false;
  private request = 0;
  private readonly listeners = new Set<(state: ReplayPlayback | null) => void>();

  constructor(private readonly deps: {
    store(): Promise<ContentStore>;
    simVersion: string;
    send(control: ReplayControl): void;
    stopMatch(): void;
    warn(text: string): void;
    /** The match being played or just finished (its `replayMatchId`), or null: a game that is not recorded, or none. */
    currentMatch?(): string | null;
  }) {}

  get recording(): ReplayRecord | null { return this.active; }

  private library(): NonNullable<ReplayService['libraryP']> {
    return this.libraryP ??= Promise.all([
      import('@threat-command/client/store/replays'),
      this.deps.store().catch(() => new MemoryContentStore()),
    ]).then(([{ ReplayLibrary }, store]) => new ReplayLibrary(store.writable ? store : new MemoryContentStore(), `replays-${crypto.randomUUID()}`));
  }

  capture(start: SaveStart, finish: ReplayFinish): void {
    if (this.active !== null || start.kind !== '2050.skirmish' || start.replayMatchId !== finish.matchId) return;
    const record = recordReplay(finish.matchId, start, finish, new Date().toISOString());
    this.last = record;
    this.pending = this.pending.then(async () => {
      const lib = await this.library();
      await lib.write(record.entry, { winners: finish.winners, stats: finish.stats }, record);
      this.warning = null;
    }).catch((e: unknown) => {
      this.warning = `The last replay could not be saved. ${message(e)}`;
      this.deps.warn(this.warning);
    });
  }

  private notice(store: ContentStore): string | null {
    return [store.kind === 'memory' ? SESSION_ONLY : null, this.warning].filter(Boolean).join(' ') || null;
  }

  async list(): Promise<{ entries: readonly ReplayEntry[]; notice: string | null }> {
    await this.pending;
    try {
      const lib = await this.library();
      // The version is only in the record, so every stored replay is read. An unreadable one stays unmarked and says why when opened.
      const entries = await Promise.all((await lib.list()).map(async (entry): Promise<ReplayEntry> => {
        const record = await lib.read(entry.id).catch(() => null) as Partial<ReplayRecord> | null;
        const version = record?.finish?.tape?.simVersion;
        return version === undefined || version === this.deps.simVersion ? entry : { ...entry, stale: true };
      }));
      return { entries, notice: this.notice(lib.store) };
    } catch (e) { return { entries: [], notice: message(e) }; }
  }

  async loadProfile(): ReturnType<ProfilePort['loadProfile']> {
    await this.pending;
    try {
      const lib = await this.library();
      const { projectProfile } = await import('../profile/project');
      return { ...projectProfile(await lib.completed(), LOCAL_PLAYER), notice: this.notice(lib.store) };
    } catch (e) { return { history: [], factions: [], generals: [], notice: message(e) }; }
  }

  /** Whether the game being played (or just finished) has a recording to save: the score screen offers Save replay for `ready`, and says when it will be for `later`. */
  async currentMatchState(): Promise<CurrentMatchState> {
    const id = this.deps.currentMatch?.() ?? null;
    if (id === null) return 'none';
    await this.pending;
    if (this.last?.entry.id === id) return 'ready';
    const raw = await (await this.library()).read(id).catch(() => null);
    return raw === null ? 'later' : 'ready';
  }

  /**
   * Save replay (docs/plans/save-load.md section 10, stage 3): the match just finished as a file to keep, the same `gen.replay/0` record the library holds (which keeps only the
   * newest MAX_REPLAYS). Throws when the match has no recording (it is not over yet, or it is not a recorded kind of game).
   */
  async currentMatchFile(): Promise<{ name: string; bytes: Uint8Array }> {
    await this.pending;
    const id = this.deps.currentMatch?.() ?? null;
    if (id === null) throw new Error(NOT_RECORDED);
    let record = this.last?.entry.id === id ? this.last : null;
    if (record === null) {
      const raw = await (await this.library()).read(id).catch(() => null);
      if (raw !== null) record = readReplay(raw, id, this.deps.simVersion);
    }
    if (record === null) throw new Error(NOT_RECORDED);
    return { name: replayFileName(record.entry), bytes: enc.encode(JSON.stringify(record)) };
  }

  async open(id: string, launch: (start: SaveStart) => Promise<void>): Promise<void> {
    const request = ++this.request;
    await this.pending;
    const raw = await (await this.library()).read(id);
    if (this.request !== request) return;
    if (raw === null) throw new Error('This replay is no longer in the library.');
    await this.play(readReplay(raw, id, this.deps.simVersion), launch);
  }

  /** Watches a replay file (a `.tcreplay` from Save replay): played as it is, not added to the library, so it is not counted again in the profile. */
  async openFile(file: Blob, launch: (start: SaveStart, entry: ReplayEntry) => Promise<void>): Promise<void> {
    const request = ++this.request;
    const record = await readReplayFile(file, this.deps.simVersion);
    if (this.request !== request) return;
    await this.play(record, (start) => launch(start, record.entry));
  }

  private async play(record: ReplayRecord, launch: (start: SaveStart) => Promise<void>): Promise<void> {
    if (this.active !== null) this.deps.send({ t: 'replay.exit' });
    this.active = record;
    this.latest = null;
    this.opening = true;
    this.publish({ entry: record.entry, phase: 'opening', tick: 0, paused: true, speed: 1, viewer: 1, message: null });
    try {
      this.deps.stopMatch();
      await launch(structuredClone(record.start));
      if (this.active !== record) return;
      if (this.latest === null) throw new Error('The replay did not start.');
      this.opening = false;
      this.status(this.latest);
    } catch (e) {
      if (this.active !== record) return;
      this.clear();
      throw e;
    }
  }

  pause(paused: boolean): void { this.send({ t: 'replay.pause', paused }); }
  speed(speed: ReplaySpeed): void { this.send({ t: 'replay.speed', speed }); }
  seek(tick: number): void { this.send({ t: 'replay.seek', tick }); }
  viewer(viewer: ReplayView): void { this.send({ t: 'replay.viewer', viewer }); }
  private send(control: ReplayControl): void { if (this.active !== null && !this.opening) this.deps.send(control); }

  exit(): void {
    ++this.request;
    if (this.active !== null) this.clear();
  }

  private clear(): void {
    this.deps.send({ t: 'replay.exit' });
    this.active = null;
    this.latest = null;
    this.opening = false;
    this.deps.stopMatch();
    this.publish(null);
  }

  status(state: ReplayStatus): void {
    if (this.active === null) return;
    this.latest = state;
    if (!this.opening) this.publish({ entry: this.active.entry, ...state });
  }

  subscribe(fn: (state: ReplayPlayback | null) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => { this.listeners.delete(fn); };
  }

  private publish(state: ReplayPlayback | null): void {
    this.state = state;
    for (const fn of this.listeners) fn(state);
  }
}
