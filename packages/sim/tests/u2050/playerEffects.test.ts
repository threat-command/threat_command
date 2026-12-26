// 2050 generals, slice S2 (docs/plans/2050-generals-build.md section 3 items 4 and 5, amendment 1): what a science grants (`grantsUpgrades`, `grantsSciences`) and what a player upgrade does to its owner
// (`playerEffects`: `cost` and `buildTime` by kinds or objects, and named `factors` read through `playerFactor`: here `mesh.reach` and `mesh.bonus`). Hand-built content on the committed 2050 rules;
// every expected number is written out. The jet reload reader (`air.rearm`) is in tests/jet/rearm.test.ts. Zero Hour never writes these fields, so its behaviour is the unchanged suites and hashes.
import { describe, expect, it } from 'vitest';
import type { PlayerEffectsDef, SimObject } from '../../src';
import { canMakeUnit } from '../../src/commands/availability';
import { weaponsOf } from '../../src/combat/slots';
import { canPurchaseScience } from '../../src/player/science';
import { playerFactor, playerFactorNamed } from '../../src/player/factors';
import { addCostChange } from '../../src/tech/costModifiers';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const S = (n: string): string => `u2050.Science_${n}`;
type Entry = Record<string, unknown> & { id: string };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];

const upgrade = (files: RulesFiles, id: string, playerEffects?: PlayerEffectsDef): void => {
  entries(files, 'upgrades').push({ id, label: id, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, ...(playerEffects !== undefined ? { playerEffects } : {}), unmapped: [] });
};

/** An Argent player (1) who owns the upgrades `owned`, in a world whose rules `edit` changed. */
function world(edit: (files: RulesFiles) => void, ...owned: string[]): U2050World {
  const w = u2050World(1, edit);
  for (const u of owned) w.world.services.economy.addPlayerUpgrade(ARGENT, u);
  return w;
}
const cost = (w: U2050World, template: string, player = ARGENT): number => w.world.services.economy.calcCostToBuild(player, w.world.content.template(template)!);
const frames = (w: U2050World, template: string, player = ARGENT): number => w.world.services.economy.calcTimeToBuild(player, w.world.content.template(template)!);

