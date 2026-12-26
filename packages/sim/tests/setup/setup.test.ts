// Map objects and the skirmish start (Milestone 5 WP-D; plan 3.9, 6.13; docs/components/setup.md). Synthetic: `fixture:base`
// plus the WP-D templates of tests/fixtures/baseD.ts. Expected numbers are typed by hand from the fixture's geometry and EA's rules
// (GameLogic.cpp:548-610), never read back from a sim run.
import { describe, expect, it } from 'vitest';
import { CONSTRUCTION_COMPLETE, compileContent, createSim, flat, realParts, skirmishPlayerSetups, spawnMapObjects, startSkirmish } from '../../src';
import type { Component, MapPlacement, MapSource, MapWaypoint, ObjectId, World } from '../../src';
import { geomCollides } from '../../src/construction/geom';
import { makeContent, makeWorld } from '../fixtures/core';
import { baseDRuleset } from '../fixtures/baseD';

const GROUND = 5;
const content = compileContent(baseDRuleset());

const wp = (name: string, x: number, y: number): MapWaypoint => ({ name, pos: { x, y, z: GROUND } });
const place = (template: string, x: number, y: number, owner: string | null = null): MapPlacement => ({ template, pos: { x, y, z: GROUND }, yaw: 0.5, owner });

/** A 1,200 x 800 map at height 5 with two start positions and the given extras. */
function mapWith(waypoints: readonly MapWaypoint[], placements: readonly MapPlacement[] = []): MapSource {
  return { ...flat(120, 80, GROUND), waypoints, placements };
}

function worldOn(map: MapSource, slots = [{ index: 1, faction: 'fx.FactionD', color: 1 }, { index: 2, faction: 'fx.FactionUsa', color: 2 }]): World {
  const parts = realParts(map, content);
  const w = createSim({
    seed: 1, content: parts.content ?? content, map, players: skirmishPlayerSetups(content, slots), factories: parts.factories, services: parts.services, debugCommands: true,
  });
  parts.bind?.(w);
  return w;
}

const STARTS = [wp('player1Start', 300, 300), wp('player2Start', 900, 500)];

