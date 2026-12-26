// The WebGL context counter behind the context-loss facts (render/glContexts.ts): it counts each distinct context a canvas hands out and changes nothing it returns.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('glContexts', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  beforeEach(() => { vi.resetModules(); delete g.__genGlContexts; delete g.HTMLCanvasElement; });
  afterEach(() => { delete g.__genGlContexts; delete g.HTMLCanvasElement; });

  it('counts webgl contexts only, once per context, and returns what the browser returned', async () => {
    const gl = { id: 'gl' };
    const twoD = { id: '2d' };
    const proto = { getContext(this: unknown, kind: string): unknown { return kind === 'webgl2' || kind === 'webgl' ? gl : kind === '2d' ? twoD : null; } };
    g.HTMLCanvasElement = function () { /* stand-in */ };
    (g.HTMLCanvasElement as unknown as { prototype: unknown }).prototype = proto;
    const { glContextCount } = await import('../src/render/glContexts');
    expect(glContextCount()).toEqual({ made: 0, lastMadeAgoMs: null });
    expect(proto.getContext.call({}, '2d')).toBe(twoD);
    expect(proto.getContext.call({}, 'bogus')).toBeNull();
    expect(glContextCount().made).toBe(0);
    expect(proto.getContext.call({}, 'webgl2')).toBe(gl);
    expect(proto.getContext.call({}, 'webgl2')).toBe(gl); // the same context asked for again is not a new one
    expect(glContextCount().made).toBe(1);
    expect(glContextCount().lastMadeAgoMs).toBeGreaterThanOrEqual(0);
  });

  it('is a no-op where there is no canvas class (a worker, a test)', async () => {
    const { glContextCount } = await import('../src/render/glContexts');
    expect(glContextCount()).toEqual({ made: 0, lastMadeAgoMs: null });
  });
});
