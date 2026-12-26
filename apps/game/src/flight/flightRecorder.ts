// Owner: render. The flight recorder (docs/client/context-loss.md, "The flight recorder"): a continuous, bounded record of the page's graphics life, so that the next real WebGL loss, or
// the next tab crash, names its cause. Four things:
//   1. Which kind of loss (`lossKind.ts`) from the contexts the page made (`canvasRegistry.ts`), the canvases and what each is for, and a throwaway context made right after a loss.
//   2. The last 15 s frame by frame (frame ms, render ms, draw calls, active indices) and the last 60 s of events: texture uploads, renderbuffers, shader links, quality changes,
//      resizes, display changes, visibility, fullscreen. Frozen at the first loss.
//   3. Persisted to IndexedDB every few seconds and at every hide, with a synchronous "said goodbye" marker, so the next page load finds what the last one saw.
//   4. Handed to the issue reporter (`forReport`), which carries it in `context.json` (`graphics.flight`, `graphics.previousSession`).
//
// Per frame it does five typed-array stores (`frame`). Everything else runs on a 500 ms timer or on an event.
import type { FlightContext, FlightEnv, FlightEvent, FlightProbe, FlightSample, FlightSnapshot, FlightWindow, PreviousSession } from '@threat-command/client/report/model';
import { CanvasRegistry, roleOfCanvas } from './canvasRegistry';
import type { GlLike } from './canvasRegistry';
import { boundTexture, instrumentGl } from './glHooks';
import type { GlSink } from './glHooks';
import { classifyLoss, CONTEXT_LIMIT } from './lossKind';
import { EventRing, FrameRing } from './ring';
import type { FlightStore, MarkerStore, PersistedSession, SessionState } from './flightStore';

export const FRAME_WINDOW_MS = 15_000;
export const EVENT_WINDOW_MS = 60_000;
export const SAMPLE_WINDOW_MS = 180_000;
const SAMPLE_EVERY_MS = 2000;
const PERSIST_EVERY_MS = 3000;
const SESSIONS_KEPT = 3;
/** A crashed tab is reloaded within moments. When the next page starts much later than the last save, the browser was quit or the machine slept (or an automated tab was closed without pagehide): the record still rides on a manual report, but nothing is auto-reported. */
const AUTO_REPORT_WITHIN_MS = 3 * 60_000;
/** After a loss: when the throwaway context is tried (ms after the first loss). */
export const PROBE_DELAYS_MS = [50, 1000, 5000, 20000];

type Data = FlightEvent['data'];

/** Everything the recorder takes from the page, so a test can stand in for the browser. */
export interface FlightHost {
  now(): number;
  wallMs(): number;
  userAgent: string;
  env(): Omit<FlightEnv, 'renderWidth' | 'renderHeight' | 'quality'>;
  heapMb(): number | null;
  domCanvases(): number;
  listen(type: string, fn: (e: Event) => void, target?: 'window' | 'document'): void;
  every(fn: () => void, ms: number): void;
  after(fn: () => void, ms: number): void;
  /** Makes a 1 x 1 canvas with a WebGL context and lets it go; null when the browser gave none. */
  probeContext(): { gl: GlLike | null; release(): void } | null;
}

export interface EngineProbe {
  gpuMb: number | null;
  textures: number | null;
  renderWidth: number | null;
  renderHeight: number | null;
  quality: string | null;
}

export class FlightRecorder {
  readonly frames = new FrameRing();
  private readonly uploads = new EventRing(400);
  private readonly general = new EventRing(400);
  private readonly samples: FlightSample[] = [];
  private readonly probes: FlightProbe[] = [];
  readonly sessionId: string;
  private readonly startedAtMs: number;
  private state: SessionState = 'running';
  private tickNo = 0;
  private lastPersistAt = -Infinity;
  private persisting = false;
  private forcePending = false;
  private dirty = false;
  private atFirstLoss: FlightWindow | null = null;
  private probeScheduled = false;
  private engineProbe: (() => EngineProbe) | null = null;
  private labeler: ((glTexture: unknown) => string | null) | null = null;
  private lastEnv: Omit<FlightEnv, 'renderWidth' | 'renderHeight' | 'quality'> | null = null;
  private lastResizeAt = -Infinity;
  private lastUploadKey = '';
  private lastUpload: FlightEvent | null = null;
  private totalUploads = 0;
  private totalUploadBytes = 0;
  private shaderLinks = 0;
  private renderbuffers = 0;
  private previous: PreviousSession | null = null;
  private attachedPrevious: string | null = null;
  private reported = false;
  private persistedOk = true;
  private lastRender: { w: number; h: number } | null = null;
  private priorMarker: { sessionId: string; state: SessionState; atMs: number } | null = null;

