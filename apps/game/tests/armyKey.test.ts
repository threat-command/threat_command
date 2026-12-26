// Two first-game gaps (new-player test, 12/22): Ctrl+A (Cmd+A on a Mac) selects the whole army in the 2050 game, and the first skirmish tip rings the nearest supply dock while it
// is up and says so. The App's own methods run on a stand-in host, as in placementToast.test.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cameraDirections, chordsOf, clashes, defaultKeymap, holdsCameraKey } from '@threat-command/client/input/keymap';
import type { Keymap } from '@threat-command/client/input/keymap';
import { App } from '../src/app';
import { dispatchKey } from '../src/input/keys';
import type { KeyHost } from '../src/input/keys';
import type { ShownArea } from '../src/ui/theme2050/campaign/areas';

const press = (km: Keymap, mods: { ctrlKey?: boolean; metaKey?: boolean }, target?: unknown): { called: number; prevented: boolean } => {
  let called = 0, prevented = false;
  const host = { skirmishLive: () => true, buttonCells: () => null, selectAllArmy: () => { called++; }, armAttackMove: () => undefined } as unknown as KeyHost;
  dispatchKey(km, { key: 'a', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods, preventDefault: () => { prevented = true; }, ...(target === undefined ? {} : { target }) }, host);
  return { called, prevented };
};

describe('Ctrl+A, the whole army', () => {
  it.each([true, false])('answers Ctrl+A and Cmd+A in 2050 (WASD %s) and keeps the browser from selecting the page', (wasd) => {
    const km = defaultKeymap('2050', wasd);
    expect(chordsOf(km, 'select.allArmy')).toEqual(['ctrl+a']);
    expect(clashes(km)).toEqual([]);
    expect(press(km, { ctrlKey: true })).toEqual({ called: 1, prevented: true });
    expect(press(km, { metaKey: true })).toEqual({ called: 1, prevented: true });
    expect(press(km, {}).called).toBe(0); // bare A is attack-move or the camera
  });

  it('leaves Ctrl+A in a text field to the browser, and Zero Hour has no such key', () => {
    expect(press(defaultKeymap('2050', true), { ctrlKey: true }, { tagName: 'INPUT' })).toEqual({ called: 0, prevented: false });
    expect(chordsOf(defaultKeymap('zh', true), 'select.allArmy')).toEqual([]);
    expect(press(defaultKeymap('zh', false), { ctrlKey: true }).called).toBe(0);
  });

  it('does not scroll the WASD camera left', () => {
    const km = defaultKeymap('2050', true);
    const a = { key: 'a', shiftKey: false, ctrlKey: false, metaKey: false };
    expect(holdsCameraKey(km, { ...a, ctrlKey: true })).toBe(false);
    expect(holdsCameraKey(km, { ...a, metaKey: true })).toBe(false);
    expect(holdsCameraKey(km, a)).toBe(true);
    expect(cameraDirections(km, new Set(['a'])).left).toBe(true);
    expect(holdsCameraKey(km, { ...a, key: 'w', ctrlKey: true })).toBe(true); // Ctrl held for force-attack still scrolls
  });
});

const KINDS: Record<string, string[]> = {
  tank: ['vehicle', 'canAttack'], rifle: ['infantry', 'canAttack'], hacker: ['infantry', 'hacker'], builder: ['vehicle', 'dozer'], gatherer: ['vehicle', 'harvester'],
  hq: ['structure', 'commandCenter'], drone: ['vehicle', 'drone'], caravan: ['vehicle', 'caravan'], dock: ['structure', 'supplySource'],
};
const obj = (id: number, template: string, more: Record<string, unknown> = {}) => ({ id, template, owner: 1, dead: false, ghost: false, selectable: true, idle: false, x: 0, y: 0, ...more });

interface Host { selected: Set<number>; keyHost: unknown }
const proto = App.prototype as unknown as {
  selectAllArmy(this: Host): void;
  setDockRing(this: unknown, on: boolean): void;
  setMissionAreas(this: unknown, areas: readonly ShownArea[]): void;
};

function host(objects: ReturnType<typeof obj>[]) {
  const said: string[] = [];
  const rings: ShownArea[][] = [];
  const h = Object.assign(Object.create(App.prototype) as Host, {
    skirmishLive: true, selected: new Set<number>([4]), inspected: null, sound: () => undefined,
    client: { store: { cur: new Map(objects.map((o) => [o.id, o])) }, catalog: { get: (t: string) => ({ kinds: KINDS[t] }) } },
    hud: { say: (t: string) => said.push(t) },
    missionRings: [], dockRing: [], missionAreas: { set: (a: ShownArea[]) => rings.push([...a]) },
    cam: { x: 7, y: 8 },
  });
  return { h, said, rings };
}

describe('what Ctrl+A selects', () => {
  it('every own army unit, busy or idle, and nothing else; the camera stays', () => {
    const { h } = host([
      obj(9, 'rifle', { idle: true }), obj(1, 'tank', { x: 5000 }), obj(2, 'hacker'), obj(3, 'builder'), obj(4, 'gatherer'), obj(5, 'hq'), obj(6, 'drone'), obj(12, 'caravan'),
      obj(7, 'tank', { owner: 2 }), obj(8, 'tank', { dead: true }), obj(10, 'tank', { ghost: true }), obj(11, 'tank', { selectable: false }),
    ]);
    proto.selectAllArmy.call(h);
    expect([...h.selected]).toEqual([1, 2, 9]);
    expect((h as unknown as { cam: unknown }).cam).toEqual({ x: 7, y: 8 });
  });

  it('with no army keeps the selection and says so', () => {
    const { h, said } = host([obj(4, 'gatherer')]);
    proto.selectAllArmy.call(h);
    expect([...h.selected]).toEqual([4]);
    expect(said).toEqual(['No army units.']);
  });
});

describe('the first tip and the supply dock', () => {
  it('says where a dock is', () => {
    const cards = readFileSync(new URL('../../../content/help/u2050/cards.md', import.meta.url), 'utf8');
    expect(cards.split('## start')[1]!.split('## ')[0]).toContain('supply dock (the nearest one is ringed on the ground and on the radar)');
  });

  it('rings the dock nearest the headquarters while it is up, beside any mission rings', () => {
    const { h, rings } = host([obj(5, 'hq', { x: 100, y: 100 }), obj(1, 'tank', { x: 4000, y: 4000 }), obj(20, 'dock', { owner: 0, x: 3900, y: 3900 }), obj(21, 'dock', { owner: 0, x: 500, y: 100 })]);
    const mission = { id: 'm', x: 1, y: 2, r: 3 };
    proto.setMissionAreas.call(h, [mission]);
    proto.setDockRing.call(h, true);
    expect(rings.at(-1)).toEqual([mission, { id: 'tip-dock', x: 500, y: 100, r: 130, name: 'Supply dock' }]);
    proto.setDockRing.call(h, false);
    expect(rings.at(-1)).toEqual([mission]);
  });
});
