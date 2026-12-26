import type { SaveStart } from '../save/types';

export type ReplaySpeed = 0.5 | 1 | 2 | 4;
export interface ReplayEntry {
  readonly id: string;
  readonly finishedAt: string;  // ISO 8601
  readonly mapLabel: string;
  readonly tick: number;
  /** Team 0 is unteamed; an omitted team is unknown on older recordings. */
  readonly players: readonly { player: number; faction: string; general?: string; difficulty?: string; team?: number }[];
  readonly result: 'victory' | 'defeat' | 'draw';
  /** The match was the guided first game; absent on every other match and on recordings from before the mark. */
  readonly guided?: true;
  /** Set by `list()`, never stored: recorded by another simulation version, so it cannot be played. */
  readonly stale?: true;
}
export type ReplayView = number | null; // null = Everything
/** Save replay's answer for the game on screen: `ready` (recorded), `later` (a recorded kind of game still going: the player is out, the AIs play on), `none` (not recorded). */
export type CurrentMatchState = 'ready' | 'later' | 'none';
export interface ReplayPlayback {
  readonly entry: ReplayEntry;
  readonly phase: 'opening' | 'ready' | 'seeking' | 'ended' | 'error';
  readonly tick: number;
  readonly paused: boolean;
  readonly speed: ReplaySpeed;
  readonly viewer: ReplayView;
  readonly message: string | null;
}
export interface ReplayPort {
  list(): Promise<{ entries: readonly ReplayEntry[]; notice: string | null }>;
  open(id: string, launch: (start: SaveStart) => Promise<void>): Promise<void>;
  /** Watches a replay file (`.tcreplay`, the library's record as a file) without adding it to the library. */
  openFile?(file: Blob, launch: (start: SaveStart, entry: ReplayEntry) => Promise<void>): Promise<void>;
  /** Save replay on the score screen: whether the game just played has a recording yet, and that recording as a file. */
  currentMatchState?(): Promise<CurrentMatchState>;
  currentMatchFile?(): Promise<{ name: string; bytes: Uint8Array }>;
  pause(paused: boolean): void;
  speed(speed: ReplaySpeed): void;
  seek(tick: number): void;
  viewer(viewer: ReplayView): void;
  exit(): void;
  subscribe(fn: (state: ReplayPlayback | null) => void): () => void;
}
