// The guided first game's wiring (docs/plans/first-game.md section 3): the setting, the control bar's coach marks (and that a bar with none draws as it always did), the guide that drives
// the panel, the marks and the markers from the game's frames, the coach panel, the offer card, the menu entry, the score line, and the shell's guided lifecycle.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { CameoBook } from '@threat-command/client/ui/cameoBook';
import { setActiveContentSet } from '@threat-command/client/content/contentSet';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { chooseContentSet } from '../../src/content/games';
import { helpBook } from '../../src/help/helpBook';
import { loadFirstGame, saveFirstGame } from '../../src/settings';
import { tipOf } from '../../src/ui/tooltip';
import { bookDocs } from '../../src/ui/theme2050/book';
import { MainMenu } from '../../src/ui/theme2050/screens/mainMenu';
import { ScoreScreen } from '../../src/ui/theme2050/screens/score';
import { Shell2050 } from '../../src/ui/theme2050/shell';
import { newSetup } from '../../src/ui/theme2050/setupModel';
import { CoachPanel } from '../../src/ui/theme2050/firstGame/coach';
import { FirstGameGuide } from '../../src/ui/theme2050/firstGame/guide';
import type { CoachStepView, CoachView } from '../../src/ui/theme2050/firstGame/guide';
import { OfferCard } from '../../src/ui/theme2050/firstGame/offerCard';
import { COMMAND, TEMPLATE } from '../../src/ui/theme2050/firstGame/model';
import type { PoseLike } from '../../src/ui/theme2050/firstGame/facts';
import { FakeElement, installFakeDom } from './fakeDom';

beforeAll(async () => { await helpBook(); }, 30000); // the shipped rules load as separate chunks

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
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
const html = (): FakeElement => document.documentElement as unknown as FakeElement;
const at = (root: FakeElement, act: string): FakeElement => { const b = root.querySelector(`[data-act="${act}"]`); if (b === null) throw new Error(`no ${act}`); return b; };

describe('the setting', () => {
  it('reads a fresh browser as not offered and not done, and keeps what it is given', () => {
    expect(loadFirstGame()).toEqual({ offered: false, done: false });
    saveFirstGame({ offered: true, done: false });
    expect(loadFirstGame()).toEqual({ offered: true, done: false });
    expect(localStorage.getItem('gen.2050.firstgame')).toBe('{"v":1,"offered":true,"done":false}');
    saveFirstGame({ offered: true, done: true });
    expect(loadFirstGame()).toEqual({ offered: true, done: true });
  });

  it('reads damaged or foreign values as a fresh browser, and survives blocked storage', () => {
    localStorage.setItem('gen.2050.firstgame', 'not json');
    expect(loadFirstGame()).toEqual({ offered: false, done: false });
    localStorage.setItem('gen.2050.firstgame', '{"v":2,"offered":true,"done":true}');
    expect(loadFirstGame()).toEqual({ offered: false, done: false });
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(loadFirstGame()).toEqual({ offered: false, done: false });
    expect(() => saveFirstGame({ offered: true, done: false })).not.toThrow();
  });
});

