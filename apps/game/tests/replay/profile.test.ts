import { expect, it, vi } from 'vitest';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { ReplayLibrary } from '@threat-command/client/store/replays';
import { ReplayService } from '../../src/replay/service';
import type { SaveStart } from '../../src/save/types';
import type { ReplayFinish, SkirmishSlotSetup } from '../../src/sim/protocol';

const ARGENT = 'u2050.FactionArgent';
const KILN = 'u2050.FactionKiln';
const FRAY = 'u2050.FactionFray';
const SESSION = 'Browser storage is unavailable. Replays are kept only until this page closes.';

function service(store: () => Promise<MemoryContentStore>) {
  return new ReplayService({ store, simVersion: 'v1', stopMatch: vi.fn(), send: vi.fn(), warn: vi.fn() });
}

function capture(replays: ReplayService, id: string, faction: string, winners: number[], general?: string, kind = '2050.skirmish', roster?: SkirmishSlotSetup[]) {
  const start: SaveStart = { kind, map: { id: 'test-map', label: 'Test Map', logicHash: 'a'.repeat(64) }, replayMatchId: id, setup: {}, slots: [] };
  const slots: SkirmishSlotSetup[] = roster ?? [
    { kind: 'human', difficulty: null, faction, color: 1, start: 1, ...(general === undefined ? {} : { general }) },
    { kind: 'ai', difficulty: 'easy', faction: KILN, color: 2, start: 2 },
    { kind: 'ai', difficulty: 'hard', faction: FRAY, color: 3, start: 3 },
  ];
  const finish: ReplayFinish = {
    matchId: id, winners, stats: [], setup: { seed: 61, skirmish: { faction, start: 1, opponent: { kind: 'none' }, slots } },
    tape: { tick: 900, hash: '01234567', controllersHash: '89abcdef', contentHash: 'rules', simVersion: 'v1', mapHash: 'b'.repeat(64), log: [], checkpoints: [] },
  };
  replays.capture(start, finish);
}

it('projects completed skirmishes newest first, waits for the pending write, and reloads the same metadata', async () => {
  const store = new MemoryContentStore();
  const replays = service(async () => store);
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2026-12-14T12:00:00Z'));
    capture(replays, 'win', ARGENT, [1], 'skyward');
    vi.setSystemTime(new Date('2026-12-14T12:03:00Z'));
    capture(replays, 'draw', KILN, []);
    vi.setSystemTime(new Date('2026-12-14T12:01:00Z'));
    capture(replays, 'loss', ARGENT, [2], 'skyward');
    vi.setSystemTime(new Date('2026-12-14T12:02:00Z'));
    capture(replays, 'standard', ARGENT, [1, 2], 'standard');
    vi.setSystemTime(new Date('2026-12-14T12:04:00Z'));
    capture(replays, 'non-2050', 'usa', [1], undefined, 'setup.skirmish');
  } finally { vi.useRealTimers(); }

  const profile = await replays.loadProfile();
  expect(profile.history.map(({ entry, replayId }) => [entry.id, entry.result, replayId])).toEqual([
    ['draw', 'draw', 'draw'], ['standard', 'victory', 'standard'], ['loss', 'defeat', 'loss'], ['win', 'victory', 'win'],
  ]);
  expect(profile.history[0]?.entry).toEqual({
    id: 'draw', finishedAt: '2026-12-14T12:03:00.000Z', mapLabel: 'Test Map', tick: 900, result: 'draw',
    players: [{ player: 1, faction: KILN, team: 0 }, { player: 2, faction: KILN, difficulty: 'easy', team: 0 }, { player: 3, faction: FRAY, difficulty: 'hard', team: 0 }],
  });
  expect(profile.history[0]?.opponents).toEqual([
    { player: 2, faction: KILN, difficulty: 'easy', team: 0 }, { player: 3, faction: FRAY, difficulty: 'hard', team: 0 },
  ]);
  expect(profile.factions).toEqual([
    { faction: ARGENT, general: null, played: 3, won: 2 }, { faction: KILN, general: null, played: 1, won: 0 },
  ]);
  expect(profile.generals).toEqual([
    { faction: ARGENT, general: 'skyward', played: 2, won: 1 }, { faction: ARGENT, general: 'standard', played: 1, won: 1 },
    { faction: KILN, general: 'standard', played: 1, won: 0 },
  ]);
  const writes = store.writes;
  expect(await service(async () => store).loadProfile()).toEqual(profile);
  expect(store.writes).toBe(writes);
});

it('reports only the Easiest foe in an Ashgrove victory with two Hard allies', async () => {
  const store = new MemoryContentStore();
  const replays = service(async () => store);
  capture(replays, 'ashgrove', ARGENT, [1, 2, 4], undefined, '2050.skirmish', [
    { kind: 'human', difficulty: null, faction: ARGENT, color: 1, start: 1, team: 1 },
    { kind: 'ai', difficulty: 'hard', faction: KILN, color: 2, start: 2, team: 1 },
    { kind: 'ai', difficulty: 'easiest', faction: FRAY, color: 3, start: 3, team: 2 },
    { kind: 'ai', difficulty: 'hard', faction: FRAY, color: 4, start: 4, team: 1 },
  ]);
  const { history } = await replays.loadProfile();
  expect(history[0]).toMatchObject({
    entry: { result: 'victory' },
    opponents: [{ player: 3, faction: FRAY, team: 2, difficulty: 'easiest' }],
  });
  expect((await service(async () => store).loadProfile()).history).toEqual(history);
});

