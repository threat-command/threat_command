// The GLA milestone events and the per-viewer filter (ui/events.ts): an event about one object follows the visibility rule, a bounty and a cave-in are the owner's business.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../src';
import { eventsForViewer } from '../../src';
import { glaWorld } from '../fixtures/glaWorld';

describe('GLA events per viewer', () => {
  it('object events reach the owner and whoever can see the object; a bounty and a cave-in only their player', () => {
    const g = glaWorld();
    const hole = g.spawn('fxg.HoleBarracks', 1, 100, 100);
    g.spawn('fx.Tank', 2, 160, 100); // sees the hole
    const far = g.spawn('fxg.HoleBarracks', 1, 1000, 1000); // nobody of player 2 sees this
    g.step(2);
    const events: SimEvent[] = [
      { type: 'holeCreated', tick: 2, hole: hole.id, structure: 'fxg.Barracks', owner: 1 },
      { type: 'holeCreated', tick: 2, hole: far.id, structure: 'fxg.Barracks', owner: 1 },
      { type: 'cashBounty', tick: 2, player: 1, killer: hole.id, victim: far.id, amount: 30 },
      { type: 'caveIn', tick: 2, player: 1, killed: [7] },
      { type: 'hijacked', tick: 2, vehicle: hole.id, by: far.id, from: 2, to: 1 },
    ];
    const kinds = (viewer: number): string[] => eventsForViewer(g.world, viewer, events).map((e) => `${e.type}:${'hole' in e ? String(e.hole) : ''}`);
    expect(kinds(1)).toEqual([`holeCreated:${hole.id}`, `holeCreated:${far.id}`, 'cashBounty:', 'caveIn:', 'hijacked:']);
    expect(kinds(2)).toEqual([`holeCreated:${hole.id}`, 'hijacked:']);
  });
});
