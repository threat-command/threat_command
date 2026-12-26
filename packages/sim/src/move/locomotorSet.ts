// Locomotor sets (plan 6.2; EA `LocomotorSet`, `AIUpdateInterface::chooseGoodLocomotorFromCurrentSet`): the
// locomotors an object can use in its current situation, with the surfaces they cover together.

import type { Surface } from '../contracts';
import { SURFACE_AIR, SURFACE_CLIFF, SURFACE_GROUND, SURFACE_WATER, surfaceMask } from '../path/grid';
import type { Rng } from '../contracts';
import { Locomotor } from './locomotor';
import type { LocomotorDef } from './locomotor';
import { persistClasses } from '../persist/registry';

export type LocomotorSetName = 'normal' | 'normalUpgraded' | 'freefall' | 'wander' | 'panic' | 'taxiing' | 'supersonic' | 'sluggish';

const SURFACE_ORDER: readonly Surface[] = ['ground', 'rubble', 'water', 'cliff', 'air'];

export class LocomotorSet {
  readonly name: LocomotorSetName;
  readonly locomotors: readonly Locomotor[];
  /** Union of the surfaces of all locomotors, in ground, water, cliff, air order. */
  readonly surfaces: readonly Surface[];
  readonly mask: number;

  constructor(name: LocomotorSetName, defs: readonly LocomotorDef[], tick = 0, rng?: Rng) {
    this.name = name;
    this.locomotors = defs.map((d) => new Locomotor(d, tick, rng));
    const all = new Set<Surface>();
    for (const d of defs) for (const s of d.surfaces) all.add(s);
    this.surfaces = SURFACE_ORDER.filter((s) => all.has(s));
    this.mask = surfaceMask(this.surfaces);
  }

  /** The first locomotor that can cross any of the surfaces in `mask` (EA `findLocomotor`). */
  find(mask: number): Locomotor | undefined {
    return this.locomotors.find((l) => (surfaceMask(l.surfaces) & mask) !== 0);
  }

  /** True when no locomotor can leave the ground layer. */
  get airOnly(): boolean {
    return this.mask === SURFACE_AIR;
  }

  get groundBound(): boolean {
    return (this.mask & SURFACE_AIR) === 0;
  }
}

export { SURFACE_AIR, SURFACE_CLIFF, SURFACE_GROUND, SURFACE_WATER };

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(LocomotorSet);
