// WP-D: the `ControlBar.wnd` bar as view data. The cells come from the existing `buildGrid` over the sim's buttons, exactly as the app's own hotkey dispatch reads them, so
// a disabled (restricted) button never answers its key (mutation D-3); the tones, clocks and borders follow EA's availability rules (ControlBarCommand.cpp:856-875).
import { describe, expect, it } from 'vitest';
import type { UiCameosV0, UiImagesV0, UiStringsV0 } from '@threat-command/packs';
import { CameoBook } from '../../../src/ui/cameoBook';
import { buildGrid, buildQueue } from '../../../src/ui/controlBarModel';
import type { ButtonInfo } from '../../../src/ui/controlBarModel';
import { borderColor, borderKindOf, commandGridView, expBarHeight, generalStarOn, hotkeyTarget, moneyText, powerBarView, powerTiles, queueBadge, queueView, rightHudOf } from '../../../src/ui/wnd/controlBarView';
import { schemeFor } from '../../../src/ui/wnd/scheme';
import { schemes } from '../../fixtures/lookD';

const book = new CameoBook({
  images: { schema: 'gen.ui-images/0', atlases: ['a'], images: [{ name: 'Plant', atlas: 'a', rect: [0, 0, 60, 48], rotated: false }, { name: 'Ranger', atlas: 'a', rect: [60, 0, 60, 48], rotated: false }] } satisfies UiImagesV0,
  cameos: {
    schema: 'gen.ui-cameos/0',
    cameos: [
      { kind: 'commands', id: 'c.Plant', buttonImage: 'Plant', selectPortrait: null, upgradeCameos: [], textLabel: 'L:Plant', descriptLabel: null },
      { kind: 'commands', id: 'c.Ranger', buttonImage: 'Ranger', selectPortrait: null, upgradeCameos: [], textLabel: 'L:Ranger', descriptLabel: null },
      { kind: 'commands', id: 'c.Sell', buttonImage: null, selectPortrait: null, upgradeCameos: [], textLabel: 'L:Sell', descriptLabel: null },
      { kind: 'objects', id: 'o.Ranger', buttonImage: 'Ranger', selectPortrait: null, upgradeCameos: [], textLabel: null, descriptLabel: null },
    ],
  } satisfies UiCameosV0,
  strings: { schema: 'gen.strings/0', language: 'English', strings: [{ key: 'l:plant', value: '&Power Plant' }, { key: 'l:ranger', value: 'T&rain Ranger' }, { key: 'l:sell', value: '&Sell' }] } satisfies UiStringsV0,
});

const btn = (over: Partial<ButtonInfo>): ButtonInfo => ({ slot: 1, command: 'c.Plant', action: 'dozerConstruct', state: 'active', object: 'o.Plant', upgrade: null, cost: 800, timeSec: 10, ...over });

describe('hotkeyTarget (D-3)', () => {
  it('a key clicks the enabled button with that underlined letter', () => {
    const views = commandGridView(buildGrid([btn({}), btn({ slot: 2, command: 'c.Ranger', action: 'unitBuild', object: 'o.Ranger' })], book));
    expect(hotkeyTarget(views, 'p')?.command).toBe('c.Plant');
    expect(hotkeyTarget(views, 'R')?.command).toBe('c.Ranger');
    expect(views[0]?.hotkey).toBe('p');
  });

  it('a restricted button does not answer its key, so the key falls through to the app (G, S, A ...)', () => {
    const views = commandGridView(buildGrid([btn({ state: 'restricted', reason: 'prerequisites' }), btn({ slot: 9, command: 'c.Sell', action: 'sell', object: null, cost: null })], book));
    expect(views[0]?.enabled).toBe(false);
    expect(hotkeyTarget(views, 'p')).toBeNull();
    expect(hotkeyTarget(views, 's')?.command).toBe('c.Sell');
  });
});

