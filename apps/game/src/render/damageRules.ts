// Engine-side damage look, with no Babylon in it. The 2050 art binds its damaged picture to `reallyDamaged` only (below 35%) and most units have none, so at the first threshold
// (`damaged`, 70%) nothing changes and a unit about to die looks new. The models carry SMOKE01 and FIRE01 bones; this says what comes out of them at each threshold. Zero Hour has
// its own body particle systems (the look pass, `fx/objects.json`), so the caller turns this off there.
import { conditionBit } from '@threat-command/packs/sim';

export type DamageTier = 'none' | 'damaged' | 'really';

const DAMAGED = conditionBit('damaged');
const REALLY = conditionBit('reallyDamaged');
const bit = (c: Uint32Array, i: number): boolean => (((c[i >> 5] ?? 0) >>> (i & 31)) & 1) === 1;

/** The tier a pose's condition bits put an object in. `reallyDamaged` wins. */
export function damageTier(conditions: Uint32Array): DamageTier {
  if (bit(conditions, REALLY)) return 'really';
  if (bit(conditions, DAMAGED)) return 'damaged';
  return 'none';
}

export interface DamageRates {
  /** Smoke puffs, flame puffs and spark bursts per second. */
  smoke: number;
  fire: number;
  sparks: number;
  /** Smoke puff size in world units. */
  size: number;
}

/**
 * What a tier emits, for an object of this kind and radius. Infantry show nothing (no bleeding in this game). Structures smoke from the first threshold and burn from the second;
 * vehicles and aircraft smoke lightly at 70%, smoke heavily and burn with sparks at 35%.
 */
export function damageRates(tier: DamageTier, kinds: readonly string[], radius: number, aflame: boolean): DamageRates {
  const none: DamageRates = { smoke: 0, fire: 0, sparks: 0, size: 0 };
  if (kinds.includes('infantry')) return none;
  const structure = kinds.includes('structure');
  const size = Math.max(5, Math.min(26, radius * (structure ? 0.28 : 0.4)));
  if (tier === 'none') return aflame ? { smoke: 3, fire: 5, sparks: 0, size } : none;
  if (tier === 'damaged') return { smoke: structure ? 2.2 : 1.6, fire: aflame ? 5 : 0, sparks: 0, size };
  return { smoke: structure ? 4.5 : 4, fire: structure ? 5 : 6, sparks: structure ? 0.5 : 1.1, size: size * 1.2 };
}
