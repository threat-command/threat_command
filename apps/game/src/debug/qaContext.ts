// QA hooks of the WebGL context-loss work (docs/client/context-loss.md): `__game.ctx` drives the browser's own `WEBGL_lose_context` extension, so scripts/context-loss-check.mjs can
// reproduce the report's sequences (quick repeated losses, a loss between a restore and Babylon's rebuild, a restore with fewer capabilities) against the real engine, and reads what
// the recovery did. Dev server only, like `__game`. Nothing here is used by the game.
import type { App } from '../app';
import type { ShroudLayer } from '../render/shroudLayer';
import { auditGpu, estimateGpuMemory } from '../render/gpuAudit';
import { readCaps } from '../render/graphicsRecovery';

interface LoseExt { loseContext(): void; restoreContext(): void }
interface GlWithHiding { getExtension(name: string): unknown; __genOrigGetExtension?: (name: string) => unknown; isContextLost(): boolean }

/** The extensions a context with fewer capabilities does not offer: the ones Babylon reads to decide whether a float or half-float target can be rendered to. */
export const FLOAT_RENDER_EXTENSIONS = ['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'WEBGL_color_buffer_float'];
/** Float render targets are gone but half-float ones remain (a context that renders 16-bit only). */
export const FLOAT32_RENDER_EXTENSIONS = ['EXT_color_buffer_float', 'WEBGL_color_buffer_float'];

export function contextHooks(app: App) {
  const engine = app.gs.engine;
  const gl = (): GlWithHiding => (engine as unknown as { _gl: GlWithHiding })._gl;
  // The extension object is taken while the context is alive (`getExtension` answers null on a lost one); a new context (the browser never restored the old one) has its own.
  let current: { gl: GlWithHiding; ext: LoseExt | null } = { gl: gl(), ext: gl().getExtension('WEBGL_lose_context') as LoseExt | null };
  let hidden: string[] = [];
  const injected: { orig?: unknown } = {};
  const hide = (g: GlWithHiding): void => {
    g.__genOrigGetExtension ??= g.getExtension.bind(g);
    const orig = g.__genOrigGetExtension;
    const names = new Set(hidden);
    g.getExtension = (n: string) => (names.has(n) ? null : orig(n));
  };
  const ext = (): LoseExt => {
    const g = gl();
    if (current.gl !== g) { current = { gl: g, ext: g.getExtension('WEBGL_lose_context') as LoseExt | null }; if (hidden.length > 0) hide(g); }
    if (current.ext === null) throw new Error('this browser has no WEBGL_lose_context');
    return current.ext;
  };
  const shroud = (): ShroudLayer | null => (app as unknown as { shroud: ShroudLayer | null }).shroud;
  return {
    /** `loseContext()`: the browser takes the context away. */
    lose: () => ext().loseContext(),
    /** `restoreContext()`: it gives one back (the same GL object, as a real restore does). */
    restore: () => ext().restoreContext(),
    /** The context offers none of these extensions from now on (the restored context has fewer capabilities); [] puts them back. */
    hideExtensions: (names: string[]) => {
      hidden = names;
      hide(gl());
    },
    /** QA: the recovery's next `n` audits that find nothing pending report a fault (an unrepairable one), as a context that cannot be brought back would. `0` takes the injection off. */
    failAudits: (n: number) => {
      const o = (app.recovery as unknown as { o: { audit?: (e: typeof engine, s: typeof app.gs.scene) => ReturnType<typeof auditGpu> } }).o;
      const base = (injected as { orig?: NonNullable<typeof o.audit> }).orig ?? o.audit ?? auditGpu;
      (injected as { orig?: typeof base }).orig = base;
      let left = n;
      o.audit = (e, sc) => {
        const a = base(e, sc);
        if (left <= 0 || a.pending > 0) return a;
        left--;
        return { ...a, ok: false, problems: [{ kind: 'program', what: 'qa: injected fault' }], repair: () => 0 };
      };
    },
    /** The lines the game's diagnostics panel holds (the recovery writes "graphics: ..." lines there: an audit that found problems, a repaint that failed). */
    diagnostics: (): string[] => [...(app as unknown as { diagnostics: string[] }).diagnostics],
    /** True while the 3D view is being recovered. */
    recovering: () => app.recovery.busy,
    /** What the recovery did and what the layers look like now. */
    state: () => {
      const s = shroud();
      const look = app.lookHost.report().subsystems.find((x) => x.id === 'shadows');
      return {
        recovery: { ...app.recovery.stats, lastAudit: app.recovery.stats.lastAudit === null ? null : { ok: app.recovery.stats.lastAudit.ok, problems: app.recovery.stats.lastAudit.problems } },
        canvasId: document.getElementById('scene') === app.gs.canvas,
        gate: { hidden: app.gate.hidden, drawn: app.gate.drawn, skipped: app.gate.skipped },
        caps: readCaps(engine),
        contextLost: gl().isContextLost(),
        shroud: s === null ? null : { builds: s.builds, packedDepth: s.packedDepth, depth: s.depthSize() },
        shadows: look?.counters ?? null,
        note: document.querySelector('.gfx-restoring')?.textContent ?? null,
        noteVisible: document.querySelector<HTMLElement>('.gfx-restoring')?.hidden === false,
        renderFrames: app.gs.scene.getFrameId(),
      };
    },
    /**
     * Textures the engine holds that nothing uses: in its cache, ready, with a GL object, and referenced by no scene texture, no material and no skin container. After a context loss
     * these were a second copy of every texture (700 MB after six recoveries); the check asserts there are none.
     */
    orphans: async () => {
      const eng = engine;
      const scene = app.gs.scene;
      // every await first: a frame that runs while this waits can make a unit (its skeleton's bone-matrix texture is a new internal texture), and one judged against a live set taken before it is a false orphan
      const containerTextures: { getInternalTexture?(): unknown }[] = [];
      for (const sk of (app as unknown as { skinTemplates: Map<string, { containers: Map<string, Promise<{ textures: { getInternalTexture?(): unknown }[] }>> }> }).skinTemplates.values()) {
        for (const p of sk.containers.values()) for (const t of (await p).textures) containerTextures.push(t);
      }
      const live = new Set<unknown>();
      const mark = (t: { getInternalTexture?(): unknown } | null | undefined): void => { const it = t?.getInternalTexture?.(); if (it) live.add(it); };
      for (const t of scene.textures) mark(t);
      // render targets (the shadow map and its depth, the shroud's depth map and post-process target) are held by their wrappers, not by a scene texture
      for (const w of (eng as unknown as { _renderTargetWrapperCache: { textures?: unknown[]; _depthStencilTexture?: unknown }[] })._renderTargetWrapperCache) {
        for (const t of w.textures ?? []) live.add(t);
        if (w._depthStencilTexture) live.add(w._depthStencilTexture);
      }
      for (const m of scene.materials) for (const t of m.getActiveTextures()) mark(t);
      for (const t of containerTextures) mark(t);
      const cache = (eng as unknown as { _internalTexturesCache: { isReady?: boolean; _hardwareTexture?: unknown; width?: number; format?: number; url?: string | null; _references?: number; samplingMode?: number; source?: number; label?: string }[] })._internalTexturesCache;
      // who holds an internal texture the live sets do not know: a skeleton's or a mesh's bone-matrix texture (a Texture that is not in scene.textures), and whether that Texture is registered
      const ownerOf = (it: unknown): string => {
        const sc = scene as unknown as { skeletons: { name: string; _transformMatrixTexture?: { getInternalTexture(): unknown } | null }[]; meshes: { name: string; _transformMatrixTexture?: { getInternalTexture(): unknown } | null; isDisposed(): boolean }[]; textures: unknown[] };
        for (const sk of sc.skeletons) { const bt = sk._transformMatrixTexture; if (bt && bt.getInternalTexture() === it) return `skeleton ${sk.name} (texture registered: ${sc.textures.includes(bt)})`; }
        for (const m of sc.meshes) { const bt = m._transformMatrixTexture; if (bt && bt.getInternalTexture() === it) return `mesh ${m.name} disposed ${m.isDisposed()} (texture registered: ${sc.textures.includes(bt)})`; }
        return 'none';
      };
      const orphans = cache.filter((t) => !live.has(t) && t.isReady === true && t._hardwareTexture);
      return { cache: cache.length, orphans: orphans.length, sample: orphans.slice(0, 5).map((t) => `${t.width} fmt ${t.format}`), detail: orphans.slice(0, 80).map((t) => ({ url: (t.url ?? '').slice(-30), src: t.source ?? null, owner: ownerOf(t), stack: ((t._hardwareTexture as { __stack?: string } | null)?.__stack ?? '').slice(0, 700), label: (t.label ?? '').slice(0, 40), refs: t._references ?? null, sm: t.samplingMode ?? null, fmt: t.format ?? null, w: t.width ?? null, twins: cache.filter((o) => o !== t && o.url === t.url && o.url).map((o) => ({ live: live.has(o), refs: o._references ?? null, sm: o.samplingMode ?? null, fmt: o.format ?? null, w: o.width ?? null, ready: o.isReady ?? null })) })) };
    },
    /** Chrome blanks a canvas that lives in GPU memory when the GPU process is reset: this does the same to every canvas-drawn texture (clears its canvas and uploads it). Returns how many. */
    blankCanvases: () => {
      let n = 0;
      for (const t of app.gs.scene.textures) {
        const d = t as unknown as { getContext?(): CanvasRenderingContext2D; getSize?(): { width: number; height: number }; update?(): void };
        if (typeof d.getContext !== 'function' || typeof d.getSize !== 'function' || typeof d.update !== 'function') continue;
        const { width, height } = d.getSize();
        d.getContext().clearRect(0, 0, width, height);
        d.update();
        n++;
      }
      app.minimap.blankKeptCanvases(); // the minimap's baked terrain and fog canvases go the same way
      return n;
    },
    /** The sum of the bytes of the minimap's baked terrain canvas (0: blank, -1: none). */
    minimapTerrainSum: () => app.minimap.terrainSum(),
    /** What each canvas-drawn texture's canvas holds right now: the sum of its bytes (0 = blank). */
    paintedSums: () => app.gs.scene.textures.flatMap((t) => {
      const d = t as unknown as { name: string; getContext?(): CanvasRenderingContext2D; getSize?(): { width: number; height: number } };
      if (typeof d.getContext !== 'function' || typeof d.getSize !== 'function') return [];
      const { width, height } = d.getSize();
      const px = d.getContext().getImageData(0, 0, width, height).data;
      let sum = 0;
      for (let i = 0; i < px.length; i++) sum += px[i] as number;
      return [{ name: d.name, sum }];
    }),
    /** The GL-level audit: every texture, buffer, framebuffer and program the engine holds, asked of the context. */
    audit: () => {
      const a = auditGpu(engine, app.gs.scene, { extraLive: () => (app as unknown as { containerTextures(): never[] }).containerTextures() });
      return { ok: a.ok, checked: a.checked, problems: a.problems };
    },
    /** The GPU memory the engine holds (Babylon's texture cache, render targets, buffers). */
    memory: () => estimateGpuMemory(engine, app.gs.scene, { width: app.gs.canvas.width, height: app.gs.canvas.height }, app.gs.preserveDrawingBuffer),
  };
}
