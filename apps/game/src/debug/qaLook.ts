// Owner: P0 (Look milestone phase 0), frozen after it. The QA harness of the look pass (docs/plans/milestone-look.md sections 7 and 8): `__game.bench()`, `__game.probe(points)`,
// `__game.capture()` and `__game.look()`, behind the URL parameters of `@threat-command/client/look/params` (`?bench=look`, `?res=`, `?lod=`, `?look=`, `?freeze=`, `?cam=`).
//
//   probe(points)  the RGBA of canvas pixels at the render size, for the relations of `@threat-command/client/look/probe`
//   capture()      the frame as a PNG data URL at the exact render size (no browser chrome: it is not a screenshot of the window)
//   look()         the LookHost report: subsystems, owner, milliseconds per frame, counters, switches, events seen
//   bench(opts)    frame times for `seconds` through requestAnimationFrame deltas plus Babylon's SceneInstrumentation; a run during which the tab was hidden is rejected
import { EngineInstrumentation, SceneInstrumentation } from '@babylonjs/core';
import type { Engine, Scene } from '@babylonjs/core';
import type { Rgba } from '@threat-command/client/look/probe';
import type { LookHost, LookReport } from '../look/host';
import type { UiHost } from '../ui/host';

export interface ProbeResult { width: number; height: number; pixels: Rgba[] }

/** Reads the RGBA of canvas pixels (the engine keeps no drawing buffer between frames, so the hooks draw one frame in the same task first). Points outside the frame are clamped to it. */
export function probePixels(canvas: HTMLCanvasElement, points: readonly { x: number; y: number }[]): ProbeResult {
  const width = canvas.width;
  const height = canvas.height;
  const copy = document.createElement('canvas');
  copy.width = width;
  copy.height = height;
  const ctx = copy.getContext('2d', { willReadFrequently: true });
  if (ctx === null) throw new Error('probe: no 2d context');
  ctx.drawImage(canvas, 0, 0);
  const data = ctx.getImageData(0, 0, width, height).data;
  const pixels = points.map((p) => {
    const x = Math.min(width - 1, Math.max(0, Math.round(p.x)));
    const y = Math.min(height - 1, Math.max(0, Math.round(p.y)));
    const i = (y * width + x) * 4;
    return [data[i] as number, data[i + 1] as number, data[i + 2] as number, data[i + 3] as number] as Rgba;
  });
  return { width, height, pixels };
}

export function capturePng(canvas: HTMLCanvasElement): { width: number; height: number; dataUrl: string } {
  return { width: canvas.width, height: canvas.height, dataUrl: canvas.toDataURL('image/png') };
}

export interface BenchOptions { seconds?: number; warmupSeconds?: number }
export interface BenchResult {
  ok: boolean;
  /** Why the run was rejected (`hidden`: the tab was not visible at some point). */
  rejected: string | null;
  res: { width: number; height: number };
  devicePixelRatio: number;
  seconds: number;
  frames: number;
  fpsMean: number;
  fpsMedian: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  /** Babylon's CPU time of the scene render and of the active-mesh evaluation, mean per frame (SceneInstrumentation). */
  sceneFrameMs: number;
  renderMs: number;
  drawCalls: number;
  activeMeshes: number;
  /** `EngineInstrumentation.gpuFrameTimeCounter` mean per frame in ms, or null where `EXT_disjoint_timer_query_webgl2` is missing. */
  gpuMs: number | null;
  look: LookReport | null;
  tick: number;
}

const percentile = (sorted: readonly number[], q: number): number => (sorted.length === 0 ? 0 : (sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] as number));

