// QA hooks of the per-frame cost work (docs/client/context-loss.md, "Frame cost"): `__game.perf` builds a heavy battle, turns each costly part of the frame on and off, and measures
// what a frame costs (frame interval, CPU time in `scene.render`, draw calls, the GPU timer where the browser offers one). Dev server only, like `__game`; nothing here is used by the game.
import { Effect, PostProcess } from '@babylonjs/core';
import type { App } from '../app';
import { gpuInfo } from '../render/gpuAudit';

export interface PerfSample {
  frames: number;
  /** Interval between frames, ms: median, 95th percentile, worst. */
  frameMs: { p50: number; p95: number; max: number; mean: number };
  /** CPU time spent inside `scene.render()`, ms a frame. */
  renderCpuMs: number;
  /** GPU time per frame from `EXT_disjoint_timer_query`, ms; null when the browser does not offer it. */
  gpuMs: number | null;
  drawCalls: number;
  activeMeshes: number;
  activeIndices: number;
  render: { width: number; height: number };
  renderScale: number;
  tick: number;
  /** Look counters of the parts that cost frame time. */
  look: Record<string, Record<string, number>>;
}

const pct = (sorted: number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
const r2 = (n: number): number => Math.round(n * 100) / 100;

export function perfHooks(app: App) {
  const gs = app.gs;
  const engine = gs.engine as unknown as { _drawCalls: { current: number }; gpuFrameTimeCounter?: { current: number }; enableGPUTimingMeasurements: boolean; getGlInfo(): { renderer: string; vendor: string } };
  const scene = gs.scene;
  let gpuOn = false;
  let burnPass: unknown = null;
  return {
    /** Turns the GPU timer on (the browser may not offer it); reads come from `measure`. */
    gpuTimer: (on: boolean) => { engine.enableGPUTimingMeasurements = on; gpuOn = on; return engine.enableGPUTimingMeasurements; },
    /** The parts of a frame that cost something, each switchable on its own. */
    set: (o: { renderScale?: number; shadows?: boolean; particles?: number; post?: boolean; fx?: boolean }) => {
      if (o.renderScale !== undefined) gs.setRenderScale(o.renderScale);

      const lod = app.lookHost.currentLod;
      if (o.shadows !== undefined || o.particles !== undefined) app.lookHost.setLod({ ...lod, ...(o.shadows !== undefined ? { useShadowVolumes: o.shadows } : {}), ...(o.particles !== undefined ? { maxParticleCount: o.particles } : {}) });
      if (o.post !== undefined) {
        const shroud = (app as unknown as { shroud: { post: never } | null }).shroud;
        const cam = gs.camera as unknown as { attachPostProcess(p: unknown): void; detachPostProcess(p: unknown): void; _postProcesses: unknown[] };
        if (shroud !== null) { if (o.post && !cam._postProcesses.includes(shroud.post)) cam.attachPostProcess(shroud.post); if (!o.post) cam.detachPostProcess(shroud.post); }
      }
    },
    /**
     * A slower GPU, emulated: a full-screen pass whose fragment shader does `iterations` rounds of arithmetic a pixel, so its cost follows the render size exactly as a fill-bound GPU's
     * frame does. 0 removes it. This machine's GPU draws the 2050 battle at 4548 x 2598 in a few milliseconds; the governor needs a frame it cannot manage to be shown working.
     */
    burn: (iterations: number) => {
      const cam = gs.camera as unknown as { attachPostProcess(p: unknown): void; detachPostProcess(p: unknown): void };
      if (burnPass !== null) { cam.detachPostProcess(burnPass); (burnPass as { dispose(): void }).dispose(); burnPass = null; }
      if (iterations <= 0) return;
      Effect.ShadersStore['qaBurnFragmentShader'] = `precision highp float; varying vec2 vUV; uniform sampler2D textureSampler; uniform float n;
        void main(void) { vec4 c = texture2D(textureSampler, vUV); float a = 0.0; for (int i = 0; i < 4096; i++) { if (float(i) >= n) break; a += sin(float(i) * 0.37 + vUV.x * 91.0) * cos(vUV.y * 57.0 + a); } gl_FragColor = vec4(c.rgb + vec3(a * 1e-6), c.a); }`;
      const pp = new PostProcess('qaBurn', 'qaBurn', ['n'], null, 1.0, gs.camera, 1, gs.engine, false);
      pp.onApply = (effect) => { effect.setFloat('n', iterations); };
      burnPass = pp;
    },
    /** Spawns `n` units a side (infantry and vehicles) in front of the camera and sends the two groups at each other: a heavy fight in view. Returns the ids. */
    battle: (n: number, templates: string[] = ['u2050.Levy', 'u2050.Bison']) => {
      const cam = (app as unknown as { cam: { x: number; y: number } }).cam;
      const ids: number[] = [];
      for (let i = 0; i < n; i++) {
        for (const side of [1, 2] as const) {
          const t = templates[i % templates.length] as string;
          const dx = (side === 1 ? -1 : 1) * (25 + (i % 8) * 9);
          const dy = (Math.floor(i / 8) - n / 16) * 11;
          app.client.command({ type: 'debug.spawn', player: 1, template: t, owner: side, pos: { x: cam.x + dx, y: cam.y + dy, z: 0 }, yaw: side === 1 ? 0 : Math.PI } as never);
        }
      }
      void ids;
    },
    /** Orders every unit of both sides to attack-move to the other side's start. */
    engage: () => {
      const cam = (app as unknown as { cam: { x: number; y: number } }).cam;
      const objs = [...app.client.store.cur.values()].filter((p) => !(app.client.catalog.get(p.template)?.kinds ?? []).includes('STRUCTURE') && (p.owner === 1 || p.owner === 2) && !p.dead);
      for (const owner of [1, 2]) {
        const mine = objs.filter((o) => o.owner === owner).map((o) => o.id);
        if (mine.length > 0) app.client.command({ type: 'attackMove', player: owner, objects: mine, to: { x: cam.x + (owner === 1 ? 40 : -40), y: cam.y } } as never);
      }
    },
    /** Frame cost over `frames` rendered frames. */
    measure: (frames = 120): Promise<PerfSample> => new Promise((resolve) => {
      const times: number[] = [];
      let cpu = 0;
      let draws = 0;
      let meshes = 0;
      let indices = 0;
      let gpu = 0;
      let gpuN = 0;
      let t0 = 0;
      let prevDraws = engine._drawCalls.current;
      let last = 0;
      let n = 0;
      const before = scene.onBeforeRenderObservable.add(() => { t0 = performance.now(); });
      const after = scene.onAfterRenderObservable.add(() => {
        const now = performance.now();
        cpu += now - t0;
        if (last > 0) times.push(now - last);
        last = now;
        const dc = engine._drawCalls.current;
        draws += dc >= prevDraws ? dc - prevDraws : dc; // the counter accumulates between its own resets: the difference is this frame's
        prevDraws = dc;
        meshes += scene.getActiveMeshes().length;
        indices += scene.getActiveIndices();
        const g = engine.gpuFrameTimeCounter?.current ?? 0;
        if (gpuOn && g > 0) { gpu += g * 1e-6; gpuN++; }
        if (++n >= frames) {
          scene.onBeforeRenderObservable.remove(before);
          scene.onAfterRenderObservable.remove(after);
          const sorted = [...times].sort((a, b) => a - b);
          const look: PerfSample['look'] = {};
          for (const s of app.lookHost.report().subsystems) if (['shadows', 'particles', 'fx', 'decals', 'tracks'].some((k) => s.id.includes(k))) look[s.id] = s.counters;
          resolve({
            frames: n, frameMs: { p50: r2(pct(sorted, 0.5)), p95: r2(pct(sorted, 0.95)), max: r2(sorted.at(-1) ?? 0), mean: r2(times.reduce((a, b) => a + b, 0) / Math.max(1, times.length)) },
            renderCpuMs: r2(cpu / n), gpuMs: gpuN === 0 ? null : r2(gpu / gpuN), drawCalls: Math.round(draws / n), activeMeshes: Math.round(meshes / n), activeIndices: Math.round(indices / n),
            render: { width: engine_getRenderWidth(app), height: engine_getRenderHeight(app) }, renderScale: gs.renderScale, tick: app.client.store.tick, look,
          });
        }
      });
    }),
    /**
     * Frame cost without the display's refresh rate in the way: the loop's own frames are held back and `frames` frames are drawn back to back, each followed by `gl.finish()` so the
     * time includes the GPU finishing it. Where `measure` shows 16.7 ms on a fast GPU whatever is switched on, this shows what each part costs.
     */
    sync: async (frames = 40) => {
      const gl = (gs.engine as unknown as { _gl: WebGL2RenderingContext })._gl;
      app.gate.hold = true;
      try {
        await new Promise((r) => setTimeout(r, 120));
        const times: number[] = [];
        let draws = 0;
        for (let i = 0; i < frames + 5; i++) {
          const t = performance.now();
          const before = engine._drawCalls.current;
          scene.render();
          gl.finish();
          const dt = performance.now() - t;
          if (i >= 5) { times.push(dt); const dc = engine._drawCalls.current; draws += dc >= before ? dc - before : dc; }
          if (i % 10 === 9) await new Promise((r) => setTimeout(r, 0));
        }
        const sorted = [...times].sort((a, b) => a - b);
        return { frames, ms: { mean: r2(times.reduce((a, b) => a + b, 0) / times.length), p50: r2(pct(sorted, 0.5)), p95: r2(pct(sorted, 0.95)) }, drawCalls: Math.round(draws / frames), render: { width: gs.engine.getRenderWidth(), height: gs.engine.getRenderHeight() } };
      } finally {
        app.gate.hold = false;
      }
    },
    /** Where the browser says the GPU is (`WEBGL_debug_renderer_info`), or what Babylon read. */
    gpuInfo: () => gpuInfo(app.gs.engine),
  };
}

function engine_getRenderWidth(app: App): number { return app.gs.engine.getRenderWidth(); }
function engine_getRenderHeight(app: App): number { return app.gs.engine.getRenderHeight(); }
