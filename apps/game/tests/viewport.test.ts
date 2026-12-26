// Live resize (decision "Live resize", docs/decisions.md): the one resize path's throttle, pixel-ratio watching and the sizes it works out.
import { describe, expect, it } from 'vitest';
import { MAX_RENDER_PIXELS, MAX_RENDER_SIDE, fixedScalingLevel, windowScalingLevel } from '../src/render/pixelRatio';
import { ViewportWatcher, fitTargetToRender } from '../src/render/viewport';
import type { ViewportSize, ViewportTimers, ViewportWindow } from '../src/render/viewport';

/** A clock the test owns: timers fire only when `advance` passes their time. */
function fakeClock(): ViewportTimers & { advance(ms: number): void; t: number } {
  let t = 0;
  let next = 1;
  const queue = new Map<number, { at: number; cb: () => void }>();
  return {
    get t() { return t; },
    now: () => t,
    setTimeout: (cb, ms) => { const id = next++; queue.set(id, { at: t + ms, cb }); return id; },
    clearTimeout: (h) => { queue.delete(h as number); },
    advance(ms: number) {
      const end = t + ms;
      for (;;) {
        const due = [...queue.entries()].filter(([, e]) => e.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (due === undefined) break;
        queue.delete(due[0]);
        t = due[1].at;
        due[1].cb();
      }
      t = end;
    },
  };
}

function fakeWindow(): ViewportWindow & { dpr: number; listeners: Map<string, Array<() => void>>; media: Array<{ query: string; fire(): void; cbs: Array<() => void> }>; emit(type: string): void; setDpr(v: number): void } {
  const listeners = new Map<string, Array<() => void>>();
  const media: Array<{ query: string; fire(): void; cbs: Array<() => void> }> = [];
  const w = {
    dpr: 1,
    get devicePixelRatio() { return w.dpr; },
    listeners, media,
    addEventListener(type: string, cb: () => void) { listeners.set(type, [...(listeners.get(type) ?? []), cb]); },
    removeEventListener(type: string, cb: () => void) { listeners.set(type, (listeners.get(type) ?? []).filter((c) => c !== cb)); },
    matchMedia(query: string) {
      const entry = { query, cbs: [] as Array<() => void>, fire() { for (const c of [...entry.cbs]) c(); } };
      media.push(entry);
      return { addEventListener: (_: 'change', cb: () => void) => { entry.cbs.push(cb); }, removeEventListener: (_: 'change', cb: () => void) => { entry.cbs = entry.cbs.filter((c) => c !== cb); } };
    },
    emit(type: string) { for (const c of listeners.get(type) ?? []) c(); },
    setDpr(v: number) { w.dpr = v; },
  };
  return w;
}

describe('render scaling for any window', () => {
  it('keeps the longer side of the target within what a GPU holds', () => {
    expect(MAX_RENDER_SIDE).toBe(8192);
    expect(windowScalingLevel(2, { width: 3000, height: 2000 })).toBe(0.5);
    expect(windowScalingLevel(1, { width: 12000, height: 1000 })).toBeCloseTo(12000 / 8192, 9);
    expect(windowScalingLevel(2, { width: 8192, height: 2048 })).toBe(1);
    expect(windowScalingLevel(1, { width: 1920, height: 1080 })).toBe(1);
  });
  it('keeps the whole render target within the pixel budget, and leaves a 6K Retina display at full density', () => {
    expect(MAX_RENDER_PIXELS).toBe(25_000_000);
    const level = windowScalingLevel(2, { width: 3840, height: 2160 });
    expect(level).toBeCloseTo(Math.sqrt((3840 * 2160) / 25_000_000), 9);
    expect((3840 / level) * (2160 / level)).toBeCloseTo(25_000_000, -3);
    expect(windowScalingLevel(2, { width: 3008, height: 1692 })).toBe(0.5);
    expect(windowScalingLevel(2, { width: 2560, height: 1440 })).toBe(0.5);
  });
  it('a fixed render size is a level worked out from the canvas now, so a resized window keeps its pixels', () => {
    expect(fixedScalingLevel(1920, 1280)).toBeCloseTo(1.5, 9);
    expect(fixedScalingLevel(3840, 1280)).toBe(3);
    expect(1920 / fixedScalingLevel(1920, 1280)).toBe(1280);
    expect(3840 / fixedScalingLevel(3840, 1280)).toBe(1280);
    expect(fixedScalingLevel(0, 1280)).toBe(1);
  });
});

describe('ViewportWatcher', () => {
  const setup = (opts: { observer?: boolean } = {}) => {
    const clock = fakeClock();
    const win = fakeWindow();
    const el = { clientWidth: 1920, clientHeight: 1080 };
    const seen: ViewportSize[] = [];
    let observerCb: (() => void) | null = null;
    class FakeObserver { constructor(cb: () => void) { observerCb = cb; } observe(): void { /* the test calls observerCb */ } disconnect(): void { observerCb = null; } }
    const watcher = new ViewportWatcher({ element: el, win, timers: clock, intervalMs: 100, onChange: (s) => seen.push({ ...s }), ...(opts.observer === true ? { observer: FakeObserver } : {}) });
    return { clock, win, el, seen, watcher, fireObserver: () => observerCb?.() };
  };

  it('applies the first change at once and a burst as one more call carrying the FINAL size', () => {
    const { clock, win, el, seen } = setup();
    win.emit('resize');
    expect(seen.map((s) => s.cssWidth)).toEqual([1920]);
    for (const w of [2000, 2400, 3000, 3840]) { el.clientWidth = w; clock.advance(10); win.emit('resize'); }
    expect(seen.length).toBe(1);
    clock.advance(200);
    expect(seen.map((s) => s.cssWidth)).toEqual([1920, 3840]);
    el.clientWidth = 1440;
    win.emit('resize');
    clock.advance(500);
    expect(seen.at(-1)?.cssWidth).toBe(1440);
  });

  it('a ResizeObserver on the canvas drives it with no window event', () => {
    const { el, seen, fireObserver } = setup({ observer: true });
    el.clientWidth = 1000;
    fireObserver();
    expect(seen.at(-1)?.cssWidth).toBe(1000);
  });

  it('a changed pixel ratio re-fits at the same CSS size, and the watch moves to the new ratio', () => {
    const { clock, win, seen } = setup();
    expect(win.media.at(-1)?.query).toBe('(resolution: 1dppx)');
    clock.advance(1000);
    win.setDpr(2);
    win.media.at(-1)?.fire();
    expect(seen.at(-1)?.dpr).toBe(2);
    expect(win.media.at(-1)?.query).toBe('(resolution: 2dppx)');
    expect(win.media[0]?.cbs.length).toBe(0);
    clock.advance(1000);
    win.setDpr(1.25);
    win.media.at(-1)?.fire();
    expect(seen.at(-1)?.dpr).toBe(1.25);
  });

  it('a ratio that arrives with a plain resize (a window dragged to another monitor) moves the media watch to it', () => {
    const { clock, win } = setup();
    clock.advance(1000);
    win.setDpr(2);
    win.emit('resize');
    expect(win.media.at(-1)?.query).toBe('(resolution: 2dppx)');
    expect(win.media[0]?.cbs.length).toBe(0);
  });

  it('the per-frame check applies a pixel ratio or size that changed with no event at all', () => {
    const { clock, win, el, seen, watcher } = setup();
    watcher.check();
    expect(seen.length).toBe(1);
    watcher.check();
    expect(seen.length).toBe(1);
    clock.advance(200);
    win.setDpr(2);
    watcher.check();
    expect(seen.at(-1)?.dpr).toBe(2);
    clock.advance(200);
    el.clientHeight = 900;
    watcher.check();
    expect(seen.at(-1)?.cssHeight).toBe(900);
    expect(seen.length).toBe(3);
  });

  it('dispose stops every source', () => {
    const { clock, win, watcher, seen } = setup();
    watcher.dispose();
    win.emit('resize');
    clock.advance(1000);
    expect(seen.length).toBe(0);
  });
});

describe('fitTargetToRender', () => {
  const target = (w: number, h: number) => {
    const t = { w, h, resizes: 0, getSize: () => ({ width: t.w, height: t.h }), resize: (s: { width: number; height: number }) => { t.w = s.width; t.h = s.height; t.resizes++; } };
    return t;
  };
  it('resizes an offscreen target that went stale and leaves one that fits', () => {
    const t = target(1054, 640);
    expect(fitTargetToRender(t, 3840, 2160)).toBe(true);
    expect([t.w, t.h]).toEqual([3840, 2160]);
    expect(fitTargetToRender(t, 3840, 2160)).toBe(false);
    expect(t.resizes).toBe(1);
    expect(fitTargetToRender(t, 3840, 1080)).toBe(true);
    expect([t.w, t.h]).toEqual([3840, 1080]);
    expect(fitTargetToRender(t, 0, 0)).toBe(true);
    expect([t.w, t.h]).toEqual([1, 1]);
  });
});
