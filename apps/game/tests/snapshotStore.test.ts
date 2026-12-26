import { describe, expect, it } from 'vitest';
import { CONDITION_WORDS } from '@threat-command/packs/sim';
import type { PlayerBlock, Snapshot } from '@threat-command/sim';
import { blendPose, lerp, lerpAngle, SnapshotStore } from '../src/sim/snapshotStore';
import type { Pose } from '../src/sim/snapshotStore';

const pose = (id: number, x: number, yaw = 0): Pose => ({
  id, template: 't', owner: 1, x, y: 0, z: 0, yaw, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(CONDITION_WORDS), health: 1, veterancy: 'regular', dead: false, airborne: false,
  construction: -1, underpowered: false, contained: false, selectable: true,
});

function snapshot(tick: number, objects: { id: number; x: number; cond?: number; construction?: number; flags?: number }[], players: PlayerBlock[] = []): Snapshot {
  const n = objects.length;
  const s: Snapshot = {
    tick, count: n, templateTable: ['t'], id: new Uint32Array(objects.map((o) => o.id)), template: new Uint16Array(n), owner: new Uint8Array(n).fill(1),
    pos: new Float32Array(objects.flatMap((o) => [o.x, 0, 0])), yaw: new Float32Array(n), turretYaw: new Float32Array(n * 2), turretPitch: new Float32Array(n * 2),
    conditions: new Uint32Array(n * CONDITION_WORDS), health: new Float32Array(n).fill(1), veterancy: new Uint8Array(n), flags: new Uint8Array(n),
    construction: new Float32Array(n).fill(-1), players,
  };
  objects.forEach((o, i) => { s.conditions[i * CONDITION_WORDS] = o.cond ?? 0; s.construction[i] = o.construction ?? -1; s.flags[i] = o.flags ?? 0; });
  return s;
}

describe('interpolation', () => {
  it('lerp', () => expect(lerp(10, 20, 0.25)).toBe(12.5));
  it('lerpAngle takes the short way across +-pi', () => {
    // from 3.0 to -3.0 the short way passes pi (a gap of 0.283), not 0
    expect(lerpAngle(3.0, -3.0, 0.5)).toBeCloseTo(Math.PI, 5);
    expect(lerpAngle(0, 1, 0.5)).toBeCloseTo(0.5, 12);
    expect(lerpAngle(3.0, -3.0, 1)).toBeCloseTo(-3.0 + 2 * Math.PI, 9);
  });
  it('blendPose: midpoint position and yaw; an object new this tick is drawn where it is; alpha 1 is the current pose', () => {
    const a = pose(1, 0, 0);
    const b = pose(1, 10, 1);
    const mid = blendPose(a, b, 0.5);
    expect([mid.x, mid.yaw]).toEqual([5, 0.5]);
    expect(blendPose(undefined, b, 0.5)).toBe(b);
    expect(blendPose(a, b, 1)).toBe(b);
    expect(blendPose(a, b, -3).x).toBe(0);
  });
});

