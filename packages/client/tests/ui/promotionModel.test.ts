// The general's promotion panel (Milestone 6b WP-D): rank bar, the three purchase sets by rank, the five cell phases, and the promotion toast.
import { describe, expect, it } from 'vitest';
import type { UiCameosV0, UiImagesV0, UiStringsV0 } from '@threat-command/packs';
import { CameoBook } from '../../src/ui/cameoBook';
import type { ButtonInfo } from '../../src/ui/controlBarModel';
import { buildPromotion, promotionToast, rankLabel, sciencePhase } from '../../src/ui/promotionModel';
import type { PanelState } from '../../src/ui/promotionModel';

const cameo = (id: string, image: string | null, label: string | null): UiCameosV0['cameos'][number] => ({ kind: 'commands', id, buttonImage: image, selectPortrait: null, upgradeCameos: [], textLabel: label, descriptLabel: null });
const book = new CameoBook({
  images: { schema: 'gen.ui-images/0', atlases: ['a'], images: [{ name: 'SStrike', atlas: 'a', rect: [0, 0, 60, 48], rotated: false }] } satisfies UiImagesV0,
  cameos: { schema: 'gen.ui-cameos/0', cameos: [cameo('c.Strike', 'SStrike', 'L:Strike'), cameo('c.Beam', null, 'L:Beam')] } satisfies UiCameosV0,
  strings: { schema: 'gen.strings/0', language: 'English', strings: [{ key: 'l:strike', value: '&Strike' }, { key: 'ini:ranklevel1', value: 'Private' }, { key: 'ini:ranklevel3', value: 'Lieutenant' }] } satisfies UiStringsV0,
});

const sci = (slot: number, command: string, id: string, state: ButtonInfo['state'], reason?: ButtonInfo['reason']): ButtonInfo => ({
  slot, command, action: 'purchaseScience', state, ...(reason === undefined ? {} : { reason }), object: null, upgrade: null, cost: null, timeSec: null, science: { id, cost: slot, prerequisites: [] },
});

const panel: PanelState = {
  purchase: [
    { rank: 1, commandSet: 's1', buttons: [sci(1, 'c.Strike', 'sci.Strike', 'active'), sci(2, 'c.Beam', 'sci.Beam', 'restricted', 'alreadyOwned')] },
    { rank: 3, commandSet: 's3', buttons: [sci(1, 'c.Up', 'sci.Up', 'restricted', 'prerequisites'), sci(2, 'c.Pts', 'sci.Pts', 'restricted', 'noPurchasePoints')] },
    { rank: 5, commandSet: 's5', buttons: [sci(1, 'c.Top', 'sci.Top', 'hidden', 'prerequisites')] },
  ],
  shortcuts: [],
  ranks: [{ level: 1, skillPointsNeeded: 0 }, { level: 2, skillPointsNeeded: 100 }, { level: 3, skillPointsNeeded: 300 }, { level: 4, skillPointsNeeded: 600 }],
};

describe('sciencePhase', () => {
  it('reads the sim verdict: active is available, alreadyOwned owned, noPurchasePoints noPoints, hidden rankLocked, any other restriction locked', () => {
    expect(sciencePhase({ state: 'active' })).toBe('available');
    expect(sciencePhase({ state: 'restricted', reason: 'alreadyOwned' })).toBe('owned');
    expect(sciencePhase({ state: 'restricted', reason: 'noPurchasePoints' })).toBe('noPoints');
    expect(sciencePhase({ state: 'hidden', reason: 'prerequisites' })).toBe('rankLocked');
    expect(sciencePhase({ state: 'restricted', reason: 'prerequisites' })).toBe('locked');
  });
});

describe('buildPromotion', () => {
  it('lays out the three sets by rank with five cells in total, each cell in the phase the sim said', () => {
    const v = buildPromotion(panel, { rank: 3, skillPoints: 450, sciencePurchasePoints: 2 }, book);
    expect(v.sets.map((s) => [s.rank, s.open, s.cells.length])).toEqual([[1, true, 2], [3, true, 2], [5, false, 1]]);
    expect(v.sets.flatMap((s) => s.cells.map((c) => c.phase))).toEqual(['available', 'owned', 'locked', 'noPoints', 'rankLocked']);
    expect(v.sets.flatMap((s) => s.cells.filter((c) => c.enabled).map((c) => c.science))).toEqual(['sci.Strike']); // only an available science is clickable
  });
  it('cells carry the real cameo and label of the command, the cost in points, and a fallback name when the install has no string', () => {
    const v = buildPromotion(panel, { rank: 1, skillPoints: 0, sciencePurchasePoints: 1 }, book);
    const strike = v.sets[0]!.cells[0]!;
    expect(strike.image).toEqual({ atlas: 'a', rect: [0, 0, 60, 48], rotated: false });
    expect(strike.label.text).toBe('Strike');
    expect(strike.label.hotkey).toBe('S');
    expect(strike.cost).toBe(1);
    expect(v.sets[0]!.cells[1]!.image).toBeNull(); // no image for the Beam button: the panel draws a labelled tile
    expect(v.sets[0]!.cells[1]!.label.text).toBe('Beam');
  });
  it('the skill-point bar runs from the rank\'s threshold to the next one and is full at the top rank', () => {
    expect(buildPromotion(panel, { rank: 2, skillPoints: 200, sciencePurchasePoints: 0 }, book)).toMatchObject({ from: 100, next: 300, fraction: 0.5, purchasePoints: 0 });
    expect(buildPromotion(panel, { rank: 4, skillPoints: 900, sciencePurchasePoints: 0 }, book)).toMatchObject({ from: 600, next: null, fraction: 1 });
    expect(buildPromotion(panel, { rank: 1, skillPoints: 0, sciencePurchasePoints: 0 }, book).fraction).toBe(0);
    expect(buildPromotion(panel, { rank: 1, skillPoints: 50, sciencePurchasePoints: 0 }, book).fraction).toBe(0.5);
  });
  it('a faction without sets has an empty panel', () => {
    expect(buildPromotion({ purchase: [], shortcuts: [], ranks: [] }, { rank: 1, skillPoints: 0, sciencePurchasePoints: 0 }, book).sets).toEqual([]);
  });
});

