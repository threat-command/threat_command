// Kiln's heat powers (docs/plans/2050-fi7-powers.md section 4, K1; the rule is FI-7's, the mechanic is combat/heatSet.ts). Coolant Burst and Stoke are `power:heatSet`
// powers: they set the heat of the owner's Kiln objects (the objects with a `heat` component) inside the power's radius. The AI fires them at the spot that gathers the most of
// those objects that are in a fight (an attack, attack-move, guard or hunt with a victim), so a burst lands on units that are actually fighting:
//
//   Coolant Burst (mode zero)     the spot with the most in-fight Kiln objects at 90% of their cap or more; fired when there are at least 3.
//   Stoke (mode nearCap)          the spot with the most Kiln objects within the radius that are in a fight or still hot, when there are at least 2, their heat averages 50% of the cap or
//                                 less, and their build cost totals at least 600.
//
// Spots are the positions of the candidates themselves, scanned in the AI's object order; a tie goes to the earlier candidate, so the choice is the same on every run. The only
// arithmetic is + - * / and comparisons of squared distances, and every number is read from the view (no random draw).

import type { ObjectView, Vec2 } from '../../contracts';
import { isAlive, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';

/** The heat component as the AI reads it (combat/heat.ts `HeatBody`): the heat now and the cap now. */
interface HeatReading { readonly heat: number; cap(): number }

export const COOLANT_MIN_HOT = 3;
/** The share of the cap a unit must be at for Coolant Burst to be worth a press. */
export const COOLANT_HOT_SHARE = 0.9;
/** Stoke needs this many Kiln units together. Measured on 1,102 scans of three real Kiln matches (FI-7 G): a group of four in a fight never formed, a group of two or more with a mean share of 50% or less formed in 171. */
export const STOKE_MIN_UNITS = 2;
/** The mean share of the cap Stoke needs: at most half, so stoking a group at 50% or less raises its heat. Measured with the same scans (FI-7 G). */
export const STOKE_MAX_MEAN_SHARE = 0.5;
export const STOKE_MIN_WORTH = 600;

const heatOfView = (o: ObjectView): HeatReading | undefined => {
  for (const c of o.components) if (c.type === 'heat') return c as unknown as HeatReading;
  return undefined;
};

/** Whether the unit is in an engagement (an attack, attack-move, guard or hunt that has a victim): the same test `fightOf` makes in doctrine/powers.ts. */
const engaged = (o: ObjectView): boolean => {
  const brain = o.slots.ai;
  const victim = brain?.engagedVictim !== undefined ? brain.engagedVictim() : (brain?.currentVictim?.() ?? null);
  return victim !== null;
};

interface Member { readonly o: ObjectView; readonly heat: HeatReading; readonly worth: number }

/**
 * The spot to fire a heat power at for `mode` within `radius`, or null when no spot meets the rule. Reads only; orders nothing.
 */
export function heatSpot(ai: AiPlayer, mode: 'zero' | 'nearCap', radius: number): Vec2 | null {
  const members: Member[] = [];
  for (const o of ai.tv.mine) {
    if (!isAlive(o) || isUnderConstruction(o) || !isUnit(o) || o.containedBy !== null) continue;
    const heat = heatOfView(o);
    // Stoke also counts a Kiln unit that has fired and not yet cooled (heat above 0): an engaged unit is rarely cold, and a fight is in progress while it is hot
    if (heat === undefined || !(engaged(o) || (mode === 'nearCap' && heat.heat > 0))) continue;
    members.push({ o, heat, worth: ai.w.queries.calcCostToBuild(ai.player, o.template) });
  }
  const r2 = radius * radius;
  let best: Vec2 | null = null;
  let bestCount = 0;
  for (const c of members) {
    if (mode === 'zero' && c.heat.heat < COOLANT_HOT_SHARE * c.heat.cap()) continue;
    let count = 0;
    let heatShare = 0;
    let worth = 0;
    for (const d of members) {
      const dx = d.o.pos.x - c.o.pos.x;
      const dy = d.o.pos.y - c.o.pos.y;
      if (dx * dx + dy * dy > r2) continue;
      if (mode === 'zero') {
        if (d.heat.heat < COOLANT_HOT_SHARE * d.heat.cap()) continue;
        count++;
      } else {
        count++;
        heatShare += d.heat.heat / d.heat.cap();
        worth += d.worth;
      }
    }
    if (mode === 'zero') {
      if (count < COOLANT_MIN_HOT || count <= bestCount) continue;
    } else {
      if (count < STOKE_MIN_UNITS || heatShare > STOKE_MAX_MEAN_SHARE * count || worth < STOKE_MIN_WORTH || count <= bestCount) continue;
    }
    bestCount = count;
    best = { x: c.o.pos.x, y: c.o.pos.y };
  }
  return best;
}
