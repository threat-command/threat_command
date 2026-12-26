// The 2050 default groups (solar.io, 12/22: "default groups that the user can select by number ... that are within view"): 1 builders, 2 military, 3 aircraft, 4 infantry, 5 vehicles,
// 6 gatherers. "For builders please set it so that 1 selects one builder and 1+1 selects all builders." Real key events go through the shipped 2050 keymap to the App's own methods on a stand-in host, as in armyKey.test.ts; the camera is the identity matrix, so an
// object's x and y are its place on the screen from -1 to 1, and the command bar covers the foot of it.
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ControlGroups } from '@threat-command/client/input/groups';
import { defaultKeymap } from '@threat-command/client/input/keymap';
import type { Keymap } from '@threat-command/client/input/keymap';
import { App } from '../src/app';
import { defaultKindsOf } from '../src/input/defaultGroups';
import { dispatchKey } from '../src/input/keys';
import type { KeyHost } from '../src/input/keys';
import { isArmy } from '../src/input/selection';
import { groupsOf, groupTip, Hud2050View } from '../src/ui/theme2050/hud';
import { installFakeDom } from './theme2050/fakeDom';
import type { FakeElement } from './theme2050/fakeDom';

const ROOT = new URL('../../../', import.meta.url);
const KINDS: Record<string, string[]> = {
  tank: ['vehicle', 'canAttack'], rifle: ['infantry', 'canAttack'], jet: ['vehicle', 'aircraft', 'canAttack'], mason: ['vehicle', 'dozer'], tinker: ['infantry', 'dozer', 'harvester'],
  hauler: ['vehicle', 'harvester'], ferry: ['vehicle', 'aircraft', 'harvester'], drone: ['vehicle', 'drone', 'canAttack'], caravan: ['vehicle', 'caravan'],
  cloud: ['unattackable', 'aircraft', 'selectable'], hq: ['structure', 'commandCenter'],
};
type Obj = ReturnType<typeof obj>;
const obj = (id: number, template: string, x: number, y: number, more: Record<string, unknown> = {}) => ({ id, template, owner: 1, dead: false, ghost: false, masked: false, selectable: true, x, y, z: 0, ...more });

const VIEW = (): Obj[] => [
  obj(1, 'mason', 0, 0), obj(2, 'mason', 3, 0), obj(3, 'tinker', 0.5, 0.5),
  obj(10, 'tank', 0, 0.2), obj(11, 'tank', 5, 0), obj(12, 'rifle', -0.9, 0.9), obj(13, 'rifle', 0, 7), obj(14, 'jet', 0.9, 0.1), obj(15, 'jet', 0, -4),
  obj(16, 'tank', 0, -0.8), // on the canvas, behind the command bar
  obj(20, 'hauler', 0.1, 0), obj(21, 'ferry', 0.2, 0), obj(22, 'hauler', -2, 0),
  obj(30, 'hq', 0, 0), obj(31, 'drone', 0, 0), obj(32, 'caravan', 0, 0), obj(33, 'cloud', 0, 0),
  obj(40, 'tank', 0, 0, { owner: 2 }), obj(41, 'jet', 0, 0, { dead: true }), obj(42, 'rifle', 0, 0, { selectable: false }),
];

interface Host { selected: Set<number>; groups: ControlGroups; cam: { x: number; y: number } }
const proto = App.prototype as unknown as {
  recallGroup(this: Host, n: number, held?: boolean): void; assignGroup(this: Host, n: number): void; ownedKinds(this: Host): ReadonlySet<never>;
  saveView(this: Host): { groups: Record<string, number[]> }; loadView(this: Host, v: unknown): void;
};

let now = 0;
let dom: ReturnType<typeof installFakeDom>;
beforeEach(() => { now = 10_000; vi.spyOn(performance, 'now').mockImplementation(() => now); dom = installFakeDom(); });
afterEach(() => { vi.restoreAllMocks(); dom.restore(); });