describe('the 2050 promotion cards (FI-7 P)', () => {
  // Argent's two levels as the worker posts them: Rank 2 opens Level 1 (Relay Drop or Blind), Rank 3 Level 2 (Hardline or Recall); each card names its rival in `excludes`
  const card = (slot: number, id: string, rival: string, state: ButtonInfo['state'], reason?: ButtonInfo['reason']): ButtonInfo => ({
    ...sci(slot, `c.${id}`, `sci.${id}`, state, reason), science: { id: `sci.${id}`, cost: 1, prerequisites: [], excludes: [`sci.${rival}`] },
  });
  const cards = (level1: [ButtonInfo, ButtonInfo], level2: [ButtonInfo, ButtonInfo]): PanelState => ({
    purchase: [{ rank: 2, commandSet: 'l1', buttons: level1 }, { rank: 3, commandSet: 'l2', buttons: level2 }],
    shortcuts: [],
    ranks: [{ level: 1, skillPointsNeeded: 0 }, { level: 2, skillPointsNeeded: 300 }, { level: 3, skillPointsNeeded: 900 }],
  });
  const level2 = (): [ButtonInfo, ButtonInfo] => [card(1, 'Hardline', 'Recall', 'hidden', 'prerequisites'), card(2, 'Recall', 'Hardline', 'hidden', 'prerequisites')];

  it('sciencePhase reads the sim\'s `excluded` refusal as its own phase, not as a missing prerequisite', () => {
    expect(sciencePhase({ state: 'restricted', reason: 'excluded' })).toBe('excluded');
  });

  it('card A taken: card B is the excluded cell, names A as the card taken, and cannot be clicked', () => {
    const v = buildPromotion(cards([card(1, 'RelayDrop', 'Blind', 'restricted', 'alreadyOwned'), card(2, 'Blind', 'RelayDrop', 'restricted', 'excluded')], level2()), { rank: 2, skillPoints: 400, sciencePurchasePoints: 0 }, book);
    const [a, b] = v.sets[0]!.cells;
    expect([a!.phase, b!.phase]).toEqual(['owned', 'excluded']);
    expect(b!.takenRival).toBe('Relay Drop');
    expect(b!.enabled).toBe(false);
    expect(a!.takenRival).toBeNull();
    expect([a!.rivals, b!.rivals]).toEqual([['Blind'], ['Relay Drop']]);
  });

  it('both cards open: each names the rival taking it would lock, and neither is excluded yet', () => {
    const v = buildPromotion(cards([card(1, 'RelayDrop', 'Blind', 'active'), card(2, 'Blind', 'RelayDrop', 'active')], level2()), { rank: 2, skillPoints: 300, sciencePurchasePoints: 1 }, book);
    expect(v.sets[0]!.cells.map((c) => [c.phase, c.enabled, c.rivals, c.takenRival])).toEqual([['available', true, ['Blind'], null], ['available', true, ['Relay Drop'], null]]);
  });

  it('numbers the sets as levels, names the rank that opens each with its skill points, and reads as the card panel', () => {
    const v = buildPromotion(cards([card(1, 'RelayDrop', 'Blind', 'hidden', 'prerequisites'), card(2, 'Blind', 'RelayDrop', 'hidden', 'prerequisites')], level2()), { rank: 1, skillPoints: 120, sciencePurchasePoints: 0 }, book);
    expect(v.sets.map((s) => [s.level, s.rank, s.open, s.choice, s.rankLabel, s.skillPointsNeeded])).toEqual([[1, 2, false, true, 'Rank 2', 300], [2, 3, false, true, 'Lieutenant', 900]]); // the rank's name from the strings (the test book calls Rank 3 Lieutenant)
    expect(v.cards).toBe(true);
    expect(v.nextRankLabel).toBe('Rank 2');
    expect(v.sets.flatMap((s) => s.cells.map((c) => c.phase))).toEqual(['rankLocked', 'rankLocked', 'rankLocked', 'rankLocked']);
  });

  it('a Zero Hour panel (no `excludes`) is never a card panel: its sets are no choice and its cells name no rival', () => {
    const v = buildPromotion(panel, { rank: 3, skillPoints: 450, sciencePurchasePoints: 2 }, book);
    expect(v.cards).toBe(false);
    expect(v.sets.map((s) => s.choice)).toEqual([false, false, false]);
    expect(v.sets.flatMap((s) => s.cells.map((c) => c.rivals.length))).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('rank labels and the promotion toast', () => {
  it('uses the INI rank string, else Rank N', () => {
    expect([rankLabel(book, 1), rankLabel(book, 3), rankLabel(book, 4)]).toEqual(['Private', 'Lieutenant', 'Rank 4']);
  });
  it('plays only when the rank rose', () => {
    expect(promotionToast(book, 1, 3)).toBe('Promoted to Lieutenant');
    expect(promotionToast(book, 3, 3)).toBeNull();
    expect(promotionToast(book, 3, 1)).toBeNull();
  });
});
