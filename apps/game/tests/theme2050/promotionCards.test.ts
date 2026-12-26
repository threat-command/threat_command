// The promotion pick on screen (generals P1): which cards slide in at a rank-up, the queue of unspent ranks, what a pick sends, nothing when nothing can be bought, the cards
// coming back after a load, and the key that picks. Over the shipped 2050 rules and strings (Kiln's Standard purchase sets, three cards each since K13, and Argent's choose-one sets), with the sim's
// verdicts per card written as the worker posts them; no DOM.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CameoBook } from '@threat-command/client/ui/cameoBook';
import type { ButtonInfo } from '@threat-command/client/ui/controlBarModel';
import type { PanelState, PlayerRankFacts } from '@threat-command/client/ui/promotionModel';
import type { UiStringsV0 } from '@threat-command/packs';
import { bookDocs } from '../../src/ui/theme2050/book';
import { ICONS } from '../../src/ui/theme2050/icons';
import { ANSWER_TICKS, PickQueue, pendingPick, pickCommand, pickKeyOf, splitTip, unspentRanks } from '../../src/ui/theme2050/promotionCards';
import type { PendingPick } from '../../src/ui/theme2050/promotionCards';

const repo = fileURLToPath(new URL('../../../..', import.meta.url));
const rules = (kind: string): { entries: Record<string, unknown>[] } => JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/rules', `${kind}.json`), 'utf8')) as { entries: Record<string, unknown>[] };
const strings = JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/ui/strings/en.json'), 'utf8')) as UiStringsV0;
const commands = rules('commands').entries as { id: string; action: string; object: string | null; upgrade: string | null; sciences?: string[] }[];
const book = new CameoBook(bookDocs({ commands, objects: rules('objects').entries as never, upgrades: rules('upgrades').entries as never }, strings, ICONS));
const sets = new Map((rules('commandSets').entries as { id: string; slots: { slot: number; command: string }[] }[]).map((s) => [s.id, s]));
const sciences = new Map((rules('sciences').entries as { id: string; prerequisites: string[]; excludes?: string[]; purchaseCost: number }[]).map((s) => [s.id, s]));
const scienceOf = (command: string): string => commands.find((c) => c.id === command)?.sciences?.[0] as string;

type Verdict = 'active' | 'owned' | 'noPoints' | 'excluded' | 'hidden';
/** The panel the worker posts for a faction's two purchase sets (opened at ranks 2 and 3), each card in the state `verdict` gives it (default: buyable). */
function panel(faction: string, verdict: (science: string) => Verdict = () => 'active'): PanelState {
  const set = (level: 1 | 2, rank: 2 | 3) => {
    const s = sets.get(`u2050.Set_Promote${faction}Level${level}`);
    if (s === undefined) throw new Error(`no purchase set for ${faction} level ${level}`);
    return {
      rank, commandSet: s.id,
      buttons: s.slots.map((slot): ButtonInfo => {
        const id = scienceOf(slot.command);
        const sci = sciences.get(id);
        const v = verdict(id);
        return {
          slot: slot.slot, command: slot.command, action: 'purchaseScience', object: null, upgrade: null, cost: null, timeSec: null,
          state: v === 'active' ? 'active' : v === 'hidden' ? 'hidden' : 'disabled', ...(v === 'owned' ? { reason: 'alreadyOwned' } : v === 'noPoints' ? { reason: 'noPurchasePoints' } : v === 'excluded' ? { reason: 'excluded' } : {}),
          science: { id, cost: sci?.purchaseCost ?? 1, prerequisites: sci?.prerequisites ?? [], ...(sci?.excludes ? { excludes: sci.excludes } : {}) },
        } as ButtonInfo;
      }),
    };
  };
  return { purchase: [set(1, 2), set(2, 3)], shortcuts: [], ranks: [{ level: 1, skillPointsNeeded: 0 }, { level: 2, skillPointsNeeded: 120 }, { level: 3, skillPointsNeeded: 350 }, { level: 4, skillPointsNeeded: 700 }, { level: 5, skillPointsNeeded: 1200 }] };
}
const facts = (rank: number, points: number): PlayerRankFacts => ({ rank, skillPoints: 0, sciencePurchasePoints: points });
const names = (p: PendingPick | null): string[] | null => (p === null ? null : p.cards.map((c) => c.name));

const RANK2 = new Set(['u2050.Science_Card_Standard_R2_CoolantBurst', 'u2050.Science_Card_Standard_R2_SmokeLine', 'u2050.Science_Card_Standard_R2_HotStart']);
/** At rank 2 the rank-3 set is not open: the sim hides it. */
const atRank2 = (s: string): Verdict => (RANK2.has(s) ? 'active' : 'hidden');

