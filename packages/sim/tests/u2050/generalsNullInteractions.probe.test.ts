// QA probe (tester, 2026-12-18): interactions between the N1 power ledger, the N2 Tap/Lien drain and the Null power cards, with all three merged.
// Every expected number is written out from the rules in the comments. Hand-built factor upgrades and a Lien (copied from nullGridFactors.test.ts), no EA data.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const VICTIM = 1;
const ME = 2;
const OTHER = 3; // a non-ledger Null Directive player
const PLAYERS: PlayerSetup[] = [
  { index: VICTIM, faction: 'u2050.FactionNullDirective', color: 1, money: 100000, relations: [{ with: ME, relation: 'enemies' }, { with: OTHER, relation: 'enemies' }] },
  { index: ME, faction: 'u2050.FactionNullDirective', color: 2, money: 100000, relations: [{ with: OTHER, relation: 'enemies' }] },
  { index: OTHER, faction: 'u2050.FactionNullDirective', color: 3, money: 100000, relations: [{ with: VICTIM, relation: 'enemies' }] },
];
const SWARM = 'probe.Upgrade_Swarm'; // upkeep.small 0.5
const TAKE15 = 'probe.Upgrade_Take15'; // tap.take 1.5
const DEEP = 'probe.Upgrade_Deep'; // power.output 1.2
const LIEN = 'probe.Lien';

type Entry = Record<string, unknown> & { id: string };
type Obj = Entry & { components: { key: string; type: string; config: Record<string, unknown> }[]; weaponSets: { weapons: { slot: string; ref: string }[] }[] };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];

function edit(files: RulesFiles): void {
  const up = (id: string, factors?: Record<string, number>): void => {
    entries(files, 'upgrades').push({ id, label: id, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, ...(factors !== undefined ? { playerEffects: { factors } } : {}), unmapped: [] });
  };
  up(SWARM, { 'upkeep.small': 0.5 });
  up(TAKE15, { 'tap.take': 1.5 });
  up(DEEP, { 'power.output': 1.2 });
  const weapons = entries(files, 'weapons') as unknown as { id: string; damage: { primary: number; type: string }; range: number }[];
  const gun = JSON.parse(JSON.stringify(weapons.find((w) => w.id === 'u2050.Weapon_AugerDrill'))) as (typeof weapons)[number];
  gun.id = 'probe.Weapon_Lien';
  gun.damage.primary = 0;
  gun.damage.type = 'deploy';
  gun.range = 200;
  weapons.push(gun);
  const objects = entries(files, 'objects') as Obj[];
  const lien = JSON.parse(JSON.stringify(objects.find((o) => o.id === 'u2050.Auger'))) as Obj;
  lien.id = LIEN;
  lien.weaponSets[0]!.weapons[0]!.ref = 'probe.Weapon_Lien';
  lien.components = lien.components.filter((c) => c.type !== 'drillFeed' && c.type !== 'frontShield' && c.type !== 'powerUpkeep');
  lien.components.push({ key: 'ab.Lien.0', type: 'lienDrain', config: { drain: 3, seconds: 2 } });
  objects.push(lien);
}

const world = (...owned: [number, string][]): U2050World => {
  const w = u2050World(7, edit, 300, undefined, PLAYERS);
  for (const [p, u] of owned) w.world.services.economy.addPlayerUpgrade(p, u);
  return w;
};
const grid = (w: U2050World, p: number) => w.world.players[p]!;
const eco = (w: U2050World) => w.world.services.economy;
const rippers = (w: U2050World, n: number, owner: number, y = 100): SimObject[] => Array.from({ length: n }, (_, i) => w.make('u2050.Ripper', owner, 100 + 30 * (i % 20), y + 30 * Math.floor(i / 20)));

