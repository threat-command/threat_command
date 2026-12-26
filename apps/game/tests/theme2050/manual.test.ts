// The Field Manual (2050 review step 6, H2): the Escape menu's way in, and the screen drawn over the shipped help book: its topic list, every page filled, the keys in force,
// Previous and Next, and the keys that close it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { onAction, onEscapeKey } from '../../src/ui/theme2050/escapeModel';
import { ManualScreen, factionOfTopic } from '../../src/ui/theme2050/screens/manual';
import { helpBook } from '../../src/help/helpBook';
import { HelpBook } from '@threat-command/client/ui/helpModel';
import { applyOverrides, defaultKeymap } from '@threat-command/client/input/keymap';
import { keymapLabels } from '@threat-command/client/ui/helpKeys';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';

describe('the Escape menu\'s Field Manual', () => {
  it('opens from the menu only, and Escape there goes back to the menu', () => {
    expect(onAction('menu', 'manual')).toEqual({ screen: 'manual', effect: 'none' });
    expect(onAction('closed', 'manual')).toEqual({ screen: 'closed', effect: 'none' });
    expect(onAction('options', 'manual')).toEqual({ screen: 'options', effect: 'none' });
    expect(onEscapeKey('manual', false)).toEqual({ screen: 'menu', effect: 'none' });
  });
});

