// The music of the loading and score screens: `Music.ini`'s side table gives each side a load track and a score track (`gen.music/0` `screens`). The shell raises the screen, the music
// subsystem plays the track of the local player's side. Pure.
import { localName } from '../content/ids';
import type { MusicV0 } from '@threat-command/packs';

export type MusicScreenKind = 'loading' | 'score';

/** The skirmish choice of a side (`usa`, `china`, `gla`, or a general's id) to the side name of the table (`America`, `China`, `GLA`). */
export function sideNameOfChoice(side: string): string {
  const s = localName(side).toLowerCase();
  if (s.startsWith('china') || s === 'chi') return 'China';
  if (s.startsWith('gla')) return 'GLA';
  return 'America';
}

/** The track for a screen and the side's name, or null (the table has none, such as the Civilian load screen). A side the table lacks falls back to America's row. */
export function screenTrack(screens: MusicV0['screens'], screen: MusicScreenKind, sideName: string): string | null {
  const row = screens.find((r) => r.side.toLowerCase() === sideName.toLowerCase()) ?? screens.find((r) => r.side === 'America');
  if (row === undefined) return null;
  return screen === 'loading' ? row.loadTrack : row.scoreTrack;
}
