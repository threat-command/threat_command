import { describe, expect, it } from 'vitest';
import { markerFor, markerForCommands, ordersFor, queuedCommands } from '../src/input/orders';
import type { SelectedUnit } from '../src/input/orders';

const rel = (a: number, b: number): 'allies' | 'enemies' => (a === b ? 'allies' : 'enemies');
const sel: SelectedUnit[] = [{ id: 3, x: 10, y: 20 }, { id: 4, x: 30, y: 40 }];
const ground = { x: 500, y: 600 };

describe('ordersFor', () => {
  it('right-click ground moves the whole selection', () => {
    expect(ordersFor({ kind: 'smart', ground, target: null }, sel, 1, rel)).toEqual([{ type: 'move', player: 1, objects: [3, 4], to: ground }]);
  });
  it('right-click an enemy attacks it', () => {
    expect(ordersFor({ kind: 'smart', ground, target: { id: 9, owner: 2, x: 1, y: 2 } }, sel, 1, rel)).toEqual([{ type: 'attackObject', player: 1, objects: [3, 4], target: 9 }]);
  });
  it('right-click an ally moves to its position instead', () => {
    expect(ordersFor({ kind: 'smart', ground, target: { id: 9, owner: 1, x: 7, y: 8 } }, sel, 1, rel)).toEqual([{ type: 'move', player: 1, objects: [3, 4], to: { x: 7, y: 8 } }]);
  });
  it('A + click attack-moves; Ctrl + right-click force-fires at the target or the ground', () => {
    expect(ordersFor({ kind: 'attackMove', ground }, sel, 1, rel)).toEqual([{ type: 'attackMove', player: 1, objects: [3, 4], to: ground }]);
    expect(ordersFor({ kind: 'forceFire', ground, target: null }, sel, 1, rel)).toEqual([{ type: 'attackPosition', player: 1, objects: [3, 4], to: ground }]);
    expect(ordersFor({ kind: 'forceFire', ground, target: { id: 9, owner: 2, x: 1, y: 2 } }, sel, 1, rel)).toEqual([{ type: 'attackPosition', player: 1, objects: [3, 4], to: { x: 1, y: 2 } }]);
  });
  it('G guards each unit where it stands; S stops them together', () => {
    expect(ordersFor({ kind: 'guard' }, sel, 1, rel)).toEqual([
      { type: 'guardPosition', player: 1, objects: [3], at: { x: 10, y: 20 } }, { type: 'guardPosition', player: 1, objects: [4], at: { x: 30, y: 40 } },
    ]);
    expect(ordersFor({ kind: 'stop' }, sel, 1, rel)).toEqual([{ type: 'stop', player: 1, objects: [3, 4] }]);
  });
  it('Guard then a click on the ground: ONE guardPosition for the whole selection at the clicked point (EA doGuardCommand), carrying a non-normal mode', () => {
    expect(ordersFor({ kind: 'guard', at: ground }, sel, 1, rel)).toEqual([{ type: 'guardPosition', player: 1, objects: [3, 4], at: ground }]);
    expect(ordersFor({ kind: 'guard', at: ground, mode: 'flyingUnitsOnly' }, sel, 1, rel)).toEqual([{ type: 'guardPosition', player: 1, objects: [3, 4], at: ground, mode: 'flyingUnitsOnly' }]);
    expect(ordersFor({ kind: 'guard', at: ground, mode: 'withoutPursuit' }, sel, 1, rel)[0]).toMatchObject({ mode: 'withoutPursuit' });
  });
  it('Guard then a click on a friendly object: ONE guardObject for the guards, which are the selection without the guardee (EA MSG_DO_GUARD_OBJECT)', () => {
    expect(ordersFor({ kind: 'guard', target: 4 }, sel, 1, rel)).toEqual([{ type: 'guardObject', player: 1, objects: [3], target: 4 }]);
    expect(ordersFor({ kind: 'guard', target: 9, mode: 'withoutPursuit' }, sel, 1, rel)).toEqual([{ type: 'guardObject', player: 1, objects: [3, 4], target: 9, mode: 'withoutPursuit' }]);
    // the object wins over a ground point that came with the same click
    expect(ordersFor({ kind: 'guard', target: 9, at: ground }, sel, 1, rel)[0]).toMatchObject({ type: 'guardObject', target: 9 });
  });
  it('a lone unit that is told to guard itself guards the spot it stands on', () => {
    expect(ordersFor({ kind: 'guard', target: 3 }, [{ id: 3, x: 10, y: 20 }], 1, rel)).toEqual([{ type: 'guardPosition', player: 1, objects: [3], at: { x: 10, y: 20 } }]);
  });
  it('an empty selection gives no commands', () => {
    expect(ordersFor({ kind: 'stop' }, [], 1, rel)).toEqual([]);
  });
});

