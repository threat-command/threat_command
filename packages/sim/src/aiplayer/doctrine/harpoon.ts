// The pinning tether's rules (docs/components/tether.md; FI-6b-AI of docs/plans/2050-faction-identity.md section 12, the AI half of D2 in docs/plans/2050-ai-roster-d2.md). The `harpoon` power of a unit
// with a `tether` component in mode `pin` links one enemy object that the sim's own verdict accepts (a visible enemy of the component's kinds in range, not linked already; a helicopter is dragged
// down, an aircraft that needs a runway is refused). A pinned ground vehicle cannot move, a dragged helicopter lands: both keep their guns, so the value is that the wave can finish them.
//
// Rule (`harpoonOrder`, called by the abilities registry for each ready source at its own offset in the scan interval): in this order,
//   1. an enemy aircraft the verdict takes, the most costly (an aircraft is the one thing a ground wave cannot reach, and a pin brings it down);
//   2. an enemy ground vehicle that is moving and costs at least `MOVING_VALUE` (a pin stops it running), or costs at least `PINNED_VALUE` wherever it stands, the most costly.
// A cheaper standing vehicle is left alone: the reload is long and a target worth the harpoon may come. Perceived enemies only (`perceives`). Ties go to the lower id.
// The unit stays where it is after the press (the registry's `TOGGLES`): it keeps fighting, and its team's next order stands.

import type { Command, ObjectView, SpecialPowerDef } from '../../contracts';
import type { BitWords } from '../../contracts';
import { hasStatus } from '../../core/status';
import { isUnit } from '../objects';
import type { AiPlayer } from '../player';
import { costOf, fitsTarget, isMoving, pressOf } from './kilnShared';
import { perceives } from './threat';

/** A vehicle that is moving is pinned when it costs at least this much (credits). */
export const MOVING_VALUE = 400;
/** A vehicle that stands still is pinned only when it costs at least this much (credits). */
export const PINNED_VALUE = 1000;

const flies = (o: ObjectView): boolean => o.layer === 'air' || hasStatus(o.status as unknown as BitWords, 'airborneTarget');

/** The press of `src`'s tether power on the best target, or null. `foes` are the enemy objects, ascending id. */
export function harpoonOrder(ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, foes: readonly ObjectView[]): Command | null {
  let air: ObjectView | null = null;
  let airCost = -1;
  let ground: ObjectView | null = null;
  let groundCost = -1;
  for (const o of foes) {
    if (!isUnit(o) || !perceives(o) || o.containedBy !== null) continue;
    const c = costOf(ai, o);
    if (flies(o)) {
      if (c > airCost && fitsTarget(ai, src, def, o)) { air = o; airCost = c; }
    } else if (c > groundCost && (c >= PINNED_VALUE || (c >= MOVING_VALUE && isMoving(o))) && fitsTarget(ai, src, def, o)) {
      ground = o;
      groundCost = c;
    }
  }
  const t = air ?? ground;
  return t === null ? null : pressOf(ai, src, def, t);
}
