// The words and the world hints of a red ghost, from what the sim's answer names (the client holds no rule: it reads the answer).
import { describe, expect, it } from 'vitest';
import type { LegalBuildCode } from '@threat-command/sim';
import { BLOCKED_TEXT, blockedExplanation, movePointer, nextQuery, onAnswer, placementHints, startPlacement } from '../../src/ui/placement';
import type { PlacementState, PlacementWhy } from '../../src/ui/placement';

const labelOf = (t: string): string => ({ 'u.Foundry': 'Foundry', 'u.Hut': 'Hut' } as Record<string, string>)[t] ?? t;
const lane = { x: 440, y: 400, yaw: 0, halfLen: 15, halfWid: 25 };

function answered(code: LegalBuildCode, why?: PlacementWhy): PlacementState {
  const s = nextQuery(movePointer(startPlacement('u.Foundry', 7), { x: 465, y: 400 }));
  return onAnswer(s.state, s.query?.id as number, code, why);
}

describe('a red ghost explains itself', () => {
  it('names the object whose exit lane the ghost blocks, the ghost\'s own blocked exit, a footprint overlap and a supply border', () => {
    const b = (kind: 'footprint' | 'ownLane' | 'theirLane' | 'supply') => answered(kind === 'supply' ? 'tooCloseToSupplies' : 'objectsInTheWay', { blockers: [{ id: 9, kind, template: 'u.Foundry', x: 400, y: 400, yaw: 0 }], ownLane: null });
    expect(blockedExplanation(b('theirLane'), labelOf)).toBe("Blocks the Foundry's exit");
    expect(blockedExplanation(b('ownLane'), labelOf)).toBe('Its exit is blocked by Foundry');
    expect(blockedExplanation(b('footprint'), labelOf)).toBe('Foundry is in the way');
    expect(blockedExplanation(b('supply'), labelOf)).toBe('Too close to Foundry');
  });

  it('says how many more are in the way, falls back to BLOCKED_TEXT without a blocker, and says nothing when green or unanswered', () => {
    const two = answered('objectsInTheWay', { blockers: [{ id: 1, kind: 'footprint', template: 'u.Hut', x: 0, y: 0, yaw: 0 }, { id: 2, kind: 'footprint', template: 'u.Hut', x: 0, y: 0, yaw: 0 }], ownLane: null });
    expect(blockedExplanation(two, labelOf)).toBe('Hut is in the way (+1 more)');
    expect(blockedExplanation(answered('notFlatEnough', { blockers: [], ownLane: null }), labelOf)).toBe(BLOCKED_TEXT.notFlatEnough);
    expect(blockedExplanation(answered('objectsInTheWay'), labelOf)).toBe(BLOCKED_TEXT.objectsInTheWay);
    expect(blockedExplanation(answered('ok', { blockers: [], ownLane: null }), labelOf)).toBeNull();
    expect(blockedExplanation(movePointer(startPlacement('u.Foundry', 7), { x: 1, y: 1 }), labelOf)).toBeNull();
  });

  it('hints: blockers and the lanes that took part; the ghost\'s own lane is shown even when green; nothing once the ghost has moved off the answer', () => {
    const red = answered('objectsInTheWay', { blockers: [{ id: 9, kind: 'theirLane', template: 'u.Foundry', x: 400, y: 400, yaw: 0, lane }], ownLane: { ...lane, x: 500 } });
    expect(placementHints(red)).toEqual({
      blockers: [{ id: 9, kind: 'theirLane', template: 'u.Foundry', x: 400, y: 400, yaw: 0, lane }],
      lanes: [{ lane: { ...lane, x: 500 }, own: true, hot: false }, { lane, own: false, hot: true }],
    });
    const ownHot = answered('objectsInTheWay', { blockers: [{ id: 9, kind: 'ownLane', template: 'u.Hut', x: 0, y: 0, yaw: 0 }], ownLane: lane });
    expect(placementHints(ownHot)?.lanes).toEqual([{ lane, own: true, hot: true }]);
    const green = answered('ok', { blockers: [], ownLane: lane });
    expect(placementHints(green)).toEqual({ blockers: [], lanes: [{ lane, own: true, hot: false }] });
    expect(placementHints(movePointer(green, { x: 900, y: 900 }))).toBeNull();
    expect(placementHints(answered('ok', { blockers: [], ownLane: null }))).toBeNull();
  });
});
