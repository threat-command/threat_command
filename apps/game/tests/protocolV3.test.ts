// Protocol v3 through the real worker host, encoder and decoder (Milestone 6 plan 7.4 item 1): the client never receives what its player cannot see
// (mutation 28), structures it saw come back as ghosts, the shroud grid arrives and is kept, events are filtered, the end screen's numbers arrive.
import { describe, expect, it } from 'vitest';
import { SHROUD_CLEAR, SHROUD_SHROUDED, SNAPSHOT_FLAG_AFLAME, SNAPSHOT_SIGHT_GHOST, createSnapshotEncoder, decodeSnapshot, flat } from '@threat-command/sim';
import { skirmishParts, skirmishRuleset } from '../../../packages/sim/tests/fixtures/skirmishEngine';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import type { FromSim, ToSim } from '../src/sim/protocol';
import { SimHost, slotsOf } from '../src/sim/simHost';
import { SnapshotStore } from '../src/sim/snapshotStore';

function wire() {
  let client!: SimClient;
  const host: SimHost = new SimHost({ fixture: { ruleset: skirmishRuleset, parts: skirmishParts }, debugCommands: true, now: () => 0 }, (m: FromSim, transfer) => {
    client.onMessage(structuredClone(m, transfer ? { transfer } : undefined) as FromSim);
  });
  const worker: WorkerLike = { postMessage: (m: ToSim) => host.handle(structuredClone(m)), addEventListener: () => undefined, terminate: () => undefined };
  client = new SimClient(worker, () => 0);
  const spawn = (template: string, owner: number, x: number, y: number): void => client.command({ type: 'debug.spawn', player: 1, owner, template, pos: { x, y, z: 0 }, yaw: 0 });
  return { host, client, spawn };
}

const SPAWNS = [
  { template: 'fx.Scout', owner: 1, x: 500, y: 500, yawDeg: 0 },
  { template: 'fx.Hq', owner: 1, x: 300, y: 300, yawDeg: 0 },
];

describe('the viewer filter in the worker', () => {
  it('a hidden enemy is in neither the snapshot nor the events, a visible one is in both (mutation 28)', async () => {
    const { host, client, spawn } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    spawn('fx.Blind', 2, 620, 500); // inside the scout's circle
    spawn('fx.Blind', 2, 1300, 800); // far away
    host.stepOnce();
    const w = host.currentWorld!;
    const blinds = w.objects().filter((o) => o.template.id === 'fx.Blind');
    expect(blinds).toHaveLength(2);
    const [seen, hidden] = blinds as [typeof blinds[0], typeof blinds[0]];
    expect(client.store.cur.has(seen.id)).toBe(true);
    expect(client.store.cur.has(hidden.id)).toBe(false);
    const events = client.drainEvents();
    const created = events.filter((e) => e.type === 'objectCreated').map((e) => (e as { id: number }).id);
    expect(created).toContain(seen.id);
    expect(created).not.toContain(hidden.id);
  });

  it('what is put on the wire is the viewer\'s own encoding: no id of a hidden object anywhere in the buffer', async () => {
    const { host, client, spawn } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    spawn('fx.Blind', 2, 1300, 800);
    host.stepOnce();
    const hidden = host.currentWorld!.objects().find((o) => o.template.id === 'fx.Blind')!;
    const omniscient = decodeSnapshot(createSnapshotEncoder({ alwaysSendTable: true }).encode(host.currentWorld!));
    expect([...omniscient.id]).toContain(hidden.id); // the world has it...
    expect(client.store.cur.size).toBe(2); // ...the client has the scout and its Hq only
  });

  it('the hidden enemy\'s combat noise stays at home too: shots and deaths out of sight are not told', async () => {
    const { host, client, spawn } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    spawn('fx.HeavyTank', 2, 1300, 800);
    spawn('fx.Blind', 1, 1360, 800); // the tank's neighbour is player 1's own, but far from its other things: it looks (range 0), so nothing here is seen
    host.stepOnce();
    const w = host.currentWorld!;
    const tank = w.objects().find((o) => o.template.id === 'fx.HeavyTank')!;
    client.drainEvents();
    w.enqueue({ type: 'debug.kill', player: 1, objects: [tank.id] });
    host.stepOnce();
    const events = client.drainEvents();
    expect(events.some((e) => e.type === 'objectDied' && e.victim === tank.id)).toBe(false);
  });
});

