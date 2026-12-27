// Ways to win in the 2050 shell (docs/plans/ways-to-win.md, Track B): the setup's Victory choice (Annihilation, Decapitation, Domination) as the setup model keeps it, remembers it and
// sends it, with Domination off on a map with no objectives; the setup screen's Victory row; Surrender on the Escape menu and its confirm step; the score screen's line for each way a
// match ends; and the domination countdown row of the HUD's timer list. The sim host's part and the countdown's clock are tests/waysToWin.test.ts.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { VICTORY_RULES } from '@threat-command/sim';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';
import { defaultForm } from '../../src/editor/ui/generate';
import type { MapPick, Setup2050 } from '../../src/ui/theme2050/setupModel';
import { VICTORY_CHOICES, decodeSetup, describeSetup, dominationBlock, encodeSetup, holdWords, newSetup, victoryChoiceOf, victoryModeOf, victoryRowOf, withCash, withMap, withVictory } from '../../src/ui/theme2050/setupModel';
import { formFrom } from '../../src/ui/theme2050/shell';
import { objectivesLabel } from '../../src/ui/theme2050/screens/setup';
import { SURRENDER_TIP, onAction, sidesAround, surrenderText } from '../../src/ui/theme2050/escapeModel';
import type { EscapeStep } from '../../src/ui/theme2050/escapeModel';
import { CAUSE_LINES, causeShown, headline } from '../../src/ui/theme2050/scoreModel';
import { tipOf } from '../../src/ui/tooltip';
import { PowerUi, dominationLabel } from '../../src/ui/powerUi';

const SIDES = ['argent', 'kiln', 'fray'];
beforeAll(() => {
  configureSides([
    ['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }],
    ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }],
    ['fray', { faction: 'u2050.FactionFray', label: 'Fray', family: 'fray' }],
  ]);
});
const gen = (seed: number, players: number): MapPick => ({ source: 'generate', form: { ...defaultForm(seed, 'u2050.temperate'), players } });

let dom: ReturnType<typeof installFakeDom>;
const g = globalThis as unknown as { ResizeObserver?: unknown };
let hadObserver: unknown;
beforeEach(() => { dom = installFakeDom(); hadObserver = g.ResizeObserver; g.ResizeObserver = class { observe(): void {} disconnect(): void {} }; });
afterEach(() => { dom.restore(); g.ResizeObserver = hadObserver; });
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const settle = async (): Promise<void> => { for (let i = 0; i < 8; i++) await tick(); };

