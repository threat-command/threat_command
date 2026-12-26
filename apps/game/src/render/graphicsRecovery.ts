// Owner: render. Survives WebGL context loss (docs/client/context-loss.md). The browser can take the GL context away (the GPU is reset, another app takes the GPU, a display or desktop
// switch moves the page to another adapter, a frame runs so long the GPU watchdog resets it) and give a context back later, or never; the sim, the audio and the DOM HUD carry on
// meanwhile, and the 3D view must come back by itself.
//
// Babylon restores what it owns by itself: on `webglcontextrestored` it re-inits the context, recompiles effects, re-uploads buffers and textures from the data it kept and rebuilds
// render-target framebuffers. Three things it does not do, all measured here (`scripts/context-loss-check.mjs`):
//   1. It does not survive a SECOND loss that lands between the browser's `restored` event and its own rebuild (a `setTimeout(0)` later), which is exactly the report's
//      "restored, lost, restored" a second apart: the rebuild runs against a dead context and leaves the scene's post-process drawing black for good.
//   2. It keeps the decisions it made against the OLD capabilities. A context restored with fewer (the report's "Render to half float textures is not supported") keeps float render
//      targets that can no longer be rendered to: the shadow map and the shroud's depth map come back as incomplete framebuffers.
//   3. It waits for a `restored` event that may never come (the second report: one "context lost" and no restore, after heavy frames).
//
// So this module wraps Babylon's restore instead of replacing it. A loss stops frames and shows "Restoring graphics..."; a restore starts a short settle window that any further loss
// or restore cancels (so a loss during a rebuild, or between a restore and its rebuild, restarts the whole thing cleanly); when the context has held still, every registered layer that
// owns capability-dependent GPU objects (the shroud's depth pass and post-process, the shadow map) is rebuilt from its own current state against the capabilities as they now are, and
// the engine is audited at the GL level (`gpuAudit.ts`). Textures still loading are waited for; what the audit finds wrong is rebuilt resource by resource (never by Babylon's full
// rebuild again, which re-queues every texture still loading and made a stuck load multiply), bounded by `maxAttempts`. A loss with no restore inside `neverRestoredMs` asks the host for a brand new canvas and context (`replaceContext`), which the engine adopts and rebuilds onto exactly
// as it would after a restore. The sim, the camera, the selection, the DOM UI and the CPU-side data of every layer stay as they were: nothing here touches them.
import type { Engine, Scene } from '@babylonjs/core';
import { auditGpu } from './gpuAudit';
import { installTextureRebuildGuard } from './textureRebuildGuard';
import { LossCascade } from './lossCascade';
import type { CascadeInfo, LossCascadeOptions } from './lossCascade';
import type { GpuAudit } from './gpuAudit';

/** What the current context can render to; layers choose float or packed targets from it. */
export interface GpuCaps {
  floatRender: boolean;
  halfFloatRender: boolean;
}

export function readCaps(engine: Engine): GpuCaps {
  const c = engine.getCaps();
  return { floatRender: c.textureFloatRender === true, halfFloatRender: c.textureHalfFloatRender === true };
}

/** A layer that owns GPU objects Babylon cannot rebuild by itself. `rebuild` runs on a healthy context and must leave the layer drawing as before; it must not throw for want of a feature. */
export interface RecoveryTarget {
  readonly name: string;
  rebuild(caps: GpuCaps): void;
}

export type RecoveryState = 'ok' | 'lost' | 'settling' | 'rebuilding';

/** One entry of the context's history, for the issue report: what happened and when (wall clock, ISO). */
export interface ContextEvent {
  at: string;
  kind: 'lost' | 'restored' | 'recovered' | 'replaced' | 'replace-failed' | 'incomplete';
  note?: string;
  /** On a `lost` event: what the page looked like when the context went (`RecoveryOptions.lossFacts`), so a report can say why. */
  facts?: Record<string, unknown>;
}

export interface RecoveryStats {
  state: RecoveryState;
  losses: number;
  restores: number;
  recoveries: number;
  attempts: number;
  /** Rebuilds that were abandoned because the context was lost again before they ran. */
  restarts: number;
  failures: number;
  /** Fresh canvases and contexts the host was asked for because no restore came. */
  replacements: number;
  lastMs: number;
  lastCaps: GpuCaps | null;
  lastAudit: GpuAudit | null;
}

