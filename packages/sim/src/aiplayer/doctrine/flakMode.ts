import type { UnitRule } from './abilities';
import type { BitWords } from '../../contracts';
import { weaponModeOf } from '../../combat/weaponMode';
import { hasStatus } from '../../core/status';
import { isUnit } from '../objects';
import { perceives } from './threat';

/** The Thresher's flak mode: anti-air comes on when an enemy aircraft is seen within `AIR_ON` times the gun's range, and goes off again beyond `AIR_OFF` times it (two distances, so it does not flap). */
const AIR_ON = 2;
const AIR_OFF = 3;

/** Anti-air while an aircraft is near and no ground enemy is in range, or while an aircraft is in range whatever else is; suppression otherwise. */
export const flakMode: UnitRule = (env, ai, src, def) => {
  const mode = weaponModeOf(src);
  if (mode === undefined || mode.verdict() !== null) return null;
  const range = src.slots.weapons?.maxRange() ?? 0;
  if (!(range > 0)) return null;
  const on = mode.active();
  let airNear = false;
  let airInRange = false;
  let groundInRange = false;
  for (const o of env.foes) {
    if (!isUnit(o) || o.containedBy !== null || !perceives(o)) continue;
    const dx = o.pos.x - src.pos.x;
    const dy = o.pos.y - src.pos.y;
    const d2 = dx * dx + dy * dy;
    if (o.layer === 'air' || hasStatus(o.status as unknown as BitWords, 'airborneTarget')) {
      const reach = (on ? AIR_OFF : AIR_ON) * range;
      if (d2 <= reach * reach) airNear = true;
      if (d2 <= range * range) airInRange = true;
    } else if (d2 <= range * range) groundInRange = true;
  }
  const want = airNear && (airInRange || !groundInRange);
  return want === on ? null : { type: 'specialPower', player: ai.player, objects: [src.id], power: def.id };
};
