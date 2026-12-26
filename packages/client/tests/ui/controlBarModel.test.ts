import { describe, expect, it } from 'vitest';
import type { UiCameosV0, UiImagesV0, UiStringsV0 } from '@threat-command/packs';
import type { QueueView } from '@threat-command/sim';
import { CameoBook } from '../../src/ui/cameoBook';
import { BAR_SLOTS, QUEUE_SLOTS, buildGrid, buildQueue, clickFor, scrapCostText, slotPosition } from '../../src/ui/controlBarModel';
import type { ButtonInfo } from '../../src/ui/controlBarModel';

const book = new CameoBook({
  images: {
    schema: 'gen.ui-images/0', atlases: ['a'],
    images: [{ name: 'Plant', atlas: 'a', rect: [0, 0, 60, 48], rotated: false }, { name: 'Ranger', atlas: 'a', rect: [60, 0, 60, 48], rotated: false }, { name: 'Radar', atlas: 'a', rect: [120, 0, 60, 48], rotated: false }],
  } satisfies UiImagesV0,
  cameos: {
    schema: 'gen.ui-cameos/0',
    cameos: [
      { kind: 'commands', id: 'c.Plant', buttonImage: 'Plant', selectPortrait: null, upgradeCameos: [], textLabel: 'L:Plant', descriptLabel: 'L:PlantTip' },
      { kind: 'commands', id: 'c.Train', buttonImage: null, selectPortrait: null, upgradeCameos: [], textLabel: 'L:Train', descriptLabel: null },
      { kind: 'objects', id: 'o.Ranger', buttonImage: 'Ranger', selectPortrait: null, upgradeCameos: [], textLabel: null, descriptLabel: null },
      { kind: 'upgrades', id: 'u.Radar', buttonImage: 'Radar', selectPortrait: null, upgradeCameos: [], textLabel: null, descriptLabel: null },
    ],
  } satisfies UiCameosV0,
  strings: { schema: 'gen.strings/0', language: 'English', strings: [{ key: 'l:plant', value: '&Power Plant' }, { key: 'l:planttip', value: 'Builds power' }, { key: 'l:train', value: 'Train &Ranger' }] } satisfies UiStringsV0,
});

const btn = (over: Partial<ButtonInfo>): ButtonInfo => ({ slot: 1, command: 'c.Plant', action: 'dozerConstruct', state: 'active', object: 'o.Plant', upgrade: null, cost: 800, timeSec: 10, ...over });

describe('slotPosition', () => {
  it('lays slots 1..14 out as 2 rows of 7, row 0 on top', () => {
    expect(slotPosition(1)).toEqual({ row: 0, col: 0 });
    expect(slotPosition(7)).toEqual({ row: 0, col: 6 });
    expect(slotPosition(8)).toEqual({ row: 1, col: 0 });
    expect(slotPosition(13)).toEqual({ row: 1, col: 5 });
    expect(slotPosition(14)).toEqual({ row: 1, col: 6 });
  });
  it('slots outside the bar have no position (a command set holds up to 18)', () => {
    expect(slotPosition(0)).toBeNull();
    expect(slotPosition(15)).toBeNull();
    expect(slotPosition(18)).toBeNull();
    expect(BAR_SLOTS).toBe(14);
  });
});