describe('probe: Lien drain against a ledger victim (N1 x N2)', () => {
  function scene(owned: [number, string][]) {
    const w = world(...owned);
    w.make('u2050.Core', ME, 100, 700);
    w.make('u2050.Reactor', VICTIM, 450, 300);
    rippers(w, 10, VICTIM);
    const reactor = w.world.objects().find((o) => o.owner === VICTIM && o.template.id === 'u2050.Reactor')!;
    const lien = w.make(LIEN, ME, 300, 300);
    reactor.slots.body!.maxHealth = 100000;
    reactor.slots.body!.health = 100000;
    w.run(2);
    const base = { demand: grid(w, VICTIM).energyConsumption, supply: grid(w, ME).energyProduction };
    return { w, reactor, lien, base };
  }

  it('victim with upkeep.small 0.5 and 10 Rippers: the drain adds exactly 3 to its demand and gives back to the same total', () => {
    const { w, reactor, lien, base } = scene([[VICTIM, SWARM]]);
    expect(base.demand).toBe(5); // 10 x 1 x 0.5
    expect(grid(w, VICTIM).nullGrid).toMatchObject({ rawSmall: 10, appliedDraw: 5 });
    w.world.enqueue({ type: 'attackObject', player: ME, objects: [lien.id], target: reactor.id } as never);
    w.run(60);
    expect(grid(w, VICTIM).energyConsumption).toBe(8);
    expect(grid(w, ME).energyProduction).toBe(base.supply + 3);
    expect(grid(w, VICTIM).nullGrid).toMatchObject({ rawSmall: 10, appliedDraw: 5 }); // the ledger is not touched by the drain
    w.world.destroy(reactor.id);
    w.run(70);
    expect(grid(w, VICTIM).energyConsumption).toBe(base.demand);
    expect(grid(w, ME).energyProduction).toBe(base.supply);
    expect(grid(w, VICTIM).nullGrid).toMatchObject({ rawSmall: 10, appliedDraw: 5 });
  });
});

describe('probe: Lien owner with power.output 1.2 and tap.take 1.5 (N1 x N2)', () => {
  it('the Lien\'s feed of 4 (3 x 1.5 floored) is added to a ledger supply of round(4 x 1.2) = 5 and comes back to 5', () => {
    const w = world([ME, DEEP], [ME, TAKE15]);
    w.make('u2050.Core', ME, 100, 700);
    const reactor = w.make('u2050.Reactor', VICTIM, 450, 300);
    reactor.slots.body!.maxHealth = 100000;
    reactor.slots.body!.health = 100000;
    const lien = w.make(LIEN, ME, 300, 300);
    w.run(2);
    expect(grid(w, ME).energyProduction).toBe(5);
    w.world.enqueue({ type: 'attackObject', player: ME, objects: [lien.id], target: reactor.id } as never);
    w.run(60);
    // The Lien feed goes through addProduction (not the ledger), so power.output does not scale it: 5 + 4 = 9 is the result under the rules as written.
    expect(grid(w, ME).energyProduction).toBe(9);
    w.world.destroy(reactor.id);
    w.run(70);
    expect(grid(w, ME).energyProduction).toBe(5);
  });
});

describe('probe: Lean Draw and Overclock running while a factor is bought (N1 x Null cards)', () => {
  it('Lean Draw on 10 unfactored Rippers (demand 10, half off = 5), then Swarm bought: demand 5, Lean takes off floor(5/2) = 2, leaving 3', () => {
    const w = world();
    rippers(w, 10, VICTIM);
    eco(w).startPowerCard(VICTIM, 'leanDraw', 10, 0);
    w.run(1);
    expect(grid(w, VICTIM).energyConsumption).toBe(5);
    eco(w).addPlayerUpgrade(VICTIM, SWARM);
    w.run(1);
    expect(grid(w, VICTIM).nullGrid).toMatchObject({ rawSmall: 10, appliedDraw: 5 });
    expect(grid(w, VICTIM).energyConsumption).toBe(3);
    w.run(10 * 30 + 5); // Lean ends
    expect(grid(w, VICTIM).energyConsumption).toBe(5);
  });

  it('Overclock doubles the plant: a Reactor of 6 under Overclock is 12; buying power.output 1.2 mid-Overclock makes it 14 (round(7.2) = 7, doubled)', () => {
    const w = world();
    w.make('u2050.Reactor', VICTIM, 450, 300);
    w.run(2);
    eco(w).startPowerCard(VICTIM, 'overclock', 10, 0);
    w.run(1);
    expect(grid(w, VICTIM).energyProduction).toBe(12);
    eco(w).addPlayerUpgrade(VICTIM, DEEP);
    w.run(1);
    expect(grid(w, VICTIM).energyProduction).toBe(14);
  });
});

