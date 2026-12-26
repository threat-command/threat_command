// Campaign WU A, persistence (docs/plans/campaign.md section 6): a checkpoint of a mission world, taken after the director has fired triggers and spawned a team, restores into a
// fresh world of the same setup with the same hashes, the same mission view, and the same ticks after it. And the mutations: a checkpoint that leaves out the director's record,
// or the mission's objectives, is refused at the restore.
import { describe, expect, it } from 'vitest';
import type { MissionDoc } from '@threat-command/packs/sim';
import type { SimEvent } from '../../src';
import { missionDoc, missionWorld } from './missionWorld';
import type { MissionWorld } from './missionWorld';

const doc = (): MissionDoc => missionDoc({
  teams: [{ id: 'probe', owner: 3, units: [{ template: 'u2050.Levy', count: 3 }] }],
  units: [{ team: 'party', owner: 1, at: 'landing', units: [{ template: 'u2050.Warden', count: 2 }] }],
  objectives: [{ id: 'a', kind: 'primary', start: 'active' }, { id: 'b', kind: 'primary', start: 'hidden' }],
  triggers: [
    { id: 'one', when: [{ type: 'time', atLeast: 1 }], do: [{ type: 'say', line: 'hello' }, { type: 'setFlag', name: 'f' }, { type: 'objective', id: 'a', state: 'complete' }] },
    { id: 'two', when: [{ type: 'flag', name: 'f' }, { type: 'objective', id: 'a', is: 'complete' }], do: [{ type: 'objective', id: 'b', state: 'active' }, { type: 'spawnTeam', team: 'probe', at: 'ridge' }, { type: 'orderTeam', team: 'probe', order: 'attackMove', to: 'landing' }] },
    { id: 'three', when: [{ type: 'time', atLeast: 20 }], do: [{ type: 'orderTeam', team: 'probe', order: 'move', to: 'ridge' }] },
  ],
});
type Saved = ReturnType<MissionWorld['world']['checkpoint']>;
const through = (g: MissionWorld, omit?: Parameters<MissionWorld['world']['checkpoint']>[0]): Saved => JSON.parse(JSON.stringify(g.world.checkpoint(omit))) as Saved;
const hashes = (g: MissionWorld, n: number): { hash: number; controllers: number }[] => {
  const out: { hash: number; controllers: number }[] = [];
  for (let i = 0; i < n; i++) {
    const r = g.world.step({ hash: true });
    g.events.push(...r.events as SimEvent[]);
    out.push({ hash: r.hash as number, controllers: g.world.controllersHash() });
  }
  return out;
};

describe('a mission checkpoint', () => {
  it('restores into a fresh world with equal hashes, an equal mission view, and the same 300 ticks after it', () => {
    const a = missionWorld(doc());
    a.run(40); // the director has fired two triggers, the probe is spawned and ordered, `three` is still waiting
    expect(a.world.mission?.()?.objectives).toEqual([{ id: 'a', state: 'complete' }, { id: 'b', state: 'active' }]);
    const saved = through(a);
    const b = missionWorld(doc());
    b.world.restore(saved); // refuses itself on a differing hash or controllers hash
    expect(b.world.hash()).toBe(a.world.hash());
    expect(b.world.controllersHash()).toBe(a.world.controllersHash());
    expect(b.world.mission?.()).toEqual(a.world.mission?.());
    expect(b.world.missionState?.teams).toEqual(a.world.missionState?.teams);
    expect(hashes(b, 300)).toEqual(hashes(a, 300));
    expect(b.world.mission?.()).toEqual(a.world.mission?.());
  });

  it('a trigger that fired before the checkpoint does not fire again after it, and one that had not does', () => {
    const a = missionWorld(doc());
    a.run(45);
    const b = missionWorld(doc());
    b.world.restore(through(a));
    b.run(650);
    expect(b.events.filter((e) => e.type === 'missionSay')).toEqual([]); // `one` fired at tick 30, before the checkpoint
    expect(b.events.filter((e) => e.type === 'missionObjective')).toEqual([]);
    expect(b.world.commandLog().filter((l) => l.tick > 45).map((l) => [l.tick, l.command.type])).toEqual([[600, 'move']]); // `three` (20 s) had not fired, and fires once, at tick 600
  });

  it('a checkpoint that leaves out the director\'s record is refused at the restore: the fresh director has fired nothing', () => {
    const a = missionWorld(doc());
    a.run(40);
    const omit = { field: 'fired', match: (v: object): boolean => Array.isArray((v as { fired?: unknown }).fired) && Array.isArray((v as { held?: unknown }).held) };
    const saved = through(a, { omit });
    const b = missionWorld(doc());
    // the restored director's record has no `fired` list: hashing it throws, or the controllers hash differs; either way the restore does not pass
    expect(() => b.world.restore(saved)).toThrow();
  });

  it('a checkpoint that leaves out the mission\'s objective states is refused at the restore', () => {
    const a = missionWorld(doc());
    a.run(40);
    const state = a.world.missionState as object;
    const saved = through(a, { omit: { field: 'objectives', match: (v: object) => v === state } });
    const b = missionWorld(doc());
    expect(() => b.world.restore(saved)).toThrow();
  });

  it('a checkpoint that leaves out the recorded team members is refused at the restore', () => {
    const a = missionWorld(doc());
    a.run(40);
    const state = a.world.missionState as object;
    const saved = through(a, { omit: { field: 'teams', match: (v: object) => v === state } });
    const b = missionWorld(doc());
    expect(() => b.world.restore(saved)).toThrow();
  });
});
