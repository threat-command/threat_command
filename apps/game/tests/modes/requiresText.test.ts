// The words of a button that waits for a player upgrade (`needsUpgrade`, docs/components/production-prerequisites.md): a skirmish mode by its setup label, any other upgrade by its id.
import { afterEach, describe, expect, it } from 'vitest';
import { setActiveContentSet } from '@threat-command/client/content/contentSet';
import type { ContentSet } from '@threat-command/client/content/contentSet';
import { reasonText, upgradeName } from '../../src/ui/controlBar';

const withModes = { modes: [{ key: 'defensive', label: 'Defensive', upgrade: 'u2050.Upgrade_ModeDefensive' }, { key: 'aggressive', label: 'Aggressive', upgrade: 'u2050.Upgrade_ModeAggressive' }] } as unknown as ContentSet;
afterEach(() => setActiveContentSet(null));

describe('needsUpgrade text', () => {
  it('names a mode by its label', () => {
    setActiveContentSet(withModes);
    expect(upgradeName('u2050.Upgrade_ModeAggressive')).toBe('Aggressive mode');
    expect(reasonText('needsUpgrade', undefined, 'u2050.Upgrade_ModeAggressive')).toBe('Requires Aggressive mode');
  });

  it('names another upgrade by its id, with or without a game chosen', () => {
    expect(upgradeName('u2050.Upgrade_FirewallII')).toBe('Firewall II');
    setActiveContentSet(withModes);
    expect(reasonText('needsUpgrade', undefined, 'u2050.Upgrade_SupplyLines')).toBe('Requires Supply Lines');
  });

  it('is general without the upgrade (a rejected command carries none), and the other reasons are unchanged', () => {
    expect(reasonText('needsUpgrade')).toBe('Requires an upgrade');
    expect(reasonText('prerequisites')).toBe('A required building or upgrade is missing');
    expect(reasonText('queueFull', 9)).toBe('The queue is full (9 entries)');
  });
});

describe('prerequisites text (what a locked button is missing)', () => {
  const names: Record<string, string> = { 'u2050.Science_Vigil': 'Vigil', 'u2050.OpsCenter': 'Ops Center', 'u2050.Barracks': 'Barracks', 'u2050.Armory': 'Armory' };
  const nameOf = (r: string): string => names[r] ?? r;

  it('names the promotion with its rank and the building (the Vigil case), and only what is unmet', () => {
    const both = [{ kind: 'science', id: 'u2050.Science_Vigil', rank: 1 }, { kind: 'objects', ids: ['u2050.OpsCenter'] }] as const;
    expect(reasonText('prerequisites', undefined, null, both, nameOf)).toBe('Requires Vigil promotion (Rank 1) · Ops Center');
    expect(reasonText('prerequisites', undefined, null, [both[0]], nameOf)).toBe('Requires Vigil promotion (Rank 1)');
    expect(reasonText('prerequisites', undefined, null, [both[1]], nameOf)).toBe('Requires Ops Center');
  });

  it('words a group as "A or B", an upgrade as upgradeName, and a promotion without a known rank without one', () => {
    setActiveContentSet(withModes);
    expect(reasonText('needsUpgrade', undefined, 'u2050.Upgrade_ModeAggressive', [{ kind: 'objects', ids: ['u2050.Barracks', 'u2050.Armory'] }, { kind: 'upgrade', id: 'u2050.Upgrade_ModeAggressive' }], nameOf)).toBe('Requires Barracks or Armory · Aggressive mode');
    expect(reasonText('prerequisites', undefined, null, [{ kind: 'science', id: 'u2050.Science_Vigil' }], nameOf)).toBe('Requires Vigil promotion');
    // an unnamed science falls back to its id without the game prefix and the Science_ word
    expect(reasonText('prerequisites', undefined, null, [{ kind: 'science', id: 'u2050.Science_Iron_Wall', rank: 3 }])).toBe('Requires Iron Wall promotion (Rank 3)');
  });

  it('falls back to the generic text when the sim listed nothing', () => {
    expect(reasonText('prerequisites', undefined, null, undefined, nameOf)).toBe('A required building or upgrade is missing');
    expect(reasonText('prerequisites', undefined, null, [], nameOf)).toBe('A required building or upgrade is missing');
    expect(reasonText('queueFull', 9, null, [{ kind: 'objects', ids: ['u2050.OpsCenter'] }], nameOf)).toBe('The queue is full (9 entries)');
  });
});
