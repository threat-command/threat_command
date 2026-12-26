// The `lease` exchange source (Track E, docs/plans/2050-long-term-income.md section 3.4, docs/components/exchange.md): a leased Reactor's 6 power leaves its owner's grid and it pays 40 every 10 seconds.
// The grid accounting is what these tests pin: the 6 comes back whenever the lease ends, however it ends, and is never taken twice.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { Exchange } from '../../src/supply/exchange';
import { commandButtons } from '../../src/ui/query';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const LEASE = 'u2050.Ability_ReactorGridLease';
const GRID_LEASE = 'u2050.Upgrade_GridLease';
const ND = 'u2050.FactionNullDirective';
const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: ND, color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: ND, color: 2, money: 0 },
];

type W = ReturnType<typeof u2050World>;
const exchangeOf = (o: SimObject): Exchange => o.components.find((c): c is Exchange => c instanceof Exchange)!;
const press = (o: SimObject): boolean => exchangeOf(o).initiate(LEASE, { kind: 'none' } as never);
const production = (w: W, p = 1): number => w.world.players[p]!.energyProduction;
const consumption = (w: W, p = 1): number => w.world.players[p]!.energyConsumption;
const money = (w: W, p = 1): number => w.world.players[p]!.money;

/** A Core (+4) and `n` Reactors (+6 each) for player 1, who holds Grid Lease. */
const scene = (n = 2, seed = 5, edit?: (f: RulesFiles) => void) => {
  const w = u2050World(seed, edit, 300, undefined, PLAYERS);
  w.world.players[1]!.upgrades.add(GRID_LEASE);
  w.make('u2050.Core', 1, 100, 100);
  const reactors = Array.from({ length: n }, (_, i) => w.make('u2050.Reactor', 1, 200 + 80 * i, 200));
  return { w, reactors };
};

/** The Lease Power button as the control bar is told of it. */
const button = (w: W, o: SimObject) => commandButtons(w.world, 1, [o.id]).find((b) => b.command === 'u2050.Cmd_ReactorGridLease');

describe('the Lease Power button', () => {
  it('is restricted without Grid Lease and names it, then is active once it is owned', () => {
    const { w, reactors } = scene(1);
    w.world.players[1]!.upgrades.delete(GRID_LEASE);
    w.run(40); // past the toggle's 1 s reload
    expect(button(w, reactors[0]!)).toMatchObject({ state: 'restricted', reason: 'prerequisites', requires: GRID_LEASE });
    w.world.players[1]!.upgrades.add(GRID_LEASE);
    expect(button(w, reactors[0]!)).toMatchObject({ state: 'active' });
  });

  it('is restricted on a fourth Reactor while three are leased, and a leased one can still be turned off', () => {
    const { w, reactors } = scene(4);
    w.run(40); // past the toggle's 1 s reload
    for (const r of reactors.slice(0, 3)) expect(press(r)).toBe(true);
    w.run(40);
    expect(button(w, reactors[3]!)).toMatchObject({ state: 'restricted', reason: 'maxSimultaneous' });
    expect(button(w, reactors[0]!)).toMatchObject({ state: 'active' });
  });
});