describe('grantsUpgrades and grantsSciences: a card science gives its content when it is added', () => {
  const GEN = 'test.Upgrade_General';
  const TRAIT = 'test.Upgrade_Trait';
  const CARD = 'u2050.Science_TestCard';

  /** A one-card ladder for one general: the wrapper card (rank 2, one point) grants the Relay Drop science (on no ladder at all) and a trait upgrade. `grants` false builds the same card without them. */
  function withCard(grants: boolean): (files: RulesFiles) => void {
    return (files) => {
      upgrade(files, GEN);
      upgrade(files, TRAIT);
      entries(files, 'sciences').push({
        id: CARD, label: 'Test card', prerequisites: [S('Argent'), S('Rank2')], purchaseCost: 1, grantable: true, excludes: [], unmapped: [],
        ...(grants ? { grantsUpgrades: [TRAIT], grantsSciences: [S('RelayDrop')] } : {}),
      });
      entries(files, 'commands').push({ id: 'u2050.Cmd_PromoteTestCard', action: 'purchaseScience', object: null, upgrade: null, specialPower: null, sciences: [CARD], weaponSlot: null, options: [], unmapped: [] });
      entries(files, 'commandSets').push({ id: 'u2050.Set_TestCard', slots: [{ slot: 1, command: 'u2050.Cmd_PromoteTestCard' }], unmapped: [] });
      const argent = entries(files, 'factions').find((f) => f.id === 'u2050.FactionArgent')!;
      argent['generals'] = [{ id: 'test', label: 'Test', upgrade: GEN, purchaseScienceSets: [{ rank: 2, commandSet: 'u2050.Set_TestCard' }] }];
    };
  }
  const scene = (grants: boolean) => {
    const w = world(withCard(grants), GEN);
    const hub = w.make('u2050.CommandHub', ARGENT, 300, 300);
    w.world.enqueue({ type: 'debug.addSkillPoints', player: ARGENT, to: ARGENT, amount: 4000 } as never);
    w.run(5);
    return { w, hub, p: w.world.players[ARGENT]! };
  };
  const buy = (w: U2050World, science: string): void => { w.world.enqueue({ type: 'purchaseScience', player: ARGENT, science } as never); w.run(2); };
  const pylons = (w: U2050World): number => w.world.objects().filter((o) => o.template.id === 'u2050.RelayPylon').length;
  const press = (s: ReturnType<typeof scene>): void => {
    s.w.world.enqueue({ type: 'specialPower', player: ARGENT, objects: [s.hub.id], power: 'u2050.Power_RelayDrop', pos: { x: 1500, y: 1500 } } as never);
    s.w.run(3);
  };

  it('buying the card gives its player upgrade and its science, and the granted science unlocks the power that requires it', () => {
    const s = scene(true);
    expect(s.p.upgrades.has(TRAIT)).toBe(false);
    expect(s.p.sciences.has(S('RelayDrop'))).toBe(false);
    press(s);
    expect(pylons(s.w), 'before the card the power is not there').toBe(0);
    const points = s.p.sciencePurchasePoints;
    buy(s.w, CARD);
    expect(s.p.sciences.has(CARD)).toBe(true);
    expect(s.p.upgrades.has(TRAIT)).toBe(true);
    expect(s.p.sciences.has(S('RelayDrop'))).toBe(true);
    expect(s.p.sciencePurchasePoints, 'one point for the card, none for what it grants').toBe(points - 1);
    press(s);
    expect(pylons(s.w), 'the Relay Drop power, whose requiredScience is the granted science, works').toBe(1);
  });

  it('the grant is direct: the granted science is on no ladder and could not be bought, and the card without the grant fields gives nothing', () => {
    const s = scene(true);
    expect(canPurchaseScience(s.w.world, ARGENT, S('RelayDrop'))).toBe('notBuildable');
    const bare = scene(false);
    buy(bare.w, CARD);
    expect(bare.p.sciences.has(CARD)).toBe(true);
    expect(bare.p.upgrades.has(TRAIT)).toBe(false);
    expect(bare.p.sciences.has(S('RelayDrop'))).toBe(false);
    press(bare);
    expect(pylons(bare.w)).toBe(0);
  });

  it('a science is granted once: adding it again does not give back an upgrade the player has since lost', () => {
    const s = scene(true);
    const economy = s.w.world.services.economy;
    economy.addScience(ARGENT, CARD);
    expect(s.p.upgrades.has(TRAIT)).toBe(true);
    economy.removePlayerUpgrade(ARGENT, TRAIT);
    economy.addScience(ARGENT, CARD);
    expect(s.p.upgrades.has(TRAIT)).toBe(false);
  });

  it('two sciences that grant each other terminate, each owned once', () => {
    const w = world((files) => {
      entries(files, 'sciences').push({ id: 'test.A', label: 'A', prerequisites: [], purchaseCost: 0, grantable: false, excludes: [], grantsSciences: ['test.B'], unmapped: [] });
      entries(files, 'sciences').push({ id: 'test.B', label: 'B', prerequisites: [], purchaseCost: 0, grantable: false, excludes: [], grantsSciences: ['test.A'], unmapped: [] });
    });
    w.world.services.economy.addScience(ARGENT, 'test.A');
    expect([...w.world.players[ARGENT]!.sciences].filter((x) => x.startsWith('test.')).sort()).toEqual(['test.A', 'test.B']);
  });
});

