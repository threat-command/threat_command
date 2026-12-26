// Parking geometry from the airfield model's bones (`ParkingPlaceBehavior::buildInfo`, ParkingPlaceBehavior.cpp:95-140, and
// `getExitPosition`, :850): per row and column the three bones `Runway<c>Park<r>Han` (where a new aircraft appears), `Runway<c>Parking<r>`
// (where it rests) and `Runway<c>Prep<r>` (where it waits to enter the runway), the runway of a slot is its column; with `HasRunways`
// each column also has `RunwayStart<c>` and `RunwayEnd<c>`; the helicopter pad is `HeliPark01`. Slots are listed row-major (row 1 column 1, row 1
// column 2, row 2 column 1 ...), which is the order of EA's door numbers. Same bone reader as the Milestone 5 docks: object-local bind-pose
// translations. Without a bone lookup (`threat-command migrate-rules --to 3` without `--data`) the arrays are empty; a bone the model lacks is reported
// and read as the origin (EA leaves the previous value there, which for the first slot is zero).
import type { ParkingPlaceConfig } from '@threat-command/packs/sim';
import type { Point3 } from '../contracts';
import { report } from './reader';
import type { Scope } from './components/scope';
import { boneOf } from './components/shared';

const ZERO: Point3 = { x: 0, y: 0, z: 0 };

export type ParkingGeometry = Pick<ParkingPlaceConfig, 'heliPad' | 'runways' | 'slots'>;

export function parkingGeometry(s: Scope, numRows: number, numCols: number, hasRunways: boolean): ParkingGeometry {
  if (!s.ctx.bones) return { heliPad: null, runways: [], slots: [] };
  const need = (name: string): Point3 => {
    const p = boneOf(s, name);
    if (p === null) {
      report(s.ctx, s.w, 'warning', 'missing-bone', `parkingPlace: the model has no bone ${name}; the origin is used`);
      return { ...ZERO };
    }
    return p;
  };
  const slots: ParkingGeometry['slots'] = [];
  for (let row = 1; row <= numRows; row++) {
    for (let col = 1; col <= numCols; col++) {
      slots.push({
        hangar: need(`Runway${col}Park${row}Han`),
        parking: need(`Runway${col}Parking${row}`),
        prep: need(`Runway${col}Prep${row}`),
        runway: col - 1,
      });
    }
  }
  const runways: ParkingGeometry['runways'] = [];
  if (hasRunways) {
    for (let col = 1; col <= numCols; col++) runways.push({ start: need(`RunwayStart${col}`), end: need(`RunwayEnd${col}`) });
  }
  return { heliPad: boneOf(s, 'HeliPark01'), runways, slots };
}