describe('which cards show', () => {
  it('Kiln reaching rank 2 with its point: the rank-2 set, with names, one line of what each does and its cooldown', () => {
    const p = pendingPick(panel('Kiln', atRank2), facts(2, 1), book);
    expect(p?.rank).toBe(2);
    expect(p?.rankLabel).toBe('Rank 2');
    expect(names(p)).toEqual(['Coolant Burst', 'Smoke Line', 'Hot Start']);
    expect(p?.cards[0]).toMatchObject({ science: 'u2050.Science_Card_Standard_R2_CoolantBurst', line: 'Kiln units within 150 of a point drop to zero heat.', cooldown: 'Cooldown 2 minutes', setRank: 2 });
    expect(p?.cards[0]?.image).not.toBeNull(); // the card's icon from the shipped index
    expect(p?.waiting).toBe(0);
  });

  it('Argent (choose-one sets): both rivals show; the faction does not matter', () => {
    const p = pendingPick(panel('Argent', (s) => (s.endsWith('RelayDrop') || s.endsWith('Blind') ? 'active' : 'hidden')), facts(2, 1), book);
    expect(names(p)).toEqual(['Relay Drop', 'Blind']);
  });

  it('a card already owned or refused is not offered: only what the sim calls buyable', () => {
    const p = pendingPick(panel('Kiln', (s) => (s.endsWith('CoolantBurst') ? 'owned' : s.endsWith('SmokeLine') ? 'active' : s.endsWith('HotStart') ? 'owned' : 'hidden')), facts(2, 1), book);
    expect(names(p)).toEqual(['Smoke Line']);
  });

  it('rank 4 has no set of its own: its point takes a card passed over, from the nearest lower set first', () => {
    const v = (s: string): Verdict => (s.endsWith('CoolantBurst') || s.endsWith('Stoke') ? 'owned' : 'active');
    expect(names(pendingPick(panel('Kiln', v), facts(4, 1), book))).toEqual(['Conscription', 'Deep Sinks']);
    const rank3Done = (s: string): Verdict => (s.endsWith('CoolantBurst') || s.endsWith('Stoke') || s.endsWith('Conscription') || s.endsWith('DeepSinks') ? 'owned' : 'active');
    expect(names(pendingPick(panel('Kiln', rank3Done), facts(4, 1), book))).toEqual(['Smoke Line', 'Hot Start']);
  });

  it('never more than three cards', () => {
    const wide = panel('Kiln', atRank2);
    const extra = wide.purchase[0]!.buttons;
    wide.purchase[0]!.buttons = [...extra, ...wide.purchase[1]!.buttons.map((b) => ({ ...b, state: 'active' as const }))];
    expect(pendingPick(wide, facts(2, 1), book)?.cards).toHaveLength(3);
  });
});

describe('nothing when nothing can be bought', () => {
  it('no point to spend: no pick, though the cards are buyable in principle', () => {
    expect(pendingPick(panel('Kiln', (s) => (RANK2.has(s) ? 'noPoints' : 'hidden')), facts(2, 0), book)).toBeNull();
  });

  it('a point no card can take (every card owned or refused) is not a pending pick', () => {
    expect(pendingPick(panel('Kiln', () => 'owned'), facts(5, 1), book)).toBeNull();
    expect(pendingPick(panel('Argent', (s) => (s.endsWith('RelayDrop') ? 'owned' : s.endsWith('Blind') ? 'excluded' : 'hidden')), facts(2, 1), book)).toBeNull();
  });

  it('a faction with no purchase sets: nothing', () => {
    expect(pendingPick({ purchase: [], shortcuts: [], ranks: [] }, facts(3, 2), book)).toBeNull();
  });
});

