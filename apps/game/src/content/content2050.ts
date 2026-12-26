// The 2050 game's shipped content, reached through the downloader (DS-3): open the release the local content route serves, cache it in the player's content store, and offer it as a
// ContentSource. When the route serves nothing (a build with no shipped content on this machine) the caller falls back to the bundled pilot pack and says so.
import type { PackLayout } from '@threat-command/client/content/contentSet';
import { ContentDownloader } from '@threat-command/client/content/download';
import type { FetchLike } from '@threat-command/client/content/download';
import type { ContentStore } from '@threat-command/client/store/contentStore';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { DownloadedContentSource } from '../data/downloadedContent';
import { openContentStore } from '../intake/library';
import { mountDownloadProgress } from './downloadProgress';
import { CONTENT_ROUTE } from './releaseSize';


export interface Content2050 { source: DownloadedContentSource; downloader: ContentDownloader; storeLabel: string; store: ContentStore }

let unreachable = false;
/** The last try found no release because the server could not be reached (not because this build has none). */
export const contentUnreachable = (): boolean => unreachable;

/** The shipped 2050 content as a ContentSource, or null when no release is served here. Never throws for a missing route: the placeholder then uses its bundled pilot pack. */
export async function openContent2050(layout: PackLayout, opts: { store?: ContentStore; fetch?: FetchLike; baseUrl?: string; onProgress?: Parameters<typeof ContentDownloader.open>[0]['onProgress'] } = {}): Promise<Content2050 | null> {
  const store = opts.store ?? (await openContentStore()) ?? new MemoryContentStore();
  let downloader: ContentDownloader;
  try {
    downloader = await ContentDownloader.open({
      baseUrl: opts.baseUrl ?? CONTENT_ROUTE, store, game: '2050',
      ...(opts.fetch !== undefined ? { fetch: opts.fetch } : {}),
      onProgress: opts.onProgress ?? (typeof document === 'undefined' ? () => {} : mountDownloadProgress()),
    });
    unreachable = false;
  } catch (e) {
    // fetch rejects with a TypeError when the line or the server is down; a 5xx is the server failing. A 404 is a build with no content
    unreachable = e instanceof TypeError || (e instanceof Error && /HTTP 5\d\d/.test(e.message));
    console.info(`[2050] no shipped content here (${e instanceof Error ? e.message : String(e)}); using the bundled pilot pack`);
    return null;
  }
  const label = downloader.offline ? '2050 (downloaded content, offline copy)' : '2050 (downloaded content)';
  return { source: new DownloadedContentSource(label, layout, downloader), downloader, storeLabel: store.label, store };
}

let shared: Promise<Content2050 | null> | null = null;
let opened: ContentDownloader | null = null;

/** The art on its way through the page's shared release, or null (nothing on its way, or no release). */
export const contentPending = (): ReturnType<ContentDownloader['pending']> => opened?.pending() ?? null;

/** Ends every request of the page's release and starts no other until the returned function is called ("Delete downloads", ui/theme2050/support.ts). */
export const haltContent = (): (() => void) => opened?.halt() ?? (() => {});

/** The page's one open release: the core download (coreBoot.ts) and the game's art read through the same downloader, so a file on its way is never asked for twice. */
export function sharedContent2050(layout: PackLayout): Promise<Content2050 | null> {
  shared ??= openContent2050(layout).then((c) => { if (c === null) shared = null; else opened = c.downloader; return c; }, (e: unknown) => { shared = null; throw e; });
  return shared;
}
