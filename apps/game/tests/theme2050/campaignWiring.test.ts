// The campaign's wiring in the shell (docs/plans/campaign.md section 4, WU B2): the main menu's Campaign entry, the campaign screen and the briefing it opens, `startMission`
// (the mission's setup and its `MissionStart` handed to `beginRulesSkirmishOn` and kept in the save's start), the panel mounted beside the game with its marker, the sim's mission
// state and events reaching it, the score screen's line, the win saved, Play again, and a load or a replay carrying the mission they were started with.
// The sim's director and the host's mission wiring are other work units (campaign A and B1); here the shapes of the contract are fed directly.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import type { MissionStart } from '@threat-command/packs';
import { setActiveContentSet } from '@threat-command/client/content/contentSet';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { chooseContentSet } from '../../src/content/games';
import { helpBook } from '../../src/help/helpBook';
import { tipOf } from '../../src/ui/tooltip';
import { MainMenu } from '../../src/ui/theme2050/screens/mainMenu';
import { Shell2050 } from '../../src/ui/theme2050/shell';
import { newSetup } from '../../src/ui/theme2050/setupModel';
import { campaignWords } from '../../src/ui/theme2050/campaign/content';
import { bestWords } from '../../src/ui/theme2050/campaign/screens';
import { FakeElement, installFakeDom } from './fakeDom';

beforeAll(async () => { await Promise.all([helpBook(), campaignWords()]); }, 30000);

let dom: ReturnType<typeof installFakeDom>;
const store = (): Pick<Storage, 'getItem' | 'setItem'> & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
};
beforeEach(() => {
  dom = installFakeDom();
  Object.assign(document, { getElementById: () => null, addEventListener: vi.fn(), removeEventListener: vi.fn(), createTextNode: (text: string) => Object.assign(new FakeElement('#text'), { textContent: text }) });
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), setInterval: () => 0, clearInterval: vi.fn(), matchMedia: () => ({ matches: true }), innerWidth: 1280, innerHeight: 720 });
  vi.stubGlobal('localStorage', store());
  vi.stubGlobal('ResizeObserver', class { observe(): void {} });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});
afterEach(() => { setActiveContentSet(null); dom.restore(); vi.unstubAllGlobals(); });
const html = (): FakeElement => document.documentElement as unknown as FakeElement;
const at = (root: FakeElement, act: string): FakeElement => { const b = root.querySelector(`[data-act="${act}"]`); if (b === null) throw new Error(`no ${act}`); return b; };

describe('the campaign menu entry', () => {
  it('sits after First game, with its line as its tooltip, and runs the action', () => {
    const noop = (): void => {};
    const campaign = vi.fn();
    const m = new MainMenu({ skirmish: noop, firstGame: noop, campaign, challenges: noop, lastSetup: noop, loadGame: noop, manual: noop, editor: noop, options: noop, credits: noop, about: noop, fullScreen: noop, changeGame: noop });
    const el = m.el as unknown as FakeElement;
    expect(el.querySelectorAll('.sh-mi').map((b) => b.attrs.get('data-act')).slice(0, 5)).toEqual(['skirmish', 'firstGame', 'campaign', 'challenges', 'lastSetup']);
    const b = el.querySelector('[data-act="campaign"]') as FakeElement;
    expect(tipOf(b as unknown as Element)?.text).toBe('The story of the Marches, one mission at a time. Act 1 opens with Argent.');
    expect(b.textContent).toContain('Campaign');
    b.fire('click');
    expect(campaign).toHaveBeenCalledTimes(1);
  });
});

