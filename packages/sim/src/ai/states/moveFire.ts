// 2050 rule F (docs/decisions.md, "2050 units fight back"; solar.io: "Units walk away under fire"): a 2050 vehicle with a traversing turret keeps obeying its move order and shoots what is in
// reach with the turret while it drives. Only the turret turns: the hull is never faced at the victim, the goal is never touched, so the unit does not stop, slow or leave its path.
//
// Which units: a 2050 unit with a locomotion whose weapon on the victim is controlled by a turret (`turrets.controls(slot)`). A weapon fused to the hull (the Hail), a unit with no turret and every
// infantry unit do nothing here. Where: the plain move state only (`MoveToState`), whoever owns the unit; attack-move, guard and the approach of an attack order have their own scans.
//
// Cost: one pick when the move order is taken (`pickOnOrder`), then a victim is picked at the unit's mood-check rate, staggered by object id, through the same threat-ranked query idle acquisition uses (one `findRanked` per pick, behind `pickVictim` so
// the perf track's victim lists can replace it). Between picks the victim is kept while it is alive, an enemy and in range; the per-tick work is that check and the turret's aim-and-fire step.
import type { ObjectId, SimObject, Target, WeaponSlot } from '../../contracts';
import { hasStatus } from '../../core/status';
import { attackStep } from '../../combat/attack';
import { turretsOf } from '../../combat/slots';
import { is2050, threatTier } from '../../combat/threat';
import type { AiEnv } from '../machine';

/** Pick rate when the unit's own mood check rate is not set (idle's fallback). */
const DEFAULT_PICK_TICKS = 30;

/**
 * Whether the unit may fire on its own at all: what idle acquisition asks (`autoAcquire`, not dying), what a retaliating friend asks (not hidden, not using an ability, not carried), and the
 * person's Retaliation option (`ai/retaliate.ts`: a person's side fires back only with it on; the skirmish AI's always does). There is no hold-fire stance in the game.
 */
function mayFire(env: AiEnv): boolean {
  const o = env.obj;
  if (!env.cfg.autoAcquire) return false;
  if (hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed')) return false;
  if (hasStatus(o.status, 'stealthed') && !hasStatus(o.status, 'detected')) return false;
  if (hasStatus(o.status, 'usingAbility') || o.containedBy !== null) return false;
  const player = env.world.players[o.owner];
  if (player === undefined) return false;
  return player.type === 'human' ? player.retaliation === true : true;
}

/**
 * The no-rush window (`SimConfig.noRushTicks`) is the skirmish AIs' promise of no fighting: while it lasts a computer player's moving unit fires at no computer player's object. The general rule
 * (`combat/quietOpening.ts`) lets such a unit still answer an enemy on its own ground, but it asks a gate that only the AI controller registers (it knows the AI's base), and a replay of the command
 * log runs with the controllers off, so a gate read here would let live and replay disagree on whether the turret fires (u2050.no-rush-3min-defends, tick 4393). Rule F therefore reads only the
 * world: the window, and who owns the two units. A person's unit, and any shot at a person's, is never held back.
 */
function quietWindow(env: AiEnv, other: SimObject): boolean {
  const world = env.world;
  if (world.noRushTicks === null || world.tick >= world.noRushTicks) return false;
  return world.players[env.obj.owner]?.type === 'computer' && world.players[other.owner]?.type !== 'human';
}

/** The slot the unit would fire at `other` with, when it is a turret's and `other` is alive, an enemy and in reach now, and the no-rush window does not forbid it; else null. */
function turretSlot(env: AiEnv, other: SimObject, target: Target): WeaponSlot | null {
  const weapons = env.weapons();
  const turrets = turretsOf(env.obj);
  if (weapons === undefined || turrets === undefined) return null;
  if (quietWindow(env, other)) return null;
  if (hasStatus(other.status, 'dying') || hasStatus(other.status, 'destroyed')) return null;
  if (env.world.relationship(env.obj.owner, other.owner) !== 'enemies') return null;
  const slot = weapons.chooseFor(target);
  if (slot === null || !turrets.controls(slot) || !weapons.inRange(slot, target)) return null;
  return slot;
}

/** The one range query of a pick: the best enemy in reach whose weapon on it sits on a turret (the threat ranking of idle acquisition, `Targeting.findRanked`). */
function pickVictim(env: AiEnv, range: number): ObjectId | 0 {
  const found = env.world.services.combat.targeting.findRanked(env.obj, range, {
    filter: (o) => turretSlot(env, o, { kind: 'object', id: o.id }) !== null,
  });
  return found === null ? 0 : found.id;
}

/**
 * A move order has just been taken (`MoveToState.enter`), so a unit already shooting does not drop its victim and wait for the next staggered pick tick. `was` is the enemy it was engaged on:
 * kept when its turret can still fire on it (no query); otherwise the one query this rule makes for the order. Returns the victim to start with (0: none, and always 0 for a unit the rule
 * does not apply to, which makes no query).
 */
export function pickOnOrder(env: AiEnv, was: ObjectId | undefined): ObjectId | 0 {
  if (turretsOf(env.obj) === undefined) return 0;
  const weapons = env.weapons();
  if (weapons === undefined || env.loco() === undefined || !is2050(env.obj) || !mayFire(env)) return 0;
  const old = was === undefined ? undefined : env.world.get(was);
  if (old !== undefined && turretSlot(env, old, { kind: 'object', id: old.id }) !== null) return old.id;
  const range = weapons.maxRange();
  return range > 0 ? pickVictim(env, range) : 0;
}

/**
 * One tick of a moving unit's turret fire. `held` is the victim kept from the last tick (0: none); returns the victim to keep. Never touches the locomotion.
 */
export function fireWhileMoving(env: AiEnv, held: ObjectId | 0): ObjectId | 0 {
  if (turretsOf(env.obj) === undefined) return 0;
  const weapons = env.weapons();
  if (weapons === undefined || env.loco() === undefined || !is2050(env.obj) || !mayFire(env)) return 0;

  // A victim that is a tier 0 threat (armed and able to hit this unit) is kept; any other is looked over again at each pick tick, as a rule B engagement rescans (ai/states/attack.ts).
  let victim = held;
  const rate = env.cfg.moodCheckTicks > 0 ? env.cfg.moodCheckTicks : DEFAULT_PICK_TICKS;
  if ((env.tick + env.obj.id) % rate === 0) {
    const current = victim === 0 ? undefined : env.world.get(victim);
    const range = weapons.maxRange();
    if ((current === undefined || threatTier(env.obj, current) !== 0) && range > 0) {
      const better = pickVictim(env, range); // the query measures from the middle of the victim, the weapon from its edge: a held victim the query misses is still shot while the turret reaches it
      if (better !== 0) victim = better;
    }
  }
  if (victim === 0) return 0;
  const other = env.world.get(victim);
  if (other === undefined) return 0;
  const target: Target = { kind: 'object', id: victim };
  if (turretSlot(env, other, target) === null) return 0;
  attackStep(env.obj, target, other.pos); // a turret's slot: aims the turret, never the hull
  return victim;
}
