// Every button has a tooltip (solar.io, 2026-11-13: "Everywhere there is a button, there should be a hover tooltip"). Each screen of the 2050 game is built on the stand-in DOM, opened
// to the state that shows the most of its controls, and every control the tooltip layer counts as a button (ui/tooltip.ts `BUTTON_SELECTOR`) must say what it does in its `title`.
// A new button without one fails here by its `data-act` and its words. The mod app is checked through its shared controls (its screens need the whole mod session); the live
// audit (`window.__tips.missing()` in a dev build) covers the rest. And the tooltip helpers, the power tiles' words, and the group buttons' words as data.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BUTTON_SELECTOR, setTip, tipOf } from '../../src/ui/tooltip';
import { FakeElement, installFakeDom } from './fakeDom';
import { helpBook } from '../../src/help/helpBook';
import { shortcutTip } from '../../src/ui/powerUi';
import { groupTip } from '../../src/ui/theme2050/hud';
import type { ModeEntry } from '@threat-command/client/content/contentSet';
import type { GenerateForm } from '../../src/editor/ui/generate';

/** The parts of `BUTTON_SELECTOR` (a tag, `[role="x"]`, `a[href]`, `input[type="checkbox"]`) as tests over a stand-in element. */
const matchers = BUTTON_SELECTOR.split(',').map((s) => s.trim()).map((sel): ((e: FakeElement) => boolean) => {
  const m = /^([a-z]*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(sel);
  if (m === null) throw new Error(`the test cannot read the selector part ${sel}`);
  const [, tag, attr, value] = m;
  return (e) => {
    if (tag !== '' && e.tagName.toLowerCase() !== tag) return false;
    if (attr === undefined) return true;
    const v = e.getAttribute(attr) ?? (attr === 'type' ? e.type : null);
    return value === undefined ? v !== null : v === value;
  };
});
const isControl = (e: FakeElement): boolean => e.tagName !== '#text' && matchers.some((t) => t(e));
const tipText = (e: FakeElement): string => (e.getAttribute('title') ?? e.title ?? '').trim();

/** The controls under `root` with no tooltip, each as `tag[data-act] "words"` (the control bar's command buttons have their own plate). */
function untipped(root: FakeElement): string[] {
  const out: string[] = [];
  const walk = (e: FakeElement): void => {
    for (const c of e.children) {
      if (isControl(c) && tipText(c) === '' && !c.classList.contains('cb-btn')) out.push(`${c.tagName}[${c.getAttribute('data-act') ?? c.className}] "${c.textContent.trim().slice(0, 40)}"`);
      walk(c);
    }
  };
  walk(root);
  return out;
}
/** How many controls `root` holds (a screen that drew nothing would pass the check above). */
function controls(root: FakeElement): number {
  let n = 0;
  const walk = (e: FakeElement): void => { for (const c of e.children) { if (isControl(c)) n++; walk(c); } };
  walk(root);
  return n;
}

const keys: ((e: unknown) => void)[] = [];
const g = globalThis as unknown as { window?: unknown; ResizeObserver?: unknown };
let dom: ReturnType<typeof installFakeDom>;
let hadWindow: unknown;
let hadObserver: unknown;
beforeAll(async () => { await helpBook(); }, 30000); // the shipped rules load as separate chunks
beforeEach(() => {
  dom = installFakeDom();
  const doc = (globalThis as unknown as { document: Record<string, unknown> }).document;
  doc['addEventListener'] = () => {};
  doc['removeEventListener'] = () => {};
  doc['createTextNode'] = (t: string) => Object.assign(new FakeElement('#text'), { textContent: t });
  doc['activeElement'] = null;
  const proto = FakeElement.prototype as unknown as Record<string, unknown>;
  proto['select'] ??= () => {};
  hadWindow = g.window;
  hadObserver = g.ResizeObserver;
  keys.length = 0;
  g.window = {
    addEventListener: (t: string, fn: (e: unknown) => void) => { if (t === 'keydown') keys.push(fn); },
    removeEventListener: () => undefined,
    matchMedia: () => ({ matches: false }),
    setTimeout: (fn: () => void) => { fn(); return 0; }, clearTimeout: () => undefined, setInterval: () => 0, clearInterval: () => undefined,
    innerWidth: 1920, innerHeight: 1080,
  };
  g.ResizeObserver = class { observe(): void {} disconnect(): void {} };
});
afterEach(() => { dom.restore(); g.window = hadWindow; g.ResizeObserver = hadObserver; });
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

describe('every button of the 2050 game says what it does', () => {
  it('the main menu: its items and the faction tabs', async () => {
    const { MainMenu } = await import('../../src/ui/theme2050/screens/mainMenu');
    const noop = (): void => {};
    const m = new MainMenu({ skirmish: noop, firstGame: noop, campaign: noop, challenges: noop, lastSetup: noop, loadGame: noop, replays: noop, profile: noop, manual: noop, editor: noop, options: noop, credits: noop, about: noop, fullScreen: noop, changeGame: noop });
    m.setLastSetup?.('Argent against 2 AIs on First Light');
    const el = m.el as unknown as FakeElement;
    expect(controls(el)).toBeGreaterThan(9);
    expect(untipped(el)).toEqual([]);
    // the guided first game's entry: its line is its title
    expect(tipOf(el.querySelector('[data-act="firstGame"]') as unknown as Element)?.text).toBe('A guided game against a gentle AI: build, gather, train and win, one step at a time.');
    // the challenges' entry, after First game
    expect(tipOf(el.querySelector('[data-act="challenges"]') as unknown as Element)?.text).toBe('Eight set battles with a goal. Earn bronze, silver or gold.');
    // the campaign's entry
    expect(tipOf(el.querySelector('[data-act="campaign"]') as unknown as Element)?.text).toBe('The story of the Marches, one mission at a time. Act 1 opens with Argent.');
  });

  it('the campaign: its board (Briefing on each card it can open, Back; a locked card, an any-order group), the briefing (the generals, the difficulties, Start mission, Back), the panel (Hide, Comms log) with its timers, its pill and its result card', async () => {
    const { CampaignScreen, BriefingScreen } = await import('../../src/ui/theme2050/campaign/screens');
    const { MissionPanel } = await import('../../src/ui/theme2050/campaign/panel');
    const { campaignWords, missionOf } = await import('../../src/ui/theme2050/campaign/content');
    const { difficultyLine } = await import('../../src/ui/theme2050/campaign/model');
    const words = await campaignWords();
    const doc = missionOf('landfall');
    if (doc === undefined) throw new Error('mission 1.1 is not in the campaign');
    const noop = (): void => {};
    const card = { doc, name: 'Landfall', teaser: 'The treaty lapsed.', mapTitle: 'First Light', faction: 'argent' as const, sides: 'Argent against Kiln', progress: null, state: 'open' as const, lock: null };
    const screen = new CampaignScreen({ open: noop, back: noop });
    // every state a card has: Done, then an any-order group of Next, Open and Locked, then a Locked finale
    const done = { ...card, state: 'done' as const, progress: { done: true as const, difficulty: 'normal' as const, bestTime: 812, at: 1 } };
    const locked = { ...card, state: 'locked' as const, lock: 'Win 1.1 first' };
    screen.show([{ act: 1, name: 'Clear Skies', faction: 'argent', closed: true, stages: [[done], [{ ...card, state: 'next' }, card, locked], [{ ...locked, lock: 'Win 1.2, 1.3 and 1.4 first' }]] }]);
    const sel = screen.el as unknown as FakeElement;
    // a Briefing per card that can be opened (Done, Next, Open; a locked card has none), and Back
    expect(controls(sel)).toBe(4);
    expect(untipped(sel)).toEqual([]);
    // a locked card and its status tag say what to win first; every tag says what it means
    expect(sel.querySelectorAll('.cp-card').filter((c) => c.getAttribute('data-state') === 'locked').map((c) => tipText(c))).toEqual(['Mission 1.1, Landfall, is locked. Win 1.1 first', 'Mission 1.1, Landfall, is locked. Win 1.2, 1.3 and 1.4 first']);
    expect(sel.querySelectorAll('.cp-tag').map((t) => tipText(t))).toEqual([
      'You won this mission on Normal in 13:32', 'The next mission to play', 'Ready to play', 'Locked: Win 1.1 first', 'Locked: Win 1.2, 1.3 and 1.4 first',
    ]);
    const brief = new BriefingScreen({ start: noop, back: noop, manual: noop });
    brief.show({
      doc, name: 'Landfall', actName: null, mapTitle: 'First Light', faction: 'argent', sides: 'You play Argent against Kiln', briefer: words.briefer(doc), brief: words.brief(doc)?.runs ?? [],
      objectives: [{ id: 'establish', kind: 'primary', title: 'Establish the landing', hint: words.objective(doc, 'establish').runs }], more: true,
      progress: { done: true, difficulty: 'normal', bestTime: 812, at: 1 }, difficulty: 'easy', difficultyLine: (d) => difficultyLine(doc, d),
    });
    const bel = brief.el as unknown as FakeElement;
    // Easy, Normal, Hard, Back and Start mission
    expect(controls(bel)).toBe(5);
    expect(untipped(bel)).toEqual([]);
    // a mission that lets you pick your general: Standard and the faction's three, each with its line as its tooltip; a mission with no base says so
    brief.show({
      doc, name: 'Dark Harbour', actName: null, mapTitle: 'Marrowdyke', faction: 'argent', sides: 'You play Argent against Null Directive', briefer: null, brief: [], objectives: [], more: true,
      progress: null, difficulty: 'easy', difficultyLine: (d) => difficultyLine(doc, d), bare: true,
      generals: [
        { key: 'standard', name: 'Standard', line: 'The full Argent roster, no tilt.' }, { key: 'skyward', name: 'Skyward', line: 'Air first.' },
        { key: 'hardlight', name: 'Hardlight', line: 'Shields first.' }, { key: 'netrunner', name: 'Netrunner', line: 'Hacks first.' },
      ],
      general: 'standard',
    });
    expect(controls(bel)).toBe(9);
    expect(untipped(bel)).toEqual([]);
    expect(tipText(bel.querySelector('[data-value="skyward"]') as FakeElement)).toBe('Skyward: Air first.');
    expect(tipText(bel.querySelector('[data-act="briefing-start"]') as FakeElement)).toBe('Start mission 1.1, Dark Harbour, on Easy, as Standard');
    const said = words.say(doc, 'intro');
    if (said === null) throw new Error('no intro line');
    const line = { key: '60:intro', tick: 60, clock: '0:02', speaker: said.speaker, text: said.text };
    const older = { ...line, key: '1:old', tick: 1 };
    const state = {
      id: 'landfall', number: '1.1', name: 'Landfall', faction: 'argent' as const, marker: 'establish:active', fresh: line, flash: null,
      objectives: [{ id: 'establish', kind: 'primary' as const, state: 'active' as const, title: 'Establish the landing', hint: words.objective(doc, 'establish').runs }], comms: [line, older],
    };
    const p = new MissionPanel({ onRestart: noop, onCampaign: noop, onEnd: noop, onManual: noop });
    const pel = p.el as unknown as FakeElement;
    p.show(state);
    // Hide and Comms log
    expect(controls(pel)).toBe(2);
    expect(untipped(pel)).toEqual([]);
    // a countdown adds no control
    p.show({ ...state, timers: [{ id: 'fault', label: 'Power returns', seconds: 222 }] });
    expect(controls(pel)).toBe(2);
    expect(untipped(pel)).toEqual([]);
    p.show(state);
    (pel.querySelector('[data-act="mission-hide"]') as FakeElement).fire('click');
    expect(controls(pel)).toBe(1);
    expect(untipped(pel)).toEqual([]);
    // Restart mission, Campaign, Keep watching and End game
    p.result({ ...state, fresh: null, result: 'won', kicker: 'Mission complete', title: 'The landing holds', text: 'Held.', difficulty: 'Normal', time: '15:00' });
    expect(controls(pel)).toBe(4);
    expect(untipped(pel)).toEqual([]);
    // the act's last mission won: the same four, Campaign saying where the act now shows complete
    p.result({ ...state, fresh: null, result: 'won', kicker: 'Mission complete', title: 'The harbour holds', text: 'Held.', difficulty: 'Normal', time: '15:00', actComplete: { act: 1, name: 'Clear Skies' } });
    expect(controls(pel)).toBe(4);
    expect(untipped(pel)).toEqual([]);
    expect(tipText(pel.querySelector('[data-act="mission-campaign"]') as FakeElement)).toBe('Leave this game for the campaign screen, where Act 1 now shows complete. Your result is saved.');
  });

  it('the challenges: the list screen (Play, Back), the panel (Hide, End challenge), its pill and its result card (Keep playing, Restart, Challenges)', async () => {
    const { ChallengesScreen } = await import('../../src/ui/theme2050/screens/challenges');
    const { ChallengePanel } = await import('../../src/ui/theme2050/challenges/challengePanel');
    const { CHALLENGES } = await import('../../src/ui/theme2050/challenges/defs');
    const noop = (): void => {};
    const list = new ChallengesScreen({ play: noop, back: noop });
    list.show({}, { mapTitle: (slug) => slug, setupLine: () => 'Argent with 1 AI', words: () => ({ brief: 'A brief.' }) }, true);
    const lel = list.el as unknown as FakeElement;
    // one Play per card, and Back
    expect(controls(lel)).toBe(CHALLENGES.length + 1);
    expect(untipped(lel)).toEqual([]);
    const p = new ChallengePanel({ onEndChallenge: noop, onEnd: noop, onKeepPlaying: noop, onRestart: noop, onChallenges: noop });
    const def = CHALLENGES[0];
    if (def === undefined) throw new Error('the challenge list is empty');
    const pel = p.el as unknown as FakeElement;
    p.show(def, { id: def.id, earned: null, failed: false, final: false, reachable: 'gold', metric: 0, seconds: 0 });
    expect(controls(pel)).toBe(2);
    expect(untipped(pel)).toEqual([]);
    p.collapse();
    expect(controls(pel)).toBe(1);
    expect(untipped(pel)).toEqual([]);
    // Keep playing, Restart, Challenges and End game
    p.result(def, { id: def.id, earned: 'gold', failed: false, final: true, reachable: 'gold', metric: 0, seconds: 0 }, null);
    expect(controls(pel)).toBe(4);
    expect(untipped(pel)).toEqual([]);
  });

  it('the guided first game: the coach panel (Start, Field Manual, End guidance, Hide), its pill, and the first-run offer card', async () => {
    const { CoachPanel } = await import('../../src/ui/theme2050/firstGame/coach');
    const { OfferCard } = await import('../../src/ui/theme2050/firstGame/offerCard');
    const p = new CoachPanel({ book: () => helpBook(), onStart: () => {}, onEnd: () => {}, onManual: () => {} });
    const pel = p.el as unknown as FakeElement;
    p.show({ id: 'welcome', index: 0, total: 9, card: 'first.welcome', selectFirst: null });
    await settle();
    expect(controls(pel)).toBe(4);
    expect(untipped(pel)).toEqual([]);
    p.collapse();
    expect(controls(pel)).toBe(1);
    expect(untipped(pel)).toEqual([]);
    const o = new OfferCard({ play: () => {}, later: () => {} });
    const oel = o.el as unknown as FakeElement;
    expect(controls(oel)).toBe(2);
    expect(untipped(oel)).toEqual([]);
  });

  it('the Escape menu and its confirm step', async () => {
    const { EscapeMenu } = await import('../../src/ui/theme2050/screens/escape');
    const e = new EscapeMenu(() => {});
    e.act('open');
    const el = e.el as unknown as FakeElement;
    expect(controls(el)).toBeGreaterThanOrEqual(9);
    expect(untipped(el)).toEqual([]);
    e.act('restart');
    expect(untipped(el)).toEqual([]);
    // ways to win: Surrender, shown while the person can give up, and its confirm step
    e.act('back');
    e.setCanSurrender(true, { allies: 0, enemySides: 1 });
    expect(untipped(el)).toEqual([]);
    expect(tipOf(el.querySelector('[data-act="esc-surrender"]') as unknown as Element)?.text).toBe('Give up this match: your units and buildings are destroyed and you are out. Asks first.');
    e.act('surrender');
    expect(untipped(el)).toEqual([]);
    expect(tipOf(el.querySelector('[data-act="esc-confirm"]') as unknown as Element)?.text).toBe('Give up the match now: your units and buildings are destroyed and you are out');
    expect(tipOf(el.querySelector('[data-act="esc-back"]') as unknown as Element)?.text).toBe('Back to the game menu, nothing changes');
    // the Resume item names its key
    expect(tipOf(el.querySelector('[data-act="esc-resume"]') as unknown as Element)).toEqual({ text: 'Back to the game where you left it', key: 'Esc' });
  });

  it('Options and its Keys screen, in the main menu and in a game', async () => {
    const { OptionsScreen } = await import('../../src/ui/theme2050/screens/options');
    const { KeysScreen } = await import('../../src/ui/theme2050/screens/keys');
    const tips = { enabled: () => true, setEnabled: () => {}, reset: () => {}, shownCount: 3 };
    for (const inGame of [false, true]) {
      const o = new OptionsScreen({} as never, { get: () => 1, set: () => {} }, tips);
      o.open(inGame, () => {});
      const el = o.el as unknown as FakeElement;
      expect(controls(el)).toBeGreaterThan(15);
      expect(untipped(el)).toEqual([]);
      // the data buttons exist and say what they do
      for (const act of ['options-export', 'options-import', 'options-reload']) expect(tipText(el.querySelector(`[data-act="${act}"]`) as FakeElement)).not.toBe('');
    }
    const k = new KeysScreen({ read: () => ({ wasd: true, overrides: {} }), write: () => {} }, false);
    k.open(() => {});
    const kel = k.el as unknown as FakeElement;
    expect(controls(kel)).toBeGreaterThan(50);
    expect(untipped(kel)).toEqual([]);
    // a key cap opens the prompt: its buttons too
    (kel.querySelector('.sh-kcap') ?? kel.all('sh-keycap')[0] ?? kel.querySelectorAll('button').find((b) => b.getAttribute('data-cap') !== null))?.fire('click');
    expect(untipped(kel)).toEqual([]);
  });

  it('the saves screen, in load and save mode, with saves in its list', async () => {
    const { SavesScreen } = await import('../../src/ui/theme2050/screens/saves');
    const entry = (id: string, title: string, kind: string) => ({ id, title, kind, bytes: 10, thumb: false, savedAt: '2026-11-13T10:00:00Z', tick: 900, map: { label: 'First Light' }, players: [{}, {}] });
    const port = {
      list: () => Promise.resolve([entry('a1', 'My game', 'manual'), entry('test:argent-1v1', 'Argent 1v1', 'manual'), entry('auto', 'Autosave', 'autosave')]),
      thumbnail: () => Promise.resolve(null), canSave: () => true, suggestTitle: () => 'Argent on First Light',
    };
    for (const mode of ['load', 'save'] as const) {
      const s = new SavesScreen(port as never);
      await s.open(mode, () => {});
      const el = s.el as unknown as FakeElement;
      expect(el.querySelectorAll('[role="option"]')).toHaveLength(mode === 'load' ? 3 : 2);
      expect(untipped(el)).toEqual([]);
    }
  });

  it('Profile, its return key, retry and available recording', async () => {
    const { ProfileScreen } = await import('../../src/ui/theme2050/screens/profile');
    const entry = { id: 'match', finishedAt: '2026-12-14T12:00:00Z', mapLabel: 'First Light', tick: 900,
      result: 'draw' as const, players: [{ player: 1, faction: 'argent' }, { player: 2, faction: 'kiln', difficulty: 'easy' }] };
    const screen = new ProfileScreen({ async loadProfile() { return { history: [{ entry, replayId: 'match', opponents: entry.players.slice(1) }], factions: [], generals: [], notice: null }; } },
      { general: () => 'Standard', back() {}, watch() {} });
    await screen.open();
    const root = screen.el as unknown as FakeElement;
    expect(controls(root)).toBe(3);
    expect(untipped(root)).toEqual([]);
    expect(tipOf(screen.el.querySelector('[data-act="profile-back"]')!)?.key).toBe('Esc');
  });

  it('the replay library, playback controls and their exit key', async () => {
    const { ReplaysScreen } = await import('../../src/ui/theme2050/screens/replays');
    const { ReplayService } = await import('../../src/replay/service');
    const { MemoryContentStore } = await import('@threat-command/client/store/contentStore');
    const service = new ReplayService({ store: async () => new MemoryContentStore(), simVersion: 'test', send() {}, stopMatch() {}, warn() {} });
    const screen = new ReplaysScreen(service, { async launch() {}, leave() {}, back() {} });
    await screen.open(false);
    const list = screen.list as unknown as FakeElement;
    const transport = screen.controls as unknown as FakeElement;
    expect(controls(list)).toBe(3); // Back, Retry, Open file
    expect(controls(transport)).toBe(7);
    expect(untipped(list)).toEqual([]);
    expect(untipped(transport)).toEqual([]);
    expect(tipOf(screen.controls.querySelector('[data-act="replay-exit"]')!)?.key).toBe('Esc');
  });

  it('the credits and the score screen', async () => {
    const { CreditsScreen } = await import('../../src/ui/theme2050/screens/credits');
    const { ScoreScreen } = await import('../../src/ui/theme2050/screens/score');
    const c = new CreditsScreen(() => {});
    expect(untipped(c.el as unknown as FakeElement)).toEqual([]);
    const links: FakeElement[] = [];
    const walk = (e: FakeElement): void => { if (e.tagName === 'a') links.push(e); e.children.forEach(walk); };
    walk(c.el as unknown as FakeElement);
    expect(links.map((a) => [a.textContent, a.attrs.get('href'), a.attrs.get('target'), a.attrs.get('rel')])).toEqual(
      [['https://github.com/threat-command/threat_command', 'https://github.com/threat-command/threat_command', '_blank', 'noopener']]);
    const s = new ScoreScreen({ menu: () => {}, setup: () => {}, again: () => {}, watch: () => {}, replays: () => {}, saveReplay: async () => 'Calder Ford - Victory.tcreplay' });
    const sel = s.el as unknown as FakeElement;
    expect(controls(sel)).toBe(6);
    expect(untipped(sel)).toEqual([]);
  });

  it('the score screen offers Save replay only for a recorded match, and says when a match still going will be', async () => {
    const { ScoreScreen } = await import('../../src/ui/theme2050/screens/score');
    const s = new ScoreScreen({ menu: () => {}, setup: () => {}, again: () => {}, watch: () => {}, replays: () => {}, saveReplay: async () => 'Calder Ford - Victory.tcreplay' });
    const el = s.el as unknown as FakeElement;
    const btn = el.querySelector('[data-act="score-save-replay"]') as FakeElement;
    const line = el.querySelector('.sh-score__saved') as FakeElement;
    s.offerReplay('none');
    expect([btn.hidden, line.hidden]).toEqual([true, true]);
    s.offerReplay('later');
    expect([btn.hidden, line.hidden]).toEqual([true, false]);
    expect(line.textContent).toContain('recorded when it ends');
    s.offerReplay('ready');
    expect([btn.hidden, line.hidden]).toEqual([false, true]);
    btn.fire('click');
    await settle();
    expect(line.hidden).toBe(false);
    expect(line.textContent).toBe('Replay saved as “Calder Ford - Victory.tcreplay”. To watch it again, choose Open file in Replays.');
    const failing = new ScoreScreen({ menu: () => {}, setup: () => {}, again: () => {}, watch: () => {}, saveReplay: async () => { throw new Error('The disk is full.'); } });
    failing.offerReplay('ready');
    (failing.el as unknown as FakeElement).querySelector('[data-act="score-save-replay"]')?.fire('click');
    await settle();
    const warn = (failing.el as unknown as FakeElement).querySelector('.sh-score__saved') as FakeElement;
    expect([warn.getAttribute('data-tone'), warn.textContent]).toEqual(['warn', 'The replay was not saved. The disk is full.']);
  });

  it('the first-run terms: its one button', async () => {
    const { TermsScreen } = await import('../../src/ui/theme2050/screens/terms');
    const t = new TermsScreen(() => {});
    expect(await t.open(helpBook(), [])).toBe(true);
    const el = t.el as unknown as FakeElement;
    expect(controls(el)).toBe(1);
    expect(untipped(el)).toEqual([]);
  });

  it('the question about the game files, and the menu line that changes the answer', async () => {
    const { DownloadScreen } = await import('../../src/ui/theme2050/screens/downloads');
    const d = new DownloadScreen();
    void d.ask({ total: 2.9e9, missing: 2.9e9 }, []);
    const el = d.el as unknown as FakeElement;
    expect(controls(el)).toBe(2);
    expect(untipped(el)).toEqual([]);
  });

  it('the page in place of the game: its two buttons, for a missing mouse and for no 3D graphics', async () => {
    const { showStop } = await import('../../src/boot/stopPage');
    for (const why of ['mouse', 'graphics'] as const) {
      const at = new FakeElement('div');
      void showStop(at as unknown as HTMLElement, why, { back: () => {}, reload: () => {} });
      expect(controls(at), why).toBe(2);
      expect(untipped(at), why).toEqual([]);
    }
  });

  it('the Field Manual: its topics, its links, the jumps on a page and Previous and Next', async () => {
    const { ManualScreen } = await import('../../src/ui/theme2050/screens/manual');
    const m = new ManualScreen();
    await m.open(helpBook(), { topic: 'factions/argent', onClose: () => {} }, 'F1');
    const el = m.el as unknown as FakeElement;
    expect(controls(el)).toBeGreaterThan(12);
    expect(untipped(el)).toEqual([]);
    expect(tipOf(el.querySelector('[data-act="manual-close"]') as unknown as Element)).toEqual({ text: 'Close the Field Manual', key: 'Esc or F1' });
  });

  it('the skirmish setup: each tab, every choice of the generator, and the players\' menus', async () => {
    const { SetupScreen } = await import('../../src/ui/theme2050/screens/setup');
    const { fillOpen, newSetup } = await import('../../src/ui/theme2050/setupModel');
    const SIDES = ['argent', 'kiln', 'fray', 'null-directive'];
    const MODES: ModeEntry[] = [{ key: 'defensive', label: 'Defensive', upgrade: 'u2050.Upgrade_ModeDefensive' }, { key: 'aggressive', label: 'Aggressive', upgrade: 'u2050.Upgrade_ModeAggressive' }];
    const form = { seed: 5, players: 3, size: 'M', layout: 'auto', water: 'river', roads: 'some', resources: 'standard' } as unknown as GenerateForm;
    const maps = { generate: () => Promise.reject(new Error('no map in this test')), compile: () => Promise.reject(new Error('no map in this test')), paletteOf: () => { throw new Error('no palette'); }, coreSlugs: () => [], coreMeta: () => Promise.reject(new Error('none')), coreSource: () => Promise.reject(new Error('none')), mine: () => Promise.resolve([]), mineSource: () => Promise.resolve(null) };
    const s = new SetupScreen(maps as never, { keys: SIDES, label: (k) => k, identity: () => '', modes: MODES }, { back() {}, start() {}, openEditor() {}, remember() {} }, fillOpen(newSetup({ source: 'generate', form }, 3), SIDES));
    s.show();
    await settle();
    const el = s.el as unknown as FakeElement;
    expect(controls(el)).toBeGreaterThan(40);
    expect(untipped(el)).toEqual([]);
    // ways to win: the Victory row's three choices, Domination off (no map yet) with its reason as the tooltip
    expect(el.querySelectorAll('button').filter((b) => b.attrs.get('data-opt') === 'victory').map((b) => tipText(b) !== '')).toEqual([true, true, true]);
    // the menus a player's buttons open (they go on the page's body)
    let menus = 0;
    for (const b of el.querySelectorAll('button').filter((x) => /^slot-\d-(team|mode|faction|colour|who|start)$/.test(x.getAttribute('data-act') ?? ''))) {
      dom.body.replaceChildren();
      b.fire('click');
      const menu = dom.body.all('sh-pick')[0];
      if (menu === undefined) continue;
      menus++;
      expect(controls(menu)).toBeGreaterThan(1);
      expect(untipped(menu)).toEqual([]);
    }
    expect(menus).toBeGreaterThanOrEqual(13); // three players, each with team, mode, start, colour and faction or who
    expect(tipOf(el.querySelector('[data-act="start-game"]') as unknown as Element)?.key).toBe('Enter');
  });

  it('the skirmish setup with generals: your general tiles, each Argent player\'s General menu and its choices', async () => {
    const { configureSides } = await import('@threat-command/client/ui/skirmishChoice');
    configureSides([
      ['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }],
      ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }],
    ]);
    const { SetupScreen } = await import('../../src/ui/theme2050/screens/setup');
    const { newSetup, withSlot } = await import('../../src/ui/theme2050/setupModel');
    const MODES: ModeEntry[] = [{ key: 'defensive', label: 'Defensive', upgrade: 'u2050.Upgrade_ModeDefensive' }, { key: 'aggressive', label: 'Aggressive', upgrade: 'u2050.Upgrade_ModeAggressive' }];
    const generals = [
      { key: 'skyward', faction: 'u2050.FactionArgent', label: 'Skyward', upgrade: 'u2050.Upgrade_GeneralSkyward' },
      { key: 'hardlight', faction: 'u2050.FactionArgent', label: 'Hardlight', upgrade: 'u2050.Upgrade_GeneralHardlight' },
    ];
    const form = { seed: 5, players: 3, size: 'M', layout: 'auto', water: 'river', roads: 'some', resources: 'standard' } as unknown as GenerateForm;
    const maps = { generate: () => Promise.reject(new Error('no map in this test')), compile: () => Promise.reject(new Error('no map in this test')), paletteOf: () => { throw new Error('no palette'); }, coreSlugs: () => [], coreMeta: () => Promise.reject(new Error('none')), coreSource: () => Promise.reject(new Error('none')), mine: () => Promise.resolve([]), mineSource: () => Promise.resolve(null) };
    // you on Argent, an Argent AI and a Kiln AI
    let setup = newSetup({ source: 'generate', form }, 3);
    setup = withSlot(withSlot(withSlot(setup, 0, { side: 'argent' }), 1, { mode: 'normal', side: 'argent' }), 2, { mode: 'normal', side: 'kiln' });
    const s = new SetupScreen(maps as never, { keys: ['argent', 'kiln'], label: (k) => k, identity: () => '', modes: MODES, generals, text: () => undefined }, { back() {}, start() {}, openEditor() {}, remember() {} }, setup);
    s.show();
    await settle();
    const el = s.el as unknown as FakeElement;
    expect(el.querySelectorAll('button').filter((b) => (b.getAttribute('data-act') ?? '').startsWith('you-general-')).length).toBe(3); // Standard, Skyward, Hardlight
    expect(untipped(el)).toEqual([]);
    const general = el.querySelector('[data-act="slot-1-general"]') as unknown as FakeElement;
    expect(general).not.toBeNull();
    expect(el.querySelector('[data-act="slot-2-mode"]')).not.toBeNull(); // the Kiln AI keeps Mode
    dom.body.replaceChildren();
    general.fire('click');
    const menu = dom.body.all('sh-pick')[0] as FakeElement;
    expect(controls(menu)).toBe(4); // Standard, two generals, Random (an AI slot)
    expect(untipped(menu)).toEqual([]);
  });

  it('a first-time tip card', async () => {
    const { Tips } = await import('../../src/ui/theme2050/tips');
    const mem = { loadSeen: () => [], saveSeen: () => {}, loadOn: () => true, saveOn: () => {} };
    const t = new Tips({ memory: mem, book: () => helpBook(), openManual: () => {}, inGame: () => true });
    t.onEvent({ type: 'brownoutTierChanged', tick: 10, player: 1, tier: 1, previous: 0 }, 1);
    await settle();
    const el = t.el as unknown as FakeElement;
    expect(controls(el)).toBeGreaterThanOrEqual(2);
    expect(untipped(el)).toEqual([]);
  });

  it('the hack picker', async () => {
    const { HackPicker } = await import('../../src/ui/hackPicker');
    const p = new HackPicker(dom.body as unknown as HTMLElement, { onPick: () => {} });
    p.open({ title: 'Mesh Hack', facts: { categories: ['power', 'radar'], secondsPerHacker: 1, maxSeconds: 15, cashBasisPointsPerSecond: 150, hackers: 5, enemies: [2] }, nameOf: () => 'Kiln (Hard AI)', colorOf: () => '#e0382c', factionOf: () => 'u2050.FactionKiln', cooldown: 'Ready' });
    const el = p.root as unknown as FakeElement;
    expect(controls(el)).toBe(5); // the close cross, three categories (cash is added), Cancel
    expect(untipped(el)).toEqual([]);
  });

  it('the promotion panel: the rank button, the 2050 cards in every state and the close cross', async () => {
    const { PowerUi } = await import('../../src/ui/powerUi');
    const { CameoBook } = await import('@threat-command/client/ui/cameoBook');
    const { bookDocs } = await import('../../src/ui/theme2050/book');
    const ks = ['RelayDrop', 'Blind', 'Hardline', 'Recall'];
    const book = new CameoBook(bookDocs({ commands: ks.map((k) => ({ id: `u2050.Cmd_Promote${k}`, action: 'purchaseScience', object: null, upgrade: null, sciences: [`u2050.Science_${k}`] })), objects: [], upgrades: [] },
      { schema: 'gen.strings/0', language: 'en', strings: ks.map((k) => ({ key: `u2050.cmd_promote${k.toLowerCase()}.label`, value: k })) }, {}));
    const rival: Record<string, string> = { RelayDrop: 'Blind', Blind: 'RelayDrop', Hardline: 'Recall', Recall: 'Hardline' };
    const card = (slot: number, k: string, state: string, reason?: string) => ({ slot, command: `u2050.Cmd_Promote${k}`, action: 'purchaseScience', state, ...(reason === undefined ? {} : { reason }), object: null, upgrade: null, cost: null, timeSec: null, science: { id: `u2050.Science_${k}`, cost: 1, prerequisites: [], excludes: [`u2050.Science_${rival[k]}`] } });
    const ui = new PowerUi(dom.body as unknown as HTMLElement, { onShortcut: () => {}, onScience: () => {} });
    ui.setArt(book, { canvas: () => new FakeElement('canvas'), crop: () => null } as never);
    // taken, locked, and a level not reached: every phase a 2050 card shows in a game
    ui.setPromotion({ purchase: [{ rank: 2, commandSet: 'l1', buttons: [card(1, 'RelayDrop', 'restricted', 'alreadyOwned'), card(2, 'Blind', 'restricted', 'excluded')] }, { rank: 3, commandSet: 'l2', buttons: [card(1, 'Hardline', 'hidden', 'prerequisites'), card(2, 'Recall', 'hidden', 'prerequisites')] }], shortcuts: [], ranks: [{ level: 1, skillPointsNeeded: 0 }, { level: 2, skillPointsNeeded: 300 }, { level: 3, skillPointsNeeded: 900 }] } as never, { rank: 2, skillPoints: 400, sciencePurchasePoints: 0 });
    ui.togglePromotion(true);
    const el = ui.promoPanel as unknown as FakeElement;
    expect(controls(el)).toBe(5); // four cards and the close cross
    expect(untipped(el)).toEqual([]);
    expect(tipText(ui.promoButton as unknown as FakeElement)).not.toBe('');
  });

  it('the music bar and its playlist', async () => {
    const { MusicPanel } = await import('../../src/music/panel');
    const rows = [{ id: 'a', title: 'Track A', enabled: true, playing: true, canDisable: true, index: 0, credit: '', creditLong: '' }, { id: 'b', title: 'Track B', enabled: false, playing: false, canDisable: true, index: 1, credit: '', creditLong: '' }];
    const c = { poll: () => {}, active: () => true, rows: () => rows, shuffled: () => false, volume: () => 0.5, subscribe: () => () => {}, onChange: () => () => {}, skip: () => {}, shuffle: () => {}, reset: () => {}, play: () => true, move: () => {}, setEnabled: () => true, setVolume: () => {} };
    const panel = new MusicPanel(dom.body as unknown as HTMLElement, c as never);
    panel.frame(true);
    const root = panel.root as unknown as FakeElement;
    root.querySelector('[data-act="music-toggle"]')?.fire('click');
    panel.frame(true);
    expect(controls(root)).toBeGreaterThan(6);
    expect(untipped(root)).toEqual([]);
  });
});