describe('the queue: a second unspent rank waits, lowest rank first', () => {
  it('the points belong to the top ranks reached', () => {
    expect(unspentRanks(3, 2)).toEqual([2, 3]);
    expect(unspentRanks(5, 1)).toEqual([5]);
    expect(unspentRanks(2, 0)).toEqual([]);
    expect(unspentRanks(2, 3)).toEqual([2, 2, 2]); // points beyond the ranks count as the lowest pick
  });

  it('rank 3 with both points unspent: the rank-2 cards first, one more waiting; after the pick, the rank-3 cards', () => {
    const first = pendingPick(panel('Kiln'), facts(3, 2), book);
    expect(first?.rank).toBe(2);
    expect(names(first)).toEqual(['Coolant Burst', 'Smoke Line', 'Hot Start']);
    expect(first?.waiting).toBe(1);
    // took Coolant Burst: one point left, the rank-3 pick
    const second = pendingPick(panel('Kiln', (s) => (s.endsWith('CoolantBurst') ? 'owned' : 'active')), facts(3, 1), book);
    expect(second?.rank).toBe(3);
    expect(names(second)).toEqual(['Stoke', 'Conscription', 'Deep Sinks']);
    expect(second?.waiting).toBe(0);
  });

  it('the deck shows the first pick, leaves at the click, and slides the queued one in after the sim answers', () => {
    const q = new PickQueue();
    expect(q.update(null, 0).show).toBeNull(); // the match starts at rank 1
    const first = pendingPick(panel('Kiln'), facts(3, 2), book);
    const up = q.update(first, 100);
    expect(up).toMatchObject({ arrived: true, chime: true });
    expect(names(up.show)).toEqual(['Coolant Burst', 'Smoke Line', 'Hot Start']);
    expect(q.update(first, 120)).toMatchObject({ arrived: false, chime: false }); // still up, not again
    const card = q.pick(first, 0, 200);
    expect(card?.science).toBe('u2050.Science_Card_Standard_R2_CoolantBurst');
    expect(q.update(first, 250).show).toBeNull(); // gone while the sim answers
    const second = pendingPick(panel('Kiln', (s) => (s.endsWith('CoolantBurst') ? 'owned' : 'active')), facts(3, 1), book);
    const next = q.update(second, 300);
    expect(names(next.show)).toEqual(['Stoke', 'Conscription', 'Deep Sinks']);
    expect(next.arrived).toBe(true);
    // the last point spent: the deck goes
    q.pick(second, 1, 400);
    expect(q.update(null, 450).show).toBeNull();
  });

  it('a card the sim refused comes back after the wait, without a second sound', () => {
    const q = new PickQueue();
    q.update(null, 0);
    const p = pendingPick(panel('Kiln', atRank2), facts(2, 1), book);
    q.update(p, 10);
    q.pick(p, 1, 20);
    expect(q.update(p, 20 + ANSWER_TICKS - 1).show).toBeNull();
    expect(q.update(p, 20 + ANSWER_TICKS)).toMatchObject({ arrived: true, chime: false });
  });

  it('the wait is counted in sim ticks: a paused or slow sim does not bring back a card it is still buying', () => {
    const q = new PickQueue();
    q.update(null, 0);
    const p = pendingPick(panel('Kiln', atRank2), facts(2, 1), book);
    q.update(p, 10);
    q.pick(p, 0, 10);
    for (let frame = 0; frame < 1000; frame++) expect(q.update(p, 10).show).toBeNull(); // the tick stands still however many frames pass
  });
});

describe('what a pick sends', () => {
  it('the ordinary purchase of that card, for the local player', () => {
    const p = pendingPick(panel('Kiln', atRank2), facts(2, 1), book);
    const card = new PickQueue().pick(p, 1, 0);
    expect(card).not.toBeNull();
    expect(pickCommand(1, card!)).toEqual({ type: 'purchaseScience', player: 1, science: 'u2050.Science_Card_Standard_R2_SmokeLine' });
  });

  it('no card at that place: nothing to send', () => {
    const p = pendingPick(panel('Kiln', atRank2), facts(2, 1), book);
    expect(new PickQueue().pick(p, 3, 0)).toBeNull();
    expect(new PickQueue().pick(null, 0, 0)).toBeNull();
  });
});

describe('after a load', () => {
  it('a save loaded with the point unspent shows its cards again, with no event to replay and no sound on the first look', () => {
    const q = new PickQueue();
    q.update(pendingPick(panel('Kiln', atRank2), facts(2, 1), book), 0); // the match before the load
    q.update(null, 10, false); // back to the menu: the deck forgets
    const loaded = q.update(pendingPick(panel('Kiln', atRank2), facts(2, 1), book), 20);
    expect(names(loaded.show)).toEqual(['Coolant Burst', 'Smoke Line', 'Hot Start']);
    expect(loaded).toMatchObject({ arrived: true, chime: false });
  });
});

describe('the keys', () => {
  const key = (code: string, mods: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey', boolean>> = {}) => ({ code, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...mods });
  it('Alt+1, Alt+2, Alt+3 (by the physical key, so a Mac Option+1 counts) pick the cards', () => {
    expect(pickKeyOf(key('Digit1', { altKey: true }))).toBe(0);
    expect(pickKeyOf(key('Digit3', { altKey: true }))).toBe(2);
    expect(pickKeyOf(key('Numpad2', { altKey: true }))).toBe(1);
  });
  it('the bare digits stay the control groups\', and Ctrl or Shift with them stay group set and add', () => {
    expect(pickKeyOf(key('Digit1'))).toBeNull();
    expect(pickKeyOf(key('Digit1', { altKey: true, ctrlKey: true }))).toBeNull();
    expect(pickKeyOf(key('Digit2', { altKey: true, shiftKey: true }))).toBeNull();
    expect(pickKeyOf(key('Digit4', { altKey: true }))).toBeNull();
  });
});

describe('a card\'s words', () => {
  it('the description splits into what it does and its cooldown', () => {
    expect(splitTip('A line up to 600 long of smoke, 60 wide, for 25 seconds: nothing inside it can be seen. Cooldown 90 seconds')).toEqual({ line: 'A line up to 600 long of smoke, 60 wide, for 25 seconds: nothing inside it can be seen.', cooldown: 'Cooldown 90 seconds' });
    expect(splitTip('Reveals the map')).toEqual({ line: 'Reveals the map.', cooldown: null });
    expect(splitTip(null)).toEqual({ line: null, cooldown: null });
  });
});
