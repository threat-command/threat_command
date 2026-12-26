// The Fusion Silo's Deep Bore (`deepBore`, docs/components/bore.md, FI-7 S2): the rule of the power the silo hosts. The bore collapses every structure its path passes within 50 of,
// so the rule picks the line that crosses the most enemy structure value.
//
// For each of the three most valuable perceived enemy structures (one per cluster: a seed within `SEPARATE` of one already taken is the same cluster), a line `LEAD` short of it on the side of the
// AI's headquarters, through it, `LENGTH` long. Its score is the build cost of every perceived enemy structure whose footprint lies within `REACH` of the line (each counted once). The best line
// is fired when its score is at least `MIN_SCORE`, and only after the power's own verdict accepts it (the line's length cap, a silo that is free and powered), so the sim takes what the rule picks.
// The bore also takes `UNIT_SHARE` (a fifth) of the health of every ground unit on its line, the AI's own included, so each perceived enemy unit within `REACH` of the line adds that share of its
// build cost to the score and each of the AI's own units on the line takes it off. Buildings still dominate the choice. No random draw; squared distances and the cost table only.

import type { Command, ObjectView, SpecialPowerDef, Vec2 } from '../../contracts';
import { boundingCircleRadius } from '../../spatial/geometry';
import { isBoreTarget, isBoreUnitTarget } from '../../combat/bore';
import { isAlive, isCommandCenterTemplate, isStructure } from '../objects';
import type { AiPlayer } from '../player';
import { perceives } from './threat';

/** The line goes through each of the this many most valuable perceived enemy structures, a cluster each. */
const CLUSTERS = 3;
const SEPARATE = 120;
/** The line starts this far short of the cluster, on the side of the AI's headquarters, and is this long (the button's cap is 1200). */
const LEAD = 200;
const LENGTH = 600;
/** The bore collapses a structure whose footprint is within this of its path (the component's `reach`). */
const REACH = 50;
/** The share of a unit's cost the bore takes (its `unitPercent`, 20). */
const UNIT_SHARE = 0.2;
/** The best line is fired when the enemy structure value it collapses is at least this many credits. */
export const DEEP_BORE_MIN_SCORE = 3000;

const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

/** The distance from a point to the segment from `a` along the unit direction (ux, uy), `len` long, as a squared distance. */
function distSqrToSegment(p: Vec2, a: Vec2, ux: number, uy: number, len: number): number {
  const along = (p.x - a.x) * ux + (p.y - a.y) * uy;
  const s = along < 0 ? 0 : along > len ? len : along;
  return dist2(p, { x: a.x + ux * s, y: a.y + uy * s });
}

/** Whether a structure's footprint lies within `REACH` of the segment: its centre is at most the bounding radius plus `REACH` from the segment. */
function collapsedBy(o: ObjectView, a: Vec2, ux: number, uy: number): boolean {
  const reach = boundingCircleRadius(o.geometry) + REACH;
  return distSqrToSegment(o.pos, a, ux, uy, LENGTH) <= reach * reach;
}

/** The Deep Bore's order for a silo, or null when no line is worth firing. `foes` are the enemy objects the AI can see (`env.foes`). */
export function deepBoreOrder(ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, foes: readonly ObjectView[]): Command | null {
  let hq: Vec2 = src.pos;
  for (const o of ai.tv.mine) if (isStructure(o) && isAlive(o) && isCommandCenterTemplate(o.template)) { hq = o.pos; break; }
  const seeds: { o: ObjectView; cost: number }[] = [];
  for (const o of foes) {
    if (!isBoreTarget(o) || !perceives(o)) continue;
    const cost = ai.w.queries.calcCostToBuild(o.owner, o.template);
    if (cost > 0) seeds.push({ o, cost });
  }
  seeds.sort((a, b) => b.cost - a.cost || a.o.id - b.o.id);
  const taken: ObjectView[] = [];
  for (const s of seeds) {
    if (taken.length >= CLUSTERS) break;
    if (taken.some((t) => dist2(t.pos, s.o.pos) <= SEPARATE * SEPARATE)) continue;
    taken.push(s.o);
  }
  let best: { a: Vec2; b: Vec2 } | null = null;
  let bestScore = DEEP_BORE_MIN_SCORE - 1;
  for (const c of taken) {
    const dx = c.pos.x - hq.x;
    const dy = c.pos.y - hq.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (!(d > 0)) continue;
    const ux = dx / d;
    const uy = dy / d;
    const a: Vec2 = { x: c.pos.x - ux * LEAD, y: c.pos.y - uy * LEAD };
    const b: Vec2 = { x: a.x + ux * LENGTH, y: a.y + uy * LENGTH };
    let score = 0;
    for (const s2 of seeds) if (collapsedBy(s2.o, a, ux, uy)) score += s2.cost;
    for (const o of foes) if (isBoreUnitTarget(o) && perceives(o) && collapsedBy(o, a, ux, uy)) score += UNIT_SHARE * ai.w.queries.calcCostToBuild(o.owner, o.template);
    for (const o of ai.tv.mine) if (isBoreUnitTarget(o) && collapsedBy(o, a, ux, uy)) score -= UNIT_SHARE * ai.w.queries.calcCostToBuild(o.owner, o.template);
    if (score > bestScore && ai.w.queries.powerTargetVerdict(ai.player, src, def.id, a, b) === null) { best = { a, b }; bestScore = score; }
  }
  if (best === null) return null;
  return { type: 'specialPower', player: ai.player, objects: [src.id], power: def.id, pos: { x: best.a.x, y: best.a.y }, to: { x: best.b.x, y: best.b.y } };
}
