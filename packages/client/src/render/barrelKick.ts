// The barrel kick of a 2050 gun whose art names its barrel (`BARREL`, with `MUZZLE01` at its mouth) but ships no recoil of its own: only five models do (Crucible, Decree, Heap and the Gnats), so
// the other guns fired without moving. The kick is a share of the barrel's own length, so it reads the same on a scout tank and on siege artillery. Purely how it is drawn: the shot, its
// timing and its damage are the sim's.
import type { RecoilV1 } from '@threat-command/packs';

interface BarrelKick {
  /** How far the barrel runs back, as a share of its length from hinge to muzzle. */
  share: number;
  /** Logic frames it takes to run out again: well under the gun's own delay between shots. */
  settle: number;
}

/** A single heavy shot: tank guns and artillery. */
const HEAVY: BarrelKick = { share: 0.16, settle: 24 };
/** A gun that fires several times a second: a short flutter that is over before the next shot. */
const RAPID: BarrelKick = { share: 0.06, settle: 5 };

/** Guns by unit. Not here, on purpose: Brand (a flame thrower) and Lumen (a laser) have a barrel that does not kick, and Bandit's arm is a tool. */
const KICKS: Readonly<Record<string, BarrelKick>> = {
  'u2050.Anvil': HEAVY, 'u2050.Ember': HEAVY, 'u2050.Magpie': HEAVY, 'u2050.Pyre': HEAVY, 'u2050.Ram': HEAVY, 'u2050.Sabre': HEAVY, 'u2050.Vigil': HEAVY, 'u2050.Writ': HEAVY,
  'u2050.obj.MisfireCannon': HEAVY,
  'u2050.Stratos': RAPID, 'u2050.Thresher': RAPID,
};

/**
 * Guns whose art has no barrel part to run back. What can move is the whole head on its ring (`part`, back along the line of fire by `travel` model units) or, for a gun that is one piece with its
 * vehicle, the vehicle itself, which rocks back on its rear wheels (`part` null, `travel` in radians). `settle` as for a barrel, and under the time between two shots.
 */
export interface BodyKick { part: string | null; travel: number; settle: number }

const head = (part: string, travel: number, settle: number): BodyKick => ({ part, travel, settle });
const rock = (degrees: number, settle: number): BodyKick => ({ part: null, travel: (degrees * Math.PI) / 180, settle });

/**
 * Not here, on purpose: Mire (a sprayer) and ForwardRelay (an arc and a beam) push nothing back. Not here because the gun is part of the building: Blockhouse and FlakNest, whose art needs a gun of
 * its own first (`turretSplit.ts` leaves them whole for the same reason).
 */
const BODY_KICKS: Readonly<Record<string, BodyKick>> = {
  'u2050.Rattler': head('TURRET', 0.16, 7), 'u2050.Dart': head('TURRET', 0.35, 4), 'u2050.Skitter': head('TURRET', 0.16, 3), 'u2050.Rookery': head('GUN', 0.45, 7),
  'u2050.RailBattery': head('TURRET', 0.5, 24), 'u2050.Sentinel': head('TURRET', 0.12, 5), 'u2050.RotaryTurret': head('TURRET', 0.08, 3), 'u2050.Interceptor': head('TURRET', 0.14, 9),
  'u2050.Veto': head('PODS', 0.22, 9),
  'u2050.Longbow': rock(3, 24), 'u2050.Sling': rock(3, 28), 'u2050.WarRig': rock(1.8, 16), 'u2050.Hail': rock(0.9, 6), 'u2050.Razor': rock(1, 4),
};

/** What a unit without a barrel part does when it fires, and the run of it from 0 to 1; null for one that stays still. */
export function bodyKickOf(unit: string): { kick: BodyKick; recoil: RecoilV1 } | null {
  const kick = BODY_KICKS[unit];
  return kick === undefined ? null : { kick, recoil: { initialSpeed: 0.75, maxDistance: 1, damping: 0.4, settleSpeed: 1 / kick.settle } };
}

/** The recoil of a unit's barrel of this length (model units), or null for a unit whose barrel does not kick. */
export function kickOf(unit: string, barrelLength: number): RecoilV1 | null {
  const kick = KICKS[unit];
  if (kick === undefined || !(barrelLength > 0)) return null;
  const travel = kick.share * barrelLength;
  // back in two frames at the original engine's damping, then out again at a steady speed (`stepRecoil`)
  return { initialSpeed: 0.75 * travel, maxDistance: travel, damping: 0.4, settleSpeed: travel / kick.settle };
}
