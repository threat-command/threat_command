// Rank and skill points (WP-A; plan 3.8, 6.1; docs/components/rank.md): points per kill from the victim's skill value at its
// veterancy level, the rank thresholds 0 / 800 / 1500 / 2500 / 5000 of the fixture (typed from the plan), the cap at the last rank,
// and the sciences and purchase points a rank grants. Expected numbers are typed by hand.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { aWorld } from '../fixtures/baseA';
import type { AWorld } from '../fixtures/baseA';

const at = (a: AWorld, template: string, owner: number, x = 300): SimObject => a.world.create(template, owner, { x, y: 300, z: 0 }, 0);
const player = (a: AWorld, p = 1) => a.world.players[p]!;

/** `killer` (player 1) deals a fatal hit to `victim` through the victim's body, the path `scoreTheKill` sits on. */
function kill(a: AWorld, killer: SimObject, victim: SimObject): void {
  victim.slots.body!.attemptDamage({ source: killer.id, sourcePlayer: killer.owner, damageType: 'unresistable', deathType: 'normal', amount: 1e6, weapon: null });
}

describe('skill points from kills', () => {
  it('an enemy kill gives the victim\'s experience value when the template names no skill value', () => {
    const a = aWorld();
    const killer = at(a, 'fx.Tank', 1);
    kill(a, killer, at(a, 'fx.Tank', 2, 500)); // regular Tank: experience value 20
    expect(player(a).skillPoints).toBe(20);
  });

  it('the value follows the victim\'s veterancy level (elite: 40)', () => {
    const a = aWorld();
    const killer = at(a, 'fx.Tank', 1);
    const victim = at(a, 'fx.Tank', 2, 500);
    victim.slots.experience!.setLevel('elite');
    kill(a, killer, victim);
    expect(player(a).skillPoints).toBe(40);
  });

  it('an explicit skill point value wins over the experience value, per level', () => {
    const a = aWorld();
    const killer = at(a, 'fx.Tank', 1);
    kill(a, killer, at(a, 'fx.Worth', 2, 500)); // regular: 7, not 20
    expect(player(a).skillPoints).toBe(7);
    const heroic = at(a, 'fx.Worth', 2, 600);
    heroic.slots.experience!.setLevel('heroic');
    kill(a, killer, heroic);
    expect(player(a).skillPoints).toBe(7 + 10);
  });

  it('nothing for killing your own, a neutral object, or something still under construction', () => {
    const a = aWorld();
    const killer = at(a, 'fx.Tank', 1);
    kill(a, killer, at(a, 'fx.Tank', 1, 500));
    kill(a, killer, at(a, 'fx.Tank', 0, 600));
    const site = a.world.create('fx.Barracks', 2, { x: 700, y: 300, z: 0 }, 0, { underConstruction: true });
    kill(a, killer, site);
    expect(player(a).skillPoints).toBe(0);
  });

  it('the points go to the killer\'s player only, and the modifier scales them with a ceiling', () => {
    const a = aWorld();
    player(a).skillPointsModifier = 1.5;
    const killer = at(a, 'fx.Tank', 1);
    kill(a, killer, at(a, 'fx.Tank', 2, 500)); // 20 * 1.5 = 30
    kill(a, killer, at(a, 'fx.Worth', 2, 600)); // 7 * 1.5 = 10.5 -> 11
    expect(player(a).skillPoints).toBe(41);
    expect(player(a, 2).skillPoints).toBe(0);
  });
});

describe('ranks', () => {
  it('a player starts at rank 1 with its science and one purchase point', () => {
    const a = aWorld();
    expect([player(a).rankLevel, player(a).sciencePurchasePoints]).toEqual([1, 1]);
    expect(player(a).sciences.has('fx.SCIENCE_Rank1')).toBe(true);
  });

  it('crossing 800 points makes rank 2: its science, a purchase point and one rankChanged event', () => {
    const a = aWorld();
    a.world.services.economy.addSkillPoints(1, 799);
    expect(player(a).rankLevel).toBe(1);
    a.world.services.economy.addSkillPoints(1, 1);
    expect(player(a).rankLevel).toBe(2);
    expect(player(a).sciencePurchasePoints).toBe(2);
    expect(player(a).sciences.has('fx.SCIENCE_Rank2')).toBe(true);
    a.step(1);
    expect(a.ofType('rankChanged').map((e) => e.level)).toEqual([2]);
    expect(a.ofType('scienceGranted').map((e) => e.science)).toEqual(['fx.SCIENCE_Rank2']);
  });

  it('one large gain passes several ranks in order; rank 5 grants 3 purchase points', () => {
    const a = aWorld();
    a.world.services.economy.addSkillPoints(1, 5000);
    a.step(1);
    expect(a.ofType('rankChanged').map((e) => e.level)).toEqual([2, 3, 4, 5]);
    expect(player(a).sciencePurchasePoints).toBe(1 + 1 + 1 + 1 + 3);
    expect([1, 2, 3, 4, 5].every((n) => player(a).sciences.has(`fx.SCIENCE_Rank${n}`))).toBe(true);
  });

  it('points are capped at the lowest point of the last rank', () => {
    const a = aWorld();
    a.world.services.economy.addSkillPoints(1, 99999);
    expect(player(a).skillPoints).toBe(5000);
    expect(player(a).rankLevel).toBe(5);
  });

  it('debug.addSkillPoints is the same path', () => {
    const a = aWorld();
    a.world.enqueue({ type: 'debug.addSkillPoints', player: 1, to: 1, amount: 1500 });
    a.step(1);
    expect(player(a).rankLevel).toBe(3);
  });

  it('a rank earned by kills is part of the state hash', () => {
    const a = aWorld();
    const b = aWorld();
    at(a, 'fx.Tank', 1);
    at(b, 'fx.Tank', 1);
    expect(a.world.hash()).toBe(b.world.hash());
    a.world.services.economy.addSkillPoints(1, 800);
    expect(a.world.hash()).not.toBe(b.world.hash());
  });
});
