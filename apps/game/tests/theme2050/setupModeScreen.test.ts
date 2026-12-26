// P5: the 2050 skirmish setup offers a Mode per player (Defensive or Aggressive; an AI slot also Random). The screen is built on the stand-in DOM and asked what it drew.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';
import type { ModeEntry } from '@threat-command/client/content/contentSet';
import { readFileSync } from 'node:fs';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { contentSetOf } from '@threat-command/client/content/contentSet';
import { fillOpen, newSetup, withMode, withSlot } from '../../src/ui/theme2050/setupModel';
import type { Setup2050 } from '../../src/ui/theme2050/setupModel';
import type { GenerateForm } from '../../src/editor/ui/generate';

const MODES: ModeEntry[] = [{ key: 'defensive', label: 'Defensive', upgrade: 'u2050.Upgrade_ModeDefensive' }, { key: 'aggressive', label: 'Aggressive', upgrade: 'u2050.Upgrade_ModeAggressive' }];
const SIDES = ['argent', 'kiln', 'fray', 'null-directive'];

let dom: ReturnType<typeof installFakeDom>;
const g = globalThis as unknown as { ResizeObserver?: unknown };
let hadObserver: unknown;
beforeEach(() => { dom = installFakeDom(); hadObserver = g.ResizeObserver; g.ResizeObserver = class { observe(): void {} disconnect(): void {} }; });
afterEach(() => { dom.restore(); g.ResizeObserver = hadObserver; });

const form = { seed: 5, players: 3 } as unknown as GenerateForm;
const twoAi = (): Setup2050 => fillOpen(newSetup({ source: 'generate', form }, 3), SIDES);

async function screenOf(modes: readonly ModeEntry[], setup: Setup2050, generals?: ReturnType<typeof contentSetOf>['generals']): Promise<FakeElement> {
  const { SetupScreen } = await import('../../src/ui/theme2050/screens/setup');
  // the map is not the point: every map service refuses, and the screen still draws its players
  const maps = { generate: () => Promise.reject(new Error('no map in this test')), compile: () => Promise.reject(new Error('no map in this test')), paletteOf: () => { throw new Error('no palette'); }, coreSlugs: () => [], coreMeta: () => Promise.reject(new Error('none')), coreSource: () => Promise.reject(new Error('none')), mine: () => Promise.resolve([]), mineSource: () => Promise.resolve(null) };
  const s = new SetupScreen(maps as never, { keys: SIDES, label: (k) => k, identity: () => '', modes, ...(generals === undefined ? {} : { generals }) }, { back() {}, start() {}, openEditor() {}, remember() {} }, setup);
  s.show();
  return s.el as unknown as FakeElement;
}
const buttons = (el: FakeElement, what: string): FakeElement[] => el.querySelectorAll('button').filter((b) => (b.attrs.get('data-act') ?? '').endsWith(what));

describe('the setup offers Mode', () => {
  it('a Mode column in the player table and a Mode picker on your own row, on every open slot', async () => {
    const el = await screenOf(MODES, twoAi());
    const head = el.all('sh-slot--head')[0] as FakeElement;
    expect(head.children.map((c) => c.textContent)).toEqual(['#', 'Player', '', 'Faction', 'Team', 'Mode', 'Start', 'Colour']);
    // you (slot 0) have the picker in the You panel, the two AIs one each in their rows
    expect(buttons(el, '-mode').map((b) => b.attrs.get('data-act')).sort()).toEqual(['slot-0-mode', 'slot-1-mode', 'slot-2-mode']);
    // the default: the game's first mode for you, Random for every AI (solar.io, 2026-12-12: players meet both modes)
    expect(buttons(el, '-mode').map((b) => b.textContent)).toEqual(['Defensive', 'Random', 'Random']);
  });

  it('shows the pick that was made, and Random for an AI slot', async () => {
    let s = withMode(twoAi(), 0, 'aggressive', MODES);
    s = withMode(s, 2, 'random', MODES);
    const el = await screenOf(MODES, s);
    const byAct = (a: string): string | undefined => buttons(el, '-mode').find((b) => b.attrs.get('data-act') === a)?.textContent;
    expect(byAct('slot-0-mode')).toBe('Aggressive');
    expect(byAct('slot-1-mode')).toBe('Random');
    expect(byAct('slot-2-mode')).toBe('Random');
  });

  it('a game without modes (no Mode in the manifest) shows no Mode column and no picker', async () => {
    const el = await screenOf([], twoAi());
    expect((el.all('sh-slot--head')[0] as FakeElement).children.map((c) => c.textContent)).toEqual(['#', 'Player', '', 'Faction', 'Team', 'Start', 'Colour']);
    expect(buttons(el, '-mode')).toEqual([]);
  });
});

