// Audio playback (Milestone 6 plan 7.4 item 7, decision M6-D6): one Web Audio context, cues from `@threat-command/client/audio/cues` panned and attenuated from the
// camera target, a mute toggle, music for the game's screens. What may play is decided by the sound budget (`@threat-command/client/audio/budget`: per-event limits, priority stealing,
// distance and shroud culling, EA's channel counts) and the announcer's pacing by the EVA queue (`@threat-command/client/audio/eva`). Sounds come from the skin's audio catalog when the install has one
// (`audio/events.json`, written by the importer's audio step); until then, and for any cue the catalog lacks, a short synthesised stand-in plays so the
// whole path (events, throttle, pan, gain, mute) can be heard and tested. The context starts on the first user gesture (browsers refuse earlier).
import { OPTION_DEFAULTS } from '@threat-command/client/ui/optionsModel';
import type { AtmosId } from '@threat-command/client/look/atmosphere';
import { AtmosphereBed } from './atmosphereBed';
import type { AudioCue } from '@threat-command/client/audio/cues';
import { spatialize } from '@threat-command/client/audio/cues';
import { FxSoundLog, SoundBudget } from '@threat-command/client/audio/budget';
import { LoopBank, loopKey, MOVEMENT_CHANNELS } from '@threat-command/client/audio/loopBank';
import { isBlackoutPower, isHackPower } from '@threat-command/client/audio/hacking';
import type { DropReason, Pool, VisibilityAt } from '@threat-command/client/audio/budget';
import { EvaQueue, isEvaMessage } from '@threat-command/client/audio/eva';
import type { LookAudio, MusicChannel } from '@threat-command/client/look/contracts';

/** The catalog the skin pack may carry: a cue to the files of the sound that plays for it, with its volume and voice limit (`@threat-command/client/audio/realCatalog` builds it from `gen.audio/0`). */
export type { SoundCatalog } from '@threat-command/client/audio/realCatalog';
import type { CatalogHit, MusicState, SoundCatalog } from '@threat-command/client/audio/realCatalog';
import { kindStandIn } from './weaponSounds';
import { standInMusicWav } from './standInMusic';
import { Playlist } from '@threat-command/client/audio/playlist';
import { blendDue, blendGains, blendProgress } from '@threat-command/client/audio/crossfade';
import { MusicPlayerController, parseMusicDoc } from '@threat-command/client/audio/musicPlayer';
import type { MusicBackend, MusicContext, MusicPlayerApi, MusicTrack } from '@threat-command/client/audio/musicPlayer';

/** The older list-or-object catalog shape (tests and hand-written catalogs): cue name (or `name:variant`) to files, with optional volume and voice limit. */
export function parseCatalog(json: unknown): SoundCatalog {
  const entries = new Map<string, { files: string[]; volume: number; limit: number }>();
  const add = (name: string, v: unknown): void => {
    if (typeof v !== 'object' || v === null) return;
    const o = v as { files?: unknown; volume?: unknown; limit?: unknown };
    const files = Array.isArray(o.files) ? o.files.filter((f): f is string => typeof f === 'string') : [];
    if (files.length > 0) entries.set(name.toLowerCase(), { files, volume: typeof o.volume === 'number' ? o.volume : 1, limit: typeof o.limit === 'number' ? o.limit : 4 });
  };
  const root = (json as { events?: unknown } | null)?.events ?? json;
  if (Array.isArray(root)) for (const e of root) add(String((e as { name?: unknown }).name ?? ''), e);
  else if (typeof root === 'object' && root !== null) for (const [k, v] of Object.entries(root)) add(k, v);
  return { find: (name, variant) => (variant ? entries.get(`${name}:${variant}`.toLowerCase()) : undefined) ?? entries.get(name.toLowerCase()) ?? null };
}

/** Cues that are silent when the catalogue has no sound for them (never a generated stand-in): the 2050 game's hacking, Firewall and mode-pick sounds. */
export const NO_STAND_IN: ReadonlySet<string> = new Set(['hack.incoming', 'hack.launch', 'hack.restored', 'hack.firewall', 'ui.modePick', 'ui.rankUp', 'power.land',
  'eva.hackIncoming', 'eva.hackLaunched', 'eva.systemsRestored', 'eva.brownoutTier2', 'eva.brownoutTier3', 'eva.brownoutRecovered',
  'blackout.incoming', 'blackout.launch', 'blackout.restored', 'eva.blackoutIncoming', 'eva.blackoutLaunched', 'eva.blackoutRestored', 'power.land',
  'detonation', 'munition.shotDown', 'munition.jammed']);

/** The synthesised stand-in for a cue name: a few samples of noise or tone, deterministic. */
export function standIn(name: string, rate: number): Float32Array {
  const seconds = name === 'fire' ? 0.09 : name.startsWith('death') ? 0.3 : name.startsWith('ack') ? 0.09 : name.startsWith('eva') ? 0.5
    : name === 'ui.click' ? 0.04 : name === 'ui.queueAdd' || name === 'ui.queueCancel' ? 0.12 : name === 'ui.placeOk' ? 0.16 : name === 'ui.placeInvalid' ? 0.2 : 0.1;
  const n = Math.floor(rate * seconds);
  const out = new Float32Array(n);
  let seed = 12345;
  const noise = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 8) / 8388608 - 1; };
  const tone = (f: number, i: number): number => Math.sin((2 * Math.PI * f * i) / rate);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const env = (1 - t) * (1 - t);
    if (name === 'fire') out[i] = noise() * env * 0.5;
    else if (name.startsWith('death')) out[i] = (noise() * 0.4 + tone(name.endsWith('structure') ? 55 : 90, i) * 0.5) * env;
    else if (name === 'ack.select') out[i] = tone(660, i) * env * 0.35;
    else if (name === 'ack.move') out[i] = tone(520, i) * env * 0.35;
    else if (name === 'ack.attack') out[i] = tone(380, i) * env * 0.35;
    // the UI and game-state stand-ins: short generic blips, procedural (no third-party material); the skin's `Ui*` events replace them
    else if (name === 'ui.click') out[i] = tone(1400, i) * env * 0.25;
    else if (name === 'ui.queueAdd') out[i] = tone(t < 0.5 ? 620 : 930, i) * env * 0.3;
    else if (name === 'ui.queueCancel') out[i] = tone(t < 0.5 ? 880 : 520, i) * env * 0.3;
    else if (name === 'ui.placeOk') out[i] = (tone(523, i) + tone(784, i)) * env * 0.18;
    else if (name === 'ui.placeInvalid') out[i] = (tone(140, i) > 0 ? 1 : -1) * env * 0.18;
    else if (name === 'eva.insufficientFunds') out[i] = tone(330, i) * (Math.sin(t * Math.PI * 4) > 0 ? 1 : 0) * 0.3;
    else if (name === 'eva.victory' || name === 'eva.defeat') out[i] = tone(name === 'eva.victory' ? 392 + 264 * Math.floor(t * 3) / 2 : 392 - 130 * Math.floor(t * 3), i) * (1 - t) * 0.3;
    else if (name.startsWith('eva')) out[i] = (tone(t < 0.5 ? 523 : 659, i) * 0.3) * (t < 0.5 ? 1 - t * 0.4 : 1 - t) ;
    else out[i] = tone(440, i) * env * 0.3;
  }
  return out;
}

