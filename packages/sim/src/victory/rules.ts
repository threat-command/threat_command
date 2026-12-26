// Ways to win (docs/plans/ways-to-win.md section 2): the win-condition constants and the pure rules the victory service reads. The types live in contracts.ts.
import type { PlayerIndex, SimObject, VictoryMode, VictoryRules, World } from '../contracts';
import { packedAs } from '../combat/pack';
import { hasStatus } from '../core/status';

/** The tunable win rules: decapitation ends when any HQ falls; a domination hold lasts three minutes of game time (30 ticks a second). */
export const VICTORY_RULES: VictoryRules = { decapitation: 'anyHq', dominationHoldSeconds: 180 };

/** Every win condition a match may use, in menu order. 'annihilation' is the default. */
export const VICTORY_MODES: readonly VictoryMode[] = ['annihilation', 'decapitation', 'domination'];

/** True for a live object that keeps its owner in a Decapitation match: a headquarters (kind `commandCenter`, under construction too), or a Fray Caravan packed from one (a Hideout, not a Cache). */
export function isHeadquarters(world: Pick<World, 'content'>, o: SimObject): boolean {
  if (o.owner <= 0 || hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying')) return false;
  if (o.template.kinds.includes('commandCenter')) return true;
  return packedAs(world as World, o)?.kinds.includes('commandCenter') === true;
}

/** The holding side of a domination hold: the owners of every objective must be standing and allied to the lowest-index one (the holder). Null when there is no objective, one is unheld, or the holders are not one side. */
export function dominationSide(
  owners: readonly PlayerIndex[],
  players: number,
  allied: (a: PlayerIndex, b: PlayerIndex) => boolean,
  standing: (p: PlayerIndex) => boolean,
): { holder: PlayerIndex; side: PlayerIndex[] } | null {
  if (owners.length === 0) return null;
  let holder = 0;
  for (const p of owners) {
    if (p <= 0 || !standing(p)) return null;
    if (holder === 0 || p < holder) holder = p;
  }
  for (const p of owners) if (p !== holder && !allied(holder, p)) return null;
  const side: PlayerIndex[] = [];
  for (let p = 1; p < players; p++) if (standing(p) && (p === holder || allied(holder, p))) side.push(p);
  return { holder, side };
}
