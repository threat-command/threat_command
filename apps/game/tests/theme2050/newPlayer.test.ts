// What a first-time player tripped on (the walkthrough of 2026-12-22): map sizes in words, a help line under every choice of the setup bar, the first tip's heading, the score table that
// shows more lost than built, the button that goes back to the battlefield, who played a match in the replay list, the guided game named in the replay and save lists, and objective texts
// short enough to read while a game runs.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { configureSides } from '@threat-command/client/ui/skirmishChoice';
import { helpBook } from '../../src/help/helpBook';
import { defaultForm } from '../../src/editor/ui/generate';
import { recordReplay } from '../../src/replay/record';
import type { ReplayEntry } from '../../src/replay/port';
import type { ReplayFinish } from '../../src/sim/protocol';
import { coreCards, mapSizeName, mineCards, sizeOfSource } from '../../src/ui/theme2050/maps';
import { aiName, LOST_NOTE, lostOverBuilt } from '../../src/ui/theme2050/scoreModel';
import { newSetup, SUPERWEAPON_CHOICES } from '../../src/ui/theme2050/setupModel';
import type { Setup2050 } from '../../src/ui/theme2050/setupModel';
import { SIZE_CELLS, SIZE_CELLS_V12 } from '../../../../packages/mapkit/src/generate/frame';
import { FakeElement, installFakeDom } from './fakeDom';

