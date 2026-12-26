// Campaign T1, row 1 of docs/plans/campaign-act1.md: units a mission places or spawns are build-complete, like every other creation path. A Buzzard's passenger
// payload comes from `onBuildComplete`, so a unit made without it is a different object (the 2050 rules: 3 passengers).
import { describe, expect, it } from 'vitest';
import { missionDoc, missionWorld } from './missionWorld';

const doc = () => missionDoc({
  units: [{ team: 'party', owner: 1, at: 'landing', units: [{ template: 'u2050.Buzzard', count: 1 }] }],
  teams: [{ id: 'late', owner: 3, units: [{ template: 'u2050.Buzzard', count: 1 }] }],
  triggers: [{ id: 'spawn', when: [{ type: 'time', atLeast: 1 }], do: [{ type: 'spawnTeam', team: 'late', at: 'ridge' }] }],
});

describe('placed and spawned mission units are build-complete', () => {
  it('a placed Buzzard carries its payload: the Command Hub, the Buzzard and 3 passengers', () => {
    const g = missionWorld(doc());
    expect(g.world.objectsOf(1).length).toBe(5);
  });

  it('a spawned Buzzard has its payload too', () => {
    const g = missionWorld(doc());
    expect(g.world.objectsOf(3).length).toBe(0);
    g.run(40);
    expect(g.world.objectsOf(3).length).toBe(4);
  });
});
