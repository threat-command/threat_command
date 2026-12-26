// `startMission` with `debugCommands` on, for the headless tests that kill a unit on purpose (`debug.kill`, `debug.damage`). `missionHost.ts` starts its host without them, as the page does.
import { ROOT, missionSetupOf } from './missionHost';
import type { Options, Run } from './missionHost';
import { simVersionHash } from '../../../../packages/client/src/dev/simVersionPlugin';
import type { FromSim } from '../../src/sim/protocol';
import { SimHost } from '../../src/sim/simHost';
import type { SimEvent } from '@threat-command/sim';

/** `events` collects every event of every tick, in order. */
export async function startMissionDebug(id: string, o: Options, events: SimEvent[] = []): Promise<Run> {
  const messages: FromSim[] = [];
  const host = new SimHost({ now: () => performance.now(), simVersion: simVersionHash(ROOT), debugCommands: true }, (m) => {
    if (m.t === 'tick') { events.push(...m.events); return; }
    if (m.t === 'ui') { const at = messages.findIndex((x) => x.t === 'ui'); if (at >= 0) messages.splice(at, 1); }
    messages.push(m);
  });
  host.handle({ t: 'init', setup: await missionSetupOf(id, o) });
  const errors = messages.filter((m) => m.t === 'error');
  if (errors.length > 0) throw new Error(`mission did not start: ${JSON.stringify(errors)}`);
  return { host, world: host.currentWorld!, messages };
}
