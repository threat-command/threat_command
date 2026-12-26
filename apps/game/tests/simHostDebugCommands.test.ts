// Debug commands are a QA seam, not part of the shipped game (AGENTS.md, Dev QA surface): the host refuses them unless the
// worker passes the build-time dev value (`import.meta.env.DEV` in simWorker.ts: true on the dev server, false in a
// production build). scripts/audit-2050.mjs and the `__game.debug` hooks drive debug.spawn/debug.setUpgrade on the dev
// server; the second case here is the spawn the audit harness makes.
import { describe, expect, it } from 'vitest';
import { miniParts, miniRuleset } from '../../../packages/sim/tests/fixtures/miniEngine';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import type { FromSim, ToSim } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';
import type { Command } from '@threat-command/sim';

/** Host and client wired back to back, like the worker boundary. `debugCommands` is the value simWorker.ts passes. */
function wire(debugCommands?: boolean) {
  let client!: SimClient;
  const host: SimHost = new SimHost({ fixture: { ruleset: miniRuleset, parts: miniParts }, now: () => 0, ...(debugCommands === undefined ? {} : { debugCommands }) }, (m: FromSim, transfer) => {
    client.onMessage(structuredClone(m, transfer ? { transfer } : undefined) as FromSim);
  });
  const worker: WorkerLike = { postMessage: (m: ToSim) => host.handle(structuredClone(m)), addEventListener: () => undefined, terminate: () => undefined };
  client = new SimClient(worker, () => 0);
  return { host, client };
}

/** The command scripts/audit-2050.page.js sends to put a unit on the map (a dev-server QA run). */
const SPAWN: Command = { type: 'debug.spawn', player: 1, template: 'fx.Crusader', owner: 1, pos: { x: 200, y: 300, z: 0 }, yaw: 0 };

describe('debug commands are opt-in', () => {
  it("a host with no dev flag (the production worker's shape) refuses debug.spawn and makes nothing", async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: [] });
    client.command(SPAWN);
    host.stepOnce();
    expect(host.currentWorld!.objects().filter((o) => o.template.id === 'fx.Crusader')).toEqual([]);
    expect(client.drainEvents()).toContainEqual(expect.objectContaining({ type: 'commandRejected', commandType: 'debug.spawn', reason: 'debugDisabled' }));
  });

  it("the dev server's host (debugCommands: true) still spawns a unit for the audit harness", async () => {
    const { host, client } = wire(true);
    await client.init({ kind: 'fixture', seed: 1, spawns: [] });
    client.command(SPAWN);
    host.stepOnce();
    expect(host.currentWorld!.objects().some((o) => o.template.id === 'fx.Crusader' && o.owner === 1)).toBe(true);
    expect(client.drainEvents()).not.toContainEqual(expect.objectContaining({ type: 'commandRejected', commandType: 'debug.spawn' }));
  });
});