describe('playerEffects.cost and playerEffects.buildTime', () => {
  const COST = 'test.Upgrade_Cost';
  const TIME = 'test.Upgrade_Time';
  const edit = (files: RulesFiles): void => {
    upgrade(files, COST, { cost: [{ kinds: ['vehicle'], percent: 25 }, { objects: ['u2050.Depot'], percent: -50 }] });
    upgrade(files, TIME, { buildTime: [{ objects: ['u2050.Longbow'], percent: 50 }, { kinds: ['structure'], percent: -50 }] });
  };

  it('with no such upgrade nothing changes: the stock numbers of the 2050 pack', () => {
    const w = world(edit);
    expect([cost(w, 'u2050.Longbow'), cost(w, 'u2050.Kite'), cost(w, 'u2050.Depot')]).toEqual([1350, 550, 1700]);
    expect([frames(w, 'u2050.Longbow'), frames(w, 'u2050.Mason'), frames(w, 'u2050.Depot')]).toEqual([450, 240, 660]);
  });

  it('cost: the selected kinds and objects cost the percent more or less, the rest and the other player are untouched', () => {
    const w = world(edit, COST);
    expect(cost(w, 'u2050.Longbow')).toBe(1687); // 1350 * 1.25 = 1687.5, cut to a whole number as the stock cost is
    expect(cost(w, 'u2050.Kite')).toBe(687); // 550 * 1.25 = 687.5
    expect(cost(w, 'u2050.Depot'), 'selected by object: half').toBe(850);
    expect(cost(w, 'u2050.CommandHub'), 'a structure the entries do not select').toBe(2400);
    expect(cost(w, 'u2050.Longbow', 2), 'player 2 owns no such upgrade').toBe(1350);
  });

  it('cost: the refinery table still applies, and the two multiply', () => {
    const w = world(edit, COST);
    addCostChange(w.world, ARGENT, ['vehicle'], -0.1); // the Oil Refinery's ten percent off vehicles
    expect(cost(w, 'u2050.Longbow')).toBe(1518); // 1350 * 0.9 * 1.25 = 1518.75
    expect(cost(w, 'u2050.Depot'), 'the refinery row selects vehicles only').toBe(850);
    const stock = world(edit);
    addCostChange(stock.world, ARGENT, ['vehicle'], -0.1);
    expect(cost(stock, 'u2050.Longbow'), 'the table alone').toBe(1215);
  });

  it('cost: the price the purchase checks and withdraws is the modified one', () => {
    const w = world(edit, COST);
    w.make('u2050.OpsCenter', ARGENT, 200, 200);
    const foundry = w.make('u2050.Foundry', ARGENT, 400, 400);
    const longbow = w.world.content.template('u2050.Longbow')!;
    w.world.players[ARGENT]!.money = 1500; // enough for the stock 1350, not for 1687
    expect(canMakeUnit(w.world, foundry, longbow)).toBe('cannotAfford');
    w.world.players[ARGENT]!.money = 1700;
    expect(canMakeUnit(w.world, foundry, longbow)).toBeNull();
    w.world.enqueue({ type: 'train', player: ARGENT, objects: [foundry.id], template: 'u2050.Longbow', count: 1 } as never);
    w.run(2);
    expect(w.world.players[ARGENT]!.money).toBe(13); // 1700 - 1687
  });

  it('build time: selected objects take the percent more or less, by object or by kind, and the other player is untouched', () => {
    const w = world(edit, TIME);
    expect(frames(w, 'u2050.Longbow')).toBe(675); // 450 * 1.5
    expect(frames(w, 'u2050.Depot'), 'a structure, by kind: half').toBe(330);
    expect(frames(w, 'u2050.Mason'), 'selected by neither').toBe(240);
    expect(frames(w, 'u2050.Longbow', 2)).toBe(450);
    expect(cost(w, 'u2050.Longbow'), 'a build time entry leaves the cost alone').toBe(1350);
  });

  it('several upgrades combine by product', () => {
    const w = world(edit, COST, TIME);
    expect(cost(w, 'u2050.Longbow')).toBe(1687);
    expect(frames(w, 'u2050.Longbow')).toBe(675);
    expect(frames(w, 'u2050.Depot')).toBe(330);
    expect(cost(w, 'u2050.Depot')).toBe(850);
  });
});

