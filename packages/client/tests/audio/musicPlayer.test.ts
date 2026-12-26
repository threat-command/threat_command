// The in-match music player's engine (src/audio/musicPlayer.ts): the gen.music/1 reader, the preferences' effect on the game list, and the queue that skip/play/prefs drive.
import { describe, expect, it } from 'vitest';
import { effectiveList, MusicPlayerController, parseMusicDoc } from '../../src/audio/musicPlayer';
import type { MusicBackend, MusicChange, MusicTrack } from '../../src/audio/musicPlayer';

const track = (id: string, contexts: string[], defaultOn: boolean, extra: Record<string, unknown> = {}) =>
  ({ id, file: `audio/music/${id}.ogg`, title: id.toUpperCase(), artist: 'A', licence: 'CC0 1.0', durationS: 100, contexts, defaultOn, ...extra });
const RAW = {
  format: 'gen.music/1',
  tracks: [
    track('menu1', ['menu', 'game'], false),
    track('g1', ['game'], true), track('g2', ['game'], true), track('g3', ['game'], true),
    track('off1', ['game'], false), track('off2', ['game'], false),
  ],
  defaults: { menu: ['menu1'], setup: [], game: ['g1', 'g2', 'g3'], score: [] },
};
const doc = () => parseMusicDoc(structuredClone(RAW))!;

class FakeBackend implements MusicBackend {
  started: { id: string; crossfade: boolean }[] = [];
  vol = 0.5;
  pos: number | null = 12;
  start(t: MusicTrack, crossfade: boolean): void { this.started.push({ id: t.id, crossfade }); }
  position(): number | null { return this.pos; }
  setVolume(v: number): void { this.vol = v; }
  volume(): number { return this.vol; }
}
const make = (rand: () => number = () => 0): { c: MusicPlayerController; b: FakeBackend; seen: MusicChange[] } => {
  const b = new FakeBackend();
  const c = new MusicPlayerController(doc(), b, rand);
  const seen: MusicChange[] = [];
  c.onChange((w) => seen.push(w));
  return { c, b, seen };
};

describe('parseMusicDoc', () => {
  it('reads a gen.music/1 document', () => {
    const d = doc();
    expect(d.tracks.map((t) => t.id)).toEqual(['menu1', 'g1', 'g2', 'g3', 'off1', 'off2']);
    expect(d.defaults.game).toEqual(['g1', 'g2', 'g3']);
    expect(d.warnings).toEqual([]);
  });

  it('drops a bad track and a default that names nothing, keeps the rest, and says so', () => {
    const raw = structuredClone(RAW) as Record<string, unknown>;
    (raw['tracks'] as unknown[]).push({ id: 'broken' }, track('g1', ['game'], true), track('nodur', ['game'], true, { durationS: 'x' }), 'junk', null);
    (raw['defaults'] as Record<string, string[]>)['game'] = ['g1', 'ghost', 'broken'];
    const d = parseMusicDoc(raw)!;
    expect(d.tracks.map((t) => t.id)).toEqual(['menu1', 'g1', 'g2', 'g3', 'off1', 'off2']);
    expect(d.defaults.game).toEqual(['g1']);
    expect(d.warnings).toHaveLength(7); // broken, a second g1, nodur, 'junk', null, and the defaults ghost and broken
  });

  it('returns null for a document that is not gen.music/1 or has no usable track', () => {
    expect(parseMusicDoc(null)).toBeNull();
    expect(parseMusicDoc('x')).toBeNull();
    expect(parseMusicDoc({ format: 'gen.music/2', tracks: RAW.tracks })).toBeNull();
    expect(parseMusicDoc({ format: 'gen.music/1', tracks: [{ id: 'x' }] })).toBeNull();
    expect(parseMusicDoc({ format: 'gen.music/1' })).toBeNull();
  });
});

