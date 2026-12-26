// What the unit layer decides about wrecks, with no Babylon in it (so a test can break it): when a vanished object leaves one, how long it lasts and how it fades.
// Zero Hour leaves debris and rubble where an object died; the 2050 art ships a wreck unit per vehicle and structure (`unit-bindings.json` names it), and the layer
// draws it where the object's last pose says it was.
import type { Pose } from '../sim/snapshotStore';

/** How long a wreck stays, and the last stretch of that time in which it fades out. */
export const WRECK_LIFE_MS = 45_000;
export const WRECK_FADE_MS = 6_000;
/**
 * How long a 2050 wreck of a structure is held back after it appears, in the hope that the death of the building is told: the sim removes the building and leaves the wreck in one
 * tick, and the death event follows the snapshot, so the collapse picture that the ruin must wait for starts a moment later.
 */
export const WRECK_HOLD_MS = 400;
/** The most wrecks kept at once: the oldest goes first. */
export const MAX_WRECKS = 48;

/**
 * Whether an object that has just left the snapshot died (and so leaves its wreck) or only went out of sight, into a transport, or was sold. The sim's `objectDied` event says
 * so (`died`); an object that was sent dying (`dead`) or at zero health counts too, for one whose event has not arrived. A ghost, a projectile, a sold structure, a masked hole and
 * a contained object never leave one.
 */
export function leavesWreck(last: Pick<Pose, 'dead' | 'health' | 'ghost' | 'contained' | 'masked'>, o: { projectile: boolean; sold: boolean; hasWreckArt: boolean; died: boolean }): boolean {
  if (!o.hasWreckArt || o.projectile || o.sold) return false;
  if (last.ghost || last.contained || last.masked) return false;
  return o.died || last.dead || last.health <= 0;
}

/** 1 until the fade starts, then down to 0 at the end of life; 0 once it is over. */
export function wreckAlpha(ageMs: number): number {
  if (ageMs >= WRECK_LIFE_MS) return 0;
  const fadeStart = WRECK_LIFE_MS - WRECK_FADE_MS;
  return ageMs <= fadeStart ? 1 : 1 - (ageMs - fadeStart) / WRECK_FADE_MS;
}
