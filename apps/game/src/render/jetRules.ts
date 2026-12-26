// Engine-side look of the Nomad's jet pack, with no Babylon in it (docs/plans/NOMAD_JETPACK_2026-11-08.md, piece B). The sim holds the model condition `jetAfterburner` at the lift and the
// descent and `jetExhaust` at the cruise (`packages/sim/src/jetPack`); this says what comes out of the pack for each. Only 2050 infantry (the caller turns the whole look off for Zero Hour,
// and the aircraft that hold the same two conditions are not touched). The exhaust leaves each `NOZZLE0n` bone of the model along the node's +X axis (the graphics stream parents the
// nodes to Spine02); a model without them gets one plume from its back, pointing down.
import { conditionBit } from '@threat-command/packs/sim';

export type JetStage = 'none' | 'burn' | 'cruise';

const AFTERBURNER = conditionBit('jetAfterburner');
const EXHAUST = conditionBit('jetExhaust');
const bit = (c: Uint32Array, i: number): boolean => (((c[i >> 5] ?? 0) >>> (i & 31)) & 1) === 1;

/** The stage a pose's condition bits put the pack in: the afterburner (lift, descent) wins over the cruise exhaust. */
export function jetStage(conditions: Uint32Array): JetStage {
  if (bit(conditions, AFTERBURNER)) return 'burn';
  if (bit(conditions, EXHAUST)) return 'cruise';
  return 'none';
}

export interface JetPlume {
  /** Flame puffs and smoke puffs a second, per nozzle. */
  flame: number;
  smoke: number;
  /** Puff size in world units, and the speed it leaves the nozzle at (units a second). */
  size: number;
  speed: number;
}

const NONE: JetPlume = { flame: 0, smoke: 0, size: 0, speed: 0 };

/** The model's nozzle bones: `NOZZLE01` to `NOZZLE08`. */
export const MAX_NOZZLES = 8;
export const nozzleName = (i: number): string => `NOZZLE0${i + 1}`;

/** Where the fallback plume starts, as a fraction of the model's height (the middle of the back). */
export const FALLBACK_HEIGHT_FRACTION = 0.6;

/**
 * What one nozzle puts out. A heavier flame and smoke at the lift and the descent, a lighter flame at the cruise; nothing for anything that is not infantry (the engine look is
 * for the pack on the Nomad's back) or outside a stage.
 */
export function jetPlume(stage: JetStage, kinds: readonly string[], height: number): JetPlume {
  if (stage === 'none' || !kinds.includes('infantry') || kinds.includes('aircraft')) return NONE;
  const size = Math.max(2.5, Math.min(9, height * 0.22));
  return stage === 'burn'
    ? { flame: 46, smoke: 16, size: size * 1.25, speed: 70 }
    : { flame: 26, smoke: 7, size, speed: 55 };
}
