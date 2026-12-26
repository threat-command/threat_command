import type { UnitRule } from './abilities';
import type { AiPlayer } from '../player';
import { poweredWeaponModeOf } from '../../upkeep/poweredWeaponMode';
import { boundingCircleRadius } from '../../spatial/geometry';
import { perceives } from './threat';

// persist: cache - the extra draw this tick's presses have already claimed. Presses made in one tick are applied one after another, so the second of two
// Spindles that both saw the last 2 spare power was refused (three times in one whole match, 2026-12-15). Read and written inside a single tick only.
const claimed = new WeakMap<AiPlayer, { tick: number; draw: number }>();

/** Use the extra draw only while a visible vehicle or structure (for Overdraw's rockets, an aircraft too) is within reach of the mode's weapon. */
export const highDraw: UnitRule = (env, ai, src, def) => {
  const mode = poweredWeaponModeOf(src);
  if (mode === undefined || mode.verdict() !== null) return null;
  // The mode's set may carry a base weapon too (the Mandate's gun beside its Overdraw rockets): the longest weapon is the one that matters.
  const range = Math.max(0, ...(src.template.weaponSets?.find((s) => s.conditions.includes(mode.cfg.weaponSetCondition))?.weapons ?? []).map((w) => ai.w.content.weapons?.get(w.ref)?.range ?? 0));
  const airToo = mode.cfg.weaponSetCondition === 'overdraw';
  if (range <= 0) return null;
  const ownRadius = boundingCircleRadius(src.geometry);
  const useful = env.foes.some((foe) => {
    if ((foe.layer === 'air' && !airToo) || foe.containedBy !== null || !perceives(foe)) return false;
    if (!foe.template.kinds.includes('vehicle') && !foe.template.kinds.includes('structure') && !(airToo && foe.layer === 'air')) return false;
    const dx = src.pos.x - foe.pos.x;
    const dy = src.pos.y - foe.pos.y;
    const reach = range + ownRadius + boundingCircleRadius(foe.geometry);
    return dx * dx + dy * dy <= reach * reach && ai.w.vision.sightOf(ai.player, foe) === 'visible';
  });
  if (useful === mode.active()) return null;
  if (useful) {
    let claim = claimed.get(ai);
    if (claim === undefined || claim.tick !== ai.tick) claimed.set(ai, (claim = { tick: ai.tick, draw: 0 }));
    const p = ai.w.players[ai.player];
    if (p === undefined || p.energyProduction - p.energyConsumption - claim.draw < mode.cfg.extraDraw) return null;
    claim.draw += mode.cfg.extraDraw;
  }
  return { type: 'specialPower', player: ai.player, objects: [src.id], power: def.id };
};
