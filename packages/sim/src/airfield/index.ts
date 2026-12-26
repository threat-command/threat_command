// Owner: WP-B (Milestone 6). The airfield: `parkingPlace` (slots from the model's bones, reservations, the aircraft production exit, the runway
// queue, healing, the helicopter pad, `ParkingSlot.hasAvailableSpaceFor` that answers `noParking`). Plan: docs/plans/milestone-6.md section 7.2.

import type { ComponentFactory } from '../contracts';
import { parkingPlaceFactory } from './parkingPlace';

export { APPROACH_DIST, DOOR_NONE_NEEDED, HEAL_RATE_TICKS, parkingOf, registerJetHook } from './parkingPlace';
export type { JetHook, PPInfo, ParkingReport, ParkingRuntime } from './parkingPlace';

/** Registered by `parts/m6b.ts`. A gen.rules/2 pack's `parkingPlace` has no geometry and stays inert. */
export const airfieldFactories: readonly ComponentFactory[] = [parkingPlaceFactory];
