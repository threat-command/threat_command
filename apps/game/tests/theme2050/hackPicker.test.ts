// The hack picker (ui/hackPicker.ts) in its 2050 form: the panel as data (`hackPickerView`) and the drawn panel against the small stand-in document. Its behaviour is the pilot's:
// one click on an enemy's category is the whole order, Cancel and Escape close it without one, and every number comes from the sim's `HackFacts`.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HackFacts } from '@threat-command/client/ui/powerModel';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';
import { HackPicker, hackPickerView } from '../../src/ui/hackPicker';
import type { HackPickerOpen } from '../../src/ui/hackPicker';

const facts = (over: Partial<HackFacts> = {}): HackFacts => ({
  categories: ['power', 'supply', 'production', 'defences', 'radar'], secondsPerHacker: 1, maxSeconds: 15, cashBasisPointsPerSecond: 150, hackers: 5, enemies: [2, 5], ...over,
});
const NAMES: Record<number, string> = { 2: 'Kiln (Hard AI)', 5: 'Fray (Easy AI)' };
const COLORS: Record<number, string> = { 2: '#e0382c', 5: '#2f6de0' };
const FACTIONS: Record<number, string> = { 2: 'u2050.FactionKiln', 5: 'u2050.FactionFray' };
const opening = (over: Partial<HackPickerOpen> = {}): HackPickerOpen => ({
  title: 'Mesh Hack', facts: facts(), nameOf: (p) => NAMES[p] ?? `P${p}`, colorOf: (p) => COLORS[p], factionOf: (p) => FACTIONS[p], cooldown: 'Ready', ...over,
});

describe('the hack picker as data', () => {
  it('offers the sim\'s categories in its order and cash last, once, set apart', () => {
    const v = hackPickerView(opening());
    expect(v.columns.map((c) => c.id)).toEqual(['power', 'supply', 'production', 'defences', 'radar', 'cash']);
    expect(v.columns.map((c) => c.label)).toEqual(['Power', 'Supply', 'Production', 'Defences', 'Radar', 'Cash']);
    expect(v.columns.filter((c) => c.cash).map((c) => c.id)).toEqual(['cash']);
    // a host that lists cash itself still gets one cash column, at the end
    expect(hackPickerView(opening({ facts: facts({ categories: ['cash', 'radar'] }) })).columns.map((c) => c.id)).toEqual(['radar', 'cash']);
    // each category has its own symbol
    expect(new Set(v.columns.map((c) => c.glyph)).size).toBe(6);
  });

  it('shows the hack the hackers inside would launch now: its length (capped) and the cash share', () => {
    expect(hackPickerView(opening())).toMatchObject({ hackers: 5, seconds: 5, maxSeconds: 15, cashPercent: 7.5 });
    expect(hackPickerView(opening({ facts: facts({ hackers: 30 }) }))).toMatchObject({ hackers: 30, seconds: 15, cashPercent: 22.5 });
    expect(hackPickerView(opening()).columns[0]?.tip).toBe('Power: the hack shuts their power down for 5 s');
  });

  it('marks a ready hack ready and a recharging one with its time left', () => {
    expect(hackPickerView(opening()).status).toEqual({ text: 'Ready', ready: true });
    expect(hackPickerView(opening({ cooldown: '' })).status).toEqual({ text: 'Ready', ready: true });
    expect(hackPickerView(opening({ cooldown: '02:31' })).status).toEqual({ text: '02:31', ready: false });
  });

  it('lists every enemy still in the game with its name, colour and faction emblem', () => {
    expect(hackPickerView(opening()).rows).toEqual([
      { player: 2, name: 'Kiln (Hard AI)', color: '#e0382c', emblem: 'kiln' },
      { player: 5, name: 'Fray (Easy AI)', color: '#2f6de0', emblem: 'fray' },
    ]);
    const nd = hackPickerView(opening({ facts: facts({ enemies: [3] }), factionOf: () => 'u2050.FactionNullDirective' })).rows[0];
    expect(nd?.emblem).toBe('null-directive');
    // a general's faction or none at all draws no emblem
    expect(hackPickerView(opening({ factionOf: () => 'u2050.FactionOverwatch' })).rows.map((r) => r.emblem)).toEqual([null, null]);
    expect(hackPickerView(opening({ factionOf: undefined })).rows.map((r) => r.emblem)).toEqual([null, null]);
  });
});

