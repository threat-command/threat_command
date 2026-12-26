import { describe, expect, it } from 'vitest';
import { PreviewCache } from '../../src/ui/previewCache';

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** A cache over a build that fails `failFirst` times, with the retry timers held for the test to fire. */
function rig(failFirst: number) {
  let calls = 0;
  const timers: { fn: () => void; ms: number }[] = [];
  const changed: string[] = [];
  const reports: [string, string, number][] = [];
  const cache = new PreviewCache<string>(
    (id) => { calls++; return calls <= failFirst ? Promise.reject(new Error(`read failed ${calls}`)) : Promise.resolve(`img:${id}`); },
    { changed: (id) => changed.push(id), report: (id, e, t) => reports.push([id, e, t]), later: (fn, ms) => timers.push({ fn, ms }) },
  );
  return { cache, timers, changed, reports, calls: () => calls };
}

describe('map preview cache', () => {
  it('builds a preview once and keeps it', async () => {
    const r = rig(0);
    expect(r.cache.get('a').kind).toBe('loading');
    expect(r.cache.get('a').kind).toBe('loading');
    await flush();
    expect(r.cache.get('a')).toEqual({ kind: 'ready', value: 'img:a' });
    expect(r.calls()).toBe(1);
    expect(r.changed).toEqual(['a']);
  });

  it('a failed build is retried after a pause, not kept blank for the session', async () => {
    const r = rig(1);
    r.cache.get('a');
    await flush();
    expect(r.reports).toEqual([['a', 'read failed 1', 1]]);
    // during the pause, drawing again does not hammer the build
    expect(r.cache.get('a').kind).toBe('loading');
    expect(r.calls()).toBe(1);
    expect(r.timers.map((t) => t.ms)).toEqual([1500]);
    r.timers[0]!.fn();
    expect(r.changed).toEqual(['a', 'a']); // the failure, then the retry being due
    r.cache.get('a');
    await flush();
    expect(r.calls()).toBe(2);
    expect(r.cache.get('a')).toEqual({ kind: 'ready', value: 'img:a' });
  });

  it('gives up after three failed builds and says why', async () => {
    const r = rig(99);
    for (let i = 0; i < 3; i++) {
      r.cache.get('a');
      await flush();
      r.timers.shift()?.fn();
    }
    expect(r.calls()).toBe(3);
    expect(r.cache.get('a')).toEqual({ kind: 'failed', error: 'read failed 3' });
    expect(r.calls()).toBe(3);
    expect(r.reports.map((x) => x[2])).toEqual([1, 2, 3]);
  });

  it('a build that throws synchronously counts as a failure', async () => {
    const cache = new PreviewCache<string>(() => { throw new Error('boom'); }, { changed: () => undefined, later: () => undefined });
    cache.get('a');
    await flush();
    expect(cache.get('a').kind).toBe('loading'); // waiting out its pause
  });
});
