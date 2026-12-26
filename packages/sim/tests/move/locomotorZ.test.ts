// Every Z behaviour (EA `Locomotor::handleBehaviorZ`): the four the stock data uses (noZMotiveForce, surfaceRelativeHeight, relativeToHighestLayer,
// absoluteHeight) and the four it does not (seaLevel, the fixed trio) because the engine implements them all. Surface height is the water surface where
// there is water over the ground. docs/plans/locomotor-coverage.md.

import { describe, expect, it } from 'vitest';
import { flat, heightField, pool } from '../../src/map/synthetic';
import { HELI, TREADS, kinematics, locomotor } from '../fixtures/move';

const LAKE = pool({ cells: [200, 200], base: 0, polygon: [[0, 0], [2000, 0], [2000, 2000], [0, 2000]], height: 10 });

describe('Z behaviour', () => {
  it('noZMotiveForce: a ground unit is only moved by gravity and ground contact: it ends on the terrain', () => {
    const k = kinematics(TREADS, { z: 5, map: flat(200, 200, 30) });
    k.obj.pos.z = 40;
    for (let i = 0; i < 40; i++) k.drive({ x: 100, y: 100 }, 0, 0);
    expect(k.obj.pos.z).toBe(30);
  });

  // surfaceRelativeHeight: 100 above the surface; over water the surface is the water (10): settles near 110 where the ground (0) would give 100.
  it('surfaceRelativeHeight: rides above the water surface where there is water', () => {
    const k = kinematics(HELI, { z: 0, map: LAKE });
    for (let i = 0; i < 500; i++) k.drive({ x: 100, y: 100 }, 0, 0);
    expect(Math.abs(k.obj.pos.z - 110)).toBeLessThan(2);
  });

  // relativeToHighestLayer behaves as surfaceRelativeHeight on the ground layer: 30 high ground + 20 -> 50.
  it('relativeToHighestLayer: settles preferred height above the ground', () => {
    const k = kinematics(locomotor({ ...HELI, id: 'fx.drone', zAxis: 'relativeToHighestLayer', preferredHeight: 20 }), { z: 30, map: flat(200, 200, 30) });
    for (let i = 0; i < 300; i++) k.drive({ x: 100, y: 100 }, 0, 0);
    expect(Math.abs(k.obj.pos.z - 50)).toBeLessThan(1.5);
  });

  // Milestone 3b: over a bridge deck the highest layer under the object is the deck. Valley floor 0 between plateaus at 30 (samples 5..15 -> x 50..150), a deck from (30, 100) to
  // (170, 100) at plateau height + 0.25 = 30.25: a drone over its middle settles 20 above the deck (50.25), the same drone over the same valley with no bridge 20 above the floor.
  it('relativeToHighestLayer: settles preferred height above the deck of a bridge it is over, above the ground where there is none', () => {
    const valley = (bridges: boolean) => heightField(61, 31, (i) => (i >= 5 && i <= 15 ? 0 : 30), { id: 'synthetic.valley', ...(bridges ? { bridges: [{ template: 'fx.Bridge', from: { x: 30, y: 100 }, to: { x: 170, y: 100 }, scale: 1, minY: -30, maxY: 30 }] } : {}) });
    const drone = locomotor({ ...HELI, id: 'fx.drone2', zAxis: 'relativeToHighestLayer', preferredHeight: 20 });
    const over = kinematics(drone, { z: 40, map: valley(true) });
    for (let i = 0; i < 400; i++) over.drive({ x: 100, y: 100 }, 0, 0);
    expect(Math.abs(over.obj.pos.z - 50.25)).toBeLessThan(1.5);
    const none = kinematics(drone, { z: 40, map: valley(false) });
    for (let i = 0; i < 400; i++) none.drive({ x: 100, y: 100 }, 0, 0);
    expect(Math.abs(none.obj.pos.z - 20)).toBeLessThan(1.5);
  });

  // absoluteHeight (WaveGuide): 40 above sea level whatever the ground is: over ground at 100 it still settles at 40 (it would hit the ground; the
  // locomotor aims for z = 40), over flat ground at 0 it settles at 40.
  it('absoluteHeight: aims for the preferred height above sea level, not above the ground', () => {
    const k = kinematics(locomotor({ ...HELI, id: 'fx.wave', zAxis: 'absoluteHeight', preferredHeight: 40 }), { z: 0, map: flat(200, 200, 0) });
    for (let i = 0; i < 300; i++) k.drive({ x: 100, y: 100 }, 0, 0);
    expect(Math.abs(k.obj.pos.z - 40)).toBeLessThan(1.5);
    const high = kinematics(locomotor({ ...HELI, id: 'fx.wave2', zAxis: 'absoluteHeight', preferredHeight: 140 }), { z: 100, map: flat(200, 200, 100) });
    for (let i = 0; i < 300; i++) high.drive({ x: 100, y: 100 }, 0, 0);
    expect(Math.abs(high.obj.pos.z - 140)).toBeLessThan(1.5);
  });

  it('seaLevel: z is the water surface under the object, else the ground', () => {
    const wet = kinematics(locomotor({ id: 'fx.sea', zAxis: 'seaLevel', surfaces: ['water'] }), { z: 3, map: LAKE });
    wet.loco.moveTowardsAngle(wet.env(), 0);
    expect(wet.obj.pos.z).toBe(10);
    const dry = kinematics(locomotor({ id: 'fx.sea2', zAxis: 'seaLevel', surfaces: ['water'] }), { z: 3, map: heightField(201, 201, () => 7) });
    dry.loco.moveTowardsAngle(dry.env(), 0);
    expect(dry.obj.pos.z).toBe(7);
  });

  it('fixedSurfaceRelativeHeight: z is set to the preferred height above the surface (water counts)', () => {
    const wet = kinematics(locomotor({ id: 'fx.f1', zAxis: 'fixedSurfaceRelativeHeight', preferredHeight: 5, surfaces: ['air'] }), { z: 0, map: LAKE });
    wet.loco.moveTowardsAngle(wet.env(), 0);
    expect(wet.obj.pos.z).toBe(15);
    const dry = kinematics(locomotor({ id: 'fx.f1b', zAxis: 'fixedSurfaceRelativeHeight', preferredHeight: 5, surfaces: ['air'] }), { z: 0, map: flat(200, 200, 7) });
    dry.loco.moveTowardsAngle(dry.env(), 0);
    expect(dry.obj.pos.z).toBe(12);
  });

  it('fixedAbsoluteHeight: z is set to the preferred height whatever is below', () => {
    const k = kinematics(locomotor({ id: 'fx.f2', zAxis: 'fixedAbsoluteHeight', preferredHeight: 50, surfaces: ['air'] }), { z: 0, map: flat(200, 200, 7) });
    k.loco.moveTowardsAngle(k.env(), 0);
    expect(k.obj.pos.z).toBe(50);
  });

  it('fixedRelativeToGroundAndBuildings: z is the preferred height above the ground, water ignored', () => {
    const k = kinematics(locomotor({ id: 'fx.f3', zAxis: 'fixedRelativeToGroundAndBuildings', preferredHeight: 5, surfaces: ['air'] }), { z: 0, map: LAKE });
    k.loco.moveTowardsAngle(k.env(), 0);
    expect(k.obj.pos.z).toBe(5);
  });
});
