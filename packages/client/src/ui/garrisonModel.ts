// Garrison indicators as data (Milestone 6b plan 7): a pip row over a garrisoned building, filled pips for the occupants out of the building's capacity, drawn in the
// colour of the apparent owner (EA `GarrisonContain::getApparentControllingPlayer`: the occupants' player, which the sim decides). Pure.
export interface GarrisonPips {
  filled: number;
  capacity: number;
  /** Player whose colour the pips take; null: the building's owner (an unreported apparent owner). */
  colorOf: number | null;
  /** Row text for tests and the accessible label: "2/4". */
  text: string;
}

/** Null for a building that holds no garrison (capacity 0) or has nobody inside (no row is drawn then). */
export function garrisonPips(count: number, capacity: number, apparentOwner: number | null | undefined): GarrisonPips | null {
  if (!(capacity > 0) || !(count > 0)) return null;
  const filled = Math.min(count, capacity);
  return { filled, capacity, colorOf: apparentOwner ?? null, text: `${filled}/${capacity}` };
}
