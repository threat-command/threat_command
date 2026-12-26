// The Zero Hour game's `MusicPlayerApi`, over the install's own music (apps/game/src/audio/music.ts runs the install's music programs; this adapter is what the in-game music player
// sees). It lists the in-match tracks of the program the local player's faction is running (`skirmish.usa` ... as compiled from the install's own scripts: the tracks are read from
// the install at run time, none is named here) and nothing from the 2050 pack.
//
// Two modes. By default the install's program plays the music exactly as before (its timers, its cycles). As soon as the player picks a track, skips, turns a track off or moves one,
// this adapter takes the channel over: the program's own track changes are held back and the match playlist plays in the player's order, skipping the tracks that are off, one after
// another. "Reset to default" gives the channel back to the program and starts it again from its beginning.
//
// Limits: the install's music files carry no titles, artists or lengths, so a track is named from its install id (`Game_USA_01` is "USA 01"), has no credit line (the music is the install's own) and has
// no length; the elapsed time is read from the audio element. The victory and defeat music (which EA's scripts play when a game ends) is not part of the playlist: the player hides when
// the end sequence starts.
import type { MusicChange, MusicContext, MusicPlayerApi, MusicPrefs, MusicTrack, NowPlaying } from '../music/musicApi';

export interface ZhMusicHost {
  /** The in-match tracks of the running program, install ids with their install files; null while no match program runs. */
  programTracks(): { id: string; file: string }[] | null;
  /** A match is on and its end sequence has not started. */
  inMatch(): boolean;
  /** The track the music channel plays now. */
  currentTrack(): string | null;
  positionS(): number;
  playTrack(id: string): void;
  /** Starts the install's program again from its beginning (the channel is its again). */
  restartProgram(): void;
  setVolume(v: number): void;
  volume(): number;
}

const FADE_MS = 1000;

/** "Game_USA_01" -> "USA 01": the install's own id, made readable. */
export function titleOfInstallId(id: string): string {
  return id.replace(/^game_/i, '').replace(/_+/g, ' ').trim() || id;
}

/** Natural order of the install ids (`Game_USA_2` before `Game_USA_10`). */
export const naturalCompare = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

export class ZhMusicPlayer implements MusicPlayerApi {
  private p: { order: string[]; disabled: string[] } = { order: [], disabled: [] };
  private manual = false;
  private readonly listeners = new Set<(why: MusicChange) => void>();

  constructor(private readonly host: ZhMusicHost) {}

  private emit(why: MusicChange = 'prefs'): void { for (const cb of this.listeners) cb(why); }
  onChange(cb: (why: MusicChange) => void): () => void { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }

  private install(): { id: string; file: string }[] { return [...(this.host.programTracks() ?? [])].sort((a, b) => naturalCompare(a.id, b.id)); }

  tracks(): MusicTrack[] {
    return this.install().map((t) => ({
      id: t.id, file: t.file, title: titleOfInstallId(t.id), artist: '', album: '', licence: '', licenceUrl: '', sourceUrl: '', durationS: 0,
      contexts: ['game'] as MusicContext[], defaultOn: true,
    }));
  }

  context(): MusicContext | null { return this.host.inMatch() && this.host.programTracks() !== null ? 'game' : null; }

  /** The playlist in the player's order (ids), the tracks the player has not placed after the placed ones. */
  private ordered(): string[] {
    const ids = this.install().map((t) => t.id);
    const rank = new Map(this.p.order.map((id, i) => [id, i] as const));
    return ids.map((id, i) => ({ id, i })).sort((a, b) => (rank.get(a.id) ?? 1e6 + a.i) - (rank.get(b.id) ?? 1e6 + b.i)).map((x) => x.id);
  }

  private enabled(): string[] { return this.ordered().filter((id) => !this.p.disabled.includes(id)); }

  /** The player's own choices (a track off, a different order) or a pick/skip put this adapter in charge of the channel. */
  private get controlling(): boolean {
    if (this.manual) return true;
    if (this.p.disabled.length > 0) return true;
    const def = this.install().map((t) => t.id);
    const now = this.ordered();
    return now.some((id, i) => id !== def[i]);
  }

