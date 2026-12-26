// 2050 objectives (docs/components/objective.md): who an objective structure fires on by itself. `canAutoTarget` (combat/targeting.ts) asks `objectiveHostility` once, beside its enemies test.
//   - 'unheld': the seeker belongs to player 0, carries `objective` with `hostileWhileUnheld`, and the candidate belongs to a player: it is hostile to everyone.
//   - 'held': the seeker belongs to a player, its `objective` has `hostileWhenHeld: 'nonAllies'`, and the candidate is neither the holder's nor an ally's: it fires on everyone but the holder's side.
//   - 'none': everything else, and so every Zero Hour object (none carries `objective`; the answer is a cached template lookup, no per-object scan).
// A neutral seeker has no shroud and no sight (player 0 sees nothing it owns), so it judges what it may see itself (`neutralMaySee`): range alone, but not a stealthed candidate that is
// undetected, and not anything standing under a base shield.

import type { ObjectiveConfig } from '@threat-command/packs/sim';
import { WEAPON_SLOTS } from '../contracts';
import type { SimObject, TemplateDef, World } from '../contracts';
import { weaponsOf } from '../combat/slots';
import { hasStatus } from '../core/status';

export type ObjectiveHostility = 'none' | 'unheld' | 'held';

// persist: derived - the objective config of each template, read once from the immutable content
const configs = new WeakMap<TemplateDef, ObjectiveConfig | null>();

/** The `objective` config of a template, or null when it has none. */
export function objectiveConfigOf(template: TemplateDef): ObjectiveConfig | null {
  let cfg = configs.get(template);
  if (cfg === undefined) {
    const spec = template.components.find((c) => c.type === 'objective');
    cfg = spec === undefined ? null : (spec.config as unknown as ObjectiveConfig);
    configs.set(template, cfg);
  }
  return cfg;
}

/** Whether `seeker` may pick a candidate owned by `candidateOwner` although the two are not enemies, and under which rule. The one rule: the targeting (`objectiveHostility`) and `objectiveThreat` both ask it. */
export function objectiveHostilityTo(world: World, seeker: SimObject, candidateOwner: number): ObjectiveHostility {
  if (candidateOwner <= 0) return 'none';
  const cfg = objectiveConfigOf(seeker.template);
  if (cfg === null) return 'none';
  if (seeker.owner === 0) return cfg.hostileWhileUnheld ? 'unheld' : 'none';
  if (cfg.hostileWhenHeld !== 'nonAllies' || candidateOwner === seeker.owner) return 'none';
  return world.relationship(seeker.owner, candidateOwner) === 'allies' ? 'none' : 'held';
}

/** Whether `seeker` may pick `candidate` although the two are not enemies, and under which rule. */
export function objectiveHostility(world: World, seeker: SimObject, candidate: SimObject): ObjectiveHostility {
  return objectiveHostilityTo(world, seeker, candidate.owner);
}

/** How far a structure's weapons reach: the largest `range` of the weapon set in use now, and that weapon's `minRange` (rules data, measured as the weapon measures: on the gap between bounding circles). */
export interface ObjectiveReach { range: number; minRange: number }

/**
 * Whether the objective structure `obj` will fire on the units and structures of `player` by itself, and how far it reaches. Null when it will not: it has no `objective` component, no weapon in the
 * set in use (the factory, the solar tower), or `player` is on its safe side (a held cannon: its holder and whoever is not the holder's enemy; a held drone tower: its holder and the holder's allies).
 * It asks the targeting's own rule (`canAutoTarget`: the enemies test, then `objectiveHostilityTo`), so the two cannot disagree. It reads the structure's weapon data only: whether a given object of the
 * player is in range, seen, hittable by that weapon (a `ground` weapon cannot hit an aircraft) or hidden (stealth, base shield) is the targeting's call, per object.
 */
export function objectiveThreat(world: World, obj: SimObject, player: number): ObjectiveReach | null {
  if (player <= 0 || objectiveConfigOf(obj.template) === null) return null;
  if (world.relationship(obj.owner, player) !== 'enemies' && objectiveHostilityTo(world, obj, player) === 'none') return null;
  const weapons = weaponsOf(obj);
  if (weapons === undefined) return null;
  let best: ObjectiveReach | null = null;
  for (const slot of WEAPON_SLOTS) {
    const def = weapons.def(slot);
    if (def === null) continue;
    if (best === null || def.range > best.range || (def.range === best.range && def.minRange < best.minRange)) best = { range: def.range, minRange: def.minRange };
  }
  return best;
}

/** A neutral seeker's sight test: the candidate (or what carries it) is not an undetected stealthed unit and does not stand inside a base shield. */
export function neutralMaySee(world: World, candidate: SimObject): boolean {
  const carrier = candidate.containedBy === null ? undefined : world.get(candidate.containedBy);
  const o = carrier ?? candidate;
  if (hasStatus(o.status, 'stealthed') && !hasStatus(o.status, 'detected') && !hasStatus(o.status, 'disguised')) return false;
  const vision = world.vision;
  for (const s of vision.shields?.() ?? []) {
    const shield = world.get(s.id);
    if (shield === undefined) continue;
    const r = s.r * vision.cellSize;
    const dx = o.pos.x - shield.pos.x;
    const dy = o.pos.y - shield.pos.y;
    if (dx * dx + dy * dy <= r * r) return false;
  }
  return true;
}