const REPO = join(import.meta.dirname, '../../../..');
const CORE_DIR = join(REPO, 'content/maps/core');
const coreMap = (slug: string): unknown => JSON.parse(readFileSync(join(CORE_DIR, slug, 'map.json'), 'utf8'));
const coreSlugs = readdirSync(CORE_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

let dom: ReturnType<typeof installFakeDom>;
const g = globalThis as unknown as { ResizeObserver?: unknown };
let hadObserver: unknown;
beforeEach(() => {
  dom = installFakeDom();
  Object.assign(document, { addEventListener: () => undefined, removeEventListener: () => undefined, createTextNode: (t: string) => Object.assign(new FakeElement('#text'), { textContent: t }) });
  hadObserver = g.ResizeObserver;
  g.ResizeObserver = class { observe(): void {} disconnect(): void {} };
});
afterEach(() => { dom.restore(); g.ResizeObserver = hadObserver; });
const settle = async (): Promise<void> => { for (let i = 0; i < 8; i++) await new Promise<void>((r) => setTimeout(r, 0)); };

describe('a map\'s size is a word a player knows', () => {
  it('gives each generator size its own word in both tables', () => {
    for (const table of [SIZE_CELLS, SIZE_CELLS_V12]) {
      expect((['S', 'M', 'L', 'XL'] as const).map((k) => mapSizeName([table[k] * 10, table[k] * 10]))).toEqual(['Small', 'Medium', 'Large', 'Huge']);
    }
  });

  it('reads the word from a map\'s own ground, whatever size class it recorded', () => {
    expect(coreSlugs.length).toBeGreaterThan(8);
    const words = Object.fromEntries(coreSlugs.map((s) => [s, sizeOfSource(coreMap(s))]));
    expect(Object.values(words).every((w) => ['Small', 'Medium', 'Large', 'Huge'].includes(w as string))).toBe(true);
    expect(words['s1-first-light']).toBe('Small');
    expect(words['calder-ford']).toBe('Medium');
    expect(sizeOfSource({ players: [] })).toBeNull();
    expect(sizeOfSource(null)).toBeNull();
  });

  it('the core and own map cards carry the word, never "custom"', async () => {
    const services = {
      coreSlugs: () => ['calder'], coreMeta: () => Promise.resolve({ id: 'calder', title: 'Calder Ford', players: 2, sizeClass: 'custom', size: [3200, 3200] as const }),
      mine: () => Promise.resolve([{ id: 'mine-1', title: 'My map' }]),
      mineSource: () => Promise.resolve({ 'map.json': new TextEncoder().encode(JSON.stringify({ players: [{}, {}], meta: { sizeClass: 'custom' }, grid: { samplesX: 501, samplesY: 501, border: 10 } })) }),
    } as never;
    expect((await coreCards(services)).map((c) => c.size)).toEqual(['Medium']);
    expect((await mineCards(services)).map((c) => c.size)).toEqual(['Huge']);
  });
});

describe('the setup screen', () => {
  async function open(over: Partial<Setup2050> = {}, change: (s: Setup2050) => void = () => undefined): Promise<FakeElement> {
    const { SetupScreen } = await import('../../src/ui/theme2050/screens/setup');
    const none = (): Promise<never> => Promise.reject(new Error('no map in this test'));
    const maps = {
      generate: none, compile: none, paletteOf: () => { throw new Error('no palette'); }, coreSource: none, mine: () => Promise.resolve([]), mineSource: () => Promise.resolve(null),
      coreSlugs: () => ['calder'], coreMeta: () => Promise.resolve({ id: 'calder', title: 'Calder Ford', players: 2, sizeClass: 'custom', size: [3200, 3200] }),
    };
    const start = { ...newSetup({ source: 'core', slug: 'calder' }, 2), ...over };
    change(start);
    const s = new SetupScreen(maps as never, { keys: ['argent', 'kiln', 'fray'], label: (k) => k, identity: () => '', modes: [] }, { back() {}, start() {}, openEditor() {}, remember() {} }, start);
    s.show();
    await settle();
    return s.el as unknown as FakeElement;
  }
  const hint = (el: FakeElement, id: string): string | undefined => el.all('sh-hint').find((x) => (x as unknown as { id?: string }).id === id || x.attrs.get('id') === id)?.textContent;

  it('says how big the map is in its row and never "custom"', async () => {
    const el = await open();
    const row = el.querySelectorAll('button').find((b) => b.attrs.get('data-map') === 'core:calder') as FakeElement;
    expect(row.textContent).toContain('Medium');
    expect(row.textContent.toLowerCase()).not.toContain('custom'); // the Start at choice below the map has a Custom of its own
  });

  it('puts a help line under the build queue and the superweapons, as Victory and No rush have', async () => {
    const plain = await open();
    expect(hint(plain, 'sh-queue-hint')).toBe('Each building can line up 9 units.');
    expect(hint(plain, 'sh-superweapons-hint')).toBe('One per player at a time.');
    const set = await open({ superweapons: 'none' }, (s) => { s.model.queueLimit = 20; });
    expect(hint(set, 'sh-queue-hint')).toBe('Each building can line up 20 units.');
    expect(hint(set, 'sh-superweapons-hint')).toBe('Nobody can build one.');
    expect(SUPERWEAPON_CHOICES.every((c) => c.hint !== '')).toBe(true);
  });

  it('says 9 because that is every building\'s own queue in the shipped rules', () => {
    const found = [...readFileSync(join(REPO, 'content/packs/u2050-rules/rules/objects.json'), 'utf8').matchAll(/"maxQueueEntries":\s*(\d+)/g)].map((m) => m[1]);
    expect(found.length).toBeGreaterThan(5);
    expect(new Set(found)).toEqual(new Set(['9']));
  });
});

describe('the first tip', () => {
  it('is not headed with the guided game\'s name, since it shows in any first match', async () => {
    const card = (await helpBook()).card('start');
    expect(card?.kicker).toBe('Getting started');
  }, 30000);
});

describe('the score screen', () => {
  const stats = (o: Record<string, number>): never => ({ unitsBuilt: 0, unitsLost: 0, unitsDestroyed: 0, structuresBuilt: 0, structuresLost: 0, structuresDestroyed: 0, moneyEarned: 0, moneySpent: 0, ...o }) as never;
  const row = (o: Record<string, number>) => ({ player: 1, name: 'You', color: '#fff', stats: stats(o), winner: false, you: true });
  async function screen(o: Record<string, number>): Promise<FakeElement> {
    const { ScoreScreen } = await import('../../src/ui/theme2050/screens/score');
    const s = new ScoreScreen({ menu: () => {}, setup: () => {}, again: () => {}, watch: () => {}, replays: () => {} });
    s.show('defeat', 5400, [row(o)], null, 'surrender');
    return s.el as unknown as FakeElement;
  }

  it('explains a side with more lost than built, and says nothing on a table that adds up', async () => {
    expect((await screen({ unitsBuilt: 8, unitsLost: 10 })).querySelector('caption')?.textContent).toBe(LOST_NOTE);
    expect((await screen({ structuresBuilt: 2, structuresLost: 3 })).querySelector('caption')?.textContent).toBe(LOST_NOTE);
    expect((await screen({ unitsBuilt: 10, unitsLost: 10, structuresBuilt: 2 })).querySelector('caption')).toBeNull();
    expect(lostOverBuilt([])).toBe(false);
  });

  it('draws Keep watching as a button like the ones beside it, not as faint text', async () => {
    const el = await screen({});
    const button = (act: string): FakeElement => el.querySelector(`[data-act="${act}"]`) as FakeElement;
    expect(button('score-watch').className).toBe(button('score-replays').className);
    expect(button('score-watch').className).not.toContain('ghost');
  });
});

describe('the guided game in the lists', () => {
  const slots = (difficulty: string | null) => [
    { kind: 'human', faction: 'u2050.FactionArgent', difficulty: null, start: 1, color: 1 },
    { kind: 'ai', faction: 'u2050.FactionArgent', difficulty, start: 2, color: 2 },
  ];
  const start = (over: Record<string, unknown> = {}) => ({
    kind: '2050.skirmish', replayMatchId: 'm', slots: slots('easiest'), map: { label: 'First Light', id: 'first-light', logicHash: 'a'.repeat(64) },
    setup: { model: { cash: 10000 }, map: { source: 'generate', form: defaultForm(41, 'generic.temperate') } }, ...over,
  });
  const finish = { matchId: 'm', winners: [2], stats: [], setup: { seed: 7, skirmish: { slots: slots('easiest') } }, tape: { simVersion: 'v1', tick: 900, hash: '12345678', controllersHash: '87654321', contentHash: 'c', mapHash: 'd', log: [], checkpoints: [] } } as unknown as ReplayFinish;

  it('a recording is marked as the guided game only when it was', () => {
    expect(recordReplay('m', start({ guided: true }) as never, finish, '2026-12-22T18:00:00.000Z').entry.guided).toBe(true);
    expect('guided' in recordReplay('m', start() as never, finish, '2026-12-22T18:00:00.000Z').entry).toBe(false);
  });

  async function rows(entries: Partial<ReplayEntry>[]): Promise<FakeElement[]> {
    configureSides([['argent', { faction: 'u2050.FactionArgent', label: 'Argent', family: 'argent' }], ['kiln', { faction: 'u2050.FactionKiln', label: 'Kiln', family: 'kiln' }]]);
    const { ReplaysScreen } = await import('../../src/ui/theme2050/screens/replays');
    const full = entries.map((e, i) => ({ id: `m${i}`, mapLabel: 'First Light', finishedAt: '2026-12-22T18:00:00.000Z', tick: 900, result: 'loss', players: [], ...e }));
    const port = { list: () => Promise.resolve({ entries: full, notice: null }), subscribe: () => () => undefined, onStatus: () => () => undefined, status: () => null };
    const s = new ReplaysScreen(port as never, { launch: () => Promise.resolve(), leave: () => undefined, back: () => undefined } as never);
    s.open();
    await settle();
    return (s.list as unknown as FakeElement).querySelectorAll('[data-act="replay-watch"]');
  }
  const p = (player: number, difficulty: string | null, faction = 'u2050.FactionArgent', team = 0) => ({ player, difficulty, faction, team }) as never;
  const sides = (row: FakeElement): string => (row.querySelector('.sh-record__sides') as FakeElement).textContent;

  it('a replay row says who played: You against the AI\'s level, with both factions', async () => {
    const [guided, plain] = await rows([{ guided: true, players: [p(1, null), p(2, 'easiest')] }, { players: [p(1, null), p(2, 'hard', 'u2050.FactionKiln')] }]);
    expect(sides(guided!)).toBe('YouArgentvs Easiest AIArgent');
    expect(guided!.querySelector('.sh-record__name')?.textContent).toBe('First LightGuided game');
    expect(guided!.attrs.get('title') ?? guided!.title).toContain('You · Argent, Easiest AI · Argent');
    expect(sides(plain!)).toBe('YouArgentvs Hard AIKiln');
    expect(plain!.querySelector('.sh-record__name')?.textContent).toBe('First Light');
  });

  it('an ally is counted, not named as the opponent', async () => {
    const [row] = await rows([{ players: [p(1, null, 'u2050.FactionArgent', 1), p(2, 'easy', 'u2050.FactionArgent', 1), p(3, 'normal', 'u2050.FactionKiln', 2), p(4, 'hard', 'u2050.FactionKiln', 2)] }]);
    expect(sides(row!)).toBe('YouArgentvs Medium AIKiln+2 more');
  });

  it('a record from before any of this still lists', async () => {
    const [row] = await rows([{ players: [{ player: 1, faction: 'u2050.FactionArgent' }, { player: 2, faction: 'u2050.FactionKiln' }] as never }]);
    expect(sides(row!)).toBe('YouArgentvs AIKiln');
    expect(aiName(undefined)).toBe('AI');
  });

  it('a save of the guided game says so in its row and its spoken name; others do not', async () => {
    (globalThis as unknown as { window: unknown }).window = { addEventListener: () => undefined, removeEventListener: () => undefined, matchMedia: () => ({ matches: false }), setTimeout: (fn: () => void) => { fn(); return 0; }, clearTimeout: () => undefined, innerWidth: 1440, innerHeight: 900 };
    const { SavesScreen } = await import('../../src/ui/theme2050/screens/saves');
    const entry = (id: string, guided: boolean) => ({ id, title: id, kind: 'manual', savedAt: '2026-12-22T18:00:00.000Z', tick: 900, bytes: 10, thumb: false, map: { id: 'm', label: 'First Light', logicHash: null },
      players: [{ kind: 'human', difficulty: null, faction: 'u2050.FactionArgent' }, { kind: 'ai', difficulty: 'easiest', faction: 'u2050.FactionArgent' }], ...(guided ? { guided: true } : {}) });
    const s = new SavesScreen({ list: () => Promise.resolve([entry('one', true), entry('two', false)]), thumbnail: () => Promise.resolve(null), canSave: () => true, suggestTitle: () => '', remove: () => Promise.resolve() } as never);
    await s.open('load', () => {});
    const el = s.el as unknown as FakeElement;
    const at = (id: string): FakeElement => el.querySelector(`[data-save="${id}"]`) as FakeElement;
    expect(at('one').all('sh-tag').map((t) => t.textContent)).toContain('Guided game');
    expect(at('one').getAttribute('aria-label')).toContain('Guided game');
    expect(at('two').all('sh-tag').map((t) => t.textContent)).not.toContain('Guided game');
  });
});

describe('the objective texts beside a running mission', () => {
  /** Every objective card's text, in every mission's words. */
  const texts = readdirSync(join(REPO, 'content/campaign/words')).filter((f) => f.endsWith('.md')).flatMap((f) =>
    readFileSync(join(REPO, 'content/campaign/words', f), 'utf8').split(/^## /m).slice(1).flatMap((card) => {
      const [key, ...rest] = card.split('\n');
      return key!.includes('.objective.') ? [{ key: key!.trim(), text: rest.filter((l) => l.trim() !== '' && !/^(kicker|title|topic): /.test(l)).join(' ') }] : [];
    }));
  const text = (key: string): string => texts.find((t) => t.key === key)?.text ?? '';

  // measured in the running panel on 2026-12-22: at 2560x1297 and at 1440x900 a line holds about 53 characters, so 265 is five lines and 150 is three
  it('stay within five lines of the panel, and mission 1.1\'s within three', () => {
    expect(texts.length).toBeGreaterThan(50);
    expect(texts.filter((t) => t.text.length > 265).map((t) => `${t.key}: ${t.text.length}`)).toEqual([]);
    const first = texts.filter((t) => t.key.startsWith('landfall.'));
    expect(first).toHaveLength(6);
    // the key token is drawn as one letter
    expect(first.filter((t) => t.text.replace(/\{\{key:[^}]*\}\}/g, 'A').length > 150).map((t) => t.key)).toEqual([]);
  });

  it('keep the rules that decide the step', () => {
    expect(text('landfall.objective.cannon')).toMatch(/cannot aim at soldiers right beside it/);
    expect(text('landfall.objective.cannon')).toMatch(/fires on Kiln/);
    expect(text('firebreak.objective.burn')).toMatch(/four of the six blocks down at once.*Ctrl.*right-click.*repair crews.*overheats.*Thermal Purge/);
    expect(text('contagion.objective.core')).toMatch(/cannot hurt the core/);
    expect(text('redcut.objective.hold')).toMatch(/two minutes.*eight soldiers.*count starts again/);
    expect(text('lift.objective.quota')).toMatch(/9 .*Easy, 11 .*Normal .*12 .*Hard/);
    expect(text('rail-ghosts.objective.trains')).toMatch(/three .*Easy, four .*Normal .*five .*Hard/);
  });
});
