// The units whose model could not be loaded right now: each is drawn as its plain stand-in and asked for again (skin.ts). The page says so while any is left (ui/artWarning.ts),
// so a match never shows missing art without a word.

const failing = new Set<object>();
const listeners = new Set<(failed: boolean) => void>();

export function artFailed(who: object): void { set(who, true); }
export function artRecovered(who: object): void { set(who, false); }

function set(who: object, failed: boolean): void {
  const before = failing.size > 0;
  if (failed) failing.add(who); else failing.delete(who);
  if (before !== failing.size > 0) for (const l of listeners) l(!before);
}

/** Told when the first model fails and when the last one is back; called once at subscribe when one is failing already. */
export function onArtFailures(listener: (failed: boolean) => void): () => void {
  listeners.add(listener);
  if (failing.size > 0) listener(true);
  return () => listeners.delete(listener);
}