/** The three gains the options menu sets (decision: music, sound and voice volumes). Persisted in `localStorage` with try/catch; the page renders correctly without it. */
export interface Volumes { music: number; sound: number; voice: number }
const VOLUME_KEY = 'gen.audio.volumes';
/**
 * The 2050 game's music slider curve (solar.io 2026-11-21: the music drowned the effects, so he had to pull it to zero). Measured with ffmpeg ebur128: every 2050 music track is mastered to
 * -16 LUFS; the pack's effects have a median of -21.5 LUFS (quartiles -22.9 / -18.3) before the effect chain (master 0.7, sound slider, cue volume, distance). At the default sliders the
 * old music sat at -24.3 LUFS against effects at about -27.5: louder than the effects. This curve puts the default (55) at about -33.5 LUFS, 6 dB under a typical effect, and keeps the
 * slider useful: quadratic (so the lower half is not all silence). It never exceeds the old level (C * v * v <= v), so no saved profile gets louder.
 * solar.io 2026-12-09: still loud against everything else; he set the slider to about 25% for "normal". The ceiling drops from 0.63 to 0.13, so the default (55) now plays where his 25%
 * did (0.63 x 0.25^2 = 0.13 x 0.55^2, about -47 LUFS at the element) and 100 gives about 10 dB of headroom over it. A profile saved under the old curve has its music slider put back
 * to the default once (`MUSIC_CURVE`), since a hand-lowered slider would now be far too quiet. The Zero Hour game does not use it.
 */
export const MUSIC_2050_CEILING = 0.13;
/** The music curve a saved profile was set under; an older or missing one resets the music slider to the default once. */
const MUSIC_CURVE = 2;
export function music2050Level(slider: number): number { const v = Math.max(0, Math.min(1, slider)); return MUSIC_2050_CEILING * v * v; }
function loadVolumes(): Volumes {
  // a fresh profile starts at EA defaults (AudioSettings.ini DefaultMusicVolume 55%, DefaultSoundVolume 80%, DefaultSpeechVolume 70%; the options menu shows the same)
  const v: Volumes = { music: OPTION_DEFAULTS.music / 100, sound: OPTION_DEFAULTS.sound / 100, voice: OPTION_DEFAULTS.voice / 100 };
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(VOLUME_KEY);
    if (raw !== null) {
      const o = JSON.parse(raw) as Partial<Volumes> & { musicCurve?: number };
      for (const k of ['music', 'sound', 'voice'] as const) if (typeof o[k] === 'number' && o[k] >= 0 && o[k] <= 1) v[k] = o[k] as number;
      // set under the old, louder music curve: the slider was pulled down by hand to make up for it, so it starts again at the default
      if (o.musicCurve !== MUSIC_CURVE) v.music = OPTION_DEFAULTS.music / 100;
    }
  } catch { /* private window or blocked storage: the defaults stand */ }
  return v;
}
function saveVolumes(v: Volumes): void {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(VOLUME_KEY, JSON.stringify({ ...v, musicCurve: MUSIC_CURVE })); } catch { /* not persisted */ }
}

/**
 * The music channel (Look milestone seam, decision L-D9): one MP3 at a time, played as it is through an `<audio>` element, with fades through its volume. `trackSource` returns the bytes of a
 * track id (WP-C wires it to the worker's `skinFile('audio/music/...')` through `music.json`); until it is set, `play` does nothing. A track that cannot be fetched or decoded is skipped and
 * logged, and `onEnded` is not called for it.
 */
export class MusicChannelImpl implements MusicChannel {
  trackSource: ((trackId: string) => Promise<Uint8Array | null>) | null = null;
  private audio: HTMLAudioElement | null = null;
  private url: string | null = null;
  /** The element playing now: how it is fading in, and when it nears its end (for a crossfade into the next track). */
  private fadeIn: { startMs: number; durMs: number } | null = null;
  private nearEndMs = 0;
  private nearEndFired = false;
  /** The catalogue's length of the playing track, for the near-end check while the element does not know its own yet. */
  private knownDurationS: number | null = null;
  /** Elements fading out under a crossfade, until their fade is done. */
  private fading: { a: HTMLAudioElement; url: string; startMs: number; durMs: number }[] = [];
  private ticker: ReturnType<typeof setInterval> | null = null;
  private ended: ((trackId: string) => void)[] = [];
  private failed: ((trackId: string) => void)[] = [];
  private nearEnd: ((trackId: string) => void)[] = [];
  private volume = 1;
  private gen = 0;
  /** QA: the track playing now, and what has been asked, newest last. */
  current: string | null = null;
  readonly log: string[] = [];

  constructor(private readonly gain: () => number, private readonly diag: (line: string) => void = () => undefined, private readonly curve: (slider: number) => number = (v) => v) {}

  play(trackId: string, opts?: { fadeOutMs?: number; fadeInMs?: number }): void {
    this.playWith(trackId, this.trackSource, 'audio/mpeg', false, opts);
  }

