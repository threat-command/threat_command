import { describe, expect, it, vi } from 'vitest';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { MAX_REPLAYS, MAX_REPLAY_BYTES, ReplayLibrary } from '@threat-command/client/store/replays';
import type { SaveStart } from '../../src/save/types';
import type { ReplayFinish } from '../../src/sim/protocol';
import { ReplayService } from '../../src/replay/service';

const row = (n: number) => ({ id: `match-${n}`, finishedAt: new Date(Date.UTC(2026, 11, 14, 12, n)).toISOString() });
const start: SaveStart = { kind: '2050.skirmish', map: { id: 'map', label: 'Map', logicHash: 'a'.repeat(64) }, replayMatchId: 'match-1', setup: {}, slots: [] };
const finish: ReplayFinish = {
  matchId: 'match-1', winners: [1], stats: [], setup: { seed: 61, skirmish: { faction: 'Argent', start: 1, slots: [{ kind: 'human', difficulty: null, faction: 'Argent', color: 2, start: 1 }], opponent: { kind: 'none' } } },
  tape: { tick: 3, hash: '01234567', controllersHash: '89abcdef', contentHash: 'rules', simVersion: 'v1', mapHash: 'b'.repeat(64), log: [], checkpoints: [] },
};

function service(store: () => Promise<MemoryContentStore>, simVersion = 'v1') {
  const stopMatch = vi.fn();
  const send = vi.fn();
  const warn = vi.fn();
  const replays = new ReplayService({ store, simVersion, stopMatch, send, warn });
  return { replays, stopMatch, send, warn };
}

describe('2050 replay archive', () => {
  it('keeps the newest 20 recordings, with immutable completed summaries after eviction and reopen', async () => {
    const store = new MemoryContentStore();
    expect(MAX_REPLAYS).toBe(20);
    expect(MAX_REPLAY_BYTES).toBe(33_554_432);
    const lib = new ReplayLibrary(store, 'first');
    await Promise.all(Array.from({ length: 21 }, (_, i) => lib.write(row(i), { tick: i + 100 }, { log: [i] })));
    const again = new ReplayLibrary(store, 'second');
    expect((await again.list()).map((r) => r.id)).toEqual(Array.from({ length: 20 }, (_, i) => `match-${20 - i}`));
    expect(await again.read('match-0')).toBeNull();
    expect(await store.size('replays/match-0.json')).toBeNull();
    await again.write({ ...row(21), id: 'match-0' }, { tick: 200 }, { log: ['duplicate'] });
    expect((await again.completed()).at(-1)).toEqual({ entry: row(0), summary: { tick: 100 }, replayId: null });
    expect(await again.read('match-20')).toEqual({ log: [20] });
  });

  it('evicts oldest by byte budget and retains the summary of an oversize recording', async () => {
    const store = new MemoryContentStore();
    const lib = new ReplayLibrary(store, 'budget', { count: 20, bytes: 8 });
    await lib.write(row(0), 'first', 'old'); // 5 bytes with quotes
    await lib.write(row(1), 'second', 'new');
    await expect(lib.write(row(2), 'third', 'over budget')).rejects.toThrow('too large');
    expect((await lib.list()).map((e) => e.id)).toEqual(['match-1']);
    expect(await lib.completed()).toEqual([
      { entry: row(2), summary: 'third', replayId: null }, { entry: row(1), summary: 'second', replayId: 'match-1' }, { entry: row(0), summary: 'first', replayId: null },
    ]);
  });

  it('waits for the terminal write, restores through the port, and never tears down a score on preflight refusal', async () => {
    const store = new MemoryContentStore();
    const x = service(async () => store);
    x.replays.capture(start, finish);
    expect((await x.replays.list()).entries.map((e) => e.id)).toEqual(['match-1']);
    const stale = service(async () => store, 'v2');
    const noLaunch = vi.fn();
    await expect(stale.replays.open('match-1', noLaunch)).rejects.toThrow('different version of the simulation');
    await expect(stale.replays.open('missing', noLaunch)).rejects.toThrow('no longer in the library');
    expect(noLaunch).not.toHaveBeenCalled();
    expect(stale.stopMatch).not.toHaveBeenCalled();
    const next = service(async () => store);
    const states: unknown[] = [];
    next.replays.subscribe((s) => states.push(s));
    await next.replays.open('match-1', async (recorded) => {
      expect(recorded).toEqual(start);
      expect(next.stopMatch).toHaveBeenCalledTimes(1);
      next.replays.status({ phase: 'ready', tick: 0, paused: true, speed: 1, viewer: 1, message: null });
    });
    expect(states.at(-1)).toMatchObject({ phase: 'ready', tick: 0 });
    next.replays.exit();
    expect(next.send).toHaveBeenCalledExactlyOnceWith({ t: 'replay.exit' });
    expect(states.at(-1)).toBeNull();
  });

  it('labels replay storage session-only when the browser store is unavailable', async () => {
    const x = service(async () => { throw new Error('storage disabled'); });
    x.replays.capture(start, finish);
    expect(await x.replays.list()).toMatchObject({ entries: [{ id: 'match-1' }], notice: 'Browser storage is unavailable. Replays are kept only until this page closes.' });
    expect(x.warn).not.toHaveBeenCalled();
  });
});