describe('playerFactor: named per-player multipliers', () => {
  it('is 1 with no upgrade naming it, the factor with one, and the product of upgrades that name it', () => {
    const w = world((files) => {
      upgrade(files, 'test.F1', { factors: { 'test.speed': 1.25, 'test.other': 2 } });
      upgrade(files, 'test.F2', { factors: { 'test.speed': 2 } });
    });
    const f = (player: number): number => playerFactor(w.world, player, 'test.speed');
    expect(f(ARGENT)).toBe(1);
    w.world.services.economy.addPlayerUpgrade(ARGENT, 'test.F1');
    expect(f(ARGENT)).toBe(1.25);
    expect(playerFactor(w.world, ARGENT, 'test.unnamed')).toBe(1);
    w.world.services.economy.addPlayerUpgrade(ARGENT, 'test.F2');
    expect(f(ARGENT)).toBe(2.5);
    expect(f(2), 'another player').toBe(1);
  });
});

describe('playerFactorNamed: undefined when nothing names the factor, 0 when a 0 names it, a product otherwise', () => {
  const build = (): U2050World => world((files) => {
    upgrade(files, 'test.N1', { factors: { 'test.named': 0.5, 'test.zero': 0 } });
    upgrade(files, 'test.N2', { factors: { 'test.named': 1.5 } });
    upgrade(files, 'test.N3', { factors: { 'test.named': 4, 'test.zero': 3 } });
    upgrade(files, 'test.Plain'); // an owned upgrade with no playerEffects at all
  });
  const named = (w: U2050World, name: string, player = ARGENT): number | undefined => playerFactorNamed(w.world, player, name);

  it('is undefined with no owned upgrade that names it (no upgrade, an unrelated one, another player\'s)', () => {
    const w = build();
    expect(named(w, 'test.named')).toBeUndefined();
    w.world.services.economy.addPlayerUpgrade(ARGENT, 'test.Plain');
    expect(named(w, 'test.named')).toBeUndefined();
    w.world.services.economy.addPlayerUpgrade(ARGENT, 'test.N1');
    expect(named(w, 'test.unnamed')).toBeUndefined();
    expect(named(w, 'test.named', 2), 'another player').toBeUndefined();
  });

  it('is the factor when one upgrade names it, and 0 for a factor of 0 (playerFactor still reads 1)', () => {
    const w = build();
    w.world.services.economy.addPlayerUpgrade(ARGENT, 'test.N1');
    expect(named(w, 'test.named')).toBe(0.5);
    expect(named(w, 'test.zero')).toBe(0);
    expect(playerFactor(w.world, ARGENT, 'test.zero')).toBe(1);
  });

  it('is the product over the upgrades that name it, and a 0 anywhere makes it 0', () => {
    const w = build();
    for (const u of ['test.N1', 'test.N2', 'test.N3']) w.world.services.economy.addPlayerUpgrade(ARGENT, u);
    expect(named(w, 'test.named')).toBe(3); // 0.5 * 1.5 * 4
    expect(named(w, 'test.zero')).toBe(0); // 0 * 3
  });

  it('ignores a value that is not a finite number of at least 0 (a hand-built world)', () => {
    const w = world((files) => { upgrade(files, 'test.Bad', { factors: { a: -2, b: Number.NaN, c: Number.POSITIVE_INFINITY } }); }, 'test.Bad');
    for (const n of ['a', 'b', 'c']) expect(named(w, n), n).toBeUndefined();
  });
});

