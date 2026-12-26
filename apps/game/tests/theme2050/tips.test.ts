// The first-time tip cards in a game and their Options switch (2050 review step 6, H3): the card an event draws, once per browser profile (a new layer over the same memory is a reload),
// waiting in line behind another card, the Field Manual link, off and Reset tips, and the setup's mode descriptions.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SimEvent } from '@threat-command/sim';
import { helpBook, modeNote } from '../../src/help/helpBook';
import { Tips } from '../../src/ui/theme2050/tips';
import type { TipsMemory } from '../../src/ui/theme2050/tips';
import { OptionsScreen } from '../../src/ui/theme2050/screens/options';
import type { OptionPorts } from '../../src/ui/theme2050/optionsPorts';
import { loadTipsOn, loadTipsSeen, saveTipsOn, saveTipsSeen } from '../../src/settings';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';

const ME = 1;
const brownout: SimEvent = { type: 'brownoutTierChanged', tick: 10, player: ME, tier: 1, previous: 0 };
const hack: SimEvent = { type: 'hackIncoming', tick: 20, target: ME, by: 2, category: 'power', durationTicks: 300 };
const rank: SimEvent = { type: 'rankChanged', tick: 30, player: ME, level: 2 };

/** What the browser keeps between loads: a layer made later over the same memory is the page after a reload. */
function memory(): TipsMemory & { seen: string[]; on: boolean } {
  const m = { seen: [] as string[], on: true, loadSeen: () => [...m.seen], saveSeen: (ids: readonly string[]) => { m.seen = [...ids]; }, loadOn: () => m.on, saveOn: (on: boolean) => { m.on = on; } };
  return m;
}

let dom: ReturnType<typeof installFakeDom>;
beforeAll(async () => { await helpBook(); }, 30000); // the shipped rules load as separate chunks
beforeEach(() => { dom = installFakeDom(); });
afterEach(() => dom.restore());

const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
const shown = (t: Tips): string[] => (t.el as unknown as FakeElement).all('sh-hcard').map((c) => c.dataset['tip'] ?? '');

function layer(mem: TipsMemory, opened: string[] = [], inGame = (): boolean => true): Tips {
  return new Tips({ memory: mem, book: () => helpBook(), openManual: (t) => opened.push(t), inGame });
}

describe('the tip card in a game', () => {
  it('shows a brown-out card once, with its words and a link to its topic, and never again after a reload', async () => {
    const mem = memory();
    const opened: string[] = [];
    const tips = layer(mem, opened);
    tips.onEvent(brownout, ME);
    await settle();
    expect(shown(tips)).toEqual(['brownout']);
    const card = (tips.el as unknown as FakeElement).querySelector('.sh-hcard') as FakeElement;
    expect(card.querySelector('.sh-hcard__title')?.textContent).toBe('Brown-out');
    expect(card.querySelector('.sh-hcard__kicker')?.textContent).toBe('Low power');
    expect(card.querySelector('.sh-hcard__text')?.textContent).toContain('more power than your plants make');
    // Got it takes it down; the same trigger again shows nothing
    (card.querySelector('[data-act="tip-dismiss"]') as FakeElement).fire('click');
    expect(shown(tips)).toEqual([]);
    tips.onEvent(brownout, ME);
    await settle();
    expect(shown(tips)).toEqual([]);
    // the page reloaded: a new layer over what the browser kept
    const reloaded = layer(mem);
    reloaded.onEvent(brownout, ME);
    await settle();
    expect(shown(reloaded)).toEqual([]);
    expect(mem.seen).toEqual(['brownout']);
  });

  it('opens the card\'s Field Manual topic and takes the card down', async () => {
    const opened: string[] = [];
    const tips = layer(memory(), opened);
    tips.onEvent(hack, ME);
    await settle();
    ((tips.el as unknown as FakeElement).querySelector('[data-act="tip-manual"]') as FakeElement).fire('click');
    expect(opened).toEqual(['hacking']);
    expect(shown(tips)).toEqual([]);
  });

  it('keeps a second card waiting until the first is dismissed', async () => {
    const tips = layer(memory());
    tips.onEvent(brownout, ME);
    tips.onEvent(rank, ME);
    await settle();
    expect(shown(tips)).toEqual(['brownout']);
    ((tips.el as unknown as FakeElement).querySelector('[data-act="tip-dismiss"]') as FakeElement).fire('click');
    await settle();
    expect(shown(tips)).toEqual(['rank']);
  });

  it('tells the app which card is up, and when it comes down (the dock ring follows the first one)', async () => {
    const up: (string | null)[] = [];
    const tips = new Tips({ memory: memory(), book: () => helpBook(), openManual: () => undefined, inGame: () => true, onCard: (id) => up.push(id) });
    tips.trigger('start');
    await settle();
    expect(up).toEqual(['start']);
    ((tips.el as unknown as FakeElement).querySelector('[data-act="tip-dismiss"]') as FakeElement).fire('click');
    expect(up).toEqual(['start', null]);
    tips.hide();
    expect(up).toEqual(['start', null, null]);
  });

  it('shows the first-game-start card only in a game, and counts it only when shown', async () => {
    const mem = memory();
    let up = false;
    const tips = layer(mem, [], () => up);
    tips.trigger('start');
    await settle();
    expect(shown(tips)).toEqual([]);
    expect(mem.seen).toEqual([]); // not in a game: not counted
    up = true;
    tips.trigger('start');
    await settle();
    expect(shown(tips)).toEqual(['start']);
    expect(mem.seen).toEqual(['start']);
  });

  it('shows nothing while tips are off, drops the card on screen, and Reset tips brings the cards back', async () => {
    const mem = memory();
    const tips = layer(mem);
    tips.onEvent(brownout, ME);
    await settle();
    tips.setEnabled(false);
    expect(shown(tips)).toEqual([]);
    expect(mem.on).toBe(false);
    tips.onEvent(hack, ME);
    await settle();
    expect(shown(tips)).toEqual([]);
    expect(mem.seen).toEqual(['brownout']); // the card that was not shown is not counted
    tips.setEnabled(true);
    tips.reset();
    expect(mem.seen).toEqual([]);
    tips.onEvent(brownout, ME);
    await settle();
    expect(shown(tips)).toEqual(['brownout']);
  });
});