describe('clickFor', () => {
  it('maps the stock command actions the base-building bars use', () => {
    expect(clickFor({ action: 'unitBuild', object: 'o.Ranger', upgrade: null })).toEqual({ kind: 'train', template: 'o.Ranger' });
    expect(clickFor({ action: 'dozerConstruct', object: 'o.Plant', upgrade: null })).toEqual({ kind: 'construct', template: 'o.Plant' });
    expect(clickFor({ action: 'playerUpgrade', object: null, upgrade: 'u.X' })).toEqual({ kind: 'upgrade', upgrade: 'u.X' });
    expect(clickFor({ action: 'objectUpgrade', object: null, upgrade: 'u.Y' })).toEqual({ kind: 'upgrade', upgrade: 'u.Y' });
    for (const [action, kind] of [['sell', 'sell'], ['setRallyPoint', 'rally'], ['evacuate', 'evacuate'], ['exitContainer', 'exit'], ['toggleOvercharge', 'overcharge'], ['dozerConstructCancel', 'cancelBuild'], ['stop', 'stop'], ['guard', 'guard'], ['attackMove', 'attackMove']] as const) {
      expect(clickFor({ action, object: null, upgrade: null }).kind, action).toBe(kind);
    }
  });
  it('the three Guard buttons are guard clicks, each with its EA guard mode (they were dead buttons)', () => {
    expect(clickFor({ action: 'guard', object: null, upgrade: null })).toEqual({ kind: 'guard', mode: 'normal' });
    expect(clickFor({ action: 'guardWithoutPursuit', object: null, upgrade: null })).toEqual({ kind: 'guard', mode: 'withoutPursuit' });
    expect(clickFor({ action: 'guardFlyingUnitsOnly', object: null, upgrade: null })).toEqual({ kind: 'guard', mode: 'flyingUnitsOnly' });
  });
  it('the Hacker\'s Hack Internet is a click with no target, and the Combat Chinook\'s Combat Drop aims at a point or an object (both were dead clicks)', () => {
    expect(clickFor({ action: 'hackInternet', object: null, upgrade: null, options: ['okForMultiSelect'] })).toEqual({ kind: 'hackInternet' });
    expect(clickFor({ action: 'combatDrop', object: null, upgrade: null, options: ['needTargetEnemyObject', 'needTargetNeutralObject', 'needTargetAllyObject', 'needTargetPos', 'okForMultiSelect', 'contextModeCommand'] }))
      .toEqual({ kind: 'combatDrop', target: { kind: 'target', position: true, enemy: true, neutral: true, ally: true } });
  });
  it('an active Hack Internet or Combat Drop button is enabled on the bar', () => {
    const grid = buildGrid([btn({ slot: 1, command: 'c.Hack', action: 'hackInternet', object: null, options: ['okForMultiSelect'] }), btn({ slot: 2, command: 'c.Drop', action: 'combatDrop', object: null, options: ['needTargetPos'] })], book);
    expect(grid[0]?.enabled).toBe(true);
    expect(grid[1]?.enabled).toBe(true);
  });
  it('powers, sciences and everything else not ported in M5 do nothing; a build button with no target does nothing', () => {
    expect(clickFor({ action: 'specialPower', object: null, upgrade: null })).toEqual({ kind: 'none' });
    expect(clickFor({ action: 'purchaseScience', object: null, upgrade: null })).toEqual({ kind: 'none' });
    expect(clickFor({ action: 'unitBuild', object: null, upgrade: null })).toEqual({ kind: 'none' });
  });
});

describe('buildGrid', () => {
  it('puts each button in its slot, 14 cells long, and leaves the rest empty', () => {
    const grid = buildGrid([btn({ slot: 1 }), btn({ slot: 13, command: 'c.Sell', action: 'sell', object: null, cost: null, timeSec: null })], book);
    expect(grid).toHaveLength(14);
    expect(grid.map((c, i) => (c ? i + 1 : 0)).filter((n) => n > 0)).toEqual([1, 13]);
    expect(grid[12]).toMatchObject({ row: 1, col: 5, action: 'sell' });
  });

  it('a button carries its art, label with hotkey, tooltip, cost and time', () => {
    const cell = buildGrid([btn({})], book)[0]!;
    expect(cell.image).toEqual({ atlas: 'a', rect: [0, 0, 60, 48], rotated: false });
    expect(cell.label).toMatchObject({ text: 'Power Plant', hotkey: 'P' });
    expect([cell.tooltip, cell.cost, cell.timeSec]).toEqual(['Builds power', 800, 10]);
    expect(cell.click).toEqual({ kind: 'construct', template: 'o.Plant' });
    expect(cell.enabled).toBe(true);
  });

  it('a unit button with no ButtonImage of its own draws the unit`s cameo; an upgrade button the upgrade`s', () => {
    const train = buildGrid([btn({ slot: 2, command: 'c.Train', action: 'unitBuild', object: 'o.Ranger' })], book)[1]!;
    expect(train.image?.rect).toEqual([60, 0, 60, 48]);
    const up = buildGrid([btn({ slot: 3, command: 'c.Unknown', action: 'objectUpgrade', object: null, upgrade: 'u.Radar' })], book)[2]!;
    expect(up.image?.rect).toEqual([120, 0, 60, 48]);
  });

  it('a button the sim hides is not drawn; restricted and queued buttons are drawn but not clickable', () => {
    const grid = buildGrid([btn({ slot: 1, state: 'hidden' }), btn({ slot: 2, state: 'restricted', reason: 'prerequisites' }), btn({ slot: 3, state: 'queued', progress: 40, count: 2 }), btn({ slot: 4, state: 'cantAfford', reason: 'cannotAfford' })], book);
    expect(grid[0]).toBeNull();
    expect(grid[1]).toMatchObject({ state: 'restricted', enabled: false, reason: 'prerequisites' });
    expect(grid[2]).toMatchObject({ state: 'queued', enabled: false, progress: 40, count: 2 });
    expect(grid[3]).toMatchObject({ state: 'cantAfford', enabled: true });
  });

  it('a button whose action is not ported is drawn but never clickable, whatever the sim says', () => {
    const cell = buildGrid([btn({ action: 'specialPower', object: null })], book)[0]!;
    expect(cell.enabled).toBe(false);
  });

  it('a command the book knows nothing about still gets a label made from its id (a placeholder tile)', () => {
    const cell = buildGrid([btn({ command: 'zh.Command_ConstructAmericaSomething', object: 'o.Something' })], book)[0]!;
    expect(cell.image).toBeNull();
    expect(cell.label.text).toBe('America Something');
  });

  it('ignores buttons beyond slot 14', () => {
    expect(buildGrid([btn({ slot: 15 }), btn({ slot: 18 })], book).every((c) => c === null)).toBe(true);
  });
});

