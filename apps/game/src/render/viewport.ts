// One resize path for every game and the map editor (decision "Live resize", docs/decisions.md): a ResizeObserver on the canvas, matchMedia for a changed pixel ratio
// (a window moved to another monitor, the browser zoom), and the window's own events as the fallback. Bursts (a dragged window edge) are throttled to one apply per interval,
// and the last size is always applied: the trailing call reads the size when it runs, not when it was asked for.

export interface ViewportSize { cssWidth: number; cssHeight: number; dpr: number }

interface MediaListLike {
  addEventListener?(type: 'change', cb: () => void): void;
  removeEventListener?(type: 'change', cb: () => void): void;
  addListener?(cb: () => void): void;
  removeListener?(cb: () => void): void;
}

export interface ViewportWindow {
  devicePixelRatio: number;
  matchMedia?: (query: string) => MediaListLike;
  addEventListener(type: string, cb: () => void): void;
  removeEventListener(type: string, cb: () => void): void;
  visualViewport?: { addEventListener(type: string, cb: () => void): void; removeEventListener(type: string, cb: () => void): void } | null;
}

export interface ViewportTimers {
  now(): number;
  setTimeout(cb: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface ViewportWatcherOptions {
  element: { clientWidth: number; clientHeight: number };
  win: ViewportWindow;
  /** The ResizeObserver constructor; absent, the window events carry it. */
  observer?: (new (cb: () => void) => { observe(target: never): void; disconnect(): void }) | undefined;
  onChange(size: ViewportSize): void;
  /** At most one `onChange` per this many ms while events keep arriving; the last size is always applied. */
  intervalMs?: number;
  timers?: ViewportTimers;
}

export const RESIZE_INTERVAL_MS = 80;

const realTimers: ViewportTimers = { now: () => Date.now(), setTimeout: (cb, ms) => setTimeout(cb, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

export class ViewportWatcher {
  private readonly cleanups: Array<() => void> = [];
  private readonly timers: ViewportTimers;
  private readonly interval: number;
  private pending: unknown = null;
  private lastRun = Number.NEGATIVE_INFINITY;
  private mediaCleanup: (() => void) | null = null;
  private disposed = false;
  /** How many times `onChange` ran (QA and tests). */
  applied = 0;

  constructor(private readonly o: ViewportWatcherOptions) {
    this.timers = o.timers ?? realTimers;
    this.interval = o.intervalMs ?? RESIZE_INTERVAL_MS;
    const poke = (): void => this.request();
    o.win.addEventListener('resize', poke);
    o.win.addEventListener('orientationchange', poke);
    this.cleanups.push(() => { o.win.removeEventListener('resize', poke); o.win.removeEventListener('orientationchange', poke); });
    const vv = o.win.visualViewport;
    if (vv) { vv.addEventListener('resize', poke); this.cleanups.push(() => vv.removeEventListener('resize', poke)); }
    if (o.observer !== undefined) {
      const ro = new o.observer(poke);
      ro.observe(o.element as never);
      this.cleanups.push(() => ro.disconnect());
    }
    this.armMedia();
  }

  /** The size now. */
  size(): ViewportSize {
    const dpr = this.o.win.devicePixelRatio;
    return { cssWidth: this.o.element.clientWidth, cssHeight: this.o.element.clientHeight, dpr: Number.isFinite(dpr) && dpr > 0 ? dpr : 1 };
  }

  /** Something may have changed: apply now if the interval has passed, else once more when it does. */
  request(): void {
    if (this.disposed) return;
    const wait = this.lastRun + this.interval - this.timers.now();
    if (wait <= 0 && this.pending === null) { this.run(); return; }
    if (this.pending === null) this.pending = this.timers.setTimeout(() => { this.pending = null; this.run(); }, Math.max(0, wait));
  }

  /** Apply the current size now, whatever the throttle says. */
  flush(): void {
    if (this.disposed) return;
    if (this.pending !== null) { this.timers.clearTimeout(this.pending); this.pending = null; }
    this.run();
  }

  dispose(): void {
    this.disposed = true;
    if (this.pending !== null) { this.timers.clearTimeout(this.pending); this.pending = null; }
    this.mediaCleanup?.();
    for (const c of this.cleanups) c();
  }

  private run(): void {
    this.lastRun = this.timers.now();
    this.applied++;
    const size = this.size();
    this.last = size;
    if (size.dpr !== this.armedDpr) this.armMedia();
    this.o.onChange(size);
  }

  private last: ViewportSize | null = null;
  private armedDpr = NaN;

  /**
   * Called once a frame: asks for a re-fit when the size or pixel ratio is not the one last applied. The events above cover real browsers, but a pixel ratio changed with no resize
   * (browser device emulation, some zoom paths) raises neither a resize nor a media change; this is the backstop and costs two property reads.
   */
  check(): void {
    if (this.disposed) return;
    const now = this.size();
    const l = this.last;
    if (l === null || l.cssWidth !== now.cssWidth || l.cssHeight !== now.cssHeight || l.dpr !== now.dpr) this.request();
  }

  /** `(resolution: Ndppx)` stops matching when the ratio moves; each firing re-arms the query on the new ratio. */
  private armMedia(): void {
    const w = this.o.win;
    if (typeof w.matchMedia !== 'function') return;
    this.mediaCleanup?.();
    this.armedDpr = this.size().dpr;
    const mql = w.matchMedia(`(resolution: ${this.armedDpr}dppx)`);
    const cb = (): void => { if (this.disposed) return; this.armMedia(); this.request(); };
    if (mql.addEventListener) { mql.addEventListener('change', cb); this.mediaCleanup = () => mql.removeEventListener?.('change', cb); }
    else if (mql.addListener) { mql.addListener(cb); this.mediaCleanup = () => mql.removeListener?.(cb); }
  }
}

/** Resizes an offscreen target (a Babylon `RenderTargetTexture`) to the render size when it differs; true when it did. Targets made once at the size of the moment (the shroud's depth map) go stale at every window resize without this. */
export function fitTargetToRender(target: { getSize(): { width: number; height: number }; resize(size: { width: number; height: number }): void }, renderWidth: number, renderHeight: number): boolean {
  const width = Math.max(1, Math.floor(renderWidth));
  const height = Math.max(1, Math.floor(renderHeight));
  const size = target.getSize();
  if (size.width === width && size.height === height) return false;
  target.resize({ width, height });
  return true;
}