describe('the control bar coach marks', () => {
  const book = (): CameoBook => new CameoBook(bookDocs(
    { commands: [{ id: 'u2050.Cmd_BuildDepot', action: 'dozerConstruct', object: 'u2050.Depot', upgrade: null }, { id: 'u2050.Cmd_BuildFusionPlant', action: 'dozerConstruct', object: 'u2050.FusionPlant', upgrade: null }],
      objects: [{ id: 'u2050.Depot', label: 'Depot' }, { id: 'u2050.FusionPlant', label: 'Fusion Plant' }], upgrades: [] },
    { schema: 'gen.strings/0', language: 'en', strings: [] }, {},
  ));
  const images = { canvas: () => new FakeElement('canvas') };
  const ui = {
    inspect: [{ health: 900, maxHealth: 900, construction: 100, boxes: 0, passengers: [], rally: null, disabled: [] }],
    buttons: [
      { slot: 1, command: 'u2050.Cmd_BuildFusionPlant', action: 'dozerConstruct', state: 'active', object: 'u2050.FusionPlant', upgrade: null, cost: 400, timeSec: 10 },
      { slot: 2, command: 'u2050.Cmd_BuildDepot', action: 'dozerConstruct', state: 'active', object: 'u2050.Depot', upgrade: null, cost: 500, timeSec: 10 },
    ],
    queues: [], selection: [7],
  };
  const facts = { count: 1, template: 'u2050.Mason', name: 'Mason', breakdown: [['Mason', 1]] as [string, number][] };
  const marked = (bar: { root: unknown }): string[] => (bar.root as FakeElement).all('cb-btn--coach').map((b) => b.dataset['command'] ?? '');

  it('a bar nobody marked draws exactly as before: no button carries the coach class', async () => {
    const { ControlBar } = await import('../../src/ui/controlBar');
    const bar = new ControlBar(dom.body as never, { onButton: () => {}, onCancelQueue: () => {} });
    bar.setArt(book(), images as never, (r) => r);
    bar.setUi(ui as never, facts);
    expect(bar.coach.size).toBe(0);
    expect(marked(bar)).toEqual([]);
    expect((bar.root as unknown as FakeElement).all('cb-btn').map((b) => b.className).filter((c) => !c.includes('empty'))).toEqual(['cb-btn state-active', 'cb-btn state-active']);
  });

  it('marks the named command now, keeps it across the next setUi (the grid is rebuilt), and clears it', async () => {
    const { ControlBar } = await import('../../src/ui/controlBar');
    const bar = new ControlBar(dom.body as never, { onButton: () => {}, onCancelQueue: () => {} });
    bar.setArt(book(), images as never, (r) => r);
    bar.setUi(ui as never, facts);
    bar.coach = new Set([COMMAND.depot]);
    expect(marked(bar)).toEqual([COMMAND.depot]); // the live grid is re-marked at once
    bar.setUi(ui as never, facts);
    expect(marked(bar)).toEqual([COMMAND.depot]); // and a rebuilt grid is marked as it is drawn
    bar.coach = new Set([COMMAND.fusionPlant]);
    expect(marked(bar)).toEqual([COMMAND.fusionPlant]);
    bar.coach = new Set();
    expect(marked(bar)).toEqual([]);
  });
});

const pose = (template: string, owner: number, x = 0, y = 0, extra: Partial<PoseLike> = {}): PoseLike => ({ template, owner, construction: -1, dead: false, x, y, ...extra });

function guideRig(over: { cur?: Map<number, PoseLike> } = {}) {
  const shown: CoachStepView[] = [];
  const calls: string[] = [];
  const view: CoachView = { show: (s) => { shown.push(s); calls.push(`show:${s.id}`); }, collapse: () => calls.push('collapse'), hide: () => calls.push('hide') };
  const bar = { coach: new Set<string>() as ReadonlySet<string> };
  const marks: unknown[][] = [];
  const cash: boolean[] = [];
  const marker: (string | null)[] = [];
  const cur = over.cur ?? new Map<number, PoseLike>([[1, pose(TEMPLATE.hub, 1, 100, 100)], [2, pose(TEMPLATE.mason, 1, 120, 100)], [3, pose('u2050.SupplyDock', 0, 200, 200)]]);
  const guide = new FirstGameGuide({
    view, bar, marks: (r) => marks.push([...r]), cash: (on) => cash.push(on), mark: (v) => marker.push(v), snapshot: () => ({ cur }),
    enemyStart: { x: 900, y: 1000 }, supplyTemplates: new Set(['u2050.SupplyDock']), victoryTemplates: new Set(),
  });
  return { guide, shown, calls, bar, marks, cash, marker, cur, view };
}
const frame = (g: ReturnType<typeof guideRig>, selected: number[] = [], outcome: 'victory' | 'defeat' | null = null): void => g.guide.frame({ selected: new Set(selected), outcome });

