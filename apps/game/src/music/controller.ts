// The in-game music player's logic, apart from any DOM: it works the game-context playlist of a `MusicPlayerApi` (the 2050 audio player's, or the Zero Hour adapter's), keeps the
// player's choices per browser and per game, and enforces the one rule the panel promises: at least one track of the playlist stays on. The panel (panel.ts) only draws this.
//
// Scope (solar.io, 2026-10-26): in-match music only. Menu, setup and score music are not listed and not touched; the player is "active" only while its context is `game`.
// `queue()` of the player is the truth for which tracks are on (a track's `defaultOn` only says how to turn it on: take it off `disabled`, or put it in `enabled`). `setPrefs` replaces
// the player's prefs, so every change passes the whole of them.
import type { MusicPlayerApi, MusicPrefs, MusicTrack } from './musicApi';
import { clearPrefs, loadPrefs, savePrefs } from './prefsStore';
import type { MusicGame, PrefsStorage } from './prefsStore';

export interface PlaylistRow {
  id: string;
  title: string;
  artist: string;
  album: string;
  /** The credit line to show (the track's own `credit`, else artist and licence). */
  credit: string;
  /** The full credit with the links, for the hover text. */
  creditLong: string;
  durationS: number;
  index: number;
  enabled: boolean;
  playing: boolean;
  /** False for the last track left on. */
  canDisable: boolean;
}

export interface MusicControllerOptions {
  /** Which game's choices these are, asked when they are read or written (the game is known only once its audio is set up). */
  game(): MusicGame;
  /** The game's player now, or null (the audio has not loaded, or the catalogue has no music). Asked again on every `poll`. */
  getPlayer(): MusicPlayerApi | null;
  storage: PrefsStorage | null;
}

const inGame = (t: MusicTrack): boolean => t.contexts.includes('game');

export function creditOf(t: MusicTrack): { short: string; long: string } {
  const by = [t.artist, t.album ?? ''].filter((s) => s !== '').join(' · ');
  const short = t.credit !== undefined && t.credit !== null && t.credit !== '' ? t.credit : [by, t.licence].filter((s) => s !== '').join(' · ');
  const links = [t.licenceUrl ?? '', t.sourceUrl ?? ''].filter((s) => s !== '');
  return { short, long: [short, ...links].filter((s) => s !== '').join('\n') };
}

interface FullPrefs { order: string[]; disabled: string[]; enabled: string[] }

