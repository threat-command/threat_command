// Owner: WP-A. The M5 command handlers (plan 5.5, 6.2; docs/components/commands.md). Each handler finds the matching button in the
// object's command set and asks `buttonStatus`, the same verdict the control bar draws, so a command is accepted exactly when its
// button is active. A refusal is a `commandRejected` event with the reason; the world has already dropped objects the player
// does not own (`notOwner`) and ids that no longer exist (`unknownObject`).

import { jetControlOf } from '../ai/jet';
import { parkingOf } from '../airfield';
import type { Command, CommandDef, CommandRejectReason, CommandType, ObjectId, SimObject, World } from '../contracts';
import { repairedObject } from '../bridge';
import { canEnterNonContainer } from '../contain';
import type { OpenContainSlot } from '../contain';
import { hasStatus } from '../core/status';
import { overchargeOf } from '../power';
import { productionOf } from '../production';
import { actionButton, buildButton, buttonStatus, upgradeButton } from './availability';
import type { ButtonStatus } from './availability';

type Handler = (world: World, command: Command) => void;

/**
 * The verdict for a command that has no button of its own in every set (rally, evacuate, overcharge): the object's button when its
 * command set has one, else a plain one, so the disabled and hidden rules apply either way.
 */
function verdict(world: World, obj: SimObject, action: string): ButtonStatus {
  const plain: CommandDef = { id: '', action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [] };
  return buttonStatus(world, obj, actionButton(world, obj, action) ?? plain);
}

function reject(world: World, command: Command, ids: readonly ObjectId[], reason: CommandRejectReason): void {
  world.emit({ type: 'commandRejected', player: command.player, commandType: command.type, objects: [...ids], reason });
}

const live = (world: World, ids: readonly ObjectId[]): SimObject[] =>
  ids.map((id) => world.get(id)).filter((o): o is SimObject => o !== undefined && !hasStatus(o.status, 'destroyed'));

/** Resolves a target object that must exist, belong to the player and not be destroyed. */
function ownTarget(world: World, command: Command, id: ObjectId): SimObject | undefined {
  const target = world.get(id);
  if (target === undefined || hasStatus(target.status, 'destroyed')) return undefined;
  return target.owner === command.player ? target : undefined;
}

/** `train`: one entry per `count`, each through the same check as the button; the first refusal stops the rest. */
const train: Handler = (world, command) => {
  if (command.type !== 'train') return;
  const producer = live(world, command.objects)[0];
  if (producer === undefined) return;
  const button = buildButton(world, producer, command.template);
  if (button === undefined) return reject(world, command, command.objects, 'notInCommandSet');
  const production = productionOf(producer);
  if (production === undefined) return reject(world, command, command.objects, 'invalidTarget');
  for (let i = 0; i < (command.count ?? 1); i++) {
    const status = buttonStatus(world, producer, button);
    if (status.state !== 'active') return reject(world, command, command.objects, status.reason ?? 'busy');
    const result = production.queueUnit(command.template, command.gather === false ? { noGather: true } : undefined);
    if (!result.ok) return reject(world, command, command.objects, result.reason);
  }
};

/** `build`: a dozer places a structure. The site check, the money and the structure are the dozer slot's (WP-B). */
const build: Handler = (world, command) => {
  if (command.type !== 'build') return;
  const dozer = live(world, command.objects)[0];
  if (dozer === undefined) return;
  const template = world.content.template(command.template);
  if (template === undefined) return reject(world, command, command.objects, 'notBuildable');
  // A computer player is not held to the button (EA DozerAIUpdate.cpp:1660: the AI "just builds it"); a human is, exactly as the bar draws it.
  if (world.players[dozer.owner]?.type !== 'computer') {
    const button = buildButton(world, dozer, command.template);
    if (button === undefined) return reject(world, command, command.objects, 'notInCommandSet');
    const status = buttonStatus(world, dozer, button);
    if (status.state !== 'active') return reject(world, command, command.objects, status.reason ?? 'busy');
  }
  const slot = dozer.slots.dozer;
  if (slot === undefined) return reject(world, command, command.objects, 'noHandler');
  const result = slot.construct(command.template, command.pos, command.yaw);
  if (!result.ok) reject(world, command, command.objects, result.reason);
};

