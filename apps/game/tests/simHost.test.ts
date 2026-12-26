// The sim worker host and the client against the sim's own stand-in parts: protocol round trip including the condition
// bits (mutation 18), the fixed-step plan, commands, debug channels and scenario mode (acceptance 3 and 4 of WP-D).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conditionBit } from '@threat-command/packs/sim';
import { baseParts, baseRuleset } from '../../../packages/sim/tests/fixtures/baseEngine';
import { miniParts, miniRuleset } from '../../../packages/sim/tests/fixtures/miniEngine';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import { MAX_CATCH_UP, TICK_MS, planSteps } from '../src/sim/protocol';
import type { FromSim, ToSim } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';
import { describeScenario, scenarioIndex } from '../src/debug/scenarioMode';

/** Host and client wired back to back, like the worker boundary (the snapshot buffer really is transferred). */
function wire() {
  let client!: SimClient;
  const host: SimHost = new SimHost({ fixture: { ruleset: miniRuleset, parts: miniParts }, fixtures: { base: { ruleset: baseRuleset, parts: baseParts } }, debugCommands: true, now: () => 0 }, (m: FromSim, transfer) => {
    // structuredClone with a transfer list is what postMessage does: the sender's buffer is detached
    client.onMessage(structuredClone(m, transfer ? { transfer } : undefined) as FromSim);
  });
  const worker: WorkerLike = {
    postMessage: (m: ToSim) => host.handle(structuredClone(m)),
    addEventListener: () => undefined,
    terminate: () => undefined,
  };
  client = new SimClient(worker, () => 0);
  return { host, client };
}

const SPAWNS = [
  { template: 'fx.Crusader', owner: 1, x: 200, y: 300, yawDeg: 0 },
  { template: 'fx.Overlord', owner: 2, x: 600, y: 300, yawDeg: 180 },
];

describe('planSteps (fixed step, plan 11.1)', () => {
  it('runs whole ticks of elapsed time and keeps the remainder', () => {
    const p = planSteps(0, TICK_MS * 2.5, 1, false);
    expect(p.steps).toBe(2);
    expect(p.accMs).toBeCloseTo(TICK_MS * 0.5, 9);
  });
  it('speed scales elapsed time', () => {
    expect(planSteps(0, TICK_MS, 4, false).steps).toBe(4);
    expect(planSteps(0, TICK_MS, 0.5, false).steps).toBe(0);
  });
  it('at most five catch-up ticks, and the surplus is dropped', () => {
    expect(planSteps(0, 10_000, 1, false)).toEqual({ steps: MAX_CATCH_UP, accMs: 0 });
  });
  it('paused runs nothing and keeps no backlog', () => {
    expect(planSteps(20, 1000, 1, true)).toEqual({ steps: 0, accMs: 0 });
  });
});

describe('protocol round trip through the real encoder and decoder', () => {
  it('init gives a catalog and the first snapshot with every spawned object', async () => {
    const { client } = wire();
    const ready = await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    expect(ready.catalog.map((c) => c.id)).toContain('fx.Crusader');
    expect(ready.map).toEqual({ width: 1600, height: 1000 });
    expect(ready.contentHash).toMatch(/^[0-9a-f]{8}$/);
    // Milestone 6: the snapshot is for player 1; the Overlord 400 away is in the dark until the map is revealed
    expect([...client.store.cur.values()].map((p) => [p.template, p.owner, p.x, p.y])).toEqual([['fx.Crusader', 1, 200, 300]]);
  });

  it('with the map revealed the snapshot holds every spawned object', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    client.command({ type: 'debug.reveal', player: 1, to: 1 });
    host.stepOnce();
    expect([...client.store.cur.values()].map((p) => [p.template, p.owner, p.x, p.y])).toEqual([['fx.Crusader', 1, 200, 300], ['fx.Overlord', 2, 600, 300]]);
  });

  it('a move order shows up as motion and the `moving` condition bit in the decoded snapshot (mutation 18)', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    client.command({ type: 'move', player: 1, objects: [1], to: { x: 400, y: 300 } });
    for (let i = 0; i < 30; i++) host.stepOnce();
    const p = client.store.cur.get(1)!;
    expect(p.x).toBeGreaterThan(200);
    expect(client.store.tick).toBe(30);
    const world = host.currentWorld!;
    const live = world.get(1)!;
    // the decoded bits equal the world's, word for word, and at least one is set
    expect([...p.conditions]).toEqual([...live.conditions]);
    expect(p.conditions[conditionBit('moving') >> 5]! & (1 << (conditionBit('moving') & 31))).not.toBe(0);
  });

  it('events and hashes arrive: a hash every 30 ticks, equal to the world hash', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    for (let i = 0; i < 30; i++) host.stepOnce();
    expect(client.lastHash).toEqual({ tick: 30, hash: (host.currentWorld!.hash() >>> 0).toString(16).padStart(8, '0') });
  });

  it('an attack order ends in damage and a death event the renderer can drain', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: [{ template: 'fx.Crusader', owner: 1, x: 200, y: 300, yawDeg: 0 }, { template: 'fx.Crusader', owner: 2, x: 260, y: 300, yawDeg: 180 }] });
    client.command({ type: 'attackObject', player: 1, objects: [1], target: 2 });
    for (let i = 0; i < 1500 && client.store.cur.has(2); i++) host.stepOnce();
    const events = client.drainEvents();
    expect(events.some((e) => e.type === 'weaponFired')).toBe(true);
    expect(events.some((e) => e.type === 'objectDied' && e.victim === 2)).toBe(true);
    expect(client.drainEvents()).toEqual([]);
  });

  it('pause, resume and step', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    host.pump(0);
    client.pause();
    host.pump(5000);
    expect(host.tick).toBe(0);
    client.stepOnce();
    expect(host.tick).toBe(1);
    client.resume();
    host.pump(10_000);
    host.pump(10_000 + TICK_MS * 3);
    expect(host.tick).toBe(4);
  });

  it('a rejected command is an event, not a crash', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    client.command({ type: 'move', player: 1, objects: [2], to: { x: 1, y: 1 } }); // object 2 is the enemy's
    host.stepOnce();
    expect(client.drainEvents().some((e) => e.type === 'commandRejected')).toBe(true);
    expect(client.errors).toEqual([]);
  });

  it('a component that throws pauses the sim and reports the tick', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    const world = host.currentWorld!;
    world.get(1)!.components.push({ type: 'boom', key: 'b', update: () => { throw new Error('kaboom'); }, writeHash: () => undefined } as never);
    world.get(1)!.nextCallTick.push(0);
    host.stepOnce();
    expect(host.isPaused).toBe(true);
    expect(client.errors[0]).toMatch(/tick 1: kaboom/);
  });
});