describe('the shell and a mission', () => {
  const hash = 'a'.repeat(64);
  type Started = { slots: { kind: string; faction: string; difficulty?: string | null; start: number; team?: number; general?: string }[]; startingCash: number; noRush?: number; noSuperweapons?: boolean; mission?: MissionStart; replay?: boolean };
  function rig() {
    const content = chooseContentSet(new URLSearchParams('game=2050'));
    setActiveContentSet(content);
    configureSides([['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }], ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }]]);
    const started: Started[] = [];
    const controlBar = { radarCanvasEl: {}, coach: new Set<string>() as ReadonlySet<string> };
    const app = {
      content, uiHost: { bridge: { state: () => ({ tick: 0 }) } }, controlBar, pendingStart: null as unknown, eventTap: null as ((e: SimEvent, v: number, o: (x: number) => number | undefined) => void) | null,
      client: { store: { cur: new Map(), prev: new Map() } },
      beginRulesSkirmishOn: vi.fn(async (_s: unknown, _id: unknown, _p: unknown, setup: unknown) => { { const { progress: _p, ...rest } = setup as { progress?: unknown }; started.push(structuredClone(rest) as Started); } }),
      setCameraPose: vi.fn(), setCoachMarks: vi.fn(), hud: { say: vi.fn(), root: new FakeElement('div') },
    };
    const maps = {
      coreSlugs: () => ['redcut'],
      coreMeta: async () => ({ id: 'redcut', title: 'Redcut Quarry', players: 4, sizeClass: 'S' }),
      coreSource: async () => ({ 'map.json': new TextEncoder().encode('{}') }),
      compile: async () => ({ id: 'redcut', files: {}, logicHash: hash, heights: new Uint8Array(4),
        map: { label: 'Redcut Quarry', grid: { samplesX: 2, samplesY: 2, border: 0 }, boundaries: [], startPositions: [[800, 800, 0], [800, 4000, 0], [4000, 4000, 0], [4000, 800, 0]], objects: [], waterAreas: [] } }),
      paletteOf: () => ({ supply: { main: 'u2050.SupplyDock', expansion: 'u2050.SupplyDock' } }),
    };
    const storage = store();
    const shell = new Shell2050(app as never, {} as never, { maps, skinPack: () => ({}), storage } as never);
    shell.state = 'menu';
    return { shell, app, started };
  }
  const score = (shell: Shell2050, outcome: 'victory' | 'defeat', tick = 27000, cause = 'mission'): void =>
    (shell as unknown as { showScore(o: string, t: number, r: unknown[], c?: string): void }).showScore(outcome, tick, [], cause);
  const note = (shell: Shell2050): FakeElement => (shell.score.el as unknown as FakeElement).querySelector('.sh-score__note') as FakeElement;
  /** The skirmish score screen's title: written only when it is shown (its hidden flag is an attribute in this fake, so it is no test). */
  const scoreTitle = (shell: Shell2050): string => (shell.score.el as unknown as FakeElement).querySelector('.sh-score__title')?.textContent ?? '';
  async function play(r: ReturnType<typeof rig>, difficulty: 'easy' | 'normal' | 'hard' = 'normal'): Promise<void> {
    vi.useFakeTimers();
    try { await r.shell.startMission('landfall', difficulty); } finally { vi.useRealTimers(); }
  }

  it('the campaign screen lists Act 1 with 1.1 Landfall next; its card opens the briefing, which opens on Easy', async () => {
    const r = rig();
    await r.shell.openCampaign();
    const c = r.shell.campaign.el as unknown as FakeElement;
    expect(c.hidden).toBe(false);
    expect(c.querySelector('.cp-card__name')?.textContent).toBe('Landfall');
    expect(c.querySelector('.ch-card__map')?.textContent).toBe('Redcut Quarry');
    expect(c.querySelector('.cp-tag')?.textContent).toBe('Next');
    at(c, 'campaign-open').fire('click');
    await vi.waitFor(() => expect(r.shell.briefing.el.hidden).toBe(false));
    expect(c.hidden).toBe(true);
    expect(r.shell.briefing.difficulty).toBe('easy');
    expect((r.shell.briefing.el as unknown as FakeElement).querySelector('.cp-brief__sub')?.textContent).toBe('Redcut Quarry · You play Argent against Kiln');
    // Back returns to the campaign screen
    at(r.shell.briefing.el as unknown as FakeElement, 'briefing-back').fire('click');
    await vi.waitFor(() => expect(c.hidden).toBe(false));
  });

  it('a link\'s difficulty opens the briefing on it; an unknown mission opens the campaign screen', async () => {
    const r = rig();
    await r.shell.openBriefing('landfall', 'normal');
    expect(r.shell.briefing.difficulty).toBe('normal');
    r.shell.briefing.hide();
    await r.shell.openBriefing('nowhere');
    expect(r.shell.briefing.el.hidden).toBe(true);
    expect(r.shell.campaign.el.hidden).toBe(false);
    expect(r.shell.lastError).toBe('no campaign mission "nowhere"');
  });

  it('startMission hands the game the mission and its pinned slots, keeps it in the save\'s start, and mounts the panel with its marker', async () => {
    const r = rig();
    await play(r, 'normal');
    expect(r.shell.lastError).toBeNull();
    expect(r.shell.state).toBe('game');
    expect(r.started).toHaveLength(1);
    const s = r.started[0] as Started;
    expect(s.mission?.id).toBe('landfall');
    expect(s.mission?.difficulty).toBe('normal');
    expect(s.mission?.mission.teams[0]?.units.map((u) => u.count)).toEqual([5, 1]);
    expect(s.slots.map((x) => ({ kind: x.kind, faction: x.faction, difficulty: x.difficulty, start: x.start, team: x.team, general: x.general }))).toEqual([
      { kind: 'human', faction: 'u2050.FactionArgent', difficulty: null, start: 1, team: 1, general: 'standard' },
      { kind: 'ai', faction: 'u2050.FactionKiln', difficulty: 'normal', start: 4, team: 2, general: 'standard' },
    ]);
    expect(s.startingCash).toBe(10000);
    expect(s.noRush).toBe(8);
    expect(s.noSuperweapons).toBe(true);
    expect((r.app.pendingStart as { mission?: MissionStart }).mission).toEqual(s.mission);
    expect(r.shell.last?.run).toEqual({ kind: 'mission', id: 'landfall', difficulty: 'normal' });
    expect(r.shell.mission?.running).toBe(true);
    expect(html().dataset['mission']).toBe('landfall:playing');
    expect(r.shell.missionPanel.el.parentElement).toBe(r.shell.root);
    expect(r.shell.missionPanel.el.hidden).toBe(false);
    expect(r.shell.missionPanel.el.dataset['objectives']).toBe('establish:active,mesh:hidden,cannon:hidden,factory:hidden,hold:hidden,break:hidden');
    expect(r.shell.guide).toBeNull();
    expect(r.shell.challenge).toBeNull();
    expect(JSON.parse(localStorage.getItem('gen.2050.campaign') ?? '{}').last).toBe('normal');
    expect(localStorage.getItem('gen.2050.setup.last')).toBeNull();
  });

  it('a line said while the start is still finishing (a slow load) is on the panel once it mounts, and the next game starts without it', async () => {
    const r = rig();
    r.app.beginRulesSkirmishOn.mockImplementationOnce(async () => { r.app.eventTap?.({ type: 'missionSay', tick: 30, line: 'intro' } as SimEvent, 1, () => undefined); });
    await play(r);
    const el = r.shell.missionPanel.el as unknown as FakeElement;
    expect(el.querySelector('.cp-comms__name')?.textContent).toBe('Commander Halloran');
    expect(r.shell.mission?.log.map((l) => l.key)).toEqual(['30:intro']);
    await play(r);
    expect(r.shell.mission?.log).toEqual([]);
  });

  it('the sim\'s events and its mission view reach the panel through the shell\'s taps', async () => {
    const r = rig();
    await play(r);
    r.app.eventTap?.({ type: 'missionSay', tick: 60, line: 'intro' } as SimEvent, 1, () => undefined);
    const el = r.shell.missionPanel.el as unknown as FakeElement;
    expect(el.querySelector('.cp-comms__name')?.textContent).toBe('Commander Halloran');
    r.app.eventTap?.({ type: 'missionObjective', tick: 900, id: 'establish', state: 'complete' } as SimEvent, 1, () => undefined);
    r.shell.mission?.frame({ mission: { id: 'landfall', objectives: [{ id: 'establish', state: 'complete' }, { id: 'mesh', state: 'active' }, { id: 'hold', state: 'hidden' }, { id: 'break', state: 'hidden' }], ended: null }, tick: 901, outcome: null });
    expect(el.dataset['objectives']).toBe('establish:complete,mesh:active,cannon:hidden,factory:hidden,hold:hidden,break:hidden');
    expect(el.querySelectorAll('.cp-obj').map((o) => o.attrs.get('data-objective'))).toEqual(['establish', 'mesh']);
  });

  it('the tips are held back while a mission runs', async () => {
    const r = rig();
    await play(r);
    r.shell.tips.trigger('start');
    for (let i = 0; i < 5; i++) await Promise.resolve();
    await new Promise((res) => setTimeout(res, 0));
    expect(r.shell.tips.el.children).toHaveLength(0);
  });

  it('a win: the campaign result card (never the skirmish score screen), the marker, the progress saved; Restart mission plays the same mission again', async () => {
    const r = rig();
    await play(r, 'normal');
    r.shell.mission?.frame({ mission: { id: 'landfall', objectives: [{ id: 'establish', state: 'complete' }, { id: 'hold', state: 'complete' }, { id: 'break', state: 'complete' }], ended: 'win' }, tick: 27000, outcome: null });
    score(r.shell, 'victory');
    expect(scoreTitle(r.shell)).toBe('');
    expect(r.shell.state).toBe('game');
    expect(html().dataset['mission']).toBe('landfall:won');
    expect(r.shell.missionPanel.el.dataset['view']).toBe('result');
    expect(r.shell.missionPanel.el.dataset['result']).toBe('won');
    expect(JSON.parse(localStorage.getItem('gen.2050.campaign') ?? '{}').missions?.landfall).toMatchObject({ done: true, difficulty: 'normal', bestTime: 900 });
    vi.useFakeTimers();
    try {
      at(r.shell.missionPanel.el as unknown as FakeElement, 'mission-restart').fire('click');
      await vi.advanceTimersByTimeAsync(1000);
    } finally { vi.useRealTimers(); }
    expect(r.started).toHaveLength(2);
    expect(r.started[1]?.mission?.difficulty).toBe('normal');
    expect(r.shell.mission?.running).toBe(true);
    expect(html().dataset['mission']).toBe('landfall:playing');
    expect(r.shell.missionPanel.el.dataset['view']).toBe('card');
  });

  it('a loss saves nothing and shows only the campaign result card; Restart mission plays it again', async () => {
    const r = rig();
    await play(r, 'hard');
    score(r.shell, 'defeat', 9000);
    expect(scoreTitle(r.shell)).toBe('');
    expect(html().dataset['mission']).toBe('landfall:lost');
    expect(r.shell.missionPanel.el.dataset['result']).toBe('lost');
    expect(r.shell.missionPanel.el.querySelector('.cp-result__text')?.textContent).toMatch(/Kiln broke the landing/);
    expect(JSON.parse(localStorage.getItem('gen.2050.campaign') ?? '{}').missions).toEqual({});
    vi.useFakeTimers();
    try {
      at(r.shell.missionPanel.el as unknown as FakeElement, 'mission-restart').fire('click');
      await vi.advanceTimersByTimeAsync(1000);
    } finally { vi.useRealTimers(); }
    expect(r.started).toHaveLength(2);
    expect(r.started[1]?.mission?.difficulty).toBe('hard');
  });

  it('Restart mission takes down the tip card the last game left up', async () => {
    const r = rig();
    await play(r, 'normal');
    score(r.shell, 'defeat', 9000);
    // the game goes on behind the result card: a brown-out there earns a card
    r.app.eventTap?.({ type: 'brownoutTierChanged', tick: 9001, player: 1, tier: 1, previous: 0 }, 1, () => undefined);
    await vi.waitFor(() => expect(r.shell.tips.el.children).toHaveLength(1));
    vi.useFakeTimers();
    try {
      at(r.shell.missionPanel.el as unknown as FakeElement, 'mission-restart').fire('click');
      await vi.advanceTimersByTimeAsync(100);
    } finally { vi.useRealTimers(); }
    expect(r.started).toHaveLength(2);
    expect(r.shell.tips.el.children).toHaveLength(0);
  });

  it('a win\'s time reads the same on the result card and on the board', async () => {
    const r = rig();
    await play(r, 'normal');
    r.shell.mission?.frame({ mission: { id: 'landfall', objectives: [{ id: 'establish', state: 'complete' }, { id: 'hold', state: 'complete' }, { id: 'break', state: 'complete' }], ended: 'win' }, tick: 28010, outcome: null });
    score(r.shell, 'victory', 28010);
    const card = r.shell.missionPanel.el as unknown as FakeElement;
    expect(card.querySelector('.cp-result__facts')?.textContent).toContain('15:33');
    const stored = JSON.parse(localStorage.getItem('gen.2050.campaign') ?? '{}').missions?.landfall;
    expect(stored?.bestTime).toBe(933);
    expect(bestWords(stored)).toBe('Normal · 15:33');
  });
  it('an objective that completes on the game\'s last tick, drained after the end, reads complete on the result card', async () => {
    const r = rig();
    await play(r, 'normal');
    r.shell.mission?.frame({ mission: { id: 'landfall', objectives: [{ id: 'establish', state: 'complete' }, { id: 'hold', state: 'complete' }, { id: 'break', state: 'active' }], ended: null }, tick: 26990, outcome: null });
    // the game over is handled before the last tick's events are drained (they come a frame later)
    score(r.shell, 'victory');
    r.app.eventTap?.({ type: 'missionObjective', tick: 27000, id: 'break', state: 'complete' } as SimEvent, 1, () => undefined);
    const el = r.shell.missionPanel.el as unknown as FakeElement;
    expect(el.querySelector('[data-objective="break"]')?.attrs.get('data-state')).toBe('complete');
    expect(el.dataset['objectives']).toContain('break:complete');
    expect(scoreTitle(r.shell)).toBe('');
  });
  it('a load carries its mission back in and mounts the panel; a replay plays it without the panel', async () => {
    const r = rig();
    await play(r, 'easy');
    const start = structuredClone(r.app.pendingStart) as Record<string, unknown> & { setup: never; slots: never; map: { logicHash: string } };
    r.shell.toMenu();
    expect(html().dataset['mission']).toBeUndefined();
    expect(r.shell.missionPanel.el.hidden).toBe(true);
    vi.useFakeTimers();
    try { await r.shell.launch(start.setup, null, start.slots, { logicHash: start.map.logicHash, start }); } finally { vi.useRealTimers(); }
    expect(r.started[1]?.mission?.difficulty).toBe('easy');
    expect(r.shell.mission?.running).toBe(true);
    expect(r.shell.missionPanel.el.hidden).toBe(false);
    r.shell.toMenu();
    vi.useFakeTimers();
    try { await r.shell.launch(start.setup, null, start.slots, { logicHash: start.map.logicHash, start, replay: start as never }); } finally { vi.useRealTimers(); }
    expect(r.started[2]?.mission?.id).toBe('landfall');
    expect(r.started[2]?.replay).toBe(true);
    expect(r.shell.mission).toBeNull();
    expect(r.shell.missionPanel.el.hidden).toBe(true);
  });

  it('a plain skirmish carries no mission and shows no mission line', async () => {
    const r = rig();
    vi.useFakeTimers();
    try { await r.shell.start(newSetup({ source: 'core', slug: 'redcut' }, 2), null); } finally { vi.useRealTimers(); }
    expect(r.started[0]?.mission).toBeUndefined();
    expect((r.app.pendingStart as { mission?: unknown }).mission).toBeUndefined();
    expect(r.shell.mission).toBeNull();
    score(r.shell, 'victory', 900, 'annihilation');
    expect(note(r.shell).hidden).toBe(true);
  });
});
