// Retaliation (the options menu's "Retaliation", EA `ActiveBody::attemptDamage` at the end, `shouldRetaliateAgainstAggressor`, `shouldRetaliate`; ActiveBody.cpp:688-792): while a
// human player's logical retaliation mode is on (`Player::m_logicalRetaliationModeEnabled`, set by the client's choice through `MSG_ENABLE_RETALIATION_MODE`, GameLogicDispatch.cpp:627),
// a unit of theirs that takes damage from an enemy rallies the idle, mobile, armed units of the owner and their allies near it: each goes at the aggressor (`aiGuardRetaliate`: fight it,
// walk back to where it stood, idle). The data are the stock AIData.ini's `MaxRetaliationDistance` and `RetaliationFriendsRadius`.
import type { Command, DamageInfo, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { boundingCircleRadius } from '../spatial/geometry';
import { FIGHT_BACK_CHASE, canFireNow, cannotMove, closingDistance, is2050 } from '../combat/threat';

/** AIData.ini `MaxRetaliationDistance`: an aggressor farther than this from the victim is not chased ("keeps from chasing artillery"). */
export const MAX_RETALIATION_DISTANCE = 200;
/** AIData.ini `RetaliationFriendsRadius`: "retaliator gathers allies within this distance & attacks". */
export const RETALIATION_FRIENDS_RADIUS = 120;

const kind = (o: SimObject, k: string): boolean => o.template.kinds.includes(k);

/** `setRetaliation`: the player's logical mode (EA applies the client's choice at most once a second; here it is the command). */
export function registerRetaliation(world: World): void {
  world.registerCommandHandler('setRetaliation', (w: World, c: Command) => {
    if (c.type !== 'setRetaliation') return;
    const p = w.players[c.player];
    if (p === undefined) return;
    if (c.on) p.retaliation = true;
    else delete p.retaliation;
  });
}

/** `ActiveBody::shouldRetaliateAgainstAggressor`: whether the victim's friends should hear of this attack. */
function worthRetaliating(world: World, victim: SimObject, damager: SimObject | undefined): damager is SimObject {
  if (damager === undefined) return false;
  // EA's friends ask `getAbleToAttackSpecificObject` ("But only if we can attack it!"), which answers not possible for an `UNATTACKABLE` kind and a MASKED object (WeaponSet.cpp:469-476): a helper
  // object (a power's seed, a cloud) that did the damage is never chased. Our `chooseFor` does not look at either, so the test is made here once for every friend.
  if (damager.template.kinds.includes('unattackable') || hasStatus(damager.status, 'masked')) return false;
  if (hasStatus(damager.status, 'airborneTarget')) return false; // "Don't retaliate against aircraft"
  if (world.relationship(damager.owner, victim.owner) !== 'enemies') return false;
  if (kind(victim, 'drone')) return false; // "Drones never retaliate" (and a drone's hurt does not call anyone)
  return true;
}

/**
 * 2050 only (solar.io, 2026-11-23: idle units shot by an enemy never fought back): the longest aggressor a friend is sent after. EA's 200 left a unit standing under fire from any sniper or
 * mortar that out-reached it (Needle 300, Spindle 230, Ember 240) and still blocks the 380-400 artillery (Pyre, Longbow, Sling), which EA's comment says it must not chase. A friend whose
 * own weapon already reaches the aggressor fights it from where it stands whatever the distance.
 */
export const MAX_RETALIATION_DISTANCE_2050 = 320;

/** The 2050 reach applies to a person's units only: the skirmish AI's armies keep EA's 200, so the balance of the AI matches is as it was. */
export const extendedRetaliation = (world: World, o: SimObject): boolean => is2050(o) && world.players[o.owner]?.type === 'human';

/** Whether the aggressor is within `maxDistance` of the victim (bounding circles included): "keeps from chasing artillery". */
function withinReach(victim: SimObject, damager: SimObject, maxDistance: number): boolean {
  const reach = maxDistance + boundingCircleRadius(victim.geometry) + boundingCircleRadius(damager.geometry);
  const dx = damager.pos.x - victim.pos.x;
  const dy = damager.pos.y - victim.pos.y;
  return dx * dx + dy * dy <= reach * reach;
}

export { is2050 };

/**
 * 2050 only (solar.io, 2026-11-07, "By default units should retaliate if they are under attack"): a unit that is hit while it is busy with a move or an attack-move fights back from where it
 * stands, then goes on. A human's move order is the exception, so a retreat still retreats; every move of the skirmish AI is not (its units are `computer` players').
 * Guards fight on their own, workers and haulers keep to their job, and a unit mid-attack keeps its target.
 */
function mayFightBackBusy(them: SimObject, world: World, damager: SimObject): boolean {
  if (!is2050(them) || them.slots.ai?.fightBack === undefined) return false;
  if (kind(them, 'harvester') || kind(them, 'dozer') || kind(them, 'supplyTruck')) return false;
  const ai = them.slots.ai;
  const state = ai.stateName();
  const humanOwner = world.players[them.owner]?.type === 'human';
  if (state === 'attackMove') {
    if ((ai.engagedVictim?.() ?? null) !== null) return false; // already shooting something
  } else if (state !== 'moveTo' || humanOwner) {
    return false; // a human's explicit move is obeyed; any other state is not interrupted
  }
  // only a fight it can take: the aggressor in weapon range, or within a short chase of it (`FIGHT_BACK_CHASE`); a squad shot by far-off artillery walks on
  return couldFireAfterClosing(them, damager);
}

/** 2050 (rule C): the unit has a weapon that can hit `damager` and would have to close at most `FIGHT_BACK_CHASE` to fire (nothing at all when it is already in range). A unit that cannot move needs it in range. */
function couldFireAfterClosing(them: SimObject, damager: SimObject): boolean {
  if (canFireNow(them, damager)) return true;
  if (cannotMove(them)) return false;
  const close = closingDistance(them, damager);
  return close !== null && close <= FIGHT_BACK_CHASE;
}

/** `ActiveBody::shouldRetaliate`: whether this friend may be sent. `busy`: it may be sent from a move or an attack-move too (the 2050 fight-back). */
function mayRetaliate(them: SimObject, busy: boolean): boolean {
  if (kind(them, 'cannotRetaliate') || kind(them, 'immobile') || kind(them, 'drone')) return false;
  const ai = them.slots.ai;
  if (ai === undefined || ai.guardRetaliate === undefined || (!ai.isIdle() && !busy)) return false; // "Any unit that isn't idle won't retaliate"; non-AI objects cannot
  if (hasStatus(them.status, 'stealthed') && !hasStatus(them.status, 'detected')) return false;
  if (hasStatus(them.status, 'usingAbility')) return false; // "If we're using an ability, don't stop"
  if (them.containedBy !== null) return false;
  return true;
}

/** Called by the body once a hit has taken health (EA runs it for any damage that got through, even the killing blow: "we'll still get my nearby friends to get revenge"). */
export function retaliate(world: World, victim: SimObject, info: DamageInfo): void {
  const player = world.players[victim.owner];
  if (player === undefined) return;
  // EA: only a human whose Retaliation option is on. The 2050 game: also the skirmish AI's players (it has no option; it always retaliates)
  const in2050 = is2050(victim);
  if (!(player.type === 'human' ? player.retaliation === true : in2050)) return;
  const damager = info.source === null ? undefined : world.get(info.source);
  if (!worthRetaliating(world, victim, damager)) return;
  const extended = extendedRetaliation(world, victim);
  const maxDistance = extended ? MAX_RETALIATION_DISTANCE_2050 : MAX_RETALIATION_DISTANCE;
  const aggressorNear = withinReach(victim, damager, maxDistance);
  // 2050: with the aggressor out of reach only friends who could fire on it after a short chase answer (a person's also any whose weapon already reaches it). EA: nobody does.
  if (!aggressorNear && !in2050) return;
  // The no-rush window (aiplayer/noRush.ts) is the AIs' promise of no fighting: a shot from one skirmish AI's defender at another's staged army (artillery outranges the gap between two
  // AIs' own grounds) must not rally the victim's friends into a battle. A person's side still retaliates against anyone, and a person's shot is always answered.
  if (world.noRushTicks !== null && world.tick < world.noRushTicks && player.type === 'computer' && world.players[damager.owner]?.type === 'computer') return;
  const radius = RETALIATION_FRIENDS_RADIUS + boundingCircleRadius(victim.geometry);
  const friends = world.services.partition.inRange(
    { x: victim.pos.x, y: victim.pos.y, z: 0 }, radius, 'center2d',
    (o) => o.owner === victim.owner || world.relationship(victim.owner, o.owner) === 'allies',
  );
  for (const them of friends) {
    // 2050 (rule B): a unit that is itself hit while an engagement of its own is under way may turn on the shooter, whatever it is on (ai/states/attack.ts `threatened`)
    if (in2050 && them === victim && them.slots.ai?.threatened?.(damager) === true) continue;
    // 2050: the victim and its friends within the radius fight back from a move or an attack-move too
    const own = in2050 && !them.slots.ai?.isIdle() && mayFightBackBusy(them, world, damager);
    if (!mayRetaliate(them, own)) continue;
    // "But only if we can attack it!"
    const slot = them.slots.weapons?.chooseFor({ kind: 'object', id: damager.id }) ?? null;
    if (slot === null) continue;
    if (in2050) {
      // 2050 (rule A): a defence that cannot move is sent only at a shooter it can fire on now (minimum range included): sent at one it cannot shoot it would flip between guard and idle
      if (cannotMove(them) && !canFireNow(them, damager)) continue;
      // 2050 (rule C): beyond the retaliation reach a friend answers when it could fire on the shooter after closing at most `FIGHT_BACK_CHASE` (a person's also when it already reaches it)
      if (!aggressorNear && !couldFireAfterClosing(them, damager)) continue;
    }
    if (own) them.slots.ai?.fightBack?.(damager.id);
    else them.slots.ai?.guardRetaliate?.(damager.id);
  }
}
