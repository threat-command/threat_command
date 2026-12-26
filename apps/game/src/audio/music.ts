// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C: the `music` subsystem: runs the compiled music programs through the
// director once per logic tick and drives the music channel.
//
// A game: when a map is shown the subsystem waits for the local player's first objects, takes the faction from their templates (`factionOfTemplates`; none for a while means an observer),
// and starts that faction's program (`skirmish.usa` ...). The director then runs once per sim tick of the latest snapshot. The shell: with no map shown, the `shell` program runs on a 30 Hz
// clock and the shell's hooks (`uiHost.shellEvent('ShellSkirmishOpened')`, raised by WP-D's views) are its events. Tracks are fetched through the worker (`skinFile('audio/music/<file>')`)
// and played as they are by the channel in `player.ts`. QA: `__lookC.music()` is the director's state and the log of tracks it asked for.
import { localName } from '@threat-command/client/content/ids';
import type { LookFrame, LookMapInfo, LookSubsystem } from '@threat-command/client/look/contracts';
import { lookData } from '@threat-command/client/look/lookData';
import type { LookSceneFactory } from '@threat-command/client/look/worldLook';
import { LOGIC_FPS, MusicDirector, factionOfTemplates, programForFaction } from '@threat-command/client/audio/musicDirector';
import type { MusicWorld } from '@threat-command/client/audio/musicDirector';
import { setActiveAudioLinks } from '@threat-command/client/audio/links';
import { EndSequencer } from '@threat-command/client/audio/victory';
import { screenTrack, sideNameOfChoice } from '@threat-command/client/audio/screenMusic';
import { shellBus } from '../ui/shellBus';
import { ZhMusicPlayer } from './zhMusicPlayer';
import { bootGate } from '../boot/bootGate';
import type { AudioLinksV0, MusicV0 } from '@threat-command/packs';

type TrackSourceChannel = { trackSource?: ((trackId: string) => Promise<Uint8Array | null>) | null };
/** The most logic ticks one render frame may run (a tab that was hidden catches up in steps, not in one burst of track changes). */
const MAX_TICKS_PER_FRAME = 8;
/** Frames to wait for the local player's objects before treating the player as an observer. */
const FACTION_WAIT_FRAMES = 90;
/** The fade of the end track (the scripts say fade in and out; one second like the programs'). */
const MUSIC_END_FADE_MS = 1000;

const lower = (s: string): string => s.toLowerCase();
const bare = (template: string): string => lower(localName(template));

/** The music subsystem now running, for the in-game music player (the Zero Hour game's `MusicPlayerApi` is its `player`). Null when the subsystem is off (`?look=-music`) or not built yet. */
let running: MusicSubsystem | null = null;
let volumeSink: { set(v: number): void; get(): number } | null = null;
/** Where the in-game music player's volume slider goes: app.ts sets it to the audio player's music volume (which persists). */
export function setMusicVolumeSink(f: { set(v: number): void; get(): number } | null): void { volumeSink = f; }
export const zhMusicPlayer = (): ZhMusicPlayer | null => running?.player ?? null;

