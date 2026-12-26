// Attack priority sets (EA `AttackPriorityInfo`, `AI::findClosestEnemy`'s victim choice; AI.cpp:587-729, ScriptEngine.cpp:152-195). A set names a default priority and a priority
// per template; the `setAttackPriority` command assigns a set to units, and a hunting unit prefers the victim with the highest priority, discounted by one per
// `AttackPriorityDistanceModifier` of distance. The assignments live beside the world (`World.persistent`, so a checkpoint keeps them), and are hashed through the units' hunt
// behaviour. Docs: skirmish-ai.md.

import type { AiGameData, ObjectId, SimObject, World } from '../contracts';
import { aiPlanKey } from '../content/skirmishAi';
import { hasStatus } from '../core/status';

/** `AttackPriorityDistanceModifier`: the stock `AIData.ini` value (100) when the ruleset carries none. */
export const DEFAULT_DISTANCE_MODIFIER = 100;

/** The assignments of a world (save/load stage 2: per-world state, `World.persistent`, so a checkpoint keeps them). */
const assignmentsOf = (world: World): Map<ObjectId, string> => world.persistent('aiplayer.attackPriority', () => new Map<ObjectId, string>());

export function assignPriority(world: World, unit: ObjectId, set: string | null): void {
  const map = assignmentsOf(world);
  if (set === null) map.delete(unit);
  else map.set(unit, set);
}

export function prioritySetName(world: World, unit: ObjectId): string | null {
  return assignmentsOf(world).get(unit) ?? null;
}

function distanceModifier(gd: AiGameData): number {
  const v = (gd as { attackPriorityDistanceModifier?: number }).attackPriorityDistanceModifier;
  return typeof v === 'number' && v > 0 ? v : DEFAULT_DISTANCE_MODIFIER;
}

/** Priority of a template in a unit owner's set, or null when the unit has no set. */
export function priorityOf(world: World, unit: SimObject, templateId: string): number | null {
  const name = prioritySetName(world, unit.id);
  if (name === null) return null;
  const state = world.players[unit.owner];
  if (state === undefined) return null;
  // the plan the player plays (`skirmishControllers`): a general's own plan when the player owns its upgrade, else the faction's. The faction's plan alone read a general's raid priorities (`attackFirst`) as Standard's.
  const general = world.content.factions.get(state.faction)?.generals?.find((g) => state.upgrades.has(g.upgrade));
  const def = (general === undefined ? undefined : world.content.skirmishAi.get(aiPlanKey(state.faction, general.upgrade))) ?? world.content.skirmishAi.get(state.faction);
  const set = def?.attackPrioritySets.find((s) => s.name === name);
  if (set === undefined) return null;
  return set.entries.find((e) => e.template === templateId)?.priority ?? set.defaultPriority;
}

/**
 * `AI::findClosestEnemy` with a priority set: walk the candidates nearest first, skip priority 0, discount by distance, keep the best discounted priority (ties to the higher raw
 * priority, then the nearer). `candidates` come with their distance; without a set the nearest wins.
 */
export function chooseVictim<T extends SimObject>(world: World, unit: SimObject, candidates: readonly { obj: T; distance: number }[]): T | null {
  if (candidates.length === 0) return null;
  if (prioritySetName(world, unit.id) === null) return (candidates[0] as { obj: T }).obj;
  const mod = distanceModifier(world.gameData.ai);
  let best: T | null = null;
  let effective = 0;
  let actual = 0;
  for (const c of candidates) {
    const cur = priorityOf(world, unit, c.obj.template.id);
    if (cur === null || cur === 0) continue;
    const modifier = Math.trunc(c.distance / mod);
    let modPriority = cur - modifier;
    if (modPriority < 1) modPriority = 1;
    if (modPriority > effective) {
      effective = modPriority;
      actual = cur;
      best = c.obj;
    }
    if (modPriority === effective && cur > actual) {
      effective = modPriority;
      actual = cur;
      best = c.obj;
    }
  }
  return best;
}

/**
 * `AIAttackSquadState::chooseVictim` (AIStates.cpp:5964-6020): which member of a squad a unit attacks, by the difficulty of its player. Easy picks a random one, normal the closest, hard
 * the first (so a whole group shoots the same unit). Orders given by a human always use the hard rule. The core scripts never send a team against a squad, so nothing calls this yet;
 * it is the rule the attack-squad order will use, pinned by a vector test. `draw` is the caller's random integer in [lo, hi].
 */
export function chooseSquadVictim<T extends SimObject>(world: World, hunter: SimObject, squad: readonly T[], source: 'player' | 'ai', draw: (lo: number, hi: number) => number): T | null {
  const live = squad.filter((o) => !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying'));
  if (live.length === 0) return null;
  const difficulty = source === 'player' ? 'hard' : (world.players[hunter.owner]?.difficulty ?? 'normal');
  if (difficulty === 'easy') return live[draw(0, live.length - 1)] ?? null;
  if (difficulty === 'normal') {
    let best: T | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const o of live) {
      const d = (o.pos.x - hunter.pos.x) * (o.pos.x - hunter.pos.x) + (o.pos.y - hunter.pos.y) * (o.pos.y - hunter.pos.y);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }
  return live[0] ?? null;
}
