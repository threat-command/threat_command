// The player under the sound budget: a battle's worth of cues in one tick, per-event limits, the announcer's cooldown, shroud culling, death fallbacks and the screens' music.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioEventsV0 } from '@threat-command/packs';
import { catalogFromAudio } from '@threat-command/client/audio/realCatalog';
import { AudioPlayer, music2050Level } from '../src/audio/player';

const ev = (id: string, o: Record<string, unknown> = {}) =>
  ({ id, kind: 'sound', files: [`audio/${id}_1.ogg`], volume: 100, limit: 3, priority: 'normal', control: [], type: ['world', 'shrouded', 'everyone'], minRange: 0, maxRange: 5000, ...o });
const doc = (events: ReturnType<typeof ev>[], eva: unknown[] = []): AudioEventsV0 =>
  ({ format: 'gen.audio/0', events, eva, misc: [], skin: {} }) as unknown as AudioEventsV0;

interface Src { onended: (() => void) | null; started: boolean; stopped: boolean }

function fakeContext(): { Ctx: new () => unknown; sources: Src[] } {
  const sources: Src[] = [];
  const node = () => ({ connect: (n: unknown) => n, gain: { value: 1 }, pan: { value: 0 } });
  class Ctx {
    state = 'running';
    sampleRate = 8000;
    destination = {};
    createGain() { return node(); }
    createStereoPanner() { return node(); }
    createBuffer(_c: number, length: number) { return { length, duration: length / 8000, copyToChannel() {} }; }
    createBufferSource() {
      const s: Src & Record<string, unknown> = { ...node(), buffer: null, onended: null, started: false, stopped: false, start: () => { s.started = true; }, stop: () => { s.stopped = true; } };
      sources.push(s);
      return s;
    }
    decodeAudioData() { return Promise.resolve({ duration: 0.4, length: 3200 }); }
    resume() { return Promise.resolve(); }
  }
  return { Ctx: Ctx as never, sources };
}

function player(events: ReturnType<typeof ev>[], eva: unknown[] = []): { p: AudioPlayer; sources: Src[] } {
  const { Ctx, sources } = fakeContext();
  vi.stubGlobal('AudioContext', Ctx);
  const p = new AudioPlayer();
  p.unlock();
  p.catalog = catalogFromAudio(doc(events, eva), 'Argent');
  p.readFile = async () => new Uint8Array(4);
  p.standIns = false;
  return { p, sources };
}

const fire = (by: string, x = 10): { name: string; variant: string; by: string; at: { x: number; y: number }; priority: number } => ({ name: 'fire', variant: `w.${by}`, by, at: { x, y: 0 }, priority: 1 });
const started = (s: Src[]): number => s.filter((x) => x.started).length;

