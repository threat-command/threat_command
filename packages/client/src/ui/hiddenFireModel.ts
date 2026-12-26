// What the player is told when something they cannot see is shooting their side: without it, a building losing health with nothing around it reads as something inside it.
// Pure; the app says the line on the HUD.

/** At most one notice in this many ticks (20 s). */
export const HIDDEN_FIRE_QUIET_TICKS = 600;

/** The notice for a hit from hiding at `tick`, or null while the last one (`lastTick`) is still fresh. A tick before `lastTick` is a new or reloaded game. */
export function hiddenFireNotice(name: string, tick: number, lastTick: number | null): string | null {
  if (lastTick !== null && tick >= lastTick && tick - lastTick < HIDDEN_FIRE_QUIET_TICKS) return null;
  return `A hidden enemy is attacking your ${name}. Bring a detector to reveal it.`;
}
