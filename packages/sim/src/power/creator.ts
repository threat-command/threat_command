// Owner: WP-A (Milestone 6b). The creator tag of a `death.powerCompletion` module (EA `SpecialPowerCompletionDie::setCreator`): an object a power makes (its transport, its payload, its
// missile) is tagged with the object that fired the power, so the completion die can tell the script engine which power finished. The first tag wins; `null` is EA's `INVALID_ID` (the
// second plane of a formation, the second bomb). Kept apart from `modules/index.ts` so the creation-list runtime can tag without importing the modules.

import type { ObjectId, SimObject } from '../contracts';

export interface CreatorTag {
  setCreator(id: ObjectId | null): void;
  /**
   * `completeWhenLast` (an addition to EA, set only by the 2050 rules): the module is tagged by whatever makes its object for a power (the power's creation list, the projectile its launcher
   * fires, the gunship it deploys), not only by `DeliverPayload`, and the completion is reported when the LAST such object of the power's firing is gone, not at each death.
   */
  readonly completeWhenLast?: boolean;
  /** The power and creator this module reports, once tagged (null before, and always null without `completeWhenLast`), and whether its die has run. Read by its siblings to find out whether they are the last. */
  /** `completeWhenLast`: the object leaves without dying (a gunship flying off the map): report the end of its part now. */
  finish?(): void;
  tag?(): { creator: ObjectId; power: string; done: boolean } | null;
}

/** Tags the object's completion die with the object that fired the power. Returns whether the object has one. */
export function setPowerCreator(obj: SimObject, creator: ObjectId | null): boolean {
  for (const c of obj.components) {
    if (c.type === 'death.powerCompletion' && typeof (c as unknown as Partial<CreatorTag>).setCreator === 'function') {
      (c as unknown as CreatorTag).setCreator(creator);
      return true;
    }
  }
  return false;
}

/**
 * Tags an object a power made by means other than `DeliverPayload` (a creation list, a launched projectile, a deployed gunship) with the object that fired the power, when its completion die asks
 * for it (`completeWhenLast`). Content without the flag (all of Zero Hour's) is untouched, so the events of a Zero Hour game do not change.
 */
export function tagTrackedByPower(obj: SimObject, creator: ObjectId): boolean {
  for (const c of obj.components) {
    if (c.type === 'death.powerCompletion' && (c as unknown as Partial<CreatorTag>).completeWhenLast === true) {
      (c as unknown as CreatorTag).setCreator(creator);
      return true;
    }
  }
  return false;
}

/** The object is about to be removed without dying: its tracking completion die (`completeWhenLast`) ends its part of the firing now, as its death would have. */
export function finishTrackedByPower(obj: SimObject): void {
  for (const c of obj.components) if (c.type === 'death.powerCompletion' && (c as unknown as Partial<CreatorTag>).completeWhenLast === true) (c as unknown as CreatorTag).finish?.();
}

/** The object is a power's missile or shell still in flight: its completion die (`completeWhenLast`) is tagged with the object that fired the power and has not run yet. */
export function inFlightForPower(obj: SimObject): boolean {
  for (const c of obj.components) {
    if (c.type !== 'death.powerCompletion' || (c as unknown as Partial<CreatorTag>).completeWhenLast !== true) continue;
    const t = (c as unknown as CreatorTag).tag?.();
    return t !== null && t !== undefined && !t.done;
  }
  return false;
}
