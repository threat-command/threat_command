// The tread-mark probe relation (packages/client/src/look/trackProbe.ts): it passes on a frame whose mark pixels are darker than the bare ground and fails on the same frame without marks.
import { describe, expect, it } from 'vitest';
import { expectTracksVisible } from '../../src/look/trackProbe';
import type { Rgba } from '../../src/look/probe';

const ground: Rgba = [150, 110, 80, 255];
const mark: Rgba = [120, 90, 66, 255];
const bare = (n: number): Rgba[] => Array.from({ length: n }, () => ground);

describe('the tread-mark probe', () => {
  it('passes when the points along the marks are darker with the marks than without', () => {
    const on = bare(100).map((p, i) => (i % 4 === 0 ? mark : p)); // a quarter of the sampled points lie on a tread
    const v = expectTracksVisible(on, bare(100));
    expect(v.ok).toBe(true);
    expect(v.measured).toBeCloseTo(0.25, 12);
  });

  it('fails on the frame without marks (nothing moved), and on an empty sample', () => {
    expect(expectTracksVisible(bare(100), bare(100)).ok).toBe(false);
    expect(expectTracksVisible([], []).ok).toBe(false);
  });

  it('fails when the difference is below the luminance threshold (noise)', () => {
    const near: Rgba = [151, 110, 80, 255];
    expect(expectTracksVisible(bare(100).map(() => near), bare(100)).ok).toBe(false);
  });
});
