// 2050 generals, slice L1 (docs/plans/2050-generals-build.md section 4): the five-rank ladder on the committed 2050 rules. Argent, Kiln (K12), Fray (F7) and the Null Directive (N9) state it (ranks 2 to 5 each grant a
// purchase point); the ruleset's own three ranks (slice L6: tests/u2050/rankTables.test.ts) are what no shipped faction plays any more.
import { describe, expect, it } from 'vitest';
import type { PlayerIndex, SimObject } from '../../src';
import { canPurchaseScience } from '../../src/player/science';
import { playerPanel } from '../../src/ui/panel';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
/** K13: Kiln's four power cards are bought as the Standard ladder's card sciences. */
const KILN_CARD: Record<string, string> = { CoolantBurst: 'Card_Standard_R2_CoolantBurst', SmokeLine: 'Card_Standard_R2_SmokeLine', Stoke: 'Card_Standard_R3_Stoke', Conscription: 'Card_Standard_R3_Conscription' };
const S = (n: string): string => `u2050.Science_${KILN_CARD[n] ?? n}`;
const KILN_CARDS = ['CoolantBurst', 'SmokeLine', 'Stoke', 'Conscription'];

/** Skill points Argent needs for ranks 2 to 5 (`assignments.json` Argent `ranks`). */
const RANK_AT = [80, 260, 580, 1200]; // the thresholds since e5add72a6 (were 120 / 350 / 700 / 1200): the ranks come at about 3, 7, 12 and 18 minutes

const skill = (w: U2050World, player: PlayerIndex, amount: number): void => { w.world.enqueue({ type: 'debug.addSkillPoints', player, to: player, amount }); w.run(2); };
const buy = (w: U2050World, player: PlayerIndex, card: string): void => { w.world.enqueue({ type: 'purchaseScience', player, science: S(card) }); w.run(2); };
const me = (w: U2050World, player: PlayerIndex) => w.world.players[player]!;

