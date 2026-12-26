// Two additions to the context-loss recovery (render/graphicsRecovery.ts), against a fake engine like graphicsRecovery.test.ts: pictures drawn on a canvas are repainted (the browser blanks a
// canvas held in GPU memory together with the GL context, which is how the supply crates came back black in report 20261023-220824), and every loss records what the page looked like.
import { Observable } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphicsRecovery } from '../src/render/graphicsRecovery';
import type { GpuAudit } from '../src/render/gpuAudit';
import type { RecoveryTarget } from '../src/render/graphicsRecovery';

const okAudit = (): GpuAudit => ({ ok: true, pending: 0, checked: { textures: 1, buffers: 1, framebuffers: 1, programs: 1, postProcesses: 1 }, problems: [], repair: () => 0 });

function make(extra: { repaint?: () => void; lossFacts?: () => Record<string, unknown>; target?: RecoveryTarget } = {}) {
  const lostObs = new Observable<unknown>();
  const restoredObs = new Observable<unknown>();
  const state = { lost: false, audits: [] as GpuAudit[] };
  const engine = {
    onContextLostObservable: lostObs, onContextRestoredObservable: restoredObs,
    getCaps: () => ({ textureFloatRender: true, textureHalfFloatRender: true }),
    wipeCaches: () => undefined,
    _gl: { isContextLost: () => state.lost },
    _rebuildGraphicsResources(): void { /* the engine's own */ },
  };
  const diag: string[] = [];
  const rec = new GraphicsRecovery({
    engine: engine as never, scene: {} as never, targets: () => (extra.target ? [extra.target] : []), note: () => undefined, diag: (l) => diag.push(l),
    audit: () => state.audits.shift() ?? okAudit(), now: () => Date.now(),
    ...(extra.repaint ? { repaint: extra.repaint } : {}), ...(extra.lossFacts ? { lossFacts: extra.lossFacts } : {}),
  });
  return {
    rec, diag, state,
    lose: () => { state.lost = true; lostObs.notifyObservers(null); },
    restore: () => { state.lost = false; restoredObs.notifyObservers(null); },
  };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
afterEach(() => vi.useRealTimers());

describe('graphics recovery: pictures drawn on a canvas', () => {
  it('repaints after the layers rebuild, once the context has held still', () => {
    const order: string[] = [];
    const h = make({ repaint: () => order.push('repaint'), target: { name: 'layer', rebuild: () => { order.push('layers'); } } });
    h.lose(); h.restore();
    expect(order).toEqual([]);
    vi.advanceTimersByTime(400);
    expect(order).toEqual(['layers', 'repaint']);
  });

  it('repaints again after every one-by-one repair (a texture rebuilt on its own re-uploads its blank canvas)', () => {
    let repaints = 0;
    let repairs = 0;
    const h = make({ repaint: () => { repaints++; } });
    h.state.audits.push({ ...okAudit(), ok: false, problems: [{ kind: 'texture', what: 'gatherCrateTex 64x64' }], repair: () => { repairs++; return 1; } });
    h.lose(); h.restore();
    vi.advanceTimersByTime(400);
    expect(repairs).toBe(1); // the audit found the texture wrong and rebuilt it by itself...
    expect(repaints).toBe(2); // ...so the pictures were painted again after it, on top of the one after the layers
    vi.advanceTimersByTime(300);
    expect(h.rec.stats.state).toBe('ok');
    expect(repaints).toBe(2);
  });

  it('a repaint that throws is counted and reported, and does not stop the recovery', () => {
    const h = make({ repaint: () => { throw new Error('canvas gone'); } });
    h.lose(); h.restore();
    vi.advanceTimersByTime(400);
    expect(h.rec.stats.state).toBe('ok');
    expect(h.rec.stats.failures).toBe(1);
    expect(h.diag.some((l) => l.includes('repainting canvas textures failed: canvas gone'))).toBe(true);
  });
});

describe('graphics recovery: what the page looked like at each loss', () => {
  it('keeps the facts with the lost event, one set for each loss', () => {
    let n = 0;
    const h = make({ lossFacts: () => ({ memoryMb: 1192 + n++ }) });
    h.lose(); h.restore(); vi.advanceTimersByTime(400);
    h.lose();
    expect(h.rec.events.filter((e) => e.kind === 'lost').map((e) => e.facts)).toEqual([{ memoryMb: 1192 }, { memoryMb: 1193 }]);
    expect(h.rec.events.filter((e) => e.kind !== 'lost').every((e) => e.facts === undefined)).toBe(true);
  });

  it('a facts reader that throws does not stop the loss being handled', () => {
    const h = make({ lossFacts: () => { throw new Error('no heap'); } });
    h.lose();
    expect(h.rec.stats.state).toBe('lost');
    expect(h.rec.events[0]?.facts).toEqual({ error: 'no heap' });
  });
});
