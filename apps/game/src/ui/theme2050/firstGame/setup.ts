// The guided first game's setup (docs/plans/first-game.md section 2): a 1v1 as Argent (Standard general) against an Easiest Argent AI on the small core map First Light, a 10 minute no-rush,
// no superweapons, $15,000. Every field is fixed, so `slotsForGame` takes nothing from `random` that changes the result. Built from the setup screen's own helpers.
import { newSetup, withNoRush, withSlot, withSuperweapons } from '../setupModel';
import type { Setup2050 } from '../setupModel';

/** The core map (content/maps/core): small, two starts, ten supply docks, no map structures. */
export const FIRST_GAME_MAP_SLUG = 's1-first-light';

/** The longest no-rush the setup offers. */
const NO_RUSH_MINUTES = 10;

export function firstGameSetup(): Setup2050 {
  let s = newSetup({ source: 'core', slug: FIRST_GAME_MAP_SLUG }, 2);
  s = withSlot(s, 0, { mode: 'human', side: 'argent', color: 2, start: 1 });
  s = withSlot(s, 1, { mode: 'easiest', side: 'argent', color: 1, start: 2 });
  s = withNoRush(s, NO_RUSH_MINUTES);
  s = withSuperweapons(s, 'none');
  // Standard for both, so a Random general is never drawn for the AI
  return { ...s, generals: ['standard', 'standard'] };
}
