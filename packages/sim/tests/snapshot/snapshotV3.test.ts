// Snapshot v3 (Milestone 6 decision M6-D5, plan 6.5; layout: src/snapshot/layout.ts): encoded for one viewing player. Hidden enemies never reach the buffer, fogged
// structures arrive as ghosts, the shroud grid is sent when it changed, and the player block carries defeated / colour / kind / difficulty.
import { describe, expect, it } from 'vitest';
import type { CellShroud, GhostObject, ObjectSight, PlayerIndex, ShroudGrid, SimObject, VictoryService, VisionService } from '../../src';
import {
  SHROUD_CLEAR, SHROUD_FOGGED, SHROUD_SHROUDED, SNAPSHOT_FLAG_AFLAME, SNAPSHOT_FLAG_SELECTABLE, SNAPSHOT_SIGHT_GHOST, SNAPSHOT_SIGHT_VISIBLE,
  compileContent, createSim, createSnapshotDecoder, createSnapshotEncoder, createVictoryService, createVisionService, decodeSnapshot, encodeSnapshot, flat, setStatus,
} from '../../src';
import { decodeRuns, encodeRuns } from '../../src/snapshot/layout';
import { fakeParts } from '../fixtures/aiFakes';
import { miniStubRuleset } from '../fixtures/mini';

/** A scriptable vision service over the phase 0 stub. */
interface Script {
  sight: (player: PlayerIndex, obj: SimObject) => ObjectSight;
  ghosts: GhostObject[];
  cells: Uint8Array;
}

function build(script: Partial<Script> = {}, victory: Partial<VictoryService> = {}, enemy: 'human' | 'hard' = 'hard') {
  const map = flat(120, 80);
  const parts = fakeParts(map);
  const content = compileContent(miniStubRuleset());
  const base = createVisionService({ map, gameData: content.gameData });
  const state: Script = { sight: () => 'visible', ghosts: [], cells: new Uint8Array(base.cellsX * base.cellsY), ...script };
  const vision: VisionService = {
    ...base,
    sightOf: state.sight as VisionService['sightOf'],
    ghosts: () => state.ghosts,
    grid: (): ShroudGrid => ({ cellsX: base.cellsX, cellsY: base.cellsY, cellSize: base.cellSize, cells: state.cells.slice() }),
  };
  const world = createSim({
    seed: 1, content, map, factories: parts.factories, debugCommands: true,
    services: { ...parts.services, vision, victory: { ...createVictoryService({ players: [] }), ...victory } },
    players: [
      { index: 1, faction: 'fx.A', color: 3, relations: [{ with: 2, relation: 'enemies' }] },
      enemy === 'hard' ? { index: 2, faction: 'fx.B', color: 5, type: 'computer', difficulty: 'hard' } : { index: 2, faction: 'fx.B', color: 5 },
    ],
  });
  parts.engine.bind(world);
  const spawn = (t: string, owner: number, x: number, y: number): SimObject => world.create(t, owner, { x, y, z: 0 }, 0);
  return { world, state, spawn, cells: base.cellsX * base.cellsY, base };
}

const ghost = (id: number, owner: number): GhostObject => ({
  id, template: compileContent(miniStubRuleset()).template('fx.Overlord')!, owner, pos: { x: 700, y: 600, z: 2 }, yaw: 1.5, health: 0.5, construction: 42,
});

