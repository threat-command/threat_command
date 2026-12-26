// The GLA client against the real encoder and host (GLA milestone WP-D acceptance 2, mutation 24): the snapshot's disguise arrays reach the poses, the enemy never gets the true
// template of a disguised object, the owner draws the disguise in true colours, a masked object is flagged, the tunnel block carries the shared occupants, and the host tells
// the client what the GLA UI needs (the power meter, the tunnel, hole and undead templates).
import { describe, expect, it } from 'vitest';
import { SNAPSHOT_FLAG_MASKED, createSnapshotDecoder, createSnapshotEncoder, setStatus } from '@threat-command/sim';
import { drawnAs } from '@threat-command/client/ui/glaModel';
import { glaParts, glaRuleset } from '../../../packages/sim/tests/fixtures/glaEngine';
import { glaWorld } from '../../../packages/sim/tests/fixtures/glaWorld';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import type { FromSim, ToSim } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';
import { posesOf } from '../src/sim/snapshotStore';

function posesFor(viewer: number | undefined) {
  const g = glaWorld();
  const truck = g.spawn('fxg.BombTruck', 1, 100, 100);
  g.spawn('fx.Tank', 2, 160, 100);
  g.step(70); // the disguise shows from tick 60
  return { g, truck, poses: posesOf(createSnapshotDecoder().decode(createSnapshotEncoder().encode(g.world, viewer))) };
}

describe('disguise on the client (mutation 24)', () => {
  it('an enemy viewer\'s poses never name the true template, and the draw look is the disguise in the disguised player\'s colour', () => {
    const { truck, poses } = posesFor(2);
    const p = poses.get(truck.id)!;
    expect(p.template).toBe('fx.Tank');
    expect(p.owner).toBe(2);
    expect(p.disguise).toEqual({ template: 'fx.Tank', player: 2 });
    expect(drawnAs(p)).toEqual({ template: 'fx.Tank', owner: 2, disguised: true });
    expect([...poses.values()].some((q) => q.template === 'fxg.BombTruck' || q.disguise?.template === 'fxg.BombTruck')).toBe(false);
  });
  it('the owner keeps the true template and owner and draws the disguise model in true colours', () => {
    const { truck, poses } = posesFor(1);
    const p = poses.get(truck.id)!;
    expect([p.template, p.owner]).toEqual(['fxg.BombTruck', 1]);
    expect(p.disguise).toEqual({ template: 'fx.Tank', player: 1 });
    expect(drawnAs(p)).toEqual({ template: 'fx.Tank', owner: 1, disguised: true });
  });
  it('an object that is not disguised has no disguise and is drawn as itself', () => {
    const g = glaWorld();
    const tank = g.spawn('fx.Tank', 1, 160, 100);
    g.step(2);
    const p = posesOf(createSnapshotDecoder().decode(createSnapshotEncoder().encode(g.world, 1))).get(tank.id);
    expect(p?.disguise).toBeNull();
    expect(drawnAs(p!)).toEqual({ template: 'fx.Tank', owner: 1, disguised: false });
  });
});

describe('masked objects and the tunnel block', () => {
  it('a masked object (a hole while its worker rebuilds) is flagged on the pose, and only for its owner', () => {
    const g = glaWorld();
    const hole = g.spawn('fxg.HoleBarracks', 1, 100, 100);
    g.step(1);
    setStatus(hole.status, 'masked', true);
    const own = posesOf(createSnapshotDecoder().decode(createSnapshotEncoder().encode(g.world, 1))).get(hole.id);
    expect(own?.masked).toBe(true);
    expect(SNAPSHOT_FLAG_MASKED).toBe(128);
    expect(posesOf(createSnapshotDecoder().decode(createSnapshotEncoder().encode(g.world, 2))).has(hole.id)).toBe(false);
  });
  it('the player block lists the occupants of the whole network, whichever tunnel they entered', () => {
    const g = glaWorld();
    const a = g.spawn('fxg.TunnelA', 1, 100, 100);
    const b = g.spawn('fxg.TunnelB', 1, 300, 100);
    const r1 = g.spawn('fxg.Rebel', 1, 105, 100);
    const r2 = g.spawn('fxg.Rebel', 1, 305, 100);
    g.world.enqueue({ type: 'enter', player: 1, objects: [r1.id], target: a.id });
    g.world.enqueue({ type: 'enter', player: 1, objects: [r2.id], target: b.id });
    g.step(120);
    const snap = createSnapshotDecoder().decode(createSnapshotEncoder().encode(g.world, 1));
    expect(snap.players[1]!.tunnel).toMatchObject({ count: 2, max: 10 });
    expect([...snap.players[1]!.tunnel.ids].sort()).toEqual([r1.id, r2.id].sort());
  });
});

function wire(first = 'fxg.FactionGla') {
  let client!: SimClient;
  const host: SimHost = new SimHost({ fixtures: { gla: { ruleset: glaRuleset, parts: glaParts, players: () => [
    { index: 1, faction: first, color: 2, money: 5000, relations: [{ with: 2, relation: 'enemies' as const }] },
    { index: 2, faction: 'fx.FactionUsa', color: 1, money: 5000 },
  ] } }, now: () => 0 }, (m: FromSim, transfer) => { client.onMessage(structuredClone(m, transfer ? { transfer } : undefined) as FromSim); });
  const worker: WorkerLike = { postMessage: (m: ToSim) => host.handle(structuredClone(m)), addEventListener: () => undefined, terminate: () => undefined };
  client = new SimClient(worker, () => 0);
  return { host, client };
}

describe('what the host tells the client', () => {
  it('a GLA side has no power meter (no energy object in reach), and the catalog flags the tunnel, the hole with its delay, the rider container and the undead body', async () => {
    const { client } = wire();
    await client.init({ kind: 'fixture', fixture: 'gla', seed: 1, spawns: [{ template: 'fxg.GlaCC', owner: 1, x: 300, y: 300, yawDeg: 0 }] });
    expect(client.ready?.usesPower).toBe(false);
    const gla = (id: string) => client.catalog.get(id)?.gla;
    expect(gla('fxg.TunnelA')).toEqual({ tunnel: true });
    expect(gla('fxg.HoleBarracks')).toEqual({ hole: { respawnDelayMs: 20000 } });
    expect(gla('fxg.RealBike')).toEqual({ rider: true });
    expect(gla('fxg.Bus')?.undead).toBe(true);
    expect(gla('fx.Tank')).toBeUndefined();
  });
  it('a side with a power plant in reach keeps the meter', async () => {
    const { client } = wire('fx.FactionUsa');
    await client.init({ kind: 'fixture', fixture: 'gla', seed: 1, spawns: [{ template: 'fx.CommandCenter', owner: 1, x: 300, y: 300, yawDeg: 0 }] });
    expect(client.ready?.usesPower).toBe(true);
  });
});