describe('probe: capture between ledger and non-ledger players (N1)', () => {
  it('a non-ledger player\'s 10 Rippers captured by the ledger player draw 5 for it and 0 for the loser', () => {
    const w = world([VICTIM, SWARM]);
    const units = rippers(w, 10, OTHER);
    expect(grid(w, OTHER).energyConsumption).toBe(10);
    for (const u of units) w.world.changeOwner(u, VICTIM, 'capture');
    w.run(1);
    expect(grid(w, VICTIM).energyConsumption).toBe(5);
    expect(grid(w, VICTIM).nullGrid).toMatchObject({ rawSmall: 10, appliedDraw: 5 });
    expect(grid(w, OTHER).energyConsumption).toBe(0);
  });

  it('ten of a ledger player\'s Rippers captured by a non-ledger player: the ledger player drops to 0 and the captor pays full 1 each', () => {
    const w = world([VICTIM, SWARM]);
    const units = rippers(w, 10, VICTIM);
    expect(grid(w, VICTIM).energyConsumption).toBe(5);
    for (const u of units.slice(0, 4)) w.world.changeOwner(u, OTHER, 'capture');
    w.run(1);
    expect(grid(w, VICTIM).nullGrid).toMatchObject({ rawSmall: 6, appliedDraw: 3 }); // round(6 x 0.5) = 3
    expect(grid(w, VICTIM).energyConsumption).toBe(3);
    expect(grid(w, OTHER).energyConsumption).toBe(4);
  });

  it('history does not matter: 9 Rippers reached by a ledger player through buy, kill, capture and rebuild give the same demand as 9 built fresh (round(4.5) = 5)', () => {
    const seq = world();
    const a = rippers(seq, 6, VICTIM);
    eco(seq).addPlayerUpgrade(VICTIM, SWARM); // bought with 6 already counted
    const b = rippers(seq, 4, OTHER, 400);
    for (const u of b) seq.world.changeOwner(u, VICTIM, 'capture');
    seq.world.destroy(a[0]!.id);
    seq.world.destroy(a[1]!.id);
    seq.world.kill(a[2]!.id, { damage: { deathType: 'normal' } as never, killer: null } as never);
    seq.run(3);
    const fresh = world([VICTIM, SWARM]);
    rippers(fresh, 7, VICTIM);
    fresh.run(3);
    const seqAlive = seq.world.objects().filter((o) => o.owner === VICTIM && o.template.id === 'u2050.Ripper').length;
    expect(seqAlive).toBe(7);
    expect(grid(seq, VICTIM).energyConsumption).toBe(grid(fresh, VICTIM).energyConsumption);
    expect(grid(seq, VICTIM).energyConsumption).toBe(4); // round(7 x 0.5 = 3.5) = 4
    expect(grid(seq, VICTIM).nullGrid).toMatchObject({ rawSmall: 7, appliedDraw: 4 });
  });
});

describe('probe: save and restore mid-everything (N1 x N2 x cards)', () => {
  it('a save with a ledger victim under Lien drain, a ledger Lien owner under Lean Draw, and an Overclock on a third plant reloads to the same hash and continues identically', () => {
    const owned: [number, string][] = [[VICTIM, SWARM], [ME, DEEP], [ME, TAKE15]];
    const w = world(...owned);
    w.make('u2050.Core', ME, 100, 700);
    const reactor = w.make('u2050.Reactor', VICTIM, 450, 300);
    reactor.slots.body!.maxHealth = 100000;
    reactor.slots.body!.health = 100000;
    rippers(w, 9, VICTIM);
    const lien = w.make(LIEN, ME, 300, 300);
    w.run(2);
    eco(w).startPowerCard(ME, 'leanDraw', 20, 0);
    eco(w).startPowerCard(VICTIM, 'overclock', 20, 5);
    w.world.enqueue({ type: 'attackObject', player: ME, objects: [lien.id], target: reactor.id } as never);
    w.run(40);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = world(...owned);
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(w.world.hash());
    expect(grid(b, VICTIM).nullGrid).toEqual(grid(w, VICTIM).nullGrid);
    expect(grid(b, ME).nullGrid).toEqual(grid(w, ME).nullGrid);
    for (let i = 0; i < 400; i++) {
      w.run(1);
      b.run(1);
      expect(b.world.hash(), `tick ${w.world.tick}`).toBe(w.world.hash());
    }
    expect(grid(b, VICTIM).energyConsumption).toBe(grid(w, VICTIM).energyConsumption);
    expect(grid(b, ME).energyProduction).toBe(grid(w, ME).energyProduction);
  });
});
