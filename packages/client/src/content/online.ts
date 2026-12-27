// The browser's "the connection is back" (`online`), for whatever is waiting to fetch again: it need not sit out its pause. A server that fails while the browser stays
// online never fires it, so every waiter keeps its own timer too.
type Listens = { addEventListener?: (type: string, f: () => void) => void; removeEventListener?: (type: string, f: () => void) => void };

/** Calls `f` each time the connection returns, until the returned function is called. Does nothing where there is no window (Node). */
export function onOnline(f: () => void): () => void {
  const target = globalThis as unknown as Listens;
  target.addEventListener?.('online', f);
  return () => target.removeEventListener?.('online', f);
}

/** Resolves after `ms`, or at once when the connection returns. */
export function onlineOrAfter(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => { off(); clearTimeout(timer); resolve(); };
    const off = onOnline(done);
    const timer = setTimeout(done, ms);
  });
}
