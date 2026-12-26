// 2050 generals, Skyward rank 2 Overwatch: "The Stratos's Mesh reaches 25% further and its guns with it." The card widens the Stratos node, not the player's whole Mesh: a Relay Pylon
// 300 from a Longbow still covers its stock 250 after the card. Real sim behaviour on the committed rules, not config equality: the aura sweep sets the weapon condition `mesh`, and
// the Longbow's own range multiplier is read back from its weapons (the Lancer's unrelated Overwatch stance is packages/sim/tests/combat/overwatch.test.ts). The Stratos and the Relay
// Pylon are each 300 from their Longbow in a world whose other nodes are out of reach.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { weaponsOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const OVERWATCH = 'u2050.Upgrade_TraitOverwatch';
const meshOn = (o: SimObject): boolean => (weaponsOf(o)?.bonusConditions() ?? []).includes('mesh');
const range = (o: SimObject): number => weaponsOf(o)!.bonusFor('primary').range;

interface Scene { nearStratos: SimObject; nearPylon: SimObject }

/** The Command Hub at (600,500); a joined Relay Pylon 380 from it; the self-anchored Stratos 1,200 away from both; a Longbow 300 from each node, outside the stock 250. */
function scene(withOverwatch: boolean): Scene {
  const w = u2050World(1);
  if (withOverwatch) w.world.services.economy.addPlayerUpgrade(ARGENT, OVERWATCH);
  w.make('u2050.CommandHub', ARGENT, 600, 500);
  w.make('u2050.RelayPylon', ARGENT, 600, 880); // 380 from the Hub: joined
  w.make('u2050.Stratos', ARGENT, 1500, 1500);
  const nearStratos = w.make('u2050.Longbow', ARGENT, 1500, 1800); // 300 from the Stratos, 1,287 from the pylon, 1,581 from the Hub
  const nearPylon = w.make('u2050.Longbow', ARGENT, 600, 1180); // 300 from the pylon, 680 from the Hub, 1,287 from the Stratos
  w.run(2);
  return { nearStratos, nearPylon };
}

describe('Overwatch is the Stratos\'s Mesh, not every Skyward Mesh node', () => {
  it('before the card neither node reaches 300; after it the Stratos does and the Relay Pylon still does not', () => {
    const before = scene(false);
    expect(meshOn(before.nearStratos), 'no card: the Stratos covers its stock 250').toBe(false);
    expect(meshOn(before.nearPylon), 'no card: the Relay Pylon covers its stock 250').toBe(false);
    expect(range(before.nearStratos)).toBe(1);
    expect(range(before.nearPylon)).toBe(1);

    const after = scene(true);
    expect(meshOn(after.nearStratos), 'the card: the Stratos covers 312.5').toBe(true);
    expect(range(after.nearStratos), 'the Longbow it links shoots 25% further').toBe(1.25);
    expect(meshOn(after.nearPylon), 'the card: the Relay Pylon still covers 250').toBe(false);
    expect(range(after.nearPylon)).toBe(1);
  });
});
