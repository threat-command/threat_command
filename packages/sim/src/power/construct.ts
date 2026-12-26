// `specialPowerConstruct` (GLA milestone phase 0, decision G-D2). REAL code up to the power slot's `initiate`. EA `GUI_COMMAND_SPECIAL_POWER_CONSTRUCT` (the Sneak Attack): the button names
// a special power AND an object (`Object = GLASneakAttackTunnelNetwork`). The player places the object's ghost like a structure; the placement is checked as a build site; then
// `MSG_DO_SPECIAL_POWER_AT_LOCATION` fires the power at the spot with the heading. Here the command carries the position and yaw, the handler checks the site for the button's object
// with the build assistant (the `dozerConstruct` checker), and calls `slot.initiate({ pos, yaw })`; the power module (`power.spawn` with `createAtLocation`, WP-A) does the rest.
// Same verdict as the button (decision M5-D1): the science, the source being finished and enabled, and the power being ready. Spec: docs/components/special-power-construct.md.

import type { BuildCheck, Command, CommandDef, CommandRejectReason, CommandSource, ObjectId, PowerSlot, SimObject, Vec2, World } from '../contracts';
import { hasStatus } from '../core/status';
import { buttonStatus, commandSetOf } from '../commands/availability';

/** The checks a placement ghost makes (`ui/query.ts` `PLACEMENT_CHECKS`): terrain, a clear path for a mobile builder (none for a structure), no overlap, revealed ground. */
const SITE_CHECKS: readonly BuildCheck[] = ['terrain', 'clearPath', 'noOverlap', 'shroud'];

type Construct = Extract<Command, { type: 'specialPowerConstruct' | 'specialPowerConstructShortcut' }>;

function reject(world: World, command: Command, ids: readonly ObjectId[], reason: CommandRejectReason): void {
  world.emit({ type: 'commandRejected', player: command.player, commandType: command.type, objects: [...ids], reason });
}

const live = (world: World, ids: readonly ObjectId[]): SimObject[] =>
  ids.map((id) => world.get(id)).filter((o): o is SimObject => o !== undefined && !hasStatus(o.status, 'destroyed'));

/** The `specialPowerConstruct` button of `source`'s command set for `power`. */
export function powerConstructButton(world: World, source: SimObject, power: string): CommandDef | undefined {
  const set = commandSetOf(world, source);
  if (set === undefined) return undefined;
  for (const { command } of set.slots) {
    const def = world.content.commands.get(command);
    if (def !== undefined && def.action === 'specialPowerConstruct' && def.specialPower === power) return def;
  }
  return undefined;
}

/** The shortcut-bar twin (action `specialPowerConstructFromShortcut`) in the player's faction shortcut set. */
export function powerConstructShortcutButton(world: World, player: number, power: string): CommandDef | undefined {
  const faction = world.content.factions.get(world.players[player]?.faction ?? '');
  const set = faction?.powerShortcutSet == null ? undefined : world.content.commandSets.get(faction.powerShortcutSet);
  if (set === undefined) return undefined;
  for (const { command } of set.slots) {
    const def = world.content.commands.get(command);
    if (def !== undefined && def.action === 'specialPowerConstructFromShortcut' && def.specialPower === power) return def;
  }
  return undefined;
}

/** A button for a controller's construct command that has none in the source's sets: the controller acts through the template and the object it names. */
const bareButton = (power: string, action: string, object: string | null): CommandDef => ({
  id: '', action, object, upgrade: null, specialPower: power, sciences: [], weaponSlot: null, options: ['needSpecialPowerScience'],
});

/** True when the object of `button` may stand at the site; the build assistant's own code says why not (`illegalLocation` is the sim's answer to all of them). */
export function constructSiteLegal(world: World, source: SimObject, object: string, pos: Vec2, yaw: number): boolean {
  return world.services.buildAssistant.isLegalToBuild(source, object, pos, yaw, SITE_CHECKS) === 'ok';
}

/** The common tail: the button's verdict, the site, the module's initiate. Returns the refusal, or null once the power started. */
function fire(world: World, source: SimObject, slot: PowerSlot, button: CommandDef, command: Construct, from: CommandSource | undefined): CommandRejectReason | null {
  const status = buttonStatus(world, source, button);
  if (status.state !== 'active') return status.reason ?? 'busy';
  if (button.object === null) return 'invalidTarget';
  if (!constructSiteLegal(world, source, button.object, command.pos, command.yaw)) return 'illegalLocation';
  return slot.initiate({ pos: { x: command.pos.x, y: command.pos.y }, yaw: command.yaw }, from === 'ai' ? 'ai' : 'player') ? null : 'invalidTarget';
}

/** The object a controller's bare construct button places: the first `specialPowerConstruct` button of any command set that names the power (the ruleset's one button). */
function objectOfPower(world: World, power: string): string | null {
  for (const def of world.content.commands.values()) if (def.action === 'specialPowerConstruct' && def.specialPower === power) return def.object;
  return null;
}

/** Registers the two construct commands on a world. */
export function registerPowerConstruct(world: World): void {
  world.registerCommandHandler('specialPowerConstruct', (w, command, from) => {
    if (command.type !== 'specialPowerConstruct') return;
    for (const source of live(w, command.objects)) {
      const button = powerConstructButton(w, source, command.power) ?? (from === 'ai' ? powerConstructShortcutButton(w, source.owner, command.power) ?? bareButton(command.power, 'specialPowerConstruct', objectOfPower(w, command.power)) : undefined);
      if (button === undefined) {
        reject(w, command, [source.id], 'notInCommandSet');
        continue;
      }
      const slot = w.powers.slotsOf(source).find((s) => s.def.id === command.power);
      const refusal = slot === undefined ? 'invalidTarget' : fire(w, source, slot, button, command, from);
      if (refusal !== null) reject(w, command, [source.id], refusal);
    }
  });
  world.registerCommandHandler('specialPowerConstructShortcut', (w, command, from) => {
    if (command.type !== 'specialPowerConstructShortcut') return;
    const slot = w.powers.mostReady(command.player, command.power);
    if (slot === null) return reject(w, command, [], 'invalidTarget');
    const button = powerConstructShortcutButton(w, command.player, command.power) ?? (from === 'ai' ? bareButton(command.power, 'specialPowerConstructFromShortcut', objectOfPower(w, command.power)) : undefined);
    if (button === undefined) return reject(w, command, [slot.object.id], 'notInCommandSet');
    const refusal = fire(w, slot.object, slot, button, command, from);
    if (refusal !== null) reject(w, command, [slot.object.id], refusal);
  });
}
