import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { setActiveContentSet } from '@threat-command/client/content/contentSet';
import { chooseContentSet } from '../../src/content/games';
import { ReplayService } from '../../src/replay/service';
import { recordReplay } from '../../src/replay/record';
import type { ReplayControl, ReplayFinish, ReplayStatus } from '../../src/sim/protocol';
import { defaultForm } from '../../src/editor/ui/generate';
import { Shell2050 } from '../../src/ui/theme2050/shell';
import { newSetup } from '../../src/ui/theme2050/setupModel';
import { FakeElement, installFakeDom } from './fakeDom';

let dom: ReturnType<typeof installFakeDom>;
beforeEach(() => {
  dom = installFakeDom();
  Object.assign(document, { getElementById: () => null, addEventListener: vi.fn(), removeEventListener: vi.fn(), createTextNode: (text: string) => Object.assign(new FakeElement('#text'), { textContent: text }) });
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), setInterval: () => 0, clearInterval: vi.fn(), matchMedia: () => ({ matches: true }), innerWidth: 360, innerHeight: 720 });
  vi.stubGlobal('ResizeObserver', class { observe(): void {} });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});
afterEach(() => { setActiveContentSet(null); dom.restore(); vi.unstubAllGlobals(); });

const hash = 'a'.repeat(64);
const slots = [
  { kind: 'human', faction: 'u2050.FactionArgent', difficulty: null, start: 1, color: 1 },
  { kind: 'ai', faction: 'u2050.FactionKiln', difficulty: 'normal', start: 2, color: 2 },
];
const start = {
  kind: '2050.skirmish', replayMatchId: 'match-1', slots, map: { label: 'Seed 41', id: 'map', logicHash: hash },
  setup: { model: { cash: 10000 }, map: { source: 'generate', form: defaultForm(41, 'generic.temperate') } },
  prelude: { ticks: 9000, difficulty: 'normal', seed: 123 },
};
const ready: ReplayStatus = { phase: 'ready', paused: true, tick: 0, viewer: 1, speed: 1, message: null };
const at = (root: FakeElement, act: string): FakeElement => {
  const button = root.querySelector(`[data-act="${act}"]`);
  if (!button) throw new Error(`Missing ${act}`);
  return button;
};
const click = (root: FakeElement, name: string): void => at(root, name).fire('click');
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** The actual shell, service and in-memory archive; the app boundary records the launch and supplies worker statuses. */
function game(simVersion = 'v1', logicHash = hash) {
  const store = new MemoryContentStore();
  const commands: ReplayControl[] = [];
  const stopMatch = vi.fn();
  const service = new ReplayService({ store: async () => store, simVersion, send: (c) => commands.push(c), stopMatch, warn: vi.fn() });
  const capture = (id = 'match-1', players: (typeof slots[number] & { general?: string })[] = slots, winners = [1]) => service.capture({ ...start, slots: players, replayMatchId: id }, {
    matchId: id, winners, stats: [], setup: { seed: 7, skirmish: { slots: players } },
    tape: { simVersion: 'v1', tick: 10800, hash: '12345678', controllersHash: '87654321', contentHash: hash, mapHash: hash, log: [], checkpoints: [] },
  } as unknown as ReplayFinish);
  const beginRulesSkirmishOn = vi.fn(async () => service.status(ready));
  const content = chooseContentSet(new URLSearchParams('game=2050'));
  setActiveContentSet(content);
  const app = { content, uiHost: { bridge: {} }, replays: service, beginRulesSkirmishOn, setCameraPose: vi.fn(), pendingStart: null };
  const generate = vi.fn(async () => ({ id: 'map', files: {}, logicHash }));
  const shell = new Shell2050(app as never, {} as never, { maps: { generate }, skinPack: () => ({}), storage: null } as never);
  shell.state = 'menu';
  shell.menu.show();
  const screen = shell.replays!;
  const list = screen.list as unknown as FakeElement;
  const controls = screen.controls as unknown as FakeElement;
  const menu = shell.menu.el as unknown as FakeElement;
  const score = shell.score.el as unknown as FakeElement;
  function scores(): void {
    shell.state = 'score';
    shell.menu.hide();
    shell.score.show('victory', 10800, [], null);
    click(score, 'score-replays');
  }
  return { shell, app, service, store, commands, stopMatch, capture, generate, menu, scores, score, list, controls };
}

