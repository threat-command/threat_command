// FI-7 F0: the choose-one promotion cards on the committed 2050 rules (docs/plans/2050-fi7-powers.md section 4, F0). A card is a science with an `excludes` row naming its rival; the sim's verdict
// `canPurchaseScience` (shared by the command handler, the panel and the AI) refuses the rival `excluded` once one card of the pair is held. The importer never writes `excludes`, so Zero Hour
// is unchanged. Scenario proof (a checkpoint and restore, and the rules copy without `excludes`): tools/content/tests/fi7-cards.scenario.test.ts.
import { describe, expect, it } from 'vitest';
import { canPurchaseScience } from '../../src/player/science';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const ARGENT = 1;
const S = (n: string): string => `u2050.Science_${n}`;
/** A card of the Standard ladder (the faction's own sets): its wrapper science. */
const C = (n: string): string => S(`Card_Standard_${n}`);

/** Player 1 (Argent) with enough skill points for ranks 2 and 3 (400, short of rank 4's 700) (one purchase point each), after the rank-ups have been processed. */
function atRank3(edit?: (files: RulesFiles) => void) {
  const w = u2050World(1, edit);
  w.world.enqueue({ type: 'debug.addSkillPoints', player: ARGENT, to: ARGENT, amount: 400 });
  w.run(5);
  return w;
}
const buy = (w: ReturnType<typeof u2050World>, science: string): void => { w.world.enqueue({ type: 'purchaseScience', player: ARGENT, science }); w.run(2); };
const points = (w: ReturnType<typeof u2050World>): number => w.world.players[ARGENT]!.sciencePurchasePoints;

describe('the choose-one cards (excludes) on the real 2050 rules', () => {
  it('at rank 1 no card can be bought: the player has no purchase point and has not reached the card\'s rank', () => {
    const w = u2050World(1);
    expect(points(w)).toBe(0);
    for (const card of ['R2_RelayDrop', 'R2_Blind', 'R3_Hardline', 'R3_Recall']) expect(canPurchaseScience(w.world, ARGENT, C(card)), card).toBe('prerequisites'); // the rank is a prerequisite and is checked first
  });

  it('level 1: Relay Drop is bought, and Blind is then refused excluded even with a point left in hand', () => {
    const w = atRank3();
    expect(points(w)).toBe(2);
    expect(canPurchaseScience(w.world, ARGENT, C('R2_RelayDrop'))).toBeNull();
    expect(canPurchaseScience(w.world, ARGENT, C('R2_Blind'))).toBeNull(); // either card may be taken first
    buy(w, C('R2_RelayDrop'));
    expect(w.world.players[ARGENT]!.sciences.has(C('R2_RelayDrop'))).toBe(true);
    expect(points(w)).toBe(1);
    expect(canPurchaseScience(w.world, ARGENT, C('R2_Blind')), 'card B refused').toBe('excluded');
    buy(w, C('R2_Blind'));
    expect(w.world.players[ARGENT]!.sciences.has(C('R2_Blind'))).toBe(false);
    expect(points(w), 'the refused purchase spent nothing').toBe(1);
  });

  it('level 2 works the same way, independently of level 1: Hardline taken, Recall refused excluded', () => {
    const w = atRank3();
    buy(w, C('R3_Hardline'));
    expect(canPurchaseScience(w.world, ARGENT, C('R3_Recall'))).toBe('excluded');
    // the level 1 pair is untouched by the level 2 choice
    expect(canPurchaseScience(w.world, ARGENT, C('R2_RelayDrop'))).toBeNull();
    expect(canPurchaseScience(w.world, ARGENT, C('R2_Blind'))).toBeNull();
  });

  it('a held card is alreadyOwned, not excluded, and a card in another faction\'s pair is not affected', () => {
    const w = atRank3();
    buy(w, C('R2_RelayDrop'));
    expect(canPurchaseScience(w.world, ARGENT, C('R2_RelayDrop'))).toBe('alreadyOwned');
    // Kiln's pair is on no ladder of Argent's: an Argent player is refused it as not buildable (Argent has generals since generals S4, so a card of another faction is on none of its sets), not on the Argent choice
    expect(canPurchaseScience(w.world, ARGENT, S('CoolantBurst'))).toBe('notBuildable');
  });

  it('the check could fail: on a copy of the rules with every `excludes` stripped, Blind is not refused and the second card is bought', () => {
    const strip = (files: RulesFiles): void => { for (const s of files['sciences']!.entries as { excludes?: string[] }[]) delete s.excludes; };
    const w = atRank3(strip);
    buy(w, C('R2_RelayDrop'));
    expect(canPurchaseScience(w.world, ARGENT, C('R2_Blind'))).toBeNull();
    buy(w, C('R2_Blind'));
    expect(w.world.players[ARGENT]!.sciences.has(C('R2_Blind'))).toBe(true);
  });

  it('every card of the committed rules lists exactly its rivals (two in a set of three, one in a pair), and each of them lists it back (the validator\'s rule, read from the files)', () => {
    const sciences = loadU2050Files()['sciences']!.entries as { id: string; excludes?: string[] }[];
    const by = new Map(sciences.map((s) => [s.id, s] as const));
    const cards = sciences.filter((s) => (s.excludes ?? []).length > 0);
    expect(cards.length).toBe(192); // merge of the Kiln track (100) and the Fray track (102): Argent's, Kiln's and Fray's four ladders each (144) and the Null Directive's pair (2). Kiln track: Argent's four ladders and (K13) Kiln's four (Standard and three generals each), ranks 2 to 5, three cards each (96), and the pairs of the other factions: Fray's one (2), the Null Directive's one (2)
    for (const c of cards) {
      expect(c.excludes!.length, c.id).toBe(c.id.startsWith('u2050.Science_Card_') ? 2 : 1); // Argent's and the Null Directive's cards sit in sets of three, the others' in pairs
      for (const r of c.excludes!) expect(by.get(r)?.excludes, `${c.id} rival ${r}`).toContain(c.id);
    }
  });
});