/**
 * A command button's plate shows the command's description (the `.tip` string, or the theme's words for its action). The plate is the button's tooltip, and it is not a `title`,
 * so the walk above does not see it: every command of the ruleset, and each field order the shell adds, must resolve to a description here.
 */
describe('every command button of the 2050 ruleset says what it does', () => {
  it('each command has a description the plate shows (the shell\'s own command list: the rules plus the field orders)', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const { CameoBook } = await import('@threat-command/client/ui/cameoBook');
    const { fieldCommands } = await import('@threat-command/client/ui/fieldOrders');
    const { bookDocs } = await import('../../src/ui/theme2050/book');
    const { ICONS } = await import('../../src/ui/theme2050/icons');
    const repo = fileURLToPath(new URL('../../../..', import.meta.url));
    const rules = (kind: string): { entries: Record<string, unknown>[] } => JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/rules', `${kind}.json`), 'utf8')) as { entries: Record<string, unknown>[] };
    const strings = JSON.parse(readFileSync(join(repo, 'content/packs/u2050-rules/ui/strings/en.json'), 'utf8'));
    const objects = rules('objects').entries as { id: string; label?: string | null; components?: { type: string; config?: unknown }[] }[];
    const commands = [...rules('commands').entries, ...fieldCommands(objects)] as { id: string; action: string; object: string | null; upgrade: string | null }[];
    const book = new CameoBook(bookDocs({ commands, objects, upgrades: rules('upgrades').entries as { id: string; label?: string | null }[] }, strings, ICONS));
    const noWords = commands.filter((c) => (book.command(c.id).tooltip ?? '').trim() === '').map((c) => `${c.id} (${c.action})`);
    expect(commands.length).toBeGreaterThan(100);
    expect(noWords).toEqual([]);
  });
});

