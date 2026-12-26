// Owner: render. A short memory of the last minutes of the 3D view, for the issue report: every two seconds the GPU memory estimate, the number of textures the engine holds and the
// slowest frame since the last sample. A context loss report used to carry one snapshot taken after the recovery, which cannot say whether the memory had been climbing, whether a burst of
// texture uploads (a new unit type appearing loads its 4K textures in one go) came just before, or whether one frame had stalled for a second. Now each `lost` event carries the
// timeline that led to it. Pure logic over an injected clock and probe.

export interface TimelineSample {
  /** Seconds since the page started. */
  atS: number;
  memoryMb: number;
  textures: number;
  /** The slowest frame since the previous sample, ms. */
  worstFrameMs: number;
  /** Frames drawn since the previous sample. */
  frames: number;
}

export class GpuTimeline {
  private readonly ring: TimelineSample[] = [];
  private lastAt = -Infinity;
  private worst = 0;
  private frames = 0;

  constructor(private readonly probe: () => { memoryMb: number; textures: number }, private readonly intervalMs = 2000, private readonly keep = 90) {}

  /** One drawn frame, `ms` since the last one, at clock time `now` (ms). Takes a sample when the interval has passed. */
  frame(ms: number, now: number): void {
    this.worst = Math.max(this.worst, ms);
    this.frames++;
    if (this.lastAt === -Infinity) { this.lastAt = now; return; } // the first sample is one interval after the first frame
    if (now - this.lastAt < this.intervalMs) return;
    this.take(now);
    this.lastAt = now;
  }

  private take(now: number): void {
    let p: { memoryMb: number; textures: number };
    try { p = this.probe(); } catch { return; }
    this.ring.push({ atS: Math.round(now / 100) / 10, memoryMb: p.memoryMb, textures: p.textures, worstFrameMs: Math.round(this.worst * 10) / 10, frames: this.frames });
    if (this.ring.length > this.keep) this.ring.shift();
    this.worst = 0;
    this.frames = 0;
  }

  /** The samples of the last `spanMs` before `now`, oldest first. */
  recent(now: number, spanMs: number): TimelineSample[] {
    const from = (now - spanMs) / 1000;
    return this.ring.filter((s) => s.atS >= from);
  }
}
