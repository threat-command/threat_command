// The speed test waits for the art still on its way before it times anything: on a first visit hundreds of megabytes are arriving, which halves the frame rate.
import type { PendingArt } from '@threat-command/client/content/download';
import { mbText } from '../content/coreDownload';

/** A download that gets nowhere for this long is not waited for any longer. */
export const STALL_MS = 120_000;
/** Art is asked for in waves; this long with nothing on its way is the end of it. */
export const QUIET_MS = 5000;

/** Resolves once nothing has been on its way for a while: true. False when the download stopped moving, so the figures may be low. */
export async function waitForArt(pending: () => PendingArt | null, say: (s: string) => void, nap: (ms: number) => Promise<void>, now: () => number = () => performance.now()): Promise<boolean> {
  let done = -1;
  let moved = now();
  let quiet: number | null = null;
  for (;;) {
    const p = pending();
    if (p === null) {
      // the last files are never reported: without this the banner would sit just short of the total
      if (quiet === null && done >= 0) say('loading art');
      quiet ??= now();
      moved = now();
      if (now() - quiet >= QUIET_MS) return true;
    } else {
      quiet = null;
      if (p.bytesDone !== done) { done = p.bytesDone; moved = now(); }
      if (now() - moved > STALL_MS) return false;
      say(`downloading art, ${mbText(p.bytesDone, p.bytesTotal)}`);
    }
    await nap(500);
  }
}
