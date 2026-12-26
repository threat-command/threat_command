// The speed test link's pure part (src/speedtest/plan.ts): the address it starts, the sums, and the results text.
import { describe, expect, it } from 'vitest';
import { resultsText, speedTestRequested, speedTestSearch, timing } from '../src/speedtest/plan';
import type { SpeedTestResults } from '../src/speedtest/plan';
import { QUIET_MS, STALL_MS, waitForArt } from '../src/speedtest/art';
import type { PendingArt } from '@threat-command/client/content/download';
import { routeOf } from '../src/frontDoor/route';

describe('the speed test link', () => {
  it('is asked for only by ?speedtest', () => {
    expect(speedTestRequested('?speedtest')).toBe(true);
    for (const s of ['', '?game=2050', '?bench=look', '?game=2050&mapseed=7']) expect(speedTestRequested(s), s).toBe(false);
  });

  it('becomes the fixed 2050 match at full quality, whatever else the link carried', () => {
    const search = speedTestSearch('?speedtest&quality=few%20particles&mapseed=99');
    expect(search).toBe('?game=2050&mapseed=7&mapsize=M&autopilot=hard&quality=full&aq=0&res=1920x1080&speedtest=1');
    expect(routeOf(search)).toMatchObject({ kind: 'game', game: '2050' });
    expect(speedTestSearch(search)).toBe(search);
    expect(speedTestSearch('?speedtest=check')).toContain('speedtest=check');
  });

  it('draws at the screen size only when the link asks for it', () => {
    const search = speedTestSearch('?speedtest&res=native', () => '3456x2160');
    expect(search).toContain('res=3456x2160');
    expect(speedTestSearch(search)).toBe(search);
    expect(speedTestSearch('?speedtest', () => '3456x2160')).toContain('res=1920x1080');
  });

  it('turns frame intervals into the figures shown', () => {
    expect(timing([10, 20, 30, 40])).toEqual({ frames: 4, meanMs: 25, medianMs: 30, p95Ms: 40, fps: 40 });
    expect(timing([])).toEqual({ frames: 0, meanMs: 0, medianMs: 0, p95Ms: 0, fps: 0 });
  });

  it('writes every case, the machine and the quality into the text', () => {
    const t = { frames: 100, meanMs: 37, medianMs: 36, p95Ms: 45, fps: 27 };
    const r: SpeedTestResults = {
      agentCheck: false, build: 'abc', gpu: 'Test GPU', browser: 'Google Chrome 1.2.3', os: 'Windows 19.0.0',
      window: { width: 1536, height: 864 }, screen: { width: 1536, height: 864 }, devicePixelRatio: 1.25, fullScreen: true, refreshHz: 60,
      render: { width: 1920, height: 1080 }, quality: { name: 'full', renderScale: 1, samples: 1, shadows: true, contactShading: true },
      cases: [{ label: 'Late match, running', fromTick: 18000, toTick: 18600, uncapped: t, onScreen: { ...t, meanMs: 50, fps: 20 }, cpuMs: 30, drawCalls: 700 }],
      warnings: ['the graphics context was lost during the test'],
    };
    const text = resultsText(r);
    expect(text).toContain('GPU: Test GPU');
    expect(text).toContain('device pixel ratio 1.25');
    expect(text).toContain('3D view drawn at 1920x1080. Quality "full": render scale 1, MSAA 1x, shadows on, contact shading on');
    expect(text).toContain('Late match, running (tick 18000-18600): uncapped 37 ms = 27 fps (median 36, 95% 45); on screen 50 ms = 20 fps; CPU 30 ms; 700 draw calls');
    expect(text).toContain('Warning: the graphics context was lost during the test');
  });
});

describe('the speed test and the art download', () => {
  const on = (done: number): PendingArt => ({ bytesDone: done, bytesTotal: 530e6 });
  // each nap moves the clock and the download on by one step; the last state stays
  const play = async (states: readonly (PendingArt | null)[]): Promise<{ ok: boolean; said: string[]; ms: number }> => {
    let at = 0;
    const said: string[] = [];
    const ok = await waitForArt(() => states[Math.min(at, states.length - 1)]!, (s) => said.push(s), async () => { at++; if (at > 10_000) throw new Error('never gave up'); }, () => at * 500);
    return { ok, said, ms: at * 500 };
  };

  it('waits until nothing has been on its way for a while, saying how far it is', async () => {
    const r = await play([on(10e6), null, on(200e6), null]);
    expect(r).toEqual({ ok: true, ms: 3 * 500 + QUIET_MS, said: ['downloading art, 10 of 530 MB', 'loading art', 'downloading art, 200 of 530 MB', 'loading art'] });
  });

  it('gives up on a download that stops moving', async () => {
    const r = await play([on(10e6)]);
    expect(r.ok).toBe(false);
    expect(r.ms).toBeGreaterThan(STALL_MS);
  });
});
