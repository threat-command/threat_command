// Save/load stage 2 in the sim host (docs/plans/save-load.md section 10): a save carries the world's full-state checkpoint, and a load of the same build restores it instead
// of replaying; another build, or a checkpoint that does not restore to the save's hashes, falls back to the replay and says why. The same fixture skirmish as restore.test.ts
// (a real AI controller on player 2, a person on player 1).
import { describe, expect, it } from 'vitest';
import type { Command } from '@threat-command/sim';
import { CHECKPOINT_FORMAT } from '@threat-command/sim';
import { skirmishMap } from '../../../../packages/sim/tests/fixtures/skirmish';
import { skirmishParts, skirmishRuleset } from '../../../../packages/sim/tests/fixtures/skirmishEngine';
import type { FromSim, RestorePlan, RestoreResult, SimSaveState, SimSetup } from '../../src/sim/protocol';
import { SimHost } from '../../src/sim/simHost';

const VERSION = 'sim-test-1';

function host(simVersion = VERSION) {
  const posted: FromSim[] = [];
  const h = new SimHost({ fixtures: { skirmish: { ruleset: skirmishRuleset, parts: skirmishParts, map: skirmishMap } }, now: () => 0, simVersion }, (m) => void posted.push(m));
  return { h, posted };
}

const setup: SimSetup = {
  kind: 'fixture', fixture: 'skirmish', seed: 61,
  spawns: [{ template: 'fx.SupplyDock', owner: 0, x: 880, y: 1000, yawDeg: 0 }, { template: 'fx.Hq', owner: 1, x: 250, y: 150, yawDeg: 0, guard: true }, { template: 'fx.Hq', owner: 2, x: 950, y: 1050, yawDeg: 0 }],
  skirmish: {
    faction: 'fx.AiUsa', start: 1, opponent: { kind: 'none' }, startingCash: 10000,
    slots: [{ kind: 'human', difficulty: null, faction: 'fx.AiUsa', color: 2, start: 1 }, { kind: 'ai', difficulty: 'normal', faction: 'fx.AiChina', color: 1, start: 2 }],
  },
};

type Host = ReturnType<typeof host>;
const world = (x: Host) => x.h.currentWorld as NonNullable<SimHost['currentWorld']>;
const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');
const movers = (x: Host): number[] => world(x).objects().filter((o) => o.owner === 1 && o.slots.locomotion !== undefined).map((o) => o.id);

function orderAt(x: Host, tick: number): Command | null {
  const ids = movers(x);
  if (ids.length === 0) return null;
  if (tick % 300 === 120) return { type: 'move', player: 1, objects: ids, to: { x: 400 + (tick % 7) * 20, y: 380 } };
  if (tick % 300 === 240) return { type: 'attackMove', player: 1, objects: ids.slice(0, 1), to: { x: 600, y: 640 } };
  return null;
}

function play(x: Host, ticks: number): string[] {
  const hashes: string[] = [];
  for (let i = 0; i < ticks; i++) {
    const order = orderAt(x, world(x).tick);
    if (order !== null) x.h.handle({ t: 'command', command: order });
    x.h.stepOnce();
    hashes.push(hex(world(x).hash()));
  }
  return hashes;
}

function save(x: Host): SimSaveState {
  x.h.handle({ t: 'save', id: 1 });
  const m = x.posted.filter((p): p is Extract<FromSim, { t: 'save' }> => p.t === 'save').pop();
  return (m as Extract<FromSim, { t: 'save' }>).state;
}

/** The plan a gen.save/2 load hands the worker: the replay half, and the checkpoint (`at` the save tick, or an older one taken earlier). */
const planOf = (s: SimSaveState, checkpoints: { tick: number; json: string }[] = [{ tick: s.tick, json: s.checkpoint as string }], simVersion = s.simVersion): RestorePlan => ({
  tick: s.tick, log: s.log, pending: s.pending, checkpoints: s.checkpoints, hash: s.hash, controllersHash: s.controllersHash, contentHash: s.contentHash as string,
  state: { simVersion, format: CHECKPOINT_FORMAT, checkpoints },
});

function load(plan: RestorePlan, simVersion = VERSION): { x: Host; result: RestoreResult; pumps: number } {
  const x = host(simVersion);
  x.h.handle({ t: 'init', setup, restore: structuredClone(plan) });
  let pumps = 0;
  for (; pumps < 1000 && x.h.isRestoring; pumps++) x.h.pump(pumps);
  const r = x.posted.find((p): p is Extract<FromSim, { t: 'restored' }> => p.t === 'restored');
  if (r === undefined) throw new Error(`no restored message (${x.posted.filter((p) => p.t === 'error').map((p) => (p as { message: string }).message).join('; ')})`);
  return { x, result: r.result, pumps };
}

function savedGame(ticks = 1000): { a: Host; state: SimSaveState } {
  const a = host();
  a.h.handle({ t: 'init', setup });
  play(a, ticks);
  a.h.handle({ t: 'command', command: { type: 'move', player: 1, objects: movers(a), to: { x: 700, y: 300 } } });
  return { a, state: save(a) };
}

