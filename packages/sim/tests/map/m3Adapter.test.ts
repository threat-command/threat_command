// The Milestone 3 adapter on a hand-built pack (no Zero Hour data): sample placement, border, height steps,
// image orientation, cliff bits, water, placements, waypoints.

import type { MapV0 } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { fromMapPack } from '../../src/map/m3Adapter';
import { createTerrain } from '../../src/map/terrain';
import { mapProblems } from '../../src/map/mapSource';

// 5 x 4 samples with a border of 1: sample (i, j) is world (10 (i - 1), 10 (j - 1)), so the full extent is
// (-10, -10) to (30, 20). Heights: byte 10 j + i (j counted from the south), step 0.625. The image stores the north
// row first, so image row r holds j = 3 - r.
function pack() {
  const sx = 5;
  const sy = 4;
  const heights = new Uint8Array(sx * sy);
  const cliffs = new Uint8Array(sx * sy);
  for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) heights[(sy - 1 - j) * sx + i] = 10 * j + i;
  cliffs[(sy - 1 - 1) * sx + 2] = 255; // the cell with corner sample (2, 1)
  const map = {
    schema: 'gen.map/0',
    id: 'zh.fixture',
    label: null,
    grid: { samplesX: sx, samplesY: sy, cellSize: 10, heightStep: 0.625, border: 1 },
    heights: 'h.png',
    cliffs: 'c.png',
    boundaries: [[2, 1]],
    weather: 'normal',
    players: [{ name: 'Plyr1', faction: null, human: true, color: null }],
    teams: [{ name: 'team0', player: 0 }],
    startPositions: [[0, 0, 0]],
    waypoints: [{ id: 1, name: 'Marker', position: [5, 5, 0], labels: [], biDirectional: false, links: [] }],
    objects: [
      { object: 'zh.Tree', position: [10, 10, 5], angle: 1.5, team: 0, name: null, health: null, snowModels: null, nightModels: null, mirror: false, unmapped: [] },
      { object: 'zh.Rock', position: [0, 0, 0], angle: 0, team: null, name: null, health: null, snowModels: null, nightModels: null, mirror: false, unmapped: [] },
    ],
    waterAreas: [{ name: 'lake', kind: 'standing', height: 3, riverStart: null, points: [[0, 0, 3], [10, 0, 3], [10, 10, 3]] }],
    deferred: { roads: 0, bridges: 0, scorches: 0, lights: 0, unresolved: [], scriptsBytes: 0 },
    unmapped: [],
  } as unknown as MapV0;
  return { map, heights, cliffs };
}

describe('fromMapPack', () => {
  const m = fromMapPack(pack());

  it('places the sample grid with its border and the playable extent inside it', () => {
    expect(m.id).toBe('zh.fixture');
    expect(m.samples).toEqual({ x: 5, y: 4 });
    expect(m.fullExtent).toEqual({ lo: { x: -10, y: -10 }, hi: { x: 30, y: 20 } });
    expect(m.extent).toEqual({ lo: { x: 0, y: 0 }, hi: { x: 20, y: 10 } });
    expect(mapProblems(m)).toEqual([]);
  });

  // 0.625 per step; (3,2) holds byte 23 -> 14.375, and the south-west sample byte 0.
  it('reads heights with the step and the north-first image order', () => {
    expect(m.height(3, 2)).toBeCloseTo(14.375, 12);
    expect(m.height(0, 0)).toBe(0);
    expect(m.height(4, 3)).toBeCloseTo(0.625 * 34, 12);
  });

  it('reads the stored cliff bit of exactly one cell', () => {
    expect(m.cliff(2, 1)).toBe(true);
    expect(m.cliff(1, 1)).toBe(false);
    expect(m.cliff(2, 2)).toBe(false);
  });

  it('turns water areas into polygons at their height', () => {
    expect(m.water).toEqual([{ polygon: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], height: 3 }]);
  });

  // World (10,10) is sample (2,2): byte 22 -> 13.75, plus the object's stored offset 5.
  it('stands placements on the ground, with the owner of their team', () => {
    expect(m.placements[0]).toEqual({ template: 'zh.Tree', pos: { x: 10, y: 10, z: 18.75 }, yaw: 1.5, owner: 'Plyr1' });
    expect(m.placements[1]?.owner).toBeNull();
    expect(createTerrain(m).heightAt(10, 10)).toBeCloseTo(13.75, 12);
  });

  it('keeps the map waypoints and adds player1Start from the start positions', () => {
    expect(m.waypoints.map((w) => w.name)).toEqual(['Marker', 'player1Start']);
    expect(m.waypoints[1]?.pos.x).toBe(0);
  });

  it('refuses images whose size disagrees with the grid', () => {
    const p = pack();
    expect(() => fromMapPack({ ...p, heights: new Uint8Array(3) })).toThrow(/height image/);
    expect(() => fromMapPack({ ...p, cliffs: new Uint8Array(3) })).toThrow(/cliff image/);
  });
});
