// The games this build knows: every manifest in content/games/*.json (`gen.game/0`), read once into content sets, and the rosters in content/rosters/*.json. A glob keeps the files
// outside this app's rootDir: they are bundled when the checkout has them. Which game the page plays is decided once, here or by the front door, and recorded as the active content set.
import { activeContentSet, hasActiveContentSet, setActiveContentSet } from '@threat-command/client/content/contentSet';
import { DEFAULT_GAME, knownGames } from './manifests';
import type { ContentSet } from '@threat-command/client/content/contentSet';
import type { Roster } from '../sim/protocol';

export { DEFAULT_GAME, knownGames };

// lazy: a game loads only its own roster files (the 2050 preview asks for none), so no roster module of another game is requested
const rosterLoaders = import.meta.glob<Roster>('../../../../content/rosters/*.json', { import: 'default' });
const rosters = new Map<string, Roster>();

/** `?game=<id>` picks a game of the build; anything else (or an id the build lacks) is the default game. */
export function chooseContentSet(params: URLSearchParams): ContentSet {
  const games = knownGames();
  const asked = params.get('game');
  const set = (asked === null ? undefined : games.get(asked)) ?? games.get(DEFAULT_GAME);
  if (set === undefined) throw new Error(`this build has no game manifest "${DEFAULT_GAME}" (content/games/${DEFAULT_GAME}.json)`);
  return set;
}

/** The content set already chosen (by the front door), else the one the URL asks for, recorded as the active one. */
export function ensureContentSet(params: URLSearchParams): ContentSet {
  if (hasActiveContentSet()) return activeContentSet();
  const c = chooseContentSet(params);
  setActiveContentSet(c);
  return c;
}

/** Loads the roster files a content set names (its own and its aliases'); call before `rosterByStem` is asked for them. */
export async function loadRosters(c: ContentSet): Promise<void> {
  const stems = [c.roster, ...Object.values(c.rosterAliases)].filter((s): s is string => s !== null);
  for (const stem of stems) {
    const key = Object.keys(rosterLoaders).find((path) => path.endsWith(`/${stem}.json`));
    if (key !== undefined && !rosters.has(stem)) rosters.set(stem, await (rosterLoaders[key] as () => Promise<Roster>)());
  }
}

/** A roster by its file stem (`content/rosters/<stem>.json`), or undefined for no stem, a file the build lacks, or one `loadRosters` has not loaded. */
export function rosterByStem(stem: string | null | undefined): Roster | undefined {
  if (stem === null || stem === undefined) return undefined;
  return rosters.get(stem);
}
