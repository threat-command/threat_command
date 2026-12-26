// The in-match music player's engine (`gen.music/1`, docs/formats/music.md): the pack's track list and per-context defaults, the player's preferences (which tracks are on, in what
// order), and the queue that plays the `game` context. Pure: the browser side (the `<audio>` channel, `apps/game/src/audio/player.ts`) is a `MusicBackend` the controller drives, so a
// test drives it with a fake. Only the `game` context is player-controlled (solar.io, 2026-10-26: "we don't need to change the menus"): menu, setup and score keep playing their one
// looping track as before and the controller only reports them.
import { Playlist } from './playlist';

export type MusicContext = 'menu' | 'setup' | 'game' | 'score';
export const MUSIC_CONTEXTS: readonly MusicContext[] = ['menu', 'setup', 'game', 'score'];

export interface MusicTrack {
  id: string;
  /** The file in the pack, e.g. `audio/music/jumping_cyborg_110bpm.ogg`. */
  file: string;
  title: string;
  artist: string;
  album?: string;
  licence: string;
  licenceUrl?: string;
  sourceUrl?: string;
  /** The credit line the licence requires (CC-BY), else null. */
  credit?: string | null;
  durationS: number;
  contexts: MusicContext[];
  /** On in the `game` list until the player turns it off (the one context the player controls). */
  defaultOn: boolean;
}

/** The player's choices. `enabled` = turned on although the track is not on by default; `disabled` = turned off; `order` = a play order (any ids not named follow in default order). */
export interface MusicPrefs { order?: string[]; disabled?: string[]; enabled?: string[] }

export type MusicChange = 'track' | 'prefs' | 'context' | 'volume';

export interface MusicPlayerApi {
  tracks(): MusicTrack[];
  context(): MusicContext | null;
  /** The current context's effective playlist (prefs applied in `game`), in list order. */
  queue(): string[];
  nowPlaying(): { trackId: string; positionS: number; durationS: number } | null;
  /** True while the game list plays shuffled (no `prefs.order`); with an order it plays in `queue()` order. */
  shuffled(): boolean;
  skip(): void;
  play(trackId: string): void;
  setPrefs(p: MusicPrefs): void;
  prefs(): MusicPrefs;
  reset(): void;
  setVolume(v: number): void;
  volume(): number;
  onChange(cb: (why: MusicChange) => void): () => void;
}

/** What `parseMusicDoc` returns: the valid tracks, the per-context default lists (only ids of valid tracks) and what was dropped. */
export interface MusicDoc {
  tracks: MusicTrack[];
  defaults: Record<MusicContext, string[]>;
  warnings: string[];
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Reads a `gen.music/1` document. Tolerant: a bad track is dropped (and named in `warnings`), a default naming an unknown track is dropped; null when the document is not `gen.music/1` or no track is valid. */
export function parseMusicDoc(raw: unknown): MusicDoc | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (o['format'] !== 'gen.music/1' || !Array.isArray(o['tracks'])) return null;
  const warnings: string[] = [];
  const tracks: MusicTrack[] = [];
  const seen = new Set<string>();
  o['tracks'].forEach((t: unknown, i: number) => {
    const r = (typeof t === 'object' && t !== null ? t : {}) as Record<string, unknown>;
    const contexts = Array.isArray(r['contexts']) ? (r['contexts'].filter((c) => MUSIC_CONTEXTS.includes(c as MusicContext)) as MusicContext[]) : [];
    if (!isStr(r['id']) || !isStr(r['file']) || !isStr(r['title']) || !isStr(r['licence']) || typeof r['durationS'] !== 'number' || !(r['durationS'] > 0) || contexts.length === 0) {
      warnings.push(`track ${i}${isStr(r['id']) ? ` (${r['id']})` : ''}: missing or invalid fields, dropped`);
      return;
    }
    if (seen.has(r['id'])) { warnings.push(`track ${r['id']}: duplicate id, dropped`); return; }
    seen.add(r['id']);
    const tr: MusicTrack = {
      id: r['id'], file: r['file'], title: r['title'], artist: isStr(r['artist']) ? r['artist'] : '', licence: r['licence'], durationS: r['durationS'],
      contexts: [...new Set(contexts)], defaultOn: r['defaultOn'] === true,
    };
    if (isStr(r['album'])) tr.album = r['album'];
    if (isStr(r['licenceUrl'])) tr.licenceUrl = r['licenceUrl'];
    if (isStr(r['sourceUrl'])) tr.sourceUrl = r['sourceUrl'];
    if (r['credit'] === null || isStr(r['credit'])) tr.credit = r['credit'];
    tracks.push(tr);
  });
  if (tracks.length === 0) return null;
  const rawDefaults = (typeof o['defaults'] === 'object' && o['defaults'] !== null ? o['defaults'] : {}) as Record<string, unknown>;
  const defaults = { menu: [], setup: [], game: [], score: [] } as Record<MusicContext, string[]>;
  for (const c of MUSIC_CONTEXTS) {
    const list = Array.isArray(rawDefaults[c]) ? (rawDefaults[c] as unknown[]) : [];
    for (const id of list) {
      if (typeof id === 'string' && seen.has(id) && !defaults[c].includes(id)) defaults[c].push(id);
      else warnings.push(`defaults.${c}: ${String(id)} is not a track, dropped`);
    }
  }
  return { tracks, defaults, warnings };
}