describe('the viewer filter', () => {
  it('without a viewer the snapshot is omniscient: every live object, sight 0, no viewer, no shroud', () => {
    const { world, spawn } = build({ sight: () => 'hidden' });
    spawn('fx.Crusader', 1, 10, 10);
    spawn('fx.Overlord', 2, 20, 20);
    const snap = decodeSnapshot(encodeSnapshot(world));
    expect(snap.count).toBe(2);
    expect(snap.viewer).toBeNull();
    expect([...snap.sight]).toEqual([SNAPSHOT_SIGHT_VISIBLE, SNAPSHOT_SIGHT_VISIBLE]);
    expect(snap.shroud).toBeNull();
  });

  it('with a viewer, objects the vision service calls hidden or fogged are not in the buffer; the ones it calls visible are', () => {
    const hidden = new Set<number>();
    const { world, spawn } = build({ sight: (_p, o) => (hidden.has(o.id) ? 'hidden' : 'visible') });
    const mine = spawn('fx.Crusader', 1, 10, 10);
    const seen = spawn('fx.Overlord', 2, 20, 20);
    const unseen = spawn('fx.Overlord', 2, 900, 700);
    hidden.add(unseen.id);
    const buf = encodeSnapshot(world, 1);
    const snap = decodeSnapshot(buf);
    expect(snap.viewer).toBe(1);
    expect([...snap.id]).toEqual([mine.id, seen.id]);
    // nothing about the hidden object leaks: its id is nowhere in the id array and its position nowhere in the position array
    expect([...snap.id]).not.toContain(unseen.id);
    expect([...snap.pos]).not.toContain(900);
  });

  it('the viewer is told what vision says about it: a different viewer gets a different set', () => {
    const { world, spawn } = build({ sight: (p, o) => (o.owner === p ? 'visible' : 'hidden') });
    spawn('fx.Crusader', 1, 10, 10);
    spawn('fx.Overlord', 2, 20, 20);
    expect([...decodeSnapshot(encodeSnapshot(world, 1)).id]).toEqual([1]);
    expect([...decodeSnapshot(encodeSnapshot(world, 2)).id]).toEqual([2]);
    expect(decodeSnapshot(encodeSnapshot(world, 2)).viewer).toBe(2);
  });

  it('a fogged structure arrives as a ghost with the last-seen pose, health and construction, sorted among the live objects by id', () => {
    const { world, spawn, state } = build({ sight: (p, o) => (o.owner === p ? 'visible' : 'fogged') });
    spawn('fx.Crusader', 1, 10, 10); // 1
    spawn('fx.Overlord', 2, 900, 700); // 2: fogged, its live state is not sent
    spawn('fx.Crusader', 1, 30, 30); // 3
    state.ghosts = [ghost(2, 2), ghost(9, 2)]; // 9 is a structure that was destroyed while out of sight
    const snap = decodeSnapshot(encodeSnapshot(world, 1));
    expect([...snap.id]).toEqual([1, 2, 3, 9]);
    expect([...snap.sight]).toEqual([SNAPSHOT_SIGHT_VISIBLE, SNAPSHOT_SIGHT_GHOST, SNAPSHOT_SIGHT_VISIBLE, SNAPSHOT_SIGHT_GHOST]);
    expect([...snap.pos.slice(3, 6)]).toEqual([700, 600, 2]); // the ghost's pose, not the live (900, 700)
    expect(snap.yaw[1]).toBeCloseTo(1.5, 6);
    expect(snap.health[1]).toBeCloseTo(0.5, 6);
    expect(snap.construction[1]).toBe(42);
    expect(snap.flags[1]).toBe(0); // a ghost is not selectable, dead, airborne ...
    expect(snap.owner[3]).toBe(2);
    expect(snap.templateTable).toContain('fx.Overlord');
  });
});

describe('the shroud grid', () => {
  it('is sent with the first snapshot of a viewer, left out while unchanged, sent again when a cell changes or the viewer changes', () => {
    const { world, spawn, state, cells } = build();
    spawn('fx.Crusader', 1, 10, 10);
    state.cells.fill(SHROUD_SHROUDED);
    state.cells[3] = SHROUD_CLEAR;
    const enc = createSnapshotEncoder({ alwaysSendTable: true });
    const dec = createSnapshotDecoder();
    const first = dec.decode(enc.encode(world, 1));
    expect(first.shroud).not.toBeNull();
    expect(first.shroud?.cells.length).toBe(cells);
    expect([...(first.shroud as ShroudGrid).cells.slice(0, 5)]).toEqual([2, 2, 2, 0, 2]);
    expect(first.shroud?.cellSize).toBe(40);
    const same = dec.decode(enc.encode(world, 1));
    expect(same.shroud).toBeNull(); // unchanged: nothing sent
    expect(same.shroudGrid).toEqual(first.shroud); // the stateful decoder keeps the latest
    state.cells[4] = SHROUD_FOGGED;
    const changed = dec.decode(enc.encode(world, 1));
    expect(changed.shroud?.cells[4]).toBe(SHROUD_FOGGED);
    expect(dec.decode(enc.encode(world, 2)).shroud).not.toBeNull(); // another viewer starts afresh
  });

  it('a stateless decode of a buffer without the grid says null for both', () => {
    const { world } = build();
    const enc = createSnapshotEncoder({ alwaysSendTable: true });
    enc.encode(world, 1);
    const second = decodeSnapshot(enc.encode(world, 1));
    expect(second.shroud).toBeNull();
    expect(second.shroudGrid).toBeNull();
  });

  it('run-length coding round trips and rejects runs that do not add up', () => {
    const cells = Uint8Array.from([0, 0, 0, 0, 0, 1, 1, 2, 2, 2, 0]);
    const runs = encodeRuns(cells);
    expect(runs).toEqual([(0 << 24) | 5, (1 << 24) | 2, (2 << 24) | 3, (0 << 24) | 1]);
    expect([...decodeRuns(runs, cells.length)]).toEqual([...cells]);
    expect(() => decodeRuns(runs, cells.length + 1)).toThrow(/cover/);
    expect(() => decodeRuns(runs, cells.length - 1)).toThrow(/longer/);
    expect(() => decodeRuns([(3 << 24) | 1], 1)).toThrow(/state 3/);
    expect(encodeRuns(new Uint8Array(0))).toEqual([]);
  });

  it('a grid of thousands of cells compresses: a uniform grid is one run', () => {
    const { world, cells } = build();
    expect(cells).toBeGreaterThan(100);
    const buf = encodeSnapshot(world, 1);
    expect(buf.byteLength).toBeLessThan(40 + 20 + 16 + 4 + 32 * 3 + 44 + 8 + 24); // header, the name table, one run, three player blocks and their extras, no objects
    expect(decodeSnapshot(buf).shroud?.cells.every((c) => c === SHROUD_CLEAR)).toBe(true);
  });
});

