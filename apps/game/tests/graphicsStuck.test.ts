// A loss that never ends in a working picture (dev machine, 2026-11-13: the browser refused every new WebGL context and the page sat on "Restoring graphics..." for over a minute).
import { Observable } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphicsRecovery } from '../src/render/graphicsRecovery';
import { browserLabel } from '../src/render/lossEvidence';

function make(onStuck: (why: string) => void) {
  const lostObs = new Observable<unknown>();
  const restoredObs = new Observable<unknown>();
  const state = { lost: false, replaceWorks: false };
  const engine = {
    onContextLostObservable: lostObs, onContextRestoredObservable: restoredObs,
    getCaps: () => ({ textureFloatRender: true, textureHalfFloatRender: true }),
    wipeCaches: () => undefined,
    _gl: { isContextLost: () => state.lost },
    _rebuildGraphicsResources(): void { /* none */ },
  };
  const rec = new GraphicsRecovery({
    engine: engine as never, scene: {} as never, targets: () => [], note: () => undefined, diag: () => undefined,
    audit: () => ({ ok: true, pending: 0, checked: { textures: 0, buffers: 0, framebuffers: 0, programs: 0, postProcesses: 0 }, problems: [], repair: () => 0 }),
    replaceContext: () => { if (state.replaceWorks) { state.lost = false; setTimeout(() => restoredObs.notifyObservers(null), 0); } return state.replaceWorks; },
    neverRestoredMs: 3000, onStuck, now: () => Date.now(),
  });
  return { rec, state, lose: () => { state.lost = true; lostObs.notifyObservers(null); }, restore: () => { state.lost = false; restoredObs.notifyObservers(null); } };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
afterEach(() => vi.useRealTimers());

describe('a loss that never ends', () => {
  it('calls onStuck once, 20 s after the loss, while the browser keeps refusing a new context', () => {
    const stuck: string[] = [];
    const h = make((w) => stuck.push(w));
    h.lose();
    vi.advanceTimersByTime(19_999);
    expect(stuck).toHaveLength(0);
    vi.advanceTimersByTime(2);
    expect(stuck).toHaveLength(1);
    expect(stuck[0]).toContain('6 refused');
    vi.advanceTimersByTime(120_000);
    expect(stuck).toHaveLength(1);
    expect(h.rec.busy).toBe(true);
  });

  it('is not called when the loss ends in time, and the clock does not leak into the next loss', () => {
    const stuck: string[] = [];
    const h = make((w) => stuck.push(w));
    h.lose();
    vi.advanceTimersByTime(1000);
    h.restore();
    vi.advanceTimersByTime(1000);
    expect(h.rec.busy).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect(stuck).toHaveLength(0);
    h.lose();
    vi.advanceTimersByTime(20_001);
    expect(stuck).toHaveLength(1);
  });
});

describe('browserLabel', () => {
  it("marks Brave, whose user agent is Chrome's word for word", () => {
    expect(browserLabel({ userAgent: 'Chrome/156', brave: {} })).toBe('Chrome/156 Brave');
    expect(browserLabel({ userAgent: 'Chrome/156' })).toBe('Chrome/156');
  });
});