/**
 * The tracks a context plays. In `game` (the player-controlled context): the tracks with that context that are on by default and not disabled, or enabled; ordered by `prefs.order`
 * where it names them, then the rest in the default list's order, then in file order. If that leaves nothing, the context's defaults (never silence by accident). Every other
 * context: its default list, prefs ignored.
 */
export function effectiveList(doc: MusicDoc, ctx: MusicContext, prefs: MusicPrefs): string[] {
  const byId = new Map(doc.tracks.map((t) => [t.id, t]));
  const defaults = doc.defaults[ctx];
  if (ctx !== 'game') return [...defaults];
  const disabled = new Set(prefs.disabled ?? []);
  const enabled = new Set(prefs.enabled ?? []);
  const base = doc.tracks.filter((t) => t.contexts.includes(ctx) && ((t.defaultOn && !disabled.has(t.id)) || enabled.has(t.id))).map((t) => t.id);
  if (base.length === 0) return [...defaults];
  const rank = new Map<string, number>();
  (prefs.order ?? []).forEach((id, i) => { if (byId.has(id) && !rank.has(id)) rank.set(id, i); });
  const dflt = (id: string): number => { const i = defaults.indexOf(id); return i < 0 ? defaults.length + doc.tracks.findIndex((t) => t.id === id) : i; };
  return base.sort((a, b) => {
    const ra = rank.get(a);
    const rb = rank.get(b);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return dflt(a) - dflt(b);
  });
}

/** What the controller drives. `start` plays one track now (a crossfade from whatever is playing when `crossfade`); it must report an unplayable track through the controller's `failed`. */
export interface MusicBackend {
  start(track: MusicTrack, crossfade: boolean): void;
  /** Seconds into the playing track, or null when nothing plays. */
  position(): number | null;
  setVolume(v: number): void;
  volume(): number;
}

const clean = (ids: readonly string[] | undefined): string[] | undefined => (ids === undefined ? undefined : [...new Set(ids.filter((x) => typeof x === 'string'))]);

export class MusicPlayerController implements MusicPlayerApi {
  private ctx: MusicContext | null = null;
  private current: string | null = null;
  private p: MusicPrefs = {};
  private shuffle: Playlist | null = null;
  private shuffleKey = '';
  private lastPlayed: string | null = null;
  private failures = 0;
  private listeners: ((why: MusicChange) => void)[] = [];
  private readonly byId: Map<string, MusicTrack>;

  constructor(private readonly doc: MusicDoc, private readonly backend: MusicBackend, private readonly rand: () => number = Math.random) {
    this.byId = new Map(doc.tracks.map((t) => [t.id, t]));
  }

  tracks(): MusicTrack[] { return this.doc.tracks.map((t) => ({ ...t, contexts: [...t.contexts] })); }
  context(): MusicContext | null { return this.ctx; }
  queue(): string[] { return this.ctx === null ? [] : effectiveList(this.doc, this.ctx, this.p); }
  /** True when the game list plays shuffled (no `prefs.order`); with an order the queue plays in the order `queue()` gives, from the top again after the last. */
  shuffled(): boolean { return (this.p.order ?? []).length === 0; }

  nowPlaying(): { trackId: string; positionS: number; durationS: number } | null {
    const t = this.current === null ? undefined : this.byId.get(this.current);
    if (t === undefined) return null;
    return { trackId: t.id, positionS: this.backend.position() ?? 0, durationS: t.durationS };
  }