export class MusicSubsystem implements LookSubsystem {
  readonly id = 'music' as const;
  private doc: MusicV0 | null = null;
  private docState: 'none' | 'loading' | 'ready' = 'none';
  private director: MusicDirector | null = null;
  private mode: 'none' | 'shell' | 'waiting' | 'game' = 'none';
  private map: LookMapInfo | null = null;
  private waited = 0;
  private lastTick = 0;
  private clock = 0;
  private unhook: (() => void) | null = null;
  private pending: string[] = [];
  readonly log: { tick: number; track: string }[] = [];
  private ticksRun = 0;
  private linksState: 'none' | 'loading' | 'ready' = 'none';
  private readonly end = new EndSequencer();
  private faction: string | null = null;
  private programId: string | null = null;
  readonly endLog: { atMs: number; kind: string; id: string }[] = [];
  /** QA: the loading and score screens that asked for music, and the track each got. */
  readonly screenLog: { screen: string; side: string; track: string | null }[] = [];
  private clockMs = 0;
  private restartPending = false;
  /** What the in-game music player sees: this subsystem's match playlist (audio/zhMusicPlayer.ts). */
  readonly player = new ZhMusicPlayer({
    programTracks: () => this.matchTracks(),
    inMatch: () => this.mode === 'game' && !this.end.active,
    currentTrack: () => (this.ctx.audio.music as unknown as { current?: string | null }).current ?? null,
    positionS: () => (this.ctx.audio.music as unknown as { elementState?: () => { currentTime: number | null } }).elementState?.().currentTime ?? 0,
    playTrack: (id) => { this.log.push({ tick: this.director?.state().tick ?? 0, track: id }); this.ctx.audio.music.play(id, { fadeOutMs: MUSIC_END_FADE_MS, fadeInMs: MUSIC_END_FADE_MS }); },
    restartProgram: () => { this.restartPending = true; },
    setVolume: (v) => volumeSink?.set(v),
    volume: () => volumeSink?.get() ?? 0.55,
  });

  constructor(private readonly ctx: Parameters<LookSceneFactory>[0]) {
    const channel = ctx.audio.music as unknown as TrackSourceChannel;
    if ('trackSource' in channel || channel.trackSource === undefined) channel.trackSource = (id) => this.fetchTrack(id);
    ctx.audio.music.onEnded((track) => { this.director?.trackEnded(track); this.player.trackFinished(track); });
    (ctx.audio.music as unknown as { onFailed?: (h: (t: string) => void) => void }).onFailed?.((track) => this.player.trackFinished(track, true));
    running = this;
    (globalThis as { __lookC?: object }).__lookC = { ...((globalThis as { __lookC?: object }).__lookC ?? {}), music: () => ({ mode: this.mode, state: this.director?.state() ?? null, log: [...this.log], ticksRun: this.ticksRun, ending: this.end.running, endLog: [...this.endLog], screens: [...this.screenLog] }) };
  }

  /** The in-match tracks of the program the local player runs: every track its scripts ever ask for, except silence, the end-of-game tracks (the end sequence plays those) and files the install lacks. Null while no match program runs. */
  private matchTracks(): { id: string; file: string }[] | null {
    if (this.mode !== 'game' || this.programId === null || this.doc === null) return null;
    const program = this.doc.programs.find((p) => p.id === this.programId);
    if (program === undefined) return null;
    const ids = new Set<string>();
    for (const g of program.groups) for (const sc of g.scripts) for (const a of [...sc.actions, ...sc.actionsIfFalse]) if (a.kind === 'setTrack') ids.add(lower(a.track));
    const out: { id: string; file: string }[] = [];
    for (const t of this.doc.tracks) if (ids.has(lower(t.id)) && t.file !== null && !t.missing && !/silen|^end_/i.test(t.id)) out.push({ id: t.id, file: t.file });
    return out;
  }

  private async fetchTrack(id: string): Promise<Uint8Array | null> {
    const doc = this.doc ?? (await lookData.doc<MusicV0>('music'));
    const t = doc?.tracks.find((x) => lower(x.id) === lower(id));
    if (t === undefined || t.file === null || t.missing) return null;
    return lookData.file(`audio/music/${lower(t.file.split('/').pop() ?? '')}`);
  }

  private loadDoc(): void {
    if (this.docState !== 'none' || !lookData.available) return;
    this.docState = 'loading';
    void lookData.doc<MusicV0>('music').then((d) => {
      this.doc = d;
      this.docState = 'ready';
      if (d !== null) this.director = new MusicDirector(d, { play: (track, o) => { if (!this.player.allowProgramTrack(track)) return; this.log.push({ tick: this.director?.state().tick ?? 0, track }); this.ctx.audio.music.play(track, o); } });
    });
  }

  /** The links document feeds `realCatalog` (the cue lookup tries the links first); read once when the data is open. */
  private loadLinks(): void {
    if (this.linksState !== 'none' || !lookData.available) return;
    this.linksState = 'loading';
    void lookData.doc<AudioLinksV0>('audioLinks').then((d) => { setActiveAudioLinks(d); this.linksState = 'ready'; });
  }

