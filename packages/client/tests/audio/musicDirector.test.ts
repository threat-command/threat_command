// The music director (Look milestone WP-C): a deterministic schedule from tick counts and track-completion events (no clock, no audio), the EA script-engine rules it keeps, and the
// faction helpers. The program here is the first scripts of SkirmishScripts.scb's USA music as the importer compiles them, written out by hand.
import type { MusicActionV0, MusicConditionV0, MusicProgramV0, MusicScriptV0, MusicV0 } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { LOGIC_FPS, MUSIC_FADE_MS, MusicDirector, compare, factionOfTemplates, programForFaction, sideOfTemplate } from '../../src/audio/musicDirector';

const cnt = (counter: string, comparison: 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne', value: number): MusicConditionV0 => ({ kind: 'counter', counter, comparison, value });
const timer = (t: string): MusicConditionV0 => ({ kind: 'timerExpired', timer: t });
const done = (track: string): MusicConditionV0 => ({ kind: 'trackHasCompleted', track });
const set = (track: string): MusicActionV0 => ({ kind: 'setTrack', track, fadeOut: true, fadeIn: true });
const setC = (counter: string, value: number): MusicActionV0 => ({ kind: 'setCounter', counter, value });
const setT = (t: string, seconds: number): MusicActionV0 => ({ kind: 'setTimer', timer: t, milliseconds: seconds * 1000 });
const script = (name: string, conditions: MusicConditionV0[][], actions: MusicActionV0[], over: Partial<MusicScriptV0> = {}): MusicScriptV0 => ({ name, active: true, oneShot: false, conditions, actions, actionsIfFalse: [], ...over });

function usa(): MusicV0 {
  const program: MusicProgramV0 = {
    id: 'skirmish.usa',
    groups: [
      { name: 'Setup', active: true, scripts: [
        script('Set America Faction', [[{ kind: 'skirmishPlayerFaction', faction: 'America' }]], [setC('Music - Faction', 0)], { oneShot: true }),
        script('Start Music Timer', [], [setT('MUSIC_TIMER', 10)], { oneShot: true }),
      ] },
      { name: 'USA Music', active: true, scripts: [
        script('USA Set Default Music Track', [[cnt('Music - Faction', 'eq', 0), timer('MUSIC_TIMER')]], [setC('USA Music Track', 1)], { oneShot: true }),
        script('USA Play Music Track 1', [[cnt('USA Music Track', 'eq', 1)], [cnt('USA Music Track', 'eq', 10), timer('USA Music Restart Cycle')]], [set('Game_USA_01'), setT('USA Music Track 2 Start', 210), setC('USA Music Track', 2)]),
        script('USA Post Track 1 Silence', [[done('Game_USA_01')]], [set('Game_Silent')]),
        script('USA Play Music Track 2', [[cnt('USA Music Track', 'eq', 2), timer('USA Music Track 2 Start')]], [set('Game_USA_02'), setC('USA Music Track', 3)]),
      ] },
      { name: 'USA Music Events', active: true, scripts: [
        script('USA Music Player Lost Building', [[cnt('USA Lost Important 1', 'eq', 0), { kind: 'playerLostObjectType', objectType: 'AmericaWarFactory' }]],
          [set('End_USA_Failure'), setC('USA Lost Important 1', 1)]),
        script('USA Music Built Particle Cannon', [[{ kind: 'playerHasObjectComparison', comparison: 'ge', count: 1, objectType: 'Super Weapons' }]], [set('End_USA')], { active: false }),
      ] },
    ],
  };
  return { schema: 'gen.music/0', tracks: [], programs: [program], screens: [] };
}

class Fake {
  plays: { tick: number; track: string; fadeOutMs: number | undefined; fadeInMs: number | undefined }[] = [];
  now = 0;
  play = (track: string, o?: { fadeOutMs?: number; fadeInMs?: number }): void => { this.plays.push({ tick: this.now, track, fadeOutMs: o?.fadeOutMs, fadeInMs: o?.fadeInMs }); };
}
const world = (counts: Record<string, number> = {}) => ({ count: (t: string): number => counts[t] ?? 0 });

function run(d: MusicDirector, f: Fake, from: number, to: number, w = world()): void {
  for (let t = from; t <= to; t++) { f.now = t; d.tick(w); }
}

describe('the schedule of the USA program (P15)', () => {
  it('plays Game_USA_01 when the 10 second MUSIC_TIMER expires (tick 301), not before', () => {
    const f = new Fake();
    const d = new MusicDirector(usa(), f);
    d.start('skirmish.usa', 'America');
    run(d, f, 1, 300);
    expect(f.plays).toEqual([]);
    run(d, f, 301, 301);
    expect(f.plays).toEqual([{ tick: 301, track: 'Game_USA_01', fadeOutMs: MUSIC_FADE_MS, fadeInMs: MUSIC_FADE_MS }]);
    expect(d.state()).toMatchObject({ track: 'Game_USA_01', completed: 0 });
    expect(d.state().counters).toMatchObject({ 'music - faction': 0, 'usa music track': 2 });
    expect(LOGIC_FPS).toBe(30);
  });

  it('sets Game_Silent on the tick after Game_USA_01 completes, and Game_USA_02 when the 210 second timer runs out', () => {
    const f = new Fake();
    const d = new MusicDirector(usa(), f);
    d.start('skirmish.usa', 'America');
    run(d, f, 1, 301);
    run(d, f, 302, 1000);
    expect(f.plays).toHaveLength(1);
    d.trackEnded('Game_USA_01');
    run(d, f, 1001, 1001);
    expect(f.plays.map((p) => [p.tick, p.track])).toEqual([[301, 'Game_USA_01'], [1001, 'Game_Silent']]);
    // the timer started at tick 301 with 210 s = 6300 frames: it reads < 1 on tick 301 + 6300
    run(d, f, 1002, 301 + 6299);
    expect(f.plays).toHaveLength(2);
    run(d, f, 301 + 6300, 301 + 6300);
    expect(f.plays.at(-1)).toMatchObject({ tick: 6601, track: 'Game_USA_02' });
  });

  it('the track completed event counts only for the track that is playing', () => {
    const f = new Fake();
    const d = new MusicDirector(usa(), f);
    d.start('skirmish.usa', 'America');
    run(d, f, 1, 301);
    d.trackEnded('Game_USA_02');
    run(d, f, 302, 303);
    expect(f.plays).toHaveLength(1);
    d.trackEnded('game_usa_01');
    run(d, f, 304, 304);
    expect(f.plays.at(-1)?.track).toBe('Game_Silent');
  });

  it('a one-shot script fires once, and the faction script acts only for its own side', () => {
    const f = new Fake();
    const d = new MusicDirector(usa(), f);
    d.start('skirmish.usa', 'GLA');
    run(d, f, 1, 2);
    // the faction script is for America only: a GLA player never sets the counter (a counter nobody set reads 0)
    expect(d.state().counters['music - faction']).toBeUndefined();
    const g = new Fake();
    const e = new MusicDirector(usa(), g);
    e.start('skirmish.usa', 'usa');
    run(e, g, 1, 400);
    expect(e.state().counters['music - faction']).toBe(0);
    expect(g.plays.map((p) => p.track)).toEqual(['Game_USA_01']);
  });

  it('PLAYER_LOST_OBJECT_TYPE fires on the pass the count drops, once, and an event group script plays its failure track', () => {
    const f = new Fake();
    const d = new MusicDirector(usa(), f);
    d.start('skirmish.usa', 'America');
    run(d, f, 1, 5, world({ AmericaWarFactory: 1 }));
    expect(f.plays).toEqual([]);
    run(d, f, 6, 6, world({ AmericaWarFactory: 0 }));
    expect(f.plays.map((p) => p.track)).toEqual(['End_USA_Failure']);
    // the failure counter keeps it from firing again, and an inactive script (the particle cannon) never runs
    run(d, f, 7, 8, world({ AmericaWarFactory: 0 }));
    run(d, f, 9, 9, world({ 'Super Weapons': 1 }));
    expect(f.plays).toHaveLength(1);
  });

  it('a count that rises does not count as a loss, and the first look sets the stored count', () => {
    const f = new Fake();
    const d = new MusicDirector(usa(), f);
    d.start('skirmish.usa', 'America');
    run(d, f, 1, 2, world({ AmericaWarFactory: 0 }));
    run(d, f, 3, 3, world({ AmericaWarFactory: 2 }));
    run(d, f, 4, 4, world({ AmericaWarFactory: 3 }));
    expect(f.plays).toEqual([]);
  });

  it('start() clears everything, so a second game begins again from tick 1', () => {
    const f = new Fake();
    const d = new MusicDirector(usa(), f);
    d.start('skirmish.usa', 'America');
    run(d, f, 1, 301);
    d.start('skirmish.usa', 'America');
    expect(d.state()).toMatchObject({ track: null, tick: 0, counters: {}, timers: {} });
    run(d, f, 1, 301);
    expect(f.plays.map((p) => p.track)).toEqual(['Game_USA_01', 'Game_USA_01']);
  });

  it('an unknown program starts nothing and ticks do nothing', () => {
    const f = new Fake();
    const d = new MusicDirector(usa(), f);
    expect(d.start('skirmish.nowhere')).toBe(false);
    run(d, f, 1, 400);
    expect(f.plays).toEqual([]);
  });
});

describe('shell hooks and actionsIfFalse', () => {
  const shell: MusicV0 = {
    schema: 'gen.music/0', tracks: [], screens: [],
    programs: [{ id: 'shell', groups: [{ name: 'Set Music', active: true, scripts: [
      script('Start', [], [set('Shell')], { oneShot: true }),
      script('Skirmish opened', [[{ kind: 'event', name: 'ShellSkirmishOpened' }]], [set('Game_USA_10')]),
      script('Skirmish closed', [[{ kind: 'event', name: 'ShellSkirmishClosed' }]], [set('Game_USA_11'), { kind: 'setVolume', volume: 70 }]),
      script('Else', [[cnt('x', 'eq', 1)]], [], { actionsIfFalse: [setC('ranFalse', 1)] }),
    ] }] }],
  };
  it('plays Shell at the start, a hook for the one pass after it is raised, and runs actionsIfFalse when the conditions fail', () => {
    const f = new Fake();
    const d = new MusicDirector(shell, f);
    d.start('shell');
    run(d, f, 1, 3);
    expect(f.plays.map((p) => p.track)).toEqual(['Shell']);
    d.raise('ShellSkirmishOpened');
    run(d, f, 4, 6);
    expect(f.plays.map((p) => [p.tick, p.track])).toEqual([[1, 'Shell'], [4, 'Game_USA_10']]);
    d.raise('shellskirmishclosed');
    run(d, f, 7, 7);
    expect(f.plays.at(-1)?.track).toBe('Game_USA_11');
    expect(d.state().volume).toBe(0.7);
    expect(d.state().counters).toMatchObject({ ranfalse: 1 });
  });
});

describe('factions', () => {
  it('maps a faction to its program and a template to its side', () => {
    expect(programForFaction('America')).toBe('skirmish.usa');
    expect(programForFaction('usa')).toBe('skirmish.usa');
    expect(programForFaction('China')).toBe('skirmish.china');
    expect(programForFaction('GLA')).toBe('skirmish.gla');
    expect(programForFaction('Observer')).toBe('skirmish.observer');
    expect(programForFaction(null)).toBe('skirmish.observer');
    expect(sideOfTemplate('zh.AmericaCommandCenter')).toBe('America');
    expect(sideOfTemplate('zh.Nuke_ChinaBarracks')).toBe('China');
    expect(sideOfTemplate('zh.Chem_GLAPalace')).toBe('GLA');
    expect(sideOfTemplate('zh.Tree')).toBeNull();
  });
  it('the faction of a player is the side most of its objects belong to; an empty player is an observer', () => {
    expect(factionOfTemplates(['zh.GLACommandCenter', 'zh.GLAWorker', 'zh.Tree', 'zh.AmericaSupplyDrop'])).toBe('GLA');
    expect(factionOfTemplates(['zh.Tree'])).toBeNull();
    expect(factionOfTemplates([])).toBeNull();
  });
  it('compares like the script engine', () => {
    expect([compare(1, 'lt', 2), compare(2, 'le', 2), compare(2, 'eq', 2), compare(3, 'ge', 4), compare(5, 'gt', 4), compare(1, 'ne', 1)]).toEqual([true, true, true, false, true, false]);
  });
});
