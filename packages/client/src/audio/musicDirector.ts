// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C: the client music director (pure).
// It runs the compiled music programs (`gen.music/0`, importer `skin/audio/music.ts`) once per logic tick and drives the music channel, as EA's script engine does for the civilian
// player's scripts (decision L-D8: "the track has completed" reads audio state, so the director lives on the client; the sim never reads audio).
//
// Behaviour kept from `ScriptEngine` (read for this port):
//   * per tick: every countdown timer that is >= 0 loses one frame, then the scripts run in list order (loose scripts, then groups; an inactive group or script is skipped). A script
//     runs its actions when its conditions hold (an OR of ANDs, each short-circuiting left to right, empty = true), else its `actionsIfFalse`; a one-shot script switches itself off
//     after it fires. Actions take effect at once, so a later script of the same pass sees them.
//   * a timer is set in frames (`ConvertDurationFromMsecsToFrames`: ceil(ms * 30 / 1000)), `TIMER_EXPIRED` is "started and < 1". A counter nobody set reads 0.
//   * `PLAYER_LOST_OBJECT_TYPE` is true on the pass in which the player's count of that type is lower than at the last pass that looked (the stored count is then updated).
//   * `MUSIC_TRACK_HAS_COMPLETED(track, 1)`: the track playing now has played to its end at least once; starting a track resets that.
//   * a shell hook (`ShellSkirmishOpened` ...) is true for the one pass after it is raised (`signalUIInteract` clears the list after the pass).
import { localName } from '../content/ids';
import type { MusicActionV0, MusicComparisonV0, MusicConditionV0, MusicProgramV0, MusicScriptV0, MusicV0 } from '@threat-command/packs';

export const LOGIC_FPS = 30;
/** Fade time of a `fadeOut` / `fadeIn` track change (EA's `AHSV_StopTheMusicFade`; the audio settings do not name one, so a short one-second cross fade). */
export const MUSIC_FADE_MS = 1000;

export interface DirectorChannel {
  play(trackId: string, opts?: { fadeOutMs?: number; fadeInMs?: number }): void;
}

/** What the director needs to know of the world at a tick: the local player's live objects of a template (`AmericaWarFactory`) or of a named list (`Super Weapons`). */
export interface MusicWorld { count(objectType: string): number }

const lower = (s: string): string => s.toLowerCase();

export function compare(a: number, cmp: MusicComparisonV0, b: number): boolean {
  switch (cmp) {
    case 'lt': return a < b;
    case 'le': return a <= b;
    case 'eq': return a === b;
    case 'ge': return a >= b;
    case 'gt': return a > b;
    case 'ne': return a !== b;
  }
}

/** The program a local faction plays (`skirmish.usa` ...); unknown names play the USA cycle, an empty faction is the observer's. */
export function programForFaction(faction: string | null): string {
  if (faction === null || faction === '') return 'skirmish.observer';
  const f = lower(faction);
  if (f === 'observer') return 'skirmish.observer';
  if (f.startsWith('china') || f.startsWith('chi')) return 'skirmish.china';
  if (f.startsWith('gla')) return 'skirmish.gla';
  return 'skirmish.usa';
}

const GENERAL_PREFIX: Record<string, string> = {
  airf: 'America', lazr: 'America', supw: 'America', infa: 'China', nuke: 'China', tank: 'China', boss: 'China', chem: 'GLA', demo: 'GLA', slth: 'GLA',
};

/** The side of a template id (`pk.AmericaCommandCenter`, `pk.Chem_GLABarracks`): the base faction name the scripts compare with, or null. */
export function sideOfTemplate(template: string): string | null {
  const name = localName(template);
  const f = lower(name);
  if (f.startsWith('america')) return 'America';
  if (f.startsWith('china')) return 'China';
  if (f.startsWith('gla')) return 'GLA';
  const g = /^([a-z]{4})_/.exec(f);
  if (g !== null) {
    const side = GENERAL_PREFIX[g[1]!];
    if (side !== undefined) return side;
  }
  return null;
}

/** The local player's faction from the templates of its objects: the side most of them belong to; null with none (an observer). */
export function factionOfTemplates(templates: Iterable<string>): string | null {
  const votes = new Map<string, number>();
  for (const t of templates) {
    const s = sideOfTemplate(t);
    if (s !== null) votes.set(s, (votes.get(s) ?? 0) + 1);
  }
  let best: string | null = null;
  let n = 0;
  for (const [s, v] of votes) if (v > n) { best = s; n = v; }
  return best;
}

export interface DirectorState {
  program: string | null;
  track: string | null;
  /** Times the current track has played to its end. */
  completed: number;
  volume: number;
  counters: Record<string, number>;
  timers: Record<string, number>;
  tick: number;
}

