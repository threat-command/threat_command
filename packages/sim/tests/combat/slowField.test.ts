// Kiln Pyre Slag (docs/components/slow-field.md) on the real 2050 rules: the `Field_Slag` helper slows the enemy ground vehicles inside it to half speed and burns the enemy structures inside it, and touches nothing else.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import type { LocomotionImpl } from '../../src/move/locomotion';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const KILN = 1;
const KILN_ALLY = 2;
const ARGENT = 3;
const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionKiln', color: 1, money: 0, relations: [{ with: 2, relation: 'allies' }, { with: 3, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'u2050.FactionArgent', color: 3, money: 0 },
];

const speedOf = (o: SimObject): number => (o.slots.locomotion as LocomotionImpl).set.locomotors[0]!.maxSpeed('pristine');
const hp = (g: U2050World, o: SimObject): number => g.world.get(o.id)?.slots.body?.health ?? 0;

/** A Slag patch of the Kiln at (600, 600), with one object of each kind around it. */
function scene() {
  const g = u2050World(1, undefined, 300, undefined, PLAYERS);
  const full = speedOf(g.make('u2050.Static', ARGENT, 100, 100));
  const slag = g.make('u2050.Field_Slag', KILN, 600, 600);
  return {
    g, slag, full,
    foeTank: g.make('u2050.Static', ARGENT, 610, 600),
    ownTank: g.make('u2050.Static', KILN, 590, 600),
    allyTank: g.make('u2050.Static', KILN_ALLY, 600, 590),
    foeFoot: g.make('u2050.Cipher', ARGENT, 600, 610),
    foeShop: g.make('u2050.Depot', ARGENT, 620, 620),
    farTank: g.make('u2050.Static', ARGENT, 700, 600),
  };
}

describe('Slag (the slowField helper)', () => {
  it('holds an enemy ground vehicle in it to half speed and leaves every other object at its own speed', () => {
    const s = scene();
    expect(s.full).toBeGreaterThan(0);
    s.g.run(10);
    expect(speedOf(s.foeTank)).toBeCloseTo(s.full * 0.5, 9);
    expect(speedOf(s.ownTank)).toBe(s.full);
    expect(speedOf(s.allyTank)).toBe(s.full);
    expect(speedOf(s.farTank)).toBe(s.full);
  });

  it('frees a vehicle that leaves the patch, and every held vehicle when the patch ends', () => {
    const s = scene();
    s.g.run(10);
    expect(speedOf(s.foeTank)).toBeCloseTo(s.full * 0.5, 9);
    s.foeTank.pos.x = 700;
    s.g.world.services.partition.update(s.foeTank);
    s.g.run(10);
    expect(speedOf(s.foeTank)).toBe(s.full);

    s.foeTank.pos.x = 610;
    s.g.world.services.partition.update(s.foeTank);
    s.g.run(10);
    expect(speedOf(s.foeTank)).toBeCloseTo(s.full * 0.5, 9);
    s.g.run(7 * 30 + 10); // the patch lasts 7 seconds
    expect(s.g.world.get(s.slag.id)).toBeUndefined();
    expect(speedOf(s.foeTank)).toBe(s.full);
  });

  it('frees every held vehicle when the patch is removed outright (world.destroy, not a kill)', () => {
    const s = scene();
    s.g.run(10);
    expect(speedOf(s.foeTank)).toBeCloseTo(s.full * 0.5, 9);
    s.g.world.destroy(s.slag.id);
    s.g.run(10);
    expect(speedOf(s.foeTank)).toBe(s.full);
  });

  it('burns an enemy structure inside it and hurts no soldier and no vehicle', () => {
    const s = scene();
    const shop = hp(s.g, s.foeShop);
    const foot = hp(s.g, s.foeFoot);
    const tank = hp(s.g, s.foeTank);
    s.g.run(60);
    expect(hp(s.g, s.foeShop)).toBeLessThan(shop);
    expect(hp(s.g, s.foeFoot)).toBe(foot);
    expect(hp(s.g, s.foeTank)).toBe(tank);
  });
});
