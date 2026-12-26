import { describe, expect, it } from 'vitest';
import { blendDue, blendGains, blendProgress } from '../../src/audio/crossfade';
import { MusicPlayerController, parseMusicDoc } from '../../src/audio/musicPlayer';
import type { MusicBackend, MusicTrack } from '../../src/audio/musicPlayer';

describe('blendGains', () => {
  it('goes from all-old to all-new', () => {
    expect(blendGains(0)).toEqual({ out: 1, in: expect.closeTo(0, 9) });
    expect(blendGains(1)).toEqual({ out: expect.closeTo(0, 9), in: 1 });
  });
  it('holds equal power throughout (a linear ramp would dip to 0.5 at the middle)', () => {
    for (const p of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      const g = blendGains(p);
      expect(g.in ** 2 + g.out ** 2).toBeCloseTo(1, 9);
    }
    expect(blendGains(0.5).in).toBeCloseTo(0.7071, 4);
    expect(blendGains(0.5).out).toBeCloseTo(0.7071, 4);
  });
  it('clamps', () => {
    expect(blendGains(-3).in).toBeCloseTo(0, 9);
    expect(blendGains(7).out).toBeCloseTo(0, 9);
  });
});

describe('blendProgress', () => {
  it('is elapsed over length, clamped, and complete at once for a blend of no length', () => {
    expect(blendProgress(500, 2000)).toBe(0.25);
    expect(blendProgress(-5, 2000)).toBe(0);
    expect(blendProgress(9000, 2000)).toBe(1);
    expect(blendProgress(0, 0)).toBe(1);
  });
});

describe('blendDue', () => {
  it('is due once the time left is within the blend', () => {
    expect(blendDue(97.9, 100, null, 2000)).toBe(false);
    expect(blendDue(98, 100, null, 2000)).toBe(true);
    expect(blendDue(99.5, 100, null, 2000)).toBe(true);
  });
  it('uses the catalogue length while the element does not know its own', () => {
    expect(blendDue(98.5, Infinity, 100, 2000)).toBe(true);
    expect(blendDue(50, NaN, 100, 2000)).toBe(false);
  });
  it('never fires without a length, with no blend, or for a track no longer than the blend', () => {
    expect(blendDue(5, Infinity, null, 2000)).toBe(false);
    expect(blendDue(99, 100, null, 0)).toBe(false);
    expect(blendDue(1.5, 2, null, 2000)).toBe(false);
  });
});

describe('opening a match', () => {
  const t = (id: string) => ({ id, file: `${id}.ogg`, title: id, artist: 'A', licence: 'CC0 1.0', durationS: 100, contexts: ['game'], defaultOn: true });
  const doc = () => parseMusicDoc({ format: 'gen.music/1', tracks: [t('a'), t('b'), t('c')], defaults: { menu: [], setup: [], game: ['a', 'b', 'c'], score: [] } })!;
  const run = (rand: () => number, matches: number): string[][] => {
    const started: string[] = [];
    const b: MusicBackend = { start: (tr: MusicTrack) => { started.push(tr.id); }, position: () => 0, setVolume: () => undefined, volume: () => 0.5 };
    const c = new MusicPlayerController(doc(), b, rand);
    const games: string[][] = [];
    for (let m = 0; m < matches; m++) {
      started.length = 0;
      c.enter('game');
      c.skip(); c.skip(); c.skip();
      games.push([...started]);
      c.enter('score');
    }
    return games;
  };
  it('does not open with the track the previous match ended on, even with a fixed random source', () => {
    const games = run(() => 0, 6);
    for (let i = 1; i < games.length; i++) expect(games[i]![0]).not.toBe(games[i - 1]!.at(-1));
  });
  it('plays a different order in a different match when the random source differs', () => {
    let n = 1;
    const rand = () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
    const games = run(rand, 8);
    expect(new Set(games.map((g) => g.join())).size).toBeGreaterThan(1);
    for (const g of games) for (let i = 1; i < g.length; i++) expect(g[i]).not.toBe(g[i - 1]);
  });
});
