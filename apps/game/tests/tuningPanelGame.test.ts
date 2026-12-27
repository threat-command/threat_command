// The tuning panel speaks of the game it tunes: in a 2050 match it said "Vanilla Zero Hour", "stock Zero Hour values" and labelled 2050's own numbers "Zero Hour"; Zero Hour
// keeps those words. It also started under the match's music buttons, which covered its top corner.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contentSetOf, setActiveContentSet } from '@threat-command/client/content/contentSet';
import { TuningPanel } from '../src/ui/tuningPanel';
import { installFakeDom, type FakeElement } from './theme2050/fakeDom';

let restore = (): void => undefined;
afterEach(() => { restore(); setActiveContentSet(null); vi.unstubAllGlobals(); });

function panel(id: '2050' | 'zh', musicBottom = 0) {
  setActiveContentSet(contentSetOf(JSON.parse(readFileSync(new URL(`../../../content/games/${id}.json`, import.meta.url), 'utf8'))));
  const dom = installFakeDom();
  restore = dom.restore;
  (document as unknown as { querySelector(s: string): unknown }).querySelector = (s) => (s === '#music-player .mp-bar' && musicBottom > 0 ? { getBoundingClientRect: () => ({ bottom: musicBottom }) } : null);
  vi.stubGlobal('window', { localStorage: undefined, addEventListener: () => undefined });
  for (const name of ['HTMLElement', 'HTMLInputElement', 'HTMLSelectElement']) vi.stubGlobal(name, class {});
  vi.stubGlobal('fetch', async () => { throw new Error('no preset store'); });
  const p = new TuningPanel(dom.body as unknown as HTMLElement, { describe: () => 1, preview: () => 1, apply: () => undefined });
  const root = p.root as unknown as FakeElement;
  const all = (e: FakeElement): FakeElement[] => [e, ...e.children.flatMap(all)];
  const words = (): string => [root.textContent, ...all(root).map((e) => e.title)].join(' | ');
  return { p, root, words };
}

describe('the tuning panel names the game it tunes', () => {
  it('says 2050 throughout in a 2050 match', () => {
    const { p, words } = panel('2050');
    p.open();
    expect(words()).toContain('In game: Vanilla 2050');
    expect(words()).toContain('The game runs stock 2050 values.');
    expect(words()).toContain('Back to stock 2050 values, at once');
    expect(words()).not.toContain('Zero Hour');
    p.onSimEvent({ type: 'overlayApplied', tick: 90, live: 0, newObjects: 0 } as never);
    expect(words()).toContain('Vanilla 2050 is in the game (tick 90).');
    expect(words()).not.toContain('Zero Hour');
  });

  it('keeps Zero Hour its own words', () => {
    const { p, words } = panel('zh');
    p.open();
    expect(words()).toContain('In game: Vanilla Zero Hour');
    expect(words()).toContain('The game runs stock Zero Hour values.');
  });

  it('starts below the music buttons', () => {
    const { p, root } = panel('2050', 40);
    p.open();
    expect(root.style['--tn-top']).toBe('46px');
  });
});
