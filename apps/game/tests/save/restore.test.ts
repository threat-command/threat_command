// Save and load in the sim host (docs/plans/save-load.md section 4): a save is the host's `saveState()`, a load is `init` with a restore plan that the worker replays. The fixture
// skirmish has a real AI controller on player 2 and a person on player 1 (commands sent the way the page sends them), so the controllers' state and the commands both count.
import { describe, expect, it } from 'vitest';
import type { Command } from '@threat-command/sim';
import { skirmishMap } from '../../../../packages/sim/tests/fixtures/skirmish';
import { skirmishParts, skirmishRuleset } from '../../../../packages/sim/tests/fixtures/skirmishEngine';
import type { FromSim, RestorePlan, RestoreResult, SimSaveState, SimSetup } from '../../src/sim/protocol';
import { CHECKPOINT_EVERY } from '../../src/sim/protocol';
import { SimHost } from '../../src/sim/simHost';
import { adviceFor } from '../../src/save/saveService';

function host() {
  const posted: FromSim[] = [];
  const h = new SimHost({ fixtures: { skirmish: { ruleset: skirmishRuleset, parts: skirmishParts, map: skirmishMap } }, now: () => 0 }, (m) => void posted.push(m));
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

/** Player 1's movers, as the page would select them. */
const movers = (x: Host): number[] => world(x).objects().filter((o) => o.owner === 1 && o.slots.locomotion !== undefined).map((o) => o.id);

/** What the person does: a move, a train order at the HQ's producer when it has one, an attack-move. */
function orderAt(x: Host, tick: number): Command | null {
  const ids = movers(x);
  if (ids.length === 0) return null;
  if (tick % 300 === 120) return { type: 'move', player: 1, objects: ids, to: { x: 400 + (tick % 7) * 20, y: 380 } };
  if (tick % 300 === 240) return { type: 'attackMove', player: 1, objects: ids.slice(0, 1), to: { x: 600, y: 640 } };
  return null;
}

/** Live play the way the worker runs it: snapshots, UI answers for a selection, placement questions, and the person's orders sent between ticks. Returns each tick's world hash. */
function play(x: Host, ticks: number, opts: { orders?: boolean } = {}): string[] {
  const hashes: string[] = [];
  for (let i = 0; i < ticks; i++) {
    const t = world(x).tick;
    if (opts.orders !== false) {
      const order = orderAt(x, t);
      if (order !== null) x.h.handle({ t: 'command', command: order });
    }
    if (t % 97 === 0) x.h.handle({ t: 'select', ids: movers(x).slice(0, 3) });
    if (t % 131 === 0) x.h.handle({ t: 'placement', query: { id: t, dozer: movers(x)[0] ?? 0, template: 'fx.Hq', x: 300, y: 300, yawDeg: 0 } });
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

const planOf = (s: SimSaveState): RestorePlan => ({
  tick: s.tick, log: s.log, pending: s.pending, checkpoints: s.checkpoints, hash: s.hash, controllersHash: s.controllersHash, contentHash: s.contentHash as string,
});

/** A load: a new host, `init` with the plan, pumped until the replay says how it ended. Structured clone, as the worker message would be. */
function load(plan: RestorePlan): { x: Host; result: RestoreResult } {
  const x = host();
  x.h.handle({ t: 'init', setup, restore: structuredClone(plan) });
  for (let i = 0; i < 1000 && x.h.isRestoring; i++) x.h.pump(i);
  const r = x.posted.find((p): p is Extract<FromSim, { t: 'restored' }> => p.t === 'restored');
  if (r === undefined) throw new Error(`no restored message (${x.posted.filter((p) => p.t === 'error').map((p) => (p as { message: string }).message).join('; ')})`);
  return { x, result: r.result };
}

/** A game played 1,000 ticks with orders, with one more order sent after the last tick (in flight at the save). */
function savedGame(): { a: Host; state: SimSaveState } {
  const a = host();
  a.h.handle({ t: 'init', setup });
  play(a, 1000);
  a.h.handle({ t: 'command', command: { type: 'move', player: 1, objects: movers(a), to: { x: 700, y: 300 } } });
  return { a, state: save(a) };
}

describe('a save and its load in the sim host', () => {
  it('records what a load needs: the log with the AI and person commands, the in-flight order, a checkpoint every 300 ticks, both hashes', () => {
    const { a, state } = savedGame();
    expect(state.world).toBe(true);
    expect(state.tick).toBe(1000);
    expect(state.hash).toBe(hex(world(a).hash()));
    expect(state.controllersHash).toBe(hex(world(a).controllersHash()));
    expect(state.controllersHash).not.toBe('00000000');
    expect(state.log.filter((c) => c.source === 'ai').length).toBeGreaterThanOrEqual(3);
    expect(state.log.filter((c) => c.source === 'player').length).toBeGreaterThan(4);
    expect(state.pending).toHaveLength(1);
    expect(state.pending[0]?.tick).toBe(1001);
    expect(state.checkpoints.map(([t]) => t)).toEqual([300, 600, 900]);
    expect(CHECKPOINT_EVERY).toBe(300);
  });

  it('a load stops paused at the save tick with the world hash and the controllers hash of the save', () => {
    const { state } = savedGame();
    const { x, result } = load(planOf(state));
    expect(result).toMatchObject({ ok: true, tick: 1000, hash: state.hash, controllersHash: state.controllersHash });
    expect(world(x).tick).toBe(1000);
    expect(hex(world(x).hash())).toBe(state.hash);
    expect(hex(world(x).controllersHash())).toBe(state.controllersHash);
    expect(x.h.isPaused).toBe(true);
    // the page gets the save tick's snapshot after the replay, and the replayed game saves to the same log (the AI commands came from the controllers again)
    expect(x.posted.filter((p) => p.t === 'tick').pop()).toMatchObject({ tick: 1000 });
    const again = save(x);
    expect(again.log).toEqual(state.log);
    expect(again.checkpoints).toEqual(state.checkpoints);
    expect(again.pending).toEqual(state.pending);
  });

  it('continuing 300 ticks after the load gives the same hash every tick as continuing without saving, the in-flight order included', () => {
    const { a, state } = savedGame();
    const { x } = load(planOf(state));
    const straight = play(a, 300);
    const loaded = play(x, 300);
    expect(loaded).toHaveLength(300);
    expect(loaded).toEqual(straight);
    // the order in flight at the save moved player 1's units on tick 1001 in both games
    expect(new Set(straight).size).toBeGreaterThan(250);
  });

  it('commands sent while a load replays are dropped: the replay is the save\'s, not the page\'s', () => {
    const { state } = savedGame();
    const x = host();
    x.h.handle({ t: 'init', setup, restore: planOf(state) });
    x.h.handle({ t: 'command', command: { type: 'move', player: 1, objects: movers(x), to: { x: 10, y: 10 } } });
    for (let i = 0; i < 1000 && x.h.isRestoring; i++) x.h.pump(i);
    expect(x.posted.find((p) => p.t === 'restored')).toMatchObject({ result: { ok: true } });
  });

  it('refuses a save of different content before the first tick, naming both content hashes', () => {
    const { state } = savedGame();
    const x = host();
    x.h.handle({ t: 'init', setup, restore: { ...planOf(state), contentHash: 'ffffffff' } });
    const err = x.posted.find((p): p is Extract<FromSim, { t: 'error' }> => p.t === 'error');
    expect(err?.message).toMatch(/different game content \(content hash ffffffff; this build has [0-9a-f]+\)/);
    // and the player is told the game was updated (or, with a mod on, that it may be the mods), not to try again
    expect(adviceFor(new Error(err?.message))).toContain('The game has been updated since you saved');
    expect(adviceFor(new Error(err?.message), 'Cheap Masons')).toContain('different mods or game content');
    expect(x.h.isRestoring).toBe(false);
  });

  it('refuses at the first checkpoint that differs (a build that plays the game differently), and when the save tick\'s hashes differ', () => {
    const { state } = savedGame();
    const bad = planOf(state);
    bad.checkpoints = bad.checkpoints.map(([t, h]) => [t, t === 600 ? '0badc0de' : h]);
    const diverged = load(bad);
    expect(diverged.result).toMatchObject({ ok: false, code: 'diverged', tick: 600, expected: '0badc0de' });
    expect(world(diverged.x).tick).toBe(600);
    expect(load({ ...planOf(state), hash: '12345678' }).result).toMatchObject({ ok: false, code: 'final', tick: 1000, expected: '12345678', got: state.hash });
    expect(load({ ...planOf(state), controllersHash: '12345678' }).result).toMatchObject({ ok: false, code: 'final', expected: '12345678', got: state.controllersHash });
  });

  it('a save of a game with no player orders loads too (the AI alone), and a host with no world saves nothing', () => {
    const a = host();
    a.h.handle({ t: 'init', setup });
    play(a, 400, { orders: false });
    const s = save(a);
    expect(load(planOf(s)).result).toMatchObject({ ok: true, hash: s.hash });
    const none = host();
    none.h.handle({ t: 'save', id: 9 });
    expect(none.posted.pop()).toMatchObject({ t: 'save', id: 9, state: { world: false } });
  });
});
