// Owner: render. Counts the WebGL contexts the page has made, for the context-loss facts in the issue report: Chrome keeps about 16 per page and drops the oldest when a new one is
// asked for, so a page that makes contexts it never lets go of (a canvas replaced after a loss, a preview, an offscreen canvas) loses its main one. Installed on import, once; it only
// counts and never changes what `getContext` returns.
interface Counter { made: number; lastAt: number }

const KEY = '__genGlContexts';

export interface GlContextCount { made: number; lastMadeAgoMs: number | null }

export function installGlContextCounter(): void {
  const w = globalThis as unknown as Record<string, unknown> & { HTMLCanvasElement?: { prototype: { getContext: (this: unknown, kind: string, ...rest: unknown[]) => unknown } } };
  if (w[KEY] !== undefined || w.HTMLCanvasElement === undefined) return;
  const counter: Counter = { made: 0, lastAt: -1 };
  w[KEY] = counter;
  const proto = w.HTMLCanvasElement.prototype;
  const original = proto.getContext;
  const seen = new WeakSet<object>();
  proto.getContext = function (this: unknown, kind: string, ...rest: unknown[]): unknown {
    const ctx = original.call(this, kind, ...rest);
    if ((kind === 'webgl' || kind === 'webgl2' || kind === 'experimental-webgl') && ctx !== null && typeof ctx === 'object' && !seen.has(ctx)) {
      seen.add(ctx);
      counter.made++;
      counter.lastAt = performance.now();
    }
    return ctx;
  };
}

export function glContextCount(): GlContextCount {
  const c = (globalThis as unknown as Record<string, Counter | undefined>)[KEY];
  return c === undefined ? { made: 0, lastMadeAgoMs: null } : { made: c.made, lastMadeAgoMs: c.lastAt < 0 ? null : Math.round(performance.now() - c.lastAt) };
}

installGlContextCounter();