  /** The game is decided (or this player is out): `MultiplayerScripts.scb`'s end music, speech and cheer on its timers, and the music programs stop so they do not override the end track. */
  private beginEnd(kind: 'victory' | 'defeat', nowMs: number): void {
    if (this.mode !== 'game' || this.faction === null) return;
    if (this.end.start(kind, this.faction, nowMs)) this.director?.stop();
  }

  private runEnd(nowMs: number): void {
    for (const step of this.end.poll(nowMs)) {
      this.endLog.push({ atMs: nowMs, kind: step.kind, id: step.id });
      if (step.kind === 'music') this.ctx.audio.music.play(step.id, { fadeOutMs: MUSIC_END_FADE_MS, fadeInMs: MUSIC_END_FADE_MS });
      else if (step.kind === 'event') this.ctx.audio.playEvent(step.id);
    }
  }

  mapChanged(map: LookMapInfo | null): void {
    this.end.reset();
    this.endLog.length = 0;
    this.faction = null;
    if (map !== null && this.map === null && this.ctx.audio.screenMusic !== true) this.ctx.audio.music.stop(); // the load screen's music ends when the game starts; the program's first track follows its timer
    this.map = map;
    this.screenPending = null;
    this.mode = 'none';
    this.waited = 0;
    this.lastTick = 0;
    this.clock = 0;
    this.director?.stop();
  }

  /** The shell's hooks reach the director and its loading and score screens play their side's track, through the shell bus (`ui/shellBus.ts`). */
  private hookShell(): void {
    if (this.unhook !== null) return;
    this.unhook = shellBus.on((e) => {
      if (e.kind === 'hook') {
        // back from a game (the score screen's exit shows the setup again, with the dead game still behind it): the shell program takes over from the end music, as EA's shell map
        // does when it is loaded again (its `...EnteredFromGame` scripts and the opening scripts run)
        if (this.mode === 'game' && /EnteredFromGame$/.test(e.name) && this.director?.has('shell') === true) {
          this.end.reset();
          this.endLog.length = 0;
          this.director.start('shell');
          this.mode = 'shell';
          this.clock = 0;
        }
        if (this.mode === 'shell') this.director?.raise(e.name); else this.pending.push(e.name);
        return;
      }
      if (e.screen === 'loading') this.sideChoice = e.side;
      const track = this.doc === null ? null : screenTrack(this.doc.screens, e.screen, sideNameOfChoice(e.side));
      this.screenLog.push({ screen: e.screen, side: e.side, track });
      if (track === null) return;
      // in the shell the director still has this transition's hooks to run (`ShellSkirmishClosed` sets Game_USA_11 on the next tick): the screen's track goes on top of it, after that tick
      if (this.mode === 'shell') this.screenPending = track; else this.playScreen(track);
    });
  }

  private screenPending: string | null = null;
  /** The local player's side as the setup screen chose it (`usa`, `china`, `gla` ...), set when the loading screen comes up and used when the game's program starts. */
  private sideChoice: string | null = null;
  private playScreen(track: string): void { this.ctx.audio.music.play(track, { fadeOutMs: MUSIC_END_FADE_MS, fadeInMs: MUSIC_END_FADE_MS }); }

