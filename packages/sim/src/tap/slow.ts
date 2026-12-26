// Owner: 2050 (the Null Directive's Mite Tap on a building that makes no power, docs/components/tap.md "Power"). A Tap that sits in such a building slows it: for as long as the Tap
// lives, the building's production queue and weapon reload run `percent` slower. The Tap writes the mark every tick it updates; the building reads it, and a mark one tick old still counts
// so the order of the two updates inside a tick does not matter. The mark is derived each tick from the Tap's own saved state (the structure it is in), so it is not saved and not hashed;
// it lapses by itself a tick after the Tap ends. It lives on the object (a plain property), not in module state.

import type { SimObject } from '../contracts';

interface Mark { tick: number; percent: number }
type Marked = SimObject & { tapSlow?: Mark };

/** The Tap marks `building` as slowed by `percent` on `tick`. */
export function markTapSlow(building: SimObject, tick: number, percent: number): void {
  (building as Marked).tapSlow = { tick, percent };
}

function liveMark(building: SimObject, tick: number): Mark | undefined {
  const m = (building as Marked).tapSlow;
  return m === undefined || m.tick < tick - 1 || m.percent <= 0 ? undefined : m;
}

/** The rate a slowed building runs at (0.75 at 25 percent slower), 1 when no Tap slows it. A weapon's rate of fire is divided into its delay, so 0.75 stretches a reload by a third. */
export function tapSlowRate(building: SimObject, tick: number): number {
  const m = liveMark(building, tick);
  return m === undefined ? 1 : (100 - m.percent) / 100;
}

/** True on the ticks a slowed building does nothing: `percent` of all ticks, spread evenly (every 4th tick at 25 percent). Integer arithmetic only, so it is deterministic. */
export function tapSlowSkips(building: SimObject, tick: number): boolean {
  const m = liveMark(building, tick);
  if (m === undefined) return false;
  return Math.floor((tick * m.percent) / 100) !== Math.floor(((tick - 1) * m.percent) / 100);
}