describe('PlayerState.unbrokenUntil and mobiliseUntil: in the hash only while present, and kept by a save', () => {
  const key = (p: 'unbrokenUntil' | 'mobiliseUntil'): number => (p === 'unbrokenUntil' ? 5000 : 6000);
  it('are absent (so the hash is the old one) until set; each moves the hash, the two differ, and deleting returns the first hash', () => {
    const w = world(() => {});
    const player = w.world.players[ARGENT]!;
    const base = w.world.hash();
    player.unbrokenUntil = key('unbrokenUntil');
    const withUnbroken = w.world.hash();
    expect(withUnbroken).not.toBe(base);
    delete player.unbrokenUntil;
    expect(w.world.hash()).toBe(base);
    player.mobiliseUntil = key('mobiliseUntil');
    const withMobilise = w.world.hash();
    expect(withMobilise).not.toBe(base);
    expect(withMobilise).not.toBe(withUnbroken);
    player.unbrokenUntil = key('unbrokenUntil');
    expect(w.world.hash()).not.toBe(withMobilise);
  });

  it('a checkpoint through JSON restores both timers and the hash', () => {
    const a = world(() => {});
    a.world.players[ARGENT]!.unbrokenUntil = 5000;
    a.world.players[ARGENT]!.mobiliseUntil = 6000;
    const saved = JSON.parse(JSON.stringify(a.world.checkpoint())) as ReturnType<typeof a.world.checkpoint>;
    const b = world(() => {});
    b.world.restore(saved as never);
    expect(b.world.players[ARGENT]!.unbrokenUntil).toBe(5000);
    expect(b.world.players[ARGENT]!.mobiliseUntil).toBe(6000);
    expect(b.world.hash()).toBe(a.world.hash());
  });
});

describe('PlayerState.printSurgeUntil, foreclosureUntil and nullGrid: in the hash only while present (tags 0x70 to 0x72), and kept by a save', () => {
  const grid = { rawSmall: 10, rawLarge: 6, rawOther: 4, rawPlant: 12, appliedDraw: 17, appliedOutput: 14 };
  it('each is absent until set; each moves the hash, all differ, and deleting returns the first hash', () => {
    const w = world(() => {});
    const player = w.world.players[ARGENT]!;
    const base = w.world.hash();
    player.printSurgeUntil = 5000;
    const surge = w.world.hash();
    delete player.printSurgeUntil;
    expect(w.world.hash()).toBe(base);
    player.foreclosureUntil = 5000;
    const foreclosure = w.world.hash();
    delete player.foreclosureUntil;
    expect(w.world.hash()).toBe(base);
    player.nullGrid = { ...grid };
    const ledger = w.world.hash();
    expect(new Set([base, surge, foreclosure, ledger]).size).toBe(4);
    player.nullGrid = { ...grid, appliedOutput: 15 };
    expect(w.world.hash()).not.toBe(ledger);
    delete player.nullGrid;
    expect(w.world.hash()).toBe(base);
  });

  it('a checkpoint through JSON restores all three and the hash', () => {
    const a = world(() => {});
    const p = a.world.players[ARGENT]!;
    p.printSurgeUntil = 5000; p.foreclosureUntil = 6000; p.nullGrid = { ...grid };
    const saved = JSON.parse(JSON.stringify(a.world.checkpoint())) as ReturnType<typeof a.world.checkpoint>;
    const b = world(() => {});
    b.world.restore(saved as never);
    expect(b.world.players[ARGENT]!.printSurgeUntil).toBe(5000);
    expect(b.world.players[ARGENT]!.foreclosureUntil).toBe(6000);
    expect(b.world.players[ARGENT]!.nullGrid).toEqual(grid);
    expect(b.world.hash()).toBe(a.world.hash());
  });

  it('a fresh world has none of the three', () => {
    const player = world(() => {}).world.players[ARGENT]!;
    expect([player.printSurgeUntil, player.foreclosureUntil, player.nullGrid]).toEqual([undefined, undefined, undefined]);
  });
});

