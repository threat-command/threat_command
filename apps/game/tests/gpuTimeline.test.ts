// The short memory of the 3D view that a context-loss report carries (render/gpuTimeline.ts): memory, texture count and the slowest frame, every two seconds.
import { describe, expect, it } from 'vitest';
import { GpuTimeline } from '../src/render/gpuTimeline';

function rig(keep?: number) {
  const state = { memoryMb: 400, textures: 50 };
  const tl = new GpuTimeline(() => ({ ...state }), 2000, keep);
  let t = 0;
  const run = (seconds: number, ms: number): void => { const end = t + seconds * 1000; while (t < end) { t += ms; tl.frame(ms, t); } };
  return { tl, state, run, now: () => t };
}

describe('gpu timeline', () => {
  it('samples every two seconds with the slowest frame and frame count since the last sample', () => {
    const r = rig();
    r.run(1.9, 20);
    expect(r.tl.recent(r.now(), 60000)).toHaveLength(0);
    r.tl.frame(900, r.now() + 200); // one stalled frame, and the sample is due
    const s = r.tl.recent(r.now() + 200, 60000);
    expect(s).toHaveLength(1);
    expect(s[0]?.worstFrameMs).toBe(900);
    expect(s[0]?.frames).toBeGreaterThan(90);
  });

  it('shows a climb in memory and a burst of textures as the samples before the end', () => {
    const r = rig();
    r.run(4, 20);
    r.state.memoryMb = 1500; r.state.textures = 190; // a new unit type: its textures all arrive at once
    r.run(4, 20);
    const s = r.tl.recent(r.now(), 60000);
    expect(s.map((x) => x.memoryMb)).toEqual([400, 1500, 1500]);
    expect(s.map((x) => x.textures)).toEqual([50, 190, 190]);
  });

  it('keeps only the newest samples, and recent() only those inside the span', () => {
    const r = rig(5);
    r.run(40, 20);
    expect(r.tl.recent(r.now(), 1e9)).toHaveLength(5);
    expect(r.tl.recent(r.now(), 4500).length).toBeLessThanOrEqual(3);
  });

  it('a probe that throws costs one sample, not the frame loop', () => {
    let bad = true;
    const tl = new GpuTimeline(() => { if (bad) throw new Error('lost'); return { memoryMb: 1, textures: 1 }; });
    tl.frame(16, 0);
    bad = false;
    tl.frame(16, 2100);
    expect(tl.recent(2100, 10000)).toHaveLength(1);
  });
});