describe('the Field Manual screen', () => {
  let dom: ReturnType<typeof installFakeDom>;
  const keys: ((e: unknown) => void)[] = [];
  const g = globalThis as unknown as { window?: unknown };
  let before: unknown;
  beforeEach(() => {
    dom = installFakeDom();
    before = g.window;
    keys.length = 0;
    g.window = {
      addEventListener: (t: string, fn: (e: unknown) => void) => { if (t === 'keydown') keys.push(fn); },
      removeEventListener: (t: string, fn: (e: unknown) => void) => { const i = keys.indexOf(fn); if (t === 'keydown' && i >= 0) keys.splice(i, 1); },
      matchMedia: () => ({ matches: false }),
    };
  });
  afterEach(() => { dom.restore(); g.window = before; });

  const press = (key: string, more: Partial<KeyboardEvent> = {}): void => {
    for (const fn of [...keys]) fn({ key, repeat: false, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault: () => undefined, stopImmediatePropagation: () => undefined, ...more });
  };
  const open = async (topic?: string): Promise<{ m: ManualScreen; el: FakeElement; closed: number[] }> => {
    const m = new ManualScreen();
    const closed: number[] = [];
    await m.open(helpBook(), { ...(topic === undefined ? {} : { topic }), onClose: () => closed.push(1) }, 'F1');
    return { m, el: m.el as unknown as FakeElement, closed };
  };
  const pageText = (el: FakeElement): string => (el.querySelector('.sh-man__pagebody') as FakeElement).textContent;

  it('opens on the topic list, numbered, with the faction pages under Factions', async () => {
    const { m, el } = await open();
    expect(m.isOpen).toBe(true);
    expect(el.dataset.view).toBe('list');
    const top = (el.querySelector('.sh-man__list') as FakeElement).children.map((li) => (li.querySelector('.sh-man__topic') as FakeElement).attrs.get('data-topic'));
    expect(top).toEqual(['basics', 'victory', 'controls', 'economy', 'power', 'hacking', 'modes', 'ranks', 'structures', 'factions', 'about']);
    const factions = (el.querySelector('.sh-man__sub') as FakeElement).all('sh-man__topic').map((b) => b.attrs.get('data-topic'));
    expect(factions).toEqual(['factions/argent', 'factions/kiln', 'factions/fray', 'factions/null-directive']);
    expect(el.all('sh-man__n').map((n) => n.textContent).slice(0, 3)).toEqual(['01', '02', '03']);
    // the first topic is on the page beside the list, and marked as the current one
    expect(m.topicId).toBe('basics');
    expect(el.querySelector('[data-topic="basics"]')?.attrs.get('aria-current')).toBe('page');
    expect((el.querySelector('.sh-man__hint') as FakeElement).textContent).toBe('In a game, F1 opens this manual and pauses the game.');
  });

  it('fills every page: no token is left as written', async () => {
    const { m, el } = await open();
    const book = await helpBook();
    expect(book.topics().length).toBeGreaterThanOrEqual(12);
    for (const t of book.topics()) {
      m.show(t.id);
      const text = pageText(el);
      expect(text, t.id).toContain(t.title);
      expect(text, t.id).not.toMatch(/\{\{|\}\}/);
      expect(text.length, t.id).toBeGreaterThan(200);
    }
  });

  it('draws a faction page with its lamp colour, an emblem, and each unit\'s facts beside its name', async () => {
    const { el } = await open('factions/kiln');
    expect(el.dataset.view).toBe('page');
    const page = el.querySelector('.sh-hpage') as FakeElement;
    expect(page.dataset.faction).toBe('kiln');
    expect(page.querySelector('.sh-hpage__kicker')?.textContent).toBe('Factions');
    // the emblem leads the title (an svg: the stand-in DOM keeps an svg's class as an attribute)
    expect((page.querySelector('.sh-hpage__title') as FakeElement).querySelector('svg')?.attrs.get('class')).toBe('sh-emblem sh-emblem--kiln');
    const levy = page.all('sh-hentry').find((e) => e.querySelector('.sh-hentry__name')?.textContent === 'Levy') as FakeElement;
    const facts = (levy.querySelector('.sh-facts--stack') as FakeElement).all('sh-facts__item').map((i) => [i.children[0]?.textContent, i.children[1]?.textContent]);
    expect(facts).toEqual([['Cost', '$180'], ['Kind', 'Infantry'], ['Built at', 'Drill Yard']]);
    // three or more titled sections: the page has an "On this page" row
    expect(page.all('sh-man__jumpto').length).toBeGreaterThanOrEqual(3);
  });

  it('draws the Argent generals and promotion ladders: each name and rank as a label over its rows, the numbers filled from the rules', async () => {
    const { el } = await open('factions/argent');
    const page = el.querySelector('.sh-hpage') as FakeElement;
    const labels = page.all('sh-prose__label').map((l) => l.textContent);
    expect(labels.slice(0, 4)).toEqual(['Standard', 'Skyward', 'Hardlight', 'Netrunner']);
    expect(labels.filter((l) => l === 'Rank 5: keep one of three').length).toBe(4);
    expect(labels.filter((l) => /^(Standard|Skyward|Hardlight|Netrunner) promotions$/.test(l)).length).toBe(4);
    const text = page.textContent;
    expect(text).toContain('Ground vehicles: price +10%');
    expect(text).toContain('Base defences, walls and Relay Pylons: price -20%');
    expect(text).toContain('Aircraft rearm speed +33%');
    expect(text).not.toContain('{{');
    expect(page.all('sh-prose__aside').map((a) => a.textContent)).toContain('Skyward only: available from the start.');
  });

  it('draws each unit\'s and building\'s picture beside it, and leaves an entry with no picture tidy', async () => {
    const { m, el } = await open('factions/argent');
    const settle = async (): Promise<void> => { for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 10)); };
    await settle();
    const argent = el.querySelector('.sh-hpage') as FakeElement;
    const entries = argent.all('sh-hentry');
    expect(entries.length).toBe(36); // the Canopy, Talon, Stratos and Rookery are listed with their own redone pictures (docs/skins/2050/argent/icon512); their models are still stand-ins
    const warden = entries.find((e) => e.querySelector('.sh-hentry__name')?.textContent === 'Warden') as FakeElement;
    // the name first, then the picture, then the facts; the name carries no token
    expect((warden.querySelector('.sh-hentry__side') as FakeElement).children.map((c) => c.className.split(' ')[0])).toEqual(['sh-hentry__name', 'sh-hentry__pic', 'sh-facts']);
    expect(warden.querySelector('.sh-hentry__pic')?.attrs.get('data-art')).toBe('u2050.Warden');
    expect(String((warden.querySelector('.sh-hentry__img') as unknown as { src?: string }).src ?? '')).toMatch(/argent\/icon512\/warden\.webp/);
    expect(entries.filter((e) => e.classList.contains('sh-hentry--pic') && e.querySelector('.sh-hentry__pic') !== null).length).toBe(36);
    m.show('factions/fray');
    await settle();
    const fray = (el.querySelector('.sh-hpage') as FakeElement).all('sh-hentry');
    expect([fray.length, fray.filter((e) => e.querySelector('.sh-hentry__pic') !== null).length]).toEqual([33, 33]);
    // every shipped entry has a picture since the Ghost got its render (2026-12-21), so an entry without one is a page of our own
    const text = '---\ntitle: Fray\norder: 1\ngroup: factions\n---\n## Vehicles\n\n### Ghost {{art:u2050.NoPicture}}\n\n**Kind:** Vehicle.\n\nA decoy.\n\n### Tick {{art:u2050.Tick}}\n\n**Kind:** Vehicle.\n\nA crawler.\n';
    const bare = new ManualScreen();
    await bare.open(Promise.resolve(new HelpBook([{ id: 'factions/fray', text }], { rules: () => ({}), keys: { label: () => undefined } })), { topic: 'factions/fray', onClose: () => undefined }, 'F1');
    await settle();
    const two = ((bare.el as unknown as FakeElement).querySelector('.sh-hpage') as FakeElement).all('sh-hentry');
    expect(two.map((e) => [e.querySelector('.sh-hentry__name')?.textContent, e.querySelector('.sh-hentry__pic') !== null, e.classList.contains('sh-hentry--pic')])).toEqual([['Ghost', false, false], ['Tick', true, true]]);
  });

  it('names the keys in force, as key caps', async () => {
    const km = applyOverrides(defaultKeymap('2050', true), { 'help.manual': ['j'], 'order.stop': ['k'] }).keymap;
    const m = new ManualScreen();
    await m.open(helpBook(keymapLabels(km)), { topic: 'controls', onClose: () => undefined }, 'J');
    const el = m.el as unknown as FakeElement;
    const row = (el.querySelector('.sh-hpage') as FakeElement).all('sh-keys').map((k) => k.parent?.textContent ?? '');
    expect(row.find((t) => t.includes('Field Manual'))).toMatch(/Field Manual.*: J\.$/);
    expect(row.find((t) => t.startsWith('Stop'))).toMatch(/: K\.?$/);
  });

  it('walks Previous and Next in reading order, into and out of the faction pages', async () => {
    const { m, el } = await open('factions');
    (el.querySelector('[data-act="manual-next"]') as FakeElement).fire('click');
    expect(m.topicId).toBe('factions/argent');
    (el.querySelector('[data-act="manual-prev"]') as FakeElement).fire('click');
    expect(m.topicId).toBe('factions');
    m.show('basics');
    expect(el.querySelector('[data-act="manual-prev"]')).toBeNull();
  });

  it('a link on a page opens its topic', async () => {
    const { m, el } = await open('basics');
    const link = (el.querySelector('.sh-hpage') as FakeElement).all('sh-hlink')[0] as FakeElement;
    const to = link.attrs.get('data-topic');
    link.fire('click');
    expect(m.topicId).toBe(to);
  });

  it('closes with Escape, with its own key, and with Close; dismiss closes without telling the opener', async () => {
    for (const how of ['Escape', 'F1', 'button'] as const) {
      const { m, el, closed } = await open();
      if (how === 'button') (el.querySelector('[data-act="manual-close"]') as FakeElement).fire('click'); else press(how);
      expect([how, m.isOpen, closed.length, el.hidden]).toEqual([how, false, 1, true]);
      expect(keys.length).toBe(0);
    }
    const { m, closed } = await open();
    press('F1', { repeat: true });
    expect(m.isOpen).toBe(true);
    expect(m.dismiss()).toBe(true);
    expect([m.isOpen, closed.length, m.dismiss()]).toEqual([false, 0, false]);
  });

  it('knows the faction a topic is the page of', () => {
    expect([factionOfTopic('factions/null-directive'), factionOfTopic('factions'), factionOfTopic('factions/zero'), factionOfTopic('basics')]).toEqual(['null-directive', null, null, null]);
  });
});