describe('effectiveList (the game context)', () => {
  const d = doc();
  it('is the default-on tracks in the default order', () => expect(effectiveList(d, 'game', {})).toEqual(['g1', 'g2', 'g3']));
  it('drops a disabled track', () => expect(effectiveList(d, 'game', { disabled: ['g2'] })).toEqual(['g1', 'g3']));
  it('adds a default-off track that was enabled, after the defaults', () => expect(effectiveList(d, 'game', { enabled: ['off1', 'menu1'] })).toEqual(['g1', 'g2', 'g3', 'menu1', 'off1']));
  it('orders by prefs.order, the tracks it does not name following in default order', () => {
    expect(effectiveList(d, 'game', { order: ['g3', 'g1'] })).toEqual(['g3', 'g1', 'g2']);
    expect(effectiveList(d, 'game', { order: ['off1', 'g3'], enabled: ['off1'] })).toEqual(['off1', 'g3', 'g1', 'g2']);
  });
  it('ignores an order entry that is off or unknown', () => expect(effectiveList(d, 'game', { order: ['off2', 'nope', 'g2'] })).toEqual(['g2', 'g1', 'g3']));
  it('falls back to the defaults when the prefs leave nothing, never silence', () => {
    expect(effectiveList(d, 'game', { disabled: ['g1', 'g2', 'g3'] })).toEqual(['g1', 'g2', 'g3']);
  });
  it('gives the other contexts their default list and ignores prefs there', () => {
    expect(effectiveList(d, 'menu', { disabled: ['menu1'], enabled: ['g1'] })).toEqual(['menu1']);
    expect(effectiveList(d, 'score', {})).toEqual([]);
  });
});

