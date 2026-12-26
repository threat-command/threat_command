// The WebGL context-loss recovery (render/graphicsRecovery.ts) against a fake engine: the sequences of the two reports (restore then lose, loss mid-rebuild, restore with fewer
// capabilities, a loss that is never restored), what each does to the layers, and the render gate that stops frames while hidden or recovering. The real browser half (the engine's own
// restore, the shroud and shadow targets, a pixel probe) is scripts/context-loss-check.mjs.
import { Observable } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphicsRecovery, RenderGate, RESTORING_NOTE } from '../src/render/graphicsRecovery';
import type { GpuCaps, RecoveryTarget } from '../src/render/graphicsRecovery';
import type { GpuAudit } from '../src/render/gpuAudit';

interface Harness {
  rec: GraphicsRecovery;
  lose(): void;
  restore(): void;
  notes: (string | null)[];
  diag: string[];
  rebuilds: GpuCaps[];
  setCaps(c: GpuCaps): void;
  state: { lost: boolean; audits: GpuAudit[]; replaced: number; replaceWorks: boolean; repairs: number; babylonRebuilds: number };
  engine: { _rebuildGraphicsResources(): void };
}

const okAudit = (): GpuAudit => ({ ok: true, pending: 0, checked: { textures: 1, buffers: 1, framebuffers: 1, programs: 1, postProcesses: 1 }, problems: [], repair: () => 0 });

function make(opts: { settleMs?: number; neverRestoredMs?: number; pendingTimeoutMs?: number; maxAttempts?: number; maxEscalations?: number; onLost?: () => void; onRecovered?: () => void; onCascade?: (i: { losses: number; spanMs: number }) => void; onIncomplete?: (why: string) => void; lossFacts?: () => Record<string, unknown> } = {}): Harness {
  const lostObs = new Observable<unknown>();
  const restoredObs = new Observable<unknown>();
  let caps: GpuCaps = { floatRender: true, halfFloatRender: true };
  const state = { lost: false, audits: [] as GpuAudit[], replaced: 0, replaceWorks: true, repairs: 0, babylonRebuilds: 0 };
  const engine = {
    onContextLostObservable: lostObs, onContextRestoredObservable: restoredObs,
    getCaps: () => ({ textureFloatRender: caps.floatRender, textureHalfFloatRender: caps.halfFloatRender }),
    wipeCaches: () => undefined,
    _gl: { isContextLost: () => state.lost },
    _rebuildGraphicsResources(): void { state.babylonRebuilds++; },
  };
  const notes: (string | null)[] = [];
  const diag: string[] = [];
  const rebuilds: GpuCaps[] = [];
  const target: RecoveryTarget = { name: 'layer', rebuild: (c) => { rebuilds.push(c); } };
  const rec = new GraphicsRecovery({
    engine: engine as never, scene: {} as never, targets: () => [target], note: (t) => notes.push(t), diag: (l) => diag.push(l),
    audit: () => state.audits.shift() ?? okAudit(),
    replaceContext: () => { state.replaced++; if (state.replaceWorks) { state.lost = false; setTimeout(() => restoredObs.notifyObservers(null), 0); } return state.replaceWorks; },
    now: () => Date.now(), ...opts,
  });
  return {
    rec, notes, diag, rebuilds, state, engine,
    lose: () => { state.lost = true; lostObs.notifyObservers(null); },
    restore: () => { state.lost = false; restoredObs.notifyObservers(null); },
    setCaps: (c) => { caps = c; },
  };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(0); });
afterEach(() => vi.useRealTimers());

describe('graphics recovery: one loss and one restore', () => {
  it('stops frames and shows the note on a loss, rebuilds the layers once the context has held still, and clears the note', () => {
    const h = make();
    expect(h.rec.busy).toBe(false);
    h.lose();
    expect(h.rec.busy).toBe(true);
    expect(h.notes.at(-1)).toBe(RESTORING_NOTE);
    h.restore();
    expect(h.rec.busy).toBe(true);
    expect(h.rebuilds).toHaveLength(0); // not yet: the settle window
    vi.advanceTimersByTime(349);
    expect(h.rebuilds).toHaveLength(0);
    vi.advanceTimersByTime(2);
    expect(h.rebuilds).toHaveLength(1);
    expect(h.rec.busy).toBe(false);
    expect(h.notes.at(-1)).toBeNull();
    expect(h.rec.stats).toMatchObject({ losses: 1, restores: 1, recoveries: 1, restarts: 0, state: 'ok' });
    expect(h.rec.events.map((e) => e.kind)).toEqual(['lost', 'restored', 'recovered']);
  });

  it('rebuilds against the capabilities as they are now, not as they were (a restore with no float render targets)', () => {
    const h = make();
    h.lose();
    h.setCaps({ floatRender: false, halfFloatRender: false });
    h.restore();
    vi.advanceTimersByTime(400);
    expect(h.rebuilds).toEqual([{ floatRender: false, halfFloatRender: false }]);
    expect(h.rec.stats.lastCaps).toEqual({ floatRender: false, halfFloatRender: false });
  });
});

