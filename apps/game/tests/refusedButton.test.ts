// A dimmed control-bar tile pressed by the mouse or its hotkey says why it cannot be used (playtest 12/05: "dimmed control-bar tile pressed by hotkey gives no
// feedback (queue full / already owned) - say why"). The words are the tooltip's (`refusalText`), one per cause; the key reaches the app as `refuseButton` through the
// real 2050 keymap; the bar's own click on a dimmed tile pins the tooltip and hands the cell to `onRefused`.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CameoBook } from '@threat-command/client/ui/cameoBook';
import { defaultKeymap } from '@threat-command/client/input/keymap';
import type { BarCell } from '@threat-command/client/ui/controlBarModel';
import type { KeyEventLike } from '@threat-command/client/input/keymap';
import { dispatchKey } from '../src/input/keys';
import type { KeyHost } from '../src/input/keys';
import { NOT_AVAILABLE_TEXT, refusalText } from '../src/ui/controlBar';
import { bookDocs } from '../src/ui/theme2050/book';
import { installFakeDom } from './theme2050/fakeDom';
import type { FakeElement } from './theme2050/fakeDom';

/** A dimmed Sabre tile (hotkey B) refused for `reason`; `over` sets the rest. */
const dimmed = (over: Partial<BarCell>): BarCell => ({
  slot: 1, row: 0, col: 0, command: 'u2050.Cmd_TrainSabre', action: 'unitBuild', label: { text: 'Sabre', hotkey: 'B', hotkeyIndex: -1 }, image: null,
  state: 'restricted', enabled: false, reason: null, requires: null, missing: null, progress: null, count: 0, cost: 900, timeSec: 10, tooltip: null,
  click: { kind: 'train', template: 'u2050.Sabre' }, lit: false, pending: false, badge: null, needsUpgrade: null, why: null, warn: false, costText: null, ...over,
} as BarCell);
const names: Record<string, string> = { 'u2050.OpsCenter': 'Ops Center', 'u2050.Upgrade_MeshUplink': 'Mesh Uplink', 'u2050.Science_Vigil': 'Vigil' };
const nameOf = (r: string): string => names[r] ?? r;

describe('the words a dimmed tile says, one per cause', () => {
  it('a full queue names the limit that applied', () => {
    expect(refusalText(dimmed({ reason: 'queueFull' }), 9, nameOf)).toBe('The queue is full (9 entries)');
    expect(refusalText(dimmed({ reason: 'queueFull' }), 15, nameOf)).toBe('The queue is full (15 entries)');
    expect(refusalText(dimmed({ reason: 'queueFull' }), undefined, nameOf)).toBe('The queue is full');
  });

  it('an upgrade already owned, or already being researched', () => {
    expect(refusalText(dimmed({ reason: 'alreadyOwned', click: { kind: 'upgrade', upgrade: 'u2050.Upgrade_MeshUplink' } }), 9, nameOf)).toBe('Already researched');
    expect(refusalText(dimmed({ state: 'queued', reason: 'alreadyQueued', click: { kind: 'upgrade', upgrade: 'u2050.Upgrade_MeshUplink' } }), 9, nameOf)).toBe('Already being researched');
  });

  it('a missing prerequisite names what is still unmet; with none listed, the general line', () => {
    expect(refusalText(dimmed({ reason: 'prerequisites', missing: [{ kind: 'objects', ids: ['u2050.OpsCenter'] }] }), 9, nameOf)).toBe('Requires Ops Center');
    expect(refusalText(dimmed({ reason: 'prerequisites', missing: [{ kind: 'science', id: 'u2050.Science_Vigil', rank: 1 }, { kind: 'objects', ids: ['u2050.OpsCenter'] }] }), 9, nameOf))
      .toBe('Requires Vigil promotion (Rank 1) · Ops Center');
    expect(refusalText(dimmed({ reason: 'prerequisites' }), 9, nameOf)).toBe('A required building or upgrade is missing');
  });

  it('a power that waits for an upgrade names it (the Mesh Hack before the Mesh Uplink)', () => {
    expect(refusalText(dimmed({ reason: 'prerequisites', needsUpgrade: 'u2050.Upgrade_MeshUplink', click: { kind: 'power' } as never }), 9, nameOf)).toBe('Needs Mesh Uplink');
  });

  it('not enough money, no power, recharging, as many as allowed', () => {
    expect(refusalText(dimmed({ state: 'cantAfford', reason: 'cannotAfford' }), 9, nameOf)).toBe('Not enough money');
    expect(refusalText(dimmed({ reason: 'underpowered' }), 9, nameOf)).toBe('Needs power');
    expect(refusalText(dimmed({ reason: 'notReady' }), 9, nameOf)).toBe('Recharging');
    expect(refusalText(dimmed({ reason: 'maxSimultaneous' }), 9, nameOf)).toBe('You have as many as you may');
  });

  it('an empty building\'s Evacuate says nobody is in it, not "Invalid target"', () => {
    expect(refusalText(dimmed({ reason: 'invalidTarget', click: { kind: 'evacuate' } }), 9, nameOf)).toBe('No one is inside');
  });

  it('a field button\'s own line wins; a refusal with no words of its own, and a button with no reason, still say something', () => {
    expect(refusalText(dimmed({ reason: 'busy', why: 'Too far from a Chop Shop' }), 9, nameOf)).toBe('Too far from a Chop Shop');
    expect(refusalText(dimmed({ reason: 'sourceDisabled' }), 9, nameOf)).toBe(NOT_AVAILABLE_TEXT);
    expect(refusalText(dimmed({ reason: null }), 9, nameOf)).toBe(NOT_AVAILABLE_TEXT);
    expect(refusalText(dimmed({ state: 'active', reason: null, click: { kind: 'none' } }), 9, nameOf)).toBe('Not in this milestone');
  });
});

