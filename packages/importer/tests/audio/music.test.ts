// The music importer (Look milestone WP-C) on synthetic input: Music.ini tracks, and the compilation of script calls to the engine's music conditions and actions.
import { ZERO_HOUR_INI_SYNTAX, parseIni } from '@threat-command/formats';
import type { ScbCall, ScbParam, ScbScript, ScbScriptList } from '@threat-command/formats';
import { validateMusic } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import {
  MusicCompileError, compileAction, compileCondition, compileShellProgram, compileSkirmishPrograms, parseMusicTracks, resolveTracks,
} from '../../src/skin/audio/music';
import type { CompileReport } from '../../src/skin/audio/music';

type P = number | string | { real: number };
const param = (v: P): ScbParam => (typeof v === 'number' ? { type: 0, typeName: 'INT', int: v, real: 0, string: '', coord: null }
  : typeof v === 'string' ? { type: 10, typeName: 'TEXT_STRING', int: 0, real: 0, string: v, coord: null } : { type: 1, typeName: 'REAL', int: 0, real: v.real, string: '', coord: null });
const call = (kind: string, ...params: P[]): ScbCall => ({ typeId: 0, kind, params: params.map(param) });
const script = (name: string, conditions: ScbCall[][], actions: ScbCall[], over: Partial<ScbScript> = {}): ScbScript => ({
  name, comment: '', conditionComment: '', actionComment: '', active: true, oneShot: false, easy: true, normal: true, hard: true, subroutine: false, delaySeconds: 0, conditions, actions, actionsFalse: [], ...over,
});
const report = (): CompileReport => ({ kinds: {}, droppedShellActions: {}, skippedShellScripts: [] });

describe('Music.ini', () => {
  const doc = parseIni('MusicTrack Game_USA_01\n  Filename = USA_01.mp3\nEnd\nMusicTrack Quiet\n  Filename = q.mp3\n  Volume = 60\nEnd\nMusicTrack Silence\nEnd\nMusicTrack DefaultMusicTrack\n  Filename = x.mp3\nEnd\nMusicTrack Gone\n  Filename = gone.mp3\nEnd\n', 'music.ini', ZERO_HOUR_INI_SYNTAX);
  const tracks = resolveTracks(parseMusicTracks([doc]), { get: (p) => (p === 'data/audio/tracks/usa_01.mp3' ? { key: p, path: 'Data/Audio/Tracks/USA_01.mp3', archive: 'a', size: 1 } : p === 'data/audio/tracks/q.mp3' ? { key: p, path: 'Data/Audio/Tracks/q.mp3', archive: 'a', size: 1 } : undefined) });
  it('reads names, files and volumes, drops the Default template, resolves files against the install and marks the missing', () => {
    expect(tracks.map((t) => t.id)).toEqual(['Game_USA_01', 'Gone', 'Quiet', 'Silence']);
    expect(tracks[0]).toEqual({ id: 'Game_USA_01', file: 'Data/Audio/Tracks/USA_01.mp3', volume: 100, missing: false });
    expect(tracks[2]).toEqual({ id: 'Quiet', file: 'Data/Audio/Tracks/q.mp3', volume: 60, missing: false });
    expect(tracks[1]).toMatchObject({ file: 'Data/Audio/Tracks/gone.mp3', missing: true });
    expect(tracks[3]).toEqual({ id: 'Silence', file: null, volume: 100, missing: false });
  });
  it('a later definition of a track replaces an earlier one', () => {
    const a = parseIni('MusicTrack T\n Filename = a.mp3\nEnd\n', 'a', ZERO_HOUR_INI_SYNTAX);
    const b = parseIni('MusicTrack T\n Filename = b.mp3\nEnd\n', 'b', ZERO_HOUR_INI_SYNTAX);
    expect(parseMusicTracks([a, b]).get('t')?.filename).toBe('b.mp3');
  });
});