  constructor(readonly host: FlightHost, readonly registry: CanvasRegistry, private readonly store: FlightStore | null, private readonly marker: MarkerStore | null) {
    this.startedAtMs = host.wallMs();
    this.sessionId = `${this.startedAtMs.toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  }

  /** Per drawn frame. Five stores into a preallocated array: no allocation, no timer, no DOM. */
  frame(tMs: number, frameMs: number, cpuMs: number, draws: number, indices: number): void {
    this.frames.push(tMs, frameMs, cpuMs, draws, indices);
  }

  /** Something happened worth a line: a quality rung, a layer rebuilt, a recovery step. */
  note(kind: string, data: Data = {}): void {
    this.general.add({ tMs: Math.round(this.host.now()), kind, data });
    this.dirty = true;
  }

  setEngineProbe(fn: () => EngineProbe): void { this.engineProbe = fn; }

  /** Resolves a `WebGLTexture` to the asset behind it (the engine's url or name). Called only when an upload happens. */
  setTextureLabeler(fn: (glTexture: unknown) => string | null): void { this.labeler = fn; }

  start(): void {
    const h = this.host;
    this.priorMarker = this.marker?.read() ?? null; // before this page writes its own: it says how the last page ended
    this.marker?.write({ sessionId: this.sessionId, state: 'running', atMs: h.wallMs() });
    this.lastEnv = h.env();
    this.registry.onGlObject = (gl, id, api) => instrumentGl(gl, api, this.sinkFor(gl, id, api));
    this.registry.onMade = (c) => this.note('ctx', { what: 'made', id: c.id, role: c.role, api: c.api, w: c.canvasW, h: c.canvasH, live: this.registry.liveGl() });
    this.registry.onLost = (c, via) => this.contextLost(c, via);
    const lifecycle = (what: string) => (e: Event): void => this.note('lifecycle', { what, persisted: (e as PageTransitionEvent).persisted ?? null });
    h.listen('webglcontextlost', (e) => { this.registry.noteEvent('lost', e.target as object, (e as WebGLContextEvent).statusMessage ?? ''); }, 'document');
    h.listen('webglcontextrestored', (e) => {
      this.registry.noteEvent('restored', e.target as object);
      this.note('ctx', { what: 'restored', role: roleOfCanvas(e.target) ?? ((e.target as { id?: string }).id || 'canvas') });
    }, 'document');
    h.listen('webglcontextcreationerror', (e) => this.note('ctx', { what: 'creation-error', message: String((e as WebGLContextEvent).statusMessage ?? '').slice(0, 200) }), 'document');
    h.listen('visibilitychange', () => {
      const env = h.env();
      this.note('visibility', { state: env.visibility });
      // `closed` is final for this page. The browser fires visibilitychange (hidden) and pagehide in either order when a tab closes; a hidden that lands after pagehide must not overwrite it.
      if (this.state === 'closed') this.persistSoon(true);
      else this.setState(env.visibility === 'hidden' ? 'hidden' : 'running');
    }, 'document');
    h.listen('focus', () => this.note('focus', { focused: true }), 'window');
    h.listen('blur', () => this.note('focus', { focused: false }), 'window');
    h.listen('pagehide', (e) => { lifecycle('pagehide')(e); if (!(e as PageTransitionEvent).persisted) this.setState('closed'); else this.setState('hidden'); }, 'window');
    h.listen('pageshow', (e) => { lifecycle('pageshow')(e); this.setState('running'); }, 'window');
    h.listen('freeze', lifecycle('freeze'), 'document');
    h.listen('resume', lifecycle('resume'), 'document');
    h.listen('fullscreenchange', () => this.note('fullscreen', { on: h.env().fullscreen }), 'document');
    h.listen('resize', () => {
      const t = h.now();
      if (t - this.lastResizeAt < 250) return;
      this.lastResizeAt = t;
      const e = h.env();
      this.note('resize', { w: e.innerWidth, h: e.innerHeight, dpr: e.dpr });
    }, 'window');
    h.every(() => this.tick(), 500);
    void this.loadPrevious();
  }

  // ---- GL hook sink ------------------------------------------------------------------------------------------------------------------------------

  private sinkFor(gl: Record<string, unknown>, id: number, api: string): GlSink {
    return {
      now: () => this.host.now(),
      alloc: (kind, d) => this.alloc(kind, { ...d, api }),
      shader: (kind, ms) => { if (kind === 'link') { this.shaderLinks++; this.general.add({ tMs: Math.round(this.host.now()), kind: 'shader', data: { what: kind, ms: Math.round(ms * 10) / 10 } }); } },
      forced: () => { this.registry.markForced(id); this.note('ctx', { what: 'loseContext() called by the page', id }); },
      label: (target, source) => {
        const r = roleOfCanvas(source);
        if (r !== null) return `canvas:${r}`;
        const tex = this.labeler === null ? null : boundTexture(gl, target);
        return tex === null ? null : this.labeler?.(tex) ?? null;
      },
    };
  }

  private alloc(kind: 'tex' | 'rb', d: { api: string; label: string | null; w: number; h: number; format: string; bytes: number | null; levels: number; empty: boolean; call: string }): void {
    const t = Math.round(this.host.now());
    this.totalUploads++;
    if (kind === 'rb') this.renderbuffers++;
    if (d.bytes !== null) this.totalUploadBytes += d.bytes;
    const key = `${kind}|${d.label}|${d.w}x${d.h}|${d.format}|${d.call}`;
    // a dynamic texture re-uploaded every frame is one line with a count, not a flood that pushes the real uploads out of the ring
    if (this.lastUpload !== null && key === this.lastUploadKey && t - this.lastUpload.tMs < 1500) {
      this.lastUpload.data.n = (typeof this.lastUpload.data.n === 'number' ? this.lastUpload.data.n : 1) + 1;
      return;
    }
    const e: FlightEvent = { tMs: t, kind, data: { label: d.label, w: d.w, h: d.h, format: d.format, bytes: d.bytes, levels: d.levels, empty: d.empty, call: d.call } };
    this.uploads.add(e);
    this.lastUpload = e;
    this.lastUploadKey = key;
    this.dirty = true;
  }

  // ---- loss --------------------------------------------------------------------------------------------------------------------------------------

  private contextLost(c: FlightContext, via: 'event' | 'poll'): void {
    this.note('ctx', { what: 'lost', via, id: c.id, role: c.role, silent: c.silent, status: c.statusMessage, live: this.registry.liveGl() });
    if (this.atFirstLoss === null) {
      this.atFirstLoss = this.windowAt(this.host.now(), FRAME_WINDOW_MS);
      this.scheduleProbes();
    }
    this.persistSoon(true);
  }

  private scheduleProbes(): void {
    if (this.probeScheduled) return;
    this.probeScheduled = true;
    const lostAt = this.host.now();
    for (const d of PROBE_DELAYS_MS) this.host.after(() => this.probe(lostAt), d);
  }

  /** Tries to make a tiny throwaway WebGL context and says what the browser answered. Skipped when the page is at the browser's limit (making one would evict a real context). */
  probe(lostAt: number | null): FlightProbe {
    const t = this.host.now();
    const base = { atMs: Math.round(t), afterLossMs: lostAt === null ? null : Math.round(t - lostAt) };
    let p: FlightProbe;
    if (this.registry.liveGl() >= CONTEXT_LIMIT - 1) p = { ...base, outcome: 'skipped', note: `${this.registry.liveGl()} live contexts: a new one would evict one` };
    else {
      try {
        const made = this.registry.whileProbing(() => this.host.probeContext());
        if (made === null || made.gl === null) p = { ...base, outcome: 'no-context' };
        else { p = { ...base, outcome: made.gl.isContextLost() ? 'lost-at-once' : 'ok' }; made.release(); }
      } catch (err) { p = { ...base, outcome: 'no-context', note: err instanceof Error ? err.message.slice(0, 120) : String(err) }; }
    }
    this.probes.push(p);
    if (this.probes.length > 12) this.probes.shift();
    this.general.add({ tMs: Math.round(t), kind: 'probe', data: { outcome: p.outcome, afterLossMs: p.afterLossMs, note: p.note ?? null } });
    this.persistSoon(true);
    return p;
  }

  // ---- timers ------------------------------------------------------------------------------------------------------------------------------------

  private tick(): void {
    this.tickNo++;
    this.registry.poll();
    const t = this.host.now();
    if (this.tickNo % 4 === 0) this.sample(t);
    if (this.dirty || this.tickNo % 6 === 0) this.persistSoon(false);
  }

  private sample(t: number): void {
    const env = this.host.env();
    const prev = this.lastEnv;
    if (prev !== null) {
      const diff: string[] = [];
      if (prev.dpr !== env.dpr) diff.push(`dpr ${prev.dpr} -> ${env.dpr}`);
      if (prev.screenWidth !== env.screenWidth || prev.screenHeight !== env.screenHeight) diff.push(`screen ${prev.screenWidth}x${prev.screenHeight} -> ${env.screenWidth}x${env.screenHeight}`);
      if (Math.abs(prev.screenX - env.screenX) >= 300 || Math.abs(prev.screenY - env.screenY) >= 300) diff.push(`window moved ${prev.screenX},${prev.screenY} -> ${env.screenX},${env.screenY}`);
      if (diff.length > 0) this.note('display', { change: diff.join('; ') });
    }
    this.lastEnv = env;
    let p: EngineProbe | null = null;
    try { p = this.engineProbe?.() ?? null; } catch { p = null; }
    this.samples.push({ tMs: Math.round(t), heapMb: this.host.heapMb(), domCanvases: this.host.domCanvases(), glLive: this.registry.liveGl(), gpuMb: p?.gpuMb ?? null, textures: p?.textures ?? null });
    const cutoff = t - SAMPLE_WINDOW_MS;
    while (this.samples.length > 0 && (this.samples[0] as FlightSample).tMs < cutoff) this.samples.shift();
  }

  // ---- snapshots ---------------------------------------------------------------------------------------------------------------------------------

  private envNow(): FlightEnv {
    let p: EngineProbe | null = null;
    try { p = this.engineProbe?.() ?? null; } catch { p = null; }
    // a lost context reads a render size of 0: keep the last real one
    if (p !== null && p.renderWidth !== null && p.renderWidth > 0) this.lastRender = { w: p.renderWidth, h: p.renderHeight ?? 0 };
    return { ...this.host.env(), renderWidth: this.lastRender?.w ?? null, renderHeight: this.lastRender?.h ?? null, quality: p?.quality ?? null };
  }

  private windowAt(t: number, frameMs: number): FlightWindow {
    const events = [...this.uploads.since(t - EVENT_WINDOW_MS, t + 1), ...this.general.since(t - EVENT_WINDOW_MS, t + 1)].sort((a, b) => a.tMs - b.tMs).map((e) => ({ tMs: e.tMs, kind: e.kind, data: { ...e.data } }));
    return { atMs: Math.round(t), frames: this.frames.export(t - frameMs, t + 1), events, samples: this.samples.filter((s) => s.tMs > t - SAMPLE_WINDOW_MS), env: this.envNow() };
  }

  /** The kind of loss as it reads now; cheap (no frames), for the loss event's facts. */
  verdictNow() { return classifyLoss(this.registry.facts(), this.probes); }

  snapshot(): FlightSnapshot {
    const t = this.host.now();
    const contexts = this.registry.glContexts();
    const verdict = classifyLoss(this.registry.facts(), this.probes);
    const roles = this.registry.roleSummary();
    return {
      version: 1, sessionId: this.sessionId, startedAt: new Date(this.startedAtMs).toISOString(), userAgent: this.host.userAgent, atMs: Math.round(t), verdict, contexts: contexts.slice(-40),
      canvases: { created: this.registry.created, alive: roles.alive, collected: roles.collected, inDom: this.host.domCanvases(), roles: roles.roles.slice(0, 24) },
      probes: [...this.probes],
      totals: { uploads: this.totalUploads, uploadMb: Math.round(this.totalUploadBytes / 1048576), shaderLinks: this.shaderLinks, renderbuffers: this.renderbuffers, events: this.uploads.added + this.general.added, frames: this.frames.total },
      // once the first loss is frozen, the live window shrinks to the recovery's own few seconds: the 15 s that matter are in `atFirstLoss`
      now: this.windowAt(t, this.atFirstLoss === null ? FRAME_WINDOW_MS : 5000),
      atFirstLoss: this.atFirstLoss,
    };
  }

  /** The earlier page's record for a report to carry, the first time a report goes out after it. `reportSent` then counts it as delivered. */
  attachPrevious(): PreviousSession | null {
    if (this.previous === null) return null;
    this.attachedPrevious = this.previous.sessionId;
    return this.previous;
  }

  /** The earlier page's record, if it ended badly and has not been delivered. */
  pendingPrevious(): PreviousSession | null { return this.previous; }

  /** A report was sent or queued: its flight record is out, and so is the previous page's if it was attached. */
  reportSent(): void {
    this.reported = true;
    if (this.attachedPrevious !== null && this.previous?.sessionId === this.attachedPrevious && this.store !== null) {
      const id = this.attachedPrevious;
      this.previous = null;
      this.attachedPrevious = null;
      void this.store.all().then((rows) => {
        const r = rows.find((x) => x.sessionId === id);
        return r === undefined ? undefined : this.store?.put({ ...r, delivered: true });
      }).catch(() => undefined);
    }
    this.persistSoon(true);
  }

  // ---- persistence -------------------------------------------------------------------------------------------------------------------------------

  private setState(s: SessionState): void {
    this.state = s;
    this.marker?.write({ sessionId: this.sessionId, state: s, atMs: this.host.wallMs() });
    this.persistSoon(true);
  }

  private record(): PersistedSession {
    return { sessionId: this.sessionId, startedAtMs: this.startedAtMs, savedAtMs: this.host.wallMs(), state: this.state, reported: this.reported, delivered: false, flight: this.snapshot() };
  }

  /** Writes the record now (`force`) or when `PERSIST_EVERY_MS` has passed since the last write. One write in flight at a time; a forced write asked for meanwhile runs as soon as that one lands (the page may be closing, so no timer will come). */
  persistSoon(force: boolean): void {
    if (this.store === null || !this.persistedOk) return;
    const t = this.host.now();
    if (!force && t - this.lastPersistAt < PERSIST_EVERY_MS) return;
    if (this.persisting) { this.dirty = true; if (force) this.forcePending = true; return; }
    this.persisting = true;
    this.dirty = false;
    this.lastPersistAt = t;
    let rec: PersistedSession;
    try { rec = this.record(); } catch { this.persisting = false; return; }
    void this.store.put(rec).catch(() => { this.persistedOk = false; }).finally(() => {
      this.persisting = false;
      if (this.forcePending) { this.forcePending = false; this.persistSoon(true); }
    });
  }

  /** Finds the previous pages' records: which ended without saying goodbye, and which lost a context and never got a report out. Keeps only the newest few. */
  async loadPrevious(): Promise<void> {
    if (this.store === null) return;
    try {
      const marker = this.priorMarker;
      const rows = (await this.store.all()).filter((r) => r.sessionId !== this.sessionId).sort((a, b) => b.startedAtMs - a.startedAtMs);
      for (const old of rows.slice(SESSIONS_KEPT - 1)) await this.store.remove(old.sessionId);
      for (const r of rows.slice(0, SESSIONS_KEPT - 1)) {
        if (r.delivered) continue;
        const state = marker !== null && marker.sessionId === r.sessionId ? marker.state : r.state;
        const lost = r.flight.verdict.kind !== 'none';
        const ended: PreviousSession['ended'] | null = state !== 'closed' ? 'no-clean-close' : lost && !r.reported ? 'lost-unreported' : null;
        if (ended === null) continue;
        this.previous = { ended, sessionId: r.sessionId, startedAt: r.flight.startedAt, lastSavedAt: new Date(r.savedAtMs).toISOString(), flight: r.flight };
        // `running` is what a tab crash leaves behind; `hidden` could be a discarded background tab. Only a page that was last seen running, and saved within `AUTO_REPORT_WITHIN_MS` of this page starting, reports itself.
        this.previousWasRunning = (state === 'running' && this.host.wallMs() - r.savedAtMs <= AUTO_REPORT_WITHIN_MS) || ended === 'lost-unreported';
        break;
      }
    } catch { /* no store: the recorder still runs */ }
  }

  /** True when the earlier page was last seen running (or lost a context unreported): worth a report of its own. */
  previousWasRunning = false;
}