describe('the guide', () => {
  it('shows the welcome step first, with Start the only way on, and marks nothing', () => {
    const g = guideRig();
    frame(g);
    expect(g.shown.at(-1)).toMatchObject({ id: 'welcome', index: 0, total: 9, card: 'first.welcome', selectFirst: null });
    expect(g.marker.at(-1)).toBe('step:welcome');
    expect([...g.bar.coach]).toEqual([]);
    frame(g, [2]);
    expect(g.shown.at(-1)?.id).toBe('welcome'); // selecting does not skip Start
  });

  it('moves to the next step on Start and rings the Mason, then marks the Fusion Plant button once the Mason is selected', () => {
    const g = guideRig();
    frame(g);
    g.guide.start();
    frame(g);
    expect(g.shown.at(-1)).toMatchObject({ id: 'select', index: 1 });
    expect(g.marks.at(-1)).toEqual([{ x: 120, y: 100, radius: 45 }]);
    frame(g, [2]);
    expect(g.shown.at(-1)).toMatchObject({ id: 'power', index: 2, selectFirst: null });
    expect([...g.bar.coach]).toEqual([COMMAND.fusionPlant]);
    expect(g.marks.at(-1)).toEqual([]);
    expect(g.marker.at(-1)).toBe('step:power');
    // the Mason is deselected: the panel says to select it, the button mark goes and the ring comes back
    frame(g, []);
    expect(g.shown.at(-1)).toMatchObject({ id: 'power', selectFirst: 'Mason' });
    expect([...g.bar.coach]).toEqual([]);
    expect(g.marks.at(-1)).toEqual([{ x: 120, y: 100, radius: 45 }]);
  });

  it('does not repaint a panel whose step has not changed', () => {
    const g = guideRig();
    g.guide.start();
    frame(g, [2]);
    const n = g.shown.length;
    frame(g, [2]);
    frame(g, [2]);
    expect(g.shown.length).toBe(n);
  });

  it('counts a delivery from an event, and rings the Ferry and marks the Cash readout on the harvest step', () => {
    const cur = new Map<number, PoseLike>([
      [1, pose(TEMPLATE.hub, 1, 100, 100)], [2, pose(TEMPLATE.mason, 1, 120, 100)], [3, pose('u2050.SupplyDock', 0, 200, 200)],
      [4, pose(TEMPLATE.fusionPlant, 1)], [5, pose(TEMPLATE.depot, 1)], [6, pose(TEMPLATE.ferry, 1, 300, 310)],
    ]);
    const g = guideRig({ cur });
    g.guide.start();
    frame(g, [2]);
    expect(g.shown.at(-1)?.id).toBe('harvest');
    expect(g.marks.at(-1)).toEqual([{ x: 300, y: 310, radius: 45 }]);
    expect(g.cash.at(-1)).toBe(true);
    g.guide.event({ type: 'supplyDelivered', tick: 5, truck: 6, center: 5, amount: 100 } as SimEvent);
    frame(g, [2]);
    expect(g.shown.at(-1)?.id).toBe('barracks');
    expect(g.cash.at(-1)).toBe(false);
  });

  it('on victory finishes: the panel closes showing nine steps done, the marks go and the marker says done', () => {
    const cur = new Map<number, PoseLike>([[1, pose(TEMPLATE.hub, 1)], [2, pose(TEMPLATE.mason, 1)]]);
    const g = guideRig({ cur });
    g.guide.start();
    frame(g, [2], 'victory');
    expect(g.shown.at(-1)).toMatchObject({ id: 'done', index: 9, total: 9 });
    expect(g.calls.at(-1)).toBe('hide');
    expect(g.marker.at(-1)).toBe('done');
    expect([...g.bar.coach]).toEqual([]);
    expect(g.marks.at(-1)).toEqual([]);
    expect(g.guide.running).toBe(false);
  });

  it('on defeat stops with the lost marker, and the end is the same from the shell calling finish', () => {
    const g = guideRig();
    frame(g, [], 'defeat');
    expect(g.marker.at(-1)).toBe('lost');
    expect(g.calls.at(-1)).toBe('hide');
    expect(g.guide.running).toBe(false);
    g.guide.finish('defeat');
    expect(g.marker.filter((m) => m === 'lost')).toHaveLength(1);
  });

  it('End guidance turns the coach off and the marker says ended; later frames and events change nothing', () => {
    const g = guideRig();
    g.guide.start();
    frame(g, [2]);
    g.guide.endGuidance();
    expect(g.marker.at(-1)).toBe('ended');
    expect(g.calls.at(-1)).toBe('hide');
    expect([...g.bar.coach]).toEqual([]);
    const n = g.calls.length;
    frame(g, [2]);
    g.guide.event({ type: 'supplyDelivered', tick: 5, truck: 6, center: 5, amount: 100 } as SimEvent);
    expect(g.calls.length).toBe(n);
    expect(g.guide.running).toBe(false);
  });
});