describe('the five-rank ladder on the real 2050 rules', () => {
  it('Argent has five ranks of 0 / 80 / 260 / 580 / 1200 skill points, a purchase point at each rank from the second; the ruleset\'s own table is the three ranks Kiln and Fray play', () => {
    const w = u2050World(1);
    expect(w.world.content.factions.get('u2050.FactionArgent')!.ranks!.map((r) => [r.level, r.skillPointsNeeded, r.sciencePurchasePointsGranted])).toEqual([[1, 0, 0], [2, 80, 1], [3, 260, 1], [4, 580, 1], [5, 1200, 1]]);
    expect(w.world.gameData.ranks.map((r) => [r.level, r.skillPointsNeeded, r.sciencePurchasePointsGranted])).toEqual([[1, 0, 0], [2, 300, 1], [3, 900, 1]]);
    let seen = 0;
    for (const at of RANK_AT) {
      const before = me(w, ARGENT).rankLevel;
      skill(w, ARGENT, at - me(w, ARGENT).skillPoints - 1);
      expect(me(w, ARGENT).rankLevel, `one point short of ${at}`).toBe(before);
      skill(w, ARGENT, 1);
      expect(me(w, ARGENT).rankLevel, `at ${at}`).toBe(before + 1);
      expect(me(w, ARGENT).sciencePurchasePoints).toBe(++seen);
      expect(me(w, ARGENT).sciences.has(S(`Rank${before + 1}`))).toBe(true);
    }
    expect(me(w, ARGENT).rankLevel).toBe(5);
  });

  it('a player is refused a rank-3 card at rank 2, even with a point in hand, and gets it at rank 3', () => {
    const w = u2050World(1);
    skill(w, KILN, 80); // Kiln's own ranks (K12): 80 for rank 2, 260 for rank 3
    expect(me(w, KILN).rankLevel).toBe(2);
    expect(me(w, KILN).sciencePurchasePoints).toBe(1);
    expect(canPurchaseScience(w.world, KILN, S('Stoke'))).toBe('prerequisites');
    expect(canPurchaseScience(w.world, KILN, S('Conscription'))).toBe('prerequisites');
    buy(w, KILN, 'Stoke');
    expect(me(w, KILN).sciences.has(S('Stoke')), 'the refused card was not bought').toBe(false);
    expect(me(w, KILN).sciencePurchasePoints, 'the refusal spent nothing').toBe(1);
    skill(w, KILN, 180);
    expect(me(w, KILN).rankLevel).toBe(3);
    expect(canPurchaseScience(w.world, KILN, S('Stoke'))).toBeNull();
  });

  it('a Kiln player reaches rank 5 with four points (K12), the cards come in threes at ranks 2 and 3 (K13): a player holding Stoke is refused Conscription with `excluded`', () => {
    const w = u2050World(1);
    skill(w, KILN, 80);
    expect(me(w, KILN).sciencePurchasePoints).toBe(1);
    buy(w, KILN, 'CoolantBurst');
    expect(me(w, KILN).sciencePurchasePoints).toBe(0);
    skill(w, KILN, 100000);
    expect(me(w, KILN).rankLevel).toBe(5);
    expect(me(w, KILN).sciencePurchasePoints, 'a point for each of ranks 3 to 5').toBe(3);
    expect(canPurchaseScience(w.world, KILN, S('SmokeLine')), 'the rank-2 rival of the card held').toBe('excluded');
    buy(w, KILN, 'Stoke');
    expect(me(w, KILN).sciences.has(S('Stoke'))).toBe(true);
    expect(canPurchaseScience(w.world, KILN, S('Conscription'))).toBe('excluded');
    buy(w, KILN, 'Conscription');
    expect(me(w, KILN).sciences.has(S('Conscription')), 'the refused card was not bought').toBe(false);
    expect(KILN_CARDS.filter((card) => me(w, KILN).sciences.has(S(card)))).toEqual(['CoolantBurst', 'Stoke']);
  });

  it('Fray has five ranks of 0 / 80 / 500 / 1150 / 1900 (F14: about 3, 6, 8.5 and 12.5 minutes), ends at rank 5 with four points, and buys one card of each rank of its ladder: the rivals are refused `excluded` (F11, F12)', () => {
    const w = u2050World(1);
    expect(w.world.content.factions.get('u2050.FactionFray')!.ranks!.map((r) => [r.level, r.skillPointsNeeded, r.sciencePurchasePointsGranted])).toEqual([[1, 0, 0], [2, 80, 1], [3, 500, 1], [4, 1150, 1], [5, 1900, 1]]);
    skill(w, FRAY, 79);
    expect(me(w, FRAY).rankLevel).toBe(1);
    skill(w, FRAY, 5000);
    expect(me(w, FRAY).rankLevel).toBe(5);
    expect(me(w, FRAY).sciencePurchasePoints).toBe(4);
    const picks = ['Card_Standard_R2_GhostArmy', 'Card_Standard_R3_BoltOn', 'Card_Standard_R4_WeldedPlating', 'Card_Standard_R5_HairTrigger'];
    for (const card of picks) buy(w, FRAY, card);
    for (const card of picks) expect(me(w, FRAY).sciences.has(S(card)), card).toBe(true);
    expect(me(w, FRAY).sciencePurchasePoints).toBe(0);
    expect(canPurchaseScience(w.world, FRAY, S('Card_Standard_R2_ScrapRain'))).toBe('excluded');
    const buttons = playerPanel(w.world, FRAY).purchase.flatMap((set) => set.buttons);
    expect(buttons.length).toBe(12);
    expect(buttons.map((b) => b.reason).filter((r) => r === 'alreadyOwned')).toHaveLength(4);
    expect(buttons.map((b) => b.reason).filter((r) => r === 'excluded')).toHaveLength(8);
  });

  it('the Null Directive ends at rank 5 with four points, which buy one card of each rank of the Standard ladder; the other cards of those ranks are refused as `excluded`', () => {
    const w = u2050World(1, undefined, 300, undefined, [{ index: 1, faction: 'u2050.FactionNullDirective', color: 1, money: 1000 }]);
    skill(w, 1, 5000);
    expect(me(w, 1).rankLevel).toBe(5);
    expect(me(w, 1).sciencePurchasePoints).toBe(4);
    for (const card of ['Card_Standard_R2_LeanDraw', 'Card_Standard_R3_ReactorOverclock', 'Card_Standard_R4_DeepReactors', 'Card_Standard_R5_ZeroDraw']) buy(w, 1, card);
    expect(canPurchaseScience(w.world, 1, S('Card_Standard_R2_StalkerFirmware'))).toBe('excluded');
    expect(canPurchaseScience(w.world, 1, S('Card_Standard_R5_NullFieldCommand'))).toBe('excluded');
    expect(me(w, 1).sciencePurchasePoints).toBe(0);
  });

  it('every card that excludes another is symmetric: the 192 of Argent, Kiln, Fray and the Null Directive sit in sets of three (two rivals); no pair is left from main', () => {
    const sciences = loadU2050Files()['sciences']!.entries as { id: string; prerequisites: string[]; excludes?: string[] }[];
    const by = new Map(sciences.map((s) => [s.id, s] as const));
    const withRivals = sciences.filter((s) => (s.excludes ?? []).length > 0);
    const cards = withRivals.filter((c) => c.id.startsWith('u2050.Science_Card_'));
    for (const faction of ['Argent', 'Kiln', 'Fray', 'NullDirective']) expect(cards.filter((c) => c.prerequisites.includes(S(faction))), `${faction}: four ladders of 4 ranks and 3 cards`).toHaveLength(48);
    expect(cards, 'sixteen ladders of 4 ranks and 3 cards').toHaveLength(192);
    for (const c of cards) expect(c.excludes, c.id).toHaveLength(2);
    expect(withRivals.filter((c) => !cards.includes(c)).map((c) => c.id).sort()).toEqual([]);
    for (const c of withRivals) for (const r of c.excludes!) expect(by.get(r)?.excludes, `${c.id} rival ${r}`).toContain(c.id);
  });
});