function game(objects = VIEW(), id: '2050' | 'zh' = '2050', selected: number[] = [30]) {
  const said: string[] = [];
  /** The tag of the message on screen; null: none. */
  let up: string | null = null;
  const cur = new Map(objects.map((o) => [o.id, o]));
  const h = Object.assign(Object.create(App.prototype) as Host, {
    keymap: defaultKeymap(id, true), skirmishLive: true, selected: new Set(selected), inspected: null, sound: () => undefined, altSkins: null, posed: null, bookmarks: [null, null, null, null],
    groups: new ControlGroups(), cam: { x: 7, y: 8 }, hud: { say: (t: string, _ms?: number, tag?: string) => { said.push(t); up = tag ?? ''; }, clearSaid: (tag: string) => { if (up === tag) up = null; } },
    client: { store: { cur }, catalog: { get: (t: string) => ({ kinds: KINDS[t], geometry: { shape: 'box', majorRadius: 1, minorRadius: 1, height: 1 }, garrisonMax: 0 }) } },
    units: { worldPoint: (i: number) => cur.get(i), baseOf: () => null, drawnOutline: () => null },
    gs: { width: 200, height: 100, transform: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], canvas: { getBoundingClientRect: () => ({ top: 0 }) } },
    controlBar: { root: { getBoundingClientRect: () => ({ top: 80, height: 20 }) } },
  });
  const keyHost = {
    skirmishLive: () => true, buttonCells: () => null, recallGroup: (n: number, held: boolean) => proto.recallGroup.call(h, n, held), assignGroup: (n: number) => proto.assignGroup.call(h, n),
    addToGroup: (n: number) => h.groups.add(n, [...h.selected]),
  } as unknown as KeyHost;
  /** A key press `after` ms since the last one; the answer is the selection. */
  const press = (key: string, after = 1000, more: { ctrlKey?: boolean; repeat?: boolean } = {}): number[] => {
    now += after;
    dispatchKey((h as unknown as { keymap: Keymap }).keymap, { key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => undefined, ...more }, keyHost);
    return [...h.selected].sort((a, b) => a - b);
  };
  return { h, cur, said, press, showing: () => up !== null };
}

describe('a number with no group on it', () => {
  it.each([['1', [1]], ['2', [10, 12, 14]], ['3', [14]], ['4', [12]], ['5', [10]], ['6', [3, 20, 21]]])('%s takes its kind in view, and nothing behind the command bar', (key, want) => {
    const { h, press, said } = game();
    expect(press(key)).toEqual(want);
    expect(h.cam).toEqual({ x: 7, y: 8 });
    expect(said).toEqual([]);
  });

  it.each([['1', [1, 2, 3]], ['2', [10, 11, 12, 13, 14, 15, 16]], ['3', [14, 15]], ['4', [12, 13]], ['5', [10, 11, 16]], ['6', [3, 20, 21, 22]]])('%s twice quickly takes its kind across the map', (key, want) => {
    const { h, press } = game();
    press(key);
    expect(press(key, 200)).toEqual(want);
    expect(press(key, 200)).toEqual(want); // pressing on keeps them
    expect(h.cam).toEqual({ x: 7, y: 8 });
  });

  it('1 takes one builder: in view before elsewhere, idle before busy, then the nearest to the middle of the view', () => {
    const at = (o: Obj[]): number[] => game(o).press('1');
    // the middle of the view is above the middle of the canvas (y 0.2 here): the bar hides the foot of it
    expect(at([obj(1, 'mason', 0, -0.2), obj(2, 'mason', 0, 0.5)])).toEqual([2]);
    expect(at([obj(1, 'mason', 0, 0.2), obj(2, 'mason', 0.9, 0.9, { idle: true }), obj(3, 'tinker', 0.5, 0.5, { idle: true })])).toEqual([3]);
    expect(at([obj(1, 'mason', 0.9, 0.9), obj(2, 'mason', 3, 0, { idle: true })])).toEqual([1]);
    expect(at([obj(1, 'mason', 0.9, 0.9), obj(2, 'mason', 0, -0.8, { idle: true })])).toEqual([1]); // 2 is behind the bar
  });

  it('1 with no builder in view takes the nearest on the map, says nothing and leaves the camera', () => {
    const { h, press, said } = game([obj(30, 'hq', 0, 0), obj(1, 'mason', 90, 80), obj(2, 'mason', 9, 5), obj(3, 'mason', -9, 9)]); // the camera is over 7, 8
    expect(press('1')).toEqual([2]);
    expect(said).toEqual([]);
    expect(h.cam).toEqual({ x: 7, y: 8 });
    expect(press('1', 200)).toEqual([1, 2, 3]);
    expect(game([obj(30, 'hq', 0, 0)]).press('1')).toEqual([30]);
  });

  it('a slow second press, another number in between, and a held key are first presses', () => {
    const { press } = game();
    expect(press('3')).toEqual([14]);
    expect(press('3', 351)).toEqual([14]);
    press('4', 100);
    expect(press('3', 100)).toEqual([14]);
    now += 1000;
    expect(press('5')).toEqual([10]);
    expect(press('5', 40, { repeat: true })).toEqual([10]);
  });

  it('with none in view keeps the selection and says so; twice still takes the ones elsewhere', () => {
    const { press, said, showing } = game([obj(30, 'hq', 0, 0), obj(15, 'jet', 0, -4)]);
    expect(press('3')).toEqual([30]);
    expect(said).toEqual(['No aircraft in view. Press 3 twice for the whole map.']);
    expect(showing()).toBe(true);
    expect(press('3', 200)).toEqual([15]);
    expect(showing()).toBe(false); // the line would be wrong beside what is now selected
    expect(press('4')).toEqual([15]);
    expect(said[1]).toBe('You have no infantry.');
  });

  it('7 to 9 have no kind: the selection stays', () => {
    const { press, said } = game();
    expect(press('7')).toEqual([30]);
    expect(said).toEqual(['Group 7 is empty.']);
  });
});