describe('the player block', () => {
  it('carries defeated, colour, kind and difficulty; the neutral player and a human are "human" with no difficulty', () => {
    const { world } = build({}, { isDefeated: (p) => p === 2 });
    const snap = decodeSnapshot(encodeSnapshot(world, 1));
    expect(snap.players).toHaveLength(3);
    expect(snap.players[0]).toMatchObject({ defeated: false, kind: 'human', difficulty: null });
    expect(snap.players[1]).toMatchObject({ defeated: false, color: 3, kind: 'human', difficulty: null });
    expect(snap.players[2]).toMatchObject({ defeated: true, color: 5, kind: 'ai', difficulty: 'hard' });
  });

  it('a computer player without a difficulty (an inert opponent) is not an AI', () => {
    const { world } = build({}, {}, 'human');
    const player = world.players[2];
    expect(player?.type).toBe('human');
    expect(decodeSnapshot(encodeSnapshot(world)).players[2]).toMatchObject({ kind: 'human', difficulty: null });
  });

  it('every difficulty has its own code', () => {
    for (const d of ['easy', 'normal', 'hard'] as const) {
      const map = flat(10, 10);
      const parts = fakeParts(map);
      const w = createSim({
        seed: 1, content: compileContent(miniStubRuleset()), map, factories: parts.factories, services: parts.services,
        players: [{ index: 1, faction: 'fx.A', color: 1, type: 'computer', difficulty: d }],
      });
      expect(decodeSnapshot(encodeSnapshot(w)).players[1]?.difficulty).toBe(d);
    }
  });
});

describe('object flags and stealth', () => {
  it('sets the aflame flag from the status, and the viewer\'s own stealthed objects translucent', () => {
    const { world, spawn } = build();
    const a = spawn('fx.Crusader', 1, 10, 10);
    const e = spawn('fx.Overlord', 2, 20, 20);
    setStatus(a.status, 'aflame');
    setStatus(a.status, 'stealthed');
    setStatus(e.status, 'stealthed');
    const snap = decodeSnapshot(encodeSnapshot(world, 1));
    expect(snap.flags[0]).toBe(SNAPSHOT_FLAG_SELECTABLE | SNAPSHOT_FLAG_AFLAME);
    expect([...snap.stealthOpacity]).toEqual([128, 0]); // an enemy's stealth is not drawn translucent for the viewer
    expect([...decodeSnapshot(encodeSnapshot(world)).stealthOpacity]).toEqual([0, 0]); // no viewer, no friendly
  });

  it('the world hash is unchanged by encoding', () => {
    const { world, spawn } = build();
    spawn('fx.Crusader', 1, 10, 10);
    const before = world.hash();
    encodeSnapshot(world, 1);
    encodeSnapshot(world);
    expect(world.hash()).toBe(before);
  });
});
