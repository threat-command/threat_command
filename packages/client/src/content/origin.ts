// The one rule about the network that the game's own code keeps: it talks to the origin it was loaded from, and nobody else (decision DS-D4, CSP `connect-src 'self'`).

/** True when `url` is on `origin` (a relative URL is on the page's origin, so it counts). */
export function isSameOrigin(url: string, origin: string): boolean {
  try { return new URL(url, origin).origin === new URL(origin).origin; } catch { return false; }
}

/** The error a request to another origin raises. A test and the browser log both look for this class. */
export class ForeignOriginError extends Error {
  constructor(readonly url: string, readonly origin: string) {
    super(`blocked a request to another origin: ${url} (this game talks to ${origin} only)`);
    this.name = 'ForeignOriginError';
  }
}

export function assertSameOrigin(url: string, origin: string): void {
  if (!isSameOrigin(url, origin)) throw new ForeignOriginError(url, origin);
}

/** The page's origin; a stand-in outside a browser (tests pass their own). */
export function pageOrigin(): string {
  const loc = (globalThis as { location?: { origin: string } }).location;
  return loc?.origin ?? 'http://localhost';
}
