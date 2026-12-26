// The in-game music player: its logic (music/controller.ts), its per-browser, per-game storage (music/prefsStore.ts) and the Zero Hour adapter (audio/zhMusicPlayer.ts).
// The controller tests run against the REAL 2050 player engine (packages/client/src/audio/musicPlayer.ts) with a fake audio backend, spied on so a test can see what the panel asked of it.
import { describe, expect, it } from 'vitest';
import { MusicController } from '../src/music/controller';
import { MusicPanel } from '../src/music/panel';
import { FakeElement, installFakeDom } from './theme2050/fakeDom';
import { MusicPlayerController, parseMusicDoc } from '@threat-command/client/audio/musicPlayer';
import type { MusicBackend, MusicContext, MusicPrefs } from '@threat-command/client/audio/musicPlayer';
import { prefsKey } from '../src/music/prefsStore';
import type { PrefsStorage } from '../src/music/prefsStore';
import { ZhMusicPlayer, titleOfInstallId } from '../src/audio/zhMusicPlayer';
import type { ZhMusicHost } from '../src/audio/zhMusicPlayer';

const t = (id: string, contexts: MusicContext[], defaultOn: boolean, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, file: `audio/music/${id}.ogg`, title: `Title ${id}`, artist: 'An Artist', album: 'An Album', licence: 'CC-BY 4.0', licenceUrl: 'https://example.invalid/l', sourceUrl: 'https://example.invalid/s', durationS: 120, contexts, defaultOn, ...extra,
});
/** Three tracks on by default, one in the match list but off by default, one for the menu only. */
const doc = (tracks: Record<string, unknown>[] = [t('a', ['game'], true), t('b', ['game'], true), t('c', ['game'], true), t('x', ['game'], false), t('menu-only', ['menu'], false)]): unknown => ({
  format: 'gen.music/1', tracks, defaults: { game: tracks.filter((r) => r['defaultOn'] === true).map((r) => r['id']), menu: ['menu-only'], setup: [], score: [] },
});

/** The engine under the panel, with the calls the panel made recorded. */
class SpyPlayer extends MusicPlayerController {
  calls: string[] = [];
  setPrefsCalls: MusicPrefs[] = [];
  vol = 0.5;
  constructor(raw: unknown = doc()) {
    const box: { spy?: SpyPlayer } = {};
    const backend: MusicBackend = { start: () => undefined, position: () => 3, setVolume: (v) => { if (box.spy) box.spy.vol = v; }, volume: () => box.spy?.vol ?? 0.5 };
    super(parseMusicDoc(raw)!, backend, () => 0.1);
    box.spy = this;
    this.enter('game');
  }
  override skip(): void { this.calls.push('skip'); super.skip(); }
  override play(id: string): void { this.calls.push(`play ${id}`); super.play(id); }
  override setPrefs(p: MusicPrefs): void { this.calls.push('setPrefs'); this.setPrefsCalls.push(p); super.setPrefs(p); }
  override reset(): void { this.calls.push('reset'); super.reset(); }
}

class MemoryStorage implements PrefsStorage {
  readonly data = new Map<string, string>();
  getItem(k: string): string | null { return this.data.get(k) ?? null; }
  setItem(k: string, v: string): void { this.data.set(k, v); }
  removeItem(k: string): void { this.data.delete(k); }
}

const make = (player: SpyPlayer, storage: PrefsStorage | null, game: '2050' | 'zh' = '2050'): MusicController => {
  const c = new MusicController({ game: () => game, getPlayer: () => player, storage });
  c.poll();
  return c;
};
const ids = (c: MusicController): string[] => c.rows().map((r) => r.id);
const on = (c: MusicController): string[] => c.rows().filter((r) => r.enabled).map((r) => r.id);

