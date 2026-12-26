// The 2050 skirmish setup's Start column (solar.io, 2026-12-07: "How do I assign the location for each faction? I can do my own, but I can't see how to do theirs?"): every open row has a
// Start picker (Random or a start of the map, drawn as the preview marks it), and taking a start another player has leaves them with none (blank). Built on the stand-in DOM and clicked through.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';
import type { ModeEntry } from '@threat-command/client/content/contentSet';
import { PLAYER_COLORS } from '@threat-command/client/ui/skirmishSetup';
import { SAFE_PLAYER_COLORS } from '@threat-command/client/ui/colorVision';
import { fillOpen, newSetup } from '../../src/ui/theme2050/setupModel';
import type { Setup2050 } from '../../src/ui/theme2050/setupModel';
import type { GenerateForm } from '../../src/editor/ui/generate';
import { contrast, inkOn } from '../../src/ui/theme2050/playerColors';

const MODES: ModeEntry[] = [{ key: 'defensive', label: 'Defensive', upgrade: 'u2050.Upgrade_ModeDefensive' }, { key: 'aggressive', label: 'Aggressive', upgrade: 'u2050.Upgrade_ModeAggressive' }];
const SIDES = ['argent', 'kiln', 'fray', 'null-directive'];

const g = globalThis as unknown as { window?: unknown; ResizeObserver?: unknown };
let dom: ReturnType<typeof installFakeDom>;
let hadWindow: unknown;
let hadObserver: unknown;
beforeEach(() => {
  dom = installFakeDom();
  hadWindow = g.window;
  hadObserver = g.ResizeObserver;
  // what the choice menu (pickMenu) asks of the window: its size, and somewhere to listen for a click outside or Escape
  g.window = { addEventListener: () => undefined, removeEventListener: () => undefined, innerWidth: 1920, innerHeight: 1080 };
  g.ResizeObserver = class { observe(): void {} disconnect(): void {} };
});
afterEach(() => { dom.restore(); g.window = hadWindow; g.ResizeObserver = hadObserver; });

const form = { seed: 5, players: 4, size: 'M', layout: 'auto', water: 'none', roads: 'some', resources: 'standard' } as unknown as GenerateForm;
const fourPlayers = (): Setup2050 => newSetup({ source: 'generate', form }, 4);

async function screenOf(setup: Setup2050): Promise<{ el: FakeElement; model: () => Setup2050 }> {
  const { SetupScreen } = await import('../../src/ui/theme2050/screens/setup');
  // the map is not the point: every map service refuses, and the screen still draws its players
  const maps = { generate: () => Promise.reject(new Error('no map in this test')), compile: () => Promise.reject(new Error('no map in this test')), paletteOf: () => { throw new Error('no palette'); }, coreSlugs: () => [], coreMeta: () => Promise.reject(new Error('none')), coreSource: () => Promise.reject(new Error('none')), mine: () => Promise.resolve([]), mineSource: () => Promise.resolve(null) };
  const s = new SetupScreen(maps as never, { keys: SIDES, label: (k) => k, identity: () => '', modes: MODES }, { back() {}, start() {}, openEditor() {}, remember() {} }, setup);
  s.show();
  return { el: s.el as unknown as FakeElement, model: () => s.model };
}
const startButtons = (el: FakeElement): FakeElement[] => el.querySelectorAll('button').filter((b) => /^slot-\d-start$/.test(b.attrs.get('data-act') ?? ''));
const startOf = (el: FakeElement, slot: number): FakeElement => el.querySelector(`[data-act="slot-${slot}-start"]`) as FakeElement;
/** Opens a row's Start menu (it goes on the page's body) and returns its items. */
function openStart(el: FakeElement, slot: number): FakeElement[] {
  dom.body.replaceChildren();
  startOf(el, slot).fire('click');
  const menu = dom.body.all('sh-pick')[0];
  if (menu === undefined) throw new Error('no Start menu opened');
  return menu.querySelectorAll('button');
}