describe('SnapshotStore', () => {
  it('keeps the two latest snapshots and blends between them by elapsed time', () => {
    const store = new SnapshotStore();
    store.ingest(snapshot(1, [{ id: 1, x: 0 }]), 1000);
    store.ingest(snapshot(2, [{ id: 1, x: 10 }]), 1100);
    expect(store.tick).toBe(2);
    expect(store.alpha(1100)).toBe(0);
    expect(store.alpha(1150)).toBeCloseTo(0.5, 6);
    expect(store.alpha(5000)).toBe(1);
    expect(store.frame(1150)[0]!.x).toBeCloseTo(5, 4);
  });

  it('copies the condition words out of the snapshot (mutation 18: a store that drops them fails here)', () => {
    const store = new SnapshotStore();
    const snap = snapshot(1, [{ id: 7, x: 0, cond: 0b101 }]);
    store.ingest(snap, 0);
    snap.conditions[0] = 0; // the buffer is reused by the decoder
    expect(store.cur.get(7)!.conditions[0]).toBe(0b101);
  });

  it('keeps the construction percent of each object: building, finished and being sold (mutation 24: a store that drops the field fails here)', () => {
    const store = new SnapshotStore();
    store.ingest(snapshot(1, [{ id: 1, x: 0, construction: 40 }, { id: 2, x: 0 }, { id: 3, x: 0, construction: -35 }]), 0);
    expect([1, 2, 3].map((id) => store.cur.get(id)!.construction)).toEqual([40, -1, -35]);
    expect(store.cur.get(1)!.construction).not.toBe(store.cur.get(2)!.construction);
  });

  it('reads the flag bits: underpowered, contained, selectable', () => {
    const store = new SnapshotStore();
    store.ingest(snapshot(1, [{ id: 1, x: 0, flags: 4 }, { id: 2, x: 0, flags: 8 | 16 }, { id: 3, x: 0, flags: 0 }]), 0);
    const f = (id: number): boolean[] => { const p = store.cur.get(id)!; return [p.underpowered, p.contained, p.selectable]; };
    expect([f(1), f(2), f(3)]).toEqual([[true, false, false], [false, true, true], [false, false, false]]);
  });

  it('keeps the latest player blocks', () => {
    const store = new SnapshotStore();
    const block = (money: number): PlayerBlock => ({ money, energyProduction: 10, energyConsumption: 4, brownOut: false, radar: true, rank: 2, skillPoints: 900, sciencePurchasePoints: 1 });
    store.ingest(snapshot(1, [], [block(0), block(500)]), 0);
    store.ingest(snapshot(2, [], [block(0), block(575)]), 100);
    expect(store.players[1]).toMatchObject({ money: 575, energyProduction: 10, radar: true, rank: 2 });
  });

  it('2050 open map: a row with sight 2 is an obscured pose; any other row has no obscured field at all, so a fog-of-war pose keeps its shape', () => {
    const store = new SnapshotStore();
    const s = snapshot(1, [{ id: 1, x: 0 }, { id: 2, x: 0 }, { id: 3, x: 0 }]);
    s.sight = new Uint8Array([0, 2, 1]); // visible, obscured (under an enemy base shield), ghost
    store.ingest(s, 0);
    expect([1, 2, 3].map((id) => store.cur.get(id)!.obscured)).toEqual([undefined, true, undefined]);
    expect('obscured' in store.cur.get(1)!).toBe(false);
    expect(store.cur.get(3)!.ghost).toBe(true);
  });

  it('frame lists objects in ascending id and drops the ones that left', () => {
    const store = new SnapshotStore();
    store.ingest(snapshot(1, [{ id: 3, x: 0 }, { id: 1, x: 0 }]), 0);
    store.ingest(snapshot(2, [{ id: 3, x: 1 }]), 100);
    expect(store.frame(100).map((p) => p.id)).toEqual([3]);
  });
});

describe('Kiln heat on a pose (snapshot v9)', () => {
  it('unpacks the heat byte: absent for an object with none, the share of the cap, and the overheat bit', () => {
    const snap = snapshot(1, [{ id: 1, x: 0 }, { id: 2, x: 0 }, { id: 3, x: 0 }]);
    snap.heat = new Uint8Array([0, 1 + 64, 128 + 1 + 80]);
    const store = new SnapshotStore();
    store.ingest(snap, 0);
    expect(store.cur.get(1)!.heat).toBeUndefined();
    expect(store.cur.get(2)!.heat).toEqual({ fill: 0.64, over: false });
    expect(store.cur.get(3)!.heat).toEqual({ fill: 0.8, over: true });
    // a blended pose keeps the current tick's heat
    expect(store.frame(0).map((p) => p.heat?.over ?? null)).toEqual([null, false, true]);
  });
});