it('keeps mixed enemy difficulties, including unteamed enemies, and distinguishes no opponents', async () => {
  const store = new MemoryContentStore();
  const replays = service(async () => store);
  const roster: SkirmishSlotSetup[] = [
    { kind: 'human', difficulty: null, faction: ARGENT, color: 1, start: 1, team: 1 },
    { kind: 'ai', difficulty: 'hard', faction: KILN, color: 2, start: 2, team: 1 },
    { kind: 'ai', difficulty: 'normal', faction: FRAY, color: 3, start: 3, team: 2 },
    { kind: 'ai', difficulty: 'hard', faction: FRAY, color: 4, start: 4, team: 0 },
  ];
  capture(replays, 'mixed-teams', ARGENT, [2], undefined, '2050.skirmish', roster);
  capture(replays, 'no-enemy', ARGENT, [1, 2], undefined, '2050.skirmish', roster.slice(0, 2));
  const { history } = await replays.loadProfile();
  expect(history.find((row) => row.entry.id === 'mixed-teams')?.opponents).toEqual([
    { player: 3, faction: FRAY, team: 2, difficulty: 'normal' }, { player: 4, faction: FRAY, team: 0, difficulty: 'hard' },
  ]);
  expect(history.find((row) => row.entry.id === 'no-enemy')?.opponents).toEqual([]);
});

it('keeps an evicted match and its original result without restoring the tape or double-counting its ID', async () => {
  const store = new MemoryContentStore();
  const replays = service(async () => store);
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    for (let i = 0; i < 21; i++) {
      vi.setSystemTime(new Date(Date.UTC(2026, 11, 14, 12, i)));
      capture(replays, `match-${i}`, ARGENT, i === 0 ? [1] : [2]);
    }
  } finally { vi.useRealTimers(); }
  const before = await replays.loadProfile();
  expect(before.history).toHaveLength(21);
  expect(before.history[0]).toMatchObject({ entry: { id: 'match-20' }, replayId: 'match-20' });
  expect(before.history.at(-1)).toMatchObject({ entry: { id: 'match-0', result: 'victory' }, replayId: null });
  expect(before.generals).toEqual([{ faction: ARGENT, general: 'standard', played: 21, won: 1 }]);
  expect(await store.size('replays/match-0.json')).toBeNull();

  const reopened = service(async () => store);
  capture(reopened, 'match-0', KILN, []);
  expect(await reopened.loadProfile()).toEqual(before);
  expect((await reopened.list()).entries).toHaveLength(20);
});

it('retains legacy history and totals without guessing opponents, and skips otherwise malformed rows', async () => {
  const store = new MemoryContentStore();
  const library = new ReplayLibrary(store, 'profile-test');
  const entry = { id: 'good', finishedAt: '2026-12-14T17:00:00.000Z', mapLabel: 'Test Map', tick: 900, result: 'defeat', players: [{ player: 2, faction: KILN, difficulty: 'hard' }, { player: 1, faction: ARGENT }] };
  await library.write(entry, null, {});
  await library.write({ ...entry, id: 'no-players', players: undefined }, null, {});
  await library.write({ ...entry, id: 'broken-player', players: [...entry.players, null] }, null, {});
  await library.write({ ...entry, id: 'no-local', players: entry.players.slice(0, 1) }, null, {});
  await library.write({ ...entry, id: 'no-tick', tick: undefined }, null, {});
  await library.write({ ...entry, id: 'no-result', result: undefined }, null, {});
  await library.write({ ...entry, id: 'bad-date', finishedAt: 'not a date' }, null, {});

  expect(await service(async () => store).loadProfile()).toEqual({
    history: [{ entry, replayId: 'good', opponents: null }], factions: [{ faction: ARGENT, general: null, played: 1, won: 0 }],
    generals: [{ faction: ARGENT, general: 'standard', played: 1, won: 0 }], notice: SESSION,
  });
});

it('returns a safe empty profile when the index is missing or unreadable, and uses the existing session fallback', async () => {
  const empty = { history: [], factions: [], generals: [] };
  const store = new MemoryContentStore();
  const replays = service(async () => store);
  expect(await replays.loadProfile()).toEqual({ ...empty, notice: SESSION });
  await store.write('replays/library.json', new TextEncoder().encode('{broken json'));
  expect(await replays.loadProfile()).toEqual({ ...empty, notice: 'The replay library index cannot be read.' });

  const fallback = service(async () => { throw new Error('storage disabled'); });
  capture(fallback, 'session', ARGENT, [1]);
  expect(await fallback.loadProfile()).toMatchObject({ history: [{ replayId: 'session' }], notice: SESSION });
  expect(await fallback.list()).toMatchObject({ entries: [{ id: 'session' }], notice: SESSION });
});

it('reports the existing write warning while still reading completed matches', async () => {
  const store = new MemoryContentStore();
  const replays = service(async () => store);
  capture(replays, 'saved', ARGENT, [1]);
  await replays.loadProfile();
  capture(replays, 'invalid id', KILN, [1]);
  const profile = await replays.loadProfile();
  expect(profile.history.map(({ entry }) => entry.id)).toEqual(['saved']);
  expect(profile.notice).toBe(`${SESSION} The last replay could not be saved. Invalid replay id.`);
});