describe('the coach panel', () => {
  const step = (over: Partial<CoachStepView> = {}): CoachStepView => ({ id: 'welcome', index: 0, total: 9, card: 'first.welcome', selectFirst: null, ...over });
  function panel() {
    const log: string[] = [];
    const p = new CoachPanel({ book: () => helpBook(), onStart: () => log.push('start'), onEnd: () => log.push('end'), onManual: (t) => log.push(`manual:${t}`) });
    return { p, log, el: p.el as unknown as FakeElement };
  }

  it('draws the step as a help card under a "Step n of 9" header with Start, Hide, End guidance and the Field Manual, and carries the markers', async () => {
    const { p, el, log } = panel();
    p.show(step());
    await settle();
    expect(el.hidden).toBe(false);
    expect(el.dataset['step']).toBe('welcome');
    expect(el.dataset['stepsDone']).toBe('0');
    expect(el.textContent).toContain('Step 1 of 9');
    expect(el.querySelector('.sh-hcard__title')?.textContent).toBe('Your first game');
    expect(el.querySelector('.sh-hcard__text')?.textContent).toContain('You are Argent');
    for (const act of ['coach-start', 'coach-hide', 'coach-end', 'coach-manual']) expect(at(el, act).getAttribute('title'), act).toBeTruthy();
    at(el, 'coach-start').fire('click');
    at(el, 'coach-manual').fire('click');
    at(el, 'coach-end').fire('click');
    expect(log).toEqual(['start', 'manual:basics', 'end']);
  });

  it('offers Start only on the welcome step, and asks to select the Mason first when told to', async () => {
    const { p, el } = panel();
    p.show(step({ id: 'power', index: 2, card: 'first.power', selectFirst: 'Mason' }));
    await settle();
    expect(el.dataset['stepsDone']).toBe('2');
    expect(el.querySelector('[data-act="coach-start"]')).toBeNull();
    expect(el.textContent).toContain('Select your Mason first');
    p.show(step({ id: 'power', index: 2, card: 'first.power', selectFirst: null }));
    await settle();
    expect(el.textContent).not.toContain('Select your Mason first');
  });

  it('Hide collapses it to a "Step n of 9" pill, the pill opens it again, and a new step updates the pill without reopening', async () => {
    const { p, el } = panel();
    p.show(step({ id: 'select', index: 1, card: 'first.select' }));
    await settle();
    at(el, 'coach-hide').fire('click');
    expect(el.querySelector('.sh-hcard')).toBeNull();
    const pill = at(el, 'coach-pill');
    expect(pill.textContent).toContain('Step 2 of 9');
    expect(pill.getAttribute('title')).toBeTruthy();
    p.show(step({ id: 'power', index: 2, card: 'first.power' }));
    await settle();
    expect(el.querySelector('.sh-hcard')).toBeNull();
    expect(at(el, 'coach-pill').textContent).toContain('Step 3 of 9');
    at(el, 'coach-pill').fire('click');
    await settle();
    expect(el.querySelector('.sh-hcard__title')?.textContent).toBe('Build power');
  });

  it('hide() puts it away, keeping the markers, and a card-less final step shows only its header', async () => {
    const { p, el } = panel();
    p.show(step({ id: 'done', index: 9, card: null }));
    await settle();
    expect(el.dataset['stepsDone']).toBe('9');
    expect(el.querySelector('.sh-hcard')).toBeNull();
    p.hide();
    expect(el.hidden).toBe(true);
    expect(el.dataset['stepsDone']).toBe('9');
    p.collapse();
    expect(el.hidden).toBe(true);
  });
});