describe('the player under the budget', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('a tick of twenty shots from two weapons plays each weapon up to its own limit, not one limit for all shooting (the 77% drop)', async () => {
    const { p, sources } = player([ev('RamWeapon'), ev('SabreWeapon')]);
    const cues = [...Array.from({ length: 10 }, () => fire('Ram')), ...Array.from({ length: 10 }, () => fire('Sabre'))];
    await p.play(cues, 1000);
    expect(started(sources)).toBe(6);
    expect(p.reasons['limit']).toBe(14);
    expect(p.played).toBe(6);
    expect(p.dropped).toBe(14);
  });

  it('sounds that end free their channels for the next tick', async () => {
    const { p, sources } = player([ev('RamWeapon')]);
    await p.play(Array.from({ length: 6 }, () => fire('Ram')), 1000);
    expect(started(sources)).toBe(3);
    for (const s of sources) s.onended?.();
    await p.play(Array.from({ length: 6 }, () => fire('Ram')), 1100);
    expect(started(sources)).toBe(6);
  });

  it('income and the cargo fly-by never fall back to the generated tone: no event, no sound (a Drop Pad pays every 24 s for the whole game)', async () => {
    const { p, sources } = player([]);
    p.standIns = true;
    await p.play([{ name: 'cash', priority: 1 }, { name: 'flyby', variant: 'u2050.DropPadDrone', at: { x: 10, y: 0 }, priority: 1 }], 1000);
    expect(started(sources)).toBe(0);
    expect(p.silent).toBe(2);
    // a cue the catalogue does have an event for is the pack's sound, and an unknown cue name still gets the tone (the rule is not "stand-ins are off")
    await p.play([{ name: 'ui.click', priority: 4 }], 1100);
    expect(started(sources)).toBe(1);
  });

  it('a Conductor group (its gun and four drones, every 0.4 s) holds to the pack\'s limits however many fire in a tick: two drone voices, two Conductor voices', async () => {
    const real = JSON.parse(readFileSync(fileURLToPath(new URL('../../../content/packs/u2050-audio/audio/events.json', import.meta.url)), 'utf8')) as { events: ReturnType<typeof ev>[] };
    const { p, sources } = player(real.events.filter((e) => e.id === 'SwarmDroneWeapon' || e.id === 'ConductorWeapon'));
    const shot = (by: string, x: number) => ({ name: 'fire', variant: 'u2050.Weapon_DroneGun', by: `u2050.${by}`, at: { x, y: 0 }, priority: 1 });
    const group = (x: number) => [shot('Conductor', x), ...Array.from({ length: 4 }, () => shot('SwarmDrone', x))];
    await p.play([...group(10), ...group(20), ...group(30)], 1000); // three Conductors in one tick
    expect(started(sources)).toBe(4); // 2 + 2
    expect(p.reasons['limit']).toBe(11);
  });

  it('a shot too far from the camera is not played; a shrouded one is not heard over ground the viewer cannot see', async () => {
    const { p, sources } = player([ev('RamWeapon', { maxRange: 800 })]);
    await p.play([fire('Ram', 900)], 1000);
    expect(started(sources)).toBe(0);
    expect(p.reasons['distance']).toBe(1);
    p.visibility = () => 1;
    await p.play([fire('Ram', 100)], 1000);
    expect(started(sources)).toBe(0);
    expect(p.reasons['shroud']).toBe(1);
    p.visibility = () => 0;
    await p.play([fire('Ram', 100)], 1000);
    expect(started(sources)).toBe(1);
  });

  it('"base under attack" is said once in thirty seconds however often the base is hit, and again after', async () => {
    const eva = [{ id: 'BaseUnderAttack', priority: 7, timeBetweenChecksMs: 0, expirationTimeMs: -1, sideSounds: [{ side: 'Argent', sounds: ['EvaArgent_BaseUnderAttack'] }] }];
    const line = { ...ev('EvaArgent_BaseUnderAttack', { kind: 'dialog', limit: 0, type: ['voice'] }) };
    const { p, sources } = player([line], eva);
    const hit = { name: 'eva.baseUnderAttack', priority: 6 };
    let t = 0;
    for (; t < 29000; t += 1000) {
      await p.play([hit], t);
      for (const s of sources) s.onended?.();
    }
    expect(started(sources)).toBe(1);
    expect(p.reasons['cooldown']).toBe(28);
    await p.play([hit], 30000);
    expect(started(sources)).toBe(2);
  });

  it('a death cue that is only a fallback waits for the FX list: it stays silent where an FX sound sounded, and plays where none did', async () => {
    const { p, sources } = player([ev('SabreDie'), ev('FxBoom')]);
    p.deathFallback = true;
    const die = (x: number) => ({ name: 'death.unit', variant: 'u.Sabre', at: { x, y: 0 }, fallback: true as const, priority: 2 });
    await p.play([die(100), die(500)], 1000);
    expect(started(sources)).toBe(0); // both are waiting
    const now = vi.spyOn(performance, 'now').mockReturnValue(1010);
    p.playEvent('FxBoom', { x: 100, y: 0 }); // the FX list of the first one made a sound
    now.mockRestore();
    await p.pump(1200);
    expect(p.silent).toBe(1); // the covered one
    expect(sources.filter((s) => s.started)).toHaveLength(2); // the FX sound and the uncovered death
  });

  it('the Zero Hour game plays the original\'s FX-list death sounds alone: a fallback death cue is dropped', async () => {
    const { p, sources } = player([ev('SabreDie')]);
    const die = { name: 'death.unit', variant: 'u.Sabre', at: { x: 100, y: 0 }, fallback: true as const, priority: 2 };
    await p.play([die], 1000);
    await p.pump(2000);
    expect(started(sources)).toBe(0);
    expect(p.silent + p.dropped).toBe(0);
  });

  it('screen music: off outside the 2050 game; on, each screen starts its own track once, and loading continues the setup track', () => {
    const { p } = player([]);
    p.setScreen('menu');
    expect(p.musicReport().screen).toBeNull();
    p.screenMusic = true;
    p.setScreen('menu');
    expect(p.musicReport()).toMatchObject({ screen: 'menu', source: 'stand-in' });
    const before = p.music.log.length;
    p.setScreen('menu');
    expect(p.music.log.length).toBe(before);
    p.setScreen('setup');
    const atSetup = p.music.log.length;
    p.setScreen('loading');
    expect(p.music.log.length).toBe(atSetup); // the load screen goes on with the setup's track
    p.setScreen('game');
    p.setScreen('score');
    expect(p.music.log.filter((l) => l.startsWith('play'))).toEqual(['play screen:menu:stand-in', 'play screen:setup:stand-in', 'play screen:game:stand-in', 'play screen:score:stand-in']);
  });

  it('a catalogue track beats the generated stand-in', () => {
    const { p } = player([ev('MusicMenu', { files: ['audio/music/menu.ogg'], type: ['everyone'] })]);
    p.screenMusic = true;
    p.setScreen('menu');
    expect(p.musicReport()).toMatchObject({ screen: 'menu', source: 'pack' });
    expect(p.music.log[0]).toBe('play screen:menu');
  });
});

