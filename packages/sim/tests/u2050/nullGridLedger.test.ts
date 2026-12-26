// 2050 Null Directive slice N1: the `upkeep`, `upkeep.small`, `upkeep.large` and `power.output` player factors and the power ledger they switch on (docs/plans/2050-generals-null-build.md section 1.2,
// player/nullGrid.ts). Hand-built factor upgrades on the committed 2050 rules, two Null Directive players (1 holds the factors, 2 holds none); every number is written out.
// Draws: Mite 1, Ripper 1, Stalker 2, Writ 6 (units), Fabricator 1 (a structure). Output: Core 4, Reactor 6. Brown-out tiers: 1 any deficit, 2 from 4, 3 from 8.
import { describe, expect, it } from 'vitest';
import type { PlayerEffectsDef, PlayerSetup, SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ND = 'u2050.FactionNullDirective';
const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: ND, color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: ND, color: 2, money: 0 },
];
const LEASE = 'u2050.Ability_ReactorGridLease';
const GRID_LEASE = 'u2050.Upgrade_GridLease';

type Entry = Record<string, unknown> & { id: string };
const factorUpgrade = (id: string, factors: Record<string, number>): ((files: RulesFiles) => void) => (files) => {
  const playerEffects: PlayerEffectsDef = { factors };
  (files['upgrades']!.entries as Entry[]).push({ id, label: id, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, playerEffects, unmapped: [] });
};
const U = (n: string): string => `u2050.Test_${n}`;
const edit = (files: RulesFiles): void => {
  factorUpgrade(U('Swarm'), { 'upkeep.small': 0.5 })(files);
  factorUpgrade(U('Colossus'), { 'upkeep.large': 0.67 })(files);
  factorUpgrade(U('ZeroDraw'), { upkeep: 0.75 })(files);
  factorUpgrade(U('Half'), { upkeep: 0.5 })(files);
  factorUpgrade(U('Deep'), { 'power.output': 1.2 })(files);
  factorUpgrade(U('Unrelated'), { 'mesh.reach': 2 })(files);
};

function scene(opts: { start?: string[]; seed?: number } = {}): U2050World {
  const players = PLAYERS.map((p) => (p.index === 1 && opts.start !== undefined ? { ...p, upgrades: opts.start } : p));
  return u2050World(opts.seed ?? 1, edit, 300, undefined, players);
}
const me = (w: U2050World, p = 1) => w.world.players[p]!;
const own = (w: U2050World, upgrade: string, p = 1): void => w.world.services.economy.addPlayerUpgrade(p, upgrade);
const many = (w: U2050World, template: string, n: number, owner = 1): SimObject[] => Array.from({ length: n }, (_, i) => w.make(template, owner, 100 + 30 * (i % 20), 100 + 60 * Math.floor(i / 20) + 30 * owner));
const kill = (w: U2050World, o: SimObject): void => w.world.kill(o.id, { damage: { deathType: 'normal' } as never, killer: null } as never);
const press = (o: SimObject): boolean => (o.components.find((c) => c.type === 'exchange') as unknown as { initiate(a: string, t: unknown): boolean }).initiate(LEASE, { kind: 'none' });