describe('debug channels', () => {
  it('paths and ranges come from the slots the sim provides', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    client.setDebug({ paths: true, ranges: true, grid: false });
    client.command({ type: 'move', player: 1, objects: [1], to: { x: 500, y: 300 } });
    host.stepOnce();
    host.stepOnce();
    const f = client.debugFrame!;
    expect(f.ranges.some((r) => r.id === 1 && r.range > 0)).toBe(true);
    expect(f.paths.find((p) => p.id === 1)?.nodes.length ?? 0).toBeGreaterThanOrEqual(6);
    client.setDebug({ paths: false, ranges: false, grid: false });
    expect(client.debugFrame).toBeNull();
  });
});

describe('scenario mode (?scenario=<id>)', () => {
  const text = readFileSync(new URL('../../../packages/sim/scenarios/synthetic/determinism.json', import.meta.url), 'utf8');

  it('runs a scenario file in the host and its recorded hashes match', async () => {
    const { client } = wire();
    const result = await client.runScenario('synthetic/determinism', text);
    expect(result.ok).toBe(true);
    expect(result.hashCheck?.ok).toBe(true);
    expect(result.endTick).toBe(1800);
    const r = describeScenario(result);
    expect(r.headline).toBe(`${result.id}: PASS`);
    expect(r.lines).toContain(`final state hash ${result.finalHash}`);
    expect(r.lines.some((l) => l.startsWith('recorded hashes: match'))).toBe(true);
  });

  it('a corrupted recorded hash is reported as a mismatch', async () => {
    const { client } = wire();
    const sc = JSON.parse(text) as { hashes: { values: string[] } };
    sc.hashes.values[3] = '00000000';
    const result = await client.runScenario('bad', JSON.stringify(sc));
    expect(result.ok).toBe(false);
    expect(describeScenario(result).lines.some((l) => l.includes('MISMATCH'))).toBe(true);
  });

  it('runs a fixture:base scenario with the base ruleset, not the mini one', async () => {
    const { client } = wire();
    const economy = readFileSync(new URL('../../../packages/sim/scenarios/synthetic/m5-p0-economy.json', import.meta.url), 'utf8');
    const result = await client.runScenario('synthetic/m5-p0-economy', economy);
    expect(result.ok).toBe(true);
    expect(result.checks.length).toBeGreaterThan(10);
  });

  it('scenarioIndex maps file paths to ids, sorted', async () => {
    const idx = scenarioIndex({ '../x/scenarios/zh/b.json': async () => '{}', '../x/scenarios/synthetic/a.json': async () => 'A', '../x/other.json': async () => '' });
    expect([...idx.keys()]).toEqual(['synthetic/a', 'zh/b']);
    expect(await idx.get('synthetic/a')!()).toBe('A');
  });
});

describe('the page-side pause state the renderer reads', () => {
  it('pause holds through a step while paused, and resume clears it', async () => {
    const { client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    expect(client.paused).toBe(false);
    client.pause();
    expect(client.paused).toBe(true);
    // the worker steps once and its snapshot says it is still paused: a step must not resume the page's walk cycles for good
    client.stepOnce();
    expect(client.paused).toBe(true);
    client.resume();
    expect(client.paused).toBe(false);
  });
});