describe('the Options screen\'s tips', () => {
  const uiScale = { get: () => 1, set: () => undefined };
  const tipsOf = (mem: ReturnType<typeof memory>): Tips => layer(mem);
  const switchOf = (o: OptionsScreen): FakeElement => (o.el as unknown as FakeElement).querySelector('[data-opt="tips"]') as FakeElement;
  const click = (o: OptionsScreen, act: string): void => ((o.el as unknown as FakeElement).querySelector(`[data-act="${act}"]`) as FakeElement).fire('click');

  it('has a Tips switch that applies on Accept, and Cancel leaves it', () => {
    const mem = memory();
    const tips = tipsOf(mem);
    const o = new OptionsScreen({} as OptionPorts, uiScale, tips);
    o.open(false, () => undefined);
    expect(switchOf(o).attrs.get('aria-checked')).toBe('true');
    switchOf(o).fire('click');
    expect(switchOf(o).attrs.get('aria-checked')).toBe('false');
    expect(tips.enabled()).toBe(true); // held until Accept
    click(o, 'options-cancel');
    expect(tips.enabled()).toBe(true);
    o.open(false, () => undefined);
    expect(switchOf(o).attrs.get('aria-checked')).toBe('true');
    switchOf(o).fire('click');
    click(o, 'options-accept');
    expect(tips.enabled()).toBe(false);
    expect(mem.on).toBe(false);
    o.open(false, () => undefined);
    expect(switchOf(o).attrs.get('aria-checked')).toBe('false');
  });

  it('Reset tips forgets the cards shown at once and says so', async () => {
    const mem = memory();
    const tips = tipsOf(mem);
    tips.onEvent(brownout, ME);
    await settle();
    const o = new OptionsScreen({} as OptionPorts, uiScale, tips);
    o.open(false, () => undefined);
    expect(((o.el as unknown as FakeElement).querySelector('.sh-options__tips-note') as FakeElement).textContent).toBe('1 of the tips have shown.');
    click(o, 'options-reset-tips');
    expect(mem.seen).toEqual([]);
    expect(((o.el as unknown as FakeElement).querySelector('.sh-options__tips-note') as FakeElement).textContent).toBe('Every tip will show again.');
  });

  it('has no Tips group where there are no tips (the shell passes none)', () => {
    const o = new OptionsScreen({} as OptionPorts, uiScale);
    expect(switchOf(o)).toBeNull();
  });
});

describe('what the browser keeps', () => {
  const store = new Map<string, string>();
  const g = globalThis as unknown as { localStorage?: unknown };
  let before: unknown;
  beforeEach(() => { before = g.localStorage; store.clear(); g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } }; });
  afterEach(() => { g.localStorage = before; });

  it('keeps the shown cards and the switch, on by default, and ignores a damaged value', () => {
    expect(loadTipsSeen()).toEqual([]);
    expect(loadTipsOn()).toBe(true);
    saveTipsSeen(['brownout', 'rank']);
    saveTipsOn(false);
    expect(loadTipsSeen()).toEqual(['brownout', 'rank']);
    expect(loadTipsOn()).toBe(false);
    store.set('gen.settings.tips.seen', '{not json');
    expect(loadTipsSeen()).toEqual([]);
    store.set('gen.settings.tips.seen', '[1,"a"]');
    expect(loadTipsSeen()).toEqual(['a']);
  });
});

describe('the setup\'s mode descriptions', () => {
  it('come from the help once it has loaded', async () => {
    await helpBook();
    expect(modeNote('defensive')).toContain('defences');
    expect(modeNote('aggressive')).toContain('battle');
    expect(modeNote('random')).toContain('picks');
    expect(modeNote('nope')).toBeUndefined();
  });
});
