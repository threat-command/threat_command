// Whether a 2050 page starts the core download (coreDownload.ts) by itself as it opens. Kept apart so main.ts can ask without importing any of it.
import type { DownloadChoice } from './downloadChoice';
import { TERMS_VERSION } from '../termsAccepted';

/** Query parameters that start somewhere other than the 2050 menu: the map editor, and the direct match starts used by links and QA. `content=bundled` reads no release at all. */
const ELSEWHERE = ['editor', 'scenario', 'mapseed', 'mapcore'] as const;

/** Only for a player who chose to download everything, and never before the terms in force are accepted (a new version is asked again; a `qa=` page never shows them). */
export function coreDownloadWanted(search: string, player: { choice: DownloadChoice | null; terms: string | null }): boolean {
  const q = new URLSearchParams(search);
  return player.choice === 'all' && (player.terms === TERMS_VERSION || q.has('qa')) && q.get('content') !== 'bundled' && !ELSEWHERE.some((k) => q.has(k));
}