export interface RecoveryOptions {
  engine: Engine;
  scene: Scene;
  targets: () => readonly RecoveryTarget[];
  /** The "Restoring graphics..." note: text while recovering, null when done. */
  note(text: string | null): void;
  diag(line: string): void;
  /** How long the context must hold still before the rebuild runs. */
  settleMs?: number;
  /** Repair passes before the audit's result is accepted. */
  maxAttempts?: number;
  /** A loss with no restore this long gets a new canvas and context. */
  neverRestoredMs?: number;
  /** How long textures still loading after a rebuild are waited for before they count as a fault. */
  pendingTimeoutMs?: number;
  /**
   * Gives the engine a fresh canvas and WebGL context and starts Babylon's rebuild onto it (its `restored` event then follows like any other). False: no context could be made (the
   * attempt is repeated).
   */
  replaceContext?: () => boolean;
  audit?: (engine: Engine, scene: Scene) => GpuAudit;
  /**
   * Puts back what no engine restore can: pictures drawn on a canvas, which the browser blanks together with the GL context (`@threat-command/client/render/dynamicPixels`). Runs after the layers
   * rebuild and again after every one-by-one repair (a texture's own `_rebuild` re-uploads whatever its canvas holds, which is blank).
   */
  repaint?: () => void;
  /** Read at the moment of every loss, cheaply and from CPU state only (the GL context is gone): memory estimate, quality step, frame times, heap, contexts. It goes into the event log. */
  lossFacts?: () => Record<string, unknown>;
  /**
   * How many times one loss may end in a fresh canvas and context because the audit still reported problems after `maxAttempts` passes (default 1). A recovery that gives up with a
   * broken engine reports 'ok', draws, and shows a dark view for good (report 20261028-174630: "recovered, 6 passes, 72 s, audit still reports problems", then no terrain and no models);
   * a clean context rebuilt from the CPU-side data starts from nothing the old one left behind, and the old context's memory is released. 0: accept the audit's result as before.
   */
  maxEscalations?: number;
  /** Called on every loss, after `lossFacts` is read (so the facts show the rung that was in use). */
  onLost?: () => void;
  onRecovered?: () => void;
  /**
   * The audit still reports problems after every pass and every new context the recovery may make: the view is incomplete (report 20261103-200546: flat green ground, no roads, "recovered").
   * The host saves the game and reloads the page if it can. The recovery then ends as before (state ok, problems logged), so a host that cannot reload leaves the game running.
   */
  onIncomplete?: (why: string) => void;
  /**
   * The context keeps being lost (`LossCascade`: three losses spread over at least 4 s inside 60 s, whether or not a recovery finished between them): rebuilding in place is not
   * holding. The host saves the game and reloads the page. A single loss never calls this; recovery in place carries on whether or not the host acts.
   */
  onCascade?: (info: CascadeInfo) => void;
  cascade?: LossCascadeOptions;
  /** A loss that has not ended in a working picture this long (default 20 s) is stuck: the browser is refusing a new context (dev machine, 2026-11-13: `getContext('webgl2')` returned null for a plain canvas, and the loop of new-context attempts ran for over a minute until the player reloaded). Called once per loss. */
  stuckMs?: number;
  /** The recovery is stuck (see `stuckMs`): the host reloads the page, or tells the player to. The recovery itself carries on trying; a later success calls `onRecovered` as usual. */
  onStuck?: (why: string) => void;
  now?: () => number;
}

export const RESTORING_NOTE = 'Restoring graphics…';

interface EngineRestore {
  _gl: { isContextLost(): boolean };
  _rebuildGraphicsResources(): void;
}

const EVENT_LOG_MAX = 40;

export class GraphicsRecovery {
  private readonly o: RecoveryOptions;
  private readonly settleMs: number;
  private readonly maxAttempts: number;
  private readonly neverRestoredMs: number;
  private readonly cascade: LossCascade;
  private readonly pendingTimeoutMs: number;
  private readonly maxEscalations: number;
  private escalated = 0;
  private epoch = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lostTimer: ReturnType<typeof setTimeout> | null = null;
  private stuckTimer: ReturnType<typeof setTimeout> | null = null;
  private since = 0;
  private readonly subs: { lost: unknown; restored: unknown };
  readonly stats: RecoveryStats = { state: 'ok', losses: 0, restores: 0, recoveries: 0, attempts: 0, restarts: 0, failures: 0, replacements: 0, lastMs: 0, lastCaps: null, lastAudit: null };
  /** Newest last; the issue report carries it. */
  readonly events: ContextEvent[] = [];

