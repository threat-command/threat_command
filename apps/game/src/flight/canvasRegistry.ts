// Owner: render. Every canvas the page makes a rendering context on, and every WebGL context among them (docs/client/context-loss.md, "The flight recorder"): what the canvas is for, how
// big it is, when its context was made and when it was lost. The browser keeps about 16 WebGL contexts per page and drops the oldest past that, sometimes with no event to the page, so a
// context is also found lost by asking it (`poll`). Holds weak references only: a canvas the page let go of is not kept alive, and is counted as collected.
//
// The page's `getContext` is wrapped once (`installCanvasTracking`); what it returns is untouched.
import type { FlightCanvasRole, FlightContext } from '@threat-command/client/report/model';

/** What a canvas is for, set where it is made (`markCanvas`). */
const roles = new WeakMap<object, string>();

/** Says what a canvas is for. Cheap; call it where the canvas is created. Returns the canvas. */
export function markCanvas<T extends object>(canvas: T, role: string): T {
  roles.set(canvas, role);
  return canvas;
}

/** The role a canvas was marked with, if any. */
export const roleOfCanvas = (canvas: unknown): string | null => (typeof canvas === 'object' && canvas !== null ? roles.get(canvas) ?? null : null);

export interface CanvasLike {
  id?: string;
  className?: unknown;
  width: number;
  height: number;
  isConnected?: boolean;
  parentElement?: CanvasLike | null;
}

export interface GlLike { isContextLost(): boolean }

interface Entry {
  id: number;
  ref: WeakRef<object>;
  /** The WebGL context, if this canvas has one. */
  gl: WeakRef<GlLike> | null;
  api: string;
  role: string;
  site: string | undefined;
  madeAtMs: number;
  lostAtMs: number | null;
  restoredAtMs: number | null;
  silent: boolean;
  forced: boolean;
  probe: boolean;
  statusMessage: string | null;
  lastW: number;
  lastH: number;
}

const GL_APIS = new Set(['webgl', 'webgl2', 'experimental-webgl']);
const MAX_ENTRIES = 400;
/** Guesses at a role for a canvas nobody marked, from its id/class and its ancestors'. */
const GUESS: [RegExp, string][] = [[/minimap/i, 'minimap'], [/cameo|queue|button/i, 'cameo'], [/preview/i, 'preview'], [/shell|menu|screen/i, 'shell']];

export function guessRole(c: CanvasLike): string | null {
  if (c.id === 'scene') return 'main-view';
  let n: CanvasLike | null | undefined = c;
  for (let i = 0; i < 5 && n !== null && n !== undefined; i++, n = n.parentElement) {
    const text = `${n.id ?? ''} ${typeof n.className === 'string' ? n.className : ''}`;
    for (const [re, role] of GUESS) if (re.test(text)) return role;
  }
  return null;
}

/** The first stack line outside the recorder: where an unmarked canvas was made. */
function creationSite(): string | undefined {
  const stack = new Error().stack;
  if (stack === undefined) return undefined;
  const line = stack.split('\n').slice(1).find((l) => !/flight\/|canvasRegistry|getContext/.test(l));
  return line?.trim().replace(/^at\s+/, '').slice(0, 140);
}

export class CanvasRegistry {
  private readonly entries: Entry[] = [];
  private readonly byCanvas = new WeakMap<object, Entry>();
  private nextId = 1;
  /** Canvases that had a context made and are gone (collected) or were dropped to stay under the cap. */
  collected = 0;
  created = 0;
  /** Called with a context's entry id when it is first seen lost (an event, or found by `poll`). */
  onLost: ((ctx: FlightContext, via: 'event' | 'poll') => void) | null = null;
  onMade: ((ctx: FlightContext) => void) | null = null;
  /** The new WebGL context object itself and its entry id, for the recorder to instrument (not called for the recorder's own probes). */
  onGlObject: ((gl: Record<string, unknown>, id: number, api: string) => void) | null = null;
  /** True while the recorder makes its own throwaway context, so it is not counted. */
  private probing = false;

