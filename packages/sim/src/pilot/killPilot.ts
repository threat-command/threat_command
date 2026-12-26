// Owner: WP-B (GLA milestone). `KILL_PILOT` damage and the infantry re-crew (EA `ActiveBody::attemptDamage` DAMAGE_KILLPILOT, ActiveBody.cpp:389-443; `PhysicsBehavior::onCollide`, PhysicsUpdate.cpp:1206-1227;
// `ActionManager::canEnterObject`, ActionManager.cpp:577). Not a component type: the body calls `killPilot`, the `enter` order calls `recrew`.
//   killPilot   on a VEHICLE only. A Combat Bike (a rider-change container): a bike that is moving is killed (the sniper scores it); a standing one is evacuated (which scuttles it) and its rider killed
//               (the sniper scores that). Any other vehicle: DISABLED_UNMANNED, its crew is put out, it goes idle and becomes NEUTRAL (grey) - `vehicleSniped`.
//   recrew      any infantry without `rejectUnmanned` that walks into an unmanned vehicle takes it: the vehicle is no longer unmanned, is flagged `captured`, changes to the infantry's owner and takes its
//               script name, and the infantry is consumed - `recrewed`. A Neutron-shelled vehicle (`unmanned` too) is taken the same way.
// Behind gen.rules/5 content (`isV5Content`): the stock M6b ruleset keeps `killPilot` a no-op and an unmanned vehicle no target for infantry, so no recorded hash moves until integration (decision G-D4).
// Deviations: the dead-man's car bomb (a car bomb detonates when its driver is sniped, Object.cpp:2169) is the infiltrate package's, and deselecting the sniped vehicle is the client's.
// Spec: docs/components/kill-pilot.md.

import type { CommandRejectReason, DamageInfo, SimContent, SimObject, World } from '../contracts';
import { scoreTheKill } from '../combat/body';
import { bodyOf } from '../combat/slots';
import { hasStatus, setStatus } from '../core/status';
import type { OpenContainSlot } from '../contain/types';
import { isV5Content } from '../parts/glaContent';
import { disabledBit } from '@threat-command/packs/sim';

const UNMANNED_BIT = 1 << disabledBit('unmanned');

// persist: cache - per content object, whether its pilot rules are on
const v5 = new WeakMap<SimContent, boolean>();

/** Whether this world runs gen.rules/5 content (the kill-pilot and re-crew rules are on). Cached per compiled content. */
export function pilotRulesOn(world: World): boolean {
  let on = v5.get(world.content);
  if (on === undefined) {
    on = isV5Content(world.content);
    v5.set(world.content, on);
  }
  return on;
}

export const isUnmanned = (o: SimObject): boolean => ((o.disabled[0] ?? 0) & UNMANNED_BIT) !== 0;
const down = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

/** EA `isMoving()` of the unit's AI: it is walking or waiting for its path. */
function moving(o: SimObject): boolean {
  const state = o.slots.locomotion?.state();
  return state === 'moving' || state === 'waitingForPath';
}

/** The EA effect of one `KILL_PILOT` hit on `victim`. The body calls this for the damage type; nothing else changes. */
export function killPilot(world: World, victim: SimObject, info: DamageInfo): void {
  if (!victim.template.kinds.includes('vehicle')) return; // "if( obj->isKindOf( KINDOF_VEHICLE ) )"
  const contain = victim.slots.contain as OpenContainSlot | undefined;
  if (victim.slots.rider !== undefined && contain !== undefined) {
    // "Handle special case for combat bike. We actually will kill the bike by forcing the rider to leave the bike. That way the bike will automatically scuttle and be unusable."
    if (moving(victim)) {
      // "Bike is moving, so just blow it up instead."
      scoreTheKill(world, info.source, victim);
      bodyOf(victim)?.kill(null);
      return;
    }
    const rider = world.get(contain.passengers()[0] ?? 0);
    contain.evacuateInstantly?.(); // "Removing the rider will scuttle the bike."
    if (rider !== undefined) {
      scoreTheKill(world, info.source, rider);
      bodyOf(rider)?.kill(null);
    }
    return;
  }
  if (isUnmanned(victim)) return;
  // "Make it unmanned, so units can easily check the ability to 'take control of it'"; "Convert it to the neutral team so it renders gray giving visual representation that it is unmanned"
  world.setDisabled(victim, 'unmanned', true);
  victim.slots.ai?.stop();
  contain?.evacuateInstantly?.(); // `TransportContain::onCapture`: "If this vehicle was sniped, then instantly eject everyone (otherwise, the next guy to eject will recapture it)"
  world.changeOwner(victim, 0, 'sniped');
  world.emit({ type: 'vehicleSniped', vehicle: victim.id, by: info.source });
}

/**
 * EA `ActionManager::canEnterObject`'s special case: "Any infantry unit can take over any unmanned vehicle", unless it is a `rejectUnmanned` kind. Null when `actor` may take `target`; `notUnmanned` for a
 * vehicle that still has its pilot (the control bar shows the red cursor); `invalidTarget` for anything else.
 */
export function recrewVerdict(world: World, actor: SimObject, target: SimObject): CommandRejectReason | null {
  if (!pilotRulesOn(world)) return 'invalidTarget';
  if (!actor.template.kinds.includes('infantry') || actor.template.kinds.includes('rejectUnmanned')) return 'invalidTarget';
  if (actor === target || down(actor) || down(target) || actor.containedBy !== null) return 'invalidTarget';
  if (!target.template.kinds.includes('vehicle') && !isUnmanned(target)) return 'invalidTarget';
  return isUnmanned(target) ? null : 'notUnmanned';
}

/** Whether `actor` entering `target` is a re-crew (the `enter` order and its handler ask). */
export const canRecrew = (world: World, actor: SimObject, target: SimObject): boolean => recrewVerdict(world, actor, target) === null;

/**
 * The collision (EA `PhysicsBehavior::onCollide`, the ignored-obstacle branch): the infantry takes the vehicle and is consumed. "We need to be able to test whether an object on a team has been captured,
 * so set here that this object was captured", "transfer the name of the infantry to the vehicle ... so the designer can control the vehicle with their scripts". False when it is not (or no longer) allowed.
 */
export function recrew(world: World, infantry: SimObject, vehicle: SimObject): boolean {
  if (!canRecrew(world, infantry, vehicle)) return false;
  const owner = infantry.owner;
  world.setDisabled(vehicle, 'unmanned', false);
  setStatus(vehicle.status, 'captured');
  world.changeOwner(vehicle, owner, 'recrew');
  world.transferName(infantry, vehicle);
  world.emit({ type: 'recrewed', vehicle: vehicle.id, by: infantry.id, owner });
  world.destroy(infantry.id);
  return true;
}
