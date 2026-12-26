// How a muzzle point is worked out of a model's vertices (`lib/glbMuzzle.ts`), on synthetic points.
import { describe, expect, it } from 'vitest';
import { farEnd, hullMuzzle, invertAffine, topForward, transform } from '../lib/glbMuzzle';
import type { V3 } from '../lib/glbMuzzle';

/** A truck: a long low body with a bumper skirt at the foot (the far x end), a cab, and a gun on the roof that reaches forward and stands up high. */
function truck(): V3[] {
  const pts: V3[] = [];
  for (let x = -4; x <= 4; x += 0.5) for (let z = -1; z <= 1; z += 0.5) { pts.push([x, 0.2, z]); pts.push([x, 1.5, z]); }
  for (let z = -1; z <= 1; z += 0.5) pts.push([4.6, 0.2, z]); // the bumper, the farthest forward, at the foot
  for (let x = 0; x <= 2.5; x += 0.25) pts.push([x, 3.4, 0]); // the gun, on the roof
  return pts;
}

describe('the forward-most point of a turretless model', () => {
  it('is the gun on the roof, not the bumper at the foot (the bounding box\'s far end picked the bumper)', () => {
    const m = hullMuzzle(truck());
    expect(m[0]).toBeCloseTo(2.5, 3);
    expect(m[1]).toBeGreaterThan(3);
    expect(m[2]).toBeCloseTo(0, 3);
  });
  it('a plain box gives the middle of its front face, high, on the centre line', () => {
    const box: V3[] = [];
    for (const x of [-2, 2]) for (const y of [0, 2, 4]) for (const z of [-1, 0, 1]) box.push([x, y, z]);
    const m = hullMuzzle(box);
    expect(m[0]).toBe(2);
    expect(m[2]).toBeCloseTo(0, 6);
    expect(m[1]).toBeGreaterThanOrEqual(2);
  });
});

describe('the top-forward rule', () => {
  it('takes the forward-most of the highest vertices (the tip of a raised launcher)', () => {
    const m = topForward(truck(), 0.1);
    expect(m[0]).toBeCloseTo(2.5, 3);
    expect(m[1]).toBeCloseTo(3.4, 3);
  });
  it('a wider share reaches lower geometry, so the bumper only wins when the share is the whole height', () => {
    expect(topForward(truck(), 1.01)[0]).toBeCloseTo(4.6, 3);
  });
});

describe('the far end of a barrel', () => {
  it('is the centre of its last tenth along x', () => {
    const tube: V3[] = [];
    for (let x = 0; x <= 10; x += 0.5) for (const [y, z] of [[1, 0.2], [1, -0.2], [1.2, 0], [0.8, 0]] as const) tube.push([x, y, z]);
    const e = farEnd(tube, 0.1);
    expect(e[0]).toBe(10);
    expect(e[1]).toBeCloseTo(1, 6);
    expect(e[2]).toBeCloseTo(0, 6);
  });
});

describe('a point and the node that carries it', () => {
  // a node turned a quarter about y and moved: the pair `at` and `local` must give each other back through its matrix
  const world = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 3, 2, 1, 1];
  it('invertAffine undoes the matrix', () => {
    const p: V3 = [1.5, -0.5, 2];
    const back = transform(invertAffine(world), transform(world, p));
    expect(back[0]).toBeCloseTo(p[0], 9);
    expect(back[1]).toBeCloseTo(p[1], 9);
    expect(back[2]).toBeCloseTo(p[2], 9);
  });
  it('local through the node\'s matrix is the point in the model frame', () => {
    const at: V3 = [6, 3, -0.5];
    const local = transform(invertAffine(world), at);
    const again = transform(world, local);
    expect(again[0]).toBeCloseTo(6, 9);
    expect(again[1]).toBeCloseTo(3, 9);
    expect(again[2]).toBeCloseTo(-0.5, 9);
  });
});
