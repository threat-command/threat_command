// What the placement ghost explains: who is in the way of a refused site, and which part of it (footprint, the ghost's own exit lane, the neighbour's exit lane, the supply border).
// Synthetic world (fixture:base): a WarFactory is 50 x 50 with a 30 wide exit lane in front of it (along its yaw), a Hut is 40 x 40 with none.
import { describe, expect, it } from 'vitest';
import type { BuildCheck } from '../../src';
import { explainPlacement, explainPlacementAt, isLegalToBuild } from '../../src';
import { bWorld } from '../fixtures/baseBWorld';

const FLAGS: readonly BuildCheck[] = ['noOverlap'];

function setup() {
  const b = bWorld();
  const dozer = b.place('fx.BDozer', 1, 300, 300);
  return { b, dozer };
}
const at = (x: number, y: number) => ({ x, y });

describe('placement blockers', () => {
  it('a hut inside an existing factory\'s exit lane reports that factory with kind theirLane and its lane rectangle', () => {
    const { b, dozer } = setup();
    const factory = b.place('fx.WarFactory', 1, 400, 400);
    b.run(1);
    const r = explainPlacement(b.world, dozer, 'fx.Hut', at(465, 400), 0, FLAGS);
    expect(r.code).toBe('objectsInTheWay');
    expect(r.blockers).toEqual([{ id: factory.id, kind: 'theirLane', lane: { x: 440, y: 400, yaw: 0, halfLen: 15, halfWid: 25 } }]);
    expect(r.ownLane).toBeNull(); // a hut has no lane
  });

  it('a plain footprint overlap reports the object once with kind footprint', () => {
    const { b, dozer } = setup();
    const factory = b.place('fx.WarFactory', 1, 400, 400);
    b.run(1);
    const r = explainPlacement(b.world, dozer, 'fx.Hut', at(430, 400), 0, FLAGS);
    expect(r.code).toBe('objectsInTheWay');
    expect(r.blockers).toEqual([{ id: factory.id, kind: 'footprint' }]);
  });

  it('a new factory whose own exit lane runs into a hut reports the hut with kind ownLane, and the ghost\'s lane', () => {
    const { b, dozer } = setup();
    const hut = b.place('fx.Hut', 1, 400, 400);
    b.run(1);
    const r = explainPlacement(b.world, dozer, 'fx.WarFactory', at(340, 400), 0, FLAGS);
    expect(r.code).toBe('objectsInTheWay');
    expect(r.blockers).toEqual([{ id: hut.id, kind: 'ownLane' }]);
    expect(r.ownLane).toEqual({ x: 380, y: 400, yaw: 0, halfLen: 15, halfWid: 25 });
  });

  it('turning that factory the other way clears the lane: no blockers, the lane follows the yaw', () => {
    const { b, dozer } = setup();
    b.place('fx.Hut', 1, 400, 400);
    b.run(1);
    const r = explainPlacement(b.world, dozer, 'fx.WarFactory', at(340, 400), Math.PI, FLAGS);
    expect(r.code).toBe('ok');
    expect(r.blockers).toEqual([]);
    expect(r.ownLane?.x).toBeCloseTo(300, 3);
    expect(r.ownLane?.yaw).toBeCloseTo(Math.PI, 5);
  });

  it('a clear spot reports no blockers', () => {
    const { b, dozer } = setup();
    b.place('fx.WarFactory', 1, 400, 400);
    b.run(1);
    const r = explainPlacement(b.world, dozer, 'fx.Hut', at(476, 400), 0, FLAGS);
    expect(r).toEqual({ code: 'ok', blockers: [], ownLane: null });
  });

  it('a site too close to a supply source reports it with kind supply', () => {
    const { b, dozer } = setup();
    const dock = b.place('fx.BDock', 0, 600, 400);
    b.run(1);
    const r = explainPlacement(b.world, dozer, 'fx.BUsaCenter', at(600, 525), 0, FLAGS);
    expect(r.code).toBe('tooCloseToSupplies');
    expect(r.blockers).toEqual([{ id: dock.id, kind: 'supply' }]);
  });

  it('gives the same verdict as isLegalToBuild with and without the report, and a terrain refusal names nobody', () => {
    const { b, dozer } = setup();
    b.place('fx.WarFactory', 1, 400, 400);
    b.place('fx.Hut', 1, 700, 400);
    b.run(1);
    for (const [t, x, y, yaw] of [['fx.Hut', 465, 400, 0], ['fx.Hut', 430, 400, 0], ['fx.WarFactory', 640, 400, 0], ['fx.WarFactory', 640, 400, Math.PI], ['fx.Hut', 900, 200, 0], ['fx.Hut', 5, 5, 0]] as const) {
      const r = explainPlacement(b.world, dozer, t, at(x, y), yaw, ['terrain', 'clearPath', 'noOverlap', 'shroud']);
      expect(r.code, `${t} at ${x},${y}`).toBe(isLegalToBuild(b.world, dozer, t, at(x, y), yaw, ['terrain', 'clearPath', 'noOverlap', 'shroud']));
      if (r.code !== 'objectsInTheWay' && r.code !== 'tooCloseToSupplies') expect(r.blockers).toEqual([]);
    }
    const near = explainPlacement(b.world, dozer, 'fx.Hut', at(5, 5), 0, ['terrain', 'noOverlap']);
    expect(near.code).toBe('restrictedTerrain');
    expect(near.blockers).toEqual([]);
  });

  it('explainPlacementAt answers for the player\'s dozer and says genericFailure for anyone else\'s', () => {
    const { b, dozer } = setup();
    const factory = b.place('fx.WarFactory', 1, 400, 400);
    b.run(1);
    expect(explainPlacementAt(b.world, 1, dozer.id, 'fx.Hut', at(430, 400), 0).blockers).toEqual([{ id: factory.id, kind: 'footprint' }]);
    expect(explainPlacementAt(b.world, 2, dozer.id, 'fx.Hut', at(430, 400), 0)).toEqual({ code: 'genericFailure', blockers: [], ownLane: null });
  });
});