describe('the player\'s own group on a number', () => {
  it('replaces the default, and gives way again when its last unit is gone', () => {
    const { h, cur, press, said } = game(VIEW(), '2050', [10, 20]);
    press('3', 1000, { ctrlKey: true });
    expect(said).toEqual(['Group 3 set (2)']);
    h.selected.clear();
    expect(press('3')).toEqual([10, 20]);
    (cur.get(10) as Obj).dead = true;
    expect(press('3')).toEqual([20]);
    cur.delete(20);
    expect(press('3')).toEqual([14]);
    expect(h.groups.members(3)).toEqual([]);
  });

  it('gives way to the default when the same keys are pressed with nothing selected', () => {
    const { h, press, said } = game(VIEW(), '2050', [10]);
    press('3', 1000, { ctrlKey: true });
    h.selected.clear();
    press('3', 1000, { ctrlKey: true });
    expect(said[1]).toBe('Group 3 cleared. It selects aircraft again.');
    expect(press('3')).toEqual([14]);
  });

  it('keeps its number while its units are aboard something or turned by an enemy', () => {
    const { h, cur, press, said } = game();
    h.groups.assign(3, [12]);
    (cur.get(12) as Obj).selectable = false;
    expect(press('3')).toEqual([30]);
    expect(said).toEqual(['Group 3 is aboard a transport or inside a building.']);
    expect(h.groups.members(3)).toEqual([12]);
    Object.assign(cur.get(12) as Obj, { selectable: true, owner: 2 });
    expect(press('3')).toEqual([14]);
    Object.assign(cur.get(12) as Obj, { owner: 1 });
    expect(press('3')).toEqual([12]);
  });
});

describe('what a save holds', () => {
  it('the player\'s groups only, however many defaults were used, and an older save loads as it was', () => {
    const { h, press } = game();
    h.groups.assign(5, [10, 11]);
    press('1'); press('2'); press('2', 100); press('3');
    const saved = proto.saveView.call(h);
    expect(saved.groups).toEqual({ 5: [10, 11] });
    const { h: next, press: again } = game();
    proto.loadView.call(next, saved);
    expect(proto.saveView.call(next).groups).toEqual({ 5: [10, 11] });
    expect(again('5')).toEqual([10, 11]);
    expect(again('3')).toEqual([14]);
  });
});

describe('Zero Hour', () => {
  it('has no defaults: a number with no group empties the selection, as before', () => {
    const { h, press, said } = game(VIEW(), 'zh', [10]);
    for (const n of ['1', '2', '3', '4', '5', '6', '7']) { h.selected.add(10); expect(press(n)).toEqual([]); }
    expect(said).toEqual([]);
  });
});