describe('script calls', () => {
  it('compiles the nine kinds (COUNTER comparison indexes follow Scripts.h: 2 is eq, 3 is ge)', () => {
    expect(compileCondition(call('COUNTER', 'USA Music Track', 2, 1))).toEqual({ kind: 'counter', counter: 'USA Music Track', comparison: 'eq', value: 1 });
    expect(compileCondition(call('COUNTER', 'c', 3, 7))).toMatchObject({ comparison: 'ge', value: 7 });
    expect(compileCondition(call('TIMER_EXPIRED', 'MUSIC_TIMER'))).toEqual({ kind: 'timerExpired', timer: 'MUSIC_TIMER' });
    expect(compileCondition(call('MUSIC_TRACK_HAS_COMPLETED', 'Game_USA_01', 1))).toEqual({ kind: 'trackHasCompleted', track: 'Game_USA_01' });
    expect(compileCondition(call('PLAYER_LOST_OBJECT_TYPE', '<Local Player>', 'AmericaWarFactory'))).toEqual({ kind: 'playerLostObjectType', objectType: 'AmericaWarFactory' });
    expect(compileCondition(call('PLAYER_HAS_OBJECT_COMPARISON', '<Local Player>', 3, 1, 'Super Weapons'))).toEqual({ kind: 'playerHasObjectComparison', comparison: 'ge', count: 1, objectType: 'Super Weapons' });
    expect(compileCondition(call('SKIRMISH_PLAYER_FACTION', '<Local Player>', 'GLA'))).toEqual({ kind: 'skirmishPlayerFaction', faction: 'GLA' });
    expect(compileCondition(call('FLAG', 'ShellSkirmishOpened', 1))).toEqual({ kind: 'event', name: 'ShellSkirmishOpened' });
    expect(compileCondition(call('CONDITION_TRUE'))).toBeNull();
    expect(compileAction(call('MUSIC_SET_TRACK', 'Game_USA_01', 1, 0))).toEqual({ kind: 'setTrack', track: 'Game_USA_01', fadeOut: true, fadeIn: false });
    expect(compileAction(call('SET_COUNTER', 'USA Music Track', 2))).toEqual({ kind: 'setCounter', counter: 'USA Music Track', value: 2 });
  });

  it('SET_MILLISECOND_TIMER takes seconds: 210 is 210000 ms, 0.1 is 100 ms', () => {
    expect(compileAction(call('SET_MILLISECOND_TIMER', 'USA Music Track 2 Start', { real: 210 }))).toEqual({ kind: 'setTimer', timer: 'USA Music Track 2 Start', milliseconds: 210000 });
    expect(compileAction(call('SET_MILLISECOND_TIMER', 'x', { real: 0.10000000149011612 }))).toMatchObject({ milliseconds: 100 });
  });

  it('any other kind is an error, and a track completed more than once is refused', () => {
    expect(() => compileCondition(call('PLAYER_ALL_DESTROYED', 'p'))).toThrow(MusicCompileError);
    expect(() => compileAction(call('PLAY_SOUND_EFFECT', 's'))).toThrow(/unknown music action kind PLAY_SOUND_EFFECT/);
    expect(() => compileCondition(call('MUSIC_TRACK_HAS_COMPLETED', 't', 2))).toThrow(/only "completed once"/);
  });
});

