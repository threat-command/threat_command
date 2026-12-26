// The order a screen's several music files play in (src/audio/playlist.ts): a shuffled round of every track, then another, never the same track twice in a row.
import { describe, expect, it } from 'vitest';
import { Playlist } from '../../src/audio/playlist';

/** A small deterministic generator (mulberry32), so a failing shuffle can be replayed. */
const seeded = (seed: number): (() => number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe('Playlist', () => {
  it('plays every track once per round, in an order that changes between rounds', () => {
    const p = new Playlist(6, seeded(7));
    const rounds = Array.from({ length: 20 }, () => Array.from({ length: 6 }, () => p.next()));
    for (const r of rounds) expect([...r].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(new Set(rounds.map((r) => r.join())).size).toBeGreaterThan(10); // shuffled, not the same round again
    expect(rounds.flat().some((n, i) => n !== i % 6)).toBe(true);
  });

  it('never plays a track twice running, including across the join of two rounds, whatever the shuffle gives', () => {
    for (let seed = 1; seed <= 200; seed++) {
      for (const count of [2, 3, 6]) {
        const p = new Playlist(count, seeded(seed));
        const seq = Array.from({ length: count * 6 }, () => p.next());
        for (let i = 1; i < seq.length; i++) expect(seq[i], `seed ${seed}, ${count} tracks, step ${i}`).not.toBe(seq[i - 1]);
      }
    }
  });

  it('a round that would open with the track that closed the last is repaired, even with a generator stuck at zero', () => {
    const p = new Playlist(3, () => 0);
    const seq = Array.from({ length: 12 }, () => p.next());
    for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
    expect(new Set(seq).size).toBe(3);
  });

  it('one track repeats (it is all there is); none is refused', () => {
    const p = new Playlist(1);
    expect([p.next(), p.next(), p.next()]).toEqual([0, 0, 0]);
    expect(() => new Playlist(0)).toThrow(/at least one track/);
  });
});