  /**
   * Starts a track from a source of its own (the screens' music, which the Look milestone's `trackSource` does not serve), optionally looping. `crossfadeMs` > 0 (the in-match
   * playlist): the track playing keeps playing until the new one is loaded, then the two overlap for that long, the old one ramping down as the new ramps up, and `onNearEnd` fires
   * that long before the new track ends so the playlist can crossfade into the next. Without it the old track stops at once, as it always did.
   */
  playWith(trackId: string, source: ((trackId: string) => Promise<Uint8Array | null>) | null, mime: string, loop: boolean, opts?: { fadeOutMs?: number; fadeInMs?: number; crossfadeMs?: number; durationS?: number }): void {
    this.log.push(`play ${trackId}`);
    if (this.log.length > 40) this.log.shift();
    const token = ++this.gen;
    const xfade = opts?.crossfadeMs ?? 0;
    if (xfade <= 0) this.stopNow(opts?.fadeOutMs);
    this.current = trackId;
    if (source === null || typeof Audio === 'undefined') return;
    void source(trackId).then((bytes) => {
      if (token !== this.gen) return;
      if (bytes === null) { this.diag(`music: no file for ${trackId}`); this.current = null; for (const h of this.failed) h(trackId); return; }
      const url = URL.createObjectURL(new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime }));
      const a = new Audio(url);
      a.loop = loop;
      a.addEventListener('ended', () => { if (token === this.gen) { this.current = null; for (const h of this.ended) h(trackId); } });
      a.addEventListener('timeupdate', () => { if (token === this.gen && this.audio === a) this.checkNearEnd(); });
      a.addEventListener('error', () => { this.diag(`music: cannot play ${trackId}`); if (token === this.gen) { this.current = null; for (const h of this.failed) h(trackId); } });
      if (xfade > 0) {
        this.retireCurrent(xfade);
        a.volume = 0;
        this.fadeIn = { startMs: Date.now(), durMs: xfade };
        this.nearEndMs = loop ? 0 : xfade;
        this.nearEndFired = false;
        this.knownDurationS = opts?.durationS ?? null;
      } else {
        a.volume = Math.min(1, this.curve(this.volume) * this.gain());
        this.fadeIn = null;
        this.nearEndMs = 0;
      }
      this.audio = a;
      this.url = url;
      void a.play().catch(() => undefined);
      void opts?.fadeInMs;
      this.arm();
    }).catch((e) => { this.diag(`music: ${trackId}: ${e instanceof Error ? e.message : String(e)}`); if (token === this.gen) { this.current = null; for (const h of this.failed) h(trackId); } });
  }

  stop(opts?: { fadeOutMs?: number }): void {
    this.log.push('stop');
    this.gen++;
    this.stopNow(opts?.fadeOutMs);
    this.current = null;
  }

  private stopNow(_fadeOutMs?: number): void {
    if (this.audio !== null) { this.audio.pause(); this.audio.removeAttribute('src'); this.audio = null; }
    if (this.url !== null) { URL.revokeObjectURL(this.url); this.url = null; }
    for (const f of this.fading) this.dispose(f);
    this.fading = [];
    this.fadeIn = null;
    this.nearEndMs = 0;
    this.arm();
  }

  /** The playing element starts its fade-out; it is paused and released when the fade is done. */
  private retireCurrent(durMs: number): void {
    if (this.audio === null || this.url === null) return;
    this.fading.push({ a: this.audio, url: this.url, startMs: Date.now(), durMs });
    this.audio = null;
    this.url = null;
  }

  private dispose(f: { a: HTMLAudioElement; url: string }): void {
    f.a.pause();
    f.a.removeAttribute('src');
    URL.revokeObjectURL(f.url);
  }

  /** The ticker runs only while a fade or a near-end watch needs it. */
  private arm(): void {
    const need = this.fading.length > 0 || this.fadeIn !== null || (this.audio !== null && this.nearEndMs > 0 && !this.nearEndFired);
    if (need && this.ticker === null) this.ticker = setInterval(() => this.tick(), 50);
    else if (!need && this.ticker !== null) { clearInterval(this.ticker); this.ticker = null; }
  }

  private tick(): void {
    const now = Date.now();
    const target = Math.min(1, this.curve(this.volume) * this.gain());
    if (this.audio !== null && this.fadeIn !== null) {
      const t = blendProgress(now - this.fadeIn.startMs, this.fadeIn.durMs);
      this.audio.volume = target * blendGains(t).in;
      if (t >= 1) this.fadeIn = null;
    }
    for (const f of this.fading) f.a.volume = target * blendGains(blendProgress(now - f.startMs, f.durMs)).out;
    for (const f of this.fading.filter((x) => now - x.startMs >= x.durMs)) this.dispose(f);
    this.fading = this.fading.filter((x) => now - x.startMs < x.durMs);
    this.checkNearEnd();
    this.arm();
  }

  /** Fires the near-end handlers once when the playing track is within its blend time of its end. Called by the ticker and by the element's `timeupdate` (a hidden tab throttles timers, not media events). */
  private checkNearEnd(): void {
    const a = this.audio;
    if (a !== null && this.nearEndMs > 0 && !this.nearEndFired && blendDue(a.currentTime, a.duration, this.knownDurationS, this.nearEndMs)) {
      this.nearEndFired = true;
      const id = this.current;
      if (id !== null) for (const h of this.nearEnd) h(id);
    }
  }

  setVolume(_kind: 'music' | 'sound' | 'voice', volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.audio !== null && this.fadeIn === null) this.audio.volume = Math.min(1, this.curve(this.volume) * this.gain());
  }

  onEnded(handler: (trackId: string) => void): void { this.ended.push(handler); }

  /** A track that could not be fetched or decoded (a playlist then goes on to its next one). */
  onFailed(handler: (trackId: string) => void): void { this.failed.push(handler); }

  /** A crossfading track is within its crossfade time of its end. */
  onNearEnd(handler: (trackId: string) => void): void { this.nearEnd.push(handler); }

  /** QA: jumps the playing track to `secondsLeft` before its end, to hear (or check) what follows without waiting minutes. False when nothing is playing or its length is not known yet. */
  seekNearEnd(secondsLeft = 1): boolean {
    const a = this.audio;
    if (a === null || !Number.isFinite(a.duration) || a.duration <= 0) return false;
    a.currentTime = Math.max(0, a.duration - secondsLeft);
    return true;
  }

  /** A browser refuses to start sound before a user gesture; the first gesture calls this to start a track that was held back. */
  resume(): void {
    if (this.audio !== null && this.audio.paused) void this.audio.play().catch(() => undefined);
    for (const f of this.fading) if (f.a.paused) void f.a.play().catch(() => undefined);
  }

  /** Seconds into the playing track, or null when nothing plays. */
  position(): number | null { return this.audio === null ? null : this.audio.currentTime; }

  /** QA: the track and the state of the `<audio>` element (what can be checked without hearing it); `fading` is how many old elements are still sounding under a crossfade. */
  elementState(): { track: string | null; hasElement: boolean; paused: boolean | null; loop: boolean | null; volume: number | null; currentTime: number | null; fading: number } {
    const a = this.audio;
    return { track: this.current, hasElement: a !== null, paused: a?.paused ?? null, loop: a?.loop ?? null, volume: a?.volume ?? null, currentTime: a?.currentTime ?? null, fading: this.fading.length };
  }
}

/** What one cue resolved to: the sample to play and what the budget needs to know about it. */
interface Resolved {
  key: string;
  /** The catalogue hit's files; null for a generated stand-in. */
  hit: CatalogHit | null;
  pool: Pool;
  priority: number;
}

/** A voice the budget admitted: its source once it is playing, and whether its channel was taken before it started. */
interface VoiceRecord { src: AudioBufferSourceNode | null; dead: boolean; speech: boolean }

/** The Web Audio side of one structure hum (the bank decides when it sounds): a source exists only while the loop is audible. */
interface LoopVoice { file: string | null; src: AudioBufferSourceNode | null; gain: GainNode | null; pan: StereoPannerNode | null; t0: number; loading: boolean }

