// The Null Directive's power Tap reads what a plant really puts out (docs/components/tap.md, "Power"). Two defects were found by an outside review of the 2050 game:
// the Tap counted a plant's template power and left out the Plasma Injectors bonus, and it took 50 percent of a Reactor that a Grid Lease had already taken off the owner's grid,
// so the owner paid twice and the tapper got power nobody made. Every number is written out by hand: a Fusion Plant makes 6, +4 with Plasma Injectors; a Reactor makes 6; the Tap takes 50 percent.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { Exchange } from '../../src/supply/exchange';
import { tapOf } from '../../src/tap';
import { u2050World } from '../fixtures/u2050';

const ND = 'u2050.FactionNullDirective';
const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: ND, color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: ND, color: 2, money: 0 },
];
const LEASE = 'u2050.Ability_ReactorGridLease';
const GRID_LEASE = 'u2050.Upgrade_GridLease';
const INJECTORS = 'u2050.Upgrade_PlasmaInjectors';

const place = (hacker: SimObject, target: SimObject): boolean => (hacker.slots.infiltrate as NonNullable<SimObject['slots']['infiltrate']>).execute('tap', target);
const exchangeOf = (o: SimObject): Exchange => o.components.find((c): c is Exchange => c instanceof Exchange)!;
const press = (o: SimObject): boolean => exchangeOf(o).initiate(LEASE, { kind: 'none' } as never);

describe('the power Tap and Plasma Injectors', () => {
  it('takes half of what the upgraded plant makes (6 + 4 = 10, so 5), not half of its template 6', () => {
    const w = u2050World(1);
    const mite = w.make('u2050.Mite', 2, 100, 100);
    const plant = w.make('u2050.FusionPlant', 1, 500, 100);
    w.run(2);
    const owner = w.world.players[1]!;
    const base = owner.energyConsumption;
    expect(place(mite, plant)).toBe(true);
    w.run(20);
    expect(tapOf(mite)?.held).toBe(3); // 50 percent of 6, no upgrade yet
    expect(owner.energyConsumption).toBe(base + 3);
    w.world.giveObjectUpgrade(plant, INJECTORS);
    w.run(20);
    expect(tapOf(mite)?.held).toBe(5);
    expect(owner.energyConsumption).toBe(base + 5);
  });
});

describe('the power Tap and a Grid Lease', () => {
  const scene = () => {
    const w = u2050World(5, undefined, 300, undefined, PLAYERS);
    w.world.players[1]!.upgrades.add(GRID_LEASE);
    w.make('u2050.Core', 1, 100, 100);
    const reactor = w.make('u2050.Reactor', 1, 200, 200);
    const mite = w.make('u2050.Mite', 2, 300, 100);
    w.make('u2050.Core', 2, 100, 250);
    w.run(2);
    return { w, reactor, mite };
  };

  it('counts the leased Reactor\'s power once: the Tap holds nothing while the lease has the power, and takes it again when the lease ends', () => {
    const { w, reactor, mite } = scene();
    const owner = w.world.players[1]!;
    const tapper = w.world.players[2]!;
    const consumption0 = owner.energyConsumption;
    const supply0 = tapper.energyProduction;
    expect(owner.energyProduction).toBe(10); // Core 4 + Reactor 6
    expect(place(mite, reactor)).toBe(true);
    w.run(20);
    expect(tapOf(mite)?.held).toBe(3);
    expect(owner.energyConsumption).toBe(consumption0 + 3);
    expect(tapper.energyProduction).toBe(supply0 + 3);

    expect(press(reactor)).toBe(true); // lease on: the 6 leaves the owner's grid
    w.run(20);
    expect(owner.energyProduction).toBe(4);
    expect(tapOf(mite)?.held).toBe(0);
    expect(owner.energyConsumption).toBe(consumption0);
    expect(tapper.energyProduction).toBe(supply0);

    expect(press(reactor)).toBe(true); // lease off: the Reactor is the grid's again, and so is the Tap's share
    w.run(20);
    expect(owner.energyProduction).toBe(10);
    expect(tapOf(mite)?.held).toBe(3);
    expect(owner.energyConsumption).toBe(consumption0 + 3);
    expect(tapper.energyProduction).toBe(supply0 + 3);
  });

  it('a Reactor tapped while it is already leased gives the tapper nothing', () => {
    const { w, reactor, mite } = scene();
    const tapper = w.world.players[2]!;
    const supply0 = tapper.energyProduction;
    const consumption0 = w.world.players[1]!.energyConsumption;
    expect(press(reactor)).toBe(true);
    expect(place(mite, reactor)).toBe(true);
    w.run(40);
    expect(tapOf(mite)?.held).toBe(0);
    expect(tapper.energyProduction).toBe(supply0);
    expect(w.world.players[1]!.energyConsumption).toBe(consumption0);
  });
});