describe('2050 Profile through the main menu and archive', () => {
  it('shows the session notice and empty state, then rereads completed games and returns focus on Escape', async () => {
    const g = game();
    const opener = at(g.menu, 'profile');
    const focus = vi.spyOn(opener, 'focus');
    opener.fire('click');
    await g.service.loadProfile();
    await settle();
    const profile = (g.shell.root as unknown as FakeElement).querySelector('.sh-profile')!;
    expect(g.menu.hidden).toBe(true);
    expect(profile.textContent).toContain('only until this page closes');
    expect(at(profile, 'profile-retry').hidden).toBe(false);
    expect(profile.querySelector('table')).toBeNull();
    g.capture();
    click(profile, 'profile-retry');
    await g.service.loadProfile();
    await settle();
    expect(profile.textContent).toContain('1 win in 1 skirmish');
    expect(profile.querySelectorAll('tbody')[0]?.querySelectorAll('tr').map((tr) => tr.children.map((cell) => cell.textContent)))
      .toEqual([['Argent', '1', '1'], ['Standard', '1', '1']]);
    profile.fire('keydown', { key: 'Escape', preventDefault: vi.fn(), stopPropagation: vi.fn() });
    expect(profile.hidden).toBe(true);
    expect(g.menu.hidden).toBe(false);
    expect(focus).toHaveBeenCalledOnce();
  });

  it('displays named generals, mixed difficulty, date and draws without leaking ids or counting a draw as a win', async () => {
    const g = game();
    g.capture('named', [{ ...slots[0]!, general: 'skyward' }, slots[1]!, { ...slots[1]!, difficulty: 'hard', start: 3, color: 3 }], []);
    g.capture('standard');
    click(g.menu, 'profile');
    const { history } = await g.service.loadProfile();
    await settle();
    const profile = (g.shell.root as unknown as FakeElement).querySelector('.sh-profile')!;
    expect(profile.textContent).not.toContain('u2050.');
    expect(profile.textContent).toContain('1 win in 2 skirmishes');
    expect(profile.querySelector('tbody')?.querySelectorAll('tr').map((tr) => tr.children.map((cell) => cell.textContent)))
      .toEqual([['Argent', '1', '2'], ['Skyward', '0', '1'], ['Standard', '1', '1']]);
    const draw = profile.querySelector('[data-result="draw"]')!;
    expect(draw.textContent).toMatch(/Argent.*Skyward.*Medium AI, Hard AI.*draw.*6:00/);
    expect(draw.querySelector('time')?.getAttribute('datetime')).toBe(history.find((m) => m.entry.id === 'named')!.entry.finishedAt);
    expect(draw.querySelector('time')?.textContent).toMatch(/\d{4}/);
  });

  it('distinguishes empty history from a failed read and ignores late data after reopening', async () => {
    const g = game();
    const empty = { history: [], factions: [], generals: [], notice: null };
    let complete!: () => void;
    vi.spyOn(g.service, 'loadProfile').mockImplementationOnce(() => new Promise((resolve) => {
      complete = () => resolve({ ...empty, notice: 'Old read' });
    })).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(empty);
    click(g.menu, 'profile');
    const profile = (g.shell.root as unknown as FakeElement).querySelector('.sh-profile')!;
    click(profile, 'profile-back');
    click(g.menu, 'profile');
    await settle();
    expect(profile.textContent).toContain('Could not read');
    expect(at(profile, 'profile-retry').hidden).toBe(false);
    click(profile, 'profile-retry');
    complete(); await settle();
    expect(profile.textContent).toContain('Finish a skirmish');
    expect(profile.textContent).not.toContain('Old read');
    expect(at(profile, 'profile-retry').hidden).toBe(true);
  });

  it('keeps expired matches in totals but offers Watch only for retained recordings, then uses the D9 transport and exit', async () => {
    const g = game();
    for (let i = 0; i < 21; i++) g.capture(`match-${i}`);
    click(g.menu, 'profile');
    await g.service.loadProfile();
    await settle();
    const profile = (g.shell.root as unknown as FakeElement).querySelector('.sh-profile')!;
    expect(profile.textContent).toContain('21 wins in 21 skirmishes');
    expect(profile.querySelectorAll('li')).toHaveLength(21);
    expect(profile.querySelectorAll('[data-act="profile-watch"]')).toHaveLength(20);
    expect(profile.querySelector('.sh-profile__missing')?.textContent).toBe('Replay unavailable');
    expect(at(profile, 'profile-watch').textContent).toMatch(/Seed 41.*Argent.*Standard.*Medium AI.*victory.*6:00.*Watch/);
    click(profile, 'profile-watch');
    await settle();
    expect(profile.hidden).toBe(true);
    expect(g.shell.state).toBe('replay');
    expect(g.controls.hidden).toBe(false);
    expect(g.app.beginRulesSkirmishOn).toHaveBeenCalledOnce();
    click(g.controls, 'replay-exit');
    await settle();
    expect(g.list.hidden).toBe(false);
    expect(at(g.list, 'replays-back').textContent).toBe('Main menu');
    click(g.list, 'replays-back');
    click(g.menu, 'profile');
    await settle();
    expect(profile.textContent).toContain('21 wins in 21 skirmishes');
  });

  it('marks a replay from another simulation version in the list and cannot watch it', async () => {
    const g = game('newer');
    g.capture();
    click(g.menu, 'replays');
    await g.service.list();
    await settle();
    const row = at(g.list, 'replay-watch');
    expect(row.getAttribute('aria-disabled')).toBe('true');
    expect(row.textContent).toContain('Older version');
    expect(row.textContent).not.toContain('Watch');
    expect(row.getAttribute('title')).toBe('This match was recorded on an older version of the game, so it cannot be watched.');
    const open = vi.spyOn(g.service, 'open');
    click(g.list, 'replay-watch');
    await settle();
    expect(open).not.toHaveBeenCalled();
  });

  it('returns to the same history button if the archive refuses the recording before launch', async () => {
    const g = game('newer');
    g.capture();
    click(g.menu, 'profile');
    await g.service.loadProfile();
    await settle();
    const profile = (g.shell.root as unknown as FakeElement).querySelector('.sh-profile')!;
    const focus = vi.spyOn(at(profile, 'profile-watch'), 'focus');
    click(profile, 'profile-watch');
    await settle();
    expect(g.list.textContent).toContain('different version');
    expect(at(g.list, 'replays-retry').hidden).toBe(true);
    expect(at(g.list, 'replays-back').textContent).toBe('Profile');
    click(g.list, 'replays-back');
    expect(profile.hidden).toBe(false);
    expect(focus).toHaveBeenCalledOnce();
    expect(g.stopMatch).not.toHaveBeenCalled();
    click(profile, 'profile-back');
    expect(g.menu.hidden).toBe(false);
  });
});

