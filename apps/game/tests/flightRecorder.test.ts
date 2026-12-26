// The flight recorder end to end against a stand-in browser (flight/flightRecorder.ts): a loss is named and frozen with the seconds before it, a throwaway context is tried, the record is
// persisted, and a page that never said goodbye is found by the next one.
import { describe, expect, it } from 'vitest';
import { CanvasRegistry } from '../src/flight/canvasRegistry';
import { FlightRecorder, PROBE_DELAYS_MS } from '../src/flight/flightRecorder';
import type { FlightHost } from '../src/flight/flightRecorder';
import { MemoryFlightStore, localMarkerStore } from '../src/flight/flightStore';
import type { PersistedSession } from '../src/flight/flightStore';
import { buildContext } from '../src/report/context';

function fakeBrowser(opts: { probeGives?: boolean } = {}) {
  const st = { now: 1000, wall: 1_700_000_000_000, visibility: 'visible' };
  const listeners = new Map<string, ((e: Event) => void)[]>();
  const timers: { fn: () => void; at: number }[] = [];
  const intervals: (() => void)[] = [];
  const host: FlightHost = {
    now: () => st.now, wallMs: () => st.wall, userAgent: 'TestBrowser/1',
    env: () => ({ dpr: 2, innerWidth: 2274, innerHeight: 1299, screenWidth: 3456, screenHeight: 2234, screenX: 0, screenY: 0, fullscreen: false, visibility: st.visibility, focused: true }),
    heapMb: () => 900, domCanvases: () => 45,
    listen: (type, fn) => { listeners.set(type, [...(listeners.get(type) ?? []), fn]); },
    every: (fn) => { intervals.push(fn); },
    after: (fn, ms) => { timers.push({ fn, at: st.now + ms }); },
    probeContext: () => ((opts.probeGives ?? true) ? { gl: { isContextLost: () => false }, release: () => undefined } : { gl: null, release: () => undefined }),
  };
  const fire = (type: string, e: Partial<Event> & Record<string, unknown> = {}): void => { for (const l of listeners.get(type) ?? []) l(e as Event); };
  const advance = (ms: number): void => {
    st.now += ms; st.wall += ms;
    for (const t of timers.filter((x) => x.at <= st.now)) { timers.splice(timers.indexOf(t), 1); t.fn(); }
  };
  return { host, st, fire, advance, tick: (n = 1) => { for (let i = 0; i < n; i++) for (const f of intervals) f(); }, timers };
}

const glObj = () => { const s = { lost: false, isContextLost: () => s.lost, getExtension: () => null }; return s; };
const canvasOf = (w: number, h: number, id = '') => ({ width: w, height: h, id });
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

function boot(opts: { store?: MemoryFlightStore; ls?: Map<string, string>; probeGives?: boolean } = {}) {
  const b = fakeBrowser({ probeGives: opts.probeGives });
  const reg = new CanvasRegistry(() => b.st.now);
  const ls = opts.ls ?? new Map<string, string>();
  const store = opts.store ?? new MemoryFlightStore();
  const rec = new FlightRecorder(b.host, reg, store, localMarkerStore({ getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => { ls.set(k, v); } }));
  rec.start();
  return { b, reg, rec, store, ls };
}

