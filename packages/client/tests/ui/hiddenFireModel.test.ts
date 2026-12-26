import { describe, expect, it } from 'vitest';
import { hiddenFireNotice } from '../../src/ui/hiddenFireModel';

describe('the hidden attacker notice', () => {
  it('names what is being hit and what to do', () => {
    expect(hiddenFireNotice('Depot', 100, null)).toBe('A hidden enemy is attacking your Depot. Bring a detector to reveal it.');
  });
  it('is said once in 20 s, and again in a reloaded game', () => {
    expect(hiddenFireNotice('Depot', 699, 100)).toBeNull();
    expect(hiddenFireNotice('Depot', 700, 100)).not.toBeNull();
    expect(hiddenFireNotice('Depot', 50, 9000)).not.toBeNull();
  });
});
