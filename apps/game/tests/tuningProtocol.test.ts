// The Milestone 7 phase 0 protocol (plan 7.2, 7.4): tuning messages through the real worker host and client, `overlay.apply` as a command,
// `SimSetup.overlays`. These tests pin the message shapes and ids; every world, a fixture one too, answers the tuning questions over its stock docs
// (WP-B, `rulesetInputToDocs` of WP-A).
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { OverlayV1 } from '@threat-command/packs';
import { miniParts, miniRuleset } from '../../../packages/sim/tests/fixtures/miniEngine';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import { LOCAL_PLAYER } from '../src/sim/protocol';
import type { FromSim, ToSim } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

const overlay: OverlayV1 = {
  schema: 'gen.overlay/1', id: 'o1', label: 'O1', targets: { pack: 'fixture:mini', schema: '^3' },
  patches: [{ op: 'mul', kind: 'weapons', entry: 'fx.CrusaderGun', path: 'range', value: 1.15 }],
};

function wire() {
  let client!: SimClient;
  const sent: ToSim[] = [];
  const got: FromSim[] = [];
  const host: SimHost = new SimHost({ fixture: { ruleset: miniRuleset, parts: miniParts }, now: () => 0 }, (m: FromSim, transfer) => {
    const copy = structuredClone(m, transfer ? { transfer } : undefined) as FromSim;
    got.push(copy);
    client.onMessage(copy);
  });
  const worker: WorkerLike = {
    postMessage: (m: ToSim) => { sent.push(m); host.handle(structuredClone(m)); },
    addEventListener: () => undefined,
    terminate: () => undefined,
  };
  client = new SimClient(worker, () => 0);
  return { host, client, sent, got };
}

const SPAWNS = [{ template: 'fx.Crusader', owner: 1, x: 200, y: 300, yawDeg: 0 }];

describe('tuning protocol (phase 0)', () => {
  // The first tuning question dynamic-imports the Forge bridge (`@threat-command/importer/forge`, a slice of the importer), and the answers wait on it. Cold that is
  // well under a second idle but ~3 s measured at load average ~290, against `vi.waitFor`'s default 1 s, and the test failed with `answers` still `[]`.
  // Importing it here, once, moves that cost out of the assertion's clock (the module cache is per file, so the host's own import resolves at once).
  const BRIDGE_LOAD_MS = 60_000;
  beforeAll(async () => { await import('@threat-command/importer/forge'); }, BRIDGE_LOAD_MS);

  it('describe and preview carry ids; the answers echo them, a fixture world included', async () => {
    const { client, sent } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    const answers: string[] = [];
    client.onTuning = (id, r) => answers.push(`describe ${id} ${r.ok}`);
    client.onTuningPreview = (id, r) => answers.push(`preview ${id} ${r.ok}`);
    const a = client.tuningDescribe('fx.Crusader');
    const b = client.tuningPreview([overlay], ['fx.Crusader']);
    const c = client.tuningDescribe('fx.Crusader', [overlay]);
    expect([a, b, c]).toEqual([1, 2, 3]);
    expect(sent.filter((m) => m.t.startsWith('tuning'))).toEqual([
      { t: 'tuning.describe', id: 1, template: 'fx.Crusader' },
      { t: 'tuning.preview', id: 2, stack: [overlay], templates: ['fx.Crusader'] },
      { t: 'tuning.describe', id: 3, template: 'fx.Crusader', stack: [overlay] },
    ]);
    // the Forge bridge loads on the first tuning question (the play path loads no importer code before it), so the answers arrive a moment later, in order
    await vi.waitFor(() => expect(answers).toEqual(['describe 1 true', 'preview 2 true', 'describe 3 true']), { timeout: 10_000, interval: 10 });
  });

  it('applyOverlayStack sends overlay.apply for the local player with the whole stack; [] is Vanilla', async () => {
    const { client, sent } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    client.applyOverlayStack([overlay]);
    client.applyOverlayStack([]);
    expect(sent.filter((m) => m.t === 'command')).toEqual([
      { t: 'command', command: { type: 'overlay.apply', player: LOCAL_PLAYER, stack: [overlay] } },
      { t: 'command', command: { type: 'overlay.apply', player: LOCAL_PLAYER, stack: [] } },
    ]);
  });

  it('a game is live (M7 WP-A): overlay.apply is accepted (overlayApplied), a stack that does not apply is refused overlayInvalid, and the game goes on', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    client.applyOverlayStack([overlay]);
    host.stepOnce();
    expect(client.drainEvents().filter((e) => e.type === 'overlayApplied')).toEqual([expect.objectContaining({ type: 'overlayApplied', tick: 1, changed: 1, live: 1, newObjects: 0 })]);
    const bad: OverlayV1 = { ...overlay, id: 'bad', patches: [{ op: 'mul', kind: 'weapons', entry: 'fx.NoSuchGun', path: 'range', value: 2 }] };
    client.applyOverlayStack([bad]);
    host.stepOnce();
    const rejected = client.drainEvents().filter((e) => e.type === 'commandRejected');
    expect(rejected).toEqual([expect.objectContaining({ commandType: 'overlay.apply', objects: [], reason: 'overlayInvalid', detail: { issues: [expect.objectContaining({ code: 'unknown-entry', entry: 'fx.NoSuchGun' })] } })]);
    expect(client.errors).toEqual([]);
    expect(host.isPaused).toBe(false);
  });

  it('SimSetup.overlays: absent or empty is the base game; a non-empty stack is applied before the compile; one that does not apply stops the start with the issue', async () => {
    const base = await wire().client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    const empty = await wire().client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS, overlays: [] });
    expect(empty.contentHash).toBe(base.contentHash); // an empty stack is today's path
    const tuned = await wire().client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS, overlays: [overlay] });
    expect(tuned.contentHash).not.toBe(base.contentHash); // the content hash covers the overlays
    const bad: OverlayV1 = { ...overlay, id: 'bad', patches: [{ op: 'mul', kind: 'weapons', entry: 'fx.NoSuchGun', path: 'range', value: 2 }] };
    await expect(wire().client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS, overlays: [bad] })).rejects.toThrow(/the overlays do not apply[\s\S]*unknown-entry[\s\S]*fx\.NoSuchGun/);
  });

  it('the host tracks the stack in force from the overlay.apply commands it sees (the full stack replaces)', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', seed: 1, spawns: SPAWNS });
    const tuning = (host as unknown as { tuning: { stackInForce: readonly OverlayV1[] } }).tuning;
    expect(tuning.stackInForce).toEqual([]);
    client.applyOverlayStack([overlay]);
    expect(tuning.stackInForce).toEqual([overlay]);
    client.applyOverlayStack([]);
    expect(tuning.stackInForce).toEqual([]);
  });
});
