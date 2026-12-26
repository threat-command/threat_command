// An aircraft's load as the player reads it (Zero Hour's ammo pips): the pips over a selected aircraft and the panel's line. Pure.
export interface AmmoFacts {
  remaining: number;
  clipSize: number;
  rearming: boolean;
}

/** The most pips drawn: a bigger clip is shown in proportion on this many. */
export const MAX_AMMO_PIPS = 8;

/** How many pips, and how many of them are full. A pip is full only for rounds that are there, and one round left still shows one. */
export function ammoPips(a: AmmoFacts): { count: number; filled: number } {
  const count = Math.min(MAX_AMMO_PIPS, Math.max(0, a.clipSize));
  if (count === 0) return { count: 0, filled: 0 };
  const filled = a.remaining <= 0 ? 0 : Math.max(1, Math.floor((a.remaining / a.clipSize) * count));
  return { count, filled: Math.min(count, filled) };
}

/** The panel's line for one aircraft, or for several: how many of them are fully loaded. Null with nothing to say. */
export function ammoLine(loads: readonly AmmoFacts[]): { text: string; warn: boolean } | null {
  const [one] = loads;
  if (one === undefined) return null;
  if (loads.length === 1) {
    const count = `${one.remaining} of ${one.clipSize}`;
    if (one.remaining >= one.clipSize) return { text: `Loaded: ${count}`, warn: false };
    if (one.rearming) return { text: `Reloading: ${count}`, warn: true };
    return { text: one.remaining <= 0 ? `Out of ammo: ${count}` : `Ammo: ${count}`, warn: one.remaining <= 0 };
  }
  const full = loads.filter((a) => a.remaining >= a.clipSize).length;
  return { text: full === loads.length ? `All ${full} aircraft loaded` : `Loaded: ${full} of ${loads.length} aircraft`, warn: full < loads.length };
}
