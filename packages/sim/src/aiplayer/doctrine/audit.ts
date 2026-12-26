// The Audit's mark (`auditMark`, combat/audit.ts; docs/skins/2050/null-directive.md). The Audit presses it on the visible enemy object that most own Null Directive units are shooting now,
// when at least `AUDIT_SHOOTERS` of them are: every shot they fire at it hits harder while the mark lasts. Ties go to the costlier object, then the lower id. The rule names no unit; it is keyed on the
// power's mechanic and reads the sim's own verdict, so it offers only what the sim takes. No random draw.

import type { Command, ObjectView, SpecialPowerDef } from '../../contracts';
import { isAlive, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import { costOf, fitsTarget, pressOf, victimIdOf } from './kilnShared';
import { perceives } from './threat';

/** Own units shooting one object for a mark. */
export const AUDIT_SHOOTERS = 3;

/** `auditMark`: the enemy object that most own units are shooting, when enough of them are. */
export function auditOrder(ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, foes: readonly ObjectView[]): Command | null {
  const shooters = new Map<number, number>();
  for (const u of ai.tv.mine) {
    if (!isUnit(u) || !isAlive(u)) continue;
    const v = victimIdOf(u);
    if (v !== null) shooters.set(v, (shooters.get(v) ?? 0) + 1);
  }
  let best: ObjectView | null = null;
  let bestN = 0;
  let bestCost = -1;
  for (const o of foes) {
    const n = shooters.get(o.id) ?? 0;
    if (n < AUDIT_SHOOTERS || !perceives(o)) continue;
    const c = costOf(ai, o);
    if (n < bestN || (n === bestN && c <= bestCost) || !fitsTarget(ai, src, def, o)) continue;
    best = o;
    bestN = n;
    bestCost = c;
  }
  return best === null ? null : pressOf(ai, src, def, best);
}
