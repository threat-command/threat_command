// The faction lines the 2050 UI shows (main menu spotlight, setup's Random panel, credits) come from data, not from text written in the screens, and the Zero Hour screens the 2050 page
// mounts hidden answer no click. Each assertion below failed against the hard-coded lines or the unguarded buttons it replaced.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';
import { FACTION_KEYS, FACTION_LABEL, firstSentence, identityOf, joinList, randomLine } from '../../src/ui/theme2050/factions';
import { fillOpen, newSetup, withSlot } from '../../src/ui/theme2050/setupModel';
import type { GenerateForm } from '../../src/editor/ui/generate';

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const json = (p: string): unknown => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const strings = (): Map<string, string> => new Map((json('content/packs/u2050-rules/ui/strings/en.json') as { strings: { key: string; value: string }[] }).strings.map((s) => [s.key.toLowerCase(), s.value]));
/** A faction's identity in its design doc (docs/skins/2050/<slug>.json), the other source of truth for the line. */
const docIdentity = (k: string): string => (json(`docs/skins/2050/${k}.json`) as { faction: { identity: string } }).faction.identity;

let dom: ReturnType<typeof installFakeDom>;
const g = globalThis as unknown as { ResizeObserver?: unknown };
let hadObserver: unknown;
beforeEach(() => { dom = installFakeDom(); hadObserver = g.ResizeObserver; g.ResizeObserver = class { observe(): void {} disconnect(): void {} }; });
afterEach(() => { dom.restore(); g.ResizeObserver = hadObserver; });

describe('a faction\'s line is its description in the ruleset, which is its design doc', () => {
  it('is the first sentence of the doc\'s identity for every faction, and names no unit or general of the old design', () => {
    const s = strings();
    for (const k of FACTION_KEYS) {
      const line = identityOf(s, k);
      expect(line.length, k).toBeGreaterThan(20);
      expect(line, k).toBe(firstSentence(docIdentity(k)));
      expect(line, k).not.toMatch(/Rubble|Veil|Venom|tunnel|stealth/i);
    }
  });

  it('is empty when the pack has no description, never another faction\'s', () => {
    expect(identityOf(new Map(), 'fray')).toBe('');
    expect(identityOf(new Map([['u2050.factionargent.desc', 'Argent line. More.']]), 'fray')).toBe('');
  });

  it('cuts at the first full stop that ends a sentence', () => {
    expect(firstSentence('One. Two.')).toBe('One.');
    expect(firstSentence('Costs 1.5 times more. Two.')).toBe('Costs 1.5 times more.');
    expect(firstSentence('No stop')).toBe('No stop');
    expect(firstSentence('')).toBe('');
  });
});

describe('the Random line names every playable faction', () => {
  it('lists four, then five, in the setup\'s order', () => {
    const four = FACTION_KEYS.map((k) => FACTION_LABEL[k]);
    expect(randomLine(four)).toBe('Argent, Kiln, Fray or Null Directive, drawn when the game starts.');
    expect(randomLine([...four, 'Choir'])).toBe('Argent, Kiln, Fray, Null Directive or Choir, drawn when the game starts.');
    expect(joinList(four, 'and')).toBe('Argent, Kiln, Fray and Null Directive');
  });

  it('is what the setup screen draws under a Random You, from the sides it was given', async () => {
    const { SetupScreen } = await import('../../src/ui/theme2050/screens/setup');
    const SIDES = ['argent', 'kiln', 'fray', 'null-directive', 'choir'];
    const form = { seed: 5, players: 3 } as unknown as GenerateForm;
    const setup = withSlot(fillOpen(newSetup({ source: 'generate', form }, 3), SIDES), 0, { side: 'random' });
    const maps = { generate: () => Promise.reject(new Error('no map')), compile: () => Promise.reject(new Error('no map')), paletteOf: () => { throw new Error('no palette'); }, coreSlugs: () => [], coreMeta: () => Promise.reject(new Error('none')), coreSource: () => Promise.reject(new Error('none')), mine: () => Promise.resolve([]), mineSource: () => Promise.resolve(null) };
    const label = (k: string): string => (k === 'null-directive' ? 'Null Directive' : k.charAt(0).toUpperCase() + k.slice(1));
    const s = new SetupScreen(maps as never, { keys: SIDES, label, identity: () => '', modes: [] }, { back() {}, start() {}, openEditor() {}, remember() {} }, setup);
    s.show();
    expect(((s.el as unknown as FakeElement).all('sh-you__id')[0] as FakeElement).textContent).toBe('Argent, Kiln, Fray, Null Directive or Choir, drawn when the game starts.');
  });
});

describe('the Zero Hour screens the 2050 page mounts hidden', () => {
  it('the setup\'s Start skirmish does nothing while the screen is hidden, and starts once it is shown', async () => {
    const { SetupScreen } = await import('../../src/ui/setupScreen');
    let started = 0;
    const root = new (dom.body.constructor as new (t: string) => FakeElement)('div');
    const s = new SetupScreen(root as never, { onStart: () => { started++; }, preview: () => Promise.resolve(null), onBack() {} });
    const go = root.all('su-go')[0] as FakeElement;
    expect(s.visible).toBe(false);
    go.fire('click');
    expect(started).toBe(0);
    s.root.hidden = false;
    go.fire('click');
    expect(started).toBe(1);
  });

  it('the start screen\'s Skirmish and folder buttons do nothing while the screen is hidden', async () => {
    const { StartScreen } = await import('../../src/ui/startScreen');
    let skirmish = 0;
    let folder = 0;
    const root = new (dom.body.constructor as new (t: string) => FakeElement)('div');
    const s = new StartScreen(root as never, { onSkirmish: () => { skirmish++; }, onOpenFolder: () => { folder++; } });
    const sk = root.all('st-btn').find((b) => b.textContent === 'Skirmish') as FakeElement;
    const fo = root.all('st-btn').find((b) => b.textContent === 'Open Zero Hour folder') as FakeElement;
    sk.fire('click');
    fo.fire('click');
    expect([skirmish, folder]).toEqual([0, 0]);
    s.root.hidden = false;
    sk.fire('click');
    fo.fire('click');
    expect([skirmish, folder]).toEqual([1, 1]);
  });
});
