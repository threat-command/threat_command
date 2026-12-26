// The motion of a flier's winch, claw and bundle, and the layout and counts of crates (docs/components/supply-visuals.md), as pure functions.
import { describe, expect, it } from 'vitest';
import { BUNDLE_PER_LAYER, DELIVER_PHASES, GATHER_PHASES, boxesToShow, bundleSlots, crateSlots, ease, pileCrates, rigPose } from '../../src/render/gatherMath';

const REACH = 24;
const at = (mode: 'gather' | 'deliver' | null, progress: number, level = 3) => rigPose({ mode, progress, level, reach: REACH });

describe('gather: one crate hoisted per dock action interval', () => {
  it('the line goes down with the claw open, reaching the ground at the end of the descent', () => {
    expect(at('gather', 0).clawLine).toBe(0);
    expect(at('gather', GATHER_PHASES.down / 2).clawLine).toBeGreaterThan(0);
    expect(at('gather', GATHER_PHASES.down / 2).clawLine).toBeLessThan(REACH);
    expect(at('gather', GATHER_PHASES.down / 2).clawOpen).toBe(1);
    expect(at('gather', GATHER_PHASES.down).clawLine).toBeCloseTo(REACH, 9);
  });

  it('the claw closes on a crate at the bottom, then the line lifts it', () => {
    const mid = at('gather', (GATHER_PHASES.down + GATHER_PHASES.grab) / 2);
    expect(mid.clawLine).toBeCloseTo(REACH, 9);
    expect(mid.clawOpen).toBeCloseTo(0.5, 9);
    expect(mid.crate).toBe('held');
    const up = at('gather', (GATHER_PHASES.grab + GATHER_PHASES.up) / 2);
    expect(up.clawLine).toBeGreaterThan(0);
    expect(up.clawLine).toBeLessThan(REACH);
    expect(up.clawOpen).toBe(0);
    expect(up.crate).toBe('held');
    expect(at('gather', GATHER_PHASES.up).clawLine).toBeCloseTo(0, 9);
  });

  it('the crate swings into the bundle in the last stretch, and nothing is held before the grab', () => {
    expect(at('gather', 0.2).crate).toBe('none');
    expect(at('gather', 0.95).stow).toBeGreaterThan(0);
    expect(at('gather', 0.95).stow).toBeLessThan(1);
    expect(at('gather', 1).stow).toBe(1);
    expect(at('gather', 0.5).stow).toBe(0);
  });

  it('the line never gets longer than the reach and never goes negative', () => {
    for (let k = 0; k <= 100; k++) {
      const r = at('gather', k / 100);
      expect(r.clawLine).toBeGreaterThanOrEqual(0);
      expect(r.clawLine).toBeLessThanOrEqual(REACH + 1e-9);
    }
  });

  it('the bundle shows the boxes carried and the sling stays short', () => {
    expect(at('gather', 0.5, 5).bundleCount).toBe(5);
    expect(at('gather', 0.5, 5).slingExtra).toBe(0);
    expect(at('gather', 0.5, 5).bundleGrounded).toBe(false);
  });
});

describe('deliver: the bundle is lowered, set down and released, and the line climbs empty', () => {
  it('lowers the sling to the ground with the bundle on it', () => {
    expect(at('deliver', 0).slingExtra).toBe(0);
    const half = at('deliver', DELIVER_PHASES.lower / 2);
    expect(half.slingExtra).toBeGreaterThan(0);
    expect(half.slingExtra).toBeLessThan(REACH);
    expect(half.bundleGrounded).toBe(false);
    expect(at('deliver', DELIVER_PHASES.lower - 1e-9).slingExtra).toBeCloseTo(REACH, 5);
  });

  it('sets the bundle down and opens the hook, then the sling climbs without it', () => {
    const rel = at('deliver', (DELIVER_PHASES.lower + DELIVER_PHASES.release) / 2);
    expect(rel.bundleGrounded).toBe(true);
    expect(rel.hookOpen).toBe(true);
    expect(rel.slingExtra).toBeCloseTo(REACH, 9);
    const up = at('deliver', 0.8);
    expect(up.bundleGrounded).toBe(true);
    expect(up.slingExtra).toBeLessThan(REACH);
    expect(up.slingExtra).toBeGreaterThan(0);
    expect(at('deliver', 1).slingExtra).toBeCloseTo(0, 9);
  });

  it('the bundle shrinks away as the center takes it, only at the end', () => {
    expect(at('deliver', DELIVER_PHASES.shrinkFrom).bundleScale).toBe(1);
    expect(at('deliver', 0.925).bundleScale).toBeCloseTo(0.5, 6);
    expect(at('deliver', 1).bundleScale).toBe(0);
    expect(at('deliver', 0.5).bundleScale).toBe(1);
  });

  it('carries the line only in its own mode: in flight (no mode) the line is stowed and the bundle hangs short', () => {
    const r = at(null, 0.5, 4);
    expect([r.clawLine, r.slingExtra, r.stow]).toEqual([0, 0, 0]);
    expect(r.crate).toBe('none');
    expect(r.bundleCount).toBe(4);
    expect(r.bundleGrounded).toBe(false);
  });
});

