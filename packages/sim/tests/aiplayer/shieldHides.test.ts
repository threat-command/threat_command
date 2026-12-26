// A1 (docs/plans/base-shield.md): `shieldHides`, the one question the computer players ask before they name an enemy object in an order. It is true only on an open map, for an object inside an
// enemy base shield with none of the player's own units near; the sim refuses such an order (`targetNotVisible`), so the rules leave the object out. Hand-written expectations.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { createReadonlyView } from '../../src/core/readonlyView';
import { shieldHides } from '../../src/aiplayer/world';
import type { AiPlayer } from '../../src/aiplayer/player';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const UPGRADE = 'u2050.Upgrade_BaseStealth';

/** The part of an AiPlayer `shieldHides` reads: the read-only world and the player's index. */
const asAi = (g: U2050World, player: number): AiPlayer => ({ w: createReadonlyView(g.world), player }) as unknown as AiPlayer;

function shielded(): { g: U2050World; tank: SimObject } {
  const g = u2050World(1, undefined, 300);
  const bunker = g.make('u2050.CommandBunker', KILN, 1500, 1500);
  const tank = g.make('u2050.Sabre', KILN, 1500, 1700);
  g.world.enqueue({ type: 'debug.setUpgrade', player: KILN, objects: [bunker.id], upgrade: UPGRADE, on: true });
  g.make('u2050.CommandHub', ARGENT, 200, 2800); // an anchor: a player with nothing left is out of the game and sees everything
  g.run(2);
  return { g, tank };
}

describe('shieldHides', () => {
  it('is true for an enemy object inside a base shield, false for the shield owner, and false once a unit of the player stands near (a hole)', () => {
    const { g, tank } = shielded();
    expect(g.world.vision.sightOf(ARGENT, tank)).toBe('obscured');
    expect(shieldHides(asAi(g, ARGENT), g.world.get(tank.id) as never)).toBe(true);
    expect(shieldHides(asAi(g, KILN), g.world.get(tank.id) as never)).toBe(false);
    g.make('u2050.Sabre', ARGENT, 1500, 1500 + 400 - 20); // inside the shield's edge, 180 from the tank: its look (2.5 times its sight) covers the tank
    g.run(2);
    expect(g.world.vision.sightOf(ARGENT, tank)).toBe('visible');
    expect(shieldHides(asAi(g, ARGENT), g.world.get(tank.id) as never)).toBe(false);
  });

  it('is false in a fog-of-war ruleset (the shipped 2050 ruleset with the open mode taken out): an enemy out of sight is not "hidden by a shield" there, and nothing about vision is read', () => {
    const g = u2050World(1, (files) => {
      const vision = (files['gameData'] as unknown as { entries: { vision: Record<string, unknown> }[] }).entries[0]!.vision;
      delete vision['mode'];
      delete vision['holeScale'];
    }, 300);
    const far = g.make('u2050.Sabre', KILN, 2800, 2800);
    g.make('u2050.CommandHub', ARGENT, 200, 2800);
    g.run(2);
    expect(g.world.vision.sightOf(ARGENT, far)).not.toBe('visible'); // in the fog
    expect(shieldHides(asAi(g, ARGENT), g.world.get(far.id) as never)).toBe(false);
  });
});