describe('graphics recovery: further losses restart it cleanly', () => {
  it('a loss in the settle window cancels the pending rebuild, and only the last restore rebuilds (the report: lost, restored, lost, restored)', () => {
    const h = make();
    h.lose(); h.restore();
    vi.advanceTimersByTime(100);
    h.lose(); // the second loss of the report
    vi.advanceTimersByTime(1000);
    expect(h.rebuilds).toHaveLength(0); // nothing rebuilt against a dead context
    h.restore();
    vi.advanceTimersByTime(400);
    expect(h.rebuilds).toHaveLength(1);
    expect(h.rec.stats).toMatchObject({ losses: 2, restores: 2, recoveries: 1, restarts: 1 });
  });

  it('two restores in a row (the escalation, or an event seen twice) start the settle window again and make one rebuild', () => {
    const h = make();
    h.lose(); h.restore();
    vi.advanceTimersByTime(300);
    h.restore();
    vi.advanceTimersByTime(300);
    expect(h.rebuilds).toHaveLength(0); // the window restarted at the second restore
    vi.advanceTimersByTime(100);
    expect(h.rebuilds).toHaveLength(1);
    vi.advanceTimersByTime(5000);
    expect(h.rebuilds).toHaveLength(1);
  });

  it('three quick losses and restores make one rebuild, not three', () => {
    const h = make();
    for (let i = 0; i < 3; i++) { h.lose(); vi.advanceTimersByTime(150); h.restore(); vi.advanceTimersByTime(200); }
    vi.advanceTimersByTime(400);
    expect(h.rebuilds).toHaveLength(1);
    expect(h.rec.stats.recoveries).toBe(1);
  });

  it('a restore event after which the context is lost again (the loss landed between the event and the rebuild) waits for the next restore instead of rebuilding', () => {
    const h = make();
    h.lose(); h.restore();
    h.state.lost = true; // lost with its event not yet seen
    vi.advanceTimersByTime(400);
    expect(h.rebuilds).toHaveLength(0);
    expect(h.rec.stats.state).toBe('lost');
    h.restore();
    vi.advanceTimersByTime(400);
    expect(h.rebuilds).toHaveLength(1);
  });
});

describe("graphics recovery: Babylon's own rebuild", () => {
  it('is skipped while the context is lost (it would load every texture into a dead context and leave a second copy of each on the GPU), and runs when it is not', () => {
    const h = make();
    h.state.lost = true;
    h.engine._rebuildGraphicsResources();
    expect(h.state.babylonRebuilds).toBe(0);
    h.state.lost = false;
    h.engine._rebuildGraphicsResources();
    expect(h.state.babylonRebuilds).toBe(1);
  });

  it('is put back as it was when the recovery is disposed', () => {
    const h = make();
    h.rec.dispose();
    h.state.lost = true;
    h.engine._rebuildGraphicsResources();
    expect(h.state.babylonRebuilds).toBe(1);
  });
});