/** Records `seconds` of render frames (after a warm-up) and summarises them. */
export function runBench(scene: Scene, engine: Engine, host: LookHost | null, tick: () => number, opts: BenchOptions = {}): Promise<BenchResult> {
  const seconds = opts.seconds ?? 30;
  const warm = opts.warmupSeconds ?? 2;
  const sceneInst = new SceneInstrumentation(scene);
  sceneInst.captureFrameTime = true;
  sceneInst.captureRenderTime = true;
  sceneInst.captureActiveMeshesEvaluationTime = true;
  const engineInst = new EngineInstrumentation(engine);
  engineInst.captureGPUFrameTime = true;
  return new Promise((resolve) => {
    const deltas: number[] = [];
    let hidden = document.visibilityState !== 'visible';
    let last = performance.now();
    const t0 = last;
    let draws = 0;
    let meshes = 0;
    let frameMs = 0;
    let renderMs = 0;
    let gpuMs = 0;
    let gpuN = 0;
    let n = 0;
    const onVisibility = (): void => { if (document.visibilityState !== 'visible') hidden = true; };
    document.addEventListener('visibilitychange', onVisibility);
    const step = (now: number): void => {
      if (document.visibilityState !== 'visible') hidden = true;
      const elapsed = (now - t0) / 1000;
      if (elapsed >= warm) {
        deltas.push(now - last);
        draws += sceneInst.drawCallsCounter.current;
        meshes += scene.getActiveMeshes().length;
        frameMs += sceneInst.frameTimeCounter.current;
        renderMs += sceneInst.renderTimeCounter.current;
        if (engineInst.gpuFrameTimeCounter.current > 0) { gpuMs += engineInst.gpuFrameTimeCounter.current * 1e-6; gpuN++; }
        n++;
      }
      last = now;
      if (elapsed < warm + seconds) { requestAnimationFrame(step); return; }
      document.removeEventListener('visibilitychange', onVisibility);
      const sorted = [...deltas].sort((a, b) => a - b);
      const median = percentile(sorted, 0.5);
      const total = deltas.reduce((a, b) => a + b, 0);
      const res = { width: engine.getRenderWidth(), height: engine.getRenderHeight() };
      const result: BenchResult = {
        ok: !hidden && n > 0, rejected: hidden ? 'hidden' : n === 0 ? 'no frames' : null, res, devicePixelRatio: window.devicePixelRatio, seconds, frames: n,
        fpsMean: round(total === 0 ? 0 : (n * 1000) / total), fpsMedian: round(median === 0 ? 0 : 1000 / median), p95Ms: round(percentile(sorted, 0.95)), p99Ms: round(percentile(sorted, 0.99)),
        maxMs: round(sorted.at(-1) ?? 0), sceneFrameMs: round(n === 0 ? 0 : frameMs / n), renderMs: round(n === 0 ? 0 : renderMs / n), drawCalls: round(n === 0 ? 0 : draws / n),
        activeMeshes: round(n === 0 ? 0 : meshes / n), gpuMs: gpuN === 0 ? null : round(gpuMs / gpuN), look: host === null ? null : host.report(), tick: tick(),
      };
      sceneInst.dispose();
      engineInst.dispose();
      resolve(result);
    };
    requestAnimationFrame(step);
  });
}

const round = (v: number): number => Math.round(v * 100) / 100;

export interface QaLookHandles {
  canvas: HTMLCanvasElement;
  scene: Scene;
  engine: Engine;
  host: LookHost | null;
  ui: UiHost | null;
  tick(): number;
}

/** The functions `main.ts` puts on `window.__game` (dev server only). */
export function qaLookHooks(h: QaLookHandles): {
  probe(points: { x: number; y: number }[]): ProbeResult;
  capture(): { width: number; height: number; dataUrl: string };
  look(): (LookReport & { ui: ReturnType<UiHost['report']> | null }) | null;
  bench(opts?: BenchOptions): Promise<BenchResult>;
} {
  return {
    probe: (points) => { h.scene.render(); return probePixels(h.canvas, points); },
    capture: () => { h.scene.render(); return capturePng(h.canvas); },
    look: () => (h.host === null ? null : { ...h.host.report(), ui: h.ui?.report() ?? null }),
    bench: (opts) => runBench(h.scene, h.engine, h.host, h.tick, opts),
  };
}
