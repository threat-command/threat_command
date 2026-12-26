// The music against solar.io's install (Look milestone WP-C): the 80 skirmish music scripts compile with no unknown kinds, Music.ini's tracks resolve to the install's MP3 files (the ones it lacks are
// listed), the shell program, the load and score screen tracks, and a served file is the MP3 as it is. Local only (reads the install READ ONLY).
import { validateMusic } from '@threat-command/packs';
import type { MusicV0 } from '@threat-command/packs';
import { expect, it } from 'vitest';
import { fsDirectory } from '../../src/node';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { buildMusicDoc, readMusicFile } from '../../src/skin/audio/music';
import { ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

describeReal('real data: music', () => {
  it('compiles the 80 skirmish music scripts (9 kinds, 0 unknown), five programs, the shell, and resolves Music.ini against the install', async () => {
    const zh = fsDirectory(ZH!);
    const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    const b = await buildMusicDoc({ data, session: null, text: null });
    const doc: MusicV0 = b.doc;
    expect(validateMusic(doc).ok).toBe(true);

    // scripts: 80 in the groups, every one of the nine kinds (CONDITION_TRUE only in the four loose scripts), nothing else
    expect(b.skirmishScripts).toBe(80);
    const skirmishKinds = ['COUNTER', 'TIMER_EXPIRED', 'SET_COUNTER', 'MUSIC_SET_TRACK', 'SET_MILLISECOND_TIMER', 'MUSIC_TRACK_HAS_COMPLETED', 'PLAYER_HAS_OBJECT_COMPARISON', 'PLAYER_LOST_OBJECT_TYPE', 'SKIRMISH_PLAYER_FACTION'];
    for (const k of skirmishKinds) expect(b.report.kinds[k], k).toBeGreaterThan(0);
    expect(doc.programs.map((p) => p.id)).toEqual(['shell', 'skirmish.china', 'skirmish.gla', 'skirmish.observer', 'skirmish.usa']);
    const groupsOf = (id: string): string[] => doc.programs.find((p) => p.id === id)!.groups.map((g) => `${g.name}(${g.scripts.length})`);
    expect(groupsOf('skirmish.usa')).toEqual(['Setup(2)', 'USA Music(23)', 'USA Music Events(4)']);
    expect(groupsOf('skirmish.china')).toEqual(['Setup(2)', 'China Music(21)', 'China Music Events(4)']);
    expect(groupsOf('skirmish.gla')).toEqual(['Setup(2)', 'GLA Music(23)', 'GLA Music Events(4)']);
    expect(groupsOf('skirmish.observer')).toEqual(['Setup(1)', 'Observer Music(1)', 'USA Music(23)', 'USA Music Events(4)']);
    // the timer action of the first USA track: 210 seconds (the plan's open question 3: SET_MILLISECOND_TIMER takes seconds)
    const play1 = doc.programs.find((p) => p.id === 'skirmish.usa')!.groups[1]!.scripts.find((s) => s.name === 'USA Play Music Track 1')!;
    expect(play1.actions).toContainEqual({ kind: 'setTimer', timer: 'USA Music Track 2 Start', milliseconds: 210000 });
    expect(play1.actions[0]).toEqual({ kind: 'setTrack', track: 'Game_USA_01', fadeOut: true, fadeIn: true });

    // the shell reacts to the skirmish hooks and starts the shell track
    const shell = doc.programs.find((p) => p.id === 'shell')!;
    const events = new Set(shell.groups.flatMap((g) => g.scripts.flatMap((s) => s.conditions.flat().filter((c) => c.kind === 'event').map((c) => (c as { name: string }).name))));
    expect(events.has('ShellSkirmishOpened')).toBe(true);
    expect(events.has('ShellOptionsOpened')).toBe(true);
    expect(shell.groups.flatMap((g) => g.scripts).some((s) => s.actions.some((a) => a.kind === 'setTrack' && a.track === 'Shell'))).toBe(true);

    // tracks: Music.ini's 68 tracks (DefaultMusicTrack is the template, not counted); every file of the install resolves, the ones it lacks are listed
    expect(doc.tracks).toHaveLength(68);
    const files = new Set(doc.tracks.filter((t) => t.file !== null).map((t) => t.file!.toLowerCase()));
    const missing = doc.tracks.filter((t) => t.missing).map((t) => `${t.id}: ${t.file}`);
    expect(missing).toEqual(['Cin_USA_05_Test: Data/Audio/Tracks/USA05Test.mp3']);
    expect(files.size - missing.length).toBe(55);
    expect(b.unresolvedTracks).toEqual([]);
    for (const t of doc.tracks) if (t.file !== null && !t.missing) expect(data.vfs.get(`data/audio/tracks/${t.file.split('/').pop()!.toLowerCase()}`), t.id).toBeDefined();

    // the load and score music of the three sides
    expect(doc.screens.find((s) => s.side === 'America')).toEqual({ side: 'America', loadTrack: 'Load_USA', scoreTrack: 'Score_USA' });
    expect(doc.screens.find((s) => s.side === 'GLA')).toEqual({ side: 'GLA', loadTrack: 'Load_GLA', scoreTrack: 'Score_GLA' });
    expect(doc.screens.find((s) => s.side === 'China')).toMatchObject({ loadTrack: 'Load_China' });
    await zh.close();
  }, 120_000);

  it('serves a track as the MP3 the install has, byte for byte, and nothing for a name it lacks or an escape', async () => {
    const zh = fsDirectory(ZH!);
    const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    const ctx = { data, session: null, text: null };
    const bytes = (await readMusicFile(ctx, 'audio/music/usa_01.mp3'))!;
    expect(bytes).not.toBeNull();
    const raw = await data.vfs.read('data/audio/tracks/usa_01.mp3');
    expect(bytes).toEqual(raw);
    // an MP3 frame header (sync) or an ID3 tag starts it
    expect((bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0) || String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!) === 'ID3').toBe(true);
    expect(await readMusicFile(ctx, 'audio/music/nothere.mp3')).toBeNull();
    expect(await readMusicFile(ctx, 'audio/music/../../x.mp3')).toBeNull();
    await zh.close();
  });
});