  constructor(o: RecoveryOptions) {
    this.o = o;
    installTextureRebuildGuard(); // Babylon's texture rebuild against a second rebuild or a dispose while its loads run (textureRebuildGuard.ts): orphans and a second pass
    this.settleMs = o.settleMs ?? 350;
    this.maxAttempts = o.maxAttempts ?? 3;
    this.neverRestoredMs = o.neverRestoredMs ?? 3000;
    this.cascade = new LossCascade(o.cascade);
    this.pendingTimeoutMs = o.pendingTimeoutMs ?? 20000;
    this.maxEscalations = o.maxEscalations ?? 1;
    this.subs = {
      lost: o.engine.onContextLostObservable.add(() => this.lost()),
      restored: o.engine.onContextRestoredObservable.add(() => this.restored()),
    };
    // Babylon rebuilds a second after the browser's `restored` event (`setTimeout(0)`), and if the context was lost again in between it rebuilds against a dead one: every texture it
    // re-requests then loads into a context that is gone, and the loads that finish later leave a second, orphaned copy of each texture on the GPU (88 textures, 700 MB after six
    // recoveries, measured). Skipped here: the restore that follows the loss does the rebuild.
    const e = o.engine as unknown as EngineRestore;
    const original = e._rebuildGraphicsResources;
    this.undoGuard = () => { e._rebuildGraphicsResources = original; };
    e._rebuildGraphicsResources = function (this: EngineRestore) { if (this._gl.isContextLost()) return; original.call(this); };
  }

  private readonly undoGuard: () => void;

  /** True while the 3D view cannot be drawn: lost, waiting for the context to hold still, or rebuilding. The render loop skips its frame. */
  get busy(): boolean { return this.stats.state !== 'ok'; }

  private now(): number { return (this.o.now ?? (() => performance.now()))(); }

  private log(kind: ContextEvent['kind'], note?: string, facts?: Record<string, unknown>): void {
    this.events.push({ at: new Date().toISOString(), kind, ...(note !== undefined ? { note } : {}), ...(facts !== undefined ? { facts } : {}) });
    if (this.events.length > EVENT_LOG_MAX) this.events.shift();
  }

  /** Starts the clock of one loss episode (kept across the losses and restores inside it, ended by `finish`). */
  private armStuck(): void {
    if (this.stuckTimer !== null || this.o.onStuck === undefined) return;
    this.stuckTimer = setTimeout(() => {
      this.stuckTimer = null;
      if (this.stats.state === 'ok') return;
      const why = `no working picture ${Math.round((this.o.stuckMs ?? 20000) / 1000)} s after the loss (${this.stats.state}, ${this.stats.replacements} new context attempt(s), ${this.events.filter((e) => e.kind === 'replace-failed').length} refused)`;
      this.log('incomplete', `stuck: ${why}`);
      this.o.diag(`graphics: stuck, ${why}`);
      try { this.o.onStuck?.(why); } catch (err) { this.o.diag(`graphics: stuck handler failed: ${err instanceof Error ? err.message : String(err)}`); }
    }, this.o.stuckMs ?? 20000);
  }

  private cancel(): void {
    this.epoch++;
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
    if (this.lostTimer !== null) { clearTimeout(this.lostTimer); this.lostTimer = null; }
  }

  private lost(): void {
    // a loss while a rebuild was pending or running restarts it: the rebuild would have run against a dead context
    if (this.stats.state === 'settling' || this.stats.state === 'rebuilding') this.stats.restarts++;
    if (this.stats.state === 'ok') { this.since = this.now(); this.stats.attempts = 0; this.escalated = 0; }
    this.armStuck();
    this.cancel();
    this.stats.losses++;
    this.stats.state = 'lost';
    let facts: Record<string, unknown> | undefined;
    try { facts = this.o.lossFacts?.(); } catch (err) { facts = { error: err instanceof Error ? err.message : String(err) }; }
    this.log('lost', undefined, facts);
    try { this.o.onLost?.(); } catch (err) { this.o.diag(`graphics: loss handler failed: ${err instanceof Error ? err.message : String(err)}`); }
    const cascade = this.cascade.note(this.now());
    if (cascade !== null && this.o.onCascade !== undefined) {
      this.o.diag(`graphics: ${cascade.losses} context losses in ${(cascade.spanMs / 1000).toFixed(1)} s`);
      try { this.o.onCascade(cascade); } catch (err) { this.o.diag(`graphics: cascade handler failed: ${err instanceof Error ? err.message : String(err)}`); }
    }
    this.o.note(RESTORING_NOTE);
    this.o.diag('graphics: WebGL context lost');
    this.armNeverRestored();
  }