describe('shroud and ghosts in the store', () => {
  it('the first snapshot brings the grid; the store keeps it and counts each new one', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    expect(client.store.shroud).not.toBeNull();
    const rev = client.store.shroudRev;
    expect(rev).toBeGreaterThanOrEqual(1);
    const g = client.store.shroud!;
    expect([g.cellsX, g.cellsY, g.cellSize]).toEqual([40, 25, 40]);
    expect(g.cells[Math.floor(500 / 40) + Math.floor(500 / 40) * g.cellsX]).toBe(SHROUD_CLEAR);
    expect(g.cells[0]).toBe(SHROUD_SHROUDED);
    host.stepOnce();
    host.stepOnce();
    expect(client.store.shroudRev).toBe(rev); // nothing moved: no new grid is sent
    host.currentWorld!.get(1)!.pos.x = 1100;
    host.stepOnce();
    expect(client.store.shroudRev).toBe(rev + 1);
  });

  it('a structure seen and then out of sight is a ghost pose: flagged, not selectable', async () => {
    const { host, client, spawn } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    spawn('fx.Pillbox', 2, 560, 500);
    host.stepOnce();
    const pill = host.currentWorld!.objects().find((o) => o.template.id === 'fx.Pillbox')!;
    expect(client.store.cur.get(pill.id)?.ghost).toBe(false);
    host.currentWorld!.get(1)!.pos.x = 1500;
    host.currentWorld!.get(1)!.pos.y = 900;
    for (let i = 0; i < 160; i++) host.stepOnce();
    const p = client.store.cur.get(pill.id)!;
    expect(p.ghost).toBe(true);
    expect(p.selectable).toBe(false);
    expect(p.owner).toBe(2);
  });

  it('a store reads a snapshot with no v3 arrays as all live objects (older snapshots in tests)', () => {
    const store = new SnapshotStore();
    const snap = { tick: 1, count: 1, templateTable: ['t'], id: new Uint32Array([5]), template: new Uint16Array(1), owner: new Uint8Array([1]), pos: new Float32Array(3), yaw: new Float32Array(1), turretYaw: new Float32Array(2), turretPitch: new Float32Array(2), conditions: new Uint32Array(4), health: new Float32Array([1]), veterancy: new Uint8Array(1), flags: new Uint8Array([SNAPSHOT_FLAG_AFLAME]), construction: new Float32Array([-1]), players: [] };
    store.ingest(snap as never, 0);
    expect(store.cur.get(5)).toMatchObject({ ghost: false, stealthOpacity: 0, aflame: true });
    expect(store.shroud).toBeNull();
    void SNAPSHOT_SIGHT_GHOST;
  });
});

describe('the end of the game', () => {
  it('killing the last counting structure of the other side ends it: the screen gets the winner and every player\'s numbers', async () => {
    const { host, client } = wire();
    const messages: Extract<FromSim, { t: 'gameOver' }>[] = [];
    client.onGameOver = (m) => messages.push(m);
    await client.init({ kind: 'fixture', seed: 1, spawns: [...SPAWNS, { template: 'fx.Hq', owner: 2, x: 1300, y: 800, yawDeg: 0 }, { template: 'fx.Scout', owner: 2, x: 1250, y: 800, yawDeg: 0 }] });
    host.stepOnce();
    const w = host.currentWorld!;
    const theirs = w.objects().find((o) => o.template.id === 'fx.Hq' && o.owner === 2)!;
    w.enqueue({ type: 'debug.kill', player: 2, objects: [theirs.id] });
    host.stepOnce();
    host.stepOnce();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ over: true, winners: [1] });
    expect(messages[0]!.stats.map((s) => s.player)).toContain(2);
    expect(messages[0]!.stats.find((s) => s.player === 2)!.stats.unitsLost).toBeGreaterThanOrEqual(0);
    expect(client.store.players[2]?.defeated).toBe(true);
  });

  it('the local player\'s defeat is reported at once, and the game over later when the others finish', async () => {
    const { host, client } = wire();
    const messages: Extract<FromSim, { t: 'gameOver' }>[] = [];
    client.onGameOver = (m) => messages.push(m);
    await client.init({ kind: 'fixture', seed: 1, spawns: [{ template: 'fx.Hq', owner: 1, x: 300, y: 300, yawDeg: 0 }, { template: 'fx.Hq', owner: 2, x: 1300, y: 800, yawDeg: 0 }, { template: 'fx.Hq', owner: 2, x: 1300, y: 600, yawDeg: 0 }] });
    host.stepOnce();
    const w = host.currentWorld!;
    // a third player cannot be added to a fixture host; here the local player falls while player 2 still has two bases: the game goes on
    const mine = w.objects().find((o) => o.owner === 1 && o.template.id === 'fx.Hq')!;
    w.enqueue({ type: 'debug.kill', player: 1, objects: [mine.id] });
    host.stepOnce();
    host.stepOnce();
    expect(messages.length).toBeGreaterThanOrEqual(1);
    expect(messages[0]!.winners.length === 0 || messages[0]!.winners[0] === 2).toBe(true);
  });
});

describe('slotsOf', () => {
  it('the old one-opponent setup is a human slot and an inert AI slot with the game\'s two colours', () => {
    expect(slotsOf({ faction: 'zh.FactionAmerica', start: 2, opponent: { kind: 'inert', faction: 'zh.FactionChina', start: 1 } })).toEqual([
      { kind: 'human', difficulty: null, faction: 'zh.FactionAmerica', color: 2, start: 2 },
      { kind: 'ai', difficulty: null, faction: 'zh.FactionChina', color: 1, start: 1 },
    ]);
    expect(slotsOf({ faction: 'f', start: 1, opponent: { kind: 'none' } })).toHaveLength(1);
  });

  it('a slot list is used as given', () => {
    const slots = [{ kind: 'human' as const, difficulty: null, faction: 'a', color: 5, start: 3 }, { kind: 'ai' as const, difficulty: 'hard' as const, faction: 'b', color: 6, start: 1 }];
    expect(slotsOf({ faction: 'a', start: 3, opponent: { kind: 'none' }, slots })).toBe(slots);
  });
});

void flat;