export class MusicDirector {
  private program: MusicProgramV0 | null = null;
  private programId: string | null = null;
  private readonly counters = new Map<string, number>();
  private readonly timers = new Map<string, number>();
  private readonly off = new Set<MusicScriptV0>();
  private readonly lost = new Map<string, number>();
  private events = new Set<string>();
  private track: string | null = null;
  private completed = 0;
  private volume = 1;
  private ticks = 0;
  private faction = '';

  constructor(private readonly doc: MusicV0, private readonly channel: DirectorChannel) {}

  has(programId: string): boolean { return this.doc.programs.some((p) => p.id === programId); }

  /** Starts a program from scratch (a new game or the shell): counters, timers and the stored counts are cleared, `faction` is the local player's side (`America`, `China`, `GLA`, `Observer`). */
  start(programId: string, faction = ''): boolean {
    const p = this.doc.programs.find((x) => x.id === programId);
    this.program = p ?? null;
    this.programId = p === undefined ? null : programId;
    this.counters.clear();
    this.timers.clear();
    this.off.clear();
    this.lost.clear();
    this.events = new Set();
    this.track = null;
    this.completed = 0;
    this.ticks = 0;
    this.faction = faction;
    return p !== undefined;
  }

  stop(): void {
    this.program = null;
    this.programId = null;
  }

  /** The shell raised a hook; it is true for the next pass only. */
  raise(event: string): void { this.events.add(lower(event)); }

  /** The channel played the current track to its end. */
  trackEnded(track: string): void {
    if (this.track !== null && lower(this.track) === lower(track)) this.completed++;
  }

  private factionMatches(name: string): boolean {
    const a = lower(this.faction);
    const b = lower(name);
    if (a === b) return true;
    const alias = (s: string): string => (s === 'usa' ? 'america' : s);
    return alias(a) === alias(b);
  }

  private counter(name: string): number { return this.counters.get(lower(name)) ?? 0; }

  private condition(c: MusicConditionV0, world: MusicWorld): boolean {
    switch (c.kind) {
      case 'counter': return compare(this.counter(c.counter), c.comparison, c.value);
      case 'timerExpired': {
        const v = this.timers.get(lower(c.timer));
        return v !== undefined && v < 1;
      }
      case 'trackHasCompleted': return this.track !== null && lower(this.track) === lower(c.track) && this.completed >= 1;
      case 'playerLostObjectType': {
        const key = lower(c.objectType);
        const sum = world.count(c.objectType);
        const last = this.lost.get(key) ?? 0;
        if (sum !== last) this.lost.set(key, sum);
        return sum < last;
      }
      case 'playerHasObjectComparison': return compare(world.count(c.objectType), c.comparison, c.count);
      case 'skirmishPlayerFaction': return this.factionMatches(c.faction);
      case 'event': return this.events.has(lower(c.name));
    }
  }

  private holds(s: MusicScriptV0, world: MusicWorld): boolean {
    if (s.conditions.length === 0) return true;
    for (const and of s.conditions) {
      let all = true;
      for (const c of and) if (!this.condition(c, world)) { all = false; break; }
      if (all) return true;
    }
    return false;
  }

  private act(a: MusicActionV0): void {
    switch (a.kind) {
      case 'setTrack':
        this.track = a.track;
        this.completed = 0;
        this.channel.play(a.track, { fadeOutMs: a.fadeOut ? MUSIC_FADE_MS : 0, fadeInMs: a.fadeIn ? MUSIC_FADE_MS : 0 });
        break;
      case 'setCounter': this.counters.set(lower(a.counter), a.value); break;
      case 'setTimer': this.timers.set(lower(a.timer), Math.ceil((a.milliseconds * LOGIC_FPS) / 1000)); break;
      case 'setVolume': this.volume = a.volume / 100; break;
    }
  }

  /** One logic tick. */
  tick(world: MusicWorld): void {
    const p = this.program;
    if (p === null) return;
    this.ticks++;
    // timers count down to -1 and stop
    for (const [k, v] of this.timers) if (v >= 0) this.timers.set(k, v - 1);
    for (const g of p.groups) {
      if (!g.active) continue;
      for (const s of g.scripts) {
        if (!s.active || this.off.has(s)) continue;
        if (this.holds(s, world)) {
          for (const a of s.actions) this.act(a);
          if (s.oneShot) this.off.add(s);
        } else {
          for (const a of s.actionsIfFalse) this.act(a);
        }
      }
    }
    this.events = new Set();
  }

  state(): DirectorState {
    return {
      program: this.programId, track: this.track, completed: this.completed, volume: this.volume, tick: this.ticks,
      counters: Object.fromEntries(this.counters), timers: Object.fromEntries(this.timers),
    };
  }
}