describe('upkeep.small and upkeep.large: the ledger sums the raw draws by size class and rounds once', () => {
  it('under upkeep.small 0.5 ten Rippers draw 5 (not 10, and not 0 or 10 by rounding each) and two Stalkers draw 2', () => {
    const w = scene();
    own(w, U('Swarm'));
    many(w, 'u2050.Ripper', 10);
    expect(me(w).energyConsumption).toBe(5);
    many(w, 'u2050.Stalker', 2);
    expect(me(w).energyConsumption).toBe(7); // 10 raw + 4 raw = 14 raw, all small, half of it
    expect(me(w).nullGrid).toMatchObject({ rawSmall: 14, rawLarge: 0, rawOther: 0, appliedDraw: 7 });
  });

  it('under upkeep.large 0.67 a Writ draws 4 (6 x 0.67 = 4.02), and a Stalker beside it is unchanged', () => {
    const w = scene();
    own(w, U('Colossus'));
    w.make('u2050.Writ', 1, 100, 100);
    expect(me(w).energyConsumption).toBe(4);
    w.make('u2050.Stalker', 1, 200, 100);
    expect(me(w).energyConsumption).toBe(6);
    expect(me(w).nullGrid).toMatchObject({ rawSmall: 2, rawLarge: 6, appliedDraw: 6 });
  });

  it('a structure\'s draw is not scaled (a Fabricator draws 1 under upkeep 0.5)', () => {
    const w = scene();
    own(w, U('Half'));
    w.make('u2050.Fabricator', 1, 100, 100);
    expect(me(w).energyConsumption).toBe(1);
    expect(me(w).nullGrid).toMatchObject({ rawSmall: 0, rawLarge: 0, rawOther: 0 });
  });

  it('a player who starts with the upgrade has the ledger from the first object', () => {
    const w = scene({ start: [U('Swarm')] });
    expect(me(w).nullGrid).toEqual({ rawSmall: 0, rawLarge: 0, rawOther: 0, rawPlant: 0, appliedDraw: 0, appliedOutput: 0 });
    many(w, 'u2050.Ripper', 10);
    expect(me(w).energyConsumption).toBe(5);
  });
});

describe('a card bought mid-match changes the draws already counted', () => {
  it('Zero Draw lowers the demand 20 to 15 at once, with one power event and one tier change (3 to 2)', () => {
    const w = scene();
    w.make('u2050.Core', 1, 100, 50);
    w.make('u2050.Reactor', 1, 150, 50); // supply 10
    many(w, 'u2050.Stalker', 10); // demand 20: a deficit of 10, tier 3
    expect([me(w).energyConsumption, me(w).energyProduction, me(w).brownoutTier]).toEqual([20, 10, 3]);
    expect(me(w).nullGrid).toBeUndefined(); // nothing names a factor yet: today's path
    w.run(1); // the events of the setup are out
    const mark = w.events.length;
    own(w, U('ZeroDraw'));
    expect([me(w).energyConsumption, me(w).brownoutTier]).toEqual([15, 2]); // 20 x 0.75, a deficit of 5
    w.run(1);
    const after = w.events.slice(mark);
    expect(after.filter((e) => e.type === 'powerChanged' && e.player === 1)).toHaveLength(1);
    expect(after.filter((e) => e.type === 'brownoutTierChanged' && e.player === 1)).toEqual([expect.objectContaining({ tier: 2, previous: 3 })]);
  });

  it('a unit that joins and dies afterwards leaves the demand where it was (rounded once, never drifting)', () => {
    const w = scene();
    own(w, U('ZeroDraw'));
    const a = many(w, 'u2050.Stalker', 3); // raw 6 x 0.75 = 4.5, rounds to 5
    expect(me(w).energyConsumption).toBe(5);
    const extra = w.make('u2050.Mite', 1, 400, 100); // raw 7 x 0.75 = 5.25, 5: unchanged
    expect(me(w).energyConsumption).toBe(5);
    kill(w, extra);
    kill(w, a[0]!);
    expect([me(w).energyConsumption, me(w).nullGrid!.rawSmall]).toEqual([3, 4]); // raw 4 x 0.75 = 3
    kill(w, a[1]!);
    kill(w, a[2]!);
    expect([me(w).energyConsumption, me(w).nullGrid!.rawSmall, me(w).nullGrid!.appliedDraw]).toEqual([0, 0, 0]);
  });

  it('factors from two upgrades multiply: Zero Draw 0.75 and upkeep.small 0.5 on four Stalkers (8 raw) draw 3', () => {
    const w = scene();
    many(w, 'u2050.Stalker', 4);
    own(w, U('ZeroDraw'));
    own(w, U('Swarm'));
    expect(me(w).energyConsumption).toBe(3);
  });
});

