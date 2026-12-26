import { describe, expect, it } from 'vitest';
import { deckBoxes, deckCoverage, revealFraction } from '../src/render/siteRules';

describe('construction deck (2050 audit re-run: a flat opaque lid hid the model at 25 to 75 percent)', () => {
  const sizes = [{ halfX: 40, halfZ: 30, round: false }, { halfX: 90, halfZ: 70, round: false }, { halfX: 25, halfZ: 25, round: true }];
  it('is a thin frame at the cut: the middle of the footprint is open and the area covered is a small share', () => {
    for (const fp of sizes) {
      expect(deckCoverage(fp)).toBeLessThan(0.3);
      const boxes = deckBoxes(fp);
      expect(boxes.length).toBeGreaterThan(3);
      for (const b of boxes) if (b.kind === 'box') expect(b.max[1] - b.min[1]).toBeLessThanOrEqual(1);
      // a point halfway out from the centre, off the two cross planks, is under no box
      const x = fp.halfX * 0.5;
      const z = fp.halfZ * 0.5;
      expect(boxes.some((b) => b.kind === 'box' && x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2])).toBe(false);
    }
  });
  it('the frame still reaches the footprint edge, so the cut has a visible working edge', () => {
    const fp = sizes[0]!;
    const xs = deckBoxes(fp).flatMap((b) => (b.kind === 'box' ? [b.min[0], b.max[0]] : []));
    expect(Math.min(...xs)).toBeCloseTo(-fp.halfX, 6);
    expect(Math.max(...xs)).toBeCloseTo(fp.halfX, 6);
  });
  it('the stages show real progress: the reveal at 25, 50 and 75 percent rises by over a tenth each and is short of the whole until the end', () => {
    const r = [25, 50, 75].map(revealFraction);
    expect(r[1]! - r[0]!).toBeGreaterThan(0.1);
    expect(r[2]! - r[1]!).toBeGreaterThan(0.1);
    expect(r[2]!).toBeLessThan(0.9);
    expect(revealFraction(100)).toBe(1);
  });
});