  /** No `restored` event inside the window: the context is not coming back, so a new one is made. Repeats (the new context can be refused too) until one is adopted. */
  private armNeverRestored(): void {
    const epoch = this.epoch;
    this.lostTimer = setTimeout(() => {
      if (epoch !== this.epoch || this.stats.state !== 'lost') return;
      this.lostTimer = null;
      const made = this.o.replaceContext?.() ?? false;
      this.stats.replacements++;
      this.log(made ? 'replaced' : 'replace-failed');
      this.o.diag(made ? `graphics: no restore after ${this.neverRestoredMs} ms, a new WebGL context was made` : 'graphics: no restore, and no new WebGL context could be made yet');
      if (!made) this.armNeverRestored();
    }, this.neverRestoredMs);
  }

  private restored(): void {
    this.stats.restores++;
    this.log('restored');
    if (this.stats.state === 'ok') { this.since = this.now(); this.stats.attempts = 0; } // a restore with no loss seen (a missed event): treat it as one
    this.armStuck();
    if (this.stats.state === 'settling' || this.stats.state === 'rebuilding') this.stats.restarts++;
    this.cancel();
    this.stats.state = 'settling';
    this.o.note(RESTORING_NOTE);
    const epoch = this.epoch;
    this.timer = setTimeout(() => this.run(epoch), this.settleMs);
  }

  /** The page became visible again: a context lost while hidden whose event was missed is picked up here. */
  reconcile(): void {
    const e = this.o.engine as unknown as EngineRestore;
    if (this.stats.state === 'ok' && e._gl.isContextLost()) this.lost();
  }