describe('the Victory choice of the setup', () => {
  it('offers Annihilation, Decapitation and Domination, in that order, each with its words; a new setup is Annihilation and stores nothing new', () => {
    expect(VICTORY_CHOICES.map((c) => [c.value, c.label])).toEqual([['annihilation', 'Annihilation'], ['decapitation', 'Decapitation'], ['domination', 'Domination']]);
    expect(VICTORY_CHOICES.every((c) => c.title.length > 20 && c.hint.length > 10)).toBe(true);
    expect(VICTORY_CHOICES.find((c) => c.value === 'domination')?.title).toContain('3 minutes');
    const s = newSetup(gen(3, 2), 2);
    expect(victoryChoiceOf(s)).toBe('annihilation');
    expect('victory' in (JSON.parse(encodeSetup(s)) as Record<string, unknown>)).toBe(false);
  });

  it('is remembered with the setup and read back; Annihilation again drops the key', () => {
    for (const v of ['decapitation', 'domination'] as const) {
      const s = withVictory(newSetup(gen(3, 2), 2), v);
      expect((JSON.parse(encodeSetup(s)) as Record<string, unknown>)['victory']).toBe(v);
      expect(decodeSetup(encodeSetup(s), SIDES, formFrom)?.victory).toBe(v);
      expect('victory' in withVictory(s, 'annihilation')).toBe(false);
    }
  });

  it('an older remembered setup, or one with a value it does not know, reads as Annihilation', () => {
    const stored = JSON.parse(encodeSetup(newSetup(gen(3, 2), 2))) as Record<string, unknown>;
    const old = decodeSetup(JSON.stringify(stored), SIDES, formFrom) as Setup2050;
    expect([old.victory, victoryChoiceOf(old)]).toEqual([undefined, 'annihilation']);
    for (const bad of ['conquest', 3, null, true, 'annihilation']) {
      const back = decodeSetup(JSON.stringify({ ...stored, victory: bad }), SIDES, formFrom);
      expect(back).not.toBeNull();
      expect(back?.victory).toBeUndefined();
    }
    // a saved game's setup is plain JSON: a value from nowhere reads as Annihilation too
    expect(victoryChoiceOf({ victory: 'conquest' } as unknown as Setup2050)).toBe('annihilation');
  });

  it('survives the other edits: the money and another map', () => {
    const s = withVictory(newSetup(gen(3, 2), 2), 'decapitation');
    expect(withCash(s, 30000).victory).toBe('decapitation');
    expect(withMap(s, gen(4, 3), 3).victory).toBe('decapitation');
  });

  it('a Domination game starts as Domination on a map with objectives, and as Annihilation on one with none', () => {
    const dom2 = withVictory(newSetup(gen(3, 2), 2), 'domination');
    expect(victoryModeOf(dom2, 12)).toBe('domination');
    expect(victoryModeOf(dom2, 1)).toBe('domination');
    expect(victoryModeOf(dom2, 0)).toBe('annihilation');
    expect(victoryModeOf(withVictory(dom2, 'decapitation'), 0)).toBe('decapitation');
    expect(victoryModeOf(newSetup(gen(3, 2), 2), 0)).toBe('annihilation');
  });

  it('is said in the main menu\'s line for the last setup when it is not Annihilation', () => {
    const s = newSetup(gen(3, 2), 2);
    const line = (x: Setup2050): string => describeSetup(x, (k) => k, () => 'Ironvale');
    expect(line(s)).not.toContain('Annihilation');
    expect(line(withVictory(s, 'domination'))).toBe(`${line(s)} · Domination`);
    expect(line(withVictory(s, 'decapitation'))).toBe(`${line(s)} · Decapitation`);
  });

  it('says the hold in words, from the sim\'s rule', () => {
    expect(VICTORY_RULES.dominationHoldSeconds).toBe(180);
    expect([holdWords(180), holdWords(60), holdWords(150), holdWords(5)]).toEqual(['3 minutes', '1 minute', '2:30', '0:05']);
  });
});

describe('the Victory row on the held map', () => {
  it('with objectives: every choice open, the pick shown as it is, no reason beside it', () => {
    const s = withVictory(newSetup(gen(3, 2), 2), 'domination');
    expect(victoryRowOf(s, 8)).toEqual({ shown: 'domination', dominationOff: null, hint: 'Hold every objective for 3 minutes to win.', why: null });
    expect(victoryRowOf(newSetup(gen(3, 2), 2), 8).shown).toBe('annihilation');
  });

  it('with none: Domination off with the reason in its tooltip and beside the row; a remembered Domination shows as Annihilation, as it would start', () => {
    const plain = newSetup(gen(3, 2), 2);
    expect(victoryRowOf(plain, 0)).toEqual({ shown: 'annihilation', dominationOff: 'This map has no objectives to hold, so Domination cannot be played on it.', hint: 'Destroy every enemy base to win.', why: 'No objectives on this map, so Domination is off.' });
    const kept = victoryRowOf(withVictory(plain, 'domination'), 0);
    expect([kept.shown, kept.why]).toEqual(['annihilation', 'No objectives here, so this plays as Annihilation.']);
    expect(victoryRowOf(withVictory(plain, 'decapitation'), 0).shown).toBe('decapitation');
  });

  it('while the map is being made: Domination off until it is known to have objectives, nothing said beside the row', () => {
    expect(dominationBlock(null)).toBe('Domination waits for the map: it needs objectives to hold.');
    const row = victoryRowOf(withVictory(newSetup(gen(3, 2), 2), 'domination'), null);
    expect([row.shown, row.why]).toEqual(['domination', null]);
    expect(row.dominationOff).toBe(dominationBlock(null));
  });

  it('the map facts count the objectives', () => {
    expect([objectivesLabel(null), objectivesLabel(0), objectivesLabel(1), objectivesLabel(12)]).toEqual([null, 'No objectives', '1 objective', '12 objectives']);
  });
});

