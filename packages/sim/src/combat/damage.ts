// Owner: WP-C. Damage and death type vocabulary and the helpers that build `DamageInfo` (EA Damage.h).
// Spec: docs/components/armor-and-damage.md

import type { DamageInfo, ObjectId, PlayerIndex } from '../contracts';

export const DAMAGE_UNRESISTABLE = 'unresistable';
export const DAMAGE_HEALING = 'healing';
export const DEATH_NORMAL = 'normal';
export const DEATH_DETONATED = 'detonated';

export function isSubdualDamage(t: string): boolean {
  return t === 'subdualMissile' || t === 'subdualVehicle' || t === 'subdualBuilding' || t === 'subdualUnresistable';
}

/** Types whose effect is not a plain health loss (kill-pilot, kill-garrisoned, status, subdual). M4 reports them and changes no health. */
export function isNonHealthDamage(t: string): boolean {
  return t === 'killPilot' || t === 'killGarrisoned' || t === 'status' || isSubdualDamage(t);
}

export function makeDamageInfo(p: {
  source: ObjectId | null;
  sourcePlayer: PlayerIndex | null;
  damageType: string;
  deathType?: string;
  amount: number;
  weapon?: string | null;
  /** The player whose field, poison or fire this is (`DamageInfo.laidBy`); set by the ticks that outlive a shot. */
  laidBy?: PlayerIndex | null;
}): DamageInfo {
  return {
    source: p.source,
    sourcePlayer: p.sourcePlayer,
    damageType: p.damageType,
    deathType: p.deathType ?? DEATH_NORMAL,
    amount: p.amount,
    weapon: p.weapon ?? null,
    ...(p.laidBy === undefined || p.laidBy === null ? {} : { laidBy: p.laidBy }),
  };
}
