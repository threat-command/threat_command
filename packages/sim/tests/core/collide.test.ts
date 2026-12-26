// The collide pass in the partition step (Milestone 5 phase 0, decision M5-D10, mutation 2 of plan 11.1;
// docs/components/collide.md): movers against the 2D bounding circles they overlap, both sides, mover first.
import { describe, expect, it } from 'vitest';
import type { Component, ComponentFactory, SimObject, World } from '../../src';
import { setStatus } from '../../src';
import { makeWorld } from '../fixtures/core';

/** `test.collider` records `<self>-><other>` in `log`; `test.mover` walks +dx per tick. */
function factories(log: string[]): ComponentFactory[] {
  return [
    {
      type: 'test.collider',
      phase: 'normal',
      status: 'ported',
      create(obj): Component {
        return { type: 'test.collider', key: 'c', onCollide: (_ctx, other) => void log.push(`${obj.id}->${other.id}`), writeHash: () => {} };
      },
    },
    {
      type: 'test.mover',
      phase: 'normal',
      status: 'ported',
      create(obj, config): Component {
        const dx = (config as { dx: number }).dx;
        return { type: 'test.mover', key: 'm', update: () => ((obj.pos.x += dx), 1), writeHash: () => {} };
      },
    },
  ];
}

const TEMPLATES = [
  { id: 'still', components: [{ type: 'test.collider', key: 'c', config: {} }] },
  { id: 'walker', components: [{ type: 'test.mover', key: 'm', config: { dx: 1 } }] },
  { id: 'walkerCollider', components: [{ type: 'test.mover', key: 'm', config: { dx: 1 } }, { type: 'test.collider', key: 'c', config: {} }] },
  { id: 'plain', components: [] },
];

function setup() {
  const log: string[] = [];
  const w = makeWorld({ templates: TEMPLATES, factories: factories(log) });
  return { w, log };
}
const at = (w: World, t: string, x: number, y = 100): SimObject => w.create(t, 1, { x, y, z: 0 }, 0);

describe('the collide pass', () => {
  it('dispatches nothing while the circles are apart; on the tick they overlap it calls both sides, the mover first', () => {
    const { w, log } = setup();
    const still = at(w, 'still', 100);
    const walker = at(w, 'walkerCollider', 60);
    // circle radii 17 + 17 = 34: they overlap when |dx| < 34, i.e. once the walker is at x > 66
    for (let i = 0; i < 6; i++) w.step();
    expect(walker.pos.x).toBe(66);
    expect(log).toEqual([]); // 66 apart-by-34 exactly: not overlapping yet (strict)
    w.step();
    expect(walker.pos.x).toBe(67);
    expect(log).toEqual([`${walker.id}->${still.id}`, `${still.id}->${walker.id}`]); // mover first, then the other side
  });

  it('calls only the side that has a collide component when the other has none', () => {
    const { w, log } = setup();
    const still = at(w, 'still', 100);
    const walker = at(w, 'walker', 90);
    w.step();
    expect(log).toEqual([`${still.id}->${walker.id}`]);
  });

  it('dispatches nothing for objects without any onCollide component', () => {
    const { w, log } = setup();
    at(w, 'plain', 100);
    at(w, 'walker', 90);
    w.step();
    expect(log).toEqual([]);
  });

  it('a pair of movers is dispatched once, from the lower id, in ascending id order', () => {
    const { w, log } = setup();
    const a = at(w, 'walkerCollider', 100);
    const b = at(w, 'walkerCollider', 110);
    w.step();
    expect(log).toEqual([`${a.id}->${b.id}`, `${b.id}->${a.id}`]);
  });

  it('visits the overlapping objects of a mover in ascending id', () => {
    const { w, log } = setup();
    const s1 = at(w, 'still', 100);
    const s2 = at(w, 'still', 100, 105);
    const walker = at(w, 'walker', 95);
    w.step();
    expect(log).toEqual([`${s1.id}->${walker.id}`, `${s2.id}->${walker.id}`]);
  });

  it('skips immobile movers, noCollisions on either side, and contained objects', () => {
    const { w, log } = setup();
    const still = at(w, 'still', 100);
    const immobile = at(w, 'walker', 95);
    setStatus(immobile.status, 'immobile');
    w.step();
    expect(log).toEqual([]); // an immobile object is never the moving side (it still moved here)
    setStatus(immobile.status, 'immobile', false);
    setStatus(still.status, 'noCollisions');
    w.step();
    expect(log).toEqual([]);
    setStatus(still.status, 'noCollisions', false);
    still.containedBy = 99;
    w.step();
    expect(log).toEqual([]);
    still.containedBy = null;
    w.step();
    expect(log).toEqual([`${still.id}->${immobile.id}`]);
  });

  it('does not dispatch for objects that did not move this tick', () => {
    const { w, log } = setup();
    at(w, 'still', 100);
    at(w, 'still', 105);
    w.step();
    expect(log).toEqual([]); // both stationary: nobody moved
  });
});