describe('markerFor (the hint left where an order was given)', () => {
  const rel = (a: number, b: number) => (a === b ? 'allies' : 'enemies') as 'allies' | 'enemies';
  it('a move leaves a move marker on the ground point; a right-click on an ally marks the ally', () => {
    expect(markerFor({ kind: 'smart', ground: { x: 5, y: 6 }, target: null }, 2, 1, rel)).toEqual({ kind: 'move', x: 5, y: 6 });
    expect(markerFor({ kind: 'smart', ground: { x: 5, y: 6 }, target: { id: 9, owner: 1, x: 7, y: 8 } }, 2, 1, rel)).toEqual({ kind: 'move', x: 7, y: 8 });
  });
  it('an attack flashes on the enemy target; a force fire on its target or the ground', () => {
    expect(markerFor({ kind: 'smart', ground: { x: 5, y: 6 }, target: { id: 9, owner: 2, x: 7, y: 8 } }, 1, 1, rel)).toEqual({ kind: 'attack', x: 7, y: 8 });
    expect(markerFor({ kind: 'forceFire', ground: { x: 5, y: 6 }, target: null }, 1, 1, rel)).toEqual({ kind: 'attack', x: 5, y: 6 });
  });
  it('an attack-move has its own marker; stop, guard and an empty selection leave none', () => {
    expect(markerFor({ kind: 'attackMove', ground: { x: 1, y: 2 } }, 3, 1, rel)).toEqual({ kind: 'attackMove', x: 1, y: 2 });
    expect(markerFor({ kind: 'stop' }, 3, 1, rel)).toBeNull();
    expect(markerFor({ kind: 'guard' }, 3, 1, rel)).toBeNull();
    expect(markerFor({ kind: 'attackMove', ground: { x: 1, y: 2 } }, 0, 1, rel)).toBeNull();
  });
});

describe('markerForCommands (the base-building right-click path)', () => {
  const pos = (id: number) => (id === 9 ? { x: 70, y: 80 } : null);
  it('a move marks its destination, an attack flashes on its target, an attack-move on its point', () => {
    expect(markerForCommands([{ type: 'move', player: 1, objects: [1], to: { x: 3, y: 4 } }], pos)).toEqual({ kind: 'move', x: 3, y: 4 });
    expect(markerForCommands([{ type: 'attackObject', player: 1, objects: [1], target: 9 }], pos)).toEqual({ kind: 'attack', x: 70, y: 80 });
    expect(markerForCommands([{ type: 'attackMove', player: 1, objects: [1], to: { x: 5, y: 6 } }], pos)).toEqual({ kind: 'attackMove', x: 5, y: 6 });
  });
  it('an attack wins over a move in a mixed list, and orders aimed at a thing leave no marker', () => {
    expect(markerForCommands([{ type: 'move', player: 1, objects: [1], to: { x: 3, y: 4 } }, { type: 'attackObject', player: 1, objects: [2], target: 9 }], pos)).toEqual({ kind: 'attack', x: 70, y: 80 });
    expect(markerForCommands([{ type: 'stop', player: 1, objects: [1] }], pos)).toBeNull();
    expect(markerForCommands([], pos)).toBeNull();
    expect(markerForCommands([{ type: 'attackObject', player: 1, objects: [1], target: 404 }], pos)).toBeNull();
  });
});

