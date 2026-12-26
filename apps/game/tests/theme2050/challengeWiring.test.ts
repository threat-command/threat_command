// The challenges' wiring (docs/plans/challenges.md sections 1, 3 and 4): the main menu entry, the list screen, the panel and the result card, the shell's run kinds (a challenge
// launch mounts its run, a plain start and the guided game do not), the score screen's line, and Play again. The fixed setups and the judge are slice A's; these tests use them as they are.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { CHALLENGES } from '../../src/ui/theme2050/challenges/defs';
import { setActiveContentSet } from '@threat-command/client/content/contentSet';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { chooseContentSet } from '../../src/content/games';
import { helpBook } from '../../src/help/helpBook';
import { tipOf } from '../../src/ui/tooltip';
import { MainMenu } from '../../src/ui/theme2050/screens/mainMenu';
import { ScoreScreen } from '../../src/ui/theme2050/screens/score';
import { Shell2050 } from '../../src/ui/theme2050/shell';
import { newSetup } from '../../src/ui/theme2050/setupModel';
import { ChallengesScreen } from '../../src/ui/theme2050/screens/challenges';
import { ChallengePanel } from '../../src/ui/theme2050/challenges/challengePanel';
import type { ChallengeBest, ChallengeDef, ChallengeVerdict } from '../../src/ui/theme2050/challenges/types';
import { FakeElement, installFakeDom } from './fakeDom';

beforeAll(async () => { await helpBook(); }, 30000);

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

const DEF = CHALLENGES[0] as ChallengeDef;
const verdict = (over: Partial<ChallengeVerdict> = {}): ChallengeVerdict => ({ id: DEF.id, earned: null, failed: false, final: false, reachable: 'gold', metric: 0, seconds: 0, ...over });

describe('the challenge menu entry', () => {
  it('sits after First game, with its line as its tooltip, and runs the action', () => {
    const noop = (): void => {};
    const challenges = vi.fn();
    const m = new MainMenu({ skirmish: noop, firstGame: noop, challenges, lastSetup: noop, loadGame: noop, manual: noop, editor: noop, options: noop, credits: noop, about: noop, fullScreen: noop, changeGame: noop });
    const el = m.el as unknown as FakeElement;
    expect(el.querySelectorAll('.sh-mi').map((b) => b.attrs.get('data-act')).slice(0, 4)).toEqual(['skirmish', 'firstGame', 'challenges', 'lastSetup']);
    const b = el.querySelector('[data-act="challenges"]') as FakeElement;
    const line = 'Eight set battles with a goal. Earn bronze, silver or gold.';
    expect(tipOf(b as unknown as Element)?.text).toBe(line);
    expect(b.textContent).toContain('Challenges');
    b.fire('click');
    expect(challenges).toHaveBeenCalledTimes(1);
  });
});

