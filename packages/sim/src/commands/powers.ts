// The command handlers of the special-power and science kernel (Milestone 6b phase 0, decision M6b-D1; docs/components/special-powers.md, sciences.md). REAL code,
// registered by `createWorld` for every world (like `overlay.apply`), so the commands work with any engine parts:
//   - `purchaseScience`   `Player::attemptToPurchaseScience`; refusals `alreadyOwned`, `prerequisites`, `noPurchasePoints`, `notBuildable`;
//   - `specialPower`      each named, owned source fires its own module (`doSpecialPower*`); the button of the source's command set carries the target kind and the science;
//   - `specialPowerShortcut`  fires the player's most ready module (`findMostReadyShortcutSpecialPowerOfType`).
// A refusal is a `commandRejected` with `notReady`, `noScience`, `invalidTarget` or `sourceDisabled`: the SAME verdict the control bar draws (decision M5-D1), so a command
// is accepted exactly when its button is active. `combatDrop`, `hackInternet` and `battlePlan` are registered by their owners (WP-C, WP-C, WP-B) from their parts' `bind`.

import type { Command, CommandDef, CommandRejectReason, CommandSource, ObjectId, PowerSlot, PowerTarget, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { buttonStatus, powerButton, powerTargetVerdict, shortcutButton } from './availability';

function reject(world: World, command: Command, ids: readonly ObjectId[], reason: CommandRejectReason): void {
  world.emit({ type: 'commandRejected', player: command.player, commandType: command.type, objects: [...ids], reason });
}

const live = (world: World, ids: readonly ObjectId[]): SimObject[] =>
  ids.map((id) => world.get(id)).filter((o): o is SimObject => o !== undefined && !hasStatus(o.status, 'destroyed'));

/** A button for a controller's power command that has no button of its own in the source's sets: the controller acts through the template alone (it has no cursor). */
const bareButton = (power: string, action: string): CommandDef => ({
  id: '', action, object: null, upgrade: null, specialPower: power, sciences: [], weaponSlot: null, options: ['needSpecialPowerScience'],
});

/** The button a `specialPower` command goes through for `source`: its own, else (a controller) the shortcut set's, else (a controller) the bare template. */
export function buttonFor(world: World, source: SimObject, power: string, from: CommandSource | undefined, withTarget?: boolean): CommandDef | undefined {
  const own = powerButton(world, source, power, withTarget);
  if (own !== undefined) return own;
  if (from === 'ai') return shortcutButton(world, source.owner, power) ?? bareButton(power, 'specialPower');
  return undefined;
}

function targetOf(command: { target?: ObjectId; pos?: { x: number; y: number }; to?: { x: number; y: number }; objs?: ObjectId[]; yaw?: number; targetPlayer?: number; category?: string }): PowerTarget {
  return {
    ...(command.targetPlayer === undefined ? {} : { player: command.targetPlayer }),
    ...(command.category === undefined ? {} : { category: command.category }),
    ...(command.target === undefined ? {} : { obj: command.target }),
    ...(command.pos === undefined ? {} : { pos: { x: command.pos.x, y: command.pos.y } }),
    ...(command.to === undefined ? {} : { to: { x: (command.to as { x: number } | null)?.x as number, y: (command.to as { y: number } | null)?.y as number } }),
    // the selection (FI-7 A3) is carried as given: it came from a replay or the network, and `powerTargetVerdict` reads it before anything else does
    ...(command.objs === undefined ? {} : { objs: command.objs }),
    ...(command.yaw === undefined ? {} : { yaw: command.yaw }),
  };
}

/** The common tail: the button's verdict, the target, the module's initiate. Returns the refusal, or null once the power started. */
function fire(world: World, source: SimObject, slot: PowerSlot, cmd: CommandDef, command: Extract<Command, { type: 'specialPower' | 'specialPowerShortcut' }>, from: CommandSource | undefined): CommandRejectReason | null {
  const status = buttonStatus(world, source, cmd);
  if (status.state !== 'active') return status.reason ?? 'busy';
  const target = targetOf(command);
  const wrongTarget = powerTargetVerdict(world, command.player, cmd, target, source);
  if (wrongTarget !== null) return wrongTarget;
  return slot.initiate(target, from === 'ai' ? 'ai' : 'player') ? null : 'invalidTarget';
}

const specialPower = (world: World, command: Command, from?: CommandSource): void => {
  if (command.type !== 'specialPower') return;
  // 2050: a person's press that worked says nothing about the rest of the selection. Five Jacks pressed Override on one vehicle: the first took it, and the other four, refused a target that was now
  // their own, put "Invalid target" on the screen. So a person's refusals wait for the whole selection. The AI still hears every one (its units back off on them), and Zero Hour reports each as before.
  const wait = from !== 'ai' && command.power.startsWith('u2050.');
  const held: [ObjectId, CommandRejectReason][] = [];
  let fired = false;
  for (const source of live(world, command.objects)) {
    const button = buttonFor(world, source, command.power, from, command.target !== undefined || command.pos !== undefined);
    const slot = button === undefined ? undefined : world.powers.slotsOf(source).find((s) => s.def.id === command.power);
    // a source without the module cannot do it; a button for the wrong power would not have been found, a bare one is checked here
    const refusal = button === undefined ? 'notInCommandSet' : slot === undefined ? 'invalidTarget' : fire(world, source, slot, button, command, from);
    if (refusal === null) fired = true;
    else if (wait) held.push([source.id, refusal]);
    else reject(world, command, [source.id], refusal);
  }
  if (!fired) for (const [id, reason] of held) reject(world, command, [id], reason);
};

const specialPowerShortcut = (world: World, command: Command, from?: CommandSource): void => {
  if (command.type !== 'specialPowerShortcut') return;
  const slot = world.powers.mostReady(command.player, command.power);
  if (slot === null) return reject(world, command, [], 'invalidTarget');
  const button = shortcutButton(world, command.player, command.power) ?? (from === 'ai' ? bareButton(command.power, 'specialPowerFromShortcut') : undefined);
  if (button === undefined) return reject(world, command, [slot.object.id], 'notInCommandSet');
  const refusal = fire(world, slot.object, slot, button, command, from);
  if (refusal !== null) reject(world, command, [slot.object.id], refusal);
};

const purchaseScience = (world: World, command: Command): void => {
  if (command.type !== 'purchaseScience') return;
  const refusal = world.services.economy.purchaseScience(command.player, command.science);
  if (refusal !== null) reject(world, command, [], refusal);
};

/** Registers the kernel's handlers on a world. */
export function registerPowerHandlers(world: World): void {
  world.registerCommandHandler('purchaseScience', purchaseScience);
  world.registerCommandHandler('specialPower', specialPower);
  world.registerCommandHandler('specialPowerShortcut', specialPowerShortcut);
}
