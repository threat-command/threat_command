// The real vision service behind snapshot v3 (plan 6.5, 9: fairness): what the encoder sends a viewer is what the service says that viewer sees, nothing
// else. The ids of hidden enemies are not in the buffer at all, fogged structures are ghosts, and the shroud grid follows the service.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { SHROUD_CLEAR, SHROUD_FOGGED, SHROUD_SHROUDED, SNAPSHOT_SIGHT_GHOST, SNAPSHOT_SIGHT_VISIBLE, createSnapshotDecoder, createSnapshotEncoder, decodeSnapshot, encodeSnapshot } from '../../src';
import { skirmishWorld } from '../fixtures/skirmishDWorld';

const move = (o: SimObject, x: number, y: number): void => {
  o.pos.x = x;
  o.pos.y = y;
};

describe('snapshot v3 behind the real vision service', () => {
  it('sends the viewer its own objects and the enemies it sees, and never the ids of the ones it does not (mutation 28)', () => {
    const sw = skirmishWorld();
    const scout = sw.create('fx.Scout', 1, 500, 500);
    const seen = sw.create('fx.Blind', 2, 620, 500);
    const hidden = sw.create('fx.Blind', 2, 1100, 1100);
    sw.step(3);
    const snap = decodeSnapshot(encodeSnapshot(sw.world, 1));
    const ids = [...snap.id];
    expect(ids).toEqual([scout.id, seen.id]);
    expect(ids).not.toContain(hidden.id);
    expect([...snap.sight]).toEqual([SNAPSHOT_SIGHT_VISIBLE, SNAPSHOT_SIGHT_VISIBLE]);
    // the other side sees only what it has: its two units, and nothing of player 1 (its units look at nothing)
    const theirs = decodeSnapshot(encodeSnapshot(sw.world, 2));
    expect([...theirs.id]).toEqual([seen.id, hidden.id]);
    // omniscient (no viewer) still has everything
    expect(decodeSnapshot(encodeSnapshot(sw.world)).count).toBe(3);
  });

  it('sends the raw buffer without the hidden id anywhere in the id array (the bytes a client could read)', () => {
    const sw = skirmishWorld();
    sw.create('fx.Scout', 1, 500, 500);
    for (let i = 0; i < 5; i++) sw.create('fx.Blind', 2, 1000 + i * 20, 1100);
    sw.step(2);
    const snap = decodeSnapshot(encodeSnapshot(sw.world, 1));
    expect(snap.count).toBe(1);
    expect(snap.id.length).toBe(1);
    expect(snap.pos.length).toBe(3);
  });

  it('sends a fogged structure as a ghost of how it stood, and the live object not at all', () => {
    const sw = skirmishWorld();
    const scout = sw.create('fx.Scout', 1, 500, 500);
    const hq = sw.create('fx.Hq', 2, 500, 560);
    sw.step(3);
    move(scout, 1100, 500);
    sw.step(152);
    const snap = decodeSnapshot(encodeSnapshot(sw.world, 1));
    const i = [...snap.id].indexOf(hq.id);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(snap.sight[i]).toBe(SNAPSHOT_SIGHT_GHOST);
    expect(snap.owner[i]).toBe(2);
    expect(snap.pos[i * 3]).toBe(500);
    expect(snap.pos[i * 3 + 1]).toBe(560);
    expect(snap.health[i]).toBe(1);
    expect(snap.templateTable[snap.template[i] as number]).toBe('fx.Hq');
  });

  it('sends the shroud grid the service reports, once, and again only when a cell changes', () => {
    const sw = skirmishWorld();
    const scout = sw.create('fx.Scout', 1, 500, 500);
    sw.step(2);
    const enc = createSnapshotEncoder();
    const dec = createSnapshotDecoder();
    const first = dec.decode(enc.encode(sw.world, 1));
    expect(first.shroud).not.toBeNull();
    const grid = sw.world.vision.grid(1);
    expect([...(first.shroud?.cells ?? [])]).toEqual([...grid.cells]);
    expect(first.shroud?.cells[12 * 30 + 12]).toBe(SHROUD_CLEAR);
    expect(first.shroud?.cells[0]).toBe(SHROUD_SHROUDED);
    sw.step(1);
    expect(dec.decode(enc.encode(sw.world, 1)).shroud).toBeNull(); // nothing changed
    move(scout, 1100, 500);
    sw.step(1);
    const moved = dec.decode(enc.encode(sw.world, 1));
    expect(moved.shroud?.cells[12 * 30 + 27]).toBe(SHROUD_CLEAR); // the new ground
    sw.step(151);
    const fogged = dec.decode(enc.encode(sw.world, 1));
    expect(fogged.shroudGrid?.cells[12 * 30 + 12]).toBe(SHROUD_FOGGED);
  });

  it('carries the defeated bit of a defeated player', () => {
    const sw = skirmishWorld();
    sw.create('fx.Hq', 1, 150, 150);
    const b = sw.create('fx.Hq', 2, 1050, 1050);
    sw.step(3);
    sw.world.enqueue({ type: 'debug.kill', player: 1, objects: [b.id] });
    sw.step(1);
    const snap = decodeSnapshot(encodeSnapshot(sw.world, 1));
    expect(snap.players[2]?.defeated).toBe(true);
    expect(snap.players[1]?.defeated).toBe(false);
  });
});