describe('MusicPlayerController', () => {
  it('entering game starts the first track of the shuffled list, and no track plays twice running', () => {
    let n = 0;
    const { c, b } = make(() => ((n = (n * 7 + 3) % 10) / 10));
    expect(c.enter('game')).toBe(true);
    for (let i = 0; i < 40; i++) c.skip();
    expect(b.started).toHaveLength(41);
    for (let i = 1; i < b.started.length; i++) expect(b.started[i]!.id).not.toBe(b.started[i - 1]!.id);
    expect(new Set(b.started.map((s) => s.id))).toEqual(new Set(['g1', 'g2', 'g3']));
  });

  it('plays in the queue order, from the top again after the last, when prefs.order is set', () => {
    const { c, b } = make();
    c.setPrefs({ order: ['g3', 'g1', 'g2'] });
    c.enter('game');
    c.skip(); c.skip(); c.skip(); c.skip();
    expect(b.started.map((s) => s.id)).toEqual(['g3', 'g1', 'g2', 'g3', 'g1']);
    expect(c.shuffled()).toBe(false);
    expect(c.queue()).toEqual(['g3', 'g1', 'g2']);
  });

  it('skip and play crossfade; the first track of a screen does not ask for one', () => {
    const { c, b } = make();
    c.enter('game');
    c.skip();
    c.play('off2');
    expect(b.started.map((s) => s.crossfade)).toEqual([false, true, true]);
    expect(c.nowPlaying()).toEqual({ trackId: 'off2', positionS: 12, durationS: 100 });
  });

  it('play() jumps to a track outside the list, and the list resumes after it (ordered: from the top)', () => {
    const { c, b } = make();
    c.setPrefs({ order: ['g2', 'g3'] });
    c.enter('game');
    c.play('off1');
    expect(c.queue()).not.toContain('off1');
    c.trackEnded('off1');
    expect(b.started.map((s) => s.id)).toEqual(['g2', 'off1', 'g2']);
  });

  it('play() of an unknown track, and skip/play outside the game context, do nothing', () => {
    const { c, b } = make();
    c.enter('game');
    c.play('nope');
    expect(b.started).toHaveLength(1);
    c.enter('menu', 'menu1');
    c.skip(); c.play('g1');
    expect(b.started).toHaveLength(1);
    expect(c.context()).toBe('menu');
    expect(c.queue()).toEqual(['menu1']);
    expect(c.nowPlaying()?.trackId).toBe('menu1');
  });

  it('disabling the playing track moves on; disabling another keeps it playing; enabling adds to the queue', () => {
    const { c, b } = make();
    c.setPrefs({ order: ['g1', 'g2', 'g3'] });
    c.enter('game');
    c.setPrefs({ order: ['g1', 'g2', 'g3'], disabled: ['g3'] });
    expect(b.started).toHaveLength(1);
    expect(c.queue()).toEqual(['g1', 'g2']);
    c.setPrefs({ order: ['g1', 'g2', 'g3'], disabled: ['g1'], enabled: ['off1'] });
    expect(c.queue()).toEqual(['g2', 'g3', 'off1']);
    expect(b.started.map((s) => s.id)).toEqual(['g1', 'g2']);
    expect(b.started[1]!.crossfade).toBe(true);
  });

  it('setPrefs copies its input and prefs() returns a copy; reset() is no prefs and restores the defaults', () => {
    const { c } = make();
    const p = { disabled: ['g1'], enabled: ['off1'], order: ['off1'] };
    c.setPrefs(p);
    p.disabled.push('g2');
    const got = c.prefs();
    got.disabled!.push('g3');
    expect(c.prefs()).toEqual({ disabled: ['g1'], enabled: ['off1'], order: ['off1'] });
    c.enter('game');
    expect(c.queue()).toEqual(['off1', 'g2', 'g3']);
    c.reset();
    expect(c.prefs()).toEqual({});
    expect(c.queue()).toEqual(['g1', 'g2', 'g3']);
  });

  it('an empty list after prefs plays the defaults', () => {
    const { c } = make();
    c.setPrefs({ disabled: ['g1', 'g2', 'g3'] });
    expect(c.enter('game')).toBe(true);
    expect(c.queue()).toEqual(['g1', 'g2', 'g3']);
  });

  it('onChange reports track, prefs, context and volume, and stops after the unsubscribe', () => {
    const { c, seen } = make();
    c.enter('game');
    c.skip();
    c.setPrefs({ disabled: ['g1'] });
    c.volumeChanged();
    expect(seen).toEqual(['context', 'track', 'track', 'prefs', 'volume']);
    const more: MusicChange[] = [];
    const off = c.onChange((w) => more.push(w));
    c.skip();
    off();
    c.skip();
    expect(more).toEqual(['track']);
  });

  it('a listener that throws does not stop the music or the other listeners', () => {
    const { c, b } = make();
    c.onChange(() => { throw new Error('ui bug'); });
    const seen: MusicChange[] = [];
    c.onChange((w) => seen.push(w));
    c.enter('game');
    c.skip();
    expect(b.started).toHaveLength(2);
    expect(seen).toContain('track');
  });

  it('a track that ends moves on; one that fails is skipped, and a list where every track fails stops', () => {
    const { c, b } = make();
    c.setPrefs({ order: ['g1', 'g2', 'g3'] });
    c.enter('game');
    c.trackEnded('g1');
    expect(b.started.map((s) => s.id)).toEqual(['g1', 'g2']);
    c.trackEnded('g1'); // not the playing track: ignored
    expect(b.started).toHaveLength(2);
    expect(c.trackFailed('g2')).toBe(true);
    expect(c.trackFailed('g3')).toBe(true);
    expect(c.trackFailed('g1')).toBe(false); // three failures in a row for a list of three
    expect(b.started).toHaveLength(4);
    expect(c.nowPlaying()).toBeNull();
  });

  it('volume goes to the backend, clamped', () => {
    const { c, b } = make();
    c.setVolume(2);
    expect(b.vol).toBe(1);
    c.setVolume(-1);
    expect(c.volume()).toBe(0);
  });

  it('tracks() hands out copies', () => {
    const { c } = make();
    c.tracks()[0]!.contexts.push('score');
    expect(c.tracks()[0]!.contexts).toEqual(['menu', 'game']);
  });
});
