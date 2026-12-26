// The power UI the App draws over the themed 2050 game: the general's rank button, its panel, the shortcut bar and the doctrine badge. It draws nothing until it is given a cameo book:
// the themed shell builds its own book and, before `setThemedArt`, never handed it over, so a 2050 game started through the shell had no rank button and no shortcut bar (solar.io, 2026-10-28).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CameoBook } from '@threat-command/client/ui/cameoBook';
import { promotionPointNotice } from '@threat-command/client/ui/promotionModel';
import type { PanelState } from '@threat-command/client/ui/promotionModel';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';
import { bookDocs } from '../../src/ui/theme2050/book';
import { PowerUi } from '../../src/ui/powerUi';
import { App } from '../../src/app';

let dom: ReturnType<typeof installFakeDom>;
beforeEach(() => { dom = installFakeDom(); });
afterEach(() => dom.restore());

const book = (): CameoBook => new CameoBook(bookDocs(
  {
    commands: [
      { id: 'u2050.Cmd_BuyVigil', action: 'purchaseScience', object: null, upgrade: null, sciences: ['u2050.Science_Vigil'] },
      { id: 'u2050.Cmd_ShortcutDoctrinesSiege', action: 'specialPowerFromShortcut', object: null, upgrade: null, specialPower: 'u2050.Power_Doctrines' },
      { id: 'u2050.Cmd_ShortcutDoctrinesFortify', action: 'specialPowerFromShortcut', object: null, upgrade: null, specialPower: 'u2050.Power_Doctrines' },
    ],
    objects: [], upgrades: [],
  },
  { schema: 'gen.strings/0', language: 'en', strings: [{ key: 'u2050.cmd_buyvigil.label', value: 'Vigil' }, { key: 'u2050.cmd_shortcutdoctrinessiege.label', value: 'Siege' }, { key: 'u2050.cmd_shortcutdoctrinesfortify.label', value: 'Fortify' }] },
  {},
));
const images = { canvas: () => new (dom.body.constructor as new (t: string) => FakeElement)('canvas'), crop: () => null };

const base = { object: null, upgrade: null, cost: null, timeSec: null };
const panel = (over: { siege?: object; fortify?: object } = {}): PanelState => ({
  purchase: [{ rank: 1, commandSet: 'set', buttons: [{ slot: 1, command: 'u2050.Cmd_BuyVigil', action: 'purchaseScience', state: 'active', ...base, science: { id: 'u2050.Science_Vigil', cost: 1, prerequisites: [] } }] }],
  shortcuts: [
    { slot: 1, command: 'u2050.Cmd_ShortcutDoctrinesSiege', action: 'specialPowerFromShortcut', state: 'active', ...base, options: ['optionOne'], power: { power: 'u2050.Power_Doctrines', options: ['optionOne'], radius: 0 }, ...over.siege },
    { slot: 2, command: 'u2050.Cmd_ShortcutDoctrinesFortify', action: 'specialPowerFromShortcut', state: 'active', ...base, options: ['optionTwo'], power: { power: 'u2050.Power_Doctrines', options: ['optionTwo'], radius: 0 }, ...over.fortify },
  ],
  ranks: [{ level: 1, skillPointsNeeded: 0 }, { level: 2, skillPointsNeeded: 200 }],
} as PanelState);
const facts = { rank: 1, skillPoints: 0, sciencePurchasePoints: 1 };
const make = (): PowerUi => new PowerUi(dom.body as never, { onShortcut: () => {}, onScience: () => {} });

