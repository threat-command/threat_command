// Bug 0tdda: after a win with Mantis and Kites selected, the next match (Main menu, Challenges, Iron Tide) opened with the old card ("4 x Mantis, 2 x Kite", Health 164 / 397) and
// the old buttons until something was selected, because the bar only repaints on a sim `ui` reply and a new world's `ready` drops the old one silently. `clear` is what each match start calls.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CameoBook } from '@threat-command/client/ui/cameoBook';
import { bookDocs } from '../src/ui/theme2050/book';
import { installFakeDom } from './theme2050/fakeDom';
import type { FakeElement } from './theme2050/fakeDom';

describe('the control bar at the start of the next match', () => {
  let dom: ReturnType<typeof installFakeDom>;
  beforeEach(() => { dom = installFakeDom(); });
  afterEach(() => dom.restore());
  const book = (): CameoBook => new CameoBook(bookDocs(
    { commands: [{ id: 'u2050.Cmd_Stop', action: 'stop', object: null, upgrade: null }], objects: [{ id: 'u2050.Mantis', label: 'Mantis' }], upgrades: [] },
    { schema: 'gen.strings/0', language: 'en', strings: [{ key: 'u2050.cmd_stop.label', value: 'Stop' }] },
    {},
  ));
  const images = { canvas: () => new (dom.body.constructor as new (t: string) => FakeElement)('canvas') };
  const ui = {
    inspect: [{ health: 164, maxHealth: 397, construction: 100, boxes: 0, passengers: [], rally: null, disabled: [] }],
    buttons: [{ slot: 1, command: 'u2050.Cmd_Stop', action: 'stop', state: 'active', object: null, upgrade: null, cost: 0, timeSec: 0 }],
    queues: [], selection: [1, 2, 3, 4, 5, 6],
  };
  const facts = { count: 6, template: 'u2050.Mantis', name: 'Mantis', breakdown: [['Mantis', 4], ['Kite', 2]] as [string, number][] };

  it('shows no card text and no action button once cleared, after a match that ended with units selected', async () => {
    const { ControlBar } = await import('../src/ui/controlBar');
    const bar = new ControlBar(dom.body as never, { onButton: () => {}, onCancelQueue: () => {}, onRefused: () => {} });
    bar.setArt(book(), images as never, (r) => r);
    bar.setUi(ui as never, facts);
    const root = bar.root as unknown as FakeElement;
    const text = (): string => root.all('cb-facts').map((e) => e.textContent).join('|');
    expect(text()).toContain('6 selected');
    expect(text()).toContain('Health 164 / 397');
    expect(bar.cells.some((c) => c !== null)).toBe(true);

    bar.clear();
    expect(text()).toBe('Nothing selected');
    expect(text()).not.toMatch(/Mantis|Kite|Health/);
    expect(bar.cells.every((c) => c === null)).toBe(true);
    expect(root.all('cb-btn').filter((b) => !b.classList.contains('empty'))).toEqual([]);
  });
});
