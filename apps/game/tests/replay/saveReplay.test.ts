// Save replay (docs/plans/save-load.md section 10, stage 3): the score screen keeps the match just finished as a `.tcreplay` file, the library's own `gen.replay/0` record, and
// Replays > Open file plays that file back without adding it to the library (so the profile does not count the match twice).
import { describe, expect, it, vi } from 'vitest';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import type { SaveStart } from '../../src/save/types';
import type { ReplayFinish } from '../../src/sim/protocol';
import { ReplayService, readReplayFile, replayFileName } from '../../src/replay/service';

const start: SaveStart = { kind: '2050.skirmish', map: { id: 'map', label: 'Calder Ford', logicHash: 'a'.repeat(64) }, replayMatchId: 'match-1', setup: {}, slots: [] };
const finish: ReplayFinish = {
  matchId: 'match-1', winners: [1], stats: [], setup: { seed: 61, skirmish: { faction: 'Argent', start: 1, slots: [{ kind: 'human', difficulty: null, faction: 'Argent', color: 2, start: 1 }], opponent: { kind: 'none' } } },
  tape: { tick: 3, hash: '01234567', controllersHash: '89abcdef', contentHash: 'rules', simVersion: 'v1', mapHash: 'b'.repeat(64), log: [], checkpoints: [] },
};

function service(o: { current?: () => string | null; simVersion?: string; store?: MemoryContentStore } = {}) {
  const store = o.store ?? new MemoryContentStore();
  const replays = new ReplayService({ store: async () => store, simVersion: o.simVersion ?? 'v1', stopMatch: vi.fn(), send: vi.fn(), warn: vi.fn(), currentMatch: o.current ?? (() => 'match-1') });
  return { replays, store };
}

const blob = (text: string): Blob => new Blob([text], { type: 'application/json' });

describe('Save replay and Open file', () => {
  it('names the file after the map, the result and when the match ended, in characters any disk takes', () => {
    const at = new Date(2026, 11, 17, 19, 57).toISOString();
    expect(replayFileName({ mapLabel: 'Calder Ford', result: 'victory', finishedAt: at })).toBe('Calder Ford - Victory - 2026-12-17 1957.tcreplay');
    expect(replayFileName({ mapLabel: 'North/South: Ridge?', result: 'defeat', finishedAt: at })).toBe('North_South_ Ridge_ - Defeat - 2026-12-17 1957.tcreplay');
    expect(replayFileName({ mapLabel: '', result: 'draw', finishedAt: 'not a date' })).toBe('Skirmish - Draw.tcreplay');
  });

  it('answers none for a game that is not recorded, later while the match goes on, and ready once it has ended', async () => {
    expect(await service({ current: () => null }).replays.currentMatchState()).toBe('none');
    const { replays } = service();
    expect(await replays.currentMatchState()).toBe('later');
    await expect(replays.currentMatchFile()).rejects.toThrow('a match is recorded when it ends');
    replays.capture(start, finish);
    expect(await replays.currentMatchState()).toBe('ready');
  });

  it('finds the recording in the library after a reload (nothing in memory), and not for another match', async () => {
    const store = new MemoryContentStore();
    service({ store }).replays.capture(start, finish);
    const first = service({ store });
    await first.replays.list(); // the capture's write has landed
    const reloaded = service({ store });
    expect(await reloaded.replays.currentMatchState()).toBe('ready');
    expect(await service({ store, current: () => 'match-2' }).replays.currentMatchState()).toBe('later');
  });

  it('writes the recording as a file that reads back as the same record, and plays it without adding it to the library', async () => {
    const { replays } = service();
    replays.capture(start, finish);
    const file = await replays.currentMatchFile();
    expect(file.name).toMatch(/^Calder Ford - Victory - \d{4}-\d\d-\d\d \d{4}\.tcreplay$/);
    const record = await readReplayFile(new Blob([file.bytes as BlobPart]), 'v1');
    expect(record.entry).toMatchObject({ id: 'match-1', mapLabel: 'Calder Ford', result: 'victory', tick: 3 });

    // a second page (another computer, or the library rotated it out) opens the file
    const other = service({ current: () => null });
    const launch = vi.fn(async (s: SaveStart, entry: { id: string }) => {
      expect(s).toEqual(start);
      expect(entry.id).toBe('match-1');
      other.replays.status({ phase: 'ready', tick: 0, paused: true, speed: 1, viewer: 1, message: null });
    });
    await other.replays.openFile(new Blob([file.bytes as BlobPart]), launch);
    expect(launch).toHaveBeenCalledTimes(1);
    expect(other.replays.recording?.entry.id).toBe('match-1');
    expect((await other.replays.list()).entries).toEqual([]);
  });

  it('refuses a file over the size cap before reading it', async () => {
    const big = { size: 64 * 1024 * 1024 + 1, arrayBuffer: () => { throw new Error('read'); } } as unknown as Blob;
    await expect(readReplayFile(big, 'v1')).rejects.toThrow('too large');
  });

  it('refuses a file that is not a replay, a damaged one, and one from another version of the simulation, before anything launches', async () => {
    const { replays } = service();
    replays.capture(start, finish);
    const good = new TextDecoder().decode((await replays.currentMatchFile()).bytes);
    const launch = vi.fn(async () => undefined);
    await expect(readReplayFile(blob('{"hello":"world"}'), 'v1')).rejects.toThrow('This file is not a replay.');
    await expect(readReplayFile(blob('not json at all'), 'v1')).rejects.toThrow('This file is not a replay.');
    await expect(readReplayFile(blob(JSON.stringify({ ...JSON.parse(good), entry: null })), 'v1')).rejects.toThrow('damaged');
    const stale = service({ simVersion: 'v2', current: () => null });
    await expect(stale.replays.openFile(blob(good), launch)).rejects.toThrow('different version of the simulation');
    expect(launch).not.toHaveBeenCalled();
  });
});