describe('2050 replay library and transport', () => {
  it('hands the resolved core map name to the game when launching without a precompiled map', async () => {
    const { app } = game();
    const maps = {
      coreSource: async () => ({ 'map.json': new TextEncoder().encode('{}') }),
      compile: async () => ({ id: 's1-first-light', files: {}, logicHash: hash, heights: new Uint8Array(4),
        map: { label: 'First Light', grid: { samplesX: 2, samplesY: 2, border: 0 }, boundaries: [], startPositions: [], objects: [], waterAreas: [] } }),
      paletteOf: () => ({ supply: { main: 'main', expansion: 'expansion' } }),
    };
    const host = { ...app, controlBar: { radarCanvasEl: {} } };
    const shell = new Shell2050(host as never, {} as never, { maps, skinPack: () => ({}), storage: null } as never);
    const descriptors: unknown[] = [];
    host.beginRulesSkirmishOn.mockImplementation(async () => { descriptors.push(structuredClone(host.pendingStart)); });
    vi.useFakeTimers();
    try {
      const launching = shell.launch(newSetup({ source: 'core', slug: 's1-first-light' }, 2), null, slots as never);
      const title = shell.load.el.querySelector('.sh-load__title')!;
      expect(title.textContent).toBe('Map');
      await launching;
      expect(shell.lastError).toBeNull();
      expect(descriptors).toMatchObject([{ map: { id: 's1-first-light', label: 'First Light' } }]);
      expect(title.textContent).toBe('First Light');
    } finally { vi.useRealTimers(); }
  });

  it('a campaign load screen names the mission, not Skirmish', async () => {
    const { app } = game();
    const maps = {
      coreMeta: async () => ({ players: 4 }),
      coreSource: async () => ({ 'map.json': new TextEncoder().encode('{}') }),
      compile: async () => ({ id: 'redcut', files: {}, logicHash: hash, heights: new Uint8Array(4),
        map: { label: 'Redcut Quarry', grid: { samplesX: 2, samplesY: 2, border: 0 }, boundaries: [], startPositions: [], objects: [], waterAreas: [] } }),
      paletteOf: () => ({ supply: { main: 'main', expansion: 'expansion' } }),
    };
    const host = { ...app, controlBar: { radarCanvasEl: {} } };
    const shell = new Shell2050(host as never, {} as never, { maps, skinPack: () => ({}), storage: null } as never);
    configureSides([['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }], ['null-directive', { faction: 'u2050.FactionNull', label: 'Null Directive', family: 'null-directive' }]]);
    vi.useFakeTimers();
    try {
      shell.state = 'menu'; // the shell is past its boot
      await shell.startMission('redcut', 'easy');
      expect(shell.lastError).toBeNull();
      expect(shell.load.el.querySelector('.sh-label')!.textContent).toBe('Mission 3.1 · 2050');
    } finally { vi.useRealTimers(); }
  });

  it('keeps Back outside a long list and restores the screen it came from without leaving the match', async () => {
    const g = game();
    click(g.menu, 'replays');
    await settle();
    expect(g.list.textContent).toContain('only until this page closes');
    expect(g.list.textContent).toContain('20 matches or 32 MiB');
    click(g.list, 'replays-back');
    expect(g.menu.hidden).toBe(false);
    for (let i = 0; i < 20; i++) g.capture(`match-${i}`);
    g.scores();
    await g.service.list();
    await settle();
    expect(g.score.hidden).toBe(true);
    expect(at(g.list, 'replays-back').textContent).toBe('Scores');
    const rows = g.list.querySelector('.sh-replays__rows')!;
    expect(rows.querySelectorAll('button')).toHaveLength(20);
    expect(at(rows, 'replay-watch').getAttribute('title')).toContain('Watch Seed 41');
    expect(rows.querySelector('[data-act="replays-back"]')).toBeNull();
    expect(at(rows, 'replay-watch').textContent).toMatch(/Seed 41.*Argent.*Kiln.*victory.*6:00.*Watch/);
    g.list.fire('keydown', { key: 'Escape', stopPropagation: vi.fn(), preventDefault: vi.fn() });
    expect(g.score.hidden).toBe(false);
    expect(g.stopMatch).not.toHaveBeenCalled();
  });

  it('launches the recorded map, drives the worker controls, and exits to the library, never the score', async () => {
    const g = game();
    g.capture();
    g.scores();
    await settle();
    click(g.list, 'replay-watch');
    await settle();
    expect(g.generate).toHaveBeenCalledTimes(1);
    expect(g.app.beginRulesSkirmishOn).toHaveBeenCalledWith(expect.anything(), 'map', expect.any(URLSearchParams), expect.objectContaining({ replay: true, slots, startingCash: 10000 }));
    expect(g.app.pendingStart).toEqual(start);
    expect(g.shell.last).toBeNull();
    expect(g.shell.state).toBe('replay');
    expect(g.list.hidden).toBe(true);
    expect(g.controls.hidden).toBe(false);
    expect(g.controls.textContent).toContain('You · Argent');
    click(g.controls, 'replay-play');
    g.service.status({ ...ready, paused: false });
    expect(at(g.controls, 'replay-play').textContent).toBe('Pause');
    click(g.controls, 'replay-play');
    const speeds = g.controls.querySelectorAll('[data-opt="replay-speed"]');
    expect(speeds.map((b) => b.textContent)).toEqual(['0.5×', '1×', '2×', '4×']);
    for (const b of speeds) b.fire('click');
    const timeline = at(g.controls, 'replay-timeline') as FakeElement & { value: string };
    timeline.value = '5400';
    timeline.fire('input');
    g.service.status({ ...ready, tick: 90, speed: 4 });
    expect(timeline.getAttribute('aria-valuetext')).toBe('3:00 of 6:00');
    expect(g.commands).not.toContainEqual(expect.objectContaining({ t: 'replay.seek' }));
    timeline.fire('change');
    g.service.status({ ...ready, phase: 'seeking', tick: 4500 });
    expect(g.controls.textContent).toContain('Seeking');
    expect(at(g.controls, 'replay-exit').disabled).toBe(false);
    g.service.status({ ...ready, tick: 5400 });
    click(g.controls, 'replay-view'); click(dom.body, 'replay-view-2');
    g.service.status({ ...ready, viewer: 2 });
    expect(g.controls.textContent).toContain('Player 2 · Kiln');
    click(g.controls, 'replay-view'); click(dom.body, 'replay-view-all');
    g.service.status({ ...ready, viewer: null, phase: 'ended', tick: 10800 });
    expect(at(g.controls, 'replay-view').textContent).toBe('Everything');
    click(g.controls, 'replay-play');
    click(g.controls, 'replay-exit');
    await settle();
    expect(g.commands).toEqual([
      { t: 'replay.pause', paused: false }, { t: 'replay.pause', paused: true },
      { t: 'replay.speed', speed: 0.5 }, { t: 'replay.speed', speed: 1 }, { t: 'replay.speed', speed: 2 }, { t: 'replay.speed', speed: 4 },
      { t: 'replay.seek', tick: 5400 }, { t: 'replay.viewer', viewer: 2 }, { t: 'replay.viewer', viewer: null }, { t: 'replay.seek', tick: 0 }, { t: 'replay.exit' },
    ]);
    expect(g.controls.hidden).toBe(true);
    expect(g.list.hidden).toBe(false);
    expect(at(g.list, 'replays-back').textContent).toBe('Main menu');
    click(g.list, 'replays-back');
    expect(g.score.hidden).toBe(true);
    expect(g.menu.hidden).toBe(false);
    expect(g.shell.state).toBe('menu');
  });

  it('leaves during map generation without a late launch or a stale score', async () => {
    const g = game();
    let complete!: () => void;
    const pending = new Promise<void>((resolve) => { complete = resolve; });
    g.generate.mockImplementationOnce(async () => { await pending; return { id: 'map', files: {}, logicHash: hash }; });
    g.capture(); g.scores(); await settle();
    click(g.list, 'replay-watch'); await settle();
    expect(g.controls.textContent).toContain('Opening');
    click(g.controls, 'replay-exit');
    complete(); await settle();
    expect(g.app.beginRulesSkirmishOn).not.toHaveBeenCalled();
    expect(g.service.recording).toBeNull();
    expect(g.shell.state).toBe('menu');
    expect(g.list.hidden).toBe(false);
  });

  it('keeps scores when the only recording is from another version', async () => {
    const g = game('newer');
    g.capture(); g.scores(); await settle();
    click(g.list, 'replay-watch'); await settle();
    expect(g.stopMatch).not.toHaveBeenCalled();
    click(g.list, 'replays-back');
    expect(g.score.hidden).toBe(false);
  });

  it('plays a replay file (Open file) without adding it to the archive, and refuses a file that is not a replay with no Retry', async () => {
    const g = game();
    g.scores();
    await settle();
    const input = at(g.list, 'replays-file') as FakeElement & { files?: Blob[]; value: string };
    input.files = [new Blob(['{"hello":"world"}'])];
    input.fire('change');
    await settle(); await settle();
    expect(g.list.textContent).toContain('This file is not a replay.');
    expect(at(g.list, 'replays-retry').hidden).toBe(true);
    expect(g.app.beginRulesSkirmishOn).not.toHaveBeenCalled();
    const finish = {
      matchId: 'kept', winners: [1], stats: [], setup: { seed: 7, skirmish: { slots } },
      tape: { simVersion: 'v1', tick: 10800, hash: '12345678', controllersHash: '87654321', contentHash: hash, mapHash: hash, log: [], checkpoints: [] },
    } as unknown as ReplayFinish;
    input.files = [new Blob([JSON.stringify(recordReplay('kept', { ...start, replayMatchId: 'kept' }, finish, '2026-12-17T19:57:00.000Z'))])];
    input.fire('change');
    await settle(); await settle();
    expect(g.app.beginRulesSkirmishOn).toHaveBeenCalledOnce();
    expect(g.service.recording?.entry.id).toBe('kept');
    expect(g.shell.state).toBe('replay');
    expect((await g.service.list()).entries).toEqual([]);
  });

  it('refuses a changed map after launch and returns to the list over the main menu', async () => {
    const g = game('v1', 'b'.repeat(64));
    g.capture(); g.scores(); await settle();
    click(g.list, 'replay-watch'); await settle();
    expect(g.list.textContent).toContain('map has changed');
    expect(at(g.list, 'replays-back').textContent).toBe('Main menu');
    expect(g.app.beginRulesSkirmishOn).not.toHaveBeenCalled();
    expect(g.service.recording).toBeNull();
  });
});