describe('the Groups panel', () => {
  const panel = (g: ReturnType<typeof game>) => {
    const win = globalThis as unknown as { window?: unknown };
    const before = win.window;
    win.window = { addEventListener: () => undefined, removeEventListener: () => undefined };
    try {
      const bar = document.createElement('footer') as unknown as FakeElement;
      const mid = document.createElement('div') as unknown as FakeElement;
      mid.className = 'cb-mid';
      bar.append(mid);
      const view = new Hud2050View(bar as never, document.createElement('div') as never, () => false, {
        inGame: () => true, escape: () => false, openMenu: () => undefined, blocksKeys: () => false,
        groups: () => groupsOf((n) => g.h.groups.members(n), g.cur, proto.ownedKinds.call(g.h)), recallGroup: (n) => proto.recallGroup.call(g.h, n), groupArt: () => document.createElement('img'),
      });
      const paint = (): FakeElement[] => {
        for (let i = 0; i < 15; i++) view.frame({ tick: 0, skirmishLive: true, usesPower: true, selection: null, player: { money: 0, scrap: 0, power: { production: 1, consumption: 0 } } } as never);
        return mid.all('sh-grp');
      };
      return paint;
    } finally { win.window = before; }
  };

  it('names each default, drawn apart from the player\'s group, and as an empty slot while there is no such unit', () => {
    const g = game(VIEW().filter((o) => o.template !== 'jet'));
    g.h.groups.assign(5, [10, 11]);
    const tiles = panel(g)();
    expect(tiles.map((t) => t.textContent)).toEqual(['1Builders', '2Military', '3Aircraft', '4Infantry', '5×2', '6Gatherers', '7', '8', '9']);
    expect(tiles.map((t) => t.className)).toEqual([
      'sh-grp sh-grp--default', 'sh-grp sh-grp--default', 'sh-grp sh-grp--default sh-grp--none', 'sh-grp sh-grp--default', 'sh-grp', 'sh-grp sh-grp--default', 'sh-grp sh-grp--empty', 'sh-grp sh-grp--empty', 'sh-grp sh-grp--empty',
    ]);
    expect(tiles.map((t) => t.hasAttribute('disabled'))).toEqual([false, false, false, false, false, false, true, true, true]);
    expect(tiles.map((t) => t.querySelectorAll('svg').length)).toEqual([1, 1, 1, 1, 0, 1, 0, 0, 0]); // a symbol for a default, a picture for a group
  });

  it('a click does what the key does: once in view, twice the map', () => {
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const keyed = game(), clicked = game();
      const tile = panel(clicked)()[n - 1] as FakeElement;
      now += 1000;
      tile.fire('click');
      expect([...clicked.h.selected]).toEqual(keyed.press(String(n)));
      now += 1000;
      tile.fire('click'); now += 200; tile.fire('click');
      keyed.press(String(n));
      expect([...clicked.h.selected]).toEqual(keyed.press(String(n), 200));
    }
  });

  it('the tooltip says both presses and how to put a group there', () => {
    const [one] = groupsOf(() => [], new Map(), new Set(['builders']));
    expect(groupTip(one as never, { set: 'Ctrl+1', add: 'Shift+1' })).toBe('Select one of your builders, an idle one first; twice quickly takes every one on the map. Ctrl+1 puts your own group here instead.');
    expect(groupTip({ n: 3, template: null, count: 0, standIn: { kind: 'aircraft', name: 'Aircraft', owned: true } }, { set: 'Ctrl+3', add: 'Shift+3' }))
      .toBe('Select your aircraft in view; twice quickly takes every one on the map. Ctrl+3 puts your own group here instead.');
  });
});

describe('the shipped units', () => {
  const objects = (JSON.parse(readFileSync(new URL('content/packs/u2050-rules/rules/objects.json', ROOT), 'utf8')) as { entries: { id: string; kinds: string[] }[] }).entries;
  const of = (kind: string): string[] => objects.filter((o) => (defaultKindsOf(o.kinds) as string[]).includes(kind) && o.kinds.includes('selectable')).map((o) => o.id.replace('u2050.', '')).sort();

  it('builders and gatherers of all four factions', () => {
    expect(of('builders')).toEqual(['Assembler', 'Mason', 'Rigger', 'Tinker']);
    expect(of('gatherers')).toEqual(['Ferry', 'Hauler', 'Tinker', 'Tote']);
  });

  it('the army\'s three kinds are the Field Manual\'s own Kind lines, and share the army out', () => {
    const manual = new Map<string, string>();
    const dir = new URL('content/help/u2050/factions/', ROOT);
    for (const f of readdirSync(dir)) {
      let id = '';
      for (const line of readFileSync(new URL(f, dir), 'utf8').split('\n')) {
        id = /^### .*\{\{art:([\w.]+)\}\}/.exec(line)?.[1] ?? id;
        const kind = /\*\*Kind\*\* (\w+)/.exec(line)?.[1];
        if (kind !== undefined) manual.set(id, kind);
      }
    }
    const word: Record<string, string> = { aircraft: 'Aircraft', infantry: 'Infantry', vehicles: 'Vehicle' };
    const army = objects.filter((o) => manual.has(o.id) && isArmy(o.kinds));
    expect(army.length).toBeGreaterThan(70);
    for (const o of army) {
      const kinds = defaultKindsOf(o.kinds);
      expect([o.id, kinds.length, kinds[0], word[kinds[1] as string]]).toEqual([o.id, 2, 'military', manual.get(o.id)]);
    }
  });

  it('leaves out the Caravan, slaved drones and the Nanite Cloud', () => {
    for (const id of ['u2050.Caravan', 'u2050.SwarmDrone', 'u2050.DroneCloudSwarm']) expect(defaultKindsOf(objects.find((o) => o.id === id)?.kinds ?? ['none'])).toEqual([]);
  });
});
