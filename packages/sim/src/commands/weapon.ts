// Owner: WP-B (Milestone 6). The `fireWeapon` and `switchWeapon` commands (EA `MSG_DO_WEAPON`, `MSG_DO_WEAPON_AT_OBJECT`, `MSG_DO_WEAPON_AT_LOCATION`,
// `MSG_SWITCH_WEAPONS`, GameLogicDispatch.cpp:518-660; button availability ControlBarCommand.cpp:1290-1345, 1472-1495).
//   fireWeapon   fire the weapon in `slot` at an object, a point, or (neither) at the firer's own spot: the slot is locked until its clip is spent or any
//                other order replaces this one, then the unit goes back to choosing weapons itself (Comanche rocket pods, Burton's knife, a bomb truck's detonation);
//   switchWeapon lock the slot until another switch or a weapon-set change (Ranger flash-bang grenades vs machine gun).
// Both go through command availability, like every M5 command: a command is accepted exactly when the button of the object's command set that names the
// slot is `active`. Spec: docs/components/weapon-commands.md

import type { Command, CommandDef, CommandRejectReason, ObjectId, SimObject, WeaponSlot, World } from '../contracts';
import { weaponsOf } from '../combat/slots';
import type { CombatWeaponsSlot } from '../combat/slots';
import { hasStatus } from '../core/status';
import { buttonStatus, commandSetOf } from './availability';
import type { ButtonStatus } from './availability';

/** The button of the object's command set that does `action` with `slot`, if any. */
export function slotButton(world: World, obj: SimObject, action: 'fireWeapon' | 'switchWeapon', slot: WeaponSlot): CommandDef | undefined {
  const set = commandSetOf(world, obj);
  if (set === undefined) return undefined;
  for (const { command } of set.slots) {
    const def = world.content.commands.get(command);
    if (def !== undefined && def.action === action && def.weaponSlot === slot) return def;
  }
  return undefined;
}

function reject(world: World, command: Command, ids: readonly ObjectId[], reason: CommandRejectReason): void {
  world.emit({ type: 'commandRejected', player: command.player, commandType: command.type, objects: [...ids], reason });
}

const live = (world: World, ids: readonly ObjectId[]): SimObject[] =>
  ids.map((id) => world.get(id)).filter((o): o is SimObject => o !== undefined && !hasStatus(o.status, 'destroyed'));

/** The shared opening of both commands: the button must exist, be active, and the weapon be there. Returns the weapons slot, or null (rejected). */
function checked(world: World, command: Command, obj: SimObject, action: 'fireWeapon' | 'switchWeapon', slot: WeaponSlot): CombatWeaponsSlot | null {
  const button = slotButton(world, obj, action, slot);
  if (button === undefined) {
    reject(world, command, [obj.id], 'notInCommandSet');
    return null;
  }
  const status: ButtonStatus = buttonStatus(world, obj, button);
  if (status.state !== 'active') {
    reject(world, command, [obj.id], status.reason ?? 'busy');
    return null;
  }
  const weapons = weaponsOf(obj);
  if (weapons === undefined) {
    reject(world, command, [obj.id], 'invalidTarget');
    return null;
  }
  return weapons;
}

/** The live mine nearest to `pos` within `reach` plus the mine's own radius. */
function nearestMine(world: World, pos: { x: number; y: number }, reach: number): SimObject | undefined {
  let best: SimObject | undefined;
  let bestD = Number.POSITIVE_INFINITY;
  for (const o of world.objects()) {
    if (!o.template.kinds.includes('mine') || hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'masked')) continue;
    const d = Math.sqrt(((o.pos.x - pos.x) * (o.pos.x - pos.x)) + ((o.pos.y - pos.y) * (o.pos.y - pos.y)));
    if (d <= reach + o.geometry.majorRadius && d < bestD) { best = o; bestD = d; }
  }
  return best;
}

function fireWeapon(world: World, command: Command): void {
  if (command.type !== 'fireWeapon') return;
  const target = command.target === undefined ? undefined : world.get(command.target);
  if (command.target !== undefined && (target === undefined || hasStatus(target.status, 'destroyed'))) return reject(world, command, command.objects, 'invalidTarget');
  for (const obj of live(world, command.objects)) {
    const weapons = checked(world, command, obj, 'fireWeapon', command.slot);
    if (weapons === null) continue;
    const ai = obj.slots.ai;
    if (ai === undefined) {
      reject(world, command, [obj.id], 'invalidTarget');
      continue;
    }
    // a mine-clearing button (`USES_MINE_CLEARING_WEAPONSET`) puts the unit on its mine-clearing weapon set first (GameLogicDispatch.cpp:618)
    if (slotButton(world, obj, 'fireWeapon', command.slot)?.options.includes('usesMineClearingWeaponSet') === true) weapons.setWeaponSetCondition('mineClearingDetail', true);
    // lock it just till the weapon is empty or the attack is "done"
    weapons.lockWeapon(command.slot, 'temporary');
    // AIUpdate.cpp:3519: an anti-mine weapon aimed at a spot attacks the nearest mine around it (the mine's own radius and the weapon's range are the reach)
    const victim = target === undefined && command.pos !== undefined && weapons.def(command.slot)?.damageType === 'disarm' ? nearestMine(world, command.pos, weapons.def(command.slot)?.range ?? 0) : undefined;
    if (target !== undefined) ai.attackObject(target.id);
    else if (victim !== undefined) ai.attackObject(victim.id);
    else ai.attackPosition(command.pos === undefined ? { x: obj.pos.x, y: obj.pos.y } : { x: command.pos.x, y: command.pos.y });
  }
}

function switchWeapon(world: World, command: Command): void {
  if (command.type !== 'switchWeapon') return;
  for (const obj of live(world, command.objects)) {
    const weapons = checked(world, command, obj, 'switchWeapon', command.slot);
    if (weapons === null) continue;
    // locked until un-switched, or switched to something else
    if (!weapons.lockWeapon(command.slot, 'permanent')) reject(world, command, [obj.id], 'invalidTarget');
  }
}

/** Called from `parts/m6b.ts` `bind`. */
export function registerWeaponCommands(world: World): void {
  world.registerCommandHandler('fireWeapon', fireWeapon);
  world.registerCommandHandler('switchWeapon', switchWeapon);
}