export class MusicController {
  private player: MusicPlayerApi | null = null;
  private unsub: (() => void) | null = null;
  private booted = false;
  /** The order the rows are shown in. Kept between changes so turning a track off does not move its row. */
  private display: string[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(private readonly o: MusicControllerOptions) {}

  onChange(cb: () => void): () => void { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private emit(): void { for (const cb of this.listeners) cb(); }

  /**
   * Picks up the game's player when it appears, and applies the stored choices to it once its catalogue is there (the first call that finds tracks). Cheap; the panel calls it every
   * frame. The choices are passed to the player's `setPrefs` here, before the player is shown.
   */
  poll(): void {
    const p = this.o.getPlayer();
    if (p !== this.player) {
      this.unsub?.();
      this.unsub = null;
      this.player = p;
      this.booted = false;
      this.display = [];
      if (p !== null) this.unsub = p.onChange(() => this.emit());
      this.emit();
    }
    if (this.player !== null && !this.booted && this.gameTracks().length > 0) {
      this.booted = true;
      const stored = loadPrefs(this.o.storage, this.o.game());
      if (stored !== null) this.player.setPrefs(this.clean(stored));
      this.emit();
    }
  }

  /** Stored choices cleaned against the catalogue: unknown ids go, and a stored "everything off" is dropped (a playlist always has a track on). */
  private clean(p: MusicPrefs): FullPrefs {
    const known = new Set(this.player?.tracks().map((t) => t.id) ?? []);
    const keep = (ids: string[] | undefined): string[] => (ids ?? []).filter((id) => known.has(id));
    const out: FullPrefs = { order: keep(p.order), disabled: keep(p.disabled), enabled: keep(p.enabled) };
    const game = this.gameTracks();
    if (game.length > 0 && game.every((t) => !this.isOn(t, out))) { out.disabled = []; out.enabled = []; }
    return out;
  }

  /** Whether a track is on under these choices (`defaultOn` is membership of the game defaults). */
  private isOn(t: MusicTrack, p: FullPrefs): boolean { return t.defaultOn ? !p.disabled.includes(t.id) : p.enabled.includes(t.id); }

  /** The player is there, has in-match music and is in a match. */
  active(): boolean {
    return this.player !== null && this.player.context() === 'game' && this.gameTracks().length > 0;
  }

  private gameTracks(): MusicTrack[] { return this.player === null ? [] : this.player.tracks().filter(inGame); }

  private prefs(): FullPrefs {
    const p = this.player?.prefs() ?? {};
    return { order: [...(p.order ?? [])], disabled: [...(p.disabled ?? [])], enabled: [...(p.enabled ?? [])] };
  }

  /** The game playlist in display order: the ids of the player's order first, then the rest as first seen (the player's queue, then the tracks that are off). */
  private ordered(): MusicTrack[] {
    const tracks = this.gameTracks();
    const byId = new Map(tracks.map((t) => [t.id, t] as const));
    if (this.display.length === 0 || this.display.some((id) => !byId.has(id)) || tracks.some((t) => !this.display.includes(t.id))) {
      const q = (this.player?.queue() ?? []).filter((id) => byId.has(id));
      this.display = [...q, ...tracks.map((t) => t.id).filter((id) => !q.includes(id))];
    }
    const rank = new Map(this.prefs().order.map((id, i) => [id, i] as const));
    const base = this.display.map((id, i) => ({ id, i }));
    return base.sort((a, b) => (rank.get(a.id) ?? 1e6 + a.i) - (rank.get(b.id) ?? 1e6 + b.i)).map((x) => byId.get(x.id) as MusicTrack);
  }

  rows(): PlaylistRow[] {
    const on = new Set(this.player?.queue() ?? []);
    const list = this.ordered();
    const nOn = list.filter((t) => on.has(t.id)).length;
    const now = this.player?.nowPlaying()?.trackId ?? null;
    return list.map((t, index) => {
      const enabled = on.has(t.id);
      const c = creditOf(t);
      return { id: t.id, title: t.title !== '' ? t.title : t.id, artist: t.artist, album: t.album ?? '', credit: c.short, creditLong: c.long, durationS: t.durationS, index, enabled, playing: t.id === now, canDisable: !(enabled && nOn <= 1) };
    });
  }

  volume(): number { return this.player?.volume() ?? 0.5; }

  /** True while the playlist plays shuffled (no order of the player's own). */
  shuffled(): boolean { return this.player?.shuffled() ?? false; }

  skip(): void { this.player?.skip(); }

  /** Plays a track of the playlist; a track that is off cannot be picked (turn it on first). */
  play(id: string): boolean {
    const row = this.rows().find((r) => r.id === id);
    if (this.player === null || row === undefined || !row.enabled) return false;
    this.player.play(id);
    return true;
  }

  setVolume(v: number): void { this.player?.setVolume(Math.max(0, Math.min(1, v))); this.emit(); }

  /** Turns a track on or off. Turning off the last track that is on is refused (false). */
  setEnabled(id: string, on: boolean): boolean {
    const row = this.rows().find((r) => r.id === id);
    const t = this.gameTracks().find((x) => x.id === id);
    if (this.player === null || row === undefined || t === undefined) return false;
    if (row.enabled === on) return true;
    if (!on && !row.canDisable) return false;
    const p = this.prefs();
    p.disabled = p.disabled.filter((x) => x !== id);
    p.enabled = p.enabled.filter((x) => x !== id);
    if (on && !t.defaultOn) p.enabled.push(id);
    if (!on && t.defaultOn) p.disabled.push(id);
    this.commit(p);
    return true;
  }

  toggle(id: string): boolean {
    const row = this.rows().find((r) => r.id === id);
    return row !== undefined && this.setEnabled(id, !row.enabled);
  }

  /** Moves a track to a place in the playlist (0 = first). The player then plays in this order, looping (shuffle goes off). */
  moveTo(id: string, to: number): void {
    const ids = this.ordered().map((t) => t.id);
    const from = ids.indexOf(id);
    if (from < 0) return;
    ids.splice(from, 1);
    ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id);
    const p = this.prefs();
    const gameIds = new Set(ids);
    // the tracks of the other contexts keep the places the player already gives them, after the playlist's
    const rest = p.order.filter((x) => !gameIds.has(x));
    this.display = ids;
    this.commit({ ...p, order: [...ids, ...rest] });
  }

  move(id: string, delta: number): void {
    const i = this.ordered().findIndex((t) => t.id === id);
    if (i >= 0) this.moveTo(id, i + delta);
  }

  /** Back to shuffled play: the player's own order is dropped, which tracks are on is kept. */
  shuffle(): void {
    if (this.player === null) return;
    this.commit({ ...this.prefs(), order: [] });
  }

  /** "Reset to default": the stored choices are cleared and the player goes back to its own defaults (every default track on, shuffled). */
  reset(): void {
    clearPrefs(this.o.storage, this.o.game());
    this.display = [];
    this.player?.reset();
    this.emit();
  }

  private commit(next: FullPrefs): void {
    if (this.player === null) return;
    this.player.setPrefs(next);
    savePrefs(this.o.storage, this.o.game(), next);
    this.emit();
  }

  dispose(): void { this.unsub?.(); this.unsub = null; this.listeners.clear(); }
}