describe('the rank button and the shortcut bar', () => {
  it('stay hidden with no cameo book (the themed game\'s start before the fix)', () => {
    const ui = make();
    ui.setShortcuts(panel(), [], 0);
    ui.setPromotion(panel(), facts);
    expect(ui.promoButton.hidden).toBe(true);
    expect(ui.shortcuts).toEqual([]);
  });

  it('show once the book is given: the button names the rank and the points, wears the accent class, and its panel lists Vigil', () => {
    const ui = make();
    ui.setArt(book(), images as never);
    ui.setShortcuts(panel(), [], 0);
    ui.setPromotion(panel(), facts);
    expect(ui.promoButton.hidden).toBe(false);
    expect(ui.promoButton.textContent).toContain('Rank 1');
    expect(ui.promoButton.textContent).toContain('★ 1');
    expect(ui.promoButton.classList.contains('points')).toBe(true);
    expect((ui.promoPanel as unknown as FakeElement).all('pw-sci-name').map((e) => e.textContent)).toEqual(['Vigil']);
    expect(ui.shortcuts.map((c) => c.label.text)).toEqual(['Siege', 'Fortify']);
  });

  it('a shortcut button carries the power\'s name and its readout as separate tags, and a science tile its full name in the tooltip', () => {
    const ui = make();
    ui.setArt(book(), images as never);
    ui.setShortcuts(panel(), [], 0);
    ui.setPromotion(panel(), facts);
    const cells = (ui.shortcutBar as unknown as FakeElement).children;
    expect(cells.map((c) => c.all('pw-sc-name').map((e) => e.textContent))).toEqual([['Siege'], ['Fortify']]);
    expect(cells.every((c) => c.all('pw-sc-status').length === 1 && c.all('pw-sc-status')[0]!.textContent !== 'Siege')).toBe(true);
    expect(cells[0]!.title).toContain('Siege');
  });

  it('with no points the button stays but drops the accent', () => {
    const ui = make();
    ui.setArt(book(), images as never);
    ui.setPromotion(panel(), { ...facts, sciencePurchasePoints: 0 });
    expect(ui.promoButton.hidden).toBe(false);
    expect(ui.promoButton.classList.contains('points')).toBe(false);
  });
});

describe('the doctrine buttons', () => {
  it('the active plan\'s cell is lit and the chosen one pending (the sim\'s answer, drawn)', () => {
    const ui = make();
    ui.setArt(book(), images as never);
    ui.setShortcuts(panel({ siege: { lit: true }, fortify: { pending: true } }), [], 0);
    const cells = (ui.shortcutBar as unknown as FakeElement).children.map((c) => c.className);
    expect(cells[0]).toContain(' lit');
    expect(cells[0]).not.toContain('pending');
    expect(cells[1]).toContain('pending');
    expect(cells[1]).not.toContain(' lit');
    // and it is redrawn when the state moves although nothing else changed
    ui.setShortcuts(panel({ siege: { lit: true }, fortify: { lit: true } }), [], 0);
    expect((ui.shortcutBar as unknown as FakeElement).children.map((c) => c.className)[1]).toContain(' lit');
  });
});

