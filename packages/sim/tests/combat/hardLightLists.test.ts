// `hardLightFor` (combat/hardLight.ts) reads the walls from `world.objectsWith('hardLight')` instead of walking the whole object table on every direct shot. That is only the same lookup while
// the list is exactly the objects that carry the component, in id order. This file pins that on the committed 2050 rules, through walls being made, handed to another player and removed.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { bodyOf } from '../../src/combat/slots';
import { hasStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';

const WALL = 'u2050.HardlineWall';
const ids = (list: readonly SimObject[]): number[] => list.map((o) => o.id);

describe('the Hardline walls the shot lookup reads', () => {
  it('are the objects of the table that carry the hardLight component, in id order, as walls are made, change hands and are removed', () => {
    const w = u2050World(1);
    const walked = (): number[] => ids(w.world.objects().filter((o) => o.components.some((c) => c.type === 'hardLight')));
    const listed = (): number[] => ids(w.world.objectsWith('hardLight'));
    expect(listed()).toEqual([]);
    expect(walked()).toEqual([]);

    const a = w.make(WALL, 1, 150, 100);
    w.make('u2050.Longbow', 2, 60, 100); // an object without the component between two walls
    const b = w.make(WALL, 1, 150, 160);
    const c = w.make(WALL, 2, 220, 100);
    w.run(2);
    expect(a.components.some((x) => x.type === 'hardLight')).toBe(true);
    expect(listed()).toEqual([a.id, b.id, c.id]);
    expect(listed()).toEqual(walked());

    expect(w.world.changeOwner(b, 2, 'capture')).toBe(true);
    expect(listed()).toEqual(walked());
    expect(listed()).toEqual([a.id, b.id, c.id]);

    bodyOf(a)!.kill(null);
    expect(w.until(() => w.world.get(a.id) === undefined, 600)).toBe(true);
    expect(listed()).toEqual(walked());
    expect(listed()).not.toContain(a.id); // the removed wall is gone from the list (the walls stand for a limited time, so the others are compared with the walk, not named)
    expect(listed().length).toBeGreaterThan(0);
    expect(w.world.objectsWith('hardLight').every((o) => !hasStatus(o.status, 'destroyed'))).toBe(true);

    const d = w.make(WALL, 1, 150, 220);
    w.run(1);
    expect(listed()).toEqual(walked());
    expect(listed()).toContain(d.id);
    expect(listed()).toEqual([...listed()].sort((x, y) => x - y));
  });
});
