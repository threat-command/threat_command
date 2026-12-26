// A child process of `npm run balance`: plays the matches the parent sends it, one at a time (packages/mapkit/cli/balance/run.ts).
import { playMatch } from './balance/match';
import type { MatchSpec } from './balance/match';
import { matchId } from './balance/match';

process.on('message', (spec: MatchSpec) => {
  playMatch(spec).then(
    (result) => process.send?.({ ok: true, result }),
    (e: unknown) => process.send?.({ ok: false, id: matchId(spec), error: e instanceof Error ? (e.stack ?? e.message) : String(e) }),
  );
});