/** A stand-in for the browser's `Audio`: records each element the music channel makes, so a test can end a track the way the browser does. */
class FakeAudio {
  static made: FakeAudio[] = [];
  loop = false;
  volume = 1;
  paused = true;
  duration = 200;
  currentTime = 0;
  private handlers: Record<string, (() => void)[]> = {};
  constructor(readonly src: string) { FakeAudio.made.push(this); }
  addEventListener(type: string, fn: () => void): void { (this.handlers[type] ??= []).push(fn); }
  removeAttribute(): void { /* the channel drops the source when it stops */ }
  pause(): void { this.paused = true; }
  play(): Promise<void> { this.paused = false; return Promise.resolve(); }
  fire(type: string): void { for (const fn of this.handlers[type] ?? []) fn(); }
}

describe('screen music with several tracks (the 2050 MusicGame playlist)', () => {
  const TRACKS = ['audio/music/a.ogg', 'audio/music/b.ogg', 'audio/music/c.ogg'];
  /** A player whose `MusicGame` names three files and `MusicMenu` one; `read` logs each file asked for and answers it, or null for a file in `missing`. */
  function playlistPlayer(missing: string[] = []): { p: AudioPlayer; asked: string[] } {
    const asked: string[] = [];
    const { p } = player([ev('MusicGame', { files: TRACKS }), ev('MusicMenu', { files: ['audio/music/menu.ogg'] })]);
    p.screenMusic = true;
    p.readFile = async (f: string) => { asked.push(f); if (missing.includes(f)) throw new Error('no file'); return new Uint8Array(4); };
    return { p, asked };
  }
  const settle = (ms = 0): Promise<void> => vi.advanceTimersByTimeAsync(ms);

  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); FakeAudio.made = []; });
  const setup = (): void => { vi.useFakeTimers(); vi.stubGlobal('Audio', FakeAudio); FakeAudio.made = []; };

  it('plays a pack track that does not loop, and the next one when it ends: every track once a round, never the same twice running', async () => {
    setup();
    const { p, asked } = playlistPlayer();
    p.setScreen('game');
    await settle();
    expect(p.musicReport()).toMatchObject({ screen: 'game', source: 'pack' });
    expect(FakeAudio.made[0]?.loop).toBe(false); // a playlist track ends, it does not loop
    for (let n = 0; n < 8; n++) {
      FakeAudio.made[n]?.fire('ended');
      await settle(p.playlistGapMs);
    }
    expect(FakeAudio.made).toHaveLength(9);
    expect(asked).toHaveLength(9);
    for (let i = 1; i < asked.length; i++) expect(asked[i]).not.toBe(asked[i - 1]);
    for (const round of [asked.slice(0, 3), asked.slice(3, 6), asked.slice(6, 9)]) expect([...round].sort()).toEqual(TRACKS); // all three, each once
  });

  it('waits the gap after a track ends before the next starts', async () => {
    setup();
    const { p } = playlistPlayer();
    p.setScreen('game');
    await settle();
    FakeAudio.made[0]?.fire('ended');
    await settle(p.playlistGapMs - 100);
    expect(FakeAudio.made).toHaveLength(1);
    await settle(200);
    expect(FakeAudio.made).toHaveLength(2);
  });

  it('a one-file event (the menu, the setup) loops its track and does not become a playlist', async () => {
    setup();
    const { p, asked } = playlistPlayer();
    p.setScreen('menu');
    await settle();
    expect(asked).toEqual(['audio/music/menu.ogg']);
    expect(FakeAudio.made[0]?.loop).toBe(true);
    await settle(10000);
    expect(FakeAudio.made).toHaveLength(1);
  });

  it('leaving the game screen ends the playlist: a track that ends afterwards, or a gap already running, starts nothing', async () => {
    setup();
    const { p, asked } = playlistPlayer();
    p.setScreen('game');
    await settle();
    FakeAudio.made[0]?.fire('ended'); // the gap is running
    p.setScreen('menu');
    await settle(10000);
    expect(asked.filter((f) => TRACKS.includes(f))).toHaveLength(1);
    expect(FakeAudio.made).toHaveLength(2); // the first game track, then the menu's
    expect(p.musicReport().screen).toBe('menu');
  });

  it('a track that cannot be read is skipped for the next, and a playlist where none can be read stops instead of spinning', async () => {
    setup();
    vi.spyOn(Math, 'random').mockReturnValue(0); // the first round runs b, c, a
    const { p, asked } = playlistPlayer(['audio/music/b.ogg']);
    p.setScreen('game');
    await settle(2 * p.playlistGapMs);
    expect(asked).toEqual(['audio/music/b.ogg', 'audio/music/c.ogg']); // b could not be read, c took its place after the gap
    expect(FakeAudio.made).toHaveLength(1);
    const dead = playlistPlayer(TRACKS);
    dead.p.setScreen('game');
    await settle(60 * dead.p.playlistGapMs);
    expect(dead.asked).toHaveLength(3); // each file tried once, then it gave up
    vi.mocked(Math.random).mockRestore();
  });
});