describe('the setup screen\'s Victory row', () => {
  async function open(initial: Setup2050): Promise<{ el: FakeElement; setup: () => Setup2050 }> {
    const { SetupScreen } = await import('../../src/ui/theme2050/screens/setup');
    const fail = (): Promise<never> => Promise.reject(new Error('no map in this test'));
    const maps = { generate: fail, compile: fail, paletteOf: () => { throw new Error('no palette'); }, coreSlugs: () => [], coreMeta: fail, coreSource: fail, mine: () => Promise.resolve([]), mineSource: () => Promise.resolve(null) };
    let now = initial;
    const s = new SetupScreen(maps as never, { keys: SIDES, label: (k) => k, identity: () => '', modes: [] }, { back() {}, start() {}, openEditor() {}, remember(x) { now = x; } }, initial);
    s.show();
    await settle();
    return { el: s.el as unknown as FakeElement, setup: () => now };
  }
  const choice = (el: FakeElement, v: string): FakeElement => el.querySelectorAll('button').find((b) => b.attrs.get('data-opt') === 'victory' && b.attrs.get('data-value') === v) as FakeElement;

  it('sits in the bar with a label and three choices, each with a tooltip; Annihilation is picked', async () => {
    const { el } = await open(newSetup(gen(3, 2), 2));
    const field = el.querySelector('[id="sh-victory"]') as FakeElement;
    expect(field).not.toBeNull();
    expect(field.textContent).toContain('Victory');
    for (const c of VICTORY_CHOICES) expect(choice(el, c.value)).toBeDefined();
    expect(tipOf(choice(el, 'annihilation') as unknown as Element)?.text).toBe(VICTORY_CHOICES[0]?.title);
    expect(tipOf(choice(el, 'decapitation') as unknown as Element)?.text).toBe(VICTORY_CHOICES[1]?.title);
    expect(choice(el, 'annihilation').attrs.get('aria-checked')).toBe('true');
  });

  it('a pick is remembered with the setup', async () => {
    const { el, setup } = await open(newSetup(gen(3, 2), 2));
    choice(el, 'decapitation').fire('click');
    expect(setup().victory).toBe('decapitation');
    expect(choice(el, 'decapitation').attrs.get('aria-checked')).toBe('true');
    choice(el, 'annihilation').fire('click');
    expect('victory' in setup()).toBe(false);
  });

  it('Domination is off, with its reason as the tooltip, while the map has no known objectives, and a click on it changes nothing', async () => {
    const { el, setup } = await open(newSetup(gen(3, 2), 2));
    const d = choice(el, 'domination') as unknown as HTMLButtonElement;
    expect(d.disabled).toBe(true);
    expect(tipOf(d as unknown as Element)?.text).toBe(dominationBlock(null));
    (d as unknown as FakeElement).fire('click');
    expect(setup().victory).toBeUndefined();
  });
});