describe('the tooltip helpers', () => {
  it('setTip writes the words and the key, and tipOf reads them back (the held words while a tooltip shows)', () => {
    const b = document.createElement('button') as unknown as FakeElement;
    setTip(b as unknown as Element, 'Open the game menu', 'Esc or F10');
    expect(tipOf(b as unknown as Element)).toEqual({ text: 'Open the game menu', key: 'Esc or F10' });
    setTip(b as unknown as Element, 'Open the game menu', null);
    expect(b.getAttribute('data-key')).toBeNull();
    // while its tooltip shows the layer holds the title away from the browser: a new tip goes to the held words
    b.removeAttribute('title');
    b.setAttribute('data-tip-held', 'old');
    setTip(b as unknown as Element, 'new words', 'F1');
    expect(b.getAttribute('title')).toBeNull();
    expect(tipOf(b as unknown as Element)).toEqual({ text: 'new words', key: 'F1' });
    // no words, no tooltip
    expect(tipOf(document.createElement('button') as unknown as Element)).toBeNull();
  });
});

describe('the power tiles say what they fire and where they stand', () => {
  const tile = { label: { text: 'Satellite Scan' }, tooltip: 'Reveals an area for a short time', state: 'active', reason: null, enabled: true, readout: { percent: 100, ready: true, label: 'Ready' }, lit: false, pending: false, power: 'u2050.Power_Scan' } as const;
  it('ready, recharging, paused and refused', () => {
    expect(shortcutTip(tile as never)).toBe('Satellite Scan: Reveals an area for a short time\nReady: click to use it.');
    expect(shortcutTip({ ...tile, enabled: false, readout: { percent: 40, ready: false, label: '1:23' } } as never)).toBe('Satellite Scan: Reveals an area for a short time\nReady in 1:23.');
    expect(shortcutTip({ ...tile, enabled: false, readout: { percent: 40, ready: false, label: '--:--' } } as never)).toMatch(/\nPaused: /);
    expect(shortcutTip({ ...tile, state: 'restricted', reason: 'underpowered', enabled: false, readout: { percent: 0, ready: false, label: '0:30' } } as never)).toBe('Satellite Scan: Reveals an area for a short time\nNeeds power.');
    // a battle plan in force, or on its way
    expect(shortcutTip({ ...tile, lit: true } as never)).toMatch(/\nActive now\.$/);
    // no building can fire it (the sim says invalidTarget for a shortcut with no source): say that, not "Invalid target"
    expect(shortcutTip({ ...tile, state: 'restricted', reason: 'invalidTarget', enabled: false, readout: { percent: 0, ready: false, label: '' } } as never)).toBe('Satellite Scan: Reveals an area for a short time\nNone of your buildings can fire it yet.');
  });
});