describe('the lease and the grid', () => {
  it('a leased Reactor takes its 6 off the grid and pays 40 every 10 seconds, with the reason exchange', () => {
    const { w, reactors } = scene();
    expect(production(w)).toBe(16);
    expect(press(reactors[0]!)).toBe(true);
    expect(production(w)).toBe(10);
    const events = w.run(610);
    expect(money(w)).toBe(80);
    const paid = events.filter((e) => e.type === 'moneyChanged' && e.reason === 'exchange');
    expect(paid.map((e) => (e.type === 'moneyChanged' ? e.delta : 0))).toEqual([40, 40]);
  });

  it('ending the lease restores the 6 and stops the pay', () => {
    const { w, reactors } = scene();
    press(reactors[0]!);
    w.run(310);
    expect(money(w)).toBe(40);
    press(reactors[0]!);
    expect(production(w)).toBe(16);
    w.run(600);
    expect(money(w)).toBe(40);
    expect(production(w)).toBe(16);
  });

  it('a Reactor that dies leased stops paying and leaves the grid with exactly what the others make', () => {
    const { w, reactors } = scene();
    press(reactors[1]!);
    w.run(310);
    expect(money(w)).toBe(40);
    w.world.destroy(reactors[1]!.id);
    expect(production(w)).toBe(10); // the Core and the other Reactor: not 4 (the lease left behind)
    w.run(600);
    expect(money(w)).toBe(40);
  });

  it('a disabled leased Reactor pays nothing and the lease is not taken on top of the power the disable already took; both come back with it', () => {
    const { w, reactors } = scene(3);
    press(reactors[0]!);
    expect(production(w)).toBe(16);
    w.world.powers.setDisabledUntil(reactors[0]!, 'emp', 400);
    w.run(10);
    expect(production(w)).toBe(16); // Core 4 and two Reactors: the disabled one makes 0 and leases 0
    w.run(300); // tick 310: the payment of 300 found the Reactor disabled
    expect(money(w)).toBe(0);
    w.run(100); // tick 410: back at 400
    expect(production(w)).toBe(16);
    expect(exchangeOf(reactors[0]!).selling()).toBe(true);
    w.run(500); // tick 910: the periods of 600 and 900 found it online
    expect(money(w)).toBe(80);
  });

  it('pays on into a brown-out the lease causes', () => {
    const { w, reactors } = scene(1);
    for (let i = 0; i < 6; i++) w.make('u2050.Mite', 1, 300 + 20 * i, 300); // six Mites draw 6 of the 10 the Core and Reactor make
    expect(production(w) - consumption(w)).toBeGreaterThan(0);
    press(reactors[0]!);
    expect(production(w)).toBeLessThan(consumption(w));
    expect(w.world.players[1]!.brownOut).toBe(true);
    w.run(310);
    expect(money(w)).toBe(40);
  });

  it('a captured Reactor gives the lease back to the owner that lost it, and starts off for the new owner', () => {
    const { w, reactors } = scene();
    w.world.players[2]!.upgrades.add(GRID_LEASE);
    press(reactors[0]!);
    expect(production(w)).toBe(10);
    w.world.changeOwner(reactors[0]!, 2, 'capture');
    expect(production(w)).toBe(10); // the Core and the Reactor left: the captured one's 6 went with it
    expect(production(w, 2)).toBe(6);
    expect(exchangeOf(reactors[0]!).selling()).toBe(false);
    w.run(610);
    expect(money(w)).toBe(0);
    expect(money(w, 2)).toBe(0);
  });
});

describe('the toggle: the Grid Lease upgrade and the limit of three', () => {
  it('is refused until the owner holds Grid Lease', () => {
    const { w, reactors } = scene();
    w.world.players[1]!.upgrades.delete(GRID_LEASE);
    expect(exchangeOf(reactors[0]!).refusal()).toBe('locked');
    expect(press(reactors[0]!)).toBe(false);
    expect(production(w)).toBe(16);
    w.world.players[1]!.upgrades.add(GRID_LEASE);
    expect(press(reactors[0]!)).toBe(true);
  });

  it('a fourth lease is refused, and the three pay 120 together', () => {
    const { w, reactors } = scene(4);
    expect(reactors.map(press)).toEqual([true, true, true, false]);
    expect(production(w)).toBe(4 + 24 - 18);
    w.run(310);
    expect(money(w)).toBe(120);
  });
});

describe('the lease in a save', () => {
  const restored = (saved: unknown) => {
    const b = u2050World(3, undefined, 300, undefined, PLAYERS);
    b.world.restore(saved as never);
    return b;
  };

  it('a checkpoint taken between two payments restores to the same hash and pays on the same tick; ending the lease on the restored world gives the 6 back', () => {
    const { w, reactors } = scene(2, 3);
    press(reactors[0]!);
    w.run(450);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = restored(saved);
    expect(b.world.hash()).toBe(w.world.hash());
    expect(production(b)).toBe(10);
    w.run(160); // tick 610: the payment of tick 600
    b.run(160);
    expect(money(w)).toBe(80);
    expect(money(b)).toBe(80);
    expect(b.world.hash()).toBe(w.world.hash());
    const same = b.world.objects().find((o) => o.id === reactors[0]!.id)!;
    expect(press(same)).toBe(true);
    expect(production(b)).toBe(16);
  });

  for (const field of ['next', 'on', 'leased']) {
    it(`a save that leaves out ${field} is refused at restore`, () => {
      const { w, reactors } = scene(2, 3);
      press(reactors[0]!);
      w.run(450);
      const cp = JSON.parse(JSON.stringify(w.world.checkpoint({ omit: { match: (v: object) => v instanceof Exchange, field } }))) as ReturnType<typeof w.world.checkpoint>;
      expect(() => restored(cp)).toThrow(/the restored world hashes/);
    });
  }
});
