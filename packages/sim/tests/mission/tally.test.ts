// A counted objective (`MissionObjective.tally`, 2.2's road convoys): `teamDestroyed` may leave `left` members standing, and the mission view says how many of the counted teams are wrecked.
import { describe, expect, it } from 'vitest';
import type { MissionTrigger } from '@threat-command/packs/sim';
import { hasStatus } from '../../src';
import type { DamageInfo, SimObject } from '../../src';
import { missionDoc, missionWorld } from './missionWorld';
import type { MissionWorld } from './missionWorld';

const team = (id: string) => ({ id, owner: 2 as const, units: [{ template: 'u2050.Hauler', count: 3 }] });
const spawn = (id: string): MissionTrigger => ({ id, when: [{ type: 'time', atLeast: 1 }], do: [{ type: 'spawnTeam', team: id, at: 'ridge' }] });
const world = (left: number): MissionWorld => missionWorld(missionDoc({
  teams: [team('one'), team('two')],
  objectives: [{ id: 'raid', kind: 'primary', start: 'active', tally: 'enough' }],
  triggers: [
    spawn('one'), spawn('two'),
    { id: 'enough', when: [{ type: 'atLeast', count: 2, of: [{ type: 'teamDestroyed', team: 'one', left }, { type: 'teamDestroyed', team: 'two', left }] }], do: [{ type: 'setFlag', name: 'enough' }] },
    { id: 'won', when: [{ type: 'flag', name: 'enough' }], do: [{ type: 'objective', id: 'raid', state: 'complete' }] },
  ],
}));
const haulers = (g: MissionWorld): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Hauler') as SimObject[];
const raid = (g: MissionWorld) => g.world.mission?.()?.objectives.find((o) => o.id === 'raid');
const wreck = (g: MissionWorld, n: number): void => {
  const damage: DamageInfo = { source: null, sourcePlayer: 1, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null };
  for (const o of haulers(g).filter((h) => !hasStatus(h.status, 'destroyed') && !hasStatus(h.status, 'dying')).slice(0, n)) g.world.kill(o.id, { damage, killer: null });
  g.run(60);
};

describe('a counted objective', () => {
  it('counts a team wrecked once no more than `left` of it stand, and completes at the count', () => {
    const g = world(1);
    g.run(1);
    expect(raid(g)?.tally).toEqual({ done: 0, need: 2 }); // not yet spawned is not wrecked
    g.run(60);
    expect(haulers(g)).toHaveLength(6);
    wreck(g, 1);
    expect(raid(g)?.tally).toEqual({ done: 0, need: 2 }); // two of the first stand
    wreck(g, 1);
    expect(raid(g)).toMatchObject({ state: 'active', tally: { done: 1, need: 2 } }); // one of the first stands: wrecked
    wreck(g, 3); // the straggler and two of the second
    expect(raid(g)).toMatchObject({ state: 'complete', tally: { done: 2, need: 2 } });
  });

  it('with `left` 0 the last one must go too', () => {
    const g = world(0);
    g.run(60);
    wreck(g, 2);
    expect(raid(g)?.tally).toEqual({ done: 0, need: 2 });
    wreck(g, 1);
    expect(raid(g)?.tally).toEqual({ done: 1, need: 2 });
  });
});
