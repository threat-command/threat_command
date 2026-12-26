// The fuzz gate's route-objective check (solar.io, 2026-12-14: "the drone tower and cannon need to be right on key paths to be effective"). The function and its floors live with the analyser
// (`analyze/objectiveRoutes.ts`), which reports the same check as a warning on a generated 1.12.0 map; this module keeps the generator-side import path.

export { CANNON_FLOOR, TOWER_FLOOR, uncoveredRoutes } from '../analyze/objectiveRoutes';
