// Owner: WP-B (Milestone 6). The availability verdict of the two weapon buttons, kept apart from `weapon.ts` so `availability.ts` can use it without a cycle.

import type { CommandDef, CommandRejectReason, SimObject } from '../contracts';
import { weaponsOf } from '../combat/slots';

/**
 * The per-action verdict of command availability for these two buttons (the `switch` of ControlBarCommand.cpp:1134): a fire button needs an AI and a
 * ready weapon in its slot (or a weapon with no clip reload time, always ready); a switch button needs a weapon in its slot.
 */
export function weaponButtonStatus(obj: SimObject, cmd: CommandDef): { reason: CommandRejectReason | null } {
  const slot = cmd.weaponSlot;
  const weapons = weaponsOf(obj);
  // ControlBarCommand.cpp: a button with USES_MINE_CLEARING_WEAPONSET is judged by the weapon the unit has in its mine-clearing set, even if that set is not the current one
  if (slot !== null && cmd.options.includes('usesMineClearingWeaponSet')) {
    const set = obj.template.weaponSets?.find((s) => s.conditions.includes('mineClearingDetail'));
    return { reason: weapons !== undefined && obj.slots.ai !== undefined && set?.weapons.some((w) => w.slot === slot) === true ? null : 'invalidTarget' };
  }
  if (slot === null || weapons === undefined || weapons.def(slot) === null) return { reason: 'invalidTarget' };
  if (cmd.action === 'fireWeapon') {
    if (obj.slots.ai === undefined) return { reason: 'invalidTarget' };
    if (weapons.clipReloadTicks(slot) === 0) return { reason: null }; // a weapon with no reload time is always available
    return { reason: weapons.ready(slot) ? null : 'busy' };
  }
  return { reason: null };
}
