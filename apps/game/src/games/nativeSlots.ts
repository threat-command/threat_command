// Who plays each start of a map in a native game's skirmish (`App.beginRulesSkirmishOn`). Pure, so a test can drive it and the App does not import the game's bundle.

/**
 * Start 1 is the person at the keyboard on `mine`, and the other starts are AIs, alternating the opponent's faction and the person's (a 4-player map is two against two: `mine`,
 * `theirs`, `mine`, `theirs`). Each takes the colour of its start number.
 */
export function nativeSlots(starts: number, mine: string, theirs: string): { start: number; faction: string; color: number; human: boolean }[] {
  return Array.from({ length: starts }, (_, i) => ({ start: i + 1, faction: i % 2 === 0 ? mine : theirs, color: i + 1, human: i === 0 }));
}