describe('the match playlist', () => {
  it('lists only the match tracks (not the menu\'s), with the ones that are off, and marks the one playing', () => {
    const p = new SpyPlayer();
    const c = make(p, null);
    expect(ids(c)).toEqual(['a', 'b', 'c', 'x']);
    expect(on(c)).toEqual(['a', 'b', 'c']);
    const playing = p.nowPlaying()?.trackId;
    expect(playing).toBeDefined();
    expect(c.rows().filter((r) => r.playing).map((r) => r.id)).toEqual([playing]);
    expect(c.active()).toBe(true);
  });

  it('is not active outside a match, so the menus show nothing', () => {
    const p = new SpyPlayer();
    p.enter('menu');
    expect(make(p, null).active()).toBe(false);
  });

  it('skip calls the player, and the music moves to another track', () => {
    const p = new SpyPlayer();
    const c = make(p, null);
    const before = p.nowPlaying()?.trackId;
    c.skip();
    expect(p.calls).toContain('skip');
    expect(p.nowPlaying()?.trackId).not.toBe(before);
  });

  it('picking a track plays it; a track that is off cannot be picked (turn it on first)', () => {
    const p = new SpyPlayer();
    const c = make(p, new MemoryStorage());
    expect(c.play('c')).toBe(true);
    expect(p.nowPlaying()?.trackId).toBe('c');
    expect(c.play('x')).toBe(false);
    expect(p.calls).not.toContain('play x');
  });

  it('turns a default track off through `disabled` and an off-by-default track on through `enabled`, passing the whole prefs', () => {
    const p = new SpyPlayer();
    const c = make(p, new MemoryStorage());
    c.setEnabled('b', false);
    c.setEnabled('x', true);
    expect(p.prefs()).toEqual({ disabled: ['b'], enabled: ['x'], order: [] });
    expect(on(c)).toEqual(['a', 'c', 'x']);
    c.setEnabled('b', true);
    c.setEnabled('x', false);
    expect(p.prefs()).toEqual({ disabled: [], enabled: [], order: [] });
  });

  it('the last track left on cannot be turned off', () => {
    const p = new SpyPlayer();
    const c = make(p, new MemoryStorage());
    expect(c.setEnabled('a', false)).toBe(true);
    expect(c.setEnabled('b', false)).toBe(true);
    expect(c.setEnabled('c', false)).toBe(false);
    expect(on(c)).toEqual(['c']);
    expect(c.rows().find((r) => r.id === 'c')?.canDisable).toBe(false);
    expect(p.prefs().disabled).toEqual(['a', 'b']);
  });

  it('a row stays where it is when its track is turned off', () => {
    const c = make(new SpyPlayer(), new MemoryStorage());
    c.setEnabled('a', false);
    expect(ids(c)).toEqual(['a', 'b', 'c', 'x']);
  });

  it('reorders by arrows and by drag, which turns shuffle off, and "shuffle" turns it back on keeping what is on', () => {
    const p = new SpyPlayer();
    const c = make(p, new MemoryStorage());
    expect(c.shuffled()).toBe(true);
    c.move('a', 1);
    expect(ids(c)).toEqual(['b', 'a', 'c', 'x']);
    expect(c.shuffled()).toBe(false);
    c.moveTo('c', 0);
    expect(ids(c)).toEqual(['c', 'b', 'a', 'x']);
    expect(p.prefs().order?.slice(0, 4)).toEqual(['c', 'b', 'a', 'x']);
    expect(p.queue()).toEqual(['c', 'b', 'a']);
    c.setEnabled('b', false);
    c.shuffle();
    expect(c.shuffled()).toBe(true);
    expect(on(c)).toEqual(['c', 'a']);
  });
});

