// Control groups (Milestone 6 plan 7.4 item 6): assign, recall, add, double tap; a recall never returns the dead or the hidden (mutation 30).
import { describe, expect, it } from 'vitest';
import { ControlGroups, DOUBLE_TAP_MS, groupOfKey } from '../../src/input/groups';

const all = () => true;

describe('ControlGroups', () => {
  it('Ctrl+n assigns exactly the selection; n recalls it in ascending id', () => {
    const g = new ControlGroups();
    g.assign(1, [5, 3, 9, 3]);
    expect(g.members(1)).toEqual([3, 5, 9]);
    expect(g.recall(1, all, 0).ids).toEqual([3, 5, 9]);
    g.assign(1, [7]);
    expect(g.recall(1, all, 1000).ids).toEqual([7]);
  });

  it('assigning an empty selection clears the group', () => {
    const g = new ControlGroups();
    g.assign(2, [1, 2]);
    g.assign(2, []);
    expect(g.recall(2, all, 0)).toEqual({ ids: [], center: false });
  });

  it('Shift+n adds to the group without duplicates', () => {
    const g = new ControlGroups();
    g.assign(3, [1, 2]);
    g.add(3, [2, 4]);
    expect(g.members(3)).toEqual([1, 2, 4]);
    g.add(4, [8]);
    expect(g.members(4)).toEqual([8]);
  });

  it('a recall leaves out dead and hidden objects and forgets them (mutation 30)', () => {
    const g = new ControlGroups();
    g.assign(1, [1, 2, 3, 4]);
    const usable = (id: number): boolean => id !== 2 && id !== 4; // 2 died, 4 left the snapshot or is a ghost
    expect(g.recall(1, usable, 0).ids).toEqual([1, 3]);
    expect(g.members(1)).toEqual([1, 3]);
  });

  it('a group whose members are all gone is empty', () => {
    const g = new ControlGroups();
    g.assign(5, [1]);
    expect(g.recall(5, () => false, 0).ids).toEqual([]);
    expect(g.members(5)).toEqual([]);
  });

  it('tapAgain: a second press of the number within the gap, and every quick one after it; not a slow one or another number', () => {
    const g = new ControlGroups();
    expect(g.tapAgain(3, 1000)).toBe(false);
    expect(g.tapAgain(3, 1000 + DOUBLE_TAP_MS)).toBe(true);
    expect(g.tapAgain(3, 1100 + DOUBLE_TAP_MS)).toBe(true);
    expect(g.tapAgain(3, 1101 + 2 * DOUBLE_TAP_MS)).toBe(false);
    expect(g.tapAgain(4, 1150 + 2 * DOUBLE_TAP_MS)).toBe(false);
  });

  it('a second tap within the double-tap gap asks the camera to centre; a slower one, or another group, does not', () => {
    const g = new ControlGroups();
    g.assign(1, [1]);
    g.assign(2, [2]);
    expect(g.recall(1, all, 1000).center).toBe(false);
    expect(g.recall(1, all, 1000 + DOUBLE_TAP_MS).center).toBe(true);
    expect(g.recall(1, all, 1000 + DOUBLE_TAP_MS + 10).center).toBe(false); // a third tap starts over
    expect(g.recall(1, all, 5000).center).toBe(false);
    expect(g.recall(1, all, 5000 + DOUBLE_TAP_MS + 1).center).toBe(false); // too slow
    g.recall(2, all, 6000);
    expect(g.recall(1, all, 6100).center).toBe(false); // another group in between
  });

  it('an empty group never centres', () => {
    const g = new ControlGroups();
    g.recall(6, all, 0);
    expect(g.recall(6, all, 100).center).toBe(false);
  });

  it('only groups 1 to 9 exist', () => {
    const g = new ControlGroups();
    g.assign(0, [1]);
    g.assign(10, [1]);
    expect(g.members(0)).toEqual([]);
    expect(g.recall(10, all, 0).ids).toEqual([]);
  });

  it('clear forgets everything', () => {
    const g = new ControlGroups();
    g.assign(1, [1]);
    g.clear();
    expect(g.members(1)).toEqual([]);
  });

  it('groupOfKey: the digits 1 to 9', () => {
    expect([groupOfKey('1'), groupOfKey('9'), groupOfKey('0'), groupOfKey('a'), groupOfKey('10')]).toEqual([1, 9, null, null, null]);
  });
});