describe('spawnMapObjects (plan 6.13, M5-D6)', () => {
  const placements = [
    place('fx.Tree', 10, 10), place('fx.Tree', 20, 10), place('fx.Ambient', 30, 10),
    place('fx.SupplyDock', 100, 100), place('fx.SupplyDock', 200, 100),
    place('fx.Bunker', 300, 100, 'Civilian'),
    place('fx.GunBoat', 400, 100),
    place('fx.Ranger', 500, 100, 'Plyr1'),
    place('fx.NoSuchTemplate', 600, 100),
  ];
  const map = mapWith(STARTS, placements);

  it('SM1: creates structures, supply sources, units and boats; leaves trees and ambient markers to the client; counts both', () => {
    const w = worldOn(map);
    const r = spawnMapObjects(w, map);
    expect(r.created).toHaveLength(5);
    expect(r.byKind).toEqual({ supplySource: 2, structure: 1, boat: 1, infantry: 1 });
    expect(w.objects().map((o) => o.template.id).sort()).toEqual(['fx.Bunker', 'fx.GunBoat', 'fx.Ranger', 'fx.SupplyDock', 'fx.SupplyDock']);
  });

  it('SM2: scenery is reported by the first kind of its template, a template the ruleset lacks as `unknown`', () => {
    const r = spawnMapObjects(worldOn(map), map);
    // two trees and one ambient marker all list `immobile` first; one template is not in the ruleset
    expect(r.skipped).toEqual({ immobile: 3, unknown: 1 });
  });

  it('SM3: objects are complete, on the placement position and yaw, and neutral unless the owner name maps to a player', () => {
    const w = worldOn(map);
    const r = spawnMapObjects(w, map, { owners: new Map([['Plyr1', 1]]) });
    const byTemplate = (t: string): ObjectId[] => r.created.filter((id) => w.get(id)?.template.id === t);
    const ranger = w.get(byTemplate('fx.Ranger')[0] as ObjectId)!;
    const bunker = w.get(byTemplate('fx.Bunker')[0] as ObjectId)!;
    expect([ranger.owner, bunker.owner]).toEqual([1, 0]);
    expect([ranger.pos.x, ranger.pos.y, ranger.pos.z, ranger.yaw]).toEqual([500, 100, GROUND, 0.5]);
    for (const id of r.created) expect(w.get(id)?.constructionPercent).toBe(CONSTRUCTION_COMPLETE);
  });

  it('SM4: without an owners map every placement is neutral, whatever name it carries', () => {
    const w = worldOn(map);
    const r = spawnMapObjects(w, map);
    expect(r.created.map((id) => w.get(id)?.owner)).toEqual([0, 0, 0, 0, 0]);
  });

  it('SM5: runs the create modules` onBuildComplete once per created object (EA placeObjectAtPosition / GameLogic.cpp:527)', () => {
    const built: string[] = [];
    const probe = {
      type: 'test.probe', phase: 'normal' as const, status: 'ported' as const,
      create: (obj: { template: { id: string } }): Component => ({ type: 'test.probe', key: 'p', update: () => Number.POSITIVE_INFINITY, onBuildComplete: () => void built.push(obj.template.id), writeHash: () => {} }),
    };
    const c = makeContent([{ id: 'a', kinds: ['structure'], components: [{ type: 'test.probe', key: 'p', config: {} }] }, { id: 'tree', kinds: ['shrubbery'], components: [{ type: 'test.probe', key: 'p', config: {} }] }]);
    const w = makeWorld({ content: c, factories: [probe as never] } as never);
    spawnMapObjects(w, mapWith([], [place('a', 1, 1), place('tree', 2, 2), place('a', 3, 3)]));
    expect(built).toEqual(['a', 'a']);
  });
});

