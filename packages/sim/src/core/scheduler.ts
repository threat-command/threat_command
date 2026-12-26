// Update scheduling (plan 5.3 step 2, decision D4). Real (phase 0 kernel); owner: WP-A.
// Due updates run ordered by (phase, object id, module index). The list is collected before any update runs,
// so objects created during the tick first update on a later tick.
//
// Disabled objects (Milestone 5, EA `GameLogic.cpp:3702`, `UpdateModule.h:178`): a module whose object has any disabled
// flag set runs only when the flags intersect the module's processable set (`ComponentFactory.disabledTypesToProcess`,
// default none). A module that is skipped keeps its due tick, so it runs on the first tick after the object is enabled.

import { disabledMask } from '@threat-command/packs/sim';
import type { ComponentFactory, Phase, SimObject } from '../contracts';

export interface DueUpdate {
  obj: SimObject;
  index: number;
  phase: Phase;
}

const PHASE_RANK: Readonly<Record<Phase, number>> = { initial: 0, physics: 1, normal: 2, final: 3 };

/** Processable-set mask of a factory: none by default, every bit for `'all'`. */
export function processableMask(factory: Pick<ComponentFactory, 'disabledTypesToProcess'>): number {
  const d = factory.disabledTypesToProcess;
  if (d === undefined) return 0;
  return d === 'all' ? 0xffffffff : disabledMask(d);
}

/** True when a module with this processable mask may update while the object has these disabled flags. */
export function mayUpdateWhileDisabled(disabledWord: number, processable: number): boolean {
  return disabledWord === 0 || (disabledWord & processable) !== 0;
}

/**
 * Components due at `tick`. `objects` must be in ascending id (the world's order); `phaseOf` gives the phase of
 * a component by object and module index; `processableOf` its processable-disabled mask. Objects already marked
 * destroyed do not update, and neither do disabled objects whose flags the module does not process.
 */
export function collectDue(
  objects: readonly SimObject[],
  tick: number,
  phaseOf: (obj: SimObject, index: number) => Phase,
  isDestroyed: (obj: SimObject) => boolean,
  processableOf: (obj: SimObject, index: number) => number = () => 0,
): DueUpdate[] {
  const due: DueUpdate[] = [];
  for (const obj of objects) {
    if (isDestroyed(obj)) continue;
    const disabled = obj.disabled[0] ?? 0;
    for (let index = 0; index < obj.components.length; index++) {
      const component = obj.components[index];
      if (component?.update === undefined) continue;
      if ((obj.nextCallTick[index] ?? Number.POSITIVE_INFINITY) > tick) continue;
      if (!mayUpdateWhileDisabled(disabled, processableOf(obj, index))) continue;
      due.push({ obj, index, phase: phaseOf(obj, index) });
    }
  }
  // Array.prototype.sort is stable (ES2019), and the input is already (id, index) ordered, so sorting by phase alone gives (phase, id, index).
  due.sort((a, b) => PHASE_RANK[a.phase] - PHASE_RANK[b.phase]);
  return due;
}