describe('commandGridView', () => {
  it('fourteen slots; an empty slot has no cell', () => {
    const views = commandGridView(buildGrid([btn({ slot: 3 })], book));
    expect(views).toHaveLength(14);
    expect(views[0]?.cell).toBeNull();
    expect(views[2]?.cell?.command).toBe('c.Plant');
  });

  it('restricted draws grey, cannot-afford dimmed (and still clickable: the sim answers with the reason), queued with the clock', () => {
    const views = commandGridView(buildGrid([
      btn({ slot: 1, state: 'restricted' }), btn({ slot: 2, state: 'cantAfford', reason: 'cannotAfford' }), btn({ slot: 3, state: 'queued', progress: 40, action: 'playerUpgrade', object: null, upgrade: 'u.X' }),
    ], book));
    expect(views.slice(0, 3).map((v) => v.tone)).toEqual(['grey', 'dim', 'color']);
    expect(views[1]?.enabled).toBe(true);
    expect(views[2]?.clock).toBe(40);
    expect(views[2]?.enabled).toBe(false);
  });

  it('a special power recharging on the grid draws the clock of the selected object\'s module, in colour; a ready one draws none', () => {
    const power = btn({ slot: 4, command: 'c.Napalm', action: 'specialPower', object: null, state: 'restricted', reason: 'notReady', power: { power: 'p.Napalm', options: [], radius: 100 } as never });
    const cells = buildGrid([power], book);
    const mods = [{ power: 'p.Napalm', source: 7, readyTick: 3000, paused: false, percent: 25 }, { power: 'p.Napalm', source: 8, readyTick: 1500, paused: false, percent: 60 }];
    const recharging = commandGridView(cells, { powers: mods, source: 7, tick: 100 });
    expect(recharging[3]?.clock).toBe(25);
    expect(recharging[3]?.enabled).toBe(false);
    expect(commandGridView(cells, { powers: mods, source: 99, tick: 100 })[3]?.clock).toBe(60);
    expect(commandGridView(cells, { powers: mods, source: 7, tick: 3000 })[3]?.clock).toBeNull();
    expect(commandGridView(cells)[3]?.clock).toBeNull();
    expect(commandGridView(buildGrid([btn({ slot: 4, action: 'sell', object: null })], book), { powers: mods, source: 7, tick: 100 })[3]?.clock).toBeNull();
  });

  it('a toggle in its mode is drawn pushed', () => {
    const views = commandGridView(buildGrid([btn({ action: 'switchWeapon', weaponSlot: 'secondary', lit: true })], book));
    expect(views[0]?.pushed).toBe(true);
  });
});

describe('borders', () => {
  it('by what the command does, in the scheme colour', () => {
    expect(['unitBuild', 'dozerConstruct', 'playerUpgrade', 'purchaseScience', 'sell', 'stop', 'specialPower', 'fireWeapon', 'cancelUpgrade'].map(borderKindOf))
      .toEqual(['build', 'build', 'upgrade', 'upgrade', 'system', 'system', 'action', 'action', 'none']);
    const s = schemeFor(schemes(), 'America');
    expect(borderColor(s, 'upgrade')).toEqual([208, 108, 0, 255]);
    expect(borderColor(s, 'none')).toBeNull();
  });
});