describe('playerFactor ignores a factor that is not a finite number above 0', () => {
  it('0, a negative, NaN and Infinity count as 1 (a hand-built world; the validator refuses them), and a good factor beside them still applies', () => {
    const w = world((files) => {
      upgrade(files, 'test.Bad', { factors: { 'air.rearm': 0, 'mesh.reach': -2, 'mesh.bonus': Number.NaN, 'test.inf': Number.POSITIVE_INFINITY } });
      upgrade(files, 'test.Good', { factors: { 'air.rearm': 1.33 } });
    }, 'test.Bad');
    for (const name of ['air.rearm', 'mesh.reach', 'mesh.bonus', 'test.inf']) expect(playerFactor(w.world, ARGENT, name), name).toBe(1);
    w.world.services.economy.addPlayerUpgrade(ARGENT, 'test.Good');
    expect(playerFactor(w.world, ARGENT, 'air.rearm')).toBe(1.33);
  });
});

describe('mesh.reach and mesh.bonus: the Mesh reads the owner\'s factors', () => {
  const REACH = 'test.Upgrade_MeshReach';
  const BONUS = 'test.Upgrade_MeshBonus';
  const edit = (files: RulesFiles): void => {
    upgrade(files, REACH, { factors: { 'mesh.reach': 1.25 } });
    upgrade(files, BONUS, { factors: { 'mesh.bonus': 1.5 } });
  };
  const meshOn = (o: SimObject): boolean => (weaponsOf(o)?.bonusConditions() ?? []).includes('mesh');
  const range = (o: SimObject): number => weaponsOf(o)!.bonusFor('primary').range;

  it('a Longbow 300 from the Hub (the Mesh covers 250) is inside it once the owner has mesh.reach 1.25 (it covers 312.5), and one 320 away is not', () => {
    const stock = world(edit);
    stock.make('u2050.CommandHub', ARGENT, 600, 500);
    const out = stock.make('u2050.Longbow', ARGENT, 600, 800);
    stock.run(2);
    expect(meshOn(out)).toBe(false);
    const w = world(edit, REACH);
    w.make('u2050.CommandHub', ARGENT, 600, 500);
    const near = w.make('u2050.Longbow', ARGENT, 600, 800);
    const far = w.make('u2050.Longbow', ARGENT, 600, 820);
    w.run(2);
    expect(meshOn(near)).toBe(true);
    expect(meshOn(far)).toBe(false);
  });

  it('a Kite 450 from the Hub (a node joins within 400) joins once the owner has mesh.reach 1.25 (it joins within 500)', () => {
    for (const [owned, joined] of [[[], false], [[REACH], true]] as const) {
      const w = world(edit, ...owned);
      w.make('u2050.CommandHub', ARGENT, 600, 500);
      w.make('u2050.Kite', ARGENT, 1050, 500);
      const beside = w.make('u2050.Longbow', ARGENT, 1050, 620); // 120 from the Kite, 450+ from the Hub
      w.run(2);
      expect(meshOn(beside), owned.length === 0 ? 'stock' : 'mesh.reach').toBe(joined);
    }
  });

  it('the factor works for its owner only', () => {
    const w = world(edit, REACH);
    w.make('u2050.CommandHub', 2, 600, 500); // a Kiln player holds a Hub-shaped anchor; its nodes read player 2's factors, which are 1
    const theirs = w.make('u2050.Longbow', 2, 600, 800);
    w.run(2);
    expect(meshOn(theirs)).toBe(false);
  });

  it('mesh.bonus 1.5 makes the +25 percent range +37.5 percent, and only inside the Mesh', () => {
    const stock = world(edit);
    stock.make('u2050.CommandHub', ARGENT, 600, 500);
    const a = stock.make('u2050.Longbow', ARGENT, 600, 620);
    stock.run(2);
    expect(meshOn(a)).toBe(true);
    expect(range(a)).toBe(1.25);
    const w = world(edit, BONUS);
    w.make('u2050.CommandHub', ARGENT, 600, 500);
    const inside = w.make('u2050.Longbow', ARGENT, 600, 620);
    const outside = w.make('u2050.Longbow', ARGENT, 600, 1200);
    w.run(2);
    expect(range(inside)).toBe(1.375);
    expect(range(outside), 'no Mesh, no bonus to scale').toBe(1);
  });
});