describe('startSkirmish (plan 3.9, EA GameLogic.cpp:548-610)', () => {
  // fx.BigHq is a 30 x 40 x 0 box: bounding-sphere radius sqrt(900 + 1600) = 50, so the start ring is 35 .. 65 around the anchor
  // (the start position moved half the radius, 25, toward -y).
  const RING = { min: 35, max: 65 };
  const map = mapWith(STARTS);

  it('SK1: the start building stands on the start waypoint at ground height, complete, owned by the player', () => {
    const w = worldOn(map);
    const [s1] = startSkirmish(w, [{ player: 1, faction: 'fx.FactionD', start: 1 }]);
    const hq = w.get(s1!.building as ObjectId)!;
    expect(hq.template.id).toBe('fx.BigHq');
    expect([hq.owner, hq.pos.x, hq.pos.y, hq.pos.z, hq.yaw]).toEqual([1, 300, 300, GROUND, 0]);
    expect(hq.constructionPercent).toBe(CONSTRUCTION_COMPLETE);
  });

  it('SK2: each starting unit stands 0.7 - 1.3 x the building radius from the anchor (half a radius south of the start), none on another', () => {
    const w = worldOn(map);
    const [s1] = startSkirmish(w, [{ player: 1, faction: 'fx.FactionD', start: 1 }]);
    expect(s1!.units).toHaveLength(3);
    const units = s1!.units.map((id) => w.get(id)!);
    for (const u of units) {
      expect(u.template.id).toBe('fx.Dozer');
      const d = Math.hypot(u.pos.x - 300, u.pos.y - (300 - 25));
      expect(d).toBeGreaterThanOrEqual(RING.min - 0.01);
      expect(d).toBeLessThanOrEqual(RING.max + 0.01);
      expect(u.pos.z).toBe(GROUND);
      expect(u.constructionPercent).toBe(CONSTRUCTION_COMPLETE);
    }
    for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
      expect(Math.hypot(units[i]!.pos.x - units[j]!.pos.x, units[i]!.pos.y - units[j]!.pos.y), `units ${i} and ${j}`).toBeGreaterThan(5 + Math.min(units[i]!.geometry.majorRadius, units[i]!.geometry.minorRadius)); // the 5-unit probe sphere of findPositionAround clears the unit placed before it
    }
  });

  it('SK2b: no starting unit stands with its own footprint inside the start building or another unit, whichever start angle the random draw gives (60 seeds)', () => {
    // EA probes each ring sample with a sphere of radius 5, so a 24 x 16 dozer can stand with its centre clear of the 60 x 80 headquarters and its box 7 units inside it:
    // the pathfinder then sees it standing in blocked cells and never moves it (Tournament Plains, USA start 1). The seeds below include ones whose first answer overlaps.
    let overlapping = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const slots = [{ index: 1, faction: 'fx.FactionD', color: 1 }, { index: 2, faction: 'fx.FactionUsa', color: 2 }];
      const parts = realParts(map, content);
      const w = createSim({ seed, content: parts.content ?? content, map, players: skirmishPlayerSetups(content, slots), factories: parts.factories, services: parts.services, debugCommands: true });
      parts.bind?.(w);
      const [s1] = startSkirmish(w, [{ player: 1, faction: 'fx.FactionD', start: 1 }]);
      const all = [s1!.building as ObjectId, ...s1!.units].map((id) => w.get(id)!);
      expect(s1!.units.length, `seed ${seed}`).toBe(3);
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const a = all[i]!;
        const b = all[j]!;
        if (geomCollides(a.pos.x, a.pos.y, a.geometry, a.yaw, b.pos.x, b.pos.y, b.geometry, b.yaw)) overlapping++;
      }
    }
    expect(overlapping).toBe(0);
  });

  it('SK3: a Player_<n>_Rally waypoint replaces the anchor', () => {
    const w = worldOn(mapWith([...STARTS, wp('Player_2_Rally', 800, 700)]));
    const [s2] = startSkirmish(w, [{ player: 2, faction: 'fx.FactionD', start: 2 }]);
    for (const id of s2!.units) {
      const u = w.get(id)!;
      const d = Math.hypot(u.pos.x - 800, u.pos.y - 700);
      expect(d).toBeGreaterThanOrEqual(RING.min - 0.01);
      expect(d).toBeLessThanOrEqual(RING.max + 0.01);
    }
  });

  it('SK4: players are processed in the order given and each gets its own faction`s building and units', () => {
    const w = worldOn(map);
    const started = startSkirmish(w, [{ player: 2, faction: 'fx.FactionUsa', start: 2 }, { player: 1, faction: 'fx.FactionD', start: 1 }]);
    expect(started.map((s) => s.player)).toEqual([2, 1]);
    expect(w.get(started[0]!.building as ObjectId)?.template.id).toBe('fx.CommandCenter');
    expect(w.get(started[0]!.building as ObjectId)?.pos.x).toBe(900);
    expect(started[0]!.units).toHaveLength(1);
    expect(started[1]!.units).toHaveLength(3);
  });

  it('SK5: a faction with no starting building places nothing (EA returns before the units)', () => {
    const w = worldOn(map, [{ index: 1, faction: 'fx.FactionNoHq', color: 1 }]);
    expect(startSkirmish(w, [{ player: 1, faction: 'fx.FactionNoHq', start: 1 }])).toEqual([{ player: 1, building: null, units: [] }]);
    expect(w.objects()).toHaveLength(0);
  });

  it('SK6: an unknown faction and a missing start position are errors that name them', () => {
    const w = worldOn(map);
    expect(() => startSkirmish(w, [{ player: 1, faction: 'fx.Nobody', start: 1 }])).toThrow(/unknown faction "fx\.Nobody"/);
    expect(() => startSkirmish(w, [{ player: 1, faction: 'fx.FactionD', start: 3 }])).toThrow(/no start position 3/);
  });

  it('SK7: runs onBuildComplete for the building and every unit (the start building is built, not under construction)', () => {
    const built: string[] = [];
    const probe = {
      type: 'test.probe', phase: 'normal' as const, status: 'ported' as const,
      create: (obj: { template: { id: string } }): Component => ({ type: 'test.probe', key: 'p', update: () => Number.POSITIVE_INFINITY, onBuildComplete: () => void built.push(obj.template.id), writeHash: () => {} }),
    };
    const probed = compileContent({
      ...baseDRuleset(),
      objects: (baseDRuleset().objects ?? []).map((o) => (o.id === 'fx.BigHq' || o.id === 'fx.Dozer' ? { ...o, components: [...(o.components ?? []), { key: 'p', type: 'test.probe', config: {} }] } : o)),
    });
    const parts = realParts(map, probed);
    const w = createSim({ seed: 1, content: parts.content ?? probed, map, players: skirmishPlayerSetups(probed, [{ index: 1, faction: 'fx.FactionD', color: 1 }]), factories: [...(parts.factories ?? []), probe], services: parts.services });
    parts.bind?.(w);
    startSkirmish(w, [{ player: 1, faction: 'fx.FactionD', start: 1 }]);
    expect(built.sort()).toEqual(['fx.BigHq', 'fx.Dozer', 'fx.Dozer', 'fx.Dozer']);
  });
});

