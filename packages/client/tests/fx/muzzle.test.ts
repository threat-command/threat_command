// A model with no MUZZLE bone fires from its own barrel or turret end, not from the hull's centre plus 5 forward and 6 up (2050 audit #12: up to 68 u from the barrel).
import { describe, expect, it } from 'vitest';
import { BARREL_NAME, NOT_A_GUN, TURRET_HEIGHT_SHARE, deriveMuzzle } from '../../src/fx/muzzle';
import type { MuzzleCorner, MuzzleMesh } from '../../src/fx/muzzle';

/** The eight corners of an axis-aligned box. */
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): MuzzleMesh => ({
  corners: ([x0, x1] as const).flatMap((x) => ([y0, y1] as const).flatMap((y) => ([z0, z1] as const).map((z): MuzzleCorner => [x, y, z]))),
});

// a tank at the origin facing +x: hull 40 long and 20 wide, 10 high; a turret box in the middle; a barrel 30 long sticking out the front of the turret
const hull = box(-20, -10, 0, 20, 10, 10);
const turret = box(-8, -7, 10, 8, 7, 18);
const barrel = box(8, -1, 13, 38, 1, 15);

describe('deriveMuzzle', () => {
  it('a named barrel wins: the shot leaves the far end of the barrel, on its axis and at its height', () => {
    const m = deriveMuzzle({ barrel: [barrel], turret: [turret, barrel], body: [hull, turret, barrel] }, 0);
    expect(m?.source).toBe('barrel');
    expect(m?.x).toBeCloseTo(38, 6);
    expect(m?.y).toBeCloseTo(0, 6);
    expect(m?.z).toBeCloseTo(14, 6);
  });

  it('with no barrel node the turret\'s far end is the muzzle, at the turret\'s own height (not the hull\'s front)', () => {
    const m = deriveMuzzle({ barrel: [], turret: [turret], body: [hull, turret] }, 0);
    expect(m?.source).toBe('turret');
    expect(m?.x).toBeCloseTo(8, 6);
    expect(m?.z).toBeCloseTo(14, 6);
  });

  it('with no turret either it is the body\'s forward-most point at turret height, on the centre line', () => {
    const m = deriveMuzzle({ barrel: [], turret: [], body: [hull] }, 0);
    expect(m?.source).toBe('hull');
    expect(m?.x).toBeCloseTo(20, 6);
    expect(m?.y).toBeCloseTo(0, 6);
    expect(m?.z).toBeCloseTo(10 * TURRET_HEIGHT_SHARE, 6);
  });

  it('a barrel off the centre line and low is found where it is, not averaged into the turret\'s middle', () => {
    const side = box(8, 3, 11, 38, 5, 13); // a gun on the left, below the turret's top
    const m = deriveMuzzle({ barrel: [], turret: [turret, side], body: [hull, turret, side] }, 0);
    expect(m?.source).toBe('turret');
    expect(m?.x).toBeCloseTo(38, 6);
    expect(m?.y).toBeCloseTo(4, 6);
    expect(m?.z).toBeCloseTo(12, 6);
  });

  it('follows the aim: the same model aimed along +y fires from its +y end, and a turn of the aim moves the point round the model', () => {
    const long = box(-30, -5, 0, 30, 5, 10); // long in x, narrow in y
    const east = deriveMuzzle({ barrel: [], turret: [], body: [long] }, 0);
    const north = deriveMuzzle({ barrel: [], turret: [], body: [long] }, Math.PI / 2);
    expect(east?.x).toBeCloseTo(30, 6);
    expect(north?.y).toBeCloseTo(5, 6);
    expect(north?.x).toBeCloseTo(0, 6);
  });

  it('is in front of the old fixed fallback for a long model: 68 u off the tip is gone', () => {
    // a helicopter-sized body 80 long: the old fallback (centre + 5 forward) was 35 u short of the nose; the derived point is the nose
    const body = box(-40, -8, 0, 40, 8, 14);
    const m = deriveMuzzle({ barrel: [], turret: [], body: [body] }, 0);
    expect(m?.x).toBeCloseTo(40, 6);
    expect(Math.abs((m?.x ?? 0) - 5)).toBeGreaterThan(30);
  });

  it('says nothing for a model with no geometry yet (the dispatcher then keeps its fixed step)', () => {
    expect(deriveMuzzle({ barrel: [], turret: [], body: [] }, 0)).toBeNull();
    expect(deriveMuzzle({ barrel: [], turret: [], body: [{ corners: [] }] }, 0)).toBeNull();
  });
});

describe('which nodes count', () => {
  it('barrel names: the 2050 contract names and the usual ones; the model root names (RAIL-BATTERY, LIGHTWALL) are not tested', () => {
    for (const n of ['BARREL', 'barrel_02', 'MainGun', 'cannon', 'ROCKET_LAUNCHER', 'tube1']) expect(BARREL_NAME.test(n), n).toBe(true);
    for (const n of ['HULL', 'TURRET', 'TURRET_MESH', 'node6', 'TIRE_FL']) expect(BARREL_NAME.test(n), n).toBe(false);
  });

  it('wheels, treads, rotors, exhausts, smoke and flash sub-objects are never the far end of a model', () => {
    for (const n of ['TIRE_FL_MESH', 'TREADSL_MESH', 'ROTOR01_MESH', 'EXHAUST01', 'SMOKE01', 'FIRE01', 'muzzleflash01', 'wheel_rear']) expect(NOT_A_GUN.test(n), n).toBe(true);
    for (const n of ['HULL', 'TURRET_MESH', 'node0', 'node6']) expect(NOT_A_GUN.test(n), n).toBe(false);
  });
});
