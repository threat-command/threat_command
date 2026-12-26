// The setup's map tabs (solar.io, 2026-12-12, lobby fixes): switching to Core maps by hand picks a core map at once, as switching to Generate picks a generated one, so the preview never keeps
// the other tab's map until a card is clicked. The screen is built on the stand-in DOM with four core maps, and asked which map the setup remembers after each switch.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';
import { newSetup } from '../../src/ui/theme2050/setupModel';
import type { MapPick, Setup2050 } from '../../src/ui/theme2050/setupModel';
import { defaultForm } from '../../src/editor/ui/generate';

let dom: ReturnType<typeof installFakeDom>;
const g = globalThis as unknown as { ResizeObserver?: unknown };
let hadObserver: unknown;
beforeEach(() => { dom = installFakeDom(); hadObserver = g.ResizeObserver; g.ResizeObserver = class { observe(): void {} disconnect(): void {} }; });
afterEach(() => { dom.restore(); g.ResizeObserver = hadObserver; });

const SIDES = ['argent', 'kiln', 'fray'];
const CORE: Record<string, { title: string; players: number }> = { ashgrove: { title: 'Ashgrove', players: 4 }, calder: { title: 'Calder', players: 2 }, coldwater: { title: 'Coldwater', players: 6 }, tarn: { title: 'Tarn', players: 2 } };
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const settle = async (): Promise<void> => { for (let i = 0; i < 8; i++) await tick(); };
const generated = (players: number): MapPick => ({ source: 'generate', form: { ...defaultForm(5, 'u2050.temperate'), players } });

async function open(initial: Setup2050, meta?: (slug: string) => Promise<unknown>): Promise<{ el: FakeElement; setup: () => Setup2050 }> {
  const { SetupScreen } = await import('../../src/ui/theme2050/screens/setup');
  const maps = {
    generate: () => Promise.reject(new Error('no map in this test')), compile: () => Promise.reject(new Error('no map in this test')), paletteOf: () => { throw new Error('no palette'); },
    coreSlugs: () => Object.keys(CORE), coreMeta: meta ?? ((slug: string) => Promise.resolve({ id: slug, title: CORE[slug]?.title ?? slug, players: CORE[slug]?.players ?? 2, sizeClass: 'small' })),
    coreSource: () => Promise.reject(new Error('no map in this test')), mine: () => Promise.resolve([]), mineSource: () => Promise.resolve(null),
  };
  let now = initial;
  const s = new SetupScreen(maps as never, { keys: SIDES, label: (k) => k, identity: () => '', modes: [] }, { back() {}, start() {}, openEditor() {}, remember(x) { now = x; } }, initial);
  s.show();
  await settle();
  return { el: s.el as unknown as FakeElement, setup: () => now };
}
const tab = (el: FakeElement, value: string): FakeElement => el.querySelectorAll('button').find((b) => b.attrs.get('data-opt') === 'map-source' && b.attrs.get('data-value') === value) as FakeElement;
const row = (el: FakeElement, slug: string): FakeElement => el.querySelectorAll('button').find((b) => b.attrs.get('data-map') === `core:${slug}`) as FakeElement;
const slugOf = (s: Setup2050): string => (s.map.source === 'core' ? s.map.slug : s.map.source);
async function switchTo(el: FakeElement, value: string): Promise<void> { tab(el, value).fire('click'); await settle(); }

describe('switching to the Core maps tab by hand', () => {
  it('picks the core map the person had before, not the generated one it leaves in the preview', async () => {
    const { el, setup } = await open(newSetup(generated(2), 2));
    expect(slugOf(setup())).toBe('calder'); // the opening pick, the first with two starts
    row(el, 'tarn').fire('click');
    await settle();
    expect(slugOf(setup())).toBe('tarn');
    await switchTo(el, 'generate');
    expect(setup().map.source).toBe('generate');
    await switchTo(el, 'core');
    expect(slugOf(setup())).toBe('tarn');
    expect(row(el, 'tarn').attrs.get('aria-pressed')).toBe('true');
  });

  it('with no core map remembered, picks the first that fits the setup\'s player count', async () => {
    const { el, setup } = await open(newSetup({ source: 'mine', id: 'my-map' }, 4));
    expect(setup().map.source).toBe('mine');
    await switchTo(el, 'core');
    expect(slugOf(setup())).toBe('ashgrove'); // the 4-start map
    expect(setup().starts).toBe(4);
  });
});

describe('the My maps tab with no map of your own chosen', () => {
  const go = (el: FakeElement): FakeElement => el.querySelector('[data-act="start-game"]') as FakeElement;
  const byClass = (el: FakeElement, c: string): FakeElement => el.querySelector(`.${c}`) as FakeElement;

  it('shows no other tab\'s map and cannot start it; back on Core maps the map is there again', async () => {
    const { el, setup } = await open(newSetup(generated(2), 2));
    expect(byClass(el, 'sh-mapfacts').textContent).toContain('Calder');
    await switchTo(el, 'mine');
    expect(setup().map.source).toBe('core'); // the setup keeps its map for the other tabs
    expect(el.textContent).toContain('You have no maps of your own yet.');
    expect(byClass(el, 'sh-mapfacts').textContent).toBe('');
    expect(go(el).disabled).toBe(true);
    expect(byClass(el, 'sh-setup__status').textContent).toBe('Choose a map.');
    await switchTo(el, 'core');
    expect(byClass(el, 'sh-mapfacts').textContent).toContain('Calder');
    expect(byClass(el, 'sh-setup__status').textContent).not.toBe('Choose a map.');
  });
});

describe('opening while the core maps are still loading', () => {
  it('asks for them all at once, says why Start waits, and lets it go when they are in', async () => {
    const asked: string[] = [];
    let arrive = (): void => undefined;
    const wire = new Promise<void>((r) => { arrive = r; });
    const { el } = await open(newSetup(generated(2), 2), async (slug) => { asked.push(slug); await wire; return { id: slug, title: CORE[slug]?.title, players: CORE[slug]?.players }; });
    const status = el.querySelector('.sh-setup__status') as FakeElement;
    const go = el.querySelector('[data-act="start-game"]') as FakeElement;
    expect(asked).toEqual(['ashgrove', 'calder', 'coldwater', 'tarn']);
    expect(go.disabled).toBe(true);
    expect(status.textContent).toBe('Loading the maps…');
    arrive();
    await settle();
    expect(status.textContent).not.toBe('Loading the maps…');
    expect(asked).toHaveLength(4);
  });
});
