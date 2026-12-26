// The idle bit of the view snapshot (2050 review step 6, K3): one of the viewer's own units with no order in hand. It is read from state the sim already keeps
// (the AI machine, the supply dock cycle, the dozer's task) and is written only to the snapshot, never to the world hash. Enemies' idle units are not sent (an
// idle bit on an enemy would tell the player what the enemy is doing), so the encoder asks only for the viewer's own objects.
import type { SimObject } from '../contracts';
import { hasStatus } from '../core/status';
import { gatherByte } from '../supply/gather';

/** True for a unit that is not a structure, is outside any transport, is alive, and whose AI machine sits in `idle` with no supply box in hand and no build or repair. */
export function isIdleUnit(o: SimObject, tick: number): boolean {
  if (o.template.kinds.includes('structure')) return false;
  if (o.containedBy !== null) return false;
  if (hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed')) return false;
  const ai = o.slots.ai;
  if (ai === undefined || !ai.isIdle()) return false; // a move, an attack, a guard, a dock or a build is an order in hand
  if (gatherByte(o, tick) !== 0) return false; // a supply box on the way to or from a dock
  const task = o.slots.dozer?.task();
  if (task === 'build' || task === 'repair') return false;
  return true;
}
