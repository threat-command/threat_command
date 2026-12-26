// The object's `specialPowerUpdate` slot (Milestone 6b phase 0, real). EA walks the object's behaviour modules for ones that implement `SpecialPowerUpdateInterface`
// (`SpecialPowerModule::initiateIntentToDoSpecialPower`, SpecialPowerModule.cpp:430) and gives the first that accepts the intent the power; an object can carry several
// (a Black Lotus has three `SpecialAbilityUpdate`s, one per ability). The update modules of WP-A, B and C (`specialAbility`, `particleUplinkCannon`, `spectreGunship`,
// `battlePlan`) register themselves here with `addSpecialPowerUpdate` when they are created; the slot is the facade the `power.*` modules call.

import type { CommandRejectReason, PowerTarget, SimObject, SpecialPowerUpdateSlot } from '../contracts';
import { persistClasses } from '../persist/registry';

/** One update module that a power can drive. */
export interface SpecialPowerUpdate {
  /** `isModuleForPower`: the module serves this special-power template id. */
  serves(power: string): boolean;
  /** `doesSpecialPowerUpdatePassScienceTest`; absent = passes. */
  passesScienceTest?(): boolean;
  /** `initiateIntentToDoSpecialPower`: true when the module took the power. */
  initiate(power: string, target: PowerTarget): boolean;
  /**
   * 2050: the module's own verdict on the target of a power it serves (a Blink point, an Override object), asked by `powerTargetVerdict` after the button's own check, so the control bar, the sim
   * and the AI agree on it by construction. Absent = no further condition (every Zero Hour module).
   */
  targetVerdict?(power: string, target: PowerTarget): CommandRejectReason | null;
}

class UpdateFacade implements SpecialPowerUpdateSlot {
  readonly updates: SpecialPowerUpdate[] = [];

  initiate(power: string, target: PowerTarget): boolean {
    for (const u of this.updates) {
      if (!u.serves(power)) continue; // "Validate that we are calling the correct module!"
      if (u.passesScienceTest !== undefined && !u.passesScienceTest()) continue;
      if (u.initiate(power, target)) return true; // executed: do not offer it to the rest (multi-level Spectres, Kris: Aug 2003)
    }
    return false;
  }
}

/** The first serving module's own verdict on the target of `power` for `source` (see `SpecialPowerUpdate.targetVerdict`), or null. */
export function updateTargetVerdict(source: SimObject, power: string, target: PowerTarget): CommandRejectReason | null {
  for (const u of specialPowerUpdatesOf(source)) {
    if (!u.serves(power) || u.targetVerdict === undefined) continue;
    return u.targetVerdict(power, target);
  }
  return null;
}

/** Adds an update module to the object's `specialPowerUpdate` slot (creating the facade on first use). */
export function addSpecialPowerUpdate(obj: SimObject, update: SpecialPowerUpdate): void {
  let facade = obj.slots.specialPowerUpdate as UpdateFacade | undefined;
  if (facade === undefined) {
    facade = new UpdateFacade();
    obj.slots.specialPowerUpdate = facade;
  }
  facade.updates.push(update);
}

/** The update modules registered on an object, in registration (module) order. */
export function specialPowerUpdatesOf(obj: SimObject): readonly SpecialPowerUpdate[] {
  return (obj.slots.specialPowerUpdate as UpdateFacade | undefined)?.updates ?? [];
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(UpdateFacade);