describe('the challenges list screen', () => {
  const text = { mapTitle: (slug: string) => slug, setupLine: (): string => 'Argent with 1 AI · $15,000', words: (): null => null };
  it('draws a card per challenge with its best medal, Play picks its challenge, Back goes back, and the header counts the medals', () => {
    const play = vi.fn();
    const back = vi.fn();
    const s = new ChallengesScreen({ play, back });
    const el = s.el as unknown as FakeElement;
    s.show({ 'argent-clean-sweep': { medal: 'gold', metric: 2, tick: 900, at: 1 } }, text, false);
    expect(el.querySelectorAll('article')).toHaveLength(CHALLENGES.length);
    expect(el.querySelector('[data-challenge="argent-clean-sweep"]')?.attrs.get('data-medal')).toBe('gold');
    expect(el.querySelector('[data-challenge="argent-overwatch"]')?.attrs.get('data-medal')).toBe('none');
    expect(el.querySelector('.ch-tally')?.attrs.get('aria-label')).toBe(`Gold 1 · Silver 0 · Bronze 0 of ${CHALLENGES.length}`);
    expect(el.textContent).not.toContain('New to the game?');
    (el.querySelector('[data-act="challenge-play"]') as FakeElement).fire('click');
    expect(play).toHaveBeenCalledWith('argent-clean-sweep');
    at(el, 'challenges-back').fire('click');
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('says to play First game first while the guided game is not done', () => {
    const s = new ChallengesScreen({ play: vi.fn(), back: vi.fn() });
    s.show({}, text, true);
    expect((s.el as unknown as FakeElement).textContent).toContain('New to the game? Play First game first.');
  });
});

describe('the challenge panel', () => {
  function panel() {
    const log: string[] = [];
    const p = new ChallengePanel({
      onEndChallenge: () => log.push('end-challenge'), onEnd: () => log.push('end-game'), onKeepPlaying: () => log.push('keep'), onRestart: () => log.push('restart'), onChallenges: () => log.push('list'),
    });
    return { p, log, el: p.el as unknown as FakeElement };
  }

  it('shows the goal, the counter and the medal in reach, with the medal and metric on the element for QA', () => {
    const { p, el } = panel();
    p.show(DEF, verdict({ earned: 'silver', metric: 4, reachable: 'gold' }));
    expect(el.dataset['medal']).toBe('silver');
    expect(el.dataset['metric']).toBe('4');
    expect(el.textContent).toContain('Clean Sweep');
    expect(el.querySelector('.ch-read__big')?.textContent).toBe('4');
    expect(el.querySelector('.ch-read__label')?.textContent).toBe('Units lost');
    expect(el.querySelector('.ch-read__target')?.textContent).toBe('Gold at 6 or fewer');
    expect(el.querySelectorAll('button').map((b) => b.attrs.get('data-act'))).toEqual(['challenge-hide', 'challenge-end']);
    expect(el.hidden).toBe(false);
  });

  it('Hide folds it to a pill that names the challenge; the pill opens it again', () => {
    const { p, el } = panel();
    p.show(DEF, verdict());
    at(el, 'challenge-hide').fire('click');
    expect(el.dataset['view']).toBe('pill');
    expect(at(el, 'challenge-pill').textContent).toContain('Clean Sweep');
    at(el, 'challenge-pill').fire('click');
    expect(el.dataset['view']).toBe('card');
  });

  it('the result card offers Keep playing, Restart and Challenges, and each calls its action', () => {
    const { p, log, el } = panel();
    p.result(DEF, verdict({ earned: 'gold', final: true }), { medal: 'gold', metric: 2, tick: 900, at: 1 });
    expect(el.dataset['view']).toBe('result');
    expect(el.textContent).toContain('Gold');
    at(el, 'challenge-restart').fire('click');
    at(el, 'challenge-list').fire('click');
    at(el, 'challenge-keep').fire('click');
    expect(log).toEqual(['restart', 'list', 'keep']);
  });

  it('hide() puts it away', () => {
    const { p, el } = panel();
    p.show(DEF, verdict());
    p.hide();
    expect(el.hidden).toBe(true);
  });
});

describe('the shell and a challenge', () => {
  const hash = 'a'.repeat(64);
  function rig() {
    const content = chooseContentSet(new URLSearchParams('game=2050'));
    setActiveContentSet(content);
    configureSides([['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }], ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }]]);
    const started: unknown[] = [];
    const controlBar = { radarCanvasEl: {}, coach: new Set<string>() as ReadonlySet<string> };
    const app = {
      content, uiHost: { bridge: { state: () => ({ tick: 0 }) } }, controlBar, pendingStart: null as unknown, eventTap: null as unknown,
      client: { store: { cur: new Map(), prev: new Map() } },
      beginRulesSkirmishOn: vi.fn(async (_s: unknown, _id: unknown, _p: unknown, setup: unknown) => { { const { progress: _p, ...rest } = setup as { progress?: unknown }; started.push(structuredClone(rest)); } }),
      setCameraPose: vi.fn(), setCoachMarks: vi.fn(), hud: { say: vi.fn(), root: new FakeElement('div') },
    };
    const maps = {
      coreSource: async () => ({ 'map.json': new TextEncoder().encode('{}') }),
      compile: async () => ({ id: 's1-first-light', files: {}, logicHash: hash, heights: new Uint8Array(4),
        map: { label: 'Calder Ford', grid: { samplesX: 2, samplesY: 2, border: 0 }, boundaries: [], startPositions: [[590, 490, 0], [1410, 1510, 0]], objects: [], waterAreas: [] } }),
      paletteOf: () => ({ supply: { main: 'u2050.SupplyDock', expansion: 'u2050.SupplyDock' } }),
    };
    const storage = store();
    const shell = new Shell2050(app as never, {} as never, { maps, skinPack: () => ({}), storage } as never);
    shell.state = 'menu';
    return { shell, app, started, storage };
  }
  const score = (shell: Shell2050, outcome: 'victory' | 'defeat'): void => (shell as unknown as { showScore(o: string, t: number, r: unknown[]): void }).showScore(outcome, 5400, []);
  const note = (shell: Shell2050): FakeElement => (shell.score.el as unknown as FakeElement).querySelector('.sh-score__note') as FakeElement;

  it('a challenge launch mounts its run: the marker, the panel in the shell root, the game up, and no coach', async () => {
    const r = rig();
    vi.useFakeTimers();
    try {
      await r.shell.startChallenge(DEF.id);
      expect(r.shell.lastError).toBeNull();
      expect(r.shell.state).toBe('game');
      expect(r.started).toHaveLength(1);
      expect(r.shell.challenge?.running).toBe(true);
      expect(r.shell.challenge?.def.id).toBe(DEF.id);
      expect(html().dataset['challenge']).toBe(`run:${DEF.id}`);
      expect(r.shell.guide).toBeNull();
      expect(html().dataset['firstGame']).toBeUndefined();
      expect(r.shell.challengePanel.el.parentElement).toBe(r.shell.root);
      expect(r.shell.last?.run).toEqual({ kind: 'challenge', id: DEF.id });
      expect(r.storage.map.has('gen.2050.setup.last')).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  it('a plain start carries no run, and the guided game still carries its own', async () => {
    const r = rig();
    vi.useFakeTimers();
    try {
      await r.shell.startGuided();
      expect(r.shell.challenge).toBeNull();
      expect(r.shell.last?.run).toEqual({ kind: 'guided' });
      expect(r.shell.last?.guided).toBe(true);
      r.shell.toMenu();
      await r.shell.start(newSetup({ source: 'core', slug: 'calder-ford' }, 2), null);
      expect(r.shell.challenge).toBeNull();
      expect(r.shell.last?.run).toBeUndefined();
      expect(html().dataset['challenge']).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });

  it('the tips are held back while a challenge is judged', async () => {
    const r = rig();
    await helpBook();
    vi.useFakeTimers();
    try { await r.shell.startChallenge(DEF.id); } finally { vi.useRealTimers(); }
    r.shell.tips.trigger('start');
    await settle();
    expect(r.shell.tips.el.children).toHaveLength(0);
  });

  it('the score screen names the medal and the best, and Play again relaunches the same challenge', async () => {
    const r = rig();
    vi.useFakeTimers();
    try { await r.shell.startChallenge(DEF.id); } finally { vi.useRealTimers(); }
    score(r.shell, 'victory');
    expect(r.shell.challenge).toBeNull();
    expect(note(r.shell).hidden).toBe(false);
    expect(note(r.shell).textContent).toMatch(/^Challenge Clean Sweep: (Bronze|Silver|Gold|No medal)/);
    expect(note(r.shell).textContent).toMatch(/Best: (Bronze|Silver|Gold)$/);
    vi.useFakeTimers();
    try {
      at(r.shell.score.el as unknown as FakeElement, 'score-again').fire('click');
      await vi.advanceTimersByTimeAsync(1000);
    } finally { vi.useRealTimers(); }
    expect(r.started).toHaveLength(2);
    expect(r.shell.state).toBe('game');
    expect(r.shell.challenge?.def.id).toBe(DEF.id);
    expect(html().dataset['challenge']).toBe(`run:${DEF.id}`);
  });

  it('a real judge drives the run: a win that lost 10 trained units is silver on the panel, the marker, the score line and the store', async () => {
    const r = rig();
    vi.useFakeTimers();
    try { await r.shell.startChallenge(DEF.id); } finally { vi.useRealTimers(); }
    const run = r.shell.challenge;
    if (run === null) throw new Error('the challenge run did not mount');
    // ten of our trained units die: a win with 10 lost is silver (15 or fewer), not gold (6 or fewer)
    for (let k = 0; k < 10; k++) {
      run.event({ type: 'objectCreated', tick: 1, id: 100 + k, template: 'u2050.Ranger', owner: 1 } as SimEvent);
      run.event({ type: 'unitProduced', tick: 2, producer: 1, id: 100 + k, template: 'u2050.Ranger' } as SimEvent);
      run.event({ type: 'objectDied', tick: 3, victim: 100 + k, killer: null, deathType: 'normal' } as SimEvent);
    }
    run.frame({ outcome: null, tick: 600 });
    expect(r.shell.challengePanel.el.dataset['metric']).toBe('10');
    expect(r.shell.challengePanel.el.dataset['medal']).toBe('none');
    score(r.shell, 'victory');
    expect(html().dataset['challenge']).toBe(`medal:silver`);
    expect(note(r.shell).textContent).toMatch(/^Challenge Clean Sweep: Silver/);
    expect(JSON.parse(localStorage.getItem('gen.2050.challenges') ?? '{}').best?.[DEF.id]?.medal).toBe('silver');
  });

  it('a modded win stores no medal, and the score line says why', async () => {
    const r = rig();
    Object.assign(r.app, { modded: true });
    vi.useFakeTimers();
    try { await r.shell.startChallenge(DEF.id); } finally { vi.useRealTimers(); }
    score(r.shell, 'victory');
    expect(note(r.shell).textContent).toBe('Challenge Clean Sweep: No medal Mods changed this game, so it earns no medal.');
    expect(localStorage.getItem('gen.2050.challenges')).toBeNull();
    expect(r.storage.map.has('gen.2050.challenges')).toBe(false);
  });

  it('a plain skirmish shows no challenge line on its score screen', async () => {
    const r = rig();
    vi.useFakeTimers();
    try { await r.shell.start(newSetup({ source: 'core', slug: 'calder-ford' }, 2), null); } finally { vi.useRealTimers(); }
    score(r.shell, 'victory');
    expect(note(r.shell).hidden).toBe(true);
  });
});

describe('the score screen note', () => {
  it('is the note element, named by data-note, whatever the game', () => {
    const s = new ScoreScreen({ menu: () => {}, setup: () => {}, again: () => {}, watch: () => {} });
    const el = s.el as unknown as FakeElement;
    s.show('victory', 900, [], null, undefined, 'Challenge Clean Sweep: Gold (2 units lost). Best: Gold.');
    const n = el.querySelector('.sh-score__note') as FakeElement;
    expect(n.attrs.get('data-note')).toBe('note');
    expect(n.attrs.has('data-first-game')).toBe(false);
    expect(n.textContent).toBe('Challenge Clean Sweep: Gold (2 units lost). Best: Gold.');
  });
});