describe('Lean Draw on top of the scaled draw', () => {
  it('under upkeep 0.5, a Fabricator (1) and three Stalkers (6 raw, 3 scaled): demand 4, Lean Draw halves the units\' 3 to 2 (floor 3/2 = 1 off), and the end puts 4 back', () => {
    const w = scene();
    w.make('u2050.Core', 1, 100, 50);
    w.make('u2050.Fabricator', 1, 100, 300);
    many(w, 'u2050.Stalker', 3);
    own(w, U('Half'));
    expect(me(w).energyConsumption).toBe(4);
    const eco = w.world.services.economy;
    expect(eco.startPowerCard(1, 'leanDraw', 10, 0)).toBe(true);
    expect(me(w).powerCards).toMatchObject({ rawConsumption: 4, unitDraw: 3 });
    expect(me(w).energyConsumption).toBe(3);
    w.run(300);
    expect(me(w).energyConsumption).toBe(4);
    expect(me(w).powerCards).toBeUndefined();
  });

  it('a factor bought while Lean Draw runs keeps the halving on the scaled draw', () => {
    const w = scene();
    w.make('u2050.Fabricator', 1, 100, 300);
    many(w, 'u2050.Stalker', 4); // raw units 8
    expect(w.world.services.economy.startPowerCard(1, 'leanDraw', 10, 0)).toBe(true);
    expect(me(w).energyConsumption).toBe(5); // 9 raw, 8 of it units: 4 off
    own(w, U('Half')); // units 4, demand 5 raw-with-cards: 4 + 1
    expect(me(w).powerCards).toMatchObject({ rawConsumption: 5, unitDraw: 4 });
    expect(me(w).energyConsumption).toBe(3); // 5 - floor(4/2)
  });
});

describe('power.output: the plant ledger', () => {
  it('three Reactors\' 18 become 22 (21.6 rounded); the Core\'s 4 joins the same sum (22 raw to 26)', () => {
    const w = scene();
    own(w, U('Deep'));
    many(w, 'u2050.Reactor', 3);
    expect(me(w).energyProduction).toBe(22);
    w.make('u2050.Core', 1, 100, 50);
    expect(me(w).energyProduction).toBe(26); // 22 x 1.2 = 26.4
    expect(me(w).nullGrid).toMatchObject({ rawPlant: 22, appliedOutput: 26 });
  });

  it('leasing a Reactor takes its scaled share (22 to 14, the 12 left x 1.2 = 14.4), and ending the lease puts it back', () => {
    const w = scene();
    w.world.players[1]!.upgrades.add(GRID_LEASE);
    own(w, U('Deep'));
    const rs = many(w, 'u2050.Reactor', 3);
    expect(me(w).energyProduction).toBe(22);
    expect(press(rs[0]!)).toBe(true);
    expect(me(w).energyProduction).toBe(14);
    expect(me(w).nullGrid).toMatchObject({ rawPlant: 12, appliedOutput: 14 });
    expect(press(rs[0]!)).toBe(true);
    expect(me(w).energyProduction).toBe(22);
  });

  it('a leased Reactor that dies leaves exactly what the others make, and a Reactor that dies unleased takes its raw 6', () => {
    const w = scene();
    w.world.players[1]!.upgrades.add(GRID_LEASE);
    own(w, U('Deep'));
    const rs = many(w, 'u2050.Reactor', 3);
    press(rs[0]!);
    kill(w, rs[0]!);
    expect([me(w).energyProduction, me(w).nullGrid!.rawPlant]).toEqual([14, 12]);
    kill(w, rs[1]!);
    expect([me(w).energyProduction, me(w).nullGrid!.rawPlant]).toEqual([7, 6]); // 6 x 1.2 = 7.2
    kill(w, rs[2]!);
    expect([me(w).energyProduction, me(w).nullGrid!.rawPlant]).toEqual([0, 0]);
  });

  it('the factor bought after a Reactor is already leased starts the ledger from the raw: 3 Reactors, one leased (12 on the grid) becomes 14', () => {
    const w = scene();
    w.world.players[1]!.upgrades.add(GRID_LEASE);
    const rs = many(w, 'u2050.Reactor', 3);
    press(rs[0]!);
    expect(me(w).energyProduction).toBe(12);
    own(w, U('Deep'));
    expect(me(w).nullGrid).toMatchObject({ rawPlant: 12, appliedOutput: 14 });
    expect(me(w).energyProduction).toBe(14);
    press(rs[0]!);
    expect(me(w).energyProduction).toBe(22);
  });

  it('Overclock still doubles the whole supply: 22 becomes 44 and comes back to 22', () => {
    const w = scene();
    own(w, U('Deep'));
    many(w, 'u2050.Reactor', 3);
    expect(w.world.services.economy.startPowerCard(1, 'overclock', 10, 5)).toBe(true);
    expect(me(w).energyProduction).toBe(44);
    w.run(301);
    expect(me(w).energyProduction).toBe(0); // its offline time
    w.run(150);
    expect(me(w).energyProduction).toBe(22);
  });
});

