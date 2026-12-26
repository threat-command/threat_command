// The world's lists of objects by owner, by template and by component type (core/objectLists.ts; docs plan A6). A list is derived state, so the bug the design invites is a list that goes stale:
// each list must hold exactly what a filter on `world.objects()` gives, in the same (ascending id) order, after a create, a destroy, an owner change and a save/load round trip.
import { describe, expect, it } from 'vitest';
import type { SimObject, World } from '../../src';
import { bodyOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const ids = (list: readonly SimObject[]): number[] => list.map((o) => o.id);

/** Every list the world gives, against the plain filter of its object table. */
function expectListsMatchFilters(world: World): void {
  const all = world.objects();
  for (const owner of [0, 1, 2, 3]) expect(ids(world.objectsOf(owner))).toEqual(ids(all.filter((o) => o.owner === owner)));
  for (const t of new Set([...all.map((o) => o.template.id), 'u2050.NoSuchTemplate'])) expect(ids(world.objectsOfTemplate(t))).toEqual(ids(all.filter((o) => o.template.id === t)));
  const types = new Set(['noSuchComponent']);
  for (const o of all) for (const c of o.components) types.add(c.type);
  for (const t of types) expect(ids(world.objectsWith(t))).toEqual(ids(all.filter((o) => o.components.some((c) => c.type === t))));
}

/** Asks every list once, so each one is built and has to be kept right from here on (a list nobody asked for is built fresh, which proves nothing). */
function warm(world: World): void {
  expectListsMatchFilters(world);
}

function scene(): { w: U2050World; hub: SimObject; node: SimObject; tank: SimObject } {
  const w = u2050World(1);
  const hub = w.make('u2050.CommandHub', ARGENT, 600, 500);
  const node = w.make('u2050.Hush', KILN, 1600, 500);
  const tank = w.make('u2050.Longbow', ARGENT, 600, 620);
  w.make('u2050.Longbow', KILN, 1500, 620);
  w.run(2);
  return { w, hub, node, tank };
}

describe('the object lists', () => {
  it('hold the objects of a world that was never changed since they were asked for', () => {
    const { w } = scene();
    expectListsMatchFilters(w.world);
    expect(w.world.objectsOf(ARGENT).length).toBeGreaterThan(1);
    expect(w.world.objectsWith('aura').length).toBeGreaterThan(0);
    expect(w.world.objectsOfTemplate('u2050.Longbow')).toHaveLength(2);
  });

  it('follow a create, in ascending id, for an owner, a template and each component type of the new object', () => {
    const { w } = scene();
    warm(w.world);
    const made = w.make('u2050.Longbow', ARGENT, 640, 640);
    expect(ids(w.world.objectsOf(ARGENT)).at(-1)).toBe(made.id);
    expect(ids(w.world.objectsOfTemplate('u2050.Longbow')).at(-1)).toBe(made.id);
    expect(ids(w.world.objectsWith('weapons')).at(-1)).toBe(made.id);
    w.make('u2050.Hush', ARGENT, 700, 700);
    expectListsMatchFilters(w.world);
    expect(w.world.objectsWith('aura').filter((o) => o.owner === ARGENT)).toHaveLength(2); // the Hub's own aura and the new Hush
  });

  it('follow a destroy: a killed object is gone from every list once the tick that removes it ends', () => {
    const { w, node, tank } = scene();
    warm(w.world);
    bodyOf(tank)!.kill(null);
    bodyOf(node)!.kill(null);
    w.run(40);
    expect(w.world.get(tank.id)).toBeUndefined();
    expect(w.world.objectsOf(ARGENT).includes(tank)).toBe(false);
    expect(w.world.objectsOfTemplate('u2050.Hush').includes(node)).toBe(false);
    expect(w.world.objectsWith('aura').includes(node)).toBe(false);
    expectListsMatchFilters(w.world);
  });

  it('follow an owner change, including a hand-over to the neutral player, and keep ascending id order in the new owner\'s list', () => {
    const { w, tank } = scene();
    const other = w.make('u2050.Longbow', KILN, 900, 900); // a higher id than `tank`
    warm(w.world);
    expect(w.world.changeOwner(other, ARGENT, 'capture')).toBe(true);
    expect(w.world.changeOwner(tank, KILN, 'capture')).toBe(true); // a lower id than every Kiln object made after it
    expectListsMatchFilters(w.world);
    expect(w.world.objectsOf(KILN).includes(tank)).toBe(true);
    expect(w.world.objectsOf(ARGENT).includes(tank)).toBe(false);
    expect(w.world.changeOwner(other, 0, 'capture')).toBe(true);
    expectListsMatchFilters(w.world);
    expect(w.world.objectsOf(0).includes(other)).toBe(true);
  });

  it('are right after a save/load round trip into a world that already had its lists built', () => {
    const { w, hub, tank } = scene();
    w.world.changeOwner(tank, KILN, 'capture');
    bodyOf(hub)!.kill(null);
    w.run(40);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const fresh = u2050World(1);
    fresh.make('u2050.Longbow', KILN, 100, 100); // the fresh world holds other objects, and its lists are built on them
    warm(fresh.world);
    fresh.world.restore(saved as never);
    expect(fresh.world.hash()).toBe(w.world.hash());
    expectListsMatchFilters(fresh.world);
    expect(ids(fresh.world.objectsOf(KILN))).toEqual(ids(w.world.objectsOf(KILN)));
    // and they keep following after the load
    fresh.make('u2050.Longbow', ARGENT, 650, 650);
    bodyOf(fresh.world.objectsOf(KILN)[0] as SimObject)!.kill(null);
    fresh.run(40);
    expectListsMatchFilters(fresh.world);
  });
});