describe('a Null Directive slot shows General, not Mode (N8)', () => {
  const manifest = contentSetOf(JSON.parse(readFileSync(new URL('../../../../content/games/2050.json', import.meta.url), 'utf8')));
  const nullVsNull = (): Setup2050 => withSlot(withSlot(twoAi(), 0, { side: 'null-directive' }), 1, { side: 'null-directive' });

  it('the column is headed General, every Null slot has a general picker and none has a mode picker', async () => {
    configureSides(SIDES.map((k) => [k, { faction: `u2050.Faction${k === 'null-directive' ? 'NullDirective' : k[0]!.toUpperCase() + k.slice(1)}`, label: k, family: k }] as const));
    // slot 2 stays what twoAi made it; close it so only the two Null slots count
    const setup = withSlot(nullVsNull(), 2, { mode: 'closed' });
    const el = await screenOf(manifest.modes, setup, manifest.generals);
    const head = (el.all('sh-slot--head')[0] as FakeElement).children.map((c) => c.textContent);
    expect(head).toContain('General');
    expect(head).not.toContain('Mode');
    // you pick on the tiles of your panel (Standard and the Null Directive's three), the AI in its row
    expect(el.querySelectorAll('button').filter((b) => (b.attrs.get('data-act') ?? '').startsWith('you-general-')).map((b) => b.attrs.get('data-general'))).toEqual(['standard', 'swarm', 'colossus', 'grid']);
    expect(buttons(el, '-general').map((b) => b.attrs.get('data-act')).filter((a) => a?.startsWith('slot-'))).toEqual(['slot-1-general']);
    expect(buttons(el, '-mode')).toEqual([]);
    expect(buttons(el, '-general').filter((b) => b.attrs.get('data-act') === 'slot-1-general').map((b) => b.textContent)).toEqual(['Random']); // the AI's default
  });
});

describe('a Kiln slot shows General, not Mode (K12)', () => {
  const manifest = contentSetOf(JSON.parse(readFileSync(new URL('../../../../content/games/2050.json', import.meta.url), 'utf8')));
  const kilnVsKiln = (): Setup2050 => withSlot(withSlot(twoAi(), 0, { side: 'kiln' }), 1, { side: 'kiln' });

  it('the column is headed General, every Kiln slot has a general picker and none has a mode picker', async () => {
    configureSides(SIDES.map((k) => [k, { faction: `u2050.Faction${k === 'null-directive' ? 'NullDirective' : k[0]!.toUpperCase() + k.slice(1)}`, label: k, family: k }] as const));
    const base = kilnVsKiln();
    // slot 2 stays what twoAi made it; close it so only the two Kiln slots count
    const setup = withSlot(base, 2, { mode: 'closed' });
    const el = await screenOf(manifest.modes, setup, manifest.generals);
    const head = (el.all('sh-slot--head')[0] as FakeElement).children.map((c) => c.textContent);
    expect(head).toContain('General');
    expect(head).not.toContain('Mode');
    // you pick on the tiles of your panel (Standard and Kiln's three), the AI in its row
    expect(el.querySelectorAll('button').filter((b) => (b.attrs.get('data-act') ?? '').startsWith('you-general-')).map((b) => b.attrs.get('data-general'))).toEqual(['standard', 'ironclad', 'host', 'firestorm']);
    expect(buttons(el, '-general').map((b) => b.attrs.get('data-act')).filter((a) => a?.startsWith('slot-'))).toEqual(['slot-1-general']);
    expect(buttons(el, '-mode')).toEqual([]);
    expect(buttons(el, '-general').filter((b) => b.attrs.get('data-act') === 'slot-1-general').map((b) => b.textContent)).toEqual(['Random']); // the AI's default
  });

  it('a slot of a faction with no generals beside a Kiln slot keeps its Mode picker: the head reads General / Mode', async () => {
    // every faction of the shipped game has generals now, so the game is offered without Fray's: Fray then keeps the modes
    const generals = manifest.generals.filter((x) => x.faction !== 'u2050.FactionFray');
    const setup = withSlot(withSlot(withSlot(twoAi(), 0, { side: 'kiln' }), 1, { side: 'fray' }), 2, { mode: 'closed' });
    const el = await screenOf(manifest.modes, setup, generals);
    expect((el.all('sh-slot--head')[0] as FakeElement).children.map((c) => c.textContent)).toContain('General / Mode');
    expect(el.querySelectorAll('button').filter((b) => (b.attrs.get('data-act') ?? '').startsWith('you-general-')).length).toBe(4); // you, on Kiln: Standard and its three generals
    expect(buttons(el, '-mode').map((b) => b.attrs.get('data-act'))).toEqual(['slot-1-mode']);
  });
});
