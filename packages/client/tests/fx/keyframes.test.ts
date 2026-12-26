// Alpha and colour keyframes of a particle (ParticleSys.cpp:215-251 computeAlphaRate / computeColorRate, :405-450 Particle::update). Vectors are derived by hand from those formulas.
import { describe, expect, it } from 'vitest';
import { alphaAt, alphaRate, colorAt, colorRate } from '../../src/fx/keyframes';

// Alpha1 = 0 0 0, Alpha2 = 1 1 5, Alpha3 = 0 0 60: up to full in five ticks, then down to nothing at tick 60
const keys = [{ range: [0, 0] as [number, number], frame: 0 }, { range: [1, 1] as [number, number], frame: 5 }, { range: [0, 0] as [number, number], frame: 60 }];

describe('alpha keyframes', () => {
  it('the rate to a key is the value change over the frame change from the key before it', () => {
    const values = [0, 1, 0];
    const frames = [0, 5, 60];
    expect(alphaRate(values, frames, 1)).toBeCloseTo(0.2, 12);
    expect(alphaRate(values, frames, 2)).toBeCloseTo(-1 / 55, 12);
    // a target key at frame 0 ends the animation
    expect(alphaRate(values, frames, 3)).toBe(0);
    // past the last key (EA reads beyond its array there) there is no rate
    expect(alphaRate(values, frames, 8)).toBe(0);
  });

  it('ramps 0.2 a tick to the first key, snaps to its value on the key frame, then falls 1/55 a tick', () => {
    // age 0 is the first update (a particle is updated on the tick it is made)
    expect(alphaAt(keys, 0)).toBeCloseTo(0.2, 12);
    expect(alphaAt(keys, 3)).toBeCloseTo(0.8, 12);
    expect(alphaAt(keys, 4)).toBeCloseTo(1.0, 12);
    // age 5: 1 + 0.2 = 1.2, then the key frame is reached and the alpha is the key's own value, 1
    expect(alphaAt(keys, 5)).toBe(1);
    // the rate to the next key is (0 - 1) / (60 - 5), not (0 - 0) / 60 from key 0: A-2 interpolates from key 0 always
    expect(alphaAt(keys, 6)).toBeCloseTo(1 - 1 / 55, 12);
    expect(alphaAt(keys, 30)).toBeCloseTo(1 - 25 / 55, 12);
    expect(alphaAt(keys, 59)).toBeCloseTo(1 - 54 / 55, 12);
    // key 3 is at frame 60: the alpha reaches 0 and stays
    expect(alphaAt(keys, 60)).toBe(0);
    expect(alphaAt(keys, 90)).toBe(0);
  });

  it('clamps the alpha to 0..1', () => {
    expect(alphaAt([{ range: [0.9, 0.9], frame: 0 }, { range: [2, 2], frame: 2 }], 1)).toBe(1);
  });
});

describe('colour keyframes', () => {
  const colors = [{ rgb: [255, 255, 255] as [number, number, number], frame: 0 }, { rgb: [0, 128, 255] as [number, number, number], frame: 10 }];
  it('the rate per channel runs from key 0 to the target over the frame difference', () => {
    expect(colorRate([1, 0], [0, 10], 1)).toBeCloseTo(-0.1, 12);
    expect(colorRate([1, 1], [0, 0], 1)).toBe(0);
  });
  it('a colour fades by a tenth of the span a tick', () => {
    const at4 = colorAt(colors, 4);
    // five updates (ages 0..4) of -0.1, -(127/255)/10 and 0 per tick
    expect(at4[0]).toBeCloseTo(255 * 0.5, 6);
    expect(at4[1]).toBeCloseTo(255 - (127 * 5) / 10, 6);
    expect(at4[2]).toBeCloseTo(255, 6);
  });
});