describe('victory and defeat stings (the score screen after a match)', () => {
  const settle = (ms = 0): Promise<void> => vi.advanceTimersByTimeAsync(ms);
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); FakeAudio.made = []; });
  const setup = (): void => { vi.useFakeTimers(); vi.stubGlobal('Audio', FakeAudio); FakeAudio.made = []; };
  function stingPlayer(events: ReturnType<typeof ev>[]): { p: AudioPlayer; asked: string[] } {
    const asked: string[] = [];
    const { p } = player(events);
    p.screenMusic = true;
    p.readFile = async (f: string) => { asked.push(f); return new Uint8Array(4); };
    return { p, asked };
  }
  const SKIN = [ev('MusicVictory', { files: ['audio/music/win.ogg'] }), ev('MusicDefeat', { files: ['audio/music/lose.ogg'] }), ev('MusicScore', { files: ['audio/music/score.ogg'] })];

  it('a won match plays MusicVictory once, then the score music loops', async () => {
    setup();
    const { p, asked } = stingPlayer(SKIN);
    p.setScreen('game');
    p.setScreen('score', 'victory');
    await settle();
    expect(asked).toEqual(['audio/music/win.ogg']);
    expect(FakeAudio.made).toHaveLength(1);
    expect(FakeAudio.made[0]?.loop).toBe(false);
    expect(p.musicReport().screen).toBe('victory');
    FakeAudio.made[0]?.fire('ended');
    await settle();
    expect(asked).toEqual(['audio/music/win.ogg', 'audio/music/score.ogg']);
    expect(FakeAudio.made[1]?.loop).toBe(true);
    expect(p.musicReport().screen).toBe('score');
  });

  it('a lost match plays MusicDefeat, and the score music follows a sting that cannot be read', async () => {
    setup();
    const { p, asked } = stingPlayer(SKIN);
    p.readFile = async (f: string) => { asked.push(f); if (f.includes('lose')) throw new Error('no file'); return new Uint8Array(4); };
    p.setScreen('score', 'defeat');
    await settle();
    expect(asked).toEqual(['audio/music/lose.ogg', 'audio/music/score.ogg']);
    expect(p.musicReport().screen).toBe('score');
  });

  it('leaving the score screen during the sting ends it: the score music does not start later', async () => {
    setup();
    const { p, asked } = stingPlayer(SKIN);
    p.setScreen('score', 'victory');
    await settle();
    p.setScreen('menu');
    await settle();
    FakeAudio.made[0]?.fire('ended');
    await settle();
    expect(asked.filter((f) => f.includes('score'))).toEqual([]);
    expect(p.musicReport().screen).toBe('menu');
  });

  it('a skin with no sting track goes straight to the score music (or the stand-in), as before', async () => {
    setup();
    const { p, asked } = stingPlayer([ev('MusicScore', { files: ['audio/music/score.ogg'] })]);
    p.setScreen('score', 'victory');
    await settle();
    expect(asked).toEqual(['audio/music/score.ogg']);
    expect(p.musicReport().screen).toBe('score');
    const bare = stingPlayer([]);
    bare.p.setScreen('score', 'defeat');
    expect(bare.p.musicReport()).toMatchObject({ screen: 'score', source: 'stand-in' });
    expect(bare.p.music.log).toEqual(['play screen:score:stand-in']);
  });
});

