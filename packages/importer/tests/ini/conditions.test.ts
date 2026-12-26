import { describe, expect, it } from 'vitest';
import { ANIMATION_FLAG_NAMES, MODEL_CONDITION_NAMES, applyBitList, parseConditionList, toEngineCondition } from '../../src/ini/conditions';

describe('toEngineCondition', () => {
  it('lower camel case of the snake case', () => {
    expect(toEngineCondition('WEAPONSET_PLAYER_UPGRADE')).toBe('weaponsetPlayerUpgrade');
    expect(toEngineCondition('DOOR_1_WAITING_TO_CLOSE')).toBe('door1WaitingToClose');
    expect(toEngineCondition('MOVING')).toBe('moving');
    expect(toEngineCondition('moving')).toBe('moving');
  });
  it('splits the one-word names that are really two words', () => {
    expect(toEngineCondition('REALLYDAMAGED')).toBe('reallyDamaged');
    expect(toEngineCondition('ENEMYNEAR')).toBe('enemyNear');
  });
});

describe('condition tables', () => {
  it('match the engine tables (117 entries without the undefined ALLOW_SURRENDER; BitFlags.cpp, W3DModelDraw.cpp)', () => {
    expect(MODEL_CONDITION_NAMES).toHaveLength(117);
    expect(new Set(MODEL_CONDITION_NAMES).size).toBe(117);
    expect(MODEL_CONDITION_NAMES[0]).toBe('TOPPLED');
    expect(MODEL_CONDITION_NAMES.at(-1)).toBe('DISGUISED');
    expect(MODEL_CONDITION_NAMES).toContain('REALLYDAMAGED');
    expect(ANIMATION_FLAG_NAMES).toHaveLength(10);
  });
});

describe('applyBitList', () => {
  const T = ['A', 'B', 'C', 'D'];
  it('NONE empties; plain names replace the existing set and come out in table order', () => {
    expect(applyBitList(['A'], ['NONE'], T).names).toEqual([]);
    expect(applyBitList(['A'], ['C', 'B'], T).names).toEqual(['B', 'C']);
    expect(applyBitList([], ['c', 'a'], T).names).toEqual(['A', 'C']);
  });
  it('+ and - edit the existing set', () => {
    expect(applyBitList(['A', 'B'], ['+C', '-A'], T).names).toEqual(['B', 'C']);
  });
  it('flags unknown names and mixed operators', () => {
    const r = applyBitList([], ['A', 'ZZZ'], T);
    expect(r.names).toEqual(['A', 'ZZZ']);
    expect(r.unknown).toEqual(['ZZZ']);
    expect(applyBitList([], ['A', '+B'], T).mixedOps).toBe(true);
    expect(applyBitList([], ['+A', 'B'], T).mixedOps).toBe(true);
    expect(applyBitList([], ['A', 'B'], T).mixedOps).toBe(false);
  });
});

describe('parseConditionList', () => {
  it('returns engine names in table order and warns on unknown ones', () => {
    const r = parseConditionList(['NIGHT', 'DAMAGED'], { file: 'f.ini', line: 3 });
    expect(r.conditions).toEqual(['damaged', 'night']);
    expect(r.diagnostics).toEqual([]);
    const u = parseConditionList(['DAMAGED', 'WAT'], { file: 'f.ini', line: 3 });
    expect(u.conditions).toEqual(['damaged', 'wat']);
    expect(u.diagnostics).toEqual([{ severity: 'warning', code: 'unknown-condition', message: 'unknown model condition "WAT"', file: 'f.ini', line: 3 }]);
  });
  it('NONE and an empty list are the empty set', () => {
    expect(parseConditionList(['NONE']).conditions).toEqual([]);
    expect(parseConditionList([]).conditions).toEqual([]);
  });
});