describe('every player has a Start', () => {
  it('a Start column before Colour, and a Start picker on every open row, yours included; a closed row has none', async () => {
    const { el } = await screenOf(fourPlayers());
    expect((el.all('sh-slot--head')[0] as FakeElement).children.map((c) => c.textContent)).toEqual(['#', 'Player', '', 'Faction', 'Team', 'Mode', 'Start', 'Colour']);
    expect(startButtons(el).map((b) => b.attrs.get('data-act'))).toEqual(['slot-0-start', 'slot-1-start']);
    expect(startButtons(el).map((b) => b.attrs.get('aria-label'))).toEqual(['Your start: 1', 'Start of player 2: 2']);
    // each says what it does
    for (const b of startButtons(el)) expect(b.attrs.get('title')).toMatch(/leaves them with none/);
  });

  it('the menu offers a blank (None) and each start of the map, says who a start would leave with none, and shows each start as a plain number', async () => {
    const { el } = await screenOf(fillOpen(fourPlayers(), SIDES));
    const items = openStart(el, 1);
    expect(items.map((b) => b.attrs.get('data-act'))).toEqual(['start-random', 'start-1', 'start-2', 'start-3', 'start-4']);
    expect(items.map((b) => b.attrs.get('aria-checked'))).toEqual(['false', 'false', 'true', 'false', 'false']);
    const note = (act: string): string | undefined => items.find((b) => b.attrs.get('data-act') === act)?.all('ed-menu__reason')[0]?.textContent;
    expect(items[0]?.textContent).toContain('— None');
    expect([note('start-random'), note('start-1'), note('start-2'), note('start-3'), note('start-4')]).toEqual(['a free start at game start', 'you are left with none', undefined, 'player 3 is left with none', 'player 4 is left with none']);
    // plain numbers, no colour mark (solar.io, 2026-12-07: the colour sits next to it already)
    expect(items.flatMap((b) => b.all('sh-startmark'))).toHaveLength(0);
    expect(items.map((b) => b.attrs.get('title'))).toEqual(['No start for player 2 yet: if none is picked, a start nobody else has is drawn when the game starts', 'Player 2 takes start 1; you are left with no start', 'Player 2 takes start 2', 'Player 2 takes start 3; player 3 is left with no start', 'Player 2 takes start 4; player 4 is left with no start']);
  });

  it('picking a start for an AI sets it, and the player who had it is left blank; nobody else moves', async () => {
    const { el, model } = await screenOf(fillOpen(fourPlayers(), SIDES));
    expect(model().model.slots.map((s) => s.start)).toEqual([1, 2, 3, 4]);
    openStart(el, 1).find((b) => b.attrs.get('data-act') === 'start-3')?.fire('click');
    expect(model().model.slots.map((s) => s.start)).toEqual([1, 3, 'random', 4]);
    // the rows show it (the screen drew itself again)
    expect(startButtons(el).map((b) => b.attrs.get('aria-label'))).toEqual(['Your start: 1', 'Start of player 2: 3', 'Start of player 3: None', 'Start of player 4: 4']);
    expect(startOf(el, 2).textContent).toContain('—');
    // the blank player is placed on the start left free: nobody moves
    openStart(el, 2).find((b) => b.attrs.get('data-act') === 'start-2')?.fire('click');
    expect(model().model.slots.map((s) => s.start)).toEqual([1, 3, 2, 4]);
    expect(startOf(el, 1).textContent).toContain('3');
    expect(startOf(el, 1).all('sh-startmark')).toHaveLength(0);
    // an AI taking your start: you are left with none
    openStart(el, 3).find((b) => b.attrs.get('data-act') === 'start-1')?.fire('click');
    expect(model().model.slots.map((s) => s.start)).toEqual(['random', 3, 2, 1]);
    expect(startOf(el, 0).attrs.get('aria-label')).toBe('Your start: None');
  });

  it('None gives the start up: nobody moves, and the row shows a blank', async () => {
    const { el, model } = await screenOf(fillOpen(fourPlayers(), SIDES));
    openStart(el, 2).find((b) => b.attrs.get('data-act') === 'start-random')?.fire('click');
    expect(model().model.slots.map((s) => s.start)).toEqual([1, 2, 'random', 4]);
    expect(startOf(el, 2).attrs.get('aria-label')).toBe('Start of player 3: None');
    expect(startOf(el, 2).textContent).toContain('—');
  });

  it('your own row\'s picker moves you as a click on the map does', async () => {
    const { el, model } = await screenOf(fillOpen(fourPlayers(), SIDES));
    openStart(el, 0).find((b) => b.attrs.get('data-act') === 'start-4')?.fire('click');
    expect(model().model.slots.map((s) => s.start)).toEqual([4, 2, 3, 'random']);
  });
});

describe('a start mark\'s number reads on every player colour', () => {
  it('black or white, whichever is clearer: at least 4.5:1 on all sixteen colours of both palettes', () => {
    for (const c of [...PLAYER_COLORS, ...SAFE_PLAYER_COLORS]) expect(contrast(c.hex, inkOn(c.hex)), `${c.name} ${c.hex}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(inkOn('#ffc21f')).toBe('#000000'); // gold
    expect(inkOn('#8a45c8')).toBe('#ffffff'); // purple
  });
});
