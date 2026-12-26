// A child process of `npm run balance -- duels`: plays the chunks of duels the parent sends it (packages/mapkit/cli/balance/duelRun.ts).
import { playDuel } from './balance/duel';
import type { DuelSpec } from './balance/duel';

process.on('message', (specs: DuelSpec[]) => {
  try { process.send?.({ ok: true, results: specs.map(playDuel) }); } catch (e) { process.send?.({ ok: false, error: e instanceof Error ? (e.stack ?? e.message) : String(e) }); }
});
