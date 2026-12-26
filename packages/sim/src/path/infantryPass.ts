// Owner: Fray cuts (cards C3 star and C6; docs/components/infantry-pass.md). `infantryPass`: the Tank Trap lets infantry through and stops every other ground mover.
//
// The pathfinder already has a cell kind that only some movers may enter: rubble (EA's destroyed buildings). A rubble cell is entered by a locomotor that lists the `rubble` surface and by no other
// ground one (`cellSurfaces`, path/grid.ts), the zones of the two merge for a locomotor with both ground and rubble (path/zones.ts), and a mover standing on one is not pushed out of it. This
// component asks for the structure's footprint cells to be rubble cells from the moment they are registered (construction/footprints.ts). 2050's infantry locomotors (`legs`, `legsSlow`,
// `legsFast`) list `rubble`; its vehicle ones, walkers included (the Mandate, the Herald), do not, so they are stopped like any vehicle. No other object changes: the registry holds the factory only
// for content that configures the type (parts/u2050.ts), and a world without the component never calls the pathfinder's `rubbleObstacle` from a footprint, so no Zero Hour path or hash moves.

import type { Component, ComponentFactory, SimObject } from '../contracts';

export const INFANTRY_PASS_TYPE = 'infantryPass';

/** True when the object's footprint is walkable by infantry (it carries `infantryPass`). */
export function passableByInfantry(obj: SimObject): boolean {
  return obj.components.some((c) => c.type === INFANTRY_PASS_TYPE);
}

export const infantryPassFactory: ComponentFactory = {
  type: INFANTRY_PASS_TYPE,
  phase: 'initial',
  status: 'ported',
  create(_obj: SimObject, _config, _ctx): Component {
    // A marker with no state: the footprint registration reads its presence.
    return { type: INFANTRY_PASS_TYPE, key: INFANTRY_PASS_TYPE, writeHash() {} };
  },
};

export const infantryPassFactories: readonly ComponentFactory[] = [infantryPassFactory];