  prefs(): MusicPrefs {
    const o: MusicPrefs = {};
    if (this.p.order !== undefined) o.order = [...this.p.order];
    if (this.p.disabled !== undefined) o.disabled = [...this.p.disabled];
    if (this.p.enabled !== undefined) o.enabled = [...this.p.enabled];
    return o;
  }

  setPrefs(p: MusicPrefs): void {
    const next: MusicPrefs = {};
    const order = clean(p.order); const disabled = clean(p.disabled); const enabled = clean(p.enabled);
    if (order !== undefined) next.order = order;
    if (disabled !== undefined) next.disabled = disabled;
    if (enabled !== undefined) next.enabled = enabled;
    this.p = next;
    this.afterPrefs();
  }

  reset(): void { this.p = {}; this.afterPrefs(); }

  private afterPrefs(): void {
    this.emit('prefs');
    // the playing track stays if the new list still has it; otherwise the list moves on (crossfaded)
    if (this.ctx === 'game' && this.current !== null && !this.queue().includes(this.current)) this.advance(true);
  }

  skip(): void { if (this.ctx === 'game') this.advance(true); }

  play(trackId: string): void {
    if (this.ctx !== 'game' || !this.byId.has(trackId)) return;
    this.failures = 0;
    this.startTrack(trackId, true);
  }

  setVolume(v: number): void { this.backend.setVolume(Math.max(0, Math.min(1, v))); }
  volume(): number { return this.backend.volume(); }

  onChange(cb: (why: MusicChange) => void): () => void {
    this.listeners.push(cb);
    return () => { this.listeners = this.listeners.filter((l) => l !== cb); };
  }

  // ---- the host side (AudioPlayer) ----

  /** A screen was raised. `game` starts the controlled playlist; the others are the unchanged looping tracks, so only the context (and what the host says plays, `external`) is recorded. Returns true when the controller plays this context. */
  enter(ctx: MusicContext, external: string | null = null): boolean {
    this.ctx = ctx;
    this.failures = 0;
    this.shuffle = null;
    // a new match never opens with the track the last one ended on (a later `current` of null would lose it, so it is kept apart)
    if (this.current !== null) this.lastPlayed = this.current;
    this.current = null;
    this.emit('context');
    if (ctx !== 'game') {
      if (external !== null && this.byId.has(external)) { this.current = external; this.emit('track'); }
      return false;
    }
    this.advance(false);
    return this.current !== null;
  }

  /** The track nearing its end (the crossfade point) or ended: the queue moves on. */
  trackEnded(trackId: string): void { if (this.ctx === 'game' && trackId === this.current) { this.failures = 0; this.advance(true); } }

  /** A track could not be read or decoded: the next is tried; once as many have failed as the queue is long the playlist stops rather than spin. */
  trackFailed(trackId: string): boolean {
    if (this.ctx !== 'game' || trackId !== this.current) return false;
    this.failures++;
    if (this.failures >= Math.max(1, this.queue().length)) { this.current = null; this.emit('track'); return false; }
    this.advance(false);
    return true;
  }

  /** The volume changed elsewhere (the options menu). */
  volumeChanged(): void { this.emit('volume'); }

  private advance(crossfade: boolean): void {
    const q = this.queue();
    if (q.length === 0) { if (this.current !== null) { this.current = null; this.emit('track'); } return; }
    let next: string;
    if (!this.shuffled()) {
      const i = this.current === null ? -1 : q.indexOf(this.current);
      next = q[(i + 1) % q.length] as string; // a track outside the list (played by `play`) is followed by the list's first
    } else {
      const key = q.join('\n');
      if (this.shuffle === null || this.shuffleKey !== key) { this.shuffle = new Playlist(q.length, this.rand); this.shuffleKey = key; }
      next = q[this.shuffle.next()] as string;
      const before = this.current ?? this.lastPlayed; // the track just played, or (opening a match) the last one of the previous match
      if (next === before && q.length > 1) next = q[this.shuffle.next()] as string;
    }
    this.startTrack(next, crossfade);
  }

  private startTrack(id: string, crossfade: boolean): void {
    const t = this.byId.get(id) as MusicTrack;
    this.current = id;
    this.backend.start(t, crossfade);
    this.emit('track');
  }

  private emit(why: MusicChange): void { for (const l of [...this.listeners]) { try { l(why); } catch { /* a listener's fault never stops the music */ } } }
}