describe('programs', () => {
  const list = (): ScbScriptList => ({
    scripts: [
      script('Set America Faction', [[call('SKIRMISH_PLAYER_FACTION', 'p', 'America')]], [call('SET_COUNTER', 'Music - Faction', 0)], { oneShot: true }),
      script('Set China Faction', [[call('SKIRMISH_PLAYER_FACTION', 'p', 'China')]], [call('SET_COUNTER', 'Music - Faction', 1)], { oneShot: true }),
      script('Set GLA Faction', [[call('SKIRMISH_PLAYER_FACTION', 'p', 'GLA')]], [call('SET_COUNTER', 'Music - Faction', 2)], { oneShot: true }),
      script('Start Music Timer', [[call('CONDITION_TRUE')]], [call('SET_MILLISECOND_TIMER', 'MUSIC_TIMER', { real: 10 })], { oneShot: true }),
      script('Not music', [[call('CONDITION_TRUE')]], [call('SET_COUNTER', 'Other', 1)]),
    ],
    groups: [
      { name: 'USA Music', active: true, subroutine: false, scripts: [script('USA Post Track 1 Silence', [[call('MUSIC_TRACK_HAS_COMPLETED', 'Game_USA_01', 1)]], [call('MUSIC_SET_TRACK', 'Game_Silent', 1, 1)])] },
      { name: 'USA Music Events', active: true, subroutine: false, scripts: [] },
      { name: 'China Music', active: true, subroutine: false, scripts: [script('China play', [[call('COUNTER', 'c', 2, 1)]], [call('MUSIC_SET_TRACK', 'Game_CHI_01', 1, 1)])] },
      { name: 'GLA Music', active: true, subroutine: false, scripts: [] },
      { name: 'Observer Music', active: true, subroutine: false, scripts: [script('Observer', [[call('SKIRMISH_PLAYER_FACTION', 'p', 'Observer')]], [call('SET_COUNTER', 'USA Music Track', 1)])] },
      { name: 'Unrelated', active: true, subroutine: false, scripts: [script('x', [], [call('SET_COUNTER', 'y', 1)])] },
    ],
  });

  it('makes the four skirmish programs, each with the faction setter and the shared timer script, and the observer also runs the USA cycle', () => {
    const r = report();
    const { programs, groupScripts } = compileSkirmishPrograms([list()], r);
    expect(programs.map((p) => p.id)).toEqual(['skirmish.china', 'skirmish.gla', 'skirmish.observer', 'skirmish.usa']);
    const names = (id: string): string[] => programs.find((p) => p.id === id)!.groups.map((g) => `${g.name}:${g.scripts.map((s) => s.name).join('|')}`);
    expect(names('skirmish.usa')).toEqual(['Setup:Set America Faction|Start Music Timer', 'USA Music:USA Post Track 1 Silence', 'USA Music Events:']);
    expect(names('skirmish.china')).toEqual(['Setup:Set China Faction|Start Music Timer', 'China Music:China play']);
    expect(names('skirmish.observer')).toEqual(['Setup:Start Music Timer', 'Observer Music:Observer', 'USA Music:USA Post Track 1 Silence', 'USA Music Events:']);
    expect(groupScripts).toBe(3);
    // CONDITION_TRUE alone is "always": no conditions
    const timerScript = programs.find((p) => p.id === 'skirmish.usa')!.groups[0]!.scripts[1]!;
    expect(timerScript).toMatchObject({ conditions: [], oneShot: true, actions: [{ kind: 'setTimer', timer: 'MUSIC_TIMER', milliseconds: 10000 }] });
    expect(r.kinds.MUSIC_SET_TRACK).toBe(2);
  });

  it('a music group that no program owns is an error', () => {
    const l = list();
    l.groups.push({ name: 'Mystery Music', active: true, subroutine: false, scripts: [] });
    expect(() => compileSkirmishPrograms([l], report())).toThrow(/belongs to no skirmish program/);
  });

  it('the shell program keeps music scripts only, drops their other actions and counts them, and skips scripts with conditions it cannot evaluate', () => {
    const r = report();
    const lists: ScbScriptList[] = [{
      scripts: [script('Unshroud', [[call('CONDITION_TRUE')]], [call('DISABLE_BORDER_SHROUD'), call('MUSIC_SET_TRACK', 'Shell', 0, 0)], { oneShot: true })],
      groups: [{ name: 'Set Music and Sound', active: true, subroutine: false, scripts: [
        script('Skirmish opened', [[call('FLAG', 'ShellSkirmishOpened', 1)], [call('FLAG', 'ShellSkirmishEnteredFromGame', 1)]],
          [call('MUSIC_SET_VOLUME', 90), call('SOUND_SET_VOLUME', 5), call('CALL_SUBROUTINE', 'Loud'), call('MUSIC_SET_TRACK', 'Game_USA_10', 1, 1)]),
        script('Chatter', [[call('CONDITION_TRUE')]], [call('ENABLE_SCRIPT', 'Battle Chatter 1')]),
        script('Odd', [[call('NAMED_INSIDE_AREA', 'u', 'a')]], [call('MUSIC_SET_TRACK', 'Shell', 1, 1)]),
      ] }],
    }];
    const p = compileShellProgram(lists, r);
    expect(p.id).toBe('shell');
    expect(p.groups.map((g) => [g.name, g.scripts.map((s) => s.name)])).toEqual([['Loose', ['Unshroud']], ['Set Music and Sound', ['Skirmish opened']]]);
    const s = p.groups[1]!.scripts[0]!;
    expect(s.conditions).toEqual([[{ kind: 'event', name: 'ShellSkirmishOpened' }], [{ kind: 'event', name: 'ShellSkirmishEnteredFromGame' }]]);
    expect(s.actions.map((a) => a.kind)).toEqual(['setVolume', 'setTrack']);
    expect(r.droppedShellActions).toEqual({ DISABLE_BORDER_SHROUD: 1, SOUND_SET_VOLUME: 1, CALL_SUBROUTINE: 1 });
    expect(r.skippedShellScripts).toEqual(['Odd: NAMED_INSIDE_AREA']);
  });

  it('a compiled document passes its own validator', () => {
    const { programs } = compileSkirmishPrograms([list()], report());
    const doc = { schema: 'gen.music/0' as const, tracks: ['Game_CHI_01', 'Game_Silent', 'Game_USA_01'].map((id) => ({ id, file: null, volume: 100, missing: false })), programs, screens: [] };
    const v = validateMusic(doc);
    expect(v.errors).toEqual([]);
    expect(v.ok).toBe(true);
  });
});
