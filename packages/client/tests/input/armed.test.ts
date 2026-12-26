import { describe, expect, it } from 'vitest';
import { armedKind } from '../../src/input/armed';
import { clickFor } from '../../src/ui/controlBarModel';

describe('a command waiting for its click', () => {
  it('shows a crosshair kind: guard (any variant) over attack move, nothing when idle', () => {
    expect(armedKind(null, false)).toBe('');
    expect(armedKind('normal', false)).toBe('guard');
    expect(armedKind('withoutPursuit', false)).toBe('guard');
    expect(armedKind('flyingUnitsOnly', true)).toBe('guard');
    expect(armedKind(null, true)).toBe('attackMove');
  });

  it('the three Guard buttons of the bar (stock Raptor and MiG sets carry the flying-only one) arm the matching mode', () => {
    const base = { object: null, upgrade: null } as const;
    expect(clickFor({ ...base, action: 'guard' })).toEqual({ kind: 'guard', mode: 'normal' });
    expect(clickFor({ ...base, action: 'guardWithoutPursuit' })).toEqual({ kind: 'guard', mode: 'withoutPursuit' });
    expect(clickFor({ ...base, action: 'guardFlyingUnitsOnly' })).toEqual({ kind: 'guard', mode: 'flyingUnitsOnly' });
  });
});
