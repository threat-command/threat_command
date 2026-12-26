// The games this build knows: every manifest in content/games/*.json (`gen.game/0`) read into a content set. The one source of truth for which `?game=` values exist: the front door's
// routing (frontDoor/route.ts) and the page's content set (games.ts) both ask it. Only manifests are read here (no rosters), so the front door's bundle stays small.
import { contentSetOf } from '@threat-command/client/content/contentSet';
import type { ContentSet } from '@threat-command/client/content/contentSet';

/** The game a page plays when the URL names none. */
export const DEFAULT_GAME = 'zh';

const manifests = import.meta.glob('../../../../content/games/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;

let cache: ReadonlyMap<string, ContentSet> | null = null;

/** Every game manifest of the build as a content set, by id. */
export function knownGames(): ReadonlyMap<string, ContentSet> {
  if (cache === null) {
    const out = new Map<string, ContentSet>();
    for (const m of Object.values(manifests)) {
      const c = contentSetOf(m);
      out.set(c.id, c);
    }
    cache = out;
  }
  return cache;
}
