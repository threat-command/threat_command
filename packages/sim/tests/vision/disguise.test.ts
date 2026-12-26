// `perceivedAs` (GLA milestone phase 0; docs/plans/milestone-gla.md 5.6): who a disguised object IS to a viewer. The owner and its allies see through the disguise; everybody else takes it for
// an object of the disguise's player. WP-C's weapons, auto-acquire and AI-victim rules call it (mutation 16); the scenario `disguise` check reads it.
import { describe, expect, it } from 'vitest';
import { perceivedAs } from '../../src';
import { glaWorld } from '../fixtures/glaWorld';

describe('perceivedAs', () => {
  it('an enemy and a neutral player take the truck for a USA Tank; the owner and an ally see it as it is; before the disguise nobody is fooled', () => {
    const g = glaWorld({
      players: [
        { index: 1, faction: 'fxg.FactionGla', color: 1, relations: [{ with: 2, relation: 'enemies' }, { with: 4, relation: 'allies' }] },
        { index: 2, faction: 'fx.FactionUsa', color: 2 },
        { index: 3, faction: 'fx.FactionChina', color: 3 },
        { index: 4, faction: 'fx.FactionChina', color: 4 },
      ],
    });
    const truck = g.spawn('fxg.BombTruck', 1, 100, 100);
    expect(perceivedAs(g.world, 2, truck)).toBeNull();
    g.step(70);
    const enemy = perceivedAs(g.world, 2, truck);
    expect(enemy?.template.id).toBe('fx.Tank');
    expect(enemy?.player).toBe(2);
    expect(perceivedAs(g.world, 3, truck)?.template.id).toBe('fx.Tank'); // a neutral is fooled too
    expect(perceivedAs(g.world, 1, truck)).toBeNull();
    expect(perceivedAs(g.world, 4, truck)).toBeNull(); // an ally of the owner
  });

  it('an object with no disguise slot is itself to everyone', () => {
    const g = glaWorld();
    const tank = g.spawn('fx.Tank', 1, 100, 100);
    for (const v of [1, 2, 3]) expect(perceivedAs(g.world, v, tank)).toBeNull();
  });
});
