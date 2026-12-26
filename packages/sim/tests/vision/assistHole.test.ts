// Report 20261117-182805 (solar.io, 2050 on Defensive mode: "I can partially see into my enemies bases even though I don't have troops there"). A viewer's look draws at 2.5 times its sight
// in an open game (a hole in an enemy shield). Defensive mode's assist doubles every sight of the person's side as well, so their seven Interceptors (sight 280) drew holes of 1400 units:
// from the home base they cleared half of an enemy shield 1500 units away. The assist's sight is for the fog of war; an open map keeps the plain hole (280 x 2.5 = 700).
import { describe, expect, it } from 'vitest';
import type { PlayerAssist } from '../../src';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

describe('an assist does not widen the holes a viewer opens in an enemy shield', () => {
  it('an Interceptor 900 units from a shielded unit does not see it with a sight factor of 2 (a hole of 700), and one 500 away does', () => {
    const g = u2050World(1, undefined, 300);
    const bunker = g.make('u2050.CommandBunker', KILN, 1500, 1500);
    const inner = g.make('u2050.Sabre', KILN, 1100, 1500); // 400 west of the bunker, on the rim of its shield
    const outer = g.make('u2050.Sabre', KILN, 1400, 1500); // 900 from the Interceptor
    g.make('u2050.Interceptor', ARGENT, 500, 1500);
    g.make('u2050.CommandHub', ARGENT, 200, 2800);
    (g.world.players as unknown as Array<{ assist: PlayerAssist | null }>)[ARGENT]!.assist = { income: 1, buildTime: 1, armor: 1, damage: 1, range: 1, sight: 2 };
    g.world.enqueue({ type: 'debug.setUpgrade', player: KILN, objects: [bunker.id], upgrade: 'u2050.Upgrade_BaseStealth', on: true });
    g.run(5);
    expect(g.world.vision.shields?.().length).toBe(1);
    expect(g.world.vision.sightOf(ARGENT, inner)).toBe('visible'); // 600 from the Interceptor, inside the 700 hole
    expect(g.world.vision.sightOf(ARGENT, outer)).toBe('obscured'); // 900: outside it; the doubled 1400 hole used to clear it
  });
});
