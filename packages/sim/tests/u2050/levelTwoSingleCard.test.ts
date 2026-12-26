// Level 2 of the Fray (Bolt-on) and the Null Directive (Overclock) is one card each since 2026-11-25 (Pack Up and Reroute removed). A card with no rival must be bought and held like any
// other: the sim's verdict `canPurchaseScience` (shared by the command, the panel and the AI) and the `purchaseScience` command, on the committed 2050 rules.
import { describe, expect, it } from 'vitest';
import { canPurchaseScience } from '../../src/player/science';
import { u2050World } from '../fixtures/u2050';
import { ND, ndWorld } from '../fixtures/u2050Nd';

const FRAY = 3;
const S = (n: string): string => `u2050.Science_${n}`;

describe('level 2 with one card on the real 2050 rules', () => {
  // generals-fray F12: Fray's Bolt-on is now Standard's rank 3 card (it has two rivals); the test still proves a card is bought by the command and held.
  it('Fray at rank 3: the Bolt-on card is bought by the command and held', () => {
    const w = u2050World(1);
    w.world.enqueue({ type: 'debug.addSkillPoints', player: FRAY, to: FRAY, amount: 4000 });
    w.run(5);
    const CARD = S('Card_Standard_R3_BoltOn');
    expect(canPurchaseScience(w.world, FRAY, CARD)).toBeNull();
    w.world.enqueue({ type: 'purchaseScience', player: FRAY, science: CARD });
    w.run(2);
    expect(w.world.players[FRAY]!.sciences.has(S('BoltOn'))).toBe(true);
  });

  it('Null Directive at rank 3 (N9: five ranks, sets of three): Reactor Overclock is bought by the command and held, its two rivals are refused, and rank 2 stays open', () => {
    const w = ndWorld(1);
    w.run(5);
    const C = (n: string): string => `u2050.Science_Card_Standard_${n}`;
    expect(canPurchaseScience(w.world, ND, C('R3_ReactorOverclock'))).toBeNull();
    w.world.enqueue({ type: 'purchaseScience', player: ND, science: C('R3_ReactorOverclock') });
    w.run(2);
    expect(w.world.players[ND]!.sciences.has(C('R3_ReactorOverclock'))).toBe(true);
    expect(canPurchaseScience(w.world, ND, C('R3_HardenedChassis'))).toBe('excluded');
    expect(canPurchaseScience(w.world, ND, C('R2_LeanDraw'))).toBeNull();
  });
});