describe('Surrender on the Escape menu', () => {
  it('goes menu, then its confirm step, then the surrender effect; Back from the confirm keeps the match', () => {
    expect(onAction('menu', 'surrender')).toEqual({ screen: 'confirmSurrender', effect: 'none' });
    expect(onAction('confirmSurrender', 'confirm')).toEqual({ screen: 'closed', effect: 'surrender' });
    expect(onAction('confirmSurrender', 'back')).toEqual({ screen: 'menu', effect: 'none' });
    expect(onAction('closed', 'surrender')).toEqual({ screen: 'closed', effect: 'none' });
  });

  it('the confirm says what follows: the match ends in a duel, the ally plays on in a team, the others in a free-for-all', () => {
    expect(surrenderText(0, 1)).toBe('Your units and buildings will be destroyed and the match ends: the enemy wins.');
    expect(surrenderText(1, 1)).toBe('Your units and buildings will be destroyed and you will be out of this match. Your ally plays on.');
    expect(surrenderText(2, 1)).toBe('Your units and buildings will be destroyed and you will be out of this match. Your allies play on.');
    expect(surrenderText(0, 2)).toBe('Your units and buildings will be destroyed and you will be out of this match. The others play on.');
  });

  it('counts the person\'s allies and the sides against them from the game\'s slots', () => {
    expect(sidesAround([{}, {}])).toEqual({ allies: 0, enemySides: 1 });
    expect(sidesAround([{ team: 1 }, { team: 1 }, { team: 2 }, { team: 2 }])).toEqual({ allies: 1, enemySides: 1 });
    expect(sidesAround([{}, {}, {}])).toEqual({ allies: 0, enemySides: 2 });
    expect(sidesAround([{ team: 0 }, { team: 2 }, { team: 2 }])).toEqual({ allies: 0, enemySides: 1 });
    expect(sidesAround([{ team: 1 }, { team: 0 }, { team: 0 }, { team: 1 }])).toEqual({ allies: 1, enemySides: 2 });
  });

  it('the item sits between Restart and Exit, hidden until the shell says the person can give up, and asks first with Back in focus', async () => {
    const { EscapeMenu } = await import('../../src/ui/theme2050/screens/escape');
    const steps: EscapeStep[] = [];
    const e = new EscapeMenu((s) => steps.push(s));
    e.act('open');
    const el = e.el as unknown as FakeElement;
    const acts = el.querySelectorAll('button').map((b) => b.attrs.get('data-act')).filter((a) => a?.startsWith('esc-') === true && a !== 'esc-confirm' && a !== 'esc-back');
    expect(acts.slice(acts.indexOf('esc-restart'), acts.indexOf('esc-exit') + 1)).toEqual(['esc-restart', 'esc-surrender', 'esc-exit']);
    const item = el.querySelector('[data-act="esc-surrender"]') as FakeElement;
    expect(item.hidden).toBe(true);
    expect(tipOf(item as unknown as Element)?.text).toBe(SURRENDER_TIP);
    e.setCanSurrender(true, { allies: 1, enemySides: 1 });
    expect(item.hidden).toBe(false);
    let focused: string | null = null;
    for (const b of el.querySelectorAll('button')) b.focus = () => { focused = b.attrs.get('data-act') ?? null; };
    item.fire('click');
    expect(e.screen).toBe('confirmSurrender');
    expect(el.querySelector('.sh-esc__ctitle')?.textContent).toBe('Surrender?');
    expect(el.querySelector('.sh-esc__ctext')?.textContent).toBe(surrenderText(1, 1));
    expect(el.querySelector('[data-act="esc-confirm"]')?.textContent).toContain('Surrender');
    expect(tipOf(el.querySelector('[data-act="esc-confirm"]') as unknown as Element)?.text).toBe('Give up the match now: your units and buildings are destroyed and you are out');
    expect(focused).toBe('esc-back');
    (el.querySelector('[data-act="esc-confirm"]') as FakeElement).fire('click');
    expect(steps.at(-1)).toEqual({ screen: 'closed', effect: 'surrender' });
    e.setCanSurrender(false);
    expect(item.hidden).toBe(true);
  });
});

describe('the score screen says how the match ended', () => {
  it('one line for each cause, won and lost, then the game time', () => {
    expect(headline('victory', 1800 * 9 + 360, 'surrender')).toEqual({ title: 'Victory', tone: 'victory', sub: 'The enemy surrendered · Game time 9:12' });
    expect(headline('defeat', 1800 * 9 + 360, 'surrender').sub).toBe('You surrendered · Game time 9:12');
    expect(headline('victory', 1800, 'annihilation').sub).toBe('Every enemy base is destroyed · Game time 1:00');
    expect(headline('defeat', 1800, 'annihilation').sub).toBe('Your last base building fell · Game time 1:00');
    expect(headline('victory', 1800, 'decapitation').sub).toBe('Every enemy headquarters is destroyed · Game time 1:00');
    expect(headline('defeat', 1800, 'decapitation').sub).toBe('Your headquarters was destroyed · Game time 1:00');
    expect(headline('victory', 1800 * 14, 'domination').sub).toBe('Your side held every objective for 3:00 · Game time 14:00');
    expect(headline('victory', 1800, 'mission').sub).toBe('Mission complete · Game time 1:00');
    expect(headline('defeat', 1800, 'mission').sub).toBe('Mission failed · Game time 1:00');
    expect(headline('defeat', 1800 * 14, 'domination').sub).toBe('The enemy held every objective for 3:00 · Game time 14:00');
    expect(Object.keys(CAUSE_LINES).sort()).toEqual(['annihilation', 'decapitation', 'domination', 'mission', 'surrender']);
  });

  it('with no cause, today\'s line: the game time alone', () => {
    expect(headline('victory', 1800)).toEqual({ title: 'Victory', tone: 'victory', sub: 'Game time 1:00' });
    expect(headline('defeat', 1800, undefined).sub).toBe('Game time 1:00');
  });

  it('a person out before the end keeps the words of their own fall; otherwise the game\'s', () => {
    expect(causeShown('defeat', 'annihilation', { cause: 'surrender' })).toBe('surrender');
    expect(causeShown('defeat', 'surrender', { cause: undefined })).toBeUndefined();
    expect(causeShown('defeat', 'decapitation', null)).toBe('decapitation');
    expect(causeShown('victory', 'domination', { cause: 'surrender' })).toBe('domination');
  });

  it('the screen draws the line', async () => {
    const { ScoreScreen } = await import('../../src/ui/theme2050/screens/score');
    const s = new ScoreScreen({ menu: () => {}, setup: () => {}, again: () => {}, watch: () => {}, replays: () => {} });
    s.show('defeat', 1800 * 3, [], null, 'surrender');
    expect((s.el as unknown as FakeElement).querySelector('.sh-score__sub')?.textContent).toBe('You surrendered · Game time 3:00');
    s.show('victory', 1800 * 3, [], null);
    expect((s.el as unknown as FakeElement).querySelector('.sh-score__sub')?.textContent).toBe('Game time 3:00');
  });
});