describe('FlightRecorder', () => {
  it('names a GPU process loss, freezes the seconds before it, and tries a throwaway context after it', () => {
    const { b, reg, rec } = boot();
    const main = canvasOf(4548, 2598, 'scene');
    const g1 = glObj();
    reg.noteContext(main, 'webgl2', g1);
    const mini = canvasOf(220, 200);
    const g2 = glObj();
    reg.noteContext(mini, 'webgl2', g2);
    for (let i = 0; i < 20; i++) { b.advance(16); rec.frame(b.st.now, 16, 5, 300, 90000); }
    rec.note('quality', { from: 'full', to: 'scale 85%' });
    b.advance(100);
    rec.frame(b.st.now, 277, 12, 410, 150000);
    g1.lost = true; g2.lost = true;
    b.fire('webglcontextlost', { target: main, statusMessage: 'GPU stall' });
    b.fire('webglcontextlost', { target: mini });
    const snap = rec.snapshot();
    expect(snap.verdict).toMatchObject({ kind: 'gpu-process-lost', lostCount: 2, liveBefore: 2 });
    expect(snap.contexts.map((c) => [c.role, c.statusMessage])).toEqual([['main-view', 'GPU stall'], ['untagged', null]]);
    expect(snap.atFirstLoss).not.toBeNull();
    const frames = snap.atFirstLoss?.frames;
    expect(frames?.count).toBe(21);
    expect(frames?.flat.slice(-5)).toEqual([1420, 277, 12, 410, 150]);
    expect(snap.atFirstLoss?.events.map((e) => e.kind)).toContain('quality');
    // the throwaway context: tried at each delay after the loss, and it is not counted among the page's contexts
    expect(b.timers).toHaveLength(PROBE_DELAYS_MS.length);
    b.advance(60);
    expect(rec.snapshot().probes).toMatchObject([{ outcome: 'ok', afterLossMs: 60 }]);
    expect(rec.snapshot().contexts).toHaveLength(2);
  });

  it('says the browser refused WebGL when the throwaway context cannot be made', () => {
    const { b, reg, rec } = boot({ probeGives: false });
    const c = canvasOf(100, 100, 'scene');
    const g = glObj();
    reg.noteContext(c, 'webgl2', g);
    g.lost = true;
    b.fire('webglcontextlost', { target: c });
    b.advance(6000);
    expect(rec.snapshot().verdict.kind).toBe('webgl-blocked');
  });

  it('finds an eviction with no event by polling, and does not make a probe context when it would evict another', () => {
    const { b, reg, rec } = boot();
    const gls = Array.from({ length: 16 }, () => glObj());
    gls.forEach((g, i) => reg.noteContext(canvasOf(10 + i, 10, i === 0 ? 'scene' : ''), 'webgl2', g));
    b.advance(10);
    (gls[0] as { lost: boolean }).lost = true;
    b.tick();
    const snap = rec.snapshot();
    expect(snap.verdict.kind).toBe('evicted');
    expect(snap.contexts[0]).toMatchObject({ silent: true, lostNow: true });
    b.advance(60);
    expect(rec.snapshot().probes[0]).toMatchObject({ outcome: 'skipped' }); // 15 live contexts left: one more would evict
  });

  it('records texture uploads through an instrumented context, and folds a texture re-uploaded every frame into one line', () => {
    const { b, reg, rec } = boot();
    const calls: unknown[][] = [];
    const g = { ...glObj(), texImage2D: (...a: unknown[]) => { calls.push(a); }, TEXTURE_BINDING_2D: 0x8069, getParameter: () => 'glTex' };
    rec.setTextureLabeler((t) => (t === 'glTex' ? 'units/Pyre/albedo.ktx2' : null));
    // the registry hands the context to the recorder's hook when the canvas asks for it
    reg.noteContext(canvasOf(10, 10, 'scene'), 'webgl2', g);
    b.advance(1);
    (g.texImage2D as (...a: unknown[]) => void)(0x0de1, 0, 0x8058, 4096, 4096, 0, 0x1908, 0x1401, null);
    for (let i = 0; i < 5; i++) { b.advance(16); (g.texImage2D as (...a: unknown[]) => void)(0x0de1, 0, 0x8058, 64, 64, 0, 0x1908, 0x1401, new Uint8Array(4)); }
    expect(calls).toHaveLength(6);
    const ev = rec.snapshot().now.events.filter((e) => e.kind === 'tex');
    expect(ev).toHaveLength(2);
    expect(ev[0]?.data).toMatchObject({ label: 'units/Pyre/albedo.ktx2', w: 4096, h: 4096, format: 'RGBA8', bytes: 67_108_864 });
    expect(ev[1]?.data).toMatchObject({ w: 64, h: 64, n: 5 });
    expect(rec.snapshot().totals).toMatchObject({ uploads: 6 });
  });

  it('notes display, visibility and resize changes as events', () => {
    const { b, rec } = boot();
    b.advance(500);
    b.fire('visibilitychange');
    b.fire('resize');
    b.fire('fullscreenchange');
    const kinds = rec.snapshot().now.events.map((e) => e.kind);
    expect(kinds).toEqual(expect.arrayContaining(['visibility', 'resize', 'fullscreen']));
  });

  it('persists continuously and a next page finds a page that never said goodbye', async () => {
    const store = new MemoryFlightStore();
    const ls = new Map<string, string>();
    const a = boot({ store, ls });
    const c = canvasOf(100, 100, 'scene');
    a.reg.noteContext(c, 'webgl2', glObj());
    for (let i = 0; i < 20; i++) { a.b.advance(200); a.rec.frame(a.b.st.now, 16, 4, 100, 5000); a.b.tick(); }
    await flush();
    expect(store.rows.size).toBe(1);
    const saved = [...store.rows.values()][0];
    expect(saved?.state).toBe('running');
    expect(saved?.flight.now.frames.count).toBeGreaterThan(0);
    // no pagehide, no goodbye: a tab crash. The next page:
    const next = boot({ store, ls });
    await next.rec.loadPrevious();
    const prev = next.rec.pendingPrevious();
    expect(prev).toMatchObject({ ended: 'no-clean-close', sessionId: a.rec.sessionId });
    expect(prev?.flight.now.frames.count).toBeGreaterThan(0);
    expect(next.rec.previousWasRunning).toBe(true);
    // it rides on the next report once, and is not offered again after that report is sent
    expect(next.rec.attachPrevious()?.sessionId).toBe(a.rec.sessionId);
    next.rec.reportSent();
    await flush();
    expect(next.rec.pendingPrevious()).toBeNull();
    next.b.fire('pagehide', { persisted: false });
    await flush();
    const third = boot({ store, ls });
    await third.rec.loadPrevious();
    expect(third.rec.pendingPrevious()).toBeNull(); // the first page was delivered; the second closed cleanly
  });

  it('a page last saved long before this one started is kept for a manual report but not auto-reported (browser quit, sleep, closed automation tab)', async () => {
    const store = new MemoryFlightStore();
    const ls = new Map<string, string>();
    const a = boot({ store, ls });
    for (let i = 0; i < 20; i++) { a.b.advance(200); a.rec.frame(a.b.st.now, 16, 4, 100, 5000); a.b.tick(); }
    await flush();
    const late = boot({ store, ls });
    late.b.st.wall += 57 * 60_000; // threat_command-8: the previous page's last save was 57 minutes earlier
    await late.rec.loadPrevious();
    expect(late.rec.pendingPrevious()).toMatchObject({ ended: 'no-clean-close', sessionId: a.rec.sessionId });
    expect(late.rec.previousWasRunning).toBe(false);
    const soon = boot({ store, ls });
    soon.b.st.wall += 30_000; // a reload after a tab crash
    await soon.rec.loadPrevious();
    expect(soon.rec.previousWasRunning).toBe(true);
  });

  it('a page that closed cleanly is not reported, unless it lost its context and never sent a report', async () => {
    const store = new MemoryFlightStore();
    const ls = new Map<string, string>();
    const a = boot({ store, ls });
    a.b.fire('pagehide', { persisted: false });
    await flush();
    const clean = boot({ store, ls });
    await clean.rec.loadPrevious();
    expect(clean.rec.pendingPrevious()).toBeNull();

    const store2 = new MemoryFlightStore();
    const ls2 = new Map<string, string>();
    const l = boot({ store: store2, ls: ls2 });
    const c = canvasOf(100, 100, 'scene');
    const g = glObj();
    l.reg.noteContext(c, 'webgl2', g);
    g.lost = true;
    l.b.fire('webglcontextlost', { target: c });
    l.b.fire('pagehide', { persisted: false });
    await flush();
    const after = boot({ store: store2, ls: ls2 });
    await after.rec.loadPrevious();
    expect(after.rec.pendingPrevious()).toMatchObject({ ended: 'lost-unreported' });
    expect(after.rec.pendingPrevious()?.flight.verdict.kind).toBe('sole-context-lost');
  });

  it('keeps only the newest few sessions in the store', async () => {
    const store = new MemoryFlightStore();
    const ls = new Map<string, string>();
    for (let i = 0; i < 6; i++) {
      const p = boot({ store, ls });
      p.b.st.wall += i * 1000;
      p.b.fire('pagehide', { persisted: false });
      await flush();
      await p.rec.loadPrevious();
      await flush();
    }
    expect(store.rows.size).toBeLessThanOrEqual(3);
  });

  it('a report carries the earlier page\'s record at the top of its context, and nothing when there is none', () => {
    const env = { href: 'x', innerWidth: 1, innerHeight: 1, devicePixelRatio: 1, screenWidth: 1, screenHeight: 1, build: null };
    const input = { now: new Date(0), env, facts: null, sim: null, console: [], fps: null, capture: { width: 1, height: 1, webgl: false, dom: 'ok' as const, problem: null }, report: { tags: [], notes: '', annotations: 0 } };
    expect('previousSession' in buildContext(input)).toBe(false);
    const { rec } = boot();
    const prev = { ended: 'no-clean-close' as const, sessionId: 'old', startedAt: 'a', lastSavedAt: 'b', flight: rec.snapshot() };
    expect(buildContext({ ...input, previousSession: prev }).previousSession?.sessionId).toBe('old');
  });

  it('a full recorder stays within a bounded report: 15 s of 144 fps frames and a flood of events fit in well under 1 MB of JSON', () => {
    const { b, reg, rec } = boot();
    const c = canvasOf(100, 100, 'scene');
    const g = glObj();
    reg.noteContext(c, 'webgl2', g);
    for (let i = 0; i < 6000; i++) { b.advance(7); rec.frame(b.st.now, 7, 3, 400, 120000); if (i % 7 === 0) rec.note('shader', { what: 'link', ms: 1.5 }); if (i % 3 === 0) rec.note('rt', { w: i, h: i }); }
    g.lost = true;
    b.fire('webglcontextlost', { target: c });
    for (let i = 0; i < 700; i++) { b.advance(7); rec.frame(b.st.now, 7, 3, 400, 120000); }
    const json = JSON.stringify(rec.snapshot());
    expect(json.length).toBeLessThan(1_000_000);
    expect(rec.snapshot().atFirstLoss?.frames.count).toBeLessThanOrEqual(2200);
  });

  it('a tab that closes stays closed: a hidden change after pagehide does not overwrite it, and the next page does not report it', async () => {
    const store = new MemoryFlightStore();
    const ls = new Map<string, string>();
    const a = boot({ store, ls });
    a.reg.noteContext(canvasOf(100, 100, 'scene'), 'webgl2', glObj());
    a.b.advance(500);
    a.b.tick();
    await flush();
    a.b.fire('pagehide', { persisted: false });
    a.b.st.visibility = 'hidden';
    a.b.fire('visibilitychange');
    await flush();
    expect(JSON.parse(ls.get('gen-flight-state') ?? 'null')).toMatchObject({ sessionId: a.rec.sessionId, state: 'closed' });
    expect([...store.rows.values()][0]?.state).toBe('closed');
    const next = boot({ store, ls });
    await next.rec.loadPrevious();
    expect(next.rec.pendingPrevious()).toBeNull();
  });

  it('a persist asked for while another write is in flight is written once that one lands, not dropped', async () => {
    // a store whose writes wait for the test to open the gate, so a write is in flight when the next one is asked for
    class HeldStore extends MemoryFlightStore {
      gate: Promise<void> = Promise.resolve();
      override async put(rec: PersistedSession): Promise<void> { await this.gate; return super.put(rec); }
    }
    const store = new HeldStore();
    let open: () => void = () => undefined;
    store.gate = new Promise<void>((r) => { open = r; });
    const a = boot({ store });
    a.rec.persistSoon(true);                       // a write of `running`, held in flight
    a.b.fire('pagehide', { persisted: false });    // asks for `closed` while that write is still in flight
    open();
    await flush();
    expect([...store.rows.values()][0]?.state).toBe('closed');
  });
});