describe('the choices are kept per browser and per game', () => {
  it('a track turned off stays off after a reload, and is passed to setPrefs at boot', () => {
    const storage = new MemoryStorage();
    const c1 = make(new SpyPlayer(), storage);
    c1.setEnabled('b', false);
    c1.setEnabled('x', true);
    c1.moveTo('c', 0);

    const second = new SpyPlayer(); // a reload: a new player, a new controller, the same browser storage
    const c2 = make(second, storage);
    expect(second.setPrefsCalls).toHaveLength(1);
    expect(second.setPrefsCalls[0]?.disabled).toEqual(['b']);
    expect(second.setPrefsCalls[0]?.enabled).toEqual(['x']);
    expect(second.setPrefsCalls[0]?.order?.[0]).toBe('c');
    expect(c2.rows().map((r) => `${r.id}:${r.enabled}`)).toEqual(['c:true', 'a:true', 'b:false', 'x:true']);
    expect(second.queue()).toEqual(['c', 'a', 'x']);
  });

  it('boots once its player is there, not before', () => {
    const storage = new MemoryStorage();
    storage.setItem(prefsKey('2050'), JSON.stringify({ order: [], disabled: ['a'], enabled: [] }));
    let player: SpyPlayer | null = null;
    const c = new MusicController({ game: () => '2050', getPlayer: () => player, storage });
    c.poll();
    expect(c.active()).toBe(false);
    player = new SpyPlayer();
    c.poll();
    c.poll();
    expect(player.setPrefsCalls).toHaveLength(1);
    expect(player.setPrefsCalls[0]?.disabled).toEqual(['a']);
  });

  it('Reset to default clears the storage and calls the player\'s reset (shuffle back on)', () => {
    const storage = new MemoryStorage();
    const p = new SpyPlayer();
    const c = make(p, storage);
    c.setEnabled('a', false);
    c.move('b', 1);
    expect(storage.getItem(prefsKey('2050'))).not.toBeNull();
    c.reset();
    expect(storage.getItem(prefsKey('2050'))).toBeNull();
    expect(p.calls).toContain('reset');
    expect(p.prefs()).toEqual({});
    expect(c.shuffled()).toBe(true);
    // and a reload now boots with nothing to apply
    const again = new SpyPlayer();
    make(again, storage);
    expect(again.setPrefsCalls).toHaveLength(0);
  });

  it('keeps the 2050 and Zero Hour choices apart', () => {
    const storage = new MemoryStorage();
    make(new SpyPlayer(), storage, '2050').setEnabled('a', false);
    expect(storage.getItem(prefsKey('zh'))).toBeNull();
    const other = new SpyPlayer();
    make(other, storage, 'zh');
    expect(other.setPrefsCalls).toHaveLength(0);
    expect(prefsKey('2050')).not.toBe(prefsKey('zh'));
  });

  it('drops stored ids the catalogue does not have, and a stored "everything off"', () => {
    const storage = new MemoryStorage();
    storage.setItem(prefsKey('2050'), JSON.stringify({ order: ['gone', 'b'], disabled: ['a', 'b', 'c', 'gone'], enabled: [] }));
    const p = new SpyPlayer();
    make(p, storage);
    expect(p.setPrefsCalls[0]).toEqual({ order: ['b'], disabled: [], enabled: [] });
  });

  it('works without storage and with a storage that throws', () => {
    const thrower: PrefsStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
    for (const s of [null, thrower]) {
      const p = new SpyPlayer();
      const c = make(p, s);
      expect(c.setEnabled('a', false)).toBe(true);
      c.reset();
      expect(p.calls).toContain('reset');
    }
  });

  it('shows each track\'s credit: its own line, else artist and licence, with the links on hover', () => {
    const p = new SpyPlayer(doc([t('a', ['game'], true, { credit: 'Song by X, CC-BY 4.0' }), t('b', ['game'], true, { credit: null })]));
    const c = make(p, null);
    expect(c.rows()[0]?.credit).toBe('Song by X, CC-BY 4.0');
    expect(c.rows()[1]?.credit).toBe('An Artist · An Album · CC-BY 4.0');
    expect(c.rows()[1]?.creditLong).toContain('https://example.invalid/l');
  });

  it('the volume slider reaches the player and reads it back', () => {
    const p = new SpyPlayer();
    const c = make(p, null);
    c.setVolume(0.8);
    expect(c.volume()).toBe(0.8);
  });
});

