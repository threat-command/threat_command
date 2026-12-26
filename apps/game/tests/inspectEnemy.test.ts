// Looking at an enemy (2050 report 2026-10-24: "I should be able to see the name of the enemy troop if I select them"). Zero Hour picks a lone enemy under a click that is no order
// (SelectionXlat.cpp:703): the panel shows it, with no command buttons. The click rules are pure (`pickClicked`, `boxInspect`, `defaultLeftClick`); the panel's facts are the sim's answer
// for the picked id, kept to what anyone may see (`inspectFor`).
import { describe, expect, it } from 'vitest';
import type { InspectView } from '@threat-command/sim';
import { boxInspect, pickClicked } from '../src/input/selection';
import type { Pickable } from '../src/input/selection';
import { inspectFor } from '../src/sim/foreignInspect';

const ME = 1;
const item = (id: number, owner: number, sx: number, sy: number, over: Partial<Pickable> = {}): Pickable => ({ id, owner, template: 'u2050.Partisan', sx, sy, ...over });

describe('a plain left click', () => {
  it('on an enemy with nothing of mine near picks the enemy, to be looked at', () => {
    expect(pickClicked([item(9, 2, 100, 100)], ME, 104, 98)).toEqual({ id: 9, own: false });
  });

  it('on my own unit picks it as ever', () => {
    expect(pickClicked([item(3, ME, 50, 50)], ME, 52, 51)).toEqual({ id: 3, own: true });
  });

  it('on the ground picks nothing', () => {
    expect(pickClicked([item(3, ME, 50, 50), item(9, 2, 300, 300)], ME, 600, 600)).toBeNull();
  });

  it('with my unit and an enemy both near the pointer, the nearer wins; mine on a tie', () => {
    const items = [item(3, ME, 100, 100), item(9, 2, 112, 100)];
    expect(pickClicked(items, ME, 101, 100)).toEqual({ id: 3, own: true });
    expect(pickClicked(items, ME, 111, 100)).toEqual({ id: 9, own: false });
    expect(pickClicked(items, ME, 106, 100)).toEqual({ id: 3, own: true });
  });

  it('an ally and a neutral are looked at too (EA selects a lone civilian or friend the same way)', () => {
    expect(pickClicked([item(5, 3, 100, 100)], ME, 100, 100)).toEqual({ id: 5, own: false });
    expect(pickClicked([item(6, 0, 100, 100)], ME, 100, 100)).toEqual({ id: 6, own: false });
  });
});

describe('a box', () => {
  const box = { x0: 80, y0: 80, x1: 140, y1: 140 };

  it('with exactly one enemy in it and nothing of mine picks the enemy', () => {
    expect(boxInspect([item(9, 2, 100, 100), item(10, 2, 400, 400)], ME, box)).toBe(9);
  });

  it('with two enemies picks neither (EA: no go), and with any of my units in it leaves the box to select mine', () => {
    expect(boxInspect([item(9, 2, 100, 100), item(10, 2, 120, 120)], ME, box)).toBeNull();
    expect(boxInspect([item(9, 2, 100, 100), item(3, ME, 110, 110)], ME, box)).toBeNull();
  });

  it('an empty box picks nothing', () => {
    expect(boxInspect([item(9, 2, 400, 400)], ME, box)).toBeNull();
  });
});

describe('what the panel is told of an object that is not mine', () => {
  const view: InspectView = { id: 9, health: 40, maxHealth: 100, construction: 100, boxes: 4, passengers: [11, 12], rally: { x: 5, y: 6 }, disabled: ['disabledEmp'] as never };

  it('keeps its health, construction and disabled state, which anyone can see on the model', () => {
    const v = inspectFor(view, 2, ME);
    expect(v.health).toBe(40);
    expect(v.maxHealth).toBe(100);
    expect(v.construction).toBe(100);
    expect(v.disabled).toEqual(['disabledEmp']);
  });

  it('drops what only its owner knows: the supply boxes it carries, who is inside it, where it rallies', () => {
    const v = inspectFor(view, 2, ME);
    expect(v.boxes).toBe(0);
    expect(v.passengers).toEqual([]);
    expect(v.rally).toBeNull();
  });

  it('leaves my own object whole', () => {
    expect(inspectFor(view, ME, ME)).toBe(view);
  });

  it('K5: an enemy\'s queued path and patrol loop are not read either; mine keep them', () => {
    const orders: InspectView = { ...view, queue: [{ x: 5, y: 6 }], patrol: [{ x: 1, y: 1 }, { x: 9, y: 9 }] };
    const theirs = inspectFor(orders, 2, ME);
    expect(theirs).not.toHaveProperty('queue');
    expect(theirs).not.toHaveProperty('patrol');
    expect(inspectFor(orders, ME, ME).queue).toEqual([{ x: 5, y: 6 }]);
    expect(inspectFor(orders, ME, ME).patrol).toEqual([{ x: 1, y: 1 }, { x: 9, y: 9 }]);
  });

  it('an enemy\'s guard circle and guard radius are its orders too: not read; mine keep them', () => {
    const guarding: InspectView = { ...view, zone: { x: 50, y: 60, radius: 120 }, guardRadius: 360 };
    const theirs = inspectFor(guarding, 2, ME);
    expect(theirs).not.toHaveProperty('zone');
    expect(theirs).not.toHaveProperty('guardRadius');
    expect(inspectFor(guarding, ME, ME).zone).toEqual({ x: 50, y: 60, radius: 120 });
    expect(inspectFor(guarding, ME, ME).guardRadius).toBe(360);
  });
});