describe('the hack picker on the page', () => {
  let dom: ReturnType<typeof installFakeDom>;
  const keys: ((e: unknown) => void)[] = [];
  const g = globalThis as unknown as { window?: unknown };
  let before: unknown;
  beforeEach(() => {
    dom = installFakeDom();
    before = g.window;
    keys.length = 0;
    g.window = { addEventListener: (t: string, fn: (e: unknown) => void) => { if (t === 'keydown') keys.push(fn); }, removeEventListener: (t: string, fn: (e: unknown) => void) => { const i = keys.indexOf(fn); if (t === 'keydown' && i >= 0) keys.splice(i, 1); } };
  });
  afterEach(() => { dom.restore(); g.window = before; });

  const make = (): { picker: HackPicker; root: FakeElement; picks: [number, string][] } => {
    const picks: [number, string][] = [];
    const picker = new HackPicker(dom.body as unknown as HTMLElement, { onPick: (p, c) => picks.push([p, c]) });
    return { picker, root: picker.root as unknown as FakeElement, picks };
  };

  it('draws one cell per enemy and category under the title, the status and the numbers', () => {
    const { picker, root } = make();
    expect(picker.isOpen).toBe(false);
    picker.open(opening({ cooldown: '01:10' }));
    expect(picker.isOpen).toBe(true);
    expect(root.all('hk-title')[0]?.textContent).toBe('Mesh Hack');
    expect(root.all('hk-status')[0]?.textContent).toBe('01:10');
    expect(root.all('hk-status')[0]?.dataset['tone']).toBe('warn');
    expect(root.all('hk-fact__v').map((e) => e.textContent)).toEqual(['5', '5 s of 15 s', '7.5% of their money']);
    expect(root.all('hk-col').map((e) => e.textContent)).toEqual(['Power', 'Supply', 'Production', 'Defences', 'Radar', 'Cash']);
    expect(root.all('hk-name').map((e) => e.textContent)).toEqual(['Kiln (Hard AI)', 'Fray (Easy AI)']);
    expect(root.all('hk-swatch').map((e) => e.style['background'])).toEqual(['#e0382c', '#2f6de0']);
    const cells = root.all('hk-cat');
    expect(cells).toHaveLength(12);
    expect(cells.map((b) => `${b.dataset['hackPlayer']}:${b.dataset['hackCategory']}`).slice(0, 7)).toEqual(['2:power', '2:supply', '2:production', '2:defences', '2:radar', '2:cash', '5:power']);
    expect(cells[5]?.attrs.get('aria-label')).toBe('Hack Kiln (Hard AI): Cash');
    expect(root.all('hk-cell--cash')).toHaveLength(2);
  });

  it('a click on a cell closes the panel and sends that enemy and category, once', () => {
    const { picker, root, picks } = make();
    picker.open(opening());
    const cell = root.all('hk-cat').find((b) => b.dataset['hackPlayer'] === '5' && b.dataset['hackCategory'] === 'radar');
    cell?.fire('click');
    expect(picks).toEqual([[5, 'radar']]);
    expect(picker.isOpen).toBe(false);
    expect(keys).toHaveLength(0);
  });

  it('Cancel, the close button and Escape close it without an order', () => {
    const { picker, root, picks } = make();
    picker.open(opening());
    root.all('hk-close')[0]?.fire('click');
    expect(picker.isOpen).toBe(false);
    picker.open(opening());
    root.all('hk-x')[0]?.fire('click');
    expect(picker.isOpen).toBe(false);
    picker.open(opening());
    expect(keys).toHaveLength(1);
    let stopped = false;
    keys[0]?.({ key: 'Escape', stopPropagation: () => { stopped = true; } });
    expect([picker.isOpen, stopped]).toEqual([false, true]);
    expect(picks).toEqual([]);
  });

  it('takes the faction of the person playing from the bar, as the toast does', async () => {
    const { Hud2050View } = await import('../../src/ui/theme2050/hud');
    const field = document.createElement('div') as unknown as FakeElement;
    const bar = document.createElement('footer') as unknown as FakeElement;
    bar.className = 'controlbar';
    field.append(bar);
    const picker = new HackPicker(field as unknown as HTMLElement, { onPick: () => {} });
    const hooks = { inGame: () => true, escape: () => false, openMenu: () => {}, blocksKeys: () => false, groups: () => [], recallGroup: () => {}, groupArt: () => null };
    const view = new Hud2050View(bar as never, field as never, () => false, hooks);
    view.setFaction('argent');
    expect(picker.root.dataset['faction']).toBe('argent');
    view.setFaction(null);
    expect(picker.root.dataset['faction']).toBeUndefined();
  });
});