  nowPlaying(): NowPlaying | null {
    const id = this.host.currentTrack();
    if (id === null || this.context() === null || !this.install().some((t) => t.id.toLowerCase() === id.toLowerCase())) return null;
    return { trackId: this.install().find((t) => t.id.toLowerCase() === id.toLowerCase())!.id, positionS: this.host.positionS(), durationS: 0 };
  }

  private playId(id: string): void {
    this.manual = true;
    this.host.playTrack(id);
    this.emit();
  }

  skip(): void {
    if (this.context() === null) return;
    const next = this.after(this.nowPlaying()?.trackId ?? null);
    if (next !== null) this.playId(next);
  }

  /** The enabled track after `from` in the playlist (wrapping); the first enabled one when `from` is not in it. */
  private after(from: string | null): string | null {
    const all = this.ordered();
    const on = this.enabled();
    if (on.length === 0) return null;
    const at = from === null ? -1 : all.indexOf(from);
    for (let k = 1; k <= all.length; k++) {
      const id = all[(at + k + all.length) % all.length] as string;
      if (!this.p.disabled.includes(id)) return id;
    }
    return on[0] ?? null;
  }

  play(trackId: string): void {
    if (this.context() === null || !this.install().some((t) => t.id === trackId) || this.p.disabled.includes(trackId)) return;
    this.playId(trackId);
  }

  setPrefs(prefs: MusicPrefs): void {
    const known = new Set(this.install().map((t) => t.id));
    const order = (prefs.order ?? []).filter((id) => known.size === 0 || known.has(id));
    let disabled = (prefs.disabled ?? []).filter((id) => known.size === 0 || known.has(id));
    if (known.size > 0 && [...known].every((id) => disabled.includes(id))) disabled = []; // a playlist always keeps a track on
    this.p = { order, disabled };
    // with the playlist in charge: nothing playing yet (the stored choices reach this adapter after the match began) starts the first track on; the track playing now off moves on
    const cur = this.nowPlaying()?.trackId ?? null;
    if (this.context() !== null && this.controlling) {
      if (cur === null) { const first = this.enabled()[0]; if (first !== undefined) this.host.playTrack(first); }
      else if (disabled.includes(cur)) { const next = this.after(cur); if (next !== null) this.host.playTrack(next); }
    }
    this.emit();
  }

  prefs(): MusicPrefs { return { order: [...this.p.order], disabled: [...this.p.disabled] }; }

  reset(): void {
    this.p = { order: [], disabled: [] };
    this.manual = false;
    if (this.context() !== null) this.host.restartProgram();
    this.emit();
  }

  setVolume(volume: number): void { this.host.setVolume(volume); this.emit('volume'); }
  volume(): number { return this.host.volume(); }

  /** The tracks that are on, in the player's order. */
  queue(): string[] { return this.context() === null ? [] : this.enabled(); }

  /** The install's program picks the next track by its own scripts, in no shuffle of ours. */
  shuffled(): boolean { return false; }

  // ---- what the music subsystem calls ----

  /** The install's program asked for a track. False: hold it back, the player's playlist is in charge. */
  allowProgramTrack(_track: string): boolean { return !this.controlling; }

  /** The match began: with the playlist in charge the first track on starts now, as the program's own first track would. */
  matchStarted(): void {
    if (!this.controlling) return;
    const first = this.enabled()[0];
    if (first !== undefined) this.host.playTrack(first);
    this.emit();
  }

  private fails = 0;

  /** A track ended or could not be played (`failed`): with the playlist in charge, the next one on follows. A run of failures as long as the playlist stops it (no file plays). */
  trackFinished(track: string, failed = false): void {
    if (!this.controlling || this.context() === null) return;
    const t = this.install().find((x) => x.id.toLowerCase() === track.toLowerCase());
    if (t === undefined) return;
    this.fails = failed ? this.fails + 1 : 0;
    if (this.fails > this.install().length) return;
    const next = this.after(t.id);
    if (next !== null) { this.host.playTrack(next); this.emit(); }
  }

  /** The fade the subsystem plays the player's picks with. */
  static readonly fadeMs = FADE_MS;
}