describe('the offer card', () => {
  it('asks once, and either button records the answer and closes it; Play starts the game', () => {
    const log: string[] = [];
    const offer = new OfferCard({ play: () => log.push('play'), later: () => log.push('later') });
    const el = offer.el as unknown as FakeElement;
    expect(el.hidden).toBe(true);
    offer.show();
    expect(el.hidden).toBe(false);
    expect(el.textContent).toContain('New to Threat Command? Play a guided first game (about 15 minutes).');
    expect(at(el, 'offer-play').textContent).toBe('Play the guided game');
    expect(at(el, 'offer-later').textContent).toBe('Not now');
    at(el, 'offer-later').fire('click');
    expect(el.hidden).toBe(true);
    offer.show();
    at(el, 'offer-play').fire('click');
    expect(el.hidden).toBe(true);
    expect(log).toEqual(['later', 'play']);
  });
});

describe('the main menu entry', () => {
  const acts = { skirmish: vi.fn(), firstGame: vi.fn(), lastSetup: vi.fn(), loadGame: vi.fn(), manual: vi.fn(), editor: vi.fn(), options: vi.fn(), credits: vi.fn(), about: vi.fn(), fullScreen: vi.fn(), changeGame: vi.fn() };
  it('puts First game straight after Skirmish, with its line as its tooltip, and runs the action', () => {
    const m = new MainMenu(acts);
    const el = m.el as unknown as FakeElement;
    const order = el.querySelectorAll('.sh-mi').map((b) => b.attrs.get('data-act'));
    expect(order.slice(0, 3)).toEqual(['skirmish', 'firstGame', 'lastSetup']);
    const b = el.querySelector('[data-act="firstGame"]') as FakeElement;
    const line = 'A guided game against a gentle AI: build, gather, train and win, one step at a time.';
    expect(tipOf(b as unknown as Element)?.text).toBe(line);
    expect(b.textContent).toContain('First game');
    expect(b.textContent).toContain(line);
    b.fire('click');
    expect(acts.firstGame).toHaveBeenCalledTimes(1);
  });
});

describe('the score screen line', () => {
  it('shows a line under the result when given one, and none otherwise', () => {
    const s = new ScoreScreen({ menu: () => {}, setup: () => {}, again: () => {}, watch: () => {} });
    const el = s.el as unknown as FakeElement;
    s.show('victory', 900, [], null, undefined, 'First game complete. Skirmish is next: pick your own map, faction and opponents.');
    const note = el.querySelector('.sh-score__note') as FakeElement;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe('First game complete. Skirmish is next: pick your own map, faction and opponents.');
    s.show('victory', 900, [], null);
    expect((el.querySelector('.sh-score__note') as FakeElement).hidden).toBe(true);
  });
});