  update(frame: LookFrame): void {
    this.loadDoc();
    this.loadLinks();
    this.hookShell();
    this.clockMs += frame.dt * 1000;
    for (const e of frame.eventsOfTick) {
      if (e.type === 'gameOver') this.beginEnd(e.winners.includes(frame.viewer) ? 'victory' : 'defeat', this.clockMs);
      else if (e.type === 'playerDefeated' && e.player === frame.viewer) this.beginEnd('defeat', this.clockMs);
    }
    this.runEnd(this.clockMs);
    const d = this.director;
    if (d === null || this.end.active) return;
    if (this.mode === 'none') {
      if (this.map === null) {
        // nothing plays while the page is still the boot splash: the shell program starts the frame after a real screen is up (boot/bootGate.ts)
        if (bootGate.held) return;
        if (d.has('shell') && d.start('shell')) { this.mode = 'shell'; for (const n of this.pending.splice(0)) d.raise(n); }
      } else {
        this.mode = 'waiting';
      }
    }
    if (this.mode === 'waiting') {
      const templates: string[] = [];
      for (const p of frame.snapshot.cur.values()) if (p.owner === frame.viewer && !p.dead) templates.push(p.template);
      this.waited++;
      // the side the player chose on the setup screen is the faction (EA reads the skirmish player's template): the first frames of a game can still show the objects of the game before
      // it, whose templates would name the wrong side. Without a setup (a `?map=` start) the player's objects name it.
      const chosen = this.sideChoice;
      if (chosen !== null || templates.length > 0 || this.waited >= FACTION_WAIT_FRAMES) {
        const faction = chosen !== null ? sideNameOfChoice(chosen) : factionOfTemplates(templates);
        this.sideChoice = null;
        this.faction = faction;
        const program = programForFaction(faction);
        if (d.start(program, faction ?? 'Observer')) { this.mode = 'game'; this.programId = program; this.lastTick = frame.tick - 1; this.player.matchStarted(); }
        else this.mode = 'none';
      }
    }
    if (this.mode === 'shell') {
      this.clock += frame.dt * LOGIC_FPS;
      const n = Math.min(MAX_TICKS_PER_FRAME, Math.floor(this.clock));
      this.clock -= Math.floor(this.clock);
      for (let i = 0; i < n; i++) { d.tick(NO_WORLD); this.ticksRun++; }
      if (n > 0 && this.screenPending !== null) { this.playScreen(this.screenPending); this.screenPending = null; }
    } else if (this.mode === 'game') {
      // a tick that went backwards is a new game's first snapshot replacing the old one the store still held: the program starts over (its `lost an object` counters would otherwise read the swap as a loss)
      if (this.restartPending && this.programId !== null) { this.restartPending = false; d.start(this.programId, this.faction ?? 'Observer'); this.lastTick = frame.tick - 1; }
      if (frame.tick < this.lastTick && this.programId !== null) { d.start(this.programId, this.faction ?? 'Observer'); this.lastTick = frame.tick - 1; }
      const world = worldOf(frame);
      const to = Math.min(frame.tick, this.lastTick + MAX_TICKS_PER_FRAME);
      for (let t = this.lastTick + 1; t <= to; t++) { d.tick(world); this.ticksRun++; }
      this.lastTick = frame.tick;
    }
  }

  counters(): Record<string, number> {
    return { mode: ['none', 'shell', 'waiting', 'game'].indexOf(this.mode), tracksAsked: this.log.length, ticks: this.ticksRun };
  }

  dispose(): void { this.unhook?.(); this.director?.stop(); if (running === this) running = null; }
}

const NO_WORLD: MusicWorld = { count: () => 0 };

/** The local player's live objects by template or by the named list `Super Weapons` (the structures of kind `fsSuperweapon`), counted lazily per tick. */
function worldOf(frame: LookFrame): MusicWorld {
  let byTemplate: Map<string, number> | null = null;
  let superWeapons = 0;
  const build = (): void => {
    byTemplate = new Map();
    const isSuper = new Map<string, boolean>();
    for (const p of frame.snapshot.cur.values()) {
      if (p.owner !== frame.viewer || p.dead) continue;
      const key = bare(p.template);
      byTemplate.set(key, (byTemplate.get(key) ?? 0) + 1);
      let s = isSuper.get(p.template);
      if (s === undefined) { s = frame.snapshot.kindsOf(p.template).includes('fsSuperweapon'); isSuper.set(p.template, s); }
      if (s) superWeapons++;
    }
  };
  return {
    count(objectType: string): number {
      if (byTemplate === null) build();
      if (lower(objectType) === 'super weapons') return superWeapons;
      return byTemplate!.get(bare(objectType)) ?? 0;
    },
  };
}

export const createMusicSubsystem: LookSceneFactory = (ctx) => new MusicSubsystem(ctx);
