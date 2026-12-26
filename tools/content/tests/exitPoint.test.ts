// An exit node of a model (the war factory's EXIT01) becomes the exit component's create point: x along the heading, y to the left (the model's z is to the right), at the binding's scale.
import { describe, expect, it } from 'vitest';
import { exitPoint } from '../bind-units';

describe('exitPoint', () => {
  it('draws the node at the binding scale; the model\'s z is to the right, the sim\'s y to the left', () => {
    expect(exitPoint({ at: [7.65, 0, -0.95] }, 7.2)).toEqual({ x: 55.1, y: 6.8, z: 0 });
    expect(exitPoint({ at: [7.65, 0, 0.95] }, 7.2)).toEqual({ x: 55.1, y: -6.8, z: 0 });
  });

  it('turns the node with the art when the model came out turned', () => {
    // a quarter turn takes the model's forward onto its side: x 10 -> across the heading
    const p = exitPoint({ at: [10, 0, 0] }, 1, 90, 1);
    expect(p.x).toBeCloseTo(0, 1);
    expect(Math.abs(p.y)).toBeCloseTo(10, 1);
  });

  it('never returns a negative zero', () => {
    expect(Object.is(exitPoint({ at: [1, 0, 0] }, 2).y, 0)).toBe(true);
  });
});