/** How often the hums are re-elected and re-panned (ms); between updates a frame does nothing for them. */
export const LOOP_UPDATE_MS = 250;
/** A hum fades out over this long when its structure goes, so a stop does not click; and in over `LOOP_FADE_IN_S` when it starts or comes back in range. */
export const LOOP_FADE_OUT_S = 0.15;
const LOOP_FADE_IN_S = 0.05;

/** A death cue held back to see whether the object's FX list made the sound. */
interface Deferred { cue: AudioCue; raisedAt: number; dueAt: number }

/** How long a fallback death waits for an FX sound before it plays on its own (the two are raised in the same tick; this covers the order they arrive in). */
const FX_GRACE_MS = 120;

/** The media type of a music file, by its extension. */
/** The music channel's id of an in-match track played by the music player. */
const GAME_TRACK = 'game:';

const mimeOf = (file: string): string => (/\.ogg$/i.test(file) ? 'audio/ogg' : /\.wav$/i.test(file) ? 'audio/wav' : 'audio/mpeg');

export class AudioPlayer implements LookAudio {
  /** The three volume gains (music, sound, voice) and the music channel. Volumes persist across reloads. */
  readonly volumes: Volumes = loadVolumes();
  readonly music: MusicChannelImpl = new MusicChannelImpl(() => (this.muted ? 0 : 0.7) * 1, (l) => this.note(l), (v) => (this.screenMusic ? music2050Level(v) : v));
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly atmosphere = new AtmosphereBed(file => this.decoded(file));

  setAtmosphere(id: AtmosId | null): void {
    const allowed = this.screenMusic && this.loopsAllowed && this.readFile !== null && !this.muted;
    this.atmosphere.update(allowed ? id : null, this.volumes.sound, this.master);
  }

  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loading = new Map<string, Promise<AudioBuffer | null>>();
  private readonly budget = new SoundBudget();
  private readonly eva = new EvaQueue();
  private readonly fxSounds = new FxSoundLog();
  private readonly voices = new Map<number, VoiceRecord>();
  private deferred: Deferred[] = [];
  /** The structures' idle hums: the bank elects which sound (nearest of each template, inside the ambient pool), `loopVoices` holds the Web Audio nodes of the ones that do. */
  private readonly loopBank = new LoopBank();
  private readonly loopVoices = new Map<number, LoopVoice>();
  private readonly retiringLoops = new Map<AudioBufferSourceNode, { movement: boolean; end: () => void }>();
  private nextLoopAt = 0;
  loopZoom = 200;
  loopYaw = 0;
  /** False once the player has left the game screen: a `loop.start` is then ignored (the app starts them again when a match is live). */
  loopsAllowed = true;
  private lastNow = 0;
  private seq = 0;
  muted = false;
  catalog: SoundCatalog | null = null;
  /** A cue the catalogue has no sound for plays a synthesised stand-in. Off in the Zero Hour game, which plays only Zero Hour's own sounds (solar.io, 2026-10-22). */
  standIns = true;
  /** Music for the game's screens (menu, setup, game, score). On only in the 2050 game; the Zero Hour game's music is the look milestone's director. */
  screenMusic = false;
  /** A death cue under the FX list plays when the list made no sound. On only in the 2050 game (its units have `<Unit>Die` events the FX lists do not name); the Zero Hour game plays the original's FX-list sounds alone. */
  deathFallback = false;
  /**
   * The game's catalogue is still being fetched. A cue raised meanwhile is dropped (`loading`) rather than sounding a stand-in beep that the pack's own sound replaces a moment later;
   * the app sets it when the 2050 game starts loading its pack and clears it when the catalogue is attached or the load failed.
   */
  catalogPending = false;
  /** Reads a file of the skin pack (for catalog sounds). */
  readFile: ((path: string) => Promise<Uint8Array>) | null = null;
  /** The camera target, for pan and distance. */
  listener = { x: 0, y: 0 };
  /** The shroud under a point (0 clear), for the `shrouded` events: the viewer does not hear what happens on ground it cannot see. Null when there is no shroud. */
  visibility: VisibilityAt | null = null;
  /** Counters for QA. `dropped` is what the budget and the announcer's pacing refused, by `reasons`; `silent` is cues the catalogue has no sound for. */
  played = 0;
  dropped = 0;
  silent = 0;
  stolen = 0;
  readonly reasons: Record<string, number> = {};
  readonly log: string[] = [];
  private screen: MusicState | null = null;
  private screenSource: 'pack' | 'stand-in' | null = null;
  /** A screen whose catalogue event names several files plays them one after another (see `setScreen`). */
  private playlist: { state: MusicState; files: string[]; order: Playlist; id: string | null; file: string | null; failures: number; timer: ReturnType<typeof setTimeout> | null } | null = null;
  /** The pause between a playlist's tracks (the channel has no crossfade: a track ends, the next starts after this). */
  playlistGapMs = 1500;
  /** The overlap of two in-match tracks: the playing one ramps down while the next ramps up, on a skip, a pick and at a track's end (replaces the playlist gap in the `game` context). */
  gameCrossfadeMs = 6000;
  /** The in-match music player (`gen.music/1`), null until `loadMusicDoc` read one: a skin without it (Zero Hour) keeps the catalogue's events alone. */
  private musicCtl: MusicPlayerController | null = null;
  /** The pack root the music files are read under (`pack:u2050-audio/`). */
  private musicRoot = '';

  constructor() {
    // the channel starts at full: hand it the saved slider before anything plays, or a reload plays at 100 until a slider is moved
    this.music.setVolume('music', this.volumes.music);
    this.music.onEnded((id) => this.playlistAdvance(id, false));
    this.music.onFailed((id) => this.playlistAdvance(id, true));
    this.music.onEnded((id) => this.stingDone(id));
    this.music.onFailed((id) => this.stingDone(id));
    const gameId = (id: string): string | null => (id.startsWith(GAME_TRACK) ? id.slice(GAME_TRACK.length) : null);
    this.music.onEnded((id) => { const t = gameId(id); if (t !== null) this.musicCtl?.trackEnded(t); });
    this.music.onNearEnd((id) => { const t = gameId(id); if (t !== null) this.musicCtl?.trackEnded(t); });
    this.music.onFailed((id) => { const t = gameId(id); if (t !== null) this.musicCtl?.trackFailed(t); });
  }

  /** The in-match music player's API (tracks, queue, skip, prefs: `packages/client/src/audio/musicPlayer.ts`), or null when the skin has no `gen.music/1` (Zero Hour). */
  get musicPlayer(): MusicPlayerApi | null { return this.musicCtl; }