describe('the Zero Hour adapter', () => {
  const INSTALL = [{ id: 'Game_USA_10', file: 'Data/Audio/Tracks/usa_10.mp3' }, { id: 'Game_USA_02', file: 'Data/Audio/Tracks/usa_02.mp3' }, { id: 'Game_USA_01', file: 'Data/Audio/Tracks/usa_01.mp3' }];
  function host(over: Partial<ZhMusicHost> = {}): ZhMusicHost & { played: string[]; restarts: number; volumes: number[]; match: boolean; current: string | null } {
    const h = {
      played: [] as string[], restarts: 0, volumes: [] as number[], match: true, current: null as string | null,
      programTracks: () => (h.match ? INSTALL : null), inMatch: () => h.match, currentTrack: () => h.current, positionS: () => 7,
      playTrack: (id: string) => { h.played.push(id); h.current = id; }, restartProgram: () => { h.restarts++; }, setVolume: (v: number) => { h.volumes.push(v); }, volume: () => 0.55,
      ...over,
    };
    return h;
  }

  it('lists only the install\'s tracks, named from the install, and none of the 2050 music', () => {
    const z = new ZhMusicPlayer(host());
    expect(z.tracks().map((t) => t.id)).toEqual(['Game_USA_01', 'Game_USA_02', 'Game_USA_10']);
    expect(z.tracks().map((t) => t.title)).toEqual(['USA 01', 'USA 02', 'USA 10']);
    expect(z.tracks().every((t) => t.contexts.length === 1 && t.contexts[0] === 'game')).toBe(true);
    expect(z.tracks().some((t) => /2050|u2050|music\.json/i.test(t.file + t.id))).toBe(false);
    expect(titleOfInstallId('Game_GLA_11')).toBe('GLA 11');
  });

  it('is in a match only while a match program runs', () => {
    const h = host();
    const z = new ZhMusicPlayer(h);
    expect(z.context()).toBe('game');
    h.match = false;
    expect(z.context()).toBeNull();
    expect(z.tracks()).toEqual([]);
  });

  it('leaves the install\'s own program in charge until the player chooses', () => {
    const z = new ZhMusicPlayer(host());
    expect(z.allowProgramTrack('Game_USA_01')).toBe(true);
    z.setPrefs({ disabled: ['Game_USA_02'] });
    expect(z.allowProgramTrack('Game_USA_01')).toBe(false);
    z.reset();
    expect(z.allowProgramTrack('Game_USA_01')).toBe(true);
  });

  it('skip plays the next track that is on, wrapping, and takes the channel over', () => {
    const h = host();
    h.current = 'Game_USA_01';
    const z = new ZhMusicPlayer(h);
    z.setPrefs({ disabled: ['Game_USA_02'] });
    z.skip();
    expect(h.played).toEqual(['Game_USA_10']);
    z.skip();
    expect(h.played).toEqual(['Game_USA_10', 'Game_USA_01']);
    expect(z.allowProgramTrack('x')).toBe(false);
  });

  it('turning the playing track off moves on to the next; a finished track is followed by the next in the player\'s order', () => {
    const h = host();
    h.current = 'Game_USA_01';
    const z = new ZhMusicPlayer(h);
    z.setPrefs({ order: ['Game_USA_10', 'Game_USA_01', 'Game_USA_02'], disabled: ['Game_USA_01'] });
    expect(h.played).toEqual(['Game_USA_02']);
    z.trackFinished('Game_USA_02');
    expect(h.played).toEqual(['Game_USA_02', 'Game_USA_10']);
    z.trackFinished('Credits'); // not on the playlist: ignored
    expect(h.played).toHaveLength(2);
  });

  it('a pick plays that track; a track that is off, or not in the install, is refused', () => {
    const h = host();
    h.current = 'Game_USA_01';
    const z = new ZhMusicPlayer(h);
    z.setPrefs({ disabled: ['Game_USA_02'] });
    z.play('Game_USA_02');
    z.play('Game_USA_GLA_99');
    expect(h.played).toEqual([]);
    z.play('Game_USA_10');
    expect(h.played).toEqual(['Game_USA_10']);
  });

  it('reset gives the channel back to the program and starts it again', () => {
    const h = host();
    const z = new ZhMusicPlayer(h);
    z.skip();
    z.reset();
    expect(h.restarts).toBe(1);
    expect(z.prefs()).toEqual({ order: [], disabled: [] });
  });

  it('with the playlist in charge, the match opens on the first track that is on; a run of failures stops', () => {
    const h = host();
    const z = new ZhMusicPlayer(h);
    z.setPrefs({ disabled: ['Game_USA_01'] }); // nothing playing yet: the stored choices have come in after the match began
    expect(h.played).toEqual(['Game_USA_02']);
    h.current = null;
    z.matchStarted();
    expect(h.played).toEqual(['Game_USA_02', 'Game_USA_02']);
    for (let i = 0; i < 20; i++) z.trackFinished(h.current as string, true);
    expect(h.played.length).toBeLessThanOrEqual(8);
  });

  it('stored choices that arrive while the install\'s own program is playing do not cut it off unless its track is off', () => {
    const h = host();
    h.current = 'Game_USA_02';
    const z = new ZhMusicPlayer(h);
    z.setPrefs({ order: ['Game_USA_10'], disabled: ['Game_USA_01'] });
    expect(h.played).toEqual([]);
  });

  it('the volume goes to the audio player\'s music volume', () => {
    const h = host();
    new ZhMusicPlayer(h).setVolume(0.3);
    expect(h.volumes).toEqual([0.3]);
  });

  it('works through the panel\'s controller: the last track cannot be turned off, the picks reach the channel', () => {
    const h = host();
    h.current = 'Game_USA_01';
    const z = new ZhMusicPlayer(h);
    const c = new MusicController({ game: () => 'zh', getPlayer: () => z, storage: new MemoryStorage() });
    c.poll();
    expect(c.rows().map((r) => r.title)).toEqual(['USA 01', 'USA 02', 'USA 10']);
    c.setEnabled('Game_USA_01', false);
    c.setEnabled('Game_USA_02', false);
    expect(c.setEnabled('Game_USA_10', false)).toBe(false);
    expect(h.played).toEqual(['Game_USA_02', 'Game_USA_10']); // each track turned off while it played handed over to the next one on
    expect(c.play('Game_USA_10')).toBe(true);
    expect(h.played).toEqual(['Game_USA_02', 'Game_USA_10', 'Game_USA_10']);
  });
});

