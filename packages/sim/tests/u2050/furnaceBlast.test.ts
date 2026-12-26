import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const KILN = 1;
const FOE = 2;
const hp = (o: SimObject): number => o.slots.body!.health;
const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionKiln', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionArgent', color: 2, money: 100000 },
];

/** Everything stands unarmed so that nothing but the blast touches anyone. */
const unarmed = (...ids: string[]) => (files: RulesFiles): void => {
  for (const o of files['objects']!.entries as { id: string; weaponSets: unknown[] }[]) if (ids.includes(o.id)) o.weaponSets = [];
};

describe('the Fusion Furnace death blast on the shipped 2050 rules', () => {
  it('300 to every enemy within 60 of a destroyed furnace: an Anvil keeps 770 (armour takes 60 of the 300), a Ram 115, a Warden dies; one outside 60 is untouched', () => {
    const w = u2050World(1, unarmed('u2050.Anvil', 'u2050.Ram', 'u2050.Warden'), 300, undefined, PLAYERS);
    const furnace = w.make('u2050.FusionFurnace', KILN, 200, 150);
    const anvil = w.make('u2050.Anvil', FOE, 240, 150);
    const ram = w.make('u2050.Ram', FOE, 200, 190);
    const warden = w.make('u2050.Warden', FOE, 160, 150);
    const far = w.make('u2050.Ram', FOE, 200, 240);
    w.run(5);
    w.world.enqueue({ type: 'debug.kill', player: KILN, objects: [furnace.id] });
    w.run(60);
    expect(w.world.get(furnace.id) === undefined || hp(furnace) <= 0).toBe(true);
    expect(hp(anvil)).toBe(770);
    expect(hp(ram)).toBe(115);
    expect(w.world.get(warden.id) === undefined || hp(warden) <= 0).toBe(true);
    expect(hp(far)).toBe(415);
  });

  it('an adjacent Furnace and a Kiln tank beside it take nothing, so a Kiln base does not chain-detonate', () => {
    const w = u2050World(1, unarmed('u2050.Ram'), 300, undefined, PLAYERS);
    const dying = w.make('u2050.FusionFurnace', KILN, 200, 150);
    const next = w.make('u2050.FusionFurnace', KILN, 246, 150); // touching: the box is 44 wide
    const ownRam = w.make('u2050.Ram', KILN, 200, 190);
    w.run(5);
    w.world.enqueue({ type: 'debug.kill', player: KILN, objects: [dying.id] });
    w.run(60);
    expect(w.world.get(dying.id) === undefined || hp(dying) <= 0).toBe(true);
    expect(hp(next)).toBe(900);
    expect(hp(ownRam)).toBe(415);
  });
});