describe('ordersFor with queue (2050 K5, Shift+command click)', () => {
  it('a queued right-click move carries queue: true; a plain one carries no queue key at all', () => {
    expect(ordersFor({ kind: 'smart', ground, target: null, queue: true }, sel, 1, rel)).toEqual([{ type: 'move', player: 1, objects: [3, 4], to: ground, queue: true }]);
    const plain = ordersFor({ kind: 'smart', ground, target: null }, sel, 1, rel);
    expect(plain).toEqual([{ type: 'move', player: 1, objects: [3, 4], to: ground }]);
    expect('queue' in plain[0]!).toBe(false);
    expect(ordersFor({ kind: 'smart', ground, target: null, queue: false }, sel, 1, rel)[0]).not.toHaveProperty('queue');
  });
  it('a queued attack on an enemy carries queue: true', () => {
    expect(ordersFor({ kind: 'smart', ground, target: { id: 9, owner: 2, x: 1, y: 2 }, queue: true }, sel, 1, rel)).toEqual([{ type: 'attackObject', player: 1, objects: [3, 4], target: 9, queue: true }]);
  });
  it('a shift-queued attack-move carries queue: true; a plain one carries no queue key at all', () => {
    expect(ordersFor({ kind: 'attackMove', ground, queue: true }, sel, 1, rel)).toEqual([{ type: 'attackMove', player: 1, objects: [3, 4], to: ground, queue: true }]);
    const plain = ordersFor({ kind: 'attackMove', ground }, sel, 1, rel);
    expect(plain).toEqual([{ type: 'attackMove', player: 1, objects: [3, 4], to: ground }]);
    expect('queue' in plain[0]!).toBe(false);
    expect(ordersFor({ kind: 'attackMove', ground, queue: false }, sel, 1, rel)[0]).not.toHaveProperty('queue');
  });
  it('patrol: the points in order, as one patrol command; no points, no command', () => {
    expect(ordersFor({ kind: 'patrol', points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }, sel, 1, rel)).toEqual([{ type: 'patrol', player: 1, objects: [3, 4], points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }]);
    expect(ordersFor({ kind: 'patrol', points: [] }, sel, 1, rel)).toEqual([]);
  });
  it('scatter: one scatter command for the whole selection; an empty selection gives none', () => {
    expect(ordersFor({ kind: 'scatter' }, sel, 1, rel)).toEqual([{ type: 'scatter', player: 1, objects: [3, 4] }]);
    expect(ordersFor({ kind: 'scatter' }, [], 1, rel)).toEqual([]);
  });
  it('queuedCommands marks the moves, attacks and attack-moves, and leaves every other command alone', () => {
    const cmds = [
      { type: 'move' as const, player: 1, objects: [3], to: ground },
      { type: 'attackObject' as const, player: 1, objects: [3], target: 9 },
      { type: 'enter' as const, player: 1, objects: [3], target: 8 },
      { type: 'repair' as const, player: 1, objects: [3], target: 7 },
      { type: 'attackMove' as const, player: 1, objects: [3], to: ground },
    ];
    const out = queuedCommands(cmds as never);
    expect(out[0]).toEqual({ ...cmds[0], queue: true });
    expect(out[1]).toEqual({ ...cmds[1], queue: true });
    expect(out[2]).toBe(cmds[2]);
    expect(out[3]).toBe(cmds[3]);
    expect(out[4]).toEqual({ ...cmds[4], queue: true });
  });
  it('the patrol marks its last point with an attack-move marker, and a scatter leaves none', () => {
    expect(markerFor({ kind: 'patrol', points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }, 2, 1, rel)).toEqual({ kind: 'attackMove', x: 3, y: 4 });
    expect(markerFor({ kind: 'scatter' }, 2, 1, rel)).toBeNull();
  });
});