describe('the bar at the top right holds the two buttons and no ticker', () => {
  it('has only the music button and the skip button, named for screen readers, with no track name or progress; the playlist still names the tracks', () => {
    const dom = installFakeDom();
    const fakeDoc = (globalThis as unknown as { document: Record<string, unknown> }).document;
    fakeDoc['addEventListener'] = () => {};
    fakeDoc['removeEventListener'] = () => {};
    try {
      const c = make(new SpyPlayer(), null);
      const panel = new MusicPanel(dom.body as unknown as HTMLElement, c);
      const root = panel.root as unknown as FakeElement;
      panel.frame(true);
      expect(root.hidden).toBe(false); // shown in a match, so the checks below look at a live bar
      const bar = root.all('mp-bar')[0]!;
      expect(bar.children.map((b) => b.attrs.get('data-act'))).toEqual(['music-toggle', 'music-skip']);
      expect(bar.children.map((b) => b.attrs.get('aria-label'))).toEqual(['Music playlist', 'Skip track']);
      expect(bar.children.map((b) => b.attrs.get('title'))).toEqual(['Music: choose the tracks, their order and the volume', 'Skip to the next track']);
      expect(bar.textContent).toBe(''); // icons only: no track name, no artist
      expect(root.querySelectorAll('[data-act="music-now"]')).toHaveLength(0);
      // the names are kept in the playlist that the music button opens
      root.querySelector('[data-act="music-toggle"]')!.fire('click');
      panel.frame(true);
      expect(root.all('mp-list')[0]!.textContent).toContain('Title a');
    } finally { dom.restore(); }
  });
});
