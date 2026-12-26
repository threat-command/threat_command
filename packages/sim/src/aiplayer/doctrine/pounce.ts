import type { UnitRule } from './abilities';
import { pressOf } from './kilnShared';
import { perceives } from './threat';
import { jumpFits } from './vesper';

/** A foe nearer than this is already in saw reach of a short run; the leap would gain nothing. */
export const POUNCE_MIN = 50;
/** The leap's own reach is 120 (the power's `maxRange`); aim a little inside it so the landing spot search still fits. */
export const POUNCE_MAX = 110;

/** A Ripper with a visible enemy ground unit or structure just out of saw reach leaps onto the nearest one. The jet pack's own verdict (`canLaunch`) and the power's pick the target, as the Vesper's jumps do. */
export const pounce: UnitRule = (env, ai, src, def) => {
  let best: { id: number; x: number; y: number; d: number } | null = null;
  for (const foe of env.foes) {
    if (foe.layer === 'air' || foe.containedBy !== null || !perceives(foe) || ai.w.vision.sightOf(ai.player, foe) !== 'visible') continue;
    const dx = foe.pos.x - src.pos.x;
    const dy = foe.pos.y - src.pos.y;
    const d = dx * dx + dy * dy;
    if (d < POUNCE_MIN * POUNCE_MIN || d > POUNCE_MAX * POUNCE_MAX) continue;
    if (best !== null && !(d < best.d || (d === best.d && foe.id < best.id))) continue;
    // the jet pack's own verdict (a free landing spot near the point, on the map, in range) and the power's: a big structure leaves no spot at its middle, and the order would be refused
    if (!jumpFits(ai, src, def, foe.pos)) continue;
    best = { id: foe.id, x: foe.pos.x, y: foe.pos.y, d };
  }
  if (best === null) return null;
  return pressOf(ai, src, def, { x: best.x, y: best.y });
};