describe('a save with a full-state checkpoint, and its load', () => {
  it('the save carries the checkpoint of the save tick, made by this build, without the command log (the replay half has it)', () => {
    const { state } = savedGame();
    expect(state.checkpointError).toBeNull();
    expect(state.simVersion).toBe(VERSION);
    const doc = JSON.parse(state.checkpoint as string) as { world: { tick: number; hash: string; controllersHash: string; log: { length: number } | null }; host: { stats: unknown } };
    expect(doc.world).toMatchObject({ tick: 1000, hash: state.hash, controllersHash: state.controllersHash });
    expect(doc.world.log?.length).toBe(state.log.length);
    expect(doc.host.stats).not.toBeNull();
  });

  it('a load of the same build restores the checkpoint: the save tick and hashes at once, with no replay', () => {
    const { state } = savedGame();
    const { x, result } = load(planOf(state));
    expect(result).toMatchObject({ ok: true, tick: 1000, hash: state.hash, controllersHash: state.controllersHash, via: 'checkpoint', from: 1000 });
    expect('fallback' in result && result.fallback !== undefined).toBe(false);
    expect(hex(world(x).hash())).toBe(state.hash);
    expect(x.h.isPaused).toBe(true);
    // the worker said it was restoring, and never that it was replaying
    expect(x.posted.some((p) => p.t === 'restoreProgress' && p.phase === 'checkpoint')).toBe(true);
    expect(x.posted.some((p) => p.t === 'restoreProgress' && p.phase !== 'checkpoint')).toBe(false);
    // the page gets the save tick's snapshot
    expect(x.posted.filter((p) => p.t === 'tick').pop()).toMatchObject({ tick: 1000 });
  });

  it('continuing 300 ticks after the checkpoint load gives the same hash every tick as continuing the original, the in-flight order included', () => {
    const { a, state } = savedGame();
    const { x } = load(planOf(state));
    const straight = play(a, 300);
    const loaded = play(x, 300);
    expect(loaded).toEqual(straight);
    expect(new Set(straight).size).toBeGreaterThan(250);
  });

  it('a game loaded from its checkpoint saves again to the same log, hash list, pending orders and state', () => {
    const { state } = savedGame();
    const { x } = load(planOf(state));
    const again = save(x);
    expect(again.log).toEqual(state.log);
    expect(again.checkpoints).toEqual(state.checkpoints);
    expect(again.pending).toEqual(state.pending);
    expect(again.hash).toBe(state.hash);
    expect(again.checkpoint).toBe(state.checkpoint);
  });

  it('an older checkpoint is restored and the rest replayed (a checkpoint at tick 600, the save at 1000)', () => {
    const a = host();
    a.h.handle({ t: 'init', setup });
    play(a, 600);
    const early = save(a);
    play(a, 400);
    a.h.handle({ t: 'command', command: { type: 'move', player: 1, objects: movers(a), to: { x: 700, y: 300 } } });
    const state = save(a);
    const { result } = load(planOf(state, [{ tick: 600, json: early.checkpoint as string }]));
    expect(result).toMatchObject({ ok: true, tick: 1000, hash: state.hash, controllersHash: state.controllersHash, via: 'checkpoint', from: 600 });
  });

  it('another build replays the log instead, and says why, naming both versions', () => {
    const { state } = savedGame();
    const { result } = load(planOf(state), 'sim-other-build');
    expect(result).toMatchObject({ ok: true, tick: 1000, hash: state.hash, via: 'replay', from: 0 });
    expect(result.ok && result.fallback).toMatch(/made by another build \(sim sim-test-1; this build is sim-other-build\)/);
  });

  it('a checkpoint that does not restore to the save\'s hashes is refused, and the load replays instead (a field changed in the checkpoint)', () => {
    const { state } = savedGame();
    // one player's money, changed inside the saved graph: the restored world hashes differently
    const tampered = (state.checkpoint as string).replace(/"money",(\d+)/, (_m, n: string) => `"money",${Number(n) + 1}`);
    expect(tampered).not.toBe(state.checkpoint);
    const { x, result } = load(planOf(state, [{ tick: state.tick, json: tampered }]));
    expect(result).toMatchObject({ ok: true, tick: 1000, hash: state.hash, controllersHash: state.controllersHash, via: 'replay' });
    expect(result.ok && result.fallback).toMatch(/refused \(tick 1000: the restored world hashes [0-9a-f]{8}, the checkpoint [0-9a-f]{8}/);
    expect(hex(world(x).hash())).toBe(state.hash);
  });

  it('a checkpoint of another format, or one that is not JSON, is refused the same way', () => {
    const { state } = savedGame(400);
    const plan = planOf(state);
    const other = load({ ...plan, state: { ...(plan.state as NonNullable<RestorePlan['state']>), format: CHECKPOINT_FORMAT + 1 } });
    expect(other.result).toMatchObject({ ok: true, via: 'replay', hash: state.hash });
    expect(other.result.ok && other.result.fallback).toMatch(/format \d+; this build reads \d+/);
    const broken = load(planOf(state, [{ tick: state.tick, json: '{"world":' }]));
    expect(broken.result).toMatchObject({ ok: true, via: 'replay', hash: state.hash });
  });
});
