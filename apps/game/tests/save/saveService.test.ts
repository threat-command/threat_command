// The page's save service (apps/game/src/save/saveService.ts) against a stand-in App and a memory store: what a save holds, how a load drives the game's launcher and puts the
// view back, the refusals, the autosave cadence and the F5 / F9 keys.
import { describe, expect, it, vi } from 'vitest';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import type { SaveV1 } from '@threat-command/client/save/format';
import type { RestorePlan, RestoreResult, SimSaveState } from '../../src/sim/protocol';
import { SaveService, planOf } from '../../src/save/saveService';
import type { SaveHost } from '../../src/save/saveService';
import type { SaveView } from '../../src/save/types';

function fakeHost(over: { game?: string } = {}) {
  const said: string[] = [];
  const calls: string[] = [];
  let worldTick = 900;
  const view: SaveView = { camera: { x: 10, y: 20, zoom: 300, yaw: 0.5 }, selection: [7, 8], groups: { 2: [7] } };
  const host = {
    content: { id: over.game ?? '2050' },
    client: {
      stats: { tick: 900, paused: false } as { tick: number; paused: boolean } | null,
      restored: null as Promise<RestoreResult> | null,
      ready: { skirmish: { players: [{ player: 1, kind: 'human' as const, difficulty: null, faction: 'u2050.FactionArgent', color: 2, start: 1 }, { player: 2, kind: 'ai' as const, difficulty: 'hard', faction: 'u2050.FactionKiln', color: 1, start: 2 }] } },
      onRestoreProgress: (_t: number, _o: number) => undefined,
      saveState: async (): Promise<SimSaveState> => ({
        world: true, tick: worldTick, hash: '0000abcd', controllersHash: '1234abcd', contentHash: 'c0ffee', paused: false, speed: 2,
        log: [{ tick: 5, source: 'player', command: { type: 'stop', player: 1, objects: [7] } }], pending: [{ tick: worldTick + 1, source: 'player', command: { type: 'stop', player: 1, objects: [8] } }],
        checkpoints: [[300, 'aaaaaaaa'], [600, 'bbbbbbbb']],
      }),
      setSpeed: (s: number) => void calls.push(`speed ${s}`),
      resume: () => void calls.push('resume'),
      pause: () => void calls.push('pause'),
    },
    gameStart: { kind: '2050.skirmish', map: { id: 'u2050.seed-1', label: 'Seed 1', logicHash: 'feed' }, setup: { a: 1 }, slots: [] } as SaveHost['gameStart'],
    pendingRestore: null as RestorePlan | null,
    skirmishLive: true,
    lastOutcome: null as 'victory' | 'defeat' | null,
    saveView: () => structuredClone(view),
    loadView: (v: SaveView) => void calls.push(`view ${JSON.stringify(v)}`),
    leaveGame: () => void calls.push('leave'),
    sceneCanvas: () => null,
    say: (t: string) => void said.push(t),
  };
  return { host, said, calls, setTick: (t: number) => { worldTick = t; } };
}

function service(over: { game?: string } = {}) {
  const f = fakeHost(over);
  const store = new MemoryContentStore();
  const s = new SaveService(f.host as unknown as SaveHost, async () => store, 'build1');
  const launched: { save: SaveV1; plan: RestorePlan | null }[] = [];
  let result: RestoreResult = { ok: true, tick: 900, hash: '0000abcd', controllersHash: '1234abcd', ms: 5 };
  s.register('2050.skirmish', async (save) => {
    launched.push({ save, plan: f.host.pendingRestore });
    f.host.client.restored = Promise.resolve(result);
  });
  return { ...f, s, store, launched, refuse: (r: RestoreResult) => { result = r; } };
}

