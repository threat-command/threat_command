// A page left open across a deploy: the build's files carry hashes in their names, so what the page asks for late (a worker, a lazy chunk) is no longer
// there, and a load can wait on it for ever. The page asks the server for its HTML again and compares the entry script; a different one means "reload".
// Only a build has `/assets/` scripts, so the dev server is never called stale.

/** The built entry script a page's HTML names, or null. */
export function entryScriptOf(html: string): string | null {
  return /<script\b[^>]*\bsrc="([^"]*\/assets\/[^"]+\.js)"/.exec(html)?.[1] ?? null;
}

/** Whether the server now serves another build than the one this page runs. False whenever it cannot be told (the server is down, no build). */
export async function pageIsStale(): Promise<boolean> {
  try {
    const mine = document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute('src');
    if (mine === undefined || mine === null) return false;
    // the origin is spelled out: a path that begins `//` would otherwise be read as another site's address
    const res = await fetch(location.origin + location.pathname, { cache: 'no-store' });
    if (!res.ok) return false;
    const now = entryScriptOf(await res.text());
    return now !== null && now !== mine;
  } catch {
    return false;
  }
}