describe('the hotkey of a dimmed tile reaches the app', () => {
  const key = (k: string, repeat = false): KeyEventLike & { preventDefault(): void } => ({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, repeat, preventDefault: () => undefined });
  const host = (cells: (BarCell | null)[]): { host: KeyHost; log: string[] } => {
    const log: string[] = [];
    const h = {
      skirmishLive: () => true, buttonCells: () => cells, placing: () => false,
      pressButton: (c: BarCell) => log.push(`press ${c.command}`), refuseButton: (c: BarCell) => log.push(`refuse ${c.command} ${String(c.reason)}`),
      stop: () => log.push('stop'), armAttackMove: () => log.push('attack'),
    } as unknown as KeyHost;
    return { host: h, log };
  };
  const km = defaultKeymap('2050', true, false);

  it('a full queue\'s tile: the press is refused with the cell, once for a held key', () => {
    const full = dimmed({ reason: 'queueFull' });
    const { host: h, log } = host([full]);
    expect(dispatchKey(km, key('b'), h)).toBe(true);
    expect(dispatchKey(km, key('b', true), h)).toBe(true); // the auto-repeat is taken, and says nothing more
    expect(log).toEqual(['refuse u2050.Cmd_TrainSabre queueFull']);
  });

  it('the same tile enabled is pressed as before', () => {
    const { host: h, log } = host([dimmed({ state: 'active', enabled: true })]);
    dispatchKey(km, key('b'), h);
    expect(log).toEqual(['press u2050.Cmd_TrainSabre']);
  });

  it('a key the keymap answers keeps its action even when a dimmed tile shows it (S stops, with the WASD camera off)', () => {
    const { host: h, log } = host([dimmed({ reason: 'alreadyOwned', label: { text: 'Stealth', hotkey: 'S', hotkeyIndex: 0 } })]);
    dispatchKey(defaultKeymap('2050', false, false), key('s'), h);
    expect(log).toEqual(['stop']);
  });
});

describe('a click on a dimmed tile', () => {
  let dom: ReturnType<typeof installFakeDom>;
  beforeEach(() => { dom = installFakeDom(); });
  afterEach(() => dom.restore());
  const book = (): CameoBook => new CameoBook(bookDocs(
    { commands: [{ id: 'u2050.Cmd_TrainSabre', action: 'unitBuild', object: 'u2050.Sabre', upgrade: null }], objects: [{ id: 'u2050.Sabre', label: 'Sabre' }], upgrades: [] },
    { schema: 'gen.strings/0', language: 'en', strings: [{ key: 'u2050.cmd_trainsabre.label', value: 'Sabre' }] },
    { 'u2050.Sabre': 'argent/sabre' },
  ));
  const images = { canvas: () => new (dom.body.constructor as new (t: string) => FakeElement)('canvas') };
  const sel = { count: 1, template: 'u2050.Hub', name: 'Hub', breakdown: [['Hub', 1]] as [string, number][] };
  const ui = (state: string, reason: string | undefined) => ({
    inspect: [{ health: 900, maxHealth: 900, construction: 100, boxes: 0, passengers: [], rally: null, disabled: [] }],
    buttons: [{ slot: 1, command: 'u2050.Cmd_TrainSabre', action: 'unitBuild', state, reason, object: 'u2050.Sabre', upgrade: null, cost: 900, timeSec: 10 }],
    queues: [{ producer: 7, maxEntries: 9, entries: [], rally: null }], selection: [7],
  });

  it('pins the tooltip with the reason and hands the cell to the app, which says the same words', async () => {
    const { ControlBar } = await import('../src/ui/controlBar');
    const got: { pressed: string[]; refused: string[] } = { pressed: [], refused: [] };
    const bar = new ControlBar(dom.body as never, { onButton: (c) => got.pressed.push(c.command), onCancelQueue: () => {}, onRefused: (c) => got.refused.push(bar.refusal(c)) });
    bar.setArt(book(), images as never, (r) => r);
    bar.setUi(ui('restricted', 'queueFull') as never, sel);
    bar.press('1');
    expect(got).toEqual({ pressed: [], refused: ['The queue is full (9 entries)'] });
    const root = bar.root as unknown as FakeElement;
    const tip = root.all('cb-tip')[0] as FakeElement;
    expect([tip.hidden, tip.classList.contains('clicked')]).toEqual([false, true]);
    expect(root.all('cb-tip-why').map((e) => e.textContent)).toEqual(['The queue is full (9 entries)']);
  });

  it('an enabled tile does its command and says nothing', async () => {
    const { ControlBar } = await import('../src/ui/controlBar');
    const got: { pressed: string[]; refused: string[] } = { pressed: [], refused: [] };
    const bar = new ControlBar(dom.body as never, { onButton: (c) => got.pressed.push(c.command), onCancelQueue: () => {}, onRefused: (c) => got.refused.push(c.command) });
    bar.setArt(book(), images as never, (r) => r);
    bar.setUi(ui('active', undefined) as never, sel);
    bar.press('1');
    expect(got).toEqual({ pressed: ['u2050.Cmd_TrainSabre'], refused: [] });
  });
});