  constructor(private readonly now: () => number) {}

  /** A rendering context was handed out for `canvas`. `ctx` is the context object (only WebGL ones are kept for polling). */
  noteContext(canvas: object, api: string, ctx: unknown): void {
    if (this.byCanvas.has(canvas)) return; // asked for again: the same context
    const c = canvas as CanvasLike;
    const isGl = GL_APIS.has(api) && ctx !== null && typeof ctx === 'object';
    const tagged = roles.get(canvas);
    const guessed = tagged ?? guessRole(c);
    const e: Entry = {
      id: this.nextId++, ref: new WeakRef(canvas), gl: isGl ? new WeakRef(ctx as GlLike) : null, api, role: this.probing ? 'probe' : guessed ?? 'untagged',
      site: guessed === null && !this.probing ? creationSite() : undefined, madeAtMs: this.now(), lostAtMs: null, restoredAtMs: null, silent: false, forced: false,
      probe: this.probing, statusMessage: null, lastW: c.width, lastH: c.height,
    };
    this.byCanvas.set(canvas, e);
    this.entries.push(e);
    this.created++;
    if (this.entries.length > MAX_ENTRIES) {
      // the oldest 2D canvas goes, never a WebGL context: 22,000 icon canvases once pushed the game's only context out of the list, and the report said "no loss, 0 contexts"
      const i = this.entries.findIndex((x) => x.gl === null);
      this.entries.splice(i < 0 ? 0 : i, 1);
      this.collected++;
    }
    if (isGl && !e.probe) {
      try { this.onGlObject?.(ctx as Record<string, unknown>, e.id, api); } catch { /* instrumenting never breaks the page */ }
      this.onMade?.(this.toContext(e, true));
    }
  }

  /** The tag may be set after the context was made (a canvas marked later): the role follows it. */
  retag(canvas: object): void {
    const e = this.byCanvas.get(canvas);
    const r = roles.get(canvas);
    if (e !== undefined && r !== undefined && !e.probe) { e.role = r; e.site = undefined; }
  }

  /** The entry of the context `ctx` belongs to (for hooks that only have the context). */
  entryOfGl(ctx: unknown): number | null {
    for (const e of this.entries) if (e.gl?.deref() === ctx) return e.id;
    return null;
  }

  markForced(id: number): void { const e = this.entries.find((x) => x.id === id); if (e !== undefined) e.forced = true; }

  /** A `webglcontextlost` / `webglcontextrestored` event on `canvas`. */
  noteEvent(type: 'lost' | 'restored', canvas: object, statusMessage = ''): void {
    const e = this.byCanvas.get(canvas);
    if (e === undefined || e.probe) return;
    const t = this.now();
    if (type === 'lost') {
      if (e.statusMessage === null && statusMessage !== '') e.statusMessage = statusMessage;
      if (e.lostAtMs === null) { e.lostAtMs = t; this.onLost?.(this.toContext(e, false), 'event'); }
    } else e.restoredAtMs = t;
  }

  /** Asks every context whether it is lost. Finds the ones the browser took away without telling the page. */
  poll(): void {
    for (const e of this.entries) {
      if (e.gl === null || e.probe || e.lostAtMs !== null) continue;
      const gl = e.gl.deref();
      let lost = false;
      try { lost = gl !== undefined && gl.isContextLost(); } catch { lost = false; }
      if (lost) { e.lostAtMs = this.now(); e.silent = true; this.onLost?.(this.toContext(e, false), 'poll'); }
    }
  }

  /** Runs `make` (which creates the recorder's own throwaway canvas and context) with the registry not counting it. */
  whileProbing<T>(make: () => T): T {
    this.probing = true;
    try { return make(); } finally { this.probing = false; }
  }

  /** WebGL contexts not yet seen lost whose canvas is still around: what the browser's limit counts. */
  liveGl(): number {
    let n = 0;
    for (const e of this.entries) if (e.gl !== null && !e.probe && e.lostAtMs === null && e.ref.deref() !== undefined) n++;
    return n;
  }

