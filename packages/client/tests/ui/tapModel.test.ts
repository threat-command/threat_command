// FI-5d: the words of the 2050 Tap UI (packages/client/src/ui/tapModel.ts), written out by hand.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { FLUSH_ADVICE, tapCounter, tapCursorText, tapMarkers, tapNotice, type TapFactsView, type TapNames } from '../../src/ui/tapModel';

const facts = (over: Partial<TapFactsView> = {}): TapFactsView => ({ mine: [], marked: [], count: 0, limit: 3, effect: 'siphon', ...over });
const names: TapNames = { building: (id) => (id === 7 ? 'Hideout' : "Fray's Camp"), player: () => 'Fray' };
const ev = (e: object): SimEvent => ({ tick: 1, ...e }) as SimEvent;

describe('the tags over structures', () => {
  it('your Tap names what it does; a found enemy Tap is "Tapped" and says how to flush it', () => {
    const m = tapMarkers(facts({ mine: [40, 12], marked: [7], count: 2 }));
    expect(m.map((t) => [t.building, t.kind, t.label])).toEqual([[40, 'mine', 'Tap · Siphon'], [12, 'mine', 'Tap · Siphon'], [7, 'marked', 'Tapped']]);
    expect(m[2]?.title).toBe('Enemy Tap inside. Send a hacker beside it to flush it out.');
  });

  it('each effect has its own word, and a side with no Taps draws none', () => {
    expect(tapMarkers(facts({ effect: 'shell', mine: [1] }))[0]?.label).toBe('Tap · Shelling');
    expect(tapMarkers(facts({ effect: 'disable', mine: [1] }))[0]?.label).toBe('Tap · Offline');
    expect(tapMarkers(facts({ effect: 'power', mine: [1] }))[0]?.label).toBe('Tap · Power');
    expect(tapMarkers(undefined)).toEqual([]);
  });
});

describe('the readout and the cursor', () => {
  it('"Taps n/3" only while a Tap is held; full at the limit', () => {
    expect(tapCounter(facts()).show).toBe(false);
    expect(tapCounter(undefined).show).toBe(false);
    expect(tapCounter(facts({ count: 2 }))).toEqual({ show: true, text: 'Taps 2/3', full: false, title: '1 more Tap available.' });
    expect(tapCounter(facts({ count: 3 }))).toMatchObject({ text: 'Taps 3/3', full: true });
  });

  it('the cursor says how many are left, all in use, or not possible', () => {
    expect(tapCursorText(null, facts({ count: 1 }))).toBe('Tap (2 of 3 left)');
    expect(tapCursorText('maxSimultaneous', facts({ count: 3 }))).toBe('Tap: all 3 in use');
    expect(tapCursorText('invalidTarget', facts())).toBe('Tap: not possible');
  });

  it('the flush advice names no upgrade: any hacker clears a Tap', () => {
    expect(FLUSH_ADVICE).toBe('Send a hacker beside it to flush it out.');
  });
});

describe('the notices', () => {
  it('each Tap event, to the player it is for, and nothing to anyone else', () => {
    expect(tapNotice(ev({ type: 'tapPlaced', building: 40, by: 1, hacker: 9 }), 1, facts(), names)?.text).toBe("Tap placed in Fray's Camp. It drips their cash to you.");
    expect(tapNotice(ev({ type: 'tapPlaced', building: 40, by: 2, hacker: 9 }), 1, facts(), names)).toBeNull();
    const found = tapNotice(ev({ type: 'tapDetected', building: 7, owner: 1, by: 2 }), 1, facts(), names);
    expect(found).toEqual({ text: 'Enemy Tap found in your Hideout. Send a hacker beside it to flush it out.', ms: 8000, tone: 'warn' });
    expect(tapNotice(ev({ type: 'tapDetected', building: 7, owner: 2, by: 1 }), 1, facts(), names)).toBeNull();
    expect(tapNotice(ev({ type: 'tapEnded', building: 40, owner: 2, by: 1, reason: 'flushed' }), 1, facts(), names)?.text).toBe("Your Tap in Fray's Camp was flushed out.");
    expect(tapNotice(ev({ type: 'tapEnded', building: 40, owner: 2, by: 1, reason: 'buildingLost' }), 1, facts(), names)?.text).toBe("Your Tap in Fray's Camp ended with the building.");
    expect(tapNotice(ev({ type: 'tapEnded', building: 7, owner: 1, by: 2, reason: 'flushed' }), 1, facts(), names)?.text).toBe('Enemy Tap flushed from your Hideout.');
    // the owner of a structure lost with an enemy Tap inside is told nothing of the Tap
    expect(tapNotice(ev({ type: 'tapEnded', building: 7, owner: 1, by: 2, reason: 'buildingLost' }), 1, facts(), names)).toBeNull();
  });
});
