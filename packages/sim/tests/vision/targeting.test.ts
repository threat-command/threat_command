// Shroud and automatic targeting (EA AIUpdate.cpp:4634, the AI::UNFOGGED flag): a human player's units pick targets only among what their owner sees;
// a computer player's do not look at the shroud. The order check of ActionManager (a human cannot order an attack on a fogged target) has no client to
// refuse here: a hidden enemy is never sent to the client, so it cannot be clicked.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup } from '../../src';
import { skirmishWorld } from '../fixtures/skirmishDWorld';

const players = (type1: 'human' | 'computer'): PlayerSetup[] => [
  { index: 1, faction: 'fx.FactionUsa', color: 1, money: 0, type: type1, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.FactionChina', color: 2, money: 0 },
];

describe('Targeting.find and the shroud', () => {
  function setup(type1: 'human' | 'computer') {
    const sw = skirmishWorld({ players: players(type1) });
    const tank = sw.create('fx.HeavyTank', 1, 500, 500); // vision and shroud range 150 = 4 cells: row 0 reaches cell 12 + 4
    const seen = sw.create('fx.Blind', 2, 600, 500); // cell 15, 3 cells east
    const dark = sw.create('fx.Blind', 2, 700, 500); // cell 17, 5 cells east: outside the circle
    sw.step(2);
    return { sw, tank, seen, dark, find: () => sw.world.services.combat.targeting.find(tank, 400) };
  }

  it('a human player\'s unit takes the closest enemy it can see, and passes over a closer-than-nothing one in the dark', () => {
    const { seen, dark, sw, tank } = setup('human');
    expect(sw.world.vision.sightOf(1, dark)).toBe('hidden');
    expect(sw.world.services.combat.targeting.find(tank, 400)?.id).toBe(seen.id);
    // with the only visible enemy gone, nothing is left for it to pick: the one in the dark is not a target
    sw.world.destroy(seen.id);
    sw.step(1);
    expect(sw.world.services.combat.targeting.find(tank, 400)).toBeNull();
  });

  it('a computer player\'s unit ignores the shroud', () => {
    const { seen, dark, sw, tank } = setup('computer');
    sw.world.destroy(seen.id);
    sw.step(1);
    expect(sw.world.services.combat.targeting.find(tank, 400)?.id).toBe(dark.id);
  });

  it('a human player\'s unit sees the enemy as soon as the ground is clear', () => {
    const { dark, sw, tank } = setup('human');
    sw.create('fx.Scout', 1, 700, 520); // a friend steps up next to it
    sw.step(1);
    expect(sw.world.vision.sightOf(1, dark)).toBe('visible');
    expect(sw.world.services.combat.targeting.find(tank, 400)?.id).not.toBeUndefined();
  });
});