describe('buildQueue', () => {
  const entries = Array.from({ length: 11 }, (_, i) => ({ id: i + 1, kind: (i === 1 ? 'upgrade' : 'unit') as 'unit' | 'upgrade', ref: i === 1 ? 'u.Radar' : 'o.Ranger', percent: 50, quantity: 1, remaining: 1 }));
  const queue: QueueView = { producer: 9, entries, rally: null, maxEntries: 15 };
  const names = (ref: string): string => `name:${ref}`;

  it('lists every entry, however many (a game with a bigger build queue size), front first; only the front one has progress', () => {
    const cells = buildQueue(queue, book, names);
    expect(QUEUE_SLOTS).toBe(9);
    expect(cells).toHaveLength(11);
    expect(cells.map((c) => c.entry)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(cells.map((c) => c.percent)).toEqual([50, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(cells[0]!.front).toBe(true);
    expect(cells[1]!.front).toBe(false);
  });

  it('draws units with their unit cameo and upgrades with the upgrade`s, and names them through the caller', () => {
    const cells = buildQueue(queue, book, names);
    expect(cells[0]).toMatchObject({ kind: 'unit', label: 'name:o.Ranger' });
    expect(cells[0]!.image?.rect).toEqual([60, 0, 60, 48]);
    expect(cells[1]).toMatchObject({ kind: 'upgrade' });
    expect(cells[1]!.image?.rect).toEqual([120, 0, 60, 48]);
  });

  it('no queue, no cells; progress is clamped to 0..100', () => {
    expect(buildQueue(undefined, book, names)).toEqual([]);
    expect(buildQueue({ producer: 1, entries: [{ id: 1, kind: 'unit', ref: 'o.Ranger', percent: 140, quantity: 2, remaining: 2 }], rally: null, maxEntries: 9 }, book, names)[0]).toMatchObject({ percent: 100, quantity: 2 });
  });
});

describe('an occupied exit seat of a container', () => {
  it('draws the passenger it lets out (not the evacuate icon) and exits that passenger', () => {
    const seat = btn({ slot: 2, command: 'c.Plant', action: 'exitContainer', object: null, cost: null, timeSec: null, passenger: 77, passengerTemplate: 'o.Ranger' });
    const cell = buildGrid([seat], book)[1];
    expect(cell?.click).toEqual({ kind: 'exit', passenger: 77 });
    expect(cell?.image?.rect).toEqual([60, 0, 60, 48]); // the command's own image is 'Plant'
    expect(buildGrid([{ ...seat, passenger: undefined, passengerTemplate: undefined }], book)[1]?.image?.rect).toEqual([0, 0, 60, 48]);
  });
});

describe('scrapCostText (2050 Fray scrap price)', () => {
  it('a template with a scrapPrice reads "500 scrap" for the bar button and tooltip cost line', () => {
    expect(scrapCostText({ components: [{ type: 'ai.basic', config: {} }, { type: 'scrapPrice', config: { scrap: 500 } }] })).toEqual({ costText: '500 scrap' });
  });
  it('a money-priced template, or none, adds nothing', () => {
    expect(scrapCostText({ components: [{ type: 'ai.basic', config: {} }] })).toEqual({});
    expect(scrapCostText(undefined)).toEqual({});
  });
});
