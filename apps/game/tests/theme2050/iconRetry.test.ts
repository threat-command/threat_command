// A picture that failed to load once (a slow or dropped answer from a busy server) left its bar button blank for the whole game: the failure was remembered, and the canvas is pooled and
// handed out again. `IconImages` now tries again after a pause, and a failure is never kept. The retry ledger does the same for a unit's art (`App.requestSkin`).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IconImages } from '../../src/ui/theme2050/icons';
import type { PictureLoader, PictureResult } from '../../src/ui/theme2050/icons';
import { RetryLedger } from '../../src/content/retryLedger';

interface FakeCanvas { width: number; height: number; className: string; dataset: Record<string, string>; isConnected: boolean; drawn: number; getContext(): { drawImage(): void } | null; addEventListener(): void }

beforeEach(() => {
  vi.useFakeTimers();
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (): FakeCanvas => {
      const c: FakeCanvas = { width: 0, height: 0, className: '', dataset: {}, isConnected: false, drawn: 0, getContext: () => ({ drawImage: () => { c.drawn++; } }), addEventListener: () => undefined };
      return c;
    },
  };
});
afterEach(() => { vi.useRealTimers(); });

const ref = { atlas: 'icon:u2050.Power_SatelliteScan', rect: [0, 0, 64, 64] as [number, number, number, number], rotated: false } as never;
const icons = { 'u2050.Power_SatelliteScan': 'argent/power-satellite-scan' };
const IMG = {} as HTMLImageElement;

/** A loader that answers from a script, one answer per call. */
function scripted(answers: PictureResult[]): { loader: PictureLoader; calls: () => number } {
  let n = 0;
  return { loader: async () => answers[Math.min(n++, answers.length - 1)] as PictureResult, calls: () => n };
}

describe('IconImages: a failed load is tried again', () => {
  it('paints the tile once the picture arrives on the third try', async () => {
    const { loader, calls } = scripted([null, null, IMG]);
    const images = new IconImages(icons, loader, [1000, 2000, 4000]);
    const canvas = images.canvas(ref) as unknown as FakeCanvas;
    await vi.advanceTimersByTimeAsync(0);
    expect(canvas.drawn).toBe(0); // the first try failed: blank for now
    await vi.advanceTimersByTimeAsync(1000);
    expect(canvas.drawn).toBe(0); // the second failed too
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls()).toBe(3);
    expect(canvas.drawn).toBe(1); // old code: 0, for ever
  });

  it('gives up after the last pause, and tries no more', async () => {
    const { loader, calls } = scripted([null]);
    const images = new IconImages(icons, loader, [1000, 2000]);
    const canvas = images.canvas(ref) as unknown as FakeCanvas;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls()).toBe(3); // the first try and two retries
    expect(canvas.drawn).toBe(0);
  });

  it('does not retry a picture the build does not have', async () => {
    const { loader, calls } = scripted(['missing']);
    const images = new IconImages(icons, loader, [1000, 2000]);
    images.canvas(ref);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls()).toBe(1);
  });

  it('a crop, which a caller waits for, does not pause for a retry', async () => {
    const { loader, calls } = scripted([null, IMG]);
    const images = new IconImages(icons, loader, [1000]);
    expect(await images.crop(ref)).toBeNull();
    expect(calls()).toBe(1);
  });
});

describe('RetryLedger', () => {
  it('gives each key its pauses in order, then null', () => {
    const l = new RetryLedger([2000, 6000]);
    expect([l.next('a'), l.next('a'), l.next('a')]).toEqual([2000, 6000, null]);
    expect(l.next('b')).toBe(2000); // another key has its own count
  });

  it('forget and clear start the count again', () => {
    const l = new RetryLedger([2000]);
    expect(l.next('a')).toBe(2000);
    expect(l.next('a')).toBeNull();
    l.forget('a');
    expect(l.next('a')).toBe(2000);
    l.clear();
    expect(l.next('a')).toBe(2000);
  });

  it('a repeat keeps asking after the listed pauses: art that arrives late still replaces the stand-in', () => {
    const l = new RetryLedger([2000, 6000], { repeatMs: 60_000 });
    expect([l.next('a'), l.next('a'), l.next('a'), l.next('a'), l.next('a')]).toEqual([2000, 6000, 60_000, 60_000, 60_000]);
    l.clear(); // leaving the match
    expect(l.next('a')).toBe(2000); // a new match starts its own list
  });
});