describe('the in-match music player on the game screen (gen.music/1)', () => {
  const ROOT = 'pack:u2050-audio/';
  const mt = (id: string, contexts: string[], defaultOn: boolean) =>
    ({ id, file: `audio/music/${id}.ogg`, title: id, artist: 'A', licence: 'CC0 1.0', durationS: 200, contexts, defaultOn });
  const MUSIC_DOC = {
    format: 'gen.music/1',
    tracks: [mt('menu1', ['menu', 'game'], false), mt('g1', ['game'], true), mt('g2', ['game'], true), mt('g3', ['game'], true), mt('off1', ['game'], false)],
    defaults: { menu: ['menu1'], setup: [], game: ['g1', 'g2', 'g3'], score: [] },
  };
  const XFADE = 6000;

  /** A player whose catalogue still has `MusicGame` (the event the player replaces) and `MusicMenu`, and whose pack has a `music.json` (`doc`) unless it is null. */
  async function mplayer(doc: unknown = MUSIC_DOC): Promise<{ p: AudioPlayer; asked: string[] }> {
    const asked: string[] = [];
    const { p } = player([ev('MusicGame', { files: ['audio/music/event_game.ogg'] }), ev('MusicMenu', { files: ['audio/music/menu1.ogg'] })]);
    p.screenMusic = true;
    p.readFile = async (f: string) => {
      asked.push(f);
      if (f.endsWith('music.json')) { if (doc === null) throw new Error('no such file'); return new TextEncoder().encode(typeof doc === 'string' ? doc : JSON.stringify(doc)); }
      return new Uint8Array(4);
    };
    p.setVolume('music', 0.55);
    await p.loadMusicDoc(ROOT);
    asked.length = 0;
    return { p, asked };
  }
  const settle = (ms = 0): Promise<void> => vi.advanceTimersByTimeAsync(ms);
  const setup = (): void => { vi.useFakeTimers(); vi.stubGlobal('Audio', FakeAudio); FakeAudio.made = []; };
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); FakeAudio.made = []; });

  it('has no musicPlayer without a gen.music/1 (Zero Hour, or a pack with no or a broken music.json): the catalogue event plays as before', async () => {
    setup();
    for (const doc of [null, 'not json', { format: 'gen.music/0', tracks: [] }, { format: 'gen.music/1', tracks: [{ id: 'x' }] }]) {
      const { p, asked } = await mplayer(doc);
      expect(p.musicPlayer).toBeNull();
      p.setScreen('game');
      await settle();
      expect(asked).toEqual(['audio/music/event_game.ogg']);
    }
    expect(new AudioPlayer().musicPlayer).toBeNull(); // never asked to load one
  });

  it('plays the game list from the player, not the event; menu and setup play their one looping file exactly as before', async () => {
    setup();
    const { p, asked } = await mplayer();
    expect(p.musicPlayer?.tracks().map((t) => t.id)).toEqual(['menu1', 'g1', 'g2', 'g3', 'off1']);
    p.setScreen('menu');
    await settle();
    expect(asked).toEqual(['audio/music/menu1.ogg']);
    expect(FakeAudio.made[0]?.loop).toBe(true);
    expect(p.musicPlayer?.context()).toBe('menu');
    expect(p.musicPlayer?.nowPlaying()?.trackId).toBe('menu1');
    p.setScreen('game');
    await settle();
    expect(asked).toHaveLength(2);
    expect(asked[1]).toMatch(/^pack:u2050-audio\/audio\/music\/g[123]\.ogg$/);
    expect(FakeAudio.made[1]?.loop).toBe(false);
    expect(p.musicPlayer?.context()).toBe('game');
    expect(p.musicPlayer?.queue()).toEqual(['g1', 'g2', 'g3']);
  });

  it('crossfades on skip: the old element ramps down while the new ramps up over two seconds, then the old is released', async () => {
    setup();
    const { p } = await mplayer();
    p.setScreen('game');
    await settle();
    const [first] = FakeAudio.made;
    const target = Math.min(1, music2050Level(p.volumes.music) * 0.7);
    await settle(XFADE + 100); // the first track faded in
    expect(first?.volume).toBeCloseTo(target, 5);
    p.musicPlayer?.skip();
    await settle();
    expect(FakeAudio.made).toHaveLength(2);
    const next = FakeAudio.made[1]!;
    expect(first?.paused).toBe(false); // still sounding: both play
    expect(next.paused).toBe(false);
    expect(p.musicReport().element.fading).toBe(1);
    await settle(XFADE / 2);
    expect(first?.volume).toBeCloseTo(target * Math.SQRT1_2, 1); // equal power: 0.707 each at the midpoint
    expect(next.volume).toBeCloseTo(target * Math.SQRT1_2, 1);
    await settle(XFADE / 2 + 100);
    expect(first?.paused).toBe(true);
    expect(p.musicReport().element.fading).toBe(0);
    expect(next.volume).toBeCloseTo(target, 5);
    expect(next.paused).toBe(false);
  });

  it('2050 mix: at the default sliders the music element sits at 0.7 x 0.13 x 0.55^2 (about -47 LUFS for a -16 LUFS track), where solar.io\'s 25% sat on the 0.63 curve', async () => {
    setup();
    const { p } = await mplayer();
    p.setScreen('game');
    await settle(XFADE + 100);
    const el = FakeAudio.made[0]!;
    expect(el.volume).toBeCloseTo(0.02753, 4); // 0.63 curve: 0.1334 at the default; solar.io ran it at 25%, 0.7 x 0.63 x 0.0625 = 0.02756
    expect(20 * Math.log10(el.volume) - 16).toBeCloseTo(-47.2, 1);
    p.setVolume('music', 1);
    expect(el.volume).toBeCloseTo(0.091, 3);
    p.setVolume('music', 0.3);
    expect(el.volume).toBeCloseTo(0.00819, 4);
  });

  it('2050 music curve never exceeds the old level (0.7 x slider) at any slider position, so no saved profile gets louder', () => {
    for (let i = 0; i <= 100; i++) expect(music2050Level(i / 100)).toBeLessThanOrEqual(i / 100);
    expect(music2050Level(0)).toBe(0);
    expect(music2050Level(2)).toBeCloseTo(0.13, 5);
  });

  it('the Zero Hour game (no screen music) keeps the music slider as it was: slider x 0.7', async () => {
    setup();
    const { p } = await mplayer();
    p.screenMusic = false;
    p.music.trackSource = async () => new Uint8Array(4);
    p.music.play('zh1');
    await settle(XFADE + 100);
    const el = FakeAudio.made[FakeAudio.made.length - 1]!;
    expect(el.volume).toBeCloseTo(0.55 * 0.7, 5);
  });

  it('starts the next track one crossfade before the playing one ends, with no gap and no ended event', async () => {
    setup();
    const { p } = await mplayer();
    p.setScreen('game');
    await settle();
    const first = FakeAudio.made[0]!;
    first.currentTime = first.duration - 10;
    await settle(500);
    expect(FakeAudio.made).toHaveLength(1);
    first.currentTime = first.duration - XFADE / 1000 + 0.1;
    await settle(200);
    expect(FakeAudio.made).toHaveLength(2);
    expect(first.paused).toBe(false);
    await settle(XFADE + 100);
    expect(first.paused).toBe(true);
    first.fire('ended'); // the old element ending later changes nothing
    await settle(p.playlistGapMs * 3);
    expect(FakeAudio.made).toHaveLength(2);
  });

  it('starts the blend from the element timeupdate at once, without waiting for the 50 ms timer (a hidden tab throttles timers, not media events)', async () => {
    setup();
    const { p } = await mplayer();
    p.setScreen('game');
    await settle();
    const first = FakeAudio.made[0]!;
    first.currentTime = first.duration - XFADE / 1000 + 0.1;
    first.fire('timeupdate');
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(FakeAudio.made).toHaveLength(2);
  });

  it('crossfades over six seconds, long enough to be heard as a transition', () => {
    setup();
    expect(new AudioPlayer().gameCrossfadeMs).toBe(6000);
  });

  it('skip, play, disable and enable change what plays and what queue() says, at once', async () => {
    setup();
    const { p, asked } = await mplayer();
    const m = p.musicPlayer!;
    m.setPrefs({ order: ['g1', 'g2', 'g3'] }); // an order plays as listed, so the first track is g1
    p.setScreen('game');
    await settle();
    expect(m.nowPlaying()?.trackId).toBe('g1');
    m.skip();
    await settle();
    expect(m.nowPlaying()?.trackId).toBe('g2');
    m.setPrefs({ order: ['g1', 'g2', 'g3'], disabled: ['g1'], enabled: ['off1', 'menu1'] });
    expect(m.queue()).toEqual(['g2', 'g3', 'menu1', 'off1']);
    m.play('off1');
    await settle();
    expect(m.nowPlaying()?.trackId).toBe('off1');
    expect(asked.at(-1)).toBe('pack:u2050-audio/audio/music/off1.ogg');
    m.reset();
    expect(m.queue()).toEqual(['g1', 'g2', 'g3']);
    expect(m.prefs()).toEqual({});
  });

  it('a game track that cannot be read is skipped for the next, and a list of unreadable tracks stops', async () => {
    setup();
    const { p } = await mplayer();
    p.readFile = async (f: string) => { if (f.endsWith('.json')) return new TextEncoder().encode(JSON.stringify(MUSIC_DOC)); if (/g2|g3/.test(f)) throw new Error('gone'); return new Uint8Array(4); };
    p.musicPlayer!.setPrefs({ order: ['g2', 'g3', 'g1'] });
    p.setScreen('game');
    await settle(100);
    expect(p.musicPlayer?.nowPlaying()?.trackId).toBe('g1');
    expect(FakeAudio.made).toHaveLength(1);
    const dead = await mplayer();
    dead.p.readFile = async () => { throw new Error('gone'); };
    dead.p.setScreen('game');
    await settle(5000);
    expect(FakeAudio.made).toHaveLength(1);
    expect(dead.p.musicPlayer?.nowPlaying()).toBeNull();
  });

  it('reports the volume the options menu sets, and the player sets', async () => {
    setup();
    const { p } = await mplayer();
    const why: string[] = [];
    p.musicPlayer!.onChange((w) => why.push(w));
    p.musicPlayer!.setVolume(0.25);
    expect(p.volumes.music).toBe(0.25);
    expect(p.musicPlayer!.volume()).toBe(0.25);
    p.setVolume('music', 0.4);
    expect(why).toEqual(['volume', 'volume']);
  });

  it('leaving the game screen cuts the music at once as before: the menu loops, nothing stays fading', async () => {
    setup();
    const { p } = await mplayer();
    p.setScreen('game');
    await settle();
    p.musicPlayer!.skip();
    await settle();
    p.setScreen('menu');
    await settle();
    expect(FakeAudio.made[0]?.paused).toBe(true);
    expect(FakeAudio.made[1]?.paused).toBe(true);
    expect(p.musicReport().element.fading).toBe(0);
    expect(FakeAudio.made.at(-1)?.loop).toBe(true);
  });
});