describe('the shell and a guided game', () => {
  const hash = 'a'.repeat(64);
  function rig() {
    const content = chooseContentSet(new URLSearchParams('game=2050'));
    setActiveContentSet(content);
    configureSides([['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }], ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }]]);
    const started: unknown[] = [];
    const controlBar = { radarCanvasEl: {}, coach: new Set<string>() as ReadonlySet<string> };
    const coachMarks: unknown[] = [];
    const app = {
      content, uiHost: { bridge: { state: () => ({ tick: 0 }) } }, controlBar, pendingStart: null as unknown, eventTap: null as unknown,
      client: { store: { cur: new Map(), prev: new Map() } },
      beginRulesSkirmishOn: vi.fn(async (_s: unknown, _id: unknown, _p: unknown, setup: unknown) => { { const { progress: _p, ...rest } = setup as { progress?: unknown }; started.push(structuredClone(rest)); } }),
      setCameraPose: vi.fn(), setCoachMarks: (m: unknown[]) => coachMarks.push(m), hud: { say: vi.fn(), root: new FakeElement('div') },
    };
    const maps = {
      coreSource: async () => ({ 'map.json': new TextEncoder().encode('{}') }),
      compile: async () => ({ id: 's1-first-light', files: {}, logicHash: hash, heights: new Uint8Array(4),
        map: { label: 'First Light', grid: { samplesX: 2, samplesY: 2, border: 0 }, boundaries: [], startPositions: [[590, 490, 0], [1410, 1510, 0]], objects: [], waterAreas: [] } }),
      paletteOf: () => ({ supply: { main: 'u2050.SupplyDock', expansion: 'u2050.SupplyDock' } }),
    };
    const storage = store();
    const shell = new Shell2050(app as never, {} as never, { maps, skinPack: () => ({}), storage } as never);
    shell.state = 'menu';
    return { shell, app, started, controlBar, storage, coachMarks };
  }
  const score = (shell: Shell2050, outcome: 'victory' | 'defeat'): void => (shell as unknown as { showScore(o: string, t: number, r: unknown[]): void }).showScore(outcome, 5400, []);

  it('starts the guided setup with the coach, no setup screen and no "last setup" written', async () => {
    const r = rig();
    vi.useFakeTimers();
    try {
      await r.shell.startGuided();
      expect(r.shell.lastError).toBeNull();
      expect(r.shell.state).toBe('game');
      expect(r.started).toHaveLength(1);
      expect(r.started[0]).toMatchObject({ startingCash: 15000, noRush: 10, noSuperweapons: true });
      expect((r.started[0] as { slots: { difficulty: string | null; faction: string }[] }).slots.map((s) => [s.difficulty, s.faction])).toEqual([[null, 'u2050.FactionArgent'], ['easiest', 'u2050.FactionArgent']]);
      expect(r.shell.setup).toBeNull();
      expect(r.storage.map.has('gen.2050.setup.last')).toBe(false);
      expect(r.shell.guide).not.toBeNull();
      expect(r.shell.last?.guided).toBe(true);
      expect(html().dataset['firstGame']).toBe('step:welcome');
      expect(r.shell.coach.el.parentElement).toBe(r.shell.root);
    } finally { vi.useRealTimers(); }
  });

  it('holds the first-time tips back while the guided game runs, and lets them through once guidance ends', async () => {
    const r = rig();
    await helpBook();
    vi.useFakeTimers();
    try { await r.shell.startGuided(); } finally { vi.useRealTimers(); }
    r.shell.tips.trigger('start');
    await settle();
    expect(r.shell.tips.el.children).toHaveLength(0);
    expect(r.shell.tips.shownCount).toBe(0);
    r.shell.guide?.endGuidance();
    r.shell.tips.trigger('start');
    await settle();
    expect(r.shell.tips.el.children).toHaveLength(1);
  });

  it('a plain game has no guide, no marker, no line on its score screen and tips as ever', async () => {
    const r = rig();
    vi.useFakeTimers();
    try { await r.shell.launch(newSetup({ source: 'core', slug: 's1-first-light' }, 2), null, [{ kind: 'human', faction: 'u2050.FactionArgent', difficulty: null, start: 1, color: 1 }, { kind: 'ai', faction: 'u2050.FactionKiln', difficulty: 'normal', start: 2, color: 2 }] as never); } finally { vi.useRealTimers(); }
    expect(r.shell.state).toBe('game');
    expect(r.shell.guide).toBeNull();
    expect(html().dataset['firstGame']).toBeUndefined();
    expect(r.shell.last?.guided).toBeUndefined();
    score(r.shell, 'victory');
    expect((r.shell.score.el as unknown as FakeElement).querySelector('.sh-score__note')?.hidden).toBe(true);
    expect(loadFirstGame().done).toBe(false);
  });

  it('a win says the first game is complete, marks done and records it', async () => {
    const r = rig();
    vi.useFakeTimers();
    try { await r.shell.startGuided(); } finally { vi.useRealTimers(); }
    score(r.shell, 'victory');
    const note = (r.shell.score.el as unknown as FakeElement).querySelector('.sh-score__note') as FakeElement;
    expect(note.textContent).toBe('First game complete. Skirmish is next: pick your own map, faction and opponents.');
    expect(html().dataset['firstGame']).toBe('done');
    expect(loadFirstGame()).toEqual({ offered: false, done: true });
    expect(r.shell.guide).toBeNull();
    expect(r.controlBar.coach.size).toBe(0);
  });

  it('a defeat says the base fell, marks lost, and Play again starts the guided game again with its coach', async () => {
    const r = rig();
    vi.useFakeTimers();
    try {
      await r.shell.startGuided();
      score(r.shell, 'defeat');
      const note = (r.shell.score.el as unknown as FakeElement).querySelector('.sh-score__note') as FakeElement;
      expect(note.textContent).toBe('Your base fell. Play again to restart the guided game.');
      expect(html().dataset['firstGame']).toBe('lost');
      expect(loadFirstGame().done).toBe(false);
      expect(r.shell.guide).toBeNull();
      at(r.shell.score.el as unknown as FakeElement, 'score-again').fire('click');
      await vi.advanceTimersByTimeAsync(1000);
      expect(r.started).toHaveLength(2);
      expect(r.shell.guide).not.toBeNull();
      expect(html().dataset['firstGame']).toBe('step:welcome');
    } finally { vi.useRealTimers(); }
  });

  it('a surrender says the player left early, not that the base fell', async () => {
    const r = rig();
    vi.useFakeTimers();
    try { await r.shell.startGuided(); } finally { vi.useRealTimers(); }
    (r.shell as unknown as { showScore(o: string, t: number, r: unknown[], c: string): void }).showScore('defeat', 5400, [], 'surrender');
    const note = (r.shell.score.el as unknown as FakeElement).querySelector('.sh-score__note') as FakeElement;
    expect(note.textContent).toBe('You left the guided game early. Play again to restart it from the first step.');
  });

  it('marks its match as the guided game, and a load of it stays marked; a skirmish on the same map is not', async () => {
    const r = rig();
    const start = (): Record<string, unknown> & { setup: never; slots: never; map: { logicHash: string } } => structuredClone(r.app.pendingStart) as never;
    vi.useFakeTimers();
    try {
      await r.shell.startGuided();
      const guided = start();
      expect(guided['guided']).toBe(true);
      r.shell.toMenu();
      await r.shell.launch(guided.setup, null, guided.slots, { logicHash: guided.map.logicHash, start: guided });
      expect(start()['guided']).toBe(true);
      r.shell.toMenu();
      await r.shell.start(newSetup({ source: 'core', slug: 's1-first-light' }, 2), null);
      expect('guided' in start()).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  it('quitting to the menu ends the guided game: no guide, no marker, the marks and the button marks gone', async () => {
    const r = rig();
    vi.useFakeTimers();
    try { await r.shell.startGuided(); } finally { vi.useRealTimers(); }
    r.shell.toMenu();
    expect(r.shell.guide).toBeNull();
    expect(html().dataset['firstGame']).toBeUndefined();
    expect(r.controlBar.coach.size).toBe(0);
    expect(r.coachMarks.at(-1)).toEqual([]);
  });
});
