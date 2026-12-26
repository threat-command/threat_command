// `power.cashBounty` (EA CashBountyPower.cpp:100-180, Player::doBountyForKill, Player.cpp:2432): a share of each enemy kill's cost goes to the killer's player. Literal vectors: fixture:glaA's
// three modules (Bounty 5 / 10 / 20 %, gated by SCIENCE_Bounty1..3); a Tank costs 800, a BarracksV 600, a FakeBarracksA 125.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { refreshCashBounty } from '../../src/power/modules/cashBounty';
import { glaAWorld } from '../fixtures/glaAWorld';
import type { GlaAWorld } from '../fixtures/glaAWorld';

const of = <T extends SimEvent['type']>(log: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

function setup(sciences: readonly string[] = [], opts: { cc?: boolean } = {}) {
  const g = glaAWorld({ money: 0 });
  const cc = opts.cc === false ? undefined : g.spawn('fxg.BountyCC', 1, 100, 100);
  for (const s of sciences) g.world.players[1]!.sciences.add(s);
  const hunter = g.spawn('fxg.Hunter', 1, 300, 300);
  g.step(1);
  return { g, cc, hunter };
}
/** The hunter kills a fresh victim of `template` (owner 2 unless given) with one hit. */
function kill(g: GlaAWorld, hunter: SimObject, template = 'fx.Tank', owner = 2, opts: { underConstruction?: boolean } = {}): SimObject {
  const v = opts.underConstruction === true ? g.world.create(template, owner, { x: 330, y: 300, z: 0 }, 0, { underConstruction: true }) : g.spawn(template, owner, 330, 300);
  g.world.damage(v.id, { source: hunter.id, sourcePlayer: hunter.owner, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
  g.step(1);
  return v;
}

describe('power.cashBounty: the share', () => {
  it('a player without a Cash Bounty science is paid nothing for a kill', () => {
    const { g, hunter } = setup();
    kill(g, hunter);
    expect(g.world.players[1]!.money).toBe(0);
    expect(of(g.log, 'cashBounty')).toHaveLength(0);
  });

  it('level 1 (SCIENCE_Bounty1): 5 % of the victim\'s cost - 40 for an 800 Tank; the event and the money reason name it', () => {
    const { g, hunter } = setup(['fxg.SCIENCE_Bounty1']);
    const v = kill(g, hunter);
    expect(g.world.players[1]!.money).toBe(40);
    expect(of(g.log, 'cashBounty')).toEqual([expect.objectContaining({ player: 1, killer: hunter.id, victim: v.id, amount: 40 })]);
    expect(of(g.log, 'moneyChanged').at(-1)).toMatchObject({ player: 1, delta: 40, reason: 'bounty' });
  });

  it('level 2 pays 10 % (80) and level 3 pays 20 % (160)', () => {
    const two = setup(['fxg.SCIENCE_Bounty2']);
    kill(two.g, two.hunter);
    expect(two.g.world.players[1]!.money).toBe(80);
    const three = setup(['fxg.SCIENCE_Bounty3']);
    kill(three.g, three.hunter);
    expect(three.g.world.players[1]!.money).toBe(160);
  });

  it('only the HIGHEST level applies: all three sciences pay 20 % (160), not 5 + 10 + 20 % (280) - mutation 10', () => {
    const { g, hunter } = setup(['fxg.SCIENCE_Bounty1', 'fxg.SCIENCE_Bounty2', 'fxg.SCIENCE_Bounty3']);
    kill(g, hunter);
    expect(g.world.players[1]!.money).toBe(160);
    expect(of(g.log, 'cashBounty')).toHaveLength(1);
  });

  it('a module whose science the player lacks does not count: level 3 module with only Bounty1 pays 5 %', () => {
    const { g, hunter } = setup(['fxg.SCIENCE_Bounty1']);
    kill(g, hunter);
    expect(g.world.players[1]!.money).toBe(40);
  });

  it('the product is a float32, as EA\'s: 5 % of 600 is 30, not 30.000000000000004 rounded up to 31', () => {
    const { g, hunter } = setup(['fxg.SCIENCE_Bounty1']);
    kill(g, hunter, 'fxg.BarracksV', 2);
    expect(of(g.log, 'cashBounty')[0]!.amount).toBe(30);
  });

  it('the amount is rounded UP (REAL_TO_INT_CEIL): 5 % of 125 is 6.25, paid as 7', () => {
    const { g, hunter } = setup(['fxg.SCIENCE_Bounty1']);
    kill(g, hunter, 'fxg.FakeBarracksA', 2);
    expect(of(g.log, 'cashBounty')[0]!.amount).toBe(7);
  });

  it('a structure under construction is worth nothing (Player.cpp:2437)', () => {
    const { g, hunter } = setup(['fxg.SCIENCE_Bounty3']);
    kill(g, hunter, 'fxg.BarracksV', 2, { underConstruction: true });
    expect(g.world.players[1]!.money).toBe(0);
  });

  it('only an enemy kill pays: your own unit, an ally\'s and a neutral\'s pay nothing', () => {
    const { g, hunter } = setup(['fxg.SCIENCE_Bounty3']);
    kill(g, hunter, 'fx.Tank', 1);
    kill(g, hunter, 'fx.Tank', 3);
    kill(g, hunter, 'fx.Tank', 0);
    expect(g.world.players[1]!.money).toBe(0);
    kill(g, hunter, 'fx.Tank', 2);
    expect(g.world.players[1]!.money).toBe(160);
  });

  it('a kill with no killer (the environment) pays nothing', () => {
    const { g } = setup(['fxg.SCIENCE_Bounty3']);
    const v = g.spawn('fx.Tank', 2, 330, 300);
    g.world.damage(v.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
    g.step(1);
    expect(g.world.players[1]!.money).toBe(0);
  });

  it('a player with no Cash Bounty module (the enemy) gets nothing for his kills, whatever the other side owns', () => {
    const { g } = setup(['fxg.SCIENCE_Bounty3']);
    g.world.players[2]!.sciences.add('fxg.SCIENCE_Bounty3');
    const t2 = g.spawn('fx.Tank', 2, 800, 800);
    const v = g.spawn('fx.Tank', 1, 830, 800);
    g.world.damage(v.id, { source: t2.id, sourcePlayer: 2, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
    g.step(1);
    expect(g.world.players[2]!.money).toBe(0);
    expect(of(g.log, 'cashBounty')).toHaveLength(0);
  });
});

describe('power.cashBounty: the player\'s share', () => {
  it('is kept on the player and survives the command centre: EA only ever raises it', () => {
    const { g, cc, hunter } = setup(['fxg.SCIENCE_Bounty2']);
    kill(g, hunter);
    expect(g.world.players[1]!.cashBountyPercent).toBeCloseTo(0.1, 6);
    g.world.damage(cc!.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
    g.step(3);
    kill(g, hunter);
    expect(of(g.log, 'cashBounty').map((e) => e.amount)).toEqual([80, 80]);
  });

  it('a science bought later raises the next kill\'s share only', () => {
    const { g, hunter } = setup(['fxg.SCIENCE_Bounty1']);
    kill(g, hunter);
    g.world.players[1]!.sciences.add('fxg.SCIENCE_Bounty3');
    kill(g, hunter);
    expect(of(g.log, 'cashBounty').map((e) => e.amount)).toEqual([40, 160]);
  });

  it('refreshCashBounty returns the share (0 without a module or a science) and never lowers it', () => {
    const { g } = setup(['fxg.SCIENCE_Bounty2']);
    expect(refreshCashBounty(g.world, 1)).toBeCloseTo(0.1, 6);
    g.world.players[1]!.sciences.delete('fxg.SCIENCE_Bounty2');
    expect(refreshCashBounty(g.world, 1)).toBeCloseTo(0.1, 6);
    expect(refreshCashBounty(g.world, 2)).toBe(0);
    expect(refreshCashBounty(g.world, 99)).toBe(0);
  });

  it('is hashed only once held: a world with no bounty hashes as it always did, and the share changes the hash', () => {
    const a = setup();
    const b = setup();
    expect(a.g.world.players[1]!.cashBountyPercent).toBeUndefined();
    expect(a.g.world.hash()).toBe(b.g.world.hash());
    a.g.world.players[1]!.sciences.add('fxg.SCIENCE_Bounty1');
    b.g.world.players[1]!.sciences.add('fxg.SCIENCE_Bounty1');
    refreshCashBounty(a.g.world, 1);
    expect(a.g.world.hash()).not.toBe(b.g.world.hash());
    refreshCashBounty(b.g.world, 1);
    expect(a.g.world.hash()).toBe(b.g.world.hash());
  });

  it('a captured command centre pays its new owner (the module follows the owner)', () => {
    const { g, cc } = setup([], { cc: true });
    g.world.players[2]!.sciences.add('fxg.SCIENCE_Bounty3');
    g.world.changeOwner(cc!, 2, 'capture');
    const mine = g.spawn('fx.Tank', 2, 600, 600);
    const v = g.spawn('fx.Tank', 1, 630, 600);
    g.world.damage(v.id, { source: mine.id, sourcePlayer: 2, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
    g.step(1);
    expect(of(g.log, 'cashBounty')).toHaveLength(1);
    expect(of(g.log, 'cashBounty')[0]).toMatchObject({ player: 2 });
  });
});