describe('skirmishPlayerSetups', () => {
  const slots = [{ index: 1, faction: 'fx.FactionD', color: 1, type: 'human' as const }, { index: 2, faction: 'fx.FactionUsa', color: 2 }, { index: 3, faction: 'fx.FactionChina', color: 3, type: 'computer' as const }];

  it('SP1: start money is the game setup`s default cash (10,000 in the fixture) plus the faction`s own start money', () => {
    const setups = skirmishPlayerSetups(content, slots);
    expect(setups.map((s) => s.money)).toEqual([10250, 10000, 10000]);
    expect(skirmishPlayerSetups(content, slots, 2500).map((s) => s.money)).toEqual([2750, 2500, 2500]);
  });

  it('SP2: every player is an enemy of every other, and a world built from the setups agrees', () => {
    const setups = skirmishPlayerSetups(content, slots);
    expect(setups[0]!.relations).toEqual([{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }]);
    const w = worldOn(mapWith(STARTS), slots);
    expect([w.relationship(1, 2), w.relationship(2, 3), w.relationship(3, 1), w.relationship(1, 1)]).toEqual(['enemies', 'enemies', 'enemies', 'allies']);
    expect(w.players[1]?.money).toBe(10250);
    expect(w.players[3]?.type).toBe('computer');
  });
  it('SP3: a slot\'s starting player upgrades (a game\'s skirmish mode) are owned from tick 0 by that player only; a slot that names none owns none and its setup has no upgrades field', () => {
    const withUp = [{ ...slots[0]!, upgrades: ['fx.Upgrade_A'] }, slots[1]!, { ...slots[2]!, upgrades: ['fx.Upgrade_A', 'fx.Upgrade_B'] }, ];
    const setups = skirmishPlayerSetups(content, withUp);
    expect(setups.map((s) => s.upgrades)).toEqual([['fx.Upgrade_A'], undefined, ['fx.Upgrade_A', 'fx.Upgrade_B']]);
    expect('upgrades' in (setups[1] as object)).toBe(false);
    expect('upgrades' in (skirmishPlayerSetups(content, [{ ...slots[0]!, upgrades: [] }])[0] as object)).toBe(false);
    const w = worldOn(mapWith(STARTS), withUp);
    expect([1, 2, 3].map((p) => [...(w.players[p]?.upgrades ?? [])].sort())).toEqual([['fx.Upgrade_A'], [], ['fx.Upgrade_A', 'fx.Upgrade_B']]);
  });
});