describe('the group buttons say how to use them, with the keys in force', () => {
  it('an empty group says how to make it; a full one what a click does and how to change it', () => {
    expect(groupTip({ n: 3, template: null, count: 0 }, { set: 'Ctrl+3', add: 'Shift+3' })).toBe('Group 3 is empty. Select units and press Ctrl+3 to make it.');
    expect(groupTip({ n: 1, template: 'u2050.Warden', count: 4 }, { set: 'Ctrl+1', add: 'Shift+1' })).toBe('Select group 1: 4 units. Ctrl+1 replaces it with the selection, Shift+1 adds the selection to it.');
    expect(groupTip({ n: 2, template: 'u2050.Warden', count: 1 }, { set: null, add: null })).toBe('Select group 2: 1 unit.');
  });
});

describe('the mod app\'s shared controls carry their words', () => {
  it('a check box, a switch and an icon button', async () => {
    const { checkBox, iconBtn, toggle } = await import('../../src/mod/ui/dom');
    expect(tipText(checkBox(false, 'Select Airstrip', () => {}) as unknown as FakeElement)).toBe('Select Airstrip');
    expect(tipText(toggle(true, 'Highlight modified cells', () => {}) as unknown as FakeElement)).toBe('Highlight modified cells: on');
    expect(tipText(toggle(false, 'Live', () => {}, 'setting-live', 'Off: click to turn "Live" on') as unknown as FakeElement)).toBe('Off: click to turn "Live" on');
    expect(tipText(iconBtn('close', 'Close the inspect panel', () => {}) as unknown as FakeElement)).toBe('Close the inspect panel');
  });

  it('a confirm and a prompt dialog: both buttons, with their keys', async () => {
    const { confirmDialog, promptDialog } = await import('../../src/mod/ui/dialogs');
    void confirmDialog({ title: 'Reset all of 2050 to default?', body: 'x', confirm: 'Reset all' });
    const dlg = dom.body.children.at(-1) as FakeElement;
    expect(untipped(dlg)).toEqual([]);
    const ok = dlg.querySelector('[data-act="confirm-ok"]') as FakeElement;
    expect(tipText(ok)).toBe('Yes: Reset all of 2050 to default');
    void promptDialog({ title: 'New profile', label: 'Name', value: 'x', confirm: 'Create' });
    expect(untipped(dom.body.children.at(-1) as FakeElement)).toEqual([]);
  });
});