describe('queue and right HUD', () => {
  it('nine queue windows, the front one with the clock', () => {
    const cells = buildQueue({ producer: 5, entries: [{ id: 1, kind: 'unit', ref: 'o.Ranger', percent: 30, quantity: 2 }, { id: 2, kind: 'unit', ref: 'o.Ranger', percent: 0, quantity: 1 }], rally: null } as never, book, (r) => r);
    const q = queueView(cells);
    expect(q).toHaveLength(9);
    expect(q[0]).toMatchObject({ clock: 30, quantity: 2 });
    expect(q[1]?.clock).toBeNull();
    expect(q[2]?.cell).toBeNull();
  });
  it('a queue longer than nine: the last window carries the overflow as "+N", the others carry only their batch size', () => {
    const entries = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, kind: 'unit', ref: 'o.Ranger', percent: i === 0 ? 30 : 0, quantity: i === 8 ? 2 : 1 }));
    const q = queueView(buildQueue({ producer: 5, entries, rally: null, maxEntries: 15 } as never, book, (r) => r));
    expect(q).toHaveLength(9);
    expect(q.map((v) => v.overflow)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 3]);
    expect(q.map(queueBadge)).toEqual([null, null, null, null, null, null, null, null, '+3']);
    expect(q[8]?.cell?.entry).toBe(9);
  });
  it('nine entries or fewer have no overflow badge; a pair keeps its count', () => {
    const entries = Array.from({ length: 9 }, (_, i) => ({ id: i + 1, kind: 'unit', ref: 'o.Ranger', percent: 0, quantity: i === 8 ? 2 : 1 }));
    const q = queueView(buildQueue({ producer: 5, entries, rally: null, maxEntries: 9 } as never, book, (r) => r));
    expect(q.map((v) => v.overflow)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(queueBadge(q[8] as never)).toBe('2');
  });
  it('the queue replaces the portrait while anything is queued; nothing selected shows the logo', () => {
    expect(rightHudOf(0, 3)).toBe('logo');
    expect(rightHudOf(1, 0)).toBe('portrait');
    expect(rightHudOf(1, 2)).toBe('queue');
  });
});

describe('readouts', () => {
  it('money in the CSF format', () => {
    expect(moneyText(10000, '$ %d')).toBe('$ 10000');
    expect(moneyText(-5)).toBe('$ 0');
  });

  it('the power meter on EA log-7 scale: production 49 fills two of three intervals', () => {
    // width 300: 100 px per interval; log7(49) = 2 -> 200 px; consumption 7 -> 100 px, needle 10 wide centred: 95
    expect(powerBarView(300, 49, 7, 10)).toEqual({ fill: 200, color: 'green', needle: 95 });
    // within the yellow range (consumption > production - 5) and over production
    expect(powerBarView(300, 49, 46, 10).color).toBe('yellow');
    expect(powerBarView(300, 7, 49, 10)).toEqual({ fill: 100, color: 'red', needle: 195 });
    // production past 7^3 caps at the width; consumption 1 draws as 1.5 so the needle shows
    expect(powerBarView(300, 1000, 1, 10).fill).toBe(300);
    expect(powerBarView(300, 1000, 1, 10).needle).toBe(15);
    expect(powerBarView(300, 0, 0, 10)).toEqual({ fill: 0, color: 'yellow', needle: null });
  });

  it('the power meter\'s tiles stay in its slot: whole tiles to the fill, then one clipped at the meter\'s end (W3DPowerDraw)', () => {
    // fill 25 with 11 px tiles: two whole tiles, then EA's one more (whole while there is room)
    expect(powerTiles(25, 11, 500)).toEqual([{ x: 0, width: 11 }, { x: 11, width: 11 }, { x: 22, width: 11 }]);
    // fill 498 of 500: 45 whole tiles (495 px), the 46th cut to the 5 px left; the old loop drew it whole, to 506
    const near = powerTiles(498, 11, 500);
    expect(near).toHaveLength(46);
    expect(near[45]).toEqual({ x: 495, width: 5 });
    for (const fill of [1, 10, 11, 12, 250, 489, 490, 499, 500, 640]) {
      const end = Math.max(0, ...powerTiles(fill, 11, 500).map((t) => t.x + t.width));
      expect(end, `fill ${fill}`).toBeLessThanOrEqual(500);
    }
    expect(powerTiles(0, 11, 500)).toEqual([]);
  });

  it('the general bar grows with the fraction, nothing at 0', () => {
    expect(expBarHeight(87, 0.5)).toBe(43);
    expect(expBarHeight(87, 0)).toBe(0);
    expect(expBarHeight(87, 2)).toBe(87);
    expect(generalStarOn(1)).toBe(true);
    expect(generalStarOn(0)).toBe(false);
  });
});
