// How much there is to download, read off the release's own index. Small on purpose: the front door reads it before any game code is loaded.
import type { ContentIndexV0 } from '@threat-command/packs';

/** The route the dev server and the game service serve shipped content on (packages/client/src/dev/contentServePlugin.ts). Same origin as the page. */
export const CONTENT_ROUTE = '/__gen/content/';

/** Files a release needs, by hash with their sizes. Not the close-up groups (DS-B3: the game plays the far build and never asks for them), nor files no group names (nothing refers to them). */
export function neededFiles(index: ContentIndexV0): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of Object.values(index.groups)) {
    if (g.kind === 'closeup') continue;
    for (const ref of g.files) {
      const i = ref.indexOf(':');
      const f = index.packs[ref.slice(0, i)]?.[ref.slice(i + 1)];
      if (f !== undefined) out.set(f.hash, f.size);
    }
  }
  return out;
}

export const totalBytes = (files: ReadonlyMap<string, number>): number => [...files.values()].reduce((a, b) => a + b, 0);

/**
 * Bytes of the release served beside this page, or null when it has none (a build from the public repository: a 404, or the page itself for an unknown address). Rejects when the server
 * cannot be reached. The browser keeps the index, so the game's own request for it a moment later costs a check.
 */
export async function servedBytes(get: (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'text'>> = (u, i) => fetch(u, i)): Promise<number | null> {
  const res = await get(`${CONTENT_ROUTE}index.json`, { cache: 'no-cache' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  return text.trimStart().startsWith('{') ? totalBytes(neededFiles(JSON.parse(text) as ContentIndexV0)) : null;
}

/** "2.9 GB", "640 MB": decimal units, as browsers and disks count. */
export function sizeText(bytes: number): string {
  if (bytes >= 999.5e6) return `${(bytes / 1e9).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}

/** How long a download takes at a named speed, so its size means something: "about 4 minutes at 100 Mbit/s". */
export function timeAtText(bytes: number, mbit = 100): string {
  const min = Math.max(1, Math.ceil((bytes * 8) / (mbit * 1e6) / 60));
  return `about ${min} ${min === 1 ? 'minute' : 'minutes'} at ${mbit} Mbit/s`;
}