describe('the 2050 card panel (FI-7 P)', () => {
  const ids = ['RelayDrop', 'Blind', 'Hardline', 'Recall'];
  const words: Record<string, [string, string]> = {
    RelayDrop: ['Relay Drop', 'A Relay Pylon and two Kites land anywhere'], Blind: ['Blind', 'Enemy vision and weapon range are cut in an area for 10 seconds'],
    Hardline: ['Hardline', 'A temporary hard-light wall along a drawn line'], Recall: ['Recall', 'Up to 6 selected units return to the Command Hub'],
  };
  const cardBook = (): CameoBook => new CameoBook(bookDocs(
    { commands: ids.map((k) => ({ id: `u2050.Cmd_Promote${k}`, action: 'purchaseScience', object: null, upgrade: null, sciences: [`u2050.Science_${k}`] })), objects: [], upgrades: [] },
    { schema: 'gen.strings/0', language: 'en', strings: ids.flatMap((k) => [{ key: `u2050.cmd_promote${k.toLowerCase()}.label`, value: words[k]![0] }, { key: `u2050.cmd_promote${k.toLowerCase()}.tip`, value: words[k]![1] }]) },
    {},
  ));
  const rival: Record<string, string> = { RelayDrop: 'Blind', Blind: 'RelayDrop', Hardline: 'Recall', Recall: 'Hardline' };
  const card = (slot: number, k: string, state: string, reason?: string) => ({
    slot, command: `u2050.Cmd_Promote${k}`, action: 'purchaseScience', state, ...(reason === undefined ? {} : { reason }), ...base,
    science: { id: `u2050.Science_${k}`, cost: 1, prerequisites: [], excludes: [`u2050.Science_${rival[k]}`] },
  });
  const cards = (l1: object[], l2: object[]): PanelState => ({
    purchase: [{ rank: 2, commandSet: 'l1', buttons: l1 }, { rank: 3, commandSet: 'l2', buttons: l2 }], shortcuts: [],
    ranks: [{ level: 1, skillPointsNeeded: 0 }, { level: 2, skillPointsNeeded: 300 }, { level: 3, skillPointsNeeded: 900 }],
  } as PanelState);
  const closed = [card(1, 'Hardline', 'hidden', 'prerequisites'), card(2, 'Recall', 'hidden', 'prerequisites')];
  const open = (ui: PowerUi, p: PanelState, f: typeof facts): FakeElement => { ui.setArt(cardBook(), images as never); ui.setPromotion(p, f); ui.togglePromotion(true); return ui.promoPanel as unknown as FakeElement; };
  const text = (e: FakeElement, cls: string): string[] => e.all(cls).map((x) => x.textContent);

  it('card A taken: it shows Taken, and card B is locked with the reason "You took Relay Drop", in the sim\'s phases', () => {
    const p = open(make(), cards([card(1, 'RelayDrop', 'restricted', 'alreadyOwned'), card(2, 'Blind', 'restricted', 'excluded')], closed), { rank: 2, skillPoints: 400, sciencePurchasePoints: 0 });
    expect(p.className).toContain('pw-promo--cards');
    const [a, b] = p.all('pw-card');
    expect([a!.dataset['phase'], b!.dataset['phase']]).toEqual(['owned', 'excluded']);
    expect(text(a!, 'pw-card-tag')).toEqual(['Taken']);
    expect(text(b!, 'pw-card-tag')).toEqual(['Locked']);
    expect(text(b!, 'pw-card-why')).toEqual(['You took Relay Drop']);
    // every card's tooltip: the power and what it does, its level, rank and price, then why it stands as it does
    expect(a!.title).toBe('Relay Drop: A Relay Pylon and two Kites land anywhere.\nLevel 1 card: opens at Rank 2 (300 skill points), costs 1 point.\nTaken: it is yours for the rest of the game.');
    expect(b!.title).toBe('Blind: Enemy vision and weapon range are cut in an area for 10 seconds.\nLevel 1 card: opens at Rank 2 (300 skill points), costs 1 point.\nLocked: you chose its rival, Relay Drop. Each level gives one card.');
    expect(p.all('pw-card')[2]!.title).toBe('Hardline: A temporary hard-light wall along a drawn line.\nLevel 2 card: opens at Rank 3 (900 skill points), costs 1 point.\nLocked until you reach Rank 3.');
    // the level's own line: the taken level says nothing more, the one not reached names its rank and skill points
    expect(text(p, 'pw-lvl-name')).toEqual(['Level 1', 'Level 2']);
    expect(text(p, 'pw-lvl-note')).toEqual(['Opens at Rank 3 (900 skill points)']);
    expect(text(p, 'pw-or').length).toBe(2);
  });

  it('a point to spend: the head says so, both cards offer themselves, and each card\'s tooltip says what it does and that its rival is then locked', () => {
    let bought: string | null = null;
    const ui = new PowerUi(dom.body as never, { onShortcut: () => {}, onScience: (c) => { bought = c.science; } });
    const p = open(ui, cards([card(1, 'RelayDrop', 'active'), card(2, 'Blind', 'active')], closed), { rank: 2, skillPoints: 300, sciencePurchasePoints: 1 });
    expect(text(p, 'pw-pc-points')).toEqual(['1 point to spend']);
    expect(text(p, 'pw-pc-title')).toEqual(['Rank 2']);
    expect(text(p, 'pw-lvl-note')).toEqual(['Choose one', 'Opens at Rank 3 (900 skill points)']);
    expect(text(p, 'pw-card-why').slice(0, 2)).toEqual(['Take it · 1 point', 'Take it · 1 point']);
    const relay = p.all('pw-card')[0]!;
    expect(relay.title).toBe('Relay Drop: A Relay Pylon and two Kites land anywhere.\nLevel 1 card: opens at Rank 2 (300 skill points), costs 1 point.\nClick to take it. Blind is then locked for the rest of the game.');
    relay.fire('click');
    expect(bought).toBe('u2050.Science_RelayDrop');
    // a level not reached: no status line on its cards, a click buys nothing
    bought = null;
    p.all('pw-card')[2]!.fire('click');
    expect(bought).toBeNull();
    expect(p.all('pw-card')[2]!.all('pw-card-state')).toEqual([]);
  });

  it('the close cross shuts the panel, and the Zero Hour panel keeps its rank grid', () => {
    const ui = make();
    const p = open(ui, cards([card(1, 'RelayDrop', 'active'), card(2, 'Blind', 'active')], closed), { rank: 2, skillPoints: 300, sciencePurchasePoints: 1 });
    p.all('pw-pc-x')[0]!.fire('click');
    expect(ui.promotionOpen).toBe(false);
    const zh = make();
    zh.setArt(book(), images as never);
    zh.setPromotion(panel(), facts);
    expect((zh.promoPanel as unknown as FakeElement).className).not.toContain('pw-promo--cards');
    expect((zh.promoPanel as unknown as FakeElement).all('pw-card')).toEqual([]);
  });
});