describe('the save service', () => {
  it('saves what a load needs: the start, the log, the checkpoints, the pending orders, the view, the speed, the players and the build', async () => {
    const { s } = service();
    expect(s.canSave()).toBe(true);
    const e = await s.save('  ');
    expect(e.title).toBe('Seed 1 0:30');
    const save = (await (await s.library()).read(e.id)) as SaveV1;
    expect(save.start).toEqual({ kind: '2050.skirmish', map: { id: 'u2050.seed-1', label: 'Seed 1', logicHash: 'feed' }, setup: { a: 1 }, slots: [] });
    expect(save.sim).toMatchObject({ tick: 900, hash: '0000abcd', controllersHash: '1234abcd', contentHash: 'c0ffee', checkpointEvery: 300, checkpoints: [[300, 'aaaaaaaa'], [600, 'bbbbbbbb']] });
    expect(save.sim.pending).toHaveLength(1);
    expect(save.client).toEqual({ camera: { x: 10, y: 20, zoom: 300, yaw: 0.5 }, selection: [7, 8], groups: { 2: [7] }, speed: 2 });
    expect(save.meta).toMatchObject({ game: '2050', kind: 'manual', build: 'build1', players: [{ player: 1, kind: 'human' }, { player: 2, kind: 'ai', difficulty: 'hard' }] });
  });

  it('marks a save of the guided first game, in the save and in its list row, and no other', async () => {
    const { s, host } = service();
    const plain = await s.save('plain');
    expect('guided' in plain).toBe(false);
    Object.assign(host.gameStart as object, { guided: true });
    const e = await s.save('guided');
    expect(e.guided).toBe(true);
    expect((await (await s.library()).list()).map((x) => [x.title, x.guided ?? false]).sort()).toEqual([['guided', true], ['plain', false]]);
  });

  it('cannot save a game with no start descriptor, no launcher for it, or one that is over', () => {
    const a = service();
    a.host.gameStart = null;
    expect(a.s.canSave()).toBe(false);
    const b = service();
    b.host.lastOutcome = 'defeat';
    expect(b.s.canSave()).toBe(false);
    const c = service();
    c.host.gameStart = { kind: 'zh.armies', map: { id: 'x', label: 'x', logicHash: null } };
    expect(c.s.canSave()).toBe(false);
  });

  it('a load leaves the game, hands the launcher the restore plan, then puts the view and speed back and resumes', async () => {
    const { s, launched, calls, host } = service();
    const e = await s.save('Mine');
    calls.length = 0;
    expect(await s.load(e.id)).toBe(true);
    const save = (await (await s.library()).read(e.id)) as SaveV1;
    expect(launched).toHaveLength(1);
    expect(launched[0]?.plan).toEqual(planOf(save));
    expect(calls).toEqual(['leave', `view ${JSON.stringify({ camera: { x: 10, y: 20, zoom: 300, yaw: 0.5 }, selection: [7, 8], groups: { 2: [7] }, speed: 2 })}`, 'speed 2', 'resume']);
    expect(host.pendingRestore).toBeNull();
    expect(s.lastLoad).toMatchObject({ id: e.id, tick: 900, hash: '0000abcd', savedHash: '0000abcd' });
  });

  it('saveForReload writes its own "<game>-recovery" save, leaves the quicksave and autosaves alone, and loading it puts the tick and the camera back', async () => {
    const { s, calls } = service();
    await s.quicksave();
    const r = await s.saveForReload();
    expect(r).toEqual({ id: '2050-recovery', tick: 900 });
    const list = await (await s.library()).list();
    expect(list.map((e) => e.id).sort()).toEqual(['2050-quicksave', '2050-recovery']);
    expect(list.find((e) => e.id === '2050-recovery')).toMatchObject({ title: 'Graphics recovery', tick: 900, kind: 'autosave' });
    calls.length = 0;
    expect(await s.load(r.id)).toBe(true);
    expect(calls).toContain(`view ${JSON.stringify({ camera: { x: 10, y: 20, zoom: 300, yaw: 0.5 }, selection: [7, 8], groups: { 2: [7] }, speed: 2 })}`);
  });

  it('refuses another game\'s save, a start it has no launcher for, and a replay the worker refused, saying why and putting nothing back', async () => {
    const zh = service({ game: 'zh' });
    zh.s.register('2050.skirmish', async () => undefined);
    const other = service();
    const e = await other.s.save('x');
    const save = (await (await other.s.library()).read(e.id)) as SaveV1;
    expect(await zh.s.loadSave(save)).toBe(false);
    expect(zh.said.pop()).toBe('This save is a 2050 game; this page plays zh. Open the 2050 game to load it.');
    const unknown = service();
    expect(await unknown.s.loadSave({ ...save, start: { ...save.start, kind: 'mystery' } })).toBe(false);
    expect(unknown.said.pop()).toBe('This version of the game cannot open this kind of save. Reload the page to update, then try again.');
    const refused = service();
    refused.refuse({ ok: false, code: 'diverged', tick: 600, expected: 'bbbbbbbb', got: 'cccccccc', message: 'This build plays the saved game differently: the world diverged by tick 600.' });
    expect(await refused.s.loadSave(save)).toBe(false);
    // the worker refuses the running game's restore too, so it is kept in the library instead
    expect(refused.said.pop()).toBe('The save could not be loaded. This version of the game plays it differently, so it cannot be continued. Reload the page to update, or load another save. The game you were playing is in your saves as “Before a failed load”.');
    expect(refused.s.lastRefusal).toBe('This build plays the saved game differently: the world diverged by tick 600.');
    expect((await (await refused.s.library()).list()).map((x) => x.id)).toEqual(['2050-recovery']);
    expect(refused.calls.some((c) => c.startsWith('view') || c === 'resume')).toBe(false);
    expect(refused.s.lastLoad).toBeNull();
  });

  it('a save made with other mods says so, names the mod that is on and the way back: load, quickload (F9) and the menu\'s line', async () => {
    // the words the worker's refusal reaches the page with (restore.test.ts holds them to the real host)
    const refusal = 'tick 0: This save was made with different game content (content hash 52eae58b; this build has e9055db2). The ruleset, the importer or the start overlays changed since.';
    const { s, host, said } = service();
    const e = await s.save('Mine');
    await s.quicksave();
    said.length = 0;
    s.register('2050.skirmish', async () => { throw new Error(refusal); });
    const menu: string[] = [];
    s.onLoadFailed = (line) => { menu.push(line); return false; };
    let mod: string | null = 'Cheap Masons';
    Object.assign(host, { modOn: () => mod });
    for (const load of [() => s.load(e.id), () => s.quickload()]) {
      expect(await load()).toBe(false);
      const line = said.pop() as string;
      expect(line).toContain('The save could not be loaded. It was made with different mods or game content. The mod “Cheap Masons” is on now. In Options, Mod Units, set the mods back');
      expect(line).not.toContain('Try again');
      expect(menu.pop()).toBe(line);
    }
    // with no mod on, the update comes first: most players have never used one
    mod = null;
    expect(await s.load(e.id)).toBe(false);
    expect(said.pop()).toContain('The save could not be loaded. The game has been updated since you saved, so this save cannot be continued.');
  });

  it('a load that fails puts the running game back where it was', async () => {
    const { s, host, said, calls, launched } = service();
    const e = await s.save('target');
    const save = (await (await s.library()).read(e.id)) as SaveV1;
    // the saved game is refused, the running one (taken at the load) starts
    let n = 0;
    s.register('2050.skirmish', async (x) => {
      launched.push({ save: x, plan: host.pendingRestore });
      host.client.restored = Promise.resolve(++n === 1
        ? { ok: false, code: 'diverged', tick: 600, expected: 'a', got: 'b', message: 'diverged at tick 600' }
        : { ok: true, tick: 900, hash: '0000abcd', controllersHash: '1234abcd', ms: 5 });
    });
    calls.length = 0;
    expect(await s.loadSave(save)).toBe(false);
    expect(launched.map((l) => l.save.meta.title)).toEqual(['target', 'Before a failed load']);
    expect(launched[1]?.plan).toMatchObject({ tick: 900, hash: '0000abcd' });
    expect(calls).toEqual(['leave', 'leave', expect.stringContaining('view '), 'speed 2', 'resume']);
    expect(said.pop()).toContain('Your game is where you left it.');
    expect(host.pendingRestore).toBeNull();
    expect((await (await s.library()).list()).map((x) => x.title)).toEqual(['target']);
  });

  it('autosaves every 5 game-minutes by the worker\'s tick (not a stale page tick from the last game), five slots', async () => {
    const { s, host, setTick } = service();
    s.gameStarted();
    host.client.stats = { tick: 9712, paused: false }; // the last game's tick, before the new game's first snapshot
    setTick(0);
    expect(await s.autosaveTick()).toBeNull();
    expect(await (await s.library()).list()).toEqual([]);
    for (const t of [8999, 9000, 17999, 18000, 27000, 36000, 45000, 54000]) {
      host.client.stats = { tick: t, paused: false };
      setTick(t);
      await s.autosaveTick();
    }
    const autos = (await (await s.library()).list()).filter((e) => e.kind === 'autosave');
    expect(autos.map((e) => e.tick).sort((a, b) => a - b)).toEqual([18000, 27000, 36000, 45000, 54000]);
  });

  it('F5 quicksaves and Shift+F9 quickloads (never F9 or Ctrl+F9, the camera keys) in a game; out of a game F5 is left to the browser', async () => {
    const { s, host, launched } = service();
    const listeners: ((e: KeyboardEvent) => void)[] = [];
    const win = { addEventListener: (_t: string, l: (e: KeyboardEvent) => void) => listeners.push(l) } as unknown as Window;
    s.start(win);
    const press = (key: string, mods: { shiftKey?: boolean; ctrlKey?: boolean } = {}): { prevented: boolean } => {
      const ev = { key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods, repeat: false, target: null, prevented: false, preventDefault() { this.prevented = true; } };
      for (const l of listeners) l(ev as unknown as KeyboardEvent);
      return ev;
    };
    expect(press('F5').prevented).toBe(true);
    // the save runs async after the key; wait for it rather than a fixed 10 ms, which a loaded machine overruns
    await vi.waitFor(async () => expect((await (await s.library()).list()).map((e) => e.id)).toEqual(['2050-quicksave']), { timeout: 5000 });
    expect(press('F9').prevented).toBe(false);
    expect(press('F9', { ctrlKey: true }).prevented).toBe(false);
    expect(press('F9', { ctrlKey: true, shiftKey: true }).prevented).toBe(false);
    expect(launched).toHaveLength(0);
    expect(press('F9', { shiftKey: true }).prevented).toBe(true);
    await vi.waitFor(() => expect(launched).toHaveLength(1), { timeout: 5000 });
    host.gameStart = null;
    expect(press('F5').prevented).toBe(false);
  });
});