describe('what a destroyed building pays toward rank', () => {
  /** A lethal hit from `killer` through the victim's body, the path a weapon's damage takes, so the kill is scored. */
  const hit = (killer: SimObject, victim: SimObject): void => victim.slots.body!.attemptDamage({ source: killer.id, sourcePlayer: killer.owner, damageType: 'armorPiercing', deathType: 'normal', amount: 1e7, weapon: null });

  /** Skill points `killer` (player 1) earns for destroying a Depot of player 2, killed by a real unit of its own. */
  function paidForDepot(): number {
    const w = u2050World(1);
    const killer = w.make('u2050.Sabre', ARGENT, 100, 100);
    const depot = w.make('u2050.Depot', KILN, 140, 100);
    const before = me(w, ARGENT).skillPoints;
    hit(killer, depot);
    w.run(1);
    return me(w, ARGENT).skillPoints - before;
  }

  it('a $1,700 Depot pays 34 skill points, as on main; a unit still pays what it did', () => {
    expect(paidForDepot()).toBe(34);
    const w = u2050World(1);
    const killer = w.make('u2050.Sabre', ARGENT, 100, 100);
    const victim = w.make('u2050.Sabre', KILN, 140, 100);
    hit(killer, victim);
    w.run(1);
    expect(me(w, ARGENT).skillPoints).toBe(42);
  });

  it('two Depots (68) are short of Argent\'s rank 2 (80); a third (102) reaches it', () => {
    const w = u2050World(1);
    const killer = w.make('u2050.Sabre', ARGENT, 100, 100);
    for (let i = 0; i < 3; i++) {
      hit(killer, w.make('u2050.Depot', KILN, 140 + i * 20, 100));
      w.run(1);
      expect([me(w, ARGENT).skillPoints, me(w, ARGENT).rankLevel], `after ${i + 1} Depots`).toEqual([34 * (i + 1), i < 2 ? 1 : 2]);
    }
  });
});
