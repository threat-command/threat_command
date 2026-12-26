// A player report (2026-12-13, "Units cannot clear their own destroyed buildings"): shooting a ruin down is Ctrl-click, so the pointer says so over one.
import { describe, expect, it } from 'vitest';
import { showsWreckHint } from '../src/ui/glaModel';

describe('the label over a wreck', () => {
  const gun = { armed: true, salvages: false };
  it('shows for armed units, and not for a selection with a Tinker, with no gun, or with Ctrl already held', () => {
    expect(showsWreckHint([gun], false)).toBe(true);
    expect(showsWreckHint([gun, { armed: false, salvages: true }], false)).toBe(false);
    expect(showsWreckHint([{ armed: false, salvages: false }], false)).toBe(false);
    expect(showsWreckHint([], false)).toBe(false);
    expect(showsWreckHint([gun], true)).toBe(false);
  });
});