describe('the ledger stays equal to what it put into the demand', () => {
  it('a capture by a player with no factors returns the demand exactly, and the capture back restores it', () => {
    const w = scene();
    own(w, U('Half'));
    const ripper = many(w, 'u2050.Ripper', 3);
    const stalker = w.make('u2050.Stalker', 1, 400, 100);
    expect(me(w).energyConsumption).toBe(3); // 5 raw x 0.5 = 2.5, rounds to 3
    w.world.changeOwner(stalker, 2, 'capture');
    expect([me(w).energyConsumption, me(w).nullGrid!.rawSmall, me(w, 2).energyConsumption]).toEqual([2, 3, 2]); // 3 raw x 0.5 = 1.5, 2; the captor pays the raw 2
    w.world.changeOwner(stalker, 1, 'capture');
    expect([me(w).energyConsumption, me(w, 2).energyConsumption]).toEqual([3, 0]);
    kill(w, ripper[0]!);
    expect(me(w).energyConsumption).toBe(2); // 4 raw
  });

  it('a Herald-style supply and a Tap-style flat draw (unit false) go through the plain path beside the ledger', () => {
    const w = scene();
    own(w, U('Half'));
    const eco = w.world.services.economy;
    many(w, 'u2050.Stalker', 2); // 4 raw, 2 scaled
    eco.upkeep(1, 3, true); // a flat surcharge: not a unit's, not scaled
    eco.upkeep(1, -3, true); // a supply
    expect([me(w).energyConsumption, me(w).energyProduction]).toEqual([5, 3]);
    eco.upkeep(1, 3, false);
    eco.upkeep(1, -3, false);
    expect([me(w).energyConsumption, me(w).energyProduction]).toEqual([2, 0]);
  });

  it('a player with no upgrade naming a ledger factor has no ledger and the plain totals', () => {
    const w = scene();
    own(w, U('Unrelated'));
    many(w, 'u2050.Stalker', 3);
    many(w, 'u2050.Reactor', 3);
    expect(me(w).nullGrid).toBeUndefined();
    expect([me(w).energyConsumption, me(w).energyProduction]).toEqual([6, 18]);
    expect(me(w, 2).nullGrid).toBeUndefined();
  });
});

describe('save and reload', () => {
  it('a checkpoint taken mid-match, with Lean Draw running and a Reactor leased, restores the ledger and the hash, and both worlds then stay equal', () => {
    const build = (): U2050World => {
      const w = scene();
      w.world.players[1]!.upgrades.add(GRID_LEASE);
      return w;
    };
    const a = build();
    own(a, U('Half'));
    own(a, U('Deep'));
    const rs = many(a, 'u2050.Reactor', 3);
    const ss = many(a, 'u2050.Stalker', 5);
    press(rs[0]!);
    expect(a.world.services.economy.startPowerCard(1, 'leanDraw', 30, 0)).toBe(true);
    a.run(20);
    const saved = JSON.parse(JSON.stringify(a.world.checkpoint())) as ReturnType<typeof a.world.checkpoint>;
    const b = build();
    b.world.restore(saved as never);
    expect(b.world.players[1]!.nullGrid).toEqual(a.world.players[1]!.nullGrid);
    expect(b.world.hash()).toBe(a.world.hash());
    // the same events after the load: a death, a lease ending and the card's end
    for (const w of [a, b]) {
      const objs = w.world.objects();
      const stalker = [...objs].find((o) => o.owner === 1 && o.template.id === 'u2050.Stalker')!;
      kill(w, stalker);
      w.run(5);
    }
    expect(b.world.hash()).toBe(a.world.hash());
    expect([me(b).energyConsumption, me(b).energyProduction]).toEqual([me(a).energyConsumption, me(a).energyProduction]);
    expect(ss.length).toBe(5);
  });
});
