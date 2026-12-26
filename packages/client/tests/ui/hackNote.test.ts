// The notice of a hack (ui/hudModel.ts): a cash hack takes money at once and shuts nothing down, so it says what was taken and never how long something is offline.
import { describe, expect, it } from 'vitest';
import { hackNote } from '../../src/ui/hudModel';

const hack = (category: string, durationTicks = 150): Parameters<typeof hackNote>[0] => ({ target: 1, by: 2, category, durationTicks });

describe('hackNote', () => {
  it('tells the victim of a cash hack what was taken, not that cash is offline', () => {
    expect(hackNote(hack('cash'), 1, 'Cash', 'solar.io', -1234)).toEqual({ text: 'Cash hack: $1,234 stolen from you', ms: 6000 });
    expect(hackNote(hack('cash'), 1, 'Cash', 'solar.io', 0)!.text).toBe('Cash hack: they broke in and found nothing to take');
  });
  it('tells the hacker what it brought in', () => {
    expect(hackNote(hack('cash'), 2, 'Cash', 'Argent', 9000)!.text).toBe('Hack on Argent: $9,000 taken');
    expect(hackNote(hack('cash'), 2, 'Cash', 'Argent', 0)!.text).toBe('Hack on Argent: no cash to take');
  });
  it('still names what is offline and for how long for the hacks that shut something down', () => {
    expect(hackNote(hack('defences', 100), 1, 'Defences', 'solar.io', 0)!.text).toBe('Incoming hack: defences offline for 3.3 s');
    expect(hackNote(hack('radar', 360), 2, 'Radar', 'Kiln', 0)!.text).toBe('Hack launched on Kiln: radar, 12 s');
  });
  it('says nothing to anyone else', () => { expect(hackNote(hack('cash'), 3, 'Cash', 'Argent', 0)).toBeNull(); });
});