describe('graphics recovery: the audit', () => {
  it('waits for textures still loading and does nothing else meanwhile, then finishes', () => {
    const h = make();
    h.state.audits.push({ ...okAudit(), pending: 3 }, { ...okAudit(), pending: 1 });
    h.lose(); h.restore();
    vi.advanceTimersByTime(400);
    expect(h.rec.busy).toBe(true); // 3 pending
    vi.advanceTimersByTime(250);
    expect(h.rec.busy).toBe(true); // 1 pending
    vi.advanceTimersByTime(250);
    expect(h.rec.busy).toBe(false);
    expect(h.rec.stats.attempts).toBe(1); // no repair pass was spent on a texture that was only loading
  });

  it('repairs what the audit finds wrong resource by resource, and audits again', () => {
    const h = make();
    const repair = vi.fn(() => 2);
    h.state.audits.push({ ...okAudit(), ok: false, problems: [{ kind: 'program', what: 'terrainMaterial: program object is gone' }], repair });
    h.lose(); h.restore();
    vi.advanceTimersByTime(400);
    expect(repair).toHaveBeenCalledTimes(1);
    expect(h.rec.busy).toBe(true); // audited again after the repair
    vi.advanceTimersByTime(300);
    expect(h.rec.busy).toBe(false);
    expect(h.rec.stats.attempts).toBe(2);
    expect(h.diag.some((l) => l.includes('program object is gone'))).toBe(true);
  });

  it('gives up after maxAttempts and reports what is still wrong rather than looping', () => {
    const h = make({ maxAttempts: 2, maxEscalations: 0 });
    const bad = (): GpuAudit => ({ ...okAudit(), ok: false, problems: [{ kind: 'texture', what: 'x.ktx2' }], repair: () => 1 });
    h.state.audits.push(bad(), bad(), bad(), bad());
    h.lose(); h.restore();
    vi.advanceTimersByTime(5000);
    expect(h.rec.busy).toBe(false);
    expect(h.rec.stats.attempts).toBe(2);
    expect(h.rec.events.at(-1)?.note).toContain('audit still reports problems: texture x.ktx2');
    expect(h.state.replaced).toBe(0);
  });

  it('an audit that still reports problems after the passes asks the host for a new canvas and context once, and the recovery on it is judged afresh (report 20261028-174630: "recovered" with a dark view)', () => {
    const h = make({ maxAttempts: 2 });
    const bad = (): GpuAudit => ({ ...okAudit(), ok: false, problems: [{ kind: 'framebuffer', what: 'PostProcessRTT-shroud: incomplete' }], repair: () => 1 });
    h.state.audits.push(bad(), bad(), bad()); // the first recovery never gets a clean audit; the one on the new context does
    h.lose(); h.restore();
    vi.advanceTimersByTime(5000);
    expect(h.state.replaced).toBe(1);
    expect(h.rec.stats).toMatchObject({ state: 'ok', replacements: 1, recoveries: 1 });
    expect(h.rec.stats.lastAudit?.ok).toBe(true);
    const replaced = h.rec.events.find((e) => e.kind === 'replaced');
    expect(replaced?.note).toContain('PostProcessRTT-shroud: incomplete');
    expect(h.notes.at(-1)).toBeNull();
  });

  it('the escalation is made once per loss: a new context that fails its audit too is accepted and reported, not replaced again and again', () => {
    const h = make({ maxAttempts: 1 });
    const bad = (): GpuAudit => ({ ...okAudit(), ok: false, problems: [{ kind: 'texture', what: 'x.ktx2' }], repair: () => 1 });
    for (let i = 0; i < 10; i++) h.state.audits.push(bad());
    h.lose(); h.restore();
    vi.advanceTimersByTime(10_000);
    expect(h.state.replaced).toBe(1);
    expect(h.rec.busy).toBe(false);
    expect(h.rec.events.at(-1)?.note).toContain('audit still reports problems');
    // a later loss is a new episode with its own escalation
    for (let i = 0; i < 10; i++) h.state.audits.push(bad());
    h.lose(); h.restore();
    vi.advanceTimersByTime(10_000);
    expect(h.state.replaced).toBe(2);
  });

  it('a recovery that is still incomplete after the one new context asks the host to save and reload; a clean one never does', () => {
    const incomplete: string[] = [];
    const h = make({ maxAttempts: 1, onIncomplete: (why) => incomplete.push(why) });
    const bad = (): GpuAudit => ({ ...okAudit(), ok: false, problems: [{ kind: 'texture', what: 'terrainMaterial.lookShadowMap samples a texture with no GL object' }], repair: () => 0 });
    for (let i = 0; i < 10; i++) h.state.audits.push(bad());
    h.lose(); h.restore();
    vi.advanceTimersByTime(10_000);
    expect(incomplete).toHaveLength(1);
    expect(incomplete[0]).toContain('terrainMaterial.lookShadowMap');
    expect(h.rec.events.some((e) => e.kind === 'incomplete')).toBe(true);
    expect(h.rec.busy).toBe(false);
    const clean = make({ onIncomplete: (why) => incomplete.push(why) });
    clean.lose(); clean.restore();
    vi.advanceTimersByTime(10_000);
    expect(incomplete).toHaveLength(1);
  });

  it('a clean audit never replaces the context', () => {
    const h = make();
    h.lose(); h.restore();
    vi.advanceTimersByTime(5000);
    expect(h.state.replaced).toBe(0);
  });

  it('textures that never finish loading are not waited for forever', () => {
    const h = make({ pendingTimeoutMs: 1000, maxAttempts: 1 });
    for (let i = 0; i < 40; i++) h.state.audits.push({ ...okAudit(), pending: 5 });
    h.lose(); h.restore();
    vi.advanceTimersByTime(400 + 1300);
    expect(h.rec.busy).toBe(false);
  });
});

