// What a capture may take, as Zero Hour's AI decides it: EA `ActionManager::canCaptureBuilding` (ActionManager.cpp:995-1094), the check `CommandButtonHuntUpdate::scanClosestTarget`
// (CommandButtonHuntUpdate.cpp:332) asks, and the one the 2050 AI's capture rule asks. A target must be a structure that is not immune to capture, is not dead, under construction or sold,
// and is not stealthed and undetected; an enemy's is then always takeable, a neutral's only when it is `capturable` (EA: "we can always capture enemy bldgs, regardless of kindof"); an
// ally's and the unit's own never are, and a building with a garrison is not taken. Props (trees, car wrecks, rocks), supply docks and the like are neutral and not `capturable`, so they are never a target.

import type { BitWords, PlayerIndex } from '../contracts';
import { hasBit } from '../core/status';
import { statusBit } from '@threat-command/packs/sim';

// Hot path (`captureAllowed`): resolve the status bits once instead of a name lookup per call (hash-exact).
const DESTROYED = statusBit('destroyed');
const UNDER_CONSTRUCTION = statusBit('underConstruction');
const SOLD = statusBit('sold');
const STEALTHED = statusBit('stealthed');
const DETECTED = statusBit('detected');

/** The part of an object the rule reads; `SimObject` and the AI's `ObjectView` both have it. */
export interface CaptureCandidate {
  readonly owner: PlayerIndex;
  readonly status: unknown;
  readonly template: { readonly kinds: readonly string[] };
}

/**
 * The structures of the 2050 content that are scenery or a resource, not a building: the engine marks them with these kinds. 2050 has no `capturable` tag (its neutral buildings are faction
 * buildings that lost their owner), so `neutralBuildings` lets a neutral structure without one of these kinds count as capturable. Zero Hour's content has the tag and does not set it.
 */
export const NOT_A_BUILDING = ['prop', 'wreck', 'supplySource'];

/**
 * Whether a unit of `player` may be sent to capture `target`; `rel` is `player`'s relationship to the target's owner, `garrisoned` whether non-stealthed units are inside it,
 * `neutralBuildings` the 2050 reading of "capturable" above.
 */
export function captureAllowed(player: PlayerIndex, rel: string, target: CaptureCandidate, garrisoned = false, neutralBuildings = false): boolean {
  const kinds = target.template.kinds;
  if (!kinds.includes('structure') || kinds.includes('immuneToCapture')) return false;
  const status = target.status as BitWords;
  if (hasBit(status, DESTROYED) || hasBit(status, UNDER_CONSTRUCTION) || hasBit(status, SOLD)) return false;
  if (hasBit(status, STEALTHED) && !hasBit(status, DETECTED)) return false;
  if (target.owner === player || rel === 'allies' || garrisoned) return false;
  return rel === 'enemies' || kinds.includes('capturable') || (neutralBuildings && !NOT_A_BUILDING.some((k) => kinds.includes(k)));
}