  /** Reads the skin pack's `audio/music.json` (needs `readFile`). A missing or unreadable document leaves `musicPlayer` null and the catalogue's music events as they were. */
  async loadMusicDoc(root = 'pack:u2050-audio/'): Promise<void> {
    const read = this.readFile;
    if (read === null) return;
    try {
      const bytes = await read(`${root}audio/music.json`);
      const doc = parseMusicDoc(JSON.parse(new TextDecoder().decode(bytes)));
      if (doc === null) { this.note('music.json: not a usable gen.music/1 document'); return; }
      for (const w of doc.warnings) this.note(`music.json: ${w}`);
      this.musicRoot = root;
      this.musicCtl = new MusicPlayerController(doc, this.musicBackend());
    } catch (e) {
      this.note(`music.json: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private musicBackend(): MusicBackend {
    return {
      start: (track: MusicTrack) => {
        const read = this.readFile;
        if (read === null) return;
        this.music.playWith(`${GAME_TRACK}${track.id}`, () => read(this.musicRoot + track.file).catch(() => null), mimeOf(track.file), false, { crossfadeMs: this.gameCrossfadeMs, durationS: track.durationS });
      },
      position: () => this.music.position(),
      setVolume: (v) => this.setVolume('music', v),
      volume: () => this.volumes.music,
    };
  }

  /** Adds a QA line, keeping the newest 40. */
  note(line: string): void {
    this.log.push(line);
    if (this.log.length > 40) this.log.shift();
  }

  private drop(reason: DropReason | 'cooldown' | 'muted' | 'locked' | 'decode' | 'loading', n = 1): void {
    this.dropped += n;
    this.reasons[reason] = (this.reasons[reason] ?? 0) + n;
  }

  /** Call from a user gesture (a click or key). */
  unlock(): void {
    if (this.ctx === null) {
      try {
        this.ctx = new AudioContext();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.7;
        this.master.connect(this.ctx.destination);
      } catch { this.ctx = null; }
    }
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
    this.music.resume();
    this.updateLoops(this.lastNow, true); // the hums registered before the first gesture start now
  }

  /** Listens for the first gesture of the page (to unlock the context and start held-back music) and plays a click for the UI's buttons. Browser only. */
  attachDom(doc: Document = document): void {
    const first = (): void => this.unlock();
    doc.addEventListener('pointerdown', first, { capture: true });
    doc.addEventListener('keydown', first, { capture: true });
    doc.addEventListener('click', (e) => {
      const el = e.target instanceof Element ? e.target.closest('button, [role="button"], a[href], [class*="btn"], [class*="button"]') : null;
      if (el === null || el.closest('canvas') !== null) return;
      if (el instanceof HTMLButtonElement && el.disabled) return;
      if (el.getAttribute('aria-disabled') === 'true') return;
      void this.play([{ name: 'ui.click', priority: 4 }], performance.now());
    }, { capture: true });
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.7;
    this.music.setVolume('music', this.volumes.music);
  }

  /** The cue's sound and its place in the budget: a catalogue hit, else (when allowed) a generated stand-in, else null. */
  private resolve(cue: AudioCue): Resolved | null {
    // an audio event named directly (FX `sound` nuggets) has no stand-in: no event, no sound
    const hit = cue.name === 'event' ? (cue.variant === undefined ? null : this.catalog?.event?.(cue.variant) ?? null) : this.catalog?.find(cue.name, cue.variant, cue.by, cue.structure === true) ?? null;
    // the cue's own rank orders sounds of one catalogue priority: voice above weapon above impact
    const rank = cue.priority / 100;
    if (hit !== null && hit.files.length > 0) {
      const pool: Pool = cue.at !== undefined ? 'world' : hit.speech === true || isEvaMessage(cue.name) ? 'speech' : 'ui';
      return { key: hit.id ?? `${cue.name}:${cue.variant ?? ''}`, hit, pool, priority: (hit.priority ?? 2) + rank };
    }
    // a blow with no sound of its own is silent: a generated burst on every hit would be noise, not a stand-in. Likewise income (it fires every few seconds) and a delivery
    // aircraft's fly-by (only the Drop Pad's drone has one)
    // The hacking, Firewall and mode cues have none either: a side without the announcer line (Null Directive's) gets the sting alone, never a beep in the line's place
    // A hack power's launch is voiced by its own cue (`hack.launch`, raised from the same moment's `hackIncoming`), so its `power.initiate` gets no stand-in tone beside it: only a
    // catalogue event of the power's own, if one is ever authored. Every other power with no event keeps the stand-in.
    const hackLaunch = cue.name === 'power.initiate' && (isHackPower(cue.variant) || isBlackoutPower(cue.variant));
    if (cue.name === 'event' || cue.name === 'hit' || cue.name === 'cash' || cue.name === 'flyby' || NO_STAND_IN.has(cue.name) || hackLaunch || !this.standIns) return null;
    const pool: Pool = cue.at !== undefined ? 'world' : isEvaMessage(cue.name) ? 'speech' : 'ui';
    return { key: `stand-in:${cue.name}`, hit: null, pool, priority: (cue.name === 'fire' ? 1 : cue.name.startsWith('ui.') ? 2 : 3) + rank };
  }

  /** The decoded sample for a resolved cue: the catalogue file (fetched and decoded once, however many cues ask for it at the same time), else the stand-in. */
  private async bufferFor(cue: AudioCue, r: Resolved): Promise<{ buffer: AudioBuffer; file: string } | null> {
    const ctx = this.ctx;
    if (ctx === null) return null;
    const hit = r.hit;
    if (hit !== null && this.readFile !== null) {
      const file = hit.files[Math.abs(hashOf(`${cue.name}${cue.variant ?? ''}${this.seq++}`)) % hit.files.length] as string;
      const b = await this.decoded(file);
      if (b !== null) return { buffer: b, file };
    }
    if (!this.standIns) return null;
    // a shot with no sound of its own: the stand-in of the weapon's kind (a rifle is not a cannon is not a laser), else the plain burst
    const kinded = kindStandIn(cue.name, cue.variant, ctx.sampleRate, this.seq++);
    const key = kinded?.key ?? `stand-in:${cue.name}`;
    let b = this.buffers.get(key);
    if (!b) {
      const data = kinded?.make() ?? standIn(cue.name, ctx.sampleRate);
      b = ctx.createBuffer(1, data.length, ctx.sampleRate);
      b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      this.buffers.set(key, b);
    }
    return { buffer: b, file: 'stand-in' };
  }

  private decoded(file: string): Promise<AudioBuffer | null> {
    const have = this.buffers.get(file);
    if (have !== undefined) return Promise.resolve(have);
    const pending = this.loading.get(file);
    if (pending !== undefined) return pending;
    const ctx = this.ctx;
    const read = this.readFile;
    if (ctx === null || read === null) return Promise.resolve(null);
    const p = (async (): Promise<AudioBuffer | null> => {
      try {
        const bytes = await read(file);
        const b = await ctx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
        this.buffers.set(file, b);
        return b;
      } catch { return null; } finally { this.loading.delete(file); }
    })();
    this.loading.set(file, p);
    return p;
  }

  /** Plays an audio event by id at a sim position (the FX seam); an unknown event or a locked context plays nothing. */
  playEvent(eventId: string, at?: { x: number; y: number; z?: number }): void {
    const now = performance.now();
    // a death sound of the object's FX list: the death cue's fallback stays quiet where this sounded
    if (this.catalog?.event?.(eventId) != null) this.fxSounds.note(at, now);
    void this.play([{ name: 'event', variant: eventId, ...(at === undefined ? {} : { at: { x: at.x, y: at.y } }), priority: 1 }], now);
  }

  /** Sets a gain and remembers it. Music goes to the music channel; sound and voice apply to the sounds that start after. */
  setVolume(kind: 'music' | 'sound' | 'voice', volume: number): void {
    // a non-number (a slider with no value) would make every later sound fail to set its gain: keep the volume that was
    if (!Number.isFinite(volume)) return;
    this.volumes[kind] = Math.max(0, Math.min(1, volume));
    saveVolumes(this.volumes);
    if (kind === 'music') { this.music.setVolume('music', this.volumes.music); this.musicCtl?.volumeChanged(); }
  }

  /** The music of a game screen. Only with `screenMusic`; the same screen again does nothing, `loading` continues the setup's track. */
  setScreen(screen: 'menu' | 'setup' | 'loading' | 'game' | 'score' | 'victory' | 'defeat' | 'starting', outcome?: 'victory' | 'defeat'): void {
    // the structures' hums belong to a match: they stop when the game screen is left, and a `loop.start` is ignored until it is entered again
    if (screen !== 'starting') {
      this.loopsAllowed = screen === 'game';
      if (screen !== 'game') { this.stopLoops(); this.atmosphere.stop(); }
    }
    if (!this.screenMusic || screen === 'starting') return;
    const state: MusicState = screen === 'loading' ? 'setup' : screen;
    if (this.screen === state) return;
    if (state === 'score' && outcome !== undefined && this.playSting(outcome)) return;
    this.screen = state;
    this.endPlaylist();
    const ctl = this.musicCtl;
    const ctx: MusicContext = state === 'menu' || state === 'setup' || state === 'game' ? state : 'score';
    if (ctl !== null && ctx === 'game' && this.readFile !== null) {
      // the in-match player plays the game list (prefs, skip, crossfade); the catalogue's `MusicGame` event is the fallback when it has nothing to play
      this.screenSource = 'pack';
      if (ctl.enter('game')) return;
    }
    const hit = this.catalog?.music?.(state) ?? null;
    const file = hit?.files[0];
    const read = this.readFile;
    if (hit !== null && file !== undefined && read !== null) {
      this.screenSource = 'pack';
      // one file loops; several (a skin's `MusicGame`) play in a shuffled order, the next when one ends, never the same one twice running
      if (hit.files.length > 1) {
        this.playlist = { state, files: hit.files, order: new Playlist(hit.files.length), id: null, file: null, failures: 0, timer: null };
        this.playPlaylistTrack(this.playlist);
        return;
      }
      this.music.playWith(`screen:${state}`, () => read(file).catch(() => null), mimeOf(file), true, { fadeOutMs: 800, fadeInMs: 800 });
      ctl?.enter(ctx, ctl.tracks().find((t) => file.endsWith(t.file))?.id ?? null);
    } else {
      this.screenSource = 'stand-in';
      this.music.playWith(`screen:${state}:stand-in`, () => Promise.resolve(standInMusicWav(state)), 'audio/wav', true, { fadeOutMs: 800, fadeInMs: 800 });
      ctl?.enter(ctx);
    }
  }

  /**
   * The match ended: the skin's `MusicVictory` / `MusicDefeat` track plays once (it does not loop) and the score screen's music follows when it ends or cannot play. False when the skin
   * has no such track (or nothing to read it with): the score screen's music then starts at once, as it did before the stings existed.
   */
  private playSting(outcome: 'victory' | 'defeat'): boolean {
    const file = this.catalog?.music?.(outcome)?.files[0];
    const read = this.readFile;
    if (file === undefined || read === null) return false;
    this.screen = outcome;
    this.screenSource = 'pack';
    this.endPlaylist();
    this.music.playWith(`sting:${outcome}`, () => read(file).catch(() => null), mimeOf(file), false, { fadeOutMs: 800, fadeInMs: 100 });
    this.musicCtl?.enter('score');
    return true;
  }

  /** A sting ended or failed: the score screen's music takes over, unless the player has left the score screen meanwhile. */
  private stingDone(trackId: string): void {
    if (!trackId.startsWith('sting:') || this.screen !== trackId.slice('sting:'.length)) return;
    this.screen = null;
    this.setScreen('score');
  }

  private endPlaylist(): void {
    if (this.playlist?.timer != null) clearTimeout(this.playlist.timer);
    this.playlist = null;
  }

  private playPlaylistTrack(pl: NonNullable<AudioPlayer['playlist']>): void {
    const read = this.readFile;
    if (read === null) return;
    const i = pl.order.next();
    const file = pl.files[i] as string;
    pl.id = `screen:${pl.state}#${i}`;
    pl.file = file;
    pl.timer = null;
    this.music.playWith(pl.id, () => read(file).catch(() => null), mimeOf(file), false, { fadeOutMs: 800, fadeInMs: 800 });
  }

  /** A playlist's track ended (or could not play): the next starts after the gap. A run of failures as long as the playlist stops it rather than spin. */
  private playlistAdvance(trackId: string, failed: boolean): void {
    const pl = this.playlist;
    if (pl === null || pl.id !== trackId || pl.timer !== null) return;
    pl.failures = failed ? pl.failures + 1 : 0;
    if (pl.failures >= pl.files.length) { this.note(`music: every track of ${pl.state} failed`); return; }
    pl.timer = setTimeout(() => { if (this.playlist === pl) this.playPlaylistTrack(pl); }, this.playlistGapMs);
  }

  /** QA: the screen music's state, from the element rather than the ear. */
  musicReport(): { screen: MusicState | null; source: 'pack' | 'stand-in' | null; playlistFile: string | null; element: ReturnType<MusicChannelImpl['elementState']>; log: string[] } {
    return { screen: this.screen, source: this.screenSource, playlistFile: this.playlist?.file ?? null, element: this.music.elementState(), log: [...this.music.log] };
  }

  /** QA: the counters and the pacing of the announcer. */
  report(nowMs: number = performance.now()): { played: number; dropped: number; silent: number; stolen: number; reasons: Record<string, number>; evaExpired: number; eva: ReturnType<EvaQueue['state']>; live: number } {
    return { played: this.played, dropped: this.dropped, silent: this.silent, stolen: this.stolen, reasons: { ...this.reasons }, evaExpired: this.eva.expired, eva: this.eva.state(nowMs), live: this.budget.total };
  }

  /**
   * Once per frame (and at the end of every `play`): death fallbacks that have waited their grace play unless an FX sound covered them, and the announcer says the next waiting line
   * when it is free. Returns when what it started is playing.
   */
  pump(nowMs: number): Promise<void> {
    this.lastNow = nowMs;
    this.updateLoops(nowMs);
    const work: Promise<void>[] = [];
    if (this.deferred.length > 0) {
      const due = this.deferred.filter((d) => d.dueAt <= nowMs);
      this.deferred = this.deferred.filter((d) => d.dueAt > nowMs);
      for (const d of due) {
        if (this.fxSounds.covered(d.cue.at, d.raisedAt - 300, d.dueAt)) { this.silent++; continue; }
        const p = this.start(d.cue, nowMs);
        if (p !== null) work.push(p);
      }
    }
    if (this.ctx !== null && !this.muted) {
      const line = this.eva.next(nowMs, this.budget.count('speech') > 0);
      if (line !== null) {
        const p = this.start(line, nowMs);
        if (p !== null) work.push(p);
      }
    }
    return work.length === 0 ? Promise.resolve() : Promise.all(work).then(() => undefined);
  }

  /** Plays the cues of a tick (highest priority first): each is admitted by the budget, or dropped with its reason. */
  async play(cues: readonly AudioCue[], nowMs: number): Promise<void> {
    this.lastNow = nowMs;
    // a hum is state, not an event: it is registered whether or not the context is unlocked or the sound muted (the master gain mutes it), and the sound budget does not see it
    let rest = cues;
    if (cues.some((c) => c.name.startsWith('loop.'))) {
      for (const c of cues) {
        if (c.name === 'loop.start') this.loopStart(c);
        else if (c.object !== undefined) {
          const id = loopKey(c.object, c.movement);
          if (c.name === 'loop.stop') this.loopStop(id);
          else if (c.name === 'loop.move' && c.at !== undefined) this.loopBank.move(id, c.at, c.rate);
        }
      }
      this.updateLoops(nowMs, true);
      rest = cues.filter((c) => !c.name.startsWith('loop.'));
    }
    if (this.ctx === null || this.master === null) { this.drop('locked', rest.length); return; }
    const ordered = [...rest].sort((a, b) => b.priority - a.priority);
    const work: Promise<void>[] = [];
    for (const cue of ordered) {
      if (this.muted) { this.drop('muted'); continue; }
      if (cue.fallback === true) {
        if (this.deathFallback) this.deferred.push({ cue, raisedAt: nowMs, dueAt: nowMs + FX_GRACE_MS });
        continue;
      }
      if (isEvaMessage(cue.name)) {
        // the announcer: refused while the same line waits or cools down, otherwise queued for `pump`
        if (!this.eva.request(cue, nowMs)) this.drop('cooldown');
        continue;
      }
      const p = this.start(cue, nowMs);
      if (p !== null) work.push(p);
    }
    work.push(this.pump(nowMs));
    await Promise.all(work);
  }

  /** Registers the hum of a structure: the catalogue's `<Stem>Ambient` event for its template (a skin catalogue only), or nothing: a loop never has a stand-in. */
  private loopStart(cue: AudioCue): void {
    if (cue.object === undefined || cue.at === undefined || !this.loopsAllowed) return;
    const id = loopKey(cue.object, cue.movement);
    if (this.loopBank.has(id)) return;
    const hit = (cue.movement === true ? this.catalog?.find('movement.loop', cue.variant) : this.catalog?.find('loop.start', cue.variant, cue.state, true)) ?? null;
    if (hit === null || hit.files.length === 0) return;
    this.loopBank.add({
      id, key: hit.id ?? `loop:${cue.variant ?? ''}`, at: cue.at, minRange: hit.minRange ?? 0, maxRange: hit.maxRange ?? 0, volume: hit.volume, limit: hit.limit,
      shrouded: hit.shrouded === true, files: hit.files, ...(cue.movement === true ? { movement: true, rate: cue.rate ?? 1 } : {}),
    });
  }

  /** The structure is gone (or silent for want of power): its hum fades out. */
  private loopStop(id: number | undefined): void {
    if (id === undefined) return;
    this.loopBank.remove(id);
    const v = this.loopVoices.get(id);
    if (v === undefined) return;
    this.loopVoices.delete(id);
    this.fadeOut(v, LOOP_FADE_OUT_S, id < 0);
  }

  stopMovementLoops(): void {
    for (const e of this.loopBank.entries()) if (e.spec.movement === true) this.loopStop(e.spec.id);
  }

  /** Every hum stops (the game screen was left, or a new game begins). */
  stopLoops(): void {
    this.loopBank.clear();
    for (const [id, v] of this.loopVoices) this.fadeOut(v, LOOP_FADE_OUT_S, id < 0);
    this.loopVoices.clear();
  }

  private fadeOut(v: LoopVoice, seconds: number, movement: boolean): void {
    const { src, gain, pan } = v;
    v.src = null;
    v.gain = null;
    v.pan = null;
    const ctx = this.ctx;
    if (src === null || ctx === null) return;
    const t = ctx.currentTime;
    if (gain !== null) { gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(gain.gain.value, t); gain.gain.linearRampToValueAtTime(0, t + seconds); }
    const end = (): void => {
      this.retiringLoops.delete(src);
      try { src.disconnect(); gain?.disconnect(); pan?.disconnect(); } catch { /* already disconnected */ }
    };
    this.retiringLoops.set(src, { movement, end });
    src.onended = end;
    try { src.stop(t + seconds + 0.01); } catch { end(); }
  }

  /** Fade tails may use a free slot, but can never put actual Web Audio sources over either cap. */
  private trimLoopTails(active: number, moving: number): void {
    let movingTails = [...this.retiringLoops.values()].filter((v) => v.movement).length;
    for (const tail of this.retiringLoops.values()) {
      if (tail.movement && moving + movingTails > MOVEMENT_CHANNELS) { tail.end(); movingTails--; }
    }
    for (const tail of this.retiringLoops.values()) {
      if (active + this.retiringLoops.size <= this.loopBank.channels) break;
      tail.end();
    }
  }

  /**
   * The hums, a few times a second (`LOOP_UPDATE_MS`; `force` skips the wait): the bank re-elects which are audible for the camera (the nearest of each template, inside the ambient pool),
   * and each loop's source is started, panned and set to its distance gain, or released while it is not audible and started again where it left off when it is. A frame in between does nothing.
   */
  updateLoops(nowMs: number, force = false): void {
    if (this.loopBank.size === 0 && this.loopVoices.size === 0) return;
    if (!force && nowMs < this.nextLoopAt) return;
    this.nextLoopAt = nowMs + LOOP_UPDATE_MS;
    this.loopBank.update(this.listener, this.visibility, this.loopZoom, this.loopYaw);
    const ctx = this.ctx;
    let elected = 0, moving = 0;
    for (const e of this.loopBank.entries()) {
      if (e.audible) { elected++; if (e.spec.movement === true) moving++; }
      else {
        const v = this.loopVoices.get(e.spec.id);
        if (v?.src != null) this.fadeOut(v, LOOP_FADE_OUT_S, e.spec.movement === true);
      }
    }
    this.trimLoopTails(elected, moving);
    for (const e of this.loopBank.entries()) {
      if (!e.audible || ctx === null || this.master === null) continue;
      let v = this.loopVoices.get(e.spec.id);
      if (v === undefined) { v = { file: null, src: null, gain: null, pan: null, t0: ctx?.currentTime ?? 0, loading: false }; this.loopVoices.set(e.spec.id, v); }
      const level = e.gain * e.spec.volume * this.volumes.sound;
      const rate = e.spec.rate ?? 1;
      if (v.src !== null && v.gain !== null && v.pan !== null) {
        v.gain.gain.setTargetAtTime(level, ctx.currentTime, 0.08);
        v.pan.pan.value = e.pan;
        if (e.spec.movement === true) v.src.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.08);
        continue;
      }
      v.file ??= e.spec.files[Math.abs(hashOf(`loop${e.spec.id}`)) % e.spec.files.length] as string;
      const buffer = this.buffers.get(v.file);
      if (buffer === undefined) {
        if (!v.loading) {
          v.loading = true;
          const voice = v;
          void this.decoded(v.file).then((decoded) => {
            voice.loading = false;
            if (decoded !== null && this.loopVoices.get(e.spec.id) === voice) this.updateLoops(this.lastNow, true);
          });
        }
        continue;
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      if (e.spec.movement === true) src.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, ctx.currentTime);
      g.gain.linearRampToValueAtTime(level, ctx.currentTime + LOOP_FADE_IN_S);
      const p = ctx.createStereoPanner();
      p.pan.value = e.pan;
      src.connect(g).connect(p).connect(this.master);
      v.src = src;
      v.gain = g;
      v.pan = p;
      // where the loop would be had it run all along, so a hum that left the range and came back does not restart from its first beat
      src.start(0, buffer.duration > 0 ? (ctx.currentTime - v.t0) % buffer.duration : 0);
      this.played++;
      this.note(`loop.start ${v.file}`);
    }
  }

  /** QA: the hums, from the bank and the nodes rather than the ear (the context stays suspended in a VM browser). */
  loopReport(): { object: number; event: string; audible: boolean; gain: number; pan: number; distance: number; playing: boolean; file: string | null; movement: boolean; rate: number }[] {
    return [...this.loopBank.entries()].map((e) => ({
      object: Math.abs(e.spec.id), event: e.spec.key, audible: e.audible, gain: Math.round(e.gain * 1000) / 1000, pan: Math.round(e.pan * 1000) / 1000, distance: Math.round(e.distance),
      movement: e.spec.movement === true, rate: e.spec.rate ?? 1,
      playing: this.loopVoices.get(e.spec.id)?.src != null, file: this.loopVoices.get(e.spec.id)?.file ?? null,
    }));
  }

  /** Admits one cue to the budget and starts it; null when it has no sound or the budget refused it. */
  private start(raised: AudioCue, nowMs: number): Promise<void> | null {
    if (this.catalogPending && this.catalog === null) { this.drop('loading'); return null; }
    // a position that is not a number is an unknown position: the sound plays as a non-positional one (full gain, centred), never as a NaN gain that the Web Audio API refuses
    const cue = raised.at !== undefined && !(Number.isFinite(raised.at.x) && Number.isFinite(raised.at.y)) ? withoutAt(raised) : raised;
    const r = this.resolve(cue);
    if (r === null) { this.silent++; return null; }
    const adm = this.budget.admit({
      key: r.key, pool: r.pool, priority: r.priority, limit: r.hit?.limit ?? (cue.name === 'fire' ? 6 : 3),
      ...(cue.at === undefined ? {} : { at: cue.at }),
      ...(r.hit === null ? { shrouded: cue.name === 'fire' || cue.name.startsWith('death') } : {
        shrouded: r.hit.shrouded === true, global: r.hit.global === true, interrupt: r.hit.interrupt === true,
        ...(r.hit.minRange === undefined ? {} : { minRange: r.hit.minRange }), ...(r.hit.maxRange === undefined ? {} : { maxRange: r.hit.maxRange }),
      }),
    }, nowMs, this.listener, this.visibility);
    if (!adm.ok) { this.drop(adm.reason); return null; }
    for (const h of adm.kill) { this.stop(h); this.stolen++; }
    const rec: VoiceRecord = { src: null, dead: false, speech: r.pool === 'speech' };
    this.voices.set(adm.handle, rec);
    return this.begin(cue, r, adm.handle, adm.gain, rec, nowMs);
  }

  private stop(handle: number): void {
    const rec = this.voices.get(handle);
    this.budget.release(handle);
    if (rec === undefined) return;
    rec.dead = true;
    this.voices.delete(handle);
    try { rec.src?.stop(); } catch { /* already ended */ }
  }

  private async begin(cue: AudioCue, r: Resolved, handle: number, distGain: number, rec: VoiceRecord, nowMs: number): Promise<void> {
    const got = await this.bufferFor(cue, r);
    if (rec.dead) return;
    const ctx = this.ctx;
    if (got === null || ctx === null || this.master === null) { this.stop(handle); this.drop('decode'); return; }
    const { pan } = spatialize(cue, this.listener);
    const src = ctx.createBufferSource();
    src.buffer = got.buffer;
    const g = ctx.createGain();
    g.gain.value = distGain * (r.hit?.volume ?? 1) * (cue.name.startsWith('ack.') || cue.name.startsWith('eva.') ? this.volumes.voice : this.volumes.sound);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    src.connect(g).connect(p).connect(this.master);
    rec.src = src;
    this.budget.setDuration(handle, nowMs, (got.buffer.duration ?? 1) * 1000);
    src.onended = () => {
      const was = this.voices.has(handle);
      this.budget.release(handle);
      this.voices.delete(handle);
      if (was && rec.speech) void this.pump(this.lastNow);
    };
    src.start();
    this.played++;
    // QA: the cue and the file it played (`ack.select pack:u2050-audio/audio/voice/SabreVoiceSelect_2.ogg`, or `stand-in`), newest last
    this.note(`${cue.name} ${got.file}`);
  }
}

function withoutAt(cue: AudioCue): AudioCue {
  const { at: _unknown, ...rest } = cue;
  return rest;
}

function hashOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h;
}