describe('the domination row of the timer list', () => {
  const make = (): PowerUi => new PowerUi(dom.body as never, { onShortcut: () => {}, onScience: () => {} });
  const list = (ui: PowerUi): FakeElement => ui.timerList as unknown as FakeElement;

  it('comes first, says whose hold it is with the time left, wears the friend\'s or the foe\'s tone, and fills its rule as the hold runs', () => {
    const ui = make();
    ui.setNoRush('2:00');
    ui.setDomination({ text: '2:41', ours: true, progress: 0.1 });
    expect(list(ui).hidden).toBe(false);
    const rows = list(ui).all('pw-timer');
    expect(rows.length).toBe(2);
    const row = rows[0] as FakeElement;
    expect([row.classList.contains('dom'), row.classList.contains('ours')]).toEqual([true, true]);
    expect(row.textContent).toBe('Your side holds every objective2:41');
    expect(row.getAttribute('role')).toBe('timer');
    expect(row.getAttribute('aria-label')).toBe('Your side holds every objective: 2:41 left');
    expect((row.all('pw-timer-hold')[0] as FakeElement).style['--hold']).toBe('0.1');
    ui.setDomination({ text: '0:12', ours: false, progress: 0.95 });
    const foe = list(ui).all('pw-timer')[0] as FakeElement;
    expect([foe.classList.contains('theirs'), foe.textContent]).toEqual([true, `${dominationLabel(false)}0:12`]);
  });

  it('goes when the hold does; with nothing else to show the list hides', () => {
    const ui = make();
    ui.setDomination({ text: '1:00', ours: true, progress: 0.5 });
    expect(list(ui).hidden).toBe(false);
    ui.setDomination(null);
    expect(list(ui).all('pw-timer')).toEqual([]);
    expect(list(ui).hidden).toBe(true);
  });

  it('before anyone holds everything it says how many the person holds, and a running hold takes the row', () => {
    const ui = make();
    ui.setObjectives({ held: 3, total: 8 });
    expect(list(ui).hidden).toBe(false);
    expect((list(ui).all('pw-timer')[0] as FakeElement).getAttribute('aria-label')).toBe('Objectives held: 3 of 8');
    ui.setDomination({ text: '2:41', ours: false, progress: 0.1 });
    expect(list(ui).all('pw-timer').length).toBe(1);
    expect((list(ui).all('pw-timer')[0] as FakeElement).textContent).toBe(`${dominationLabel(false)}2:41`);
    ui.setDomination(null);
    expect((list(ui).all('pw-timer')[0] as FakeElement).textContent).toContain('3 of 8');
    ui.reset();
    expect(list(ui).all('pw-timer')).toEqual([]);
  });

  it('a new game starts without it', () => {
    const ui = make();
    ui.setDomination({ text: '1:00', ours: true, progress: 0.5 });
    ui.reset();
    expect(ui.domination).toBeNull();
  });
});
