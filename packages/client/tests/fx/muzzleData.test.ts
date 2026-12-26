// The muzzle data of a 2050 model (`unit-bindings.json` `muzzle`) and the crate pile's anchor, as pure functions.
import { describe, expect, it } from 'vitest';
import { barrelOfName, pointInsideBounds, pointOfBarrel } from '../../src/fx/muzzle';
import type { ShotPoint, ShotPoints } from '../../src/fx/muzzle';
import { pileAnchor } from '../../src/render/gatherMath';

const pt = (x: number, follow = 'BARREL'): ShotPoint => ({ at: [x, 3, 0], follow, local: [x, 0, 0], source: 'barrel' });
const data: ShotPoints = { bounds: { min: [-6, 0, -3], max: [6, 5, 3] }, points: [pt(6), pt(5.5), pt(5)] };

describe('which barrel a muzzle name asks for', () => {
  it('MUZZLE and MUZZLE01 are the first, MUZZLE02 the second, MUZZLE10 the tenth', () => {
    expect(barrelOfName('MUZZLE')).toBe(0);
    expect(barrelOfName('MUZZLE01')).toBe(0);
    expect(barrelOfName('Muzzle02')).toBe(1);
    expect(barrelOfName('MUZZLE10')).toBe(9);
  });
  it('the fx, launch, flash and recoil names of a barrel slot carry the barrel number', () => {
    expect(barrelOfName('fx:primary:0')).toBe(0);
    expect(barrelOfName('fx:secondary:2')).toBe(2);
    expect(barrelOfName('launch:tertiary:1')).toBe(1);
  });
  it('anything else is no muzzle', () => {
    expect(barrelOfName('SMOKE01')).toBeNull();
    expect(barrelOfName('FIRE01')).toBeNull();
    expect(barrelOfName('MUZZLEFLASH')).toBeNull();
    expect(barrelOfName('Hip')).toBeNull();
  });
});

describe('the point of a barrel', () => {
  it('barrel n takes point n; a barrel past the model\'s points, or a negative one, fires from the first', () => {
    expect(pointOfBarrel(data, 0).at[0]).toBe(6);
    expect(pointOfBarrel(data, 2).at[0]).toBe(5);
    expect(pointOfBarrel(data, 3).at[0]).toBe(6);
    expect(pointOfBarrel(data, -1).at[0]).toBe(6);
  });
});

describe('a point inside the model', () => {
  it('inside the box (a barrel tip at the very edge included) is inside', () => {
    expect(pointInsideBounds([6, 3, 0], data.bounds)).toBe(true);
    expect(pointInsideBounds([0, 0, 0], data.bounds)).toBe(true);
  });
  it('a hair past the edge is still a barrel tip; well past it, or below the model\'s base, is not', () => {
    expect(pointInsideBounds([6.1, 3, 0], data.bounds)).toBe(true);
    expect(pointInsideBounds([7, 3, 0], data.bounds)).toBe(false);
    expect(pointInsideBounds([0, -0.5, 0], data.bounds)).toBe(false);
    expect(pointInsideBounds([0, 3, 4], data.bounds)).toBe(false);
  });
});

describe('where the stock pile stands', () => {
  const bounds = { minY: 0.5, maxX: 20 };
  it('with no deck data it stands beside the art, past its far edge (what the dock did until the 2050 look pass)', () => {
    const a = pileAnchor(bounds, 4, null);
    expect(a.x).toBeGreaterThan(bounds.maxX);
    expect(a).toEqual({ x: 20 + 4 * 2.2, y: 0.5, z: 0 });
  });
  it('with deck data it stands exactly there, inside the footprint, whatever the art\'s edge', () => {
    const deck = { x: 11.9, y: 1.8, z: -8.3 };
    expect(pileAnchor(bounds, 4, deck)).toEqual(deck);
    expect(pileAnchor(bounds, 4, deck).x).toBeLessThan(bounds.maxX);
  });
});