  private toContext(e: Entry, refreshSize: boolean): FlightContext {
    const canvas = e.ref.deref() as CanvasLike | undefined;
    if (refreshSize && canvas !== undefined) { e.lastW = canvas.width; e.lastH = canvas.height; }
    let lostNow = e.lostAtMs !== null;
    if (!lostNow && e.gl !== null) { try { lostNow = e.gl.deref()?.isContextLost() === true; } catch { lostNow = false; } }
    return {
      id: e.id, api: e.api, role: e.role, ...(e.site !== undefined ? { site: e.site } : {}), madeAtMs: Math.round(e.madeAtMs), lostAtMs: e.lostAtMs === null ? null : Math.round(e.lostAtMs),
      restoredAtMs: e.restoredAtMs === null ? null : Math.round(e.restoredAtMs), lostNow, silent: e.silent, forced: e.forced, statusMessage: e.statusMessage,
      canvasW: canvas === undefined ? e.lastW : canvas.width, canvasH: canvas === undefined ? e.lastH : canvas.height,
    };
  }

  /** Every WebGL context the page made (not the probes'), oldest first. A context whose canvas was collected stays listed. */
  glContexts(): FlightContext[] {
    return this.entries.filter((e) => e.gl !== null && !e.probe).map((e) => this.toContext(e, true));
  }

  /** The facts `classifyLoss` reads. */
  facts(): { id: number; role: string; madeAtMs: number; lostAtMs: number | null; forced: boolean; probe: boolean }[] {
    return this.entries.filter((e) => e.gl !== null).map((e) => ({ id: e.id, role: e.role, madeAtMs: e.madeAtMs, lostAtMs: e.lostAtMs, forced: e.forced, probe: e.probe }));
  }

  /** Per role: how many canvases were made, how many are still around, how many hold WebGL, and their size in megapixels (backing stores are 4 bytes a pixel). */
  roleSummary(): { alive: number; collected: number; roles: FlightCanvasRole[] } {
    const by = new Map<string, FlightCanvasRole>();
    let alive = 0;
    let gone = this.collected;
    for (const e of this.entries) {
      if (e.probe) continue;
      const row = by.get(e.role) ?? { role: e.role, created: 0, alive: 0, gl: 0, twoD: 0, megapixels: 0 };
      by.set(e.role, row);
      row.created++;
      if (e.gl !== null) row.gl++; else row.twoD++;
      const c = e.ref.deref() as CanvasLike | undefined;
      if (c === undefined) { gone++; continue; }
      row.alive++;
      alive++;
      row.megapixels += (c.width * c.height) / 1e6;
    }
    const roles = [...by.values()].map((r) => ({ ...r, megapixels: Math.round(r.megapixels * 100) / 100 })).sort((a, b) => b.megapixels - a.megapixels);
    return { alive, collected: gone, roles };
  }
}

type GetContext = (this: unknown, kind: string, ...rest: unknown[]) => unknown;

/** Wraps `HTMLCanvasElement.prototype.getContext` and `OffscreenCanvas.prototype.getContext` (when present) once. Returns false where there is no canvas class. */
export function installCanvasTracking(reg: CanvasRegistry, g: Record<string, unknown> = globalThis as unknown as Record<string, unknown>): boolean {
  const wrapProto = (cls: unknown): boolean => {
    const proto = (cls as { prototype?: { getContext?: GetContext; __genTracked?: boolean } } | undefined)?.prototype;
    if (proto === undefined || typeof proto.getContext !== 'function' || proto.__genTracked === true) return false;
    const original = proto.getContext;
    proto.getContext = function (this: unknown, kind: string, ...rest: unknown[]): unknown {
      const ctx = original.call(this, kind, ...rest);
      if (ctx !== null && typeof this === 'object' && this !== null) reg.noteContext(this, kind, ctx);
      return ctx;
    };
    proto.__genTracked = true;
    return true;
  };
  const a = wrapProto(g.HTMLCanvasElement);
  wrapProto(g.OffscreenCanvas);
  return a;
}