/** `upgrade`: every named building tries to research it (EA queues it on each selected object). */
const upgrade: Handler = (world, command) => {
  if (command.type !== 'upgrade') return;
  for (const producer of live(world, command.objects)) {
    const button = upgradeButton(world, producer, command.upgrade);
    if (button === undefined) {
      reject(world, command, [producer.id], 'notInCommandSet');
      continue;
    }
    const status = buttonStatus(world, producer, button);
    if (status.state !== 'active') {
      reject(world, command, [producer.id], status.reason ?? 'busy');
      continue;
    }
    const result = productionOf(producer)?.queueUpgrade(command.upgrade);
    if (result === undefined) reject(world, command, [producer.id], 'invalidTarget');
    else if (!result.ok) reject(world, command, [producer.id], result.reason);
  }
};

const cancel: Handler = (world, command) => {
  if (command.type !== 'cancel') return;
  const producer = live(world, command.objects)[0];
  if (producer === undefined) return;
  if (productionOf(producer)?.cancel(command.entry) !== true) reject(world, command, command.objects, 'invalidTarget');
};

const sell: Handler = (world, command) => {
  if (command.type !== 'sell') return;
  for (const obj of live(world, command.objects)) {
    const button = actionButton(world, obj, 'sell');
    if (button === undefined) {
      reject(world, command, [obj.id], 'notInCommandSet');
      continue;
    }
    const status = buttonStatus(world, obj, button);
    if (status.state !== 'active') reject(world, command, [obj.id], status.reason ?? 'busy');
    else if (!world.services.buildAssistant.sell(obj)) reject(world, command, [obj.id], 'busy');
  }
};

const setRally: Handler = (world, command) => {
  if (command.type !== 'setRally') return;
  for (const obj of live(world, command.objects)) {
    const status = verdict(world, obj, 'setRallyPoint');
    if (status.state !== 'active') reject(world, command, [obj.id], status.reason ?? 'busy');
    else obj.slots.exit?.setRally(command.to);
  }
};

const cancelBuild: Handler = (world, command) => {
  if (command.type !== 'cancelBuild') return;
  for (const obj of live(world, command.objects)) {
    if (!hasStatus(obj.status, 'underConstruction') || !world.services.buildAssistant.cancelConstruction(obj)) reject(world, command, [obj.id], 'invalidTarget');
  }
};

const resumeBuild: Handler = (world, command) => {
  if (command.type !== 'resumeBuild') return;
  const target = ownTarget(world, command, command.target);
  if (target === undefined || !hasStatus(target.status, 'underConstruction')) return reject(world, command, command.objects, 'invalidTarget');
  for (const dozer of live(world, command.objects)) {
    if (dozer.slots.dozer === undefined) reject(world, command, [dozer.id], 'invalidTarget');
    else if (!dozer.slots.dozer.resume(target.id)) reject(world, command, [dozer.id], 'busy');
  }
};

/** A bridge or a bridge tower is neutral; a dozer may repair it all the same (EA `canRepairObject` refuses only an enemy's). */
function repairTarget(world: World, command: Command, id: ObjectId): SimObject | undefined {
  const own = ownTarget(world, command, id);
  if (own !== undefined) return own;
  const t = world.get(id);
  if (t === undefined || hasStatus(t.status, 'destroyed') || t.owner !== 0) return undefined;
  return t.template.kinds.includes('bridge') || t.template.kinds.includes('bridgeTower') ? t : undefined;
}

const repair: Handler = (world, command) => {
  if (command.type !== 'repair') return;
  const target = repairTarget(world, command, command.target);
  const body = target === undefined ? undefined : repairedObject(world, target).slots.body;
  if (target === undefined || body === undefined || hasStatus(target.status, 'underConstruction') || body.health >= body.maxHealth) {
    return reject(world, command, command.objects, 'invalidTarget');
  }
  for (const dozer of live(world, command.objects)) {
    if (dozer.slots.dozer === undefined) reject(world, command, [dozer.id], 'invalidTarget');
    else if (!dozer.slots.dozer.repair(target.id)) reject(world, command, [dozer.id], 'busy');
  }
};

