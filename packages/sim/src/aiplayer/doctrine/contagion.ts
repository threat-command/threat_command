// The Contagion rule (FI-7 S3, docs/components/contagion.md; fired from `firePowers` in powers.ts for the power use `infantry`, a name kept from the soldiers' virus). Contagion is a computer virus: it
// crashes and burns machines (vehicles, aircraft, drones, robots) and never touches soldiers, so the worth of a spot is not the superweapon worth search's (which prices structures and counts units
// against the spot): it is the summed build cost of the enemy's machines in the open within the cast radius of it. Which units count is the sim's own predicate, `isVirusTarget` (combat/contagion.ts),
// so the AI never aims at a crowd the virus would ignore. The candidates are the positions of those machines, so the spot is always on a crowd; the best worth wins, a tie goes to the lower object id.
// The press is made when the best worth is at least `MIN_CONTAGION_WORTH`, and only to a spot the sim's own verdict accepts. No random draw: lists are walked in the order `objectsOfPlayer` gives
// (ascending object id) and distances are compared squared.

import { isVirusTarget } from '../../combat/contagion';
import type { ObjectView, PlayerIndex, Vec2 } from '../../contracts';
import { isAlive, isUnderConstruction } from '../objects';
import type { AiPlayer } from '../player';
import { objectsOfPlayer } from '../world';

/** The crowd must be worth at least this much of build cost (about two vehicles' worth; a placeholder the balance gate tunes). */
export const MIN_CONTAGION_WORTH = 2000;

/** A machine the virus could take: a vehicle, aircraft, drone or robot in the open (not in a building or a transport), by the sim's own predicate. */
const catchable = (o: ObjectView): boolean =>
  isAlive(o) && !isUnderConstruction(o) && o.containedBy === null && isVirusTarget(o);

/** The best spot against `enemy`'s machines for a cast of `radius`, with the worth of the machines it reaches, or null when the enemy has none in the open. */
export function contagionTarget(ai: AiPlayer, enemy: PlayerIndex, radius: number): { pos: Vec2; value: number } | null {
  const machines = objectsOfPlayer(ai, enemy).filter(catchable);
  const cost = machines.map((s) => ai.w.queries.calcCostToBuild(enemy, s.template));
  const r2 = radius * radius;
  let best: { pos: Vec2; value: number } | null = null;
  for (const centre of machines) {
    let value = 0;
    for (let i = 0; i < machines.length; i++) {
      const dx = machines[i]!.pos.x - centre.pos.x;
      const dy = machines[i]!.pos.y - centre.pos.y;
      if (dx * dx + dy * dy <= r2) value += cost[i]!;
    }
    if (best === null || value > best.value) best = { pos: { x: centre.pos.x, y: centre.pos.y }, value };
  }
  return best;
}
