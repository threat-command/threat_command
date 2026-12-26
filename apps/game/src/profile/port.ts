import type { ReplayEntry } from '../replay/port';

export interface ProfileMatch {
  readonly entry: ReplayEntry;
  readonly replayId: string | null;
  /** Null when team metadata cannot establish who the opponents were. */
  readonly opponents: readonly ReplayEntry['players'][number][] | null;
}

export interface ProfileTotal {
  readonly faction: string;
  /** General ID, `standard` for no named general, or null for a faction subtotal. */
  readonly general: string | null;
  readonly played: number;
  readonly won: number;
}

export interface ProfilePort {
  loadProfile(): Promise<{
    history: readonly ProfileMatch[];
    factions: readonly ProfileTotal[];
    generals: readonly ProfileTotal[];
    notice: string | null;
  }>;
}
