// The last buildings of a destroy-all objective are marked for the page (`ui.missionTargets`), on the committed missions and the page's start path: Landfall (the enemy
// player's buildings), Dark Harbour (a team of buildings), and the mark gone with the building.
import { describe, expect, it } from 'vitest';
import { missionDoc } from './missionHost';
import type { Run } from './missionHost';
import { startMissionDebug } from './missionDebug';
import { compileMission } from '../../../../packages/packs/src/mission';
import { BASE_GROWS_SECONDS, missionTargets } from '../../src/sim/missionTargets';
import type { FromSim } from '../../src/sim/protocol';
import { TICKS_PER_SECOND } from '@threat-command/sim';
import type { World } from '@threat-command/sim';

const step = (run: Run, n = 1): void => { for (let i = 0; i < n; i++) run.host.stepOnce(); };
const sent = (run: Run) => [...run.messages].reverse().find((m): m is Extract<FromSim, { t: 'ui' }> => m.t === 'ui')?.ui.missionTargets;
const buildingsOf = (w: World, player: number) => w.objectsOf(player).filter((o) => o.template.kinds.includes('structure') && o.template.kinds.includes('mpCountForVictory'));
const teamOf = (w: World, team: string) => (w.missionState!.teams.find((t) => t.id === team)!.members).map((id) => w.get(id)!);
/** The world as it would read with `active` objectives open, at `tick`: the trigger chain that opens them is minutes of play. */
const opened = (w: World, active: string[], tick = w.tick): World => new Proxy(w, { get: (o, p) => {
  if (p === 'tick') return tick;
  if (p === 'mission') return () => ({ objectives: active.map((id) => ({ id, state: 'active' })) });
  const v = Reflect.get(o, p, o) as unknown;
  return typeof v === 'function' ? v.bind(o) : v;
} });
const specOf = (id: string) => compileMission(missionDoc(id), 'normal', 'hardlight');
const LATE = BASE_GROWS_SECONDS * TICKS_PER_SECOND;
const ids = (list: readonly { id: number }[] | undefined) => (list ?? []).map((t) => t.id);
const kill = (run: Run, id: number): void => { run.world.enqueue({ type: 'debug.kill', player: 1, objects: [id] }); step(run, 2); };

describe('the last buildings of a destroy-all objective', () => {
  it('Landfall marks the enemy player\'s last buildings once Break is open, not at the start', async () => {
    const run = await startMissionDebug('landfall', { difficulty: 'normal' });
    const spec = specOf('landfall');
    step(run, 450); // the computer has set down its second building
    const theirs = buildingsOf(run.world, 2);
    expect(theirs.length).toBe(2);
    expect(missionTargets(spec, opened(run.world, ['break'], LATE)).map((t) => [t.id, t.x, t.y])).toEqual(theirs.map((o) => [o.id, o.pos.x, o.pos.y]));
    expect(missionTargets(spec, opened(run.world, ['break']))).toEqual([]); // a base this young has not grown yet
    expect(missionTargets(spec, opened(run.world, ['establish'], LATE))).toEqual([]); // Break is not given yet
  }, 120_000);

  it('Dark Harbour sends the page the three left of the relay, and drops each as it falls', async () => {
    const run = await startMissionDebug('dark-harbour', { difficulty: 'normal' });
    const relay = teamOf(run.world, 'relay').map((o) => o.id);
    expect(relay).toHaveLength(5);
    const [reactor, fabricator, sentinel, sentinel2, veto] = relay as [number, number, number, number, number];
    const spec = specOf('dark-harbour');
    const left = () => ids(missionTargets(spec, opened(run.world, ['break'])));
    expect(left()).toEqual([]); // five stand
    kill(run, sentinel); // the reactor goes last: its blast would take the rest with it
    expect(left()).toEqual([]); // four
    kill(run, sentinel2);
    expect(left()).toEqual([reactor, fabricator, veto]);
    kill(run, veto);
    expect(left()).toEqual([reactor, fabricator]);
    expect(sent(run)).toBeUndefined(); // the objective itself is still hidden
    run.world.missionState!.objectives.find((o) => o.id === 'break')!.state = 'active'; // the director's step, forced
    step(run, 30);
    expect(ids(sent(run))).toEqual([reactor, fabricator]);
  }, 120_000);

  it('does not give away a small target that is still whole: Deep Bore\'s three cores are marked only once one has fallen', async () => {
    const run = await startMissionDebug('deep-bore', { difficulty: 'normal' });
    const cores = teamOf(run.world, 'hub').map((o) => o.id);
    expect(cores).toHaveLength(3);
    const spec = specOf('deep-bore');
    expect(missionTargets(spec, opened(run.world, ['hub']))).toEqual([]);
    kill(run, cores[0]!);
    expect(ids(missionTargets(spec, opened(run.world, ['hub'])))).toEqual(cores.slice(1));
  }, 120_000);
});
