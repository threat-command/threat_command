import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { TURNCOAT, TurncoatNotice } from '../src/ui/turncoatNotice';

const cast = (tick: number, player: number): SimEvent => ({ type: 'specialPowerFired', tick, player, power: TURNCOAT, source: 5, pos: { x: 0, y: 0 } });
const flip = (tick: number, id: number, from: number, to: number, reason = 'capture'): SimEvent => ({ type: 'ownerChanged', tick, id, from, to, reason }) as SimEvent;
const name = (p: number): string => `Player ${p}`;
/** The last thing said after these events (each line replaces the one before it on screen). */
const said = (viewer: number, events: SimEvent[]): string | null => { const n = new TurncoatNotice(); let last: string | null = null; for (const e of events) last = n.line(e, viewer, name) ?? last; return last; };

describe('what a Turncoat says to the two sides', () => {
  it('tells the caster how many joined, and the other side how many it lost and to whom, whichever event comes first', () => {
    const before = [flip(70, 1, 2, 1), flip(70, 2, 2, 1), flip(70, 3, 2, 1), cast(70, 1)];
    const after = [cast(70, 1), flip(70, 1, 2, 1), flip(70, 2, 2, 1), flip(70, 3, 2, 1)];
    for (const events of [before, after]) {
      expect(said(1, events)).toBe('Turncoat: 3 vehicles joined you');
      expect(said(2, events)).toBe('Turncoat: Player 1 took 3 of your vehicles');
      expect(said(3, events)).toBeNull(); // a bystander
    }
    expect(said(1, [cast(70, 1), flip(70, 1, 2, 1)])).toBe('Turncoat: 1 vehicle joined you');
    expect(said(2, [cast(70, 1), flip(70, 1, 2, 1)])).toBe('Turncoat: Player 1 took one of your vehicles');
  });
  it('says nothing of an engineer\'s capture, of another tick, or of a cast that turned nobody', () => {
    expect(said(1, [flip(70, 1, 2, 1)])).toBeNull();
    expect(said(1, [flip(60, 1, 2, 1), cast(70, 1)])).toBeNull();
    expect(said(1, [cast(70, 1), flip(70, 9, 2, 1, 'debug')])).toBeNull();
  });
});
