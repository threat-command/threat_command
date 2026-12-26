// Feeds the "last alert" log (2050 review step 6, K3) from every tick the client ingests, not from the frames the page draws. A frame that takes longer than a tick (a busy scene,
// a slow machine) sees only the newest snapshot pair, so a hit landed in one of the ticks it skipped would never reach the log and Tab would say "No alert yet".
import type { AlertLog } from '@threat-command/client/input/alerts';
import type { SimClient } from './client';

/** After this, each tick the client ingests is read into `log()` (a function, because the page swaps in a new log for each game). */
export function trackAlerts(client: SimClient, log: () => AlertLog, viewer: number): void {
  client.onTick = (tick) => { log().note(client.store.prev, client.store.cur, viewer, tick); };
}