  private run(epoch: number): void {
    if (epoch !== this.epoch) return;
    this.timer = null;
    const e = this.o.engine as unknown as EngineRestore;
    if (e._gl.isContextLost()) { this.stats.state = 'lost'; this.armNeverRestored(); return; } // lost again in the settle window: wait for the next restore
    this.stats.state = 'rebuilding';
    this.stats.attempts++;
    const caps = readCaps(this.o.engine);
    this.stats.lastCaps = caps;
    for (const t of this.o.targets()) {
      try { t.rebuild(caps); } catch (err) {
        this.stats.failures++;
        this.o.diag(`graphics: rebuilding ${t.name} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    this.repaint();
    this.o.engine.wipeCaches(true);
    this.verify(epoch, this.now() + this.pendingTimeoutMs);
  }

  /**
   * Audits the engine at the GL level. Textures still loading are waited for (polled; Babylon re-decodes every KTX2 texture from the bytes it kept, which takes seconds at 4K),
   * with no other action taken while they are in flight. Once none is, anything wrong is repaired resource by resource and audited again; after `maxAttempts` the result is accepted
   * and the problems reported.
   */
  private verify(epoch: number, pendingDeadline: number): void {
    if (epoch !== this.epoch) return;
    const e = this.o.engine as unknown as EngineRestore;
    if (e._gl.isContextLost()) { this.stats.state = 'lost'; this.armNeverRestored(); return; }
    const audit = (this.o.audit ?? auditGpu)(this.o.engine, this.o.scene);
    this.stats.lastAudit = audit;
    if (audit.pending > 0 && this.now() < pendingDeadline) {
      this.timer = setTimeout(() => this.verify(epoch, pendingDeadline), 250);
      return;
    }
    if (audit.ok) { this.finish(); return; }
    const problems = audit.problems.map((p) => `${p.kind} ${p.what}`);
    this.o.diag(`graphics: audit found ${problems.length} problem(s) after attempt ${this.stats.attempts}${audit.pending > 0 ? ` (and ${audit.pending} texture(s) still loading)` : ''}: ${problems.join('; ')}`);
    if (this.stats.attempts >= this.maxAttempts) { this.finish(); return; }
    this.stats.attempts++;
    const fixed = audit.repair();
    this.repaint();
    this.o.engine.wipeCaches(true);
    this.o.diag(`graphics: rebuilt ${fixed} resource(s) one by one`);
    this.timer = setTimeout(() => this.verify(epoch, this.now() + this.pendingTimeoutMs), 250);
  }

  private repaint(): void {
    try { this.o.repaint?.(); } catch (err) {
      this.stats.failures++;
      this.o.diag(`graphics: repainting canvas textures failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** The first few things the audit still found wrong, for the log and the issue report. */
  private problemSummary(): string {
    const p = this.stats.lastAudit?.problems ?? [];
    return p.slice(0, 4).map((x) => `${x.kind} ${x.what}`).join('; ').slice(0, 400);
  }

  /**
   * The audit still reports problems after the passes it is allowed. Accepting that leaves a half-restored engine that reports 'ok': a fresh canvas and context is asked of the host
   * instead (the same path as a context that never comes back), at most `maxEscalations` times for one loss. False: not done (no host support, the limit reached, no context made).
   */
  private escalate(): boolean {
    if (this.escalated >= this.maxEscalations || this.o.replaceContext === undefined) return false;
    const why = this.problemSummary();
    const made = this.o.replaceContext();
    this.log(made ? 'replaced' : 'replace-failed', `audit still reports problems after ${this.stats.attempts} pass(es): ${why}`);
    if (!made) return false;
    this.escalated++;
    this.stats.replacements++;
    this.o.diag(`graphics: audit still reports problems after ${this.stats.attempts} pass(es), a new WebGL context was made: ${why}`);
    this.cancel();
    this.stats.state = 'lost';
    this.stats.attempts = 0;
    this.armNeverRestored();
    return true;
  }

  private finish(): void {
    if (this.stats.lastAudit?.ok === false && this.escalate()) return;
    if (this.stats.lastAudit?.ok === false && this.o.onIncomplete !== undefined) {
      const why = this.problemSummary();
      this.log('incomplete', why);
      this.o.diag(`graphics: recovery is incomplete, the audit still reports problems: ${why}`);
      // The host saves and reloads (a second or two); the recovery still ends here, so a save that fails leaves the game as it was, not stuck on "Restoring graphics".
      try { this.o.onIncomplete(why); } catch (err) { this.o.diag(`graphics: incomplete handler failed: ${err instanceof Error ? err.message : String(err)}`); }
    }
    if (this.stuckTimer !== null) { clearTimeout(this.stuckTimer); this.stuckTimer = null; }
    this.stats.state = 'ok';
    this.stats.recoveries++;
    this.stats.lastMs = Math.round(this.now() - this.since);
    const bad = this.stats.lastAudit?.ok === false;
    this.log('recovered', `${this.stats.attempts} pass(es), ${this.stats.lastMs} ms${bad ? `, audit still reports problems: ${this.problemSummary()}` : ''}`);
    this.o.note(null);
    this.o.diag(`graphics: restored in ${this.stats.lastMs} ms (${this.stats.attempts} pass${this.stats.attempts === 1 ? '' : 'es'}${bad ? `, audit still reports problems: ${this.problemSummary()}` : ''})`);
    this.o.onRecovered?.();
  }

  dispose(): void {
    this.cancel();
    if (this.stuckTimer !== null) { clearTimeout(this.stuckTimer); this.stuckTimer = null; }
    this.o.engine.onContextLostObservable.remove(this.subs.lost as never);
    this.o.engine.onContextRestoredObservable.remove(this.subs.restored as never);
    this.undoGuard();
    this.o.note(null);
  }
}

/**
 * Whether the render loop should draw this frame. A hidden page draws nothing (the sim carries on in its worker; the HUD is DOM): a hidden tab on a macOS virtual desktop keeps a
 * full-size GL context busy for nothing, and the GPU pressure that comes with it is what makes a context loss likelier. Frames also stop while the 3D view is being recovered.
 */
export class RenderGate {
  private hiddenNow: boolean;
  /** Frames the loop skipped, hidden or recovering (QA). */
  skipped = 0;
  /** Frames it drew. */
  drawn = 0;
  /** QA: true holds every frame back (a measurement draws its own, back to back, to time them without the display's refresh rate in the way). */
  hold = false;
  private readonly off: () => void;

  constructor(private readonly doc: { visibilityState: string; addEventListener(t: 'visibilitychange', cb: () => void): void; removeEventListener(t: 'visibilitychange', cb: () => void): void }, onVisible?: () => void) {
    this.hiddenNow = doc.visibilityState === 'hidden';
    const cb = (): void => {
      this.hiddenNow = this.doc.visibilityState === 'hidden';
      if (!this.hiddenNow) onVisible?.();
    };
    doc.addEventListener('visibilitychange', cb);
    this.off = () => doc.removeEventListener('visibilitychange', cb);
  }

  get hidden(): boolean { return this.hiddenNow; }

  /** Call once per loop tick; true: draw. */
  allow(recovering: boolean): boolean {
    if (this.hiddenNow || recovering || this.hold) { this.skipped++; return false; }
    this.drawn++;
    return true;
  }

  dispose(): void { this.off(); }
}
