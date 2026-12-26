import { describe, expect, it } from 'vitest';
import { CONDITION_WORDS, MODEL_CONDITIONS, STATUS_NAMES, STATUS_WORDS } from '@threat-command/packs/sim';
import { MODEL_CONDITION_NAMES, toEngineCondition } from '../../../importer/src/ini/conditions';
import { clearBit, hasCondition, hasStatus, newConditionBits, newStatusBits, setCondition, setStatus } from '../../src';

describe('model-condition and status bit sets', () => {
  it('the sim name table is the importer table, in the same bit order', () => {
    expect(MODEL_CONDITIONS).toHaveLength(117);
    expect([...MODEL_CONDITIONS]).toEqual(MODEL_CONDITION_NAMES.map(toEngineCondition));
  });

  it('fits the word counts', () => {
    expect(MODEL_CONDITIONS.length).toBeLessThanOrEqual(CONDITION_WORDS * 32);
    expect(STATUS_NAMES.length).toBeLessThanOrEqual(STATUS_WORDS * 32);
    expect(new Set(MODEL_CONDITIONS).size).toBe(MODEL_CONDITIONS.length);
    expect(new Set(STATUS_NAMES).size).toBe(STATUS_NAMES.length);
  });

  it('sets and clears single bits across word boundaries without touching neighbours', () => {
    const c = newConditionBits();
    setCondition(c, 'firingA'); // index 36, word 1
    setCondition(c, 'toppled'); // index 0, word 0
    setCondition(c, 'disguised'); // index 116, word 3
    expect([...c]).toEqual([1, 1 << 4, 0, 1 << 20]);
    expect(hasCondition(c, 'firingA')).toBe(true);
    expect(hasCondition(c, 'firingB')).toBe(false);
    setCondition(c, 'firingA', false);
    expect(hasCondition(c, 'firingA')).toBe(false);
    expect(hasCondition(c, 'toppled')).toBe(true);
    clearBit(c, 0);
    expect(hasCondition(c, 'toppled')).toBe(false);
  });

  it('status bits', () => {
    const s = newStatusBits();
    setStatus(s, 'dying');
    expect(hasStatus(s, 'dying')).toBe(true);
    expect(hasStatus(s, 'destroyed')).toBe(false);
    expect(() => setStatus(s, 'nope')).toThrow(/unknown object status/);
    expect(() => setCondition(newConditionBits(), 'nope')).toThrow(/unknown model condition/);
  });
});
