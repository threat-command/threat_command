// Owner: render. What a frame costs, kept as a running average for the issue report and the QA hooks: CPU time inside `scene.render()`, draw calls, meshes and indices drawn, and the GPU
// time of the frame where the browser offers a timer query (`EXT_disjoint_timer_query`; Chromium switches it off by default, so it is often null and the report says so).
import type { Engine, Scene } from '@babylonjs/core';

export interface FrameCost {
  frames: number;
  cpuMs: number;
  /** GPU time per frame, ms; null when the browser offers no timer query. */
  gpuMs: number | null;
  drawCalls: number;
  activeMeshes: number;
  activeIndices: number;
}

interface EngineWithCounters {
  _drawCalls: { current: number };
  gpuFrameTimeCounter?: { current: number };
  enableGPUTimingMeasurements: boolean;
}

export class FrameCostMeter {
  private readonly e: EngineWithCounters;
  private t0 = 0;
  private prevDraws = 0;
  private cpu = 0;
  private draws = 0;
  private meshes = 0;
  private indices = 0;
  private gpu: number | null = null;
  private n = 0;
  private readonly subs: unknown[] = [];
  /** The last frame's own numbers, not the running average (the flight recorder writes one line a frame from them). */
  lastCpuMs = 0;
  lastDraws = 0;
  lastIndices = 0;

  constructor(engine: Engine, private readonly scene: Scene) {
    this.e = engine as unknown as EngineWithCounters;
    this.e.enableGPUTimingMeasurements = true; // a no-op where the browser has no timer query
    this.prevDraws = this.e._drawCalls.current;
    this.subs.push(scene.onBeforeRenderObservable.add(() => { this.t0 = performance.now(); }));
    this.subs.push(scene.onAfterRenderObservable.add(() => this.after()));
  }

  private after(): void {
    const k = 0.05; // about the last 20 frames
    const mix = (old: number, v: number): number => (this.n === 0 ? v : old + (v - old) * k);
    const dc = this.e._drawCalls.current;
    const draws = dc >= this.prevDraws ? dc - this.prevDraws : dc; // the counter accumulates between its own resets
    this.prevDraws = dc;
    this.lastCpuMs = performance.now() - this.t0;
    this.lastDraws = draws;
    this.cpu = mix(this.cpu, this.lastCpuMs);
    this.draws = mix(this.draws, draws);
    this.meshes = mix(this.meshes, this.scene.getActiveMeshes().length);
    this.lastIndices = this.scene.getActiveIndices();
    this.indices = mix(this.indices, this.lastIndices);
    const g = this.e.gpuFrameTimeCounter?.current ?? 0;
    if (g > 0) this.gpu = this.gpu === null ? g * 1e-6 : this.gpu + (g * 1e-6 - this.gpu) * k;
    this.n++;
  }

  snapshot(): FrameCost {
    const r = (v: number): number => Math.round(v * 100) / 100;
    return { frames: this.n, cpuMs: r(this.cpu), gpuMs: this.gpu === null ? null : r(this.gpu), drawCalls: Math.round(this.draws), activeMeshes: Math.round(this.meshes), activeIndices: Math.round(this.indices) };
  }

  dispose(): void {
    this.scene.onBeforeRenderObservable.remove(this.subs[0] as never);
    this.scene.onAfterRenderObservable.remove(this.subs[1] as never);
  }
}
