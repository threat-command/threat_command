// The player's playlist choices (which tracks are off, in what order), kept per browser and per game: the 2050 game and Zero Hour each have their own key, so one game's choices never
// reach the other. Every storage access is guarded (a private window or blocked site data throws): the player then works for the session and forgets on reload.
import type { MusicPrefs } from './musicApi';

export type MusicGame = '2050' | 'zh';
export type PrefsStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const prefsKey = (game: MusicGame): string => `gen.music.prefs.${game}`;

const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : []);

/** The stored prefs, or null when there are none (or they cannot be read). Reads defensively: a hand-edited or old value gives what is usable of it. */
export function loadPrefs(storage: PrefsStorage | null, game: MusicGame): MusicPrefs | null {
  if (storage === null) return null;
  try {
    const raw = storage.getItem(prefsKey(game));
    if (raw === null) return null;
    const o = JSON.parse(raw) as { order?: unknown; disabled?: unknown } | null;
    if (o === null || typeof o !== 'object') return null;
    const o2 = o as { enabled?: unknown };
    return { order: strings(o.order), disabled: strings(o.disabled), enabled: strings(o2.enabled) };
  } catch {
    return null;
  }
}

export function savePrefs(storage: PrefsStorage | null, game: MusicGame, prefs: MusicPrefs): void {
  if (storage === null) return;
  try { storage.setItem(prefsKey(game), JSON.stringify({ order: prefs.order ?? [], disabled: prefs.disabled ?? [], enabled: prefs.enabled ?? [] })); } catch { /* not persisted */ }
}

export function clearPrefs(storage: PrefsStorage | null, game: MusicGame): void {
  if (storage === null) return;
  try { storage.removeItem(prefsKey(game)); } catch { /* nothing stored that we could clear */ }
}

/** The browser's storage, or null when the accessor throws. */
export function browserStorage(): PrefsStorage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}
