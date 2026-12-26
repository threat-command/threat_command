// Owner: render. The flight recorder's two memories (docs/client/context-loss.md, "The flight recorder"). Both are fixed-size and allocate nothing per frame: frames go into one
// preallocated Float64Array, and an event (a texture upload, a shader link, a resize) allocates one small object, which is rare next to frames.
import type { FlightEvent, FlightFrames } from '@threat-command/client/report/model';

export const FRAME_FIELDS = ['tMs', 'frameMs', 'cpuMs', 'draws', 'indicesK'] as const;
const W = FRAME_FIELDS.length;

const r1 = (v: number): number => Math.round(v * 10) / 10;

/** The last `capacity` drawn frames: page time, time since the previous frame, CPU time inside the render, draw calls, active indices (thousands). */
export class FrameRing {
  private readonly buf: Float64Array;
  private n = 0;

  constructor(readonly capacity = 2400) { this.buf = new Float64Array(capacity * W); }

  /** Five stores and an increment: this is the per-frame cost of the recorder. */
  push(tMs: number, frameMs: number, cpuMs: number, draws: number, indices: number): void {
    const o = (this.n % this.capacity) * W;
    const b = this.buf;
    b[o] = tMs; b[o + 1] = frameMs; b[o + 2] = cpuMs; b[o + 3] = draws; b[o + 4] = indices * 0.001;
    this.n++;
  }

  get total(): number { return this.n; }

  /** Frames with `fromMs < t <= untilMs`, oldest first, as a flat list of rounded numbers (the report's JSON). */
  export(fromMs: number, untilMs: number): FlightFrames {
    const have = Math.min(this.n, this.capacity);
    const flat: number[] = [];
    let count = 0;
    let first = Infinity;
    let last = -Infinity;
    for (let i = this.n - have; i < this.n; i++) {
      const o = (i % this.capacity) * W;
      const t = this.buf[o] as number;
      if (t <= fromMs || t > untilMs) continue;
      flat.push(Math.round(t), r1(this.buf[o + 1] as number), r1(this.buf[o + 2] as number), Math.round(this.buf[o + 3] as number), r1(this.buf[o + 4] as number));
      count++;
      if (t < first) first = t;
      if (t > last) last = t;
    }
    return { fields: [...FRAME_FIELDS], flat, count, spanMs: count === 0 ? 0 : Math.round(last - first) };
  }
}

/** The newest `capacity` events. */
export class EventRing {
  private readonly items: FlightEvent[] = [];
  /** Events ever added, those that fell off the end included. */
  added = 0;

  constructor(readonly capacity = 400) {}

  add(e: FlightEvent): void {
    this.items.push(e);
    this.added++;
    if (this.items.length > this.capacity) this.items.shift();
  }

  since(fromMs: number, untilMs: number): FlightEvent[] {
    return this.items.filter((e) => e.tMs > fromMs && e.tMs <= untilMs);
  }
}