describe('graphics recovery: a context that is never restored', () => {
  it('asks the host for a new canvas and context after neverRestoredMs, and recovers once the engine has rebuilt onto it', () => {
    const h = make({ neverRestoredMs: 3000 });
    h.lose();
    vi.advanceTimersByTime(2999);
    expect(h.state.replaced).toBe(0);
    vi.advanceTimersByTime(2);
    expect(h.state.replaced).toBe(1);
    vi.advanceTimersByTime(1); // the replacement's restored event
    vi.advanceTimersByTime(400);
    expect(h.rebuilds).toHaveLength(1);
    expect(h.rec.stats).toMatchObject({ replacements: 1, recoveries: 1, state: 'ok' });
    expect(h.rec.events.map((e) => e.kind)).toContain('replaced');
  });

  it('a restore that does come cancels the wait: no new context is made', () => {
    const h = make({ neverRestoredMs: 3000 });
    h.lose();
    vi.advanceTimersByTime(2000);
    h.restore();
    vi.advanceTimersByTime(10_000);
    expect(h.state.replaced).toBe(0);
    expect(h.rec.stats.recoveries).toBe(1);
  });

  it('tries again when the browser would not make a context, until one is made', () => {
    const h = make({ neverRestoredMs: 1000 });
    h.state.replaceWorks = false;
    h.lose();
    vi.advanceTimersByTime(3500);
    expect(h.state.replaced).toBe(3);
    expect(h.rec.busy).toBe(true);
    expect(h.rec.events.filter((e) => e.kind === 'replace-failed')).toHaveLength(3);
    h.state.replaceWorks = true;
    vi.advanceTimersByTime(1000);
    vi.advanceTimersByTime(500);
    expect(h.rec.busy).toBe(false);
  });

  it('a loss while the replacement is still rebuilding starts the count again, and the first wait does not fire a second replacement', () => {
    const h = make({ neverRestoredMs: 1000 });
    h.lose();
    vi.advanceTimersByTime(1100);
    expect(h.state.replaced).toBe(1);
    h.lose(); // the new context is lost too
    vi.advanceTimersByTime(500);
    expect(h.state.replaced).toBe(1);
    vi.advanceTimersByTime(600);
    expect(h.state.replaced).toBe(2);
  });
});

describe('the render gate', () => {
  const doc = (state: string) => {
    const listeners = new Set<() => void>();
    return {
      visibilityState: state,
      addEventListener: (_t: 'visibilitychange', cb: () => void) => { listeners.add(cb); },
      removeEventListener: (_t: 'visibilitychange', cb: () => void) => { listeners.delete(cb); },
      fire: () => { for (const l of listeners) l(); },
    };
  };

  it('draws while the page is visible and nothing is recovering', () => {
    const g = new RenderGate(doc('visible'));
    expect(g.allow(false)).toBe(true);
    expect(g.drawn).toBe(1);
  });

  it('draws nothing while hidden, and again once visible; the callback runs when it shows', () => {
    const d = doc('visible');
    const shown = vi.fn();
    const g = new RenderGate(d, shown);
    d.visibilityState = 'hidden'; d.fire();
    expect(g.hidden).toBe(true);
    expect(g.allow(false)).toBe(false);
    expect(g.allow(false)).toBe(false);
    expect(g.skipped).toBe(2);
    expect(shown).not.toHaveBeenCalled();
    d.visibilityState = 'visible'; d.fire();
    expect(shown).toHaveBeenCalledTimes(1);
    expect(g.allow(false)).toBe(true);
  });

  it('draws nothing while the 3D view is recovering, and nothing while held', () => {
    const g = new RenderGate(doc('visible'));
    expect(g.allow(true)).toBe(false);
    g.hold = true;
    expect(g.allow(false)).toBe(false);
    g.hold = false;
    expect(g.allow(false)).toBe(true);
  });
});