/** GLA milestone: a tunnel that will not take `obj`: `tunnelFull` when the player's network has no room left, `invalidTarget` for any other refusal (an aircraft, an enemy's tunnel). Null for every other target. */
function tunnelRefusal(target: SimObject, obj: SimObject): CommandRejectReason | null {
  const slot = target.slots.contain as OpenContainSlot | undefined;
  if (slot?.mode !== 'tunnel' || slot.canContain(obj)) return null;
  return slot.used() >= slot.capacity() ? 'tunnelFull' : 'invalidTarget';
}

const enter: Handler = (world, command) => {
  if (command.type !== 'enter') return;
  const target = world.get(command.target);
  if (target === undefined) return reject(world, command, command.objects, 'invalidTarget');
  for (const obj of live(world, command.objects)) {
    // a container, or (a pilot) a unit whose own collision is the entering: EA sends `aiEnter` for either; an aircraft may also be sent to land at an airfield (Milestone 6),
    // one of its own side only (the airfields it returns to by itself, jet-ai.md R5)
    const lands = parkingOf(target) !== undefined && obj.template.kinds.includes('aircraft') && (obj.owner === target.owner || world.relationship(obj.owner, target.owner) === 'allies');
    if (target.slots.contain === undefined && !canEnterNonContainer(world, obj, target) && !lands) reject(world, command, [obj.id], 'invalidTarget');
    else if (tunnelRefusal(target, obj) !== null) reject(world, command, [obj.id], tunnelRefusal(target, obj) as CommandRejectReason);
    else if (lands && jetControlOf(obj)?.refusedByFull(target) === true) reject(world, command, [obj.id], 'noParking');
    else obj.slots.ai?.enter(target.id, 'player');
  }
};

const evacuate: Handler = (world, command) => {
  if (command.type !== 'evacuate') return;
  for (const obj of live(world, command.objects)) {
    const status = verdict(world, obj, 'evacuate');
    if (status.state !== 'active') reject(world, command, [obj.id], status.reason ?? 'busy');
    else obj.slots.contain?.evacuate();
  }
};

/** `exit`: one passenger leaves the container named in `objects`. */
const exitContainer: Handler = (world, command) => {
  if (command.type !== 'exit') return;
  const container = live(world, command.objects)[0];
  const passenger = ownTarget(world, command, command.passenger);
  if (container === undefined) return;
  // a tunnel's list is the player's whole network: the passenger may have entered at another tunnel (`holds`, GLA milestone)
  const slot = container.slots.contain as OpenContainSlot | undefined;
  if (passenger === undefined || slot === undefined || !(slot.holds?.(passenger) ?? passenger.containedBy === container.id)) {
    return reject(world, command, command.objects, 'invalidTarget');
  }
  const status = verdict(world, container, 'exitContainer');
  if (status.state !== 'active') return reject(world, command, command.objects, status.reason ?? 'busy');
  if (slot.exitOne !== undefined) slot.exitOne(passenger); // WP-C containers: through the door, one per exit delay
  else slot.remove(passenger);
};

const toggleOvercharge: Handler = (world, command) => {
  if (command.type !== 'toggleOvercharge') return;
  for (const obj of live(world, command.objects)) {
    const overcharge = overchargeOf(obj);
    const status = verdict(world, obj, 'toggleOvercharge');
    if (overcharge === undefined || status.state !== 'active') reject(world, command, [obj.id], overcharge === undefined ? 'invalidTarget' : (status.reason ?? 'busy'));
    else overcharge.toggle();
  }
};

// `dock` is WP-B's (`ai/dock`): it needs the dock rules (`canDockAt`) and the truck's preferred dock, which this module does not know.
const HANDLERS: readonly (readonly [CommandType, Handler])[] = [
  ['train', train], ['build', build], ['upgrade', upgrade], ['cancel', cancel], ['sell', sell], ['setRally', setRally],
  ['cancelBuild', cancelBuild], ['resumeBuild', resumeBuild], ['repair', repair], ['enter', enter],
  ['evacuate', evacuate], ['exit', exitContainer], ['toggleOvercharge', toggleOvercharge],
];

export function registerHandlers(world: World): void {
  for (const [type, handler] of HANDLERS) world.registerCommandHandler(type, handler);
}