describe('promotionPointNotice', () => {
  it('says which button opens the panel when a point arrives, once, and not for a count that did not rise', () => {
    const b = book();
    expect(promotionPointNotice(b, 1, null, 1)).toBe('Promotion available — click Rank 1');
    expect(promotionPointNotice(b, 3, 1, 2)).toBe('Promotion available — click Rank 3');
    expect(promotionPointNotice(b, 1, 1, 1)).toBeNull();
    expect(promotionPointNotice(b, 1, 2, 1)).toBeNull();
    expect(promotionPointNotice(b, 1, null, 0)).toBeNull();
  });
});

describe('the shell\'s start of a game', () => {
  it('hands its cameo book, its pictures and the ruleset\'s doctrine numbers to the App\'s power UI (dressBar -> setThemedArt)', async () => {
    const { Shell2050 } = await import('../../src/ui/theme2050/shell');
    const given: unknown[][] = [];
    const bar = { setArt: () => {}, radarCanvasEl: { width: 0, height: 0 } } as Record<string, unknown>;
    const b = book();
    const numbers = { rangePercent: 125 };
    const shell = Object.assign(Object.create(Shell2050.prototype) as object, {
      app: { controlBar: bar, setThemedArt: (...a: unknown[]) => given.push(a) },
      book: b, images, doctrines: numbers, strings: new Map(), labels: new Map(), commandTarget: new Map(), view: null,
    });
    (shell as unknown as { dressBar(slots: []): void }).dressBar([]);
    expect(given).toEqual([[b, images, numbers]]);
  });
});

describe('the rank button at the end of a match', () => {
  type Fn = (this: unknown, ...args: unknown[]) => void;
  const proto = App.prototype as unknown as { refreshPower: Fn; onGameOver: Fn };

  it('goes with the match, stays gone through the next facts from the sim, and takes its open panel with it', () => {
    const ui = make();
    ui.setArt(book(), images as never);
    const quiet = () => {};
    const app = Object.assign(Object.create(App.prototype) as object, {
      client: { ui: { panel: panel(), domination: null }, store: { tick: 30, players: Array.from({ length: 4 }, () => ({ powers: [], sciences: [], publicTimers: [], ...facts })) } },
      skirmishLive: true, skirmishPlayers: [], noRushTicks: null, noRushSeen: false, lastOutcome: null, endShown: false, overShown: false, ownDefeat: null,
      book: null, altSkins: null, planBadge: null, holdSeen: null, powerUi: ui, relation: () => 'enemies', hud: { say: quiet }, endScreen: { show: quiet },
    });
    proto.refreshPower.call(app);
    ui.togglePromotion(true);
    expect([ui.promoButton.hidden, ui.promoPanel.hidden]).toEqual([false, false]);
    proto.onGameOver.call(app, { tick: 30, winners: [2], over: true, stats: [], cause: 'mission' });
    expect([ui.promoButton.hidden, ui.promoPanel.hidden]).toEqual([true, true]);
    proto.refreshPower.call(app);
    expect([ui.promoButton.hidden, ui.promoPanel.hidden]).toEqual([true, true]);
  });

  it('comes back for the next match with the same facts', () => {
    const ui = make();
    ui.setArt(book(), images as never);
    ui.setPromotion(panel(), facts);
    ui.hidePromotion();
    ui.setPromotion(panel(), facts);
    expect(ui.promoButton.hidden).toBe(false);
  });
});
