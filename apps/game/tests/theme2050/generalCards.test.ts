// Your general's card in the setup (generals slice G3): every pick's card is built into one place, the chosen one shown, so pointing at another tile swaps which card shows and never
// rebuilds or resizes the place (a card that grew under the pointer pushed the tiles away from it, and the faction picture above jumped).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeElement, installFakeDom } from './fakeDom';
import type { GeneralEntry, ModeEntry } from '@threat-command/client/content/contentSet';
import type { GenerateForm } from '../../src/editor/ui/generate';

const g = globalThis as unknown as Record<string, unknown>;
let dom: ReturnType<typeof installFakeDom>;
let hadWindow: unknown;
let hadObserver: unknown;
beforeEach(() => {
  dom = installFakeDom();
  const doc = (globalThis as unknown as { document: Record<string, unknown> }).document;
  doc['addEventListener'] = () => {};
  doc['removeEventListener'] = () => {};
  doc['createTextNode'] = (t: string) => Object.assign(new FakeElement('#text'), { textContent: t });
  doc['activeElement'] = null;
  hadWindow = g.window;
  hadObserver = g.ResizeObserver;
  g.window = {
    addEventListener: () => undefined, removeEventListener: () => undefined, matchMedia: () => ({ matches: false }),
    setTimeout: (fn: () => void) => { fn(); return 0; }, clearTimeout: () => undefined, setInterval: () => 0, clearInterval: () => undefined, innerWidth: 1920, innerHeight: 1080,
  };
  g.ResizeObserver = class { observe(): void {} disconnect(): void {} };
});
afterEach(() => { dom.restore(); g.window = hadWindow; g.ResizeObserver = hadObserver; });
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

const MODES: ModeEntry[] = [{ key: 'defensive', label: 'Defensive', upgrade: 'u2050.Upgrade_ModeDefensive' }, { key: 'aggressive', label: 'Aggressive', upgrade: 'u2050.Upgrade_ModeAggressive' }];
const GENERALS: GeneralEntry[] = [
  { key: 'skyward', faction: 'u2050.FactionArgent', label: 'Skyward', upgrade: 'u2050.Upgrade_GeneralSkyward' },
  { key: 'hardlight', faction: 'u2050.FactionArgent', label: 'Hardlight', upgrade: 'u2050.Upgrade_GeneralHardlight' },
] as GeneralEntry[];
const TEXT: Record<string, string> = {
  'general.skyward.name': 'Skyward', 'general.skyward.tagline': 'Air power.', 'general.skyward.desc': 'Adds the Talon. Gives up the Vigil. Aircraft have 15% more health.',
  'general.hardlight.name': 'Hardlight', 'general.hardlight.tagline': 'Fortress.', 'general.hardlight.desc': 'Adds armed pylons. Gives up the Comet. Defences cost 20% less.',
};

async function screen(): Promise<FakeElement> {
  const { configureSides } = await import('@threat-command/client/ui/skirmishChoice');
  configureSides([['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }], ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }]]);
  const { SetupScreen } = await import('../../src/ui/theme2050/screens/setup');
  const { newSetup, withGeneral, withSlot } = await import('../../src/ui/theme2050/setupModel');
  const form = { seed: 5, players: 2, size: 'M', layout: 'auto', water: 'river', roads: 'some', resources: 'standard' } as unknown as GenerateForm;
  const fail = () => Promise.reject(new Error('no map in this test'));
  const maps = { generate: fail, compile: fail, paletteOf: () => { throw new Error('no palette'); }, coreSlugs: () => [], coreMeta: fail, coreSource: fail, mine: () => Promise.resolve([]), mineSource: () => Promise.resolve(null) };
  const setup = withGeneral(withSlot(withSlot(newSetup({ source: 'generate', form }, 2), 0, { side: 'argent' }), 1, { mode: 'normal', side: 'kiln' }), 0, 'skyward', GENERALS);
  const s = new SetupScreen(maps as never, { keys: ['argent', 'kiln'], label: (k) => k, identity: () => '', modes: MODES, generals: GENERALS, text: (k) => TEXT[k] }, { back() {}, start() {}, openEditor() {}, remember() {} }, setup);
  s.show();
  await settle();
  return s.el as unknown as FakeElement;
}

const cardsOf = (el: FakeElement): FakeElement[] => el.all('sh-gen__stack')[0]?.children.filter((c) => c.tagName !== '#text') as FakeElement[] ?? [];
const textOf = (e: FakeElement): string => `${e.textContent ?? ''} ${e.children.map(textOf).join(' ')}`;
const shown = (el: FakeElement): string[] => cardsOf(el).filter((c) => c.dataset.shown === 'true').map((c) => c.getAttribute('data-general') ?? '');

describe('your general\'s card', () => {
  it('holds a card for every pick in one place and shows the chosen one', async () => {
    const el = await screen();
    expect(cardsOf(el).map((c) => c.getAttribute('data-general'))).toEqual(['standard', 'skyward', 'hardlight']);
    expect(shown(el)).toEqual(['skyward']);
    // each card is whole: Hardlight's says what it adds, gives up and tilts, before anyone points at it
    const hard = cardsOf(el)[2] as FakeElement;
    expect(hard.all('sh-gen__facts')).toHaveLength(1);
    expect(textOf(hard)).toContain('Defences cost 20% less');
  });

  it('pointing at a tile shows that pick\'s card without rebuilding the place, and leaving shows the chosen one again', async () => {
    const el = await screen();
    const before = cardsOf(el);
    const tile = el.querySelector('[data-act="you-general-hardlight"]') as unknown as FakeElement;
    tile.fire('pointerenter');
    expect(shown(el)).toEqual(['hardlight']);
    expect(cardsOf(el)).toEqual(before);
    expect(cardsOf(el)[2]?.getAttribute('data-preview')).toBe('true');
    tile.fire('pointerleave');
    expect(shown(el)).toEqual(['skyward']);
  });
});