describe('graphics recovery: the loss and recovery hooks (the quality governor listens to them)', () => {
  it('calls onLost on every loss, after the loss facts were read, and onRecovered once when the recovery is done', () => {
    const order: string[] = [];
    const h = make({ lossFacts: () => { order.push('facts'); return {}; }, onLost: () => order.push('lost'), onRecovered: () => order.push('recovered') });
    h.lose();
    h.restore();
    h.lose(); // lost again before the rebuild
    h.restore();
    vi.advanceTimersByTime(400);
    expect(order).toEqual(['facts', 'lost', 'facts', 'lost', 'recovered']);
  });

  it('a handler that throws does not stop the recovery', () => {
    const h = make({ onLost: () => { throw new Error('boom'); } });
    h.lose();
    h.restore();
    vi.advanceTimersByTime(400);
    expect(h.rec.stats.state).toBe('ok');
    expect(h.diag.some((d) => d.includes('loss handler failed: boom'))).toBe(true);
  });
});

describe('graphics recovery: a cascade of losses asks the host to save and reload', () => {
  it("solar.io's report (a loss, then a loss about 2.5 s after each restore, four in 20 s) calls onCascade once, at the third loss", () => {
    const onCascade = vi.fn();
    const h = make({ onCascade });
    h.lose(); // t = 0, never restored
    vi.advanceTimersByTime(3000);
    h.restore(); // the fresh context
    vi.advanceTimersByTime(2500);
    h.lose(); // t = 5.5 s
    expect(onCascade).not.toHaveBeenCalled();
    h.restore();
    vi.advanceTimersByTime(2500);
    h.lose(); // t = 8 s, the third
    expect(onCascade).toHaveBeenCalledTimes(1);
    expect(onCascade).toHaveBeenCalledWith({ losses: 3, spanMs: 8000 });
    h.restore();
    vi.advanceTimersByTime(2500);
    h.lose(); // the fourth starts counting again from nothing
    expect(onCascade).toHaveBeenCalledTimes(1);
    expect(h.diag.some((d) => d.includes('3 context losses in 8.0 s'))).toBe(true);
  });

  it('counts losses between which a recovery finished (every restore held 2.5 s, the rebuild ran, the next loss came anyway)', () => {
    const onCascade = vi.fn();
    const h = make({ onCascade });
    for (let i = 0; i < 3; i++) { h.lose(); h.restore(); vi.advanceTimersByTime(2500); }
    expect(h.rec.stats.recoveries).toBe(3);
    expect(onCascade).toHaveBeenCalledTimes(1);
  });

  it('a single loss recovers in place and never calls onCascade', () => {
    const onCascade = vi.fn();
    const h = make({ onCascade });
    h.lose();
    vi.advanceTimersByTime(3000);
    h.restore();
    vi.advanceTimersByTime(60_000);
    expect(h.rec.stats).toMatchObject({ losses: 1, recoveries: 1, state: 'ok' });
    expect(onCascade).not.toHaveBeenCalled();
  });

  it('a flurry of events inside a second or two (one desktop switch), or losses minutes apart, are not a cascade', () => {
    const onCascade = vi.fn();
    const h = make({ onCascade });
    for (let i = 0; i < 4; i++) { h.lose(); vi.advanceTimersByTime(100); h.restore(); vi.advanceTimersByTime(400); }
    expect(onCascade).not.toHaveBeenCalled();
    for (let i = 0; i < 4; i++) { vi.advanceTimersByTime(90_000); h.lose(); h.restore(); vi.advanceTimersByTime(400); }
    expect(onCascade).not.toHaveBeenCalled();
  });

  it('a host that throws in onCascade does not stop the recovery in place', () => {
    const h = make({ onCascade: () => { throw new Error('nope'); } });
    for (let i = 0; i < 3; i++) { h.lose(); h.restore(); vi.advanceTimersByTime(2500); }
    expect(h.rec.stats.recoveries).toBe(3);
    expect(h.diag.some((d) => d.includes('cascade handler failed: nope'))).toBe(true);
  });
});
