// "Build queue size" in the skirmish setup model: Original by default, a chosen limit reaches the request, the model's other edits keep it, and bad values mean Original.
import { describe, expect, it } from 'vitest';
import { useStockSides } from './sides';
import { withMap } from '../../src/ui/shellModel';
import { QUEUE_CHOICES, defaultSetup, queueChoiceIndex, queueLimitOf, requestOf, setCash, setQueueLimit, setSlot, setupFromParams } from '../../src/ui/skirmishSetup';

useStockSides(); // before the describe blocks below read the sides at collection time

describe('Build queue size', () => {
  const base = defaultSetup('zh.tournament-desert', 2);

  it('Original is the default: the model names no limit and the request names none', () => {
    expect(base.queueLimit).toBeUndefined();
    expect('queueLimit' in requestOf(base)).toBe(false);
    expect(QUEUE_CHOICES.map((c) => c.label)).toEqual(['Original (9)', '5', '10', '15', '20', '99']);
    expect(QUEUE_CHOICES[0]?.limit).toBeNull();
  });

  it('a chosen limit reaches the request; choosing Original takes it away again', () => {
    const m = setQueueLimit(base, 15);
    expect(m.queueLimit).toBe(15);
    expect(requestOf(m).queueLimit).toBe(15);
    expect('queueLimit' in setQueueLimit(m, null)).toBe(false);
    expect('queueLimit' in requestOf(setQueueLimit(m, null))).toBe(false);
  });

  it('the choice survives the other edits (a colour, the cash, another map)', () => {
    const m = setQueueLimit(base, 20);
    expect(setCash(m, 20000).queueLimit).toBe(20);
    expect(setSlot(m, 1, { color: 4 }).queueLimit).toBe(20);
    expect(withMap(m, 'zh.other', 4).queueLimit).toBe(20);
  });

  it('only whole numbers from 1 to 99 are limits; anything else is Original', () => {
    expect([0, -3, 2.5, 100, Number.NaN, 'ten', null, undefined].map((v) => queueLimitOf(v))).toEqual([null, null, null, null, null, null, null, null]);
    expect([1, 9, 99, '15', ' 20 '].map((v) => queueLimitOf(v))).toEqual([1, 9, 99, 15, 20]);
    expect(setQueueLimit(base, 0).queueLimit).toBeUndefined();
  });

  it('?queue= sets it for QA; a bad value leaves Original', () => {
    expect(setupFromParams(new URLSearchParams('queue=15'), 'zh.x', 2).queueLimit).toBe(15);
    expect(setupFromParams(new URLSearchParams('queue=banana'), 'zh.x', 2).queueLimit).toBeUndefined();
    expect(setupFromParams(new URLSearchParams(''), 'zh.x', 2).queueLimit).toBeUndefined();
  });

  it('the screens show the choice that is in the model; a limit outside the list shows Original', () => {
    expect(queueChoiceIndex(base)).toBe(0);
    expect(queueChoiceIndex(setQueueLimit(base, 20))).toBe(4);
    expect(queueChoiceIndex(setQueueLimit(base, 12))).toBe(0);
  });
});
