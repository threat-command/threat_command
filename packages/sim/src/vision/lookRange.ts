// Owner: WP-B (Milestone 6b). The per-object sight modifiers EA keeps on `Object` and changes at run time: `setVisionRange` / `setShroudClearingRange` (the Strategy Center's search-and-destroy
// plan and its army bonus, the spy satellite's growing and shrinking circle) and `m_visionSpiedMask` (the CIA Intelligence power: other players look through the object's eyes).
// Spec: docs/components/dynamic-shroud-range.md, docs/components/battle-plans.md. The two readers are `ai/basic.ts` (the acquire range: `visionRangeOf`) and the vision service
// (`shroudRangeOf`, `spiedMaskOf`); everything that writes goes through the functions below, and the writers (battle plans, dynamic range, spy vision) hash what they set.
//
// State lives in a WeakMap keyed by the object, so an object with no modifier costs one failed lookup and a world that never sets one is untouched.

import type { SimObject } from '../contracts';
import { objectExt, setObjectExt } from '../core/objects';

interface SightMods {
  /** Product of the factors applied to both ranges (`setVisionRange(vision * f)` and `setShroudClearingRange(shroud * f)` together). */
  scale: number;
  /** An absolute shroud-clearing range that replaces the template's (the dynamic range module), or null. */
  shroudOverride: number | null;
  /** EA `m_visionSpiedBy`: per player, how many spy effects look through this object's eyes (a count, which can go below zero when a spy effect ends for an object it never started on). */
  spiedBy: number[];
}

/** On the object (`SimObject.ext`, save/load stage 2), so a checkpoint keeps them. */
const MODS = 'vision.sightMods';

function modsOf(o: SimObject): SightMods {
  let m = objectExt<SightMods>(o, MODS);
  if (m === undefined) {
    m = { scale: 1, shroudOverride: null, spiedBy: [] };
    setObjectExt(o, MODS, m);
  }
  return m;
}

/** EA `Object::getVisionRange`: the template's range times the factors applied since. The AI's acquire and guard ranges read this. */
export function visionRangeOf(o: SimObject): number {
  const base = o.template.visionRange ?? 0;
  const m = objectExt<SightMods>(o, MODS);
  return m === undefined ? base : base * m.scale;
}

/** EA `Object::getShroudClearingRange`, for an object that is not under construction: the override while one is set, else the template's range times the factors. */
export function shroudRangeOf(o: SimObject): number {
  const m = objectExt<SightMods>(o, MODS);
  const base = o.template.shroudClearRange ?? 0;
  if (m === undefined) return base;
  return m.shroudOverride !== null ? m.shroudOverride : base * m.scale;
}

/** Multiplies the vision range and the shroud-clearing range together by `factor` (a battle plan bonus, or its inverse). */
export function scaleSight(o: SimObject, factor: number): void {
  if (factor === 1) return;
  modsOf(o).scale *= factor;
}

/** The current factor (1 when none is applied). */
export function sightScaleOf(o: SimObject): number {
  return objectExt<SightMods>(o, MODS)?.scale ?? 1;
}

/** Sets (or, with null, clears) an absolute shroud-clearing range for the object. */
export function setShroudOverride(o: SimObject, range: number | null): void {
  if (range === null && objectExt<SightMods>(o, MODS) === undefined) return;
  modsOf(o).shroudOverride = range;
}

export function shroudOverrideOf(o: SimObject): number | null {
  return objectExt<SightMods>(o, MODS)?.shroudOverride ?? null;
}

/** Players looking through the object's eyes (a bit mask over player indexes): the players whose spy count on it is above zero. */
export function spiedMaskOf(o: SimObject): number {
  const m = objectExt<SightMods>(o, MODS);
  if (m === undefined) return 0;
  let mask = 0;
  for (let i = 0; i < m.spiedBy.length; i++) if ((m.spiedBy[i] ?? 0) > 0) mask |= 1 << i;
  return mask >>> 0;
}

/** EA `Object::setVisionSpied(setting, byWhom)`: `setting` adds one spy effect by `byWhom`, otherwise takes one away. */
export function setVisionSpied(o: SimObject, setting: boolean, byWhom: number): void {
  const m = modsOf(o);
  while (m.spiedBy.length <= byWhom) m.spiedBy.push(0);
  m.spiedBy[byWhom] = (m.spiedBy[byWhom] ?? 0) + (setting ? 1 : -1);
}

/** The spy count of one player on the object (tests, hash). */
export function spiedCountOf(o: SimObject, byWhom: number): number {
  return objectExt<SightMods>(o, MODS)?.spiedBy[byWhom] ?? 0;
}