describe('crates', () => {
  it('lay out in 2 x 2 layers, crate n always in the same place so a bigger load only adds', () => {
    const five = crateSlots(5, 4);
    expect(five).toHaveLength(5);
    expect(crateSlots(8, 4).slice(0, 5)).toEqual(five);
    const base = five.slice(0, 4);
    expect(new Set(base.map((s) => `${s.x},${s.z}`)).size).toBe(4); // four different footprints in a layer
    expect(base.every((s) => s.y === 2)).toBe(true);
    expect(five[4]?.y).toBeCloseTo(4 * 1.02 + 2, 9); // the fifth sits on the second layer
    expect(crateSlots(0, 4)).toEqual([]);
  });

  it('a pile shows a share of its crates as the stock falls: all when full, one while any is left, none when empty', () => {
    expect(pileCrates(400, 400, 18)).toBe(18);
    expect(pileCrates(200, 400, 18)).toBe(9);
    expect(pileCrates(1, 400, 18)).toBe(1);
    expect(pileCrates(0, 400, 18)).toBe(0);
    expect(pileCrates(500, 400, 18)).toBe(18); // restocked beyond its start: still full
  });

  it('EA\'s numbered boxes: ceil(total * current / max) of them, the highest numbers hiding first', () => {
    expect(boxesToShow(35, 400, 400)).toBe(35);
    expect(boxesToShow(35, 200, 400)).toBe(18); // 17.5 rounds up
    expect(boxesToShow(35, 1, 400)).toBe(1);
    expect(boxesToShow(35, 0, 400)).toBe(0);
    expect(boxesToShow(8, 4, 8)).toBe(4);
    expect(boxesToShow(35, 5, 0)).toBe(35); // unknown capacity: the whole pile
    expect(boxesToShow(0, 5, 10)).toBe(0);
  });

  it('ease is flat at both ends and monotonic', () => {
    expect([ease(-1), ease(0), ease(1), ease(2)]).toEqual([0, 0, 1, 1]);
    expect(ease(0.5)).toBeCloseTo(0.5, 9);
    let prev = 0;
    for (let k = 1; k <= 20; k++) {
      expect(ease(k / 20)).toBeGreaterThanOrEqual(prev);
      prev = ease(k / 20);
    }
  });
});

describe('the slung bundle is a flat rack (2050 audit re-run: an 8-crate bundle two deep left the line 0.6 units to lower)', () => {
  it('a full bundle of 8 is one layer deep, 4 along by 2 across', () => {
    expect(BUNDLE_PER_LAYER).toBe(8);
    const s = bundleSlots(8, 4);
    expect(s.length).toBe(8);
    expect(new Set(s.map((p) => p.y)).size).toBe(1);
    expect(new Set(s.map((p) => p.x)).size).toBe(4);
    expect(new Set(s.map((p) => p.z)).size).toBe(2);
  });
  it('slots never overlap, a ninth crate starts a second layer, and a bigger load only adds', () => {
    const nine = bundleSlots(9, 4);
    expect(nine[8]!.y).toBeGreaterThan(nine[0]!.y + 3.9);
    expect(new Set(nine.map((p) => `${p.x},${p.y},${p.z}`)).size).toBe(9);
    expect(bundleSlots(5, 4)).toEqual(nine.slice(0, 5));
  });
});
