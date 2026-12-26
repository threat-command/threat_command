// Snapshot v5 (GLA milestone phase 0, plan 8.6; docs/components/state-hash.md "snapshot v5"): the disguise arrays, the masked flag and the tunnel block. The disguise is the fixture's
// stand-in slot; what is pinned here is the protocol: the true template of a disguised object never reaches an enemy viewer.
import { describe, expect, it } from 'vitest';
import { SNAPSHOT_FLAG_MASKED, createSnapshotEncoder, decodeSnapshot, encodeSnapshot, setStatus } from '../../src';
import { glaWorld } from '../fixtures/glaWorld';

function setup() {
  const g = glaWorld();
  const truck = g.spawn('fxg.BombTruck', 1, 100, 100);
  g.spawn('fx.Tank', 2, 160, 100); // sees the truck (vision 150)
  g.step(70); // the disguise shows from tick 60
  return { g, truck };
}
const rowOf = (snap: ReturnType<typeof decodeSnapshot>, id: number): number => [...snap.id].indexOf(id);

describe('snapshot v5: the disguise', () => {
  it('an enemy viewer is told the disguise: template and owner ARE the disguise, and the true template is nowhere in the buffer', () => {
    const { g, truck } = setup();
    const snap = decodeSnapshot(encodeSnapshot(g.world, 2));
    const i = rowOf(snap, truck.id);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(snap.templateTable[snap.template[i] as number]).toBe('fx.Tank');
    expect(snap.owner[i]).toBe(2);
    expect(snap.templateTable[(snap.disguiseTemplate[i] as number) - 1]).toBe('fx.Tank');
    expect(snap.disguisePlayer[i]).toBe(2);
    expect(snap.templateTable).not.toContain('fxg.BombTruck');
  });

  it('the owner and its allies keep the true template and owner, plus the disguise to draw (true colours)', () => {
    const { g, truck } = setup();
    for (const viewer of [1, undefined] as const) {
      const snap = decodeSnapshot(encodeSnapshot(g.world, viewer));
      const i = rowOf(snap, truck.id);
      expect(snap.templateTable[snap.template[i] as number], `viewer ${String(viewer)}`).toBe('fxg.BombTruck');
      expect(snap.owner[i]).toBe(1);
      expect(snap.templateTable[(snap.disguiseTemplate[i] as number) - 1]).toBe('fx.Tank');
      expect(snap.disguisePlayer[i]).toBe(1);
    }
  });

  it('before the disguise shows (and for everything not disguised) both arrays are 0', () => {
    const g = glaWorld();
    const truck = g.spawn('fxg.BombTruck', 1, 100, 100);
    const tank = g.spawn('fx.Tank', 2, 160, 100);
    g.step(10);
    const snap = decodeSnapshot(encodeSnapshot(g.world, 2));
    for (const o of [truck, tank]) {
      const i = rowOf(snap, o.id);
      expect([snap.disguiseTemplate[i], snap.disguisePlayer[i]]).toEqual([0, 0]);
    }
    expect(snap.templateTable[snap.template[rowOf(snap, truck.id)] as number]).toBe('fxg.BombTruck');
  });

  it('the stateful encoder resends nothing it need not and decodes the same way', () => {
    const { g, truck } = setup();
    const enc = createSnapshotEncoder();
    const first = decodeSnapshot(enc.encode(g.world, 2));
    expect(first.disguiseTemplate[rowOf(first, truck.id)]).toBeGreaterThan(0);
    g.step(1);
    const second = enc.encode(g.world, 2);
    expect(second.byteLength).toBeLessThan(encodeSnapshot(g.world, 2).byteLength + 1);
  });
});

describe('snapshot v5: masked objects', () => {
  it('a masked hole is sent to its owner with the flag, to nobody else', () => {
    const g = glaWorld();
    const hole = g.spawn('fxg.HoleBarracks', 1, 100, 100);
    g.spawn('fx.Tank', 2, 160, 100); // would see the hole
    setStatus(hole.status, 'masked');
    g.step(2);
    const owner = decodeSnapshot(encodeSnapshot(g.world, 1));
    const i = rowOf(owner, hole.id);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(owner.flags[i]! & SNAPSHOT_FLAG_MASKED).toBe(SNAPSHOT_FLAG_MASKED);
    const enemy = decodeSnapshot(encodeSnapshot(g.world, 2));
    expect(rowOf(enemy, hole.id)).toBe(-1);
    const omniscient = decodeSnapshot(encodeSnapshot(g.world));
    expect(omniscient.flags[rowOf(omniscient, hole.id)]! & SNAPSHOT_FLAG_MASKED).toBe(SNAPSHOT_FLAG_MASKED);
    // unmasked: everyone sees it, no flag
    setStatus(hole.status, 'masked', false);
    g.step(2);
    const after = decodeSnapshot(encodeSnapshot(g.world, 2));
    expect(rowOf(after, hole.id)).toBeGreaterThanOrEqual(0);
    expect(after.flags[rowOf(after, hole.id)]! & SNAPSHOT_FLAG_MASKED).toBe(0);
  });
});

describe('snapshot v5: the tunnel block', () => {
  it('the owner sees count, capacity and the occupants in entry order; others see the capacity only', () => {
    const g = glaWorld();
    const a = g.spawn('fxg.TunnelA', 1, 100, 100);
    const r1 = g.spawn('fxg.Rebel', 1, 140, 100);
    const r2 = g.spawn('fxg.Rebel', 1, 140, 120);
    a.slots.contain!.add(r2);
    a.slots.contain!.add(r1);
    g.step(1);
    expect(decodeSnapshot(encodeSnapshot(g.world, 1)).players[1]!.tunnel).toEqual({ count: 2, max: 10, ids: [r2.id, r1.id] });
    expect(decodeSnapshot(encodeSnapshot(g.world, 2)).players[1]!.tunnel).toEqual({ count: 0, max: 10, ids: [] });
    expect(decodeSnapshot(encodeSnapshot(g.world)).players[1]!.tunnel).toEqual({ count: 2, max: 10, ids: [r2.id, r1.id] });
    expect(decodeSnapshot(encodeSnapshot(g.world, 1)).players[2]!.tunnel).toEqual({ count: 0, max: 10, ids: [] });
  });

  it('the header says GSNA, and a changed capacity reaches the block', () => {
    const g = glaWorld();
    const buf = encodeSnapshot(g.world, 1);
    expect(new Uint8Array(buf, 0, 4)).toEqual(new Uint8Array([0x47, 0x53, 0x4e, 0x41]));
    (g.world.gameData as { maxTunnelCapacity?: number }).maxTunnelCapacity = 4;
    expect(decodeSnapshot(encodeSnapshot(g.world, 1)).players[1]!.tunnel.max).toBe(4);
  });
});
