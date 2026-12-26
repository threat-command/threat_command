// "Double Click Guard" (the options menu's `CheckDoubleClickAttackMove`; EA `m_doubleClickAttackMove`, CommandXlat.cpp:3722-3738): with the option on, a double left click on the ground
// sends the selection to guard that spot (`MSG_DO_GUARD_POSITION`, normal guard). EA's left click on empty ground leaves the selection alone in the regular mouse mode (SelectionXlat.cpp:720,
// "If we're not going to select anything, just bail now"), which is what lets the second click find the selection still there. Pure: the click bookkeeping.

export interface GroundClick { t: number; x: number; y: number }

/** Two clicks this close in time (ms) and place (pixels) are a double click. EA uses the mouse's own double click time; this is the one the unit double click already uses. */
export const DOUBLE_CLICK_MS = 350;
export const DOUBLE_CLICK_PIXELS = 6;

/** The click on empty ground `now` after `prev`: whether it completes a double click (guard there), and what the next click is compared with (a double click is spent). */
export function groundClickStep(prev: GroundClick | null, now: GroundClick): { guard: boolean; next: GroundClick | null } {
  const double = prev !== null && now.t - prev.t <= DOUBLE_CLICK_MS && Math.hypot(now.x - prev.x, now.y - prev.y) <= DOUBLE_CLICK_PIXELS;
  return { guard: double, next: double ? null : now };
}
