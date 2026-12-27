// The front door (docs/plans/two-paths.md TP1): routing, the remembered choice, the switch URLs, the per-game settings key, and the 2050 preview's promise of no Zero Hour data.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { doorUrl, gameUrl, lastGame, modsTab, modsUrl, rememberGame, routeOf } from '../src/frontDoor/route';
import { migrateSettingsKeys } from '../src/settings';
import type { FakeElement } from './theme2050/fakeDom';

// Counts every GameDataSource built or probed; the 2050 preview must leave both at zero.
const gameData = vi.hoisted(() => ({ constructed: 0, probed: 0 }));
vi.mock('../src/data/gameData', () => ({
  GameDataSource: class { constructor() { gameData.constructed++; } static probeDev() { gameData.probed++; return Promise.resolve(false); } },
}));

const store = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};
const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };

describe('routeOf', () => {
  it('the bare URL, and one with only the QA tab marker, is the front door', () => {
    expect(routeOf('')).toEqual({ kind: 'door' });
    expect(routeOf('?qa=door')).toEqual({ kind: 'door' });
  });
  it('?game= skips the door; an unknown game does not', () => {
    expect(routeOf('?game=zh')).toEqual({ kind: 'game', game: 'zh', explicit: true });
    expect(routeOf('?game=2050&qa=door')).toEqual({ kind: 'game', game: '2050', explicit: true });
    expect(routeOf('?game=nope')).toEqual({ kind: 'door' });
  });
  it('every old QA parameter implies Zero Hour, without being an explicit choice', () => {
    // spelled out here on purpose: a list derived from the code under test would shrink with it
    const old = ['dev-data', 'scenario', 'map', 'bench', 'setup', 'sandbox', 'armies', 'roster', 'ui', 'ui-scale', 'res', 'lod', 'look', 'freeze', 'cam', 'skin', 'debug', 'autopilot', 'ai', 'cash', 'cache', 'fog', 'instancing', 'fsa'];
    for (const k of old) expect(routeOf(`?${k}=1`), k).toEqual({ kind: 'game', game: 'zh', explicit: false });
    expect(routeOf('?fixture=1')).toEqual({ kind: 'game', game: 'zh', explicit: false });
    expect(routeOf('?dev-data=1&map=tournament-desert&qa=x')).toEqual({ kind: 'game', game: 'zh', explicit: false });
    expect(routeOf('?scenario=synthetic/determinism')).toEqual({ kind: 'game', game: 'zh', explicit: false });
  });
  it('the engine fixtures run without a door, and an explicit game wins over an old parameter', () => {
    expect(routeOf('?fixture=skirmish')).toEqual({ kind: 'game', game: 'fixture', explicit: false });
    expect(routeOf('?fixture=gla')).toEqual({ kind: 'game', game: 'fixture', explicit: false });
    expect(routeOf('?fixture=1&dev-data=1')).toEqual({ kind: 'game', game: 'zh', explicit: false });
    expect(routeOf('?game=2050&dev-data=1')).toEqual({ kind: 'game', game: '2050', explicit: true });
  });
});

describe('switching URLs', () => {
  it('a card goes to ?game= and keeps only the QA tab marker', () => {
    expect(gameUrl('?qa=door&dev-data=1&map=x', '2050')).toBe('?qa=door&game=2050');
    expect(gameUrl('', 'zh')).toBe('?game=zh');
  });
  it('Change game goes to a URL that routes to the door (old parameters would route straight back into Zero Hour)', () => {
    for (const from of ['?game=2050&qa=door', '?dev-data=1&map=x&qa=door', '?game=zh', '']) expect(routeOf(doorUrl(from)), from).toEqual({ kind: 'door' });
    expect(doorUrl('?game=2050&qa=door')).toBe('?qa=door');
  });
});

describe('the mod app URL (docs/plans/mod-app.md 5.3)', () => {
  it('is a relative mod.html?game=<id> and keeps only qa, qa-library and dev-data (literal cases)', () => {
    expect(modsUrl('', '2050')).toBe('mod.html?game=2050');
    expect(modsUrl('?game=2050&qa=mods', '2050')).toBe('mod.html?game=2050&qa=mods');
    expect(modsUrl('?game=zh&dev-data=1&qa=mods', 'zh')).toBe('mod.html?game=zh&qa=mods&dev-data=1');
    expect(modsUrl('?qa-library=lib&dev-data=1&map=tournament-desert&mods=off&seed=4&game=2050', 'zh')).toBe('mod.html?game=zh&qa-library=lib&dev-data=1');
    expect(modsUrl('?game=2050&qa=a%20b', '2050')).toBe('mod.html?game=2050&qa=a+b');
  });
  it('names one tab per game', () => {
    expect(modsTab('zh')).toBe('gen-mod-zh');
    expect(modsTab('2050')).toBe('gen-mod-2050');
  });
  it('?mods=off alone is the door, with a game it changes nothing about the route, and a card switch drops it', () => {
    expect(routeOf('?mods=off')).toEqual({ kind: 'door' });
    expect(routeOf('?game=2050&mods=off')).toEqual({ kind: 'game', game: '2050', explicit: true });
    expect(gameUrl('?mods=off&qa=x', 'zh')).toBe('?qa=x&game=zh');
  });
});

describe('the remembered choice', () => {
  it('round-trips, ignores values it does not know, and survives blocked storage', () => {
    const s = store();
    expect(lastGame(s)).toBeNull();
    rememberGame('2050', s);
    expect(lastGame(s)).toBe('2050');
    expect(lastGame(store({ 'gen.frontDoor.game': 'fixture' }))).toBeNull();
    expect(lastGame(blocked)).toBeNull();
    expect(() => rememberGame('zh', blocked)).not.toThrow();
  });
});

describe('per-game settings key', () => {
  it('moves the old queue-size key to the Zero Hour one once, and never overwrites a newer value', () => {
    const a = store({ 'gen.setup.queueLimit': '7' });
    migrateSettingsKeys(a);
    expect([a.getItem('gen.zh.setup.queueLimit'), a.getItem('gen.setup.queueLimit')]).toEqual(['7', null]);
    const b = store({ 'gen.setup.queueLimit': '7', 'gen.zh.setup.queueLimit': '3' });
    migrateSettingsKeys(b);
    expect([b.getItem('gen.zh.setup.queueLimit'), b.getItem('gen.setup.queueLimit')]).toEqual(['3', null]);
  });
});

describe('the 2050 preview', () => {
  beforeEach(() => { gameData.constructed = 0; gameData.probed = 0; });

  it('starts the fixture skirmish with the Sabre and never builds or probes the Zero Hour data source', async () => {
    const { start2050, sabreSkins } = await import('../src/games/placeholder2050');
    const calls: string[] = [];
    const host = { altSkins: null as unknown, beginFixtureSkirmish: async (p: URLSearchParams) => { calls.push(`skirmish:${p.get('game')}`); } };
    await start2050(host as never, new URLSearchParams('game=2050'), sabreSkins({}));
    expect(calls).toEqual(['skirmish:2050']);
    expect(host.altSkins).not.toBeNull();
    expect(gameData).toEqual({ constructed: 0, probed: 0 });
  });

  it('wears the Sabre on the fixture tank and names no Zero Hour unit', async () => {
    const { SABRE_ALIAS } = await import('../src/games/placeholder2050');
    expect(SABRE_ALIAS['fx.Tank']).toBe('u2050.Sabre');
    expect(Object.keys(SABRE_ALIAS).length).toBeGreaterThan(0);
    for (const [t, id] of Object.entries(SABRE_ALIAS)) { expect(t.startsWith('fx.')).toBe(true); expect(id.startsWith('u2050.')).toBe(true); }
  });

  it('loads the bundled Sabre pack and asks for nothing outside this repo\'s pack (no /__gen/ request)', async () => {
    const { sabreSkins } = await import('../src/games/placeholder2050');
    const root = fileURLToPath(new URL('../../..', import.meta.url));
    const asked: string[] = [];
    const fetchImpl = async (url: string) => {
      asked.push(url);
      try {
        const path = url.replace(/\?.*$/, '').replace(/^\/@fs/, '');
        const buf = await readFile(path.startsWith(root) ? path : `${root}${path.replace(/^\//, '')}`);
        return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
      } catch { return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }; }
    };
    const skins = sabreSkins(undefined, fetchImpl);
    const unit = await skins.load('u2050.Sabre');
    expect(unit.id).toBe('u2050.Sabre');
    expect(unit.visualStates.id).toBe('u2050.Sabre');
    expect(asked.length).toBeGreaterThan(0);
    for (const u of asked) expect(u).not.toMatch(/__gen/);
    expect(gameData).toEqual({ constructed: 0, probed: 0 });
  });
});

describe('the door (docs/skins/2050/ui landing)', () => {
  it('1 picks 2050 and 2 picks Zero Hour, both games the door offers', async () => {
    const { DOOR_KEYS } = await import('../src/frontDoor/frontDoor');
    expect(DOOR_KEYS).toEqual({ '1': '2050', '2': 'zh' });
    const { isGameId } = await import('../src/frontDoor/route');
    for (const g of Object.values(DOOR_KEYS)) expect(isGameId(g)).toBe(true);
  });
  it('the 2050 card says how much there is to download before Play, and never that there is nothing to install', async () => {
    const { mountFrontDoor } = await import('../src/frontDoor/frontDoor');
    const { NEEDS_MOUSE } = await import('../src/boot/needs');
    const { installFakeDom } = await import('./theme2050/fakeDom');
    const dom = installFakeDom();
    Object.assign(document, { addEventListener: () => {}, removeEventListener: () => {}, createElementNS: (_: string, t: string) => document.createElement(t) });
    vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal('localStorage', store());
    try {
      const line = async (releaseBytes: () => Promise<number | null>): Promise<string> => {
        const root = document.createElement('div') as unknown as FakeElement;
        mountFrontDoor(root as unknown as HTMLElement, { search: '', navigate: () => {}, releaseBytes });
        await new Promise((r) => setTimeout(r, 0));
        expect(root.textContent).toContain(NEEDS_MOUSE); // shown by the style sheet on a touch screen or a phone's width
        expect(root.textContent).not.toContain('Nothing to install');
        const find = (e: FakeElement): FakeElement | undefined => (e.id === 'fd-2050-files' ? e : e.children.map(find).find((x) => x !== undefined));
        return find(root)?.textContent ?? '';
      };
      expect(await line(async () => 2_882e6)).toBe('2.9 GB of art and sound. You choose when it downloads.');
      expect(await line(async () => null)).toBe('Come with this page.');
      expect(await line(async () => { throw new Error('offline'); })).toBe('Art and sound download in this browser.');
    } finally { dom.restore(); vi.unstubAllGlobals(); }
  });
  it('the Zero Hour card and the folder screen both say skirmish only, before anyone converts their copy', async () => {
    const { mountFrontDoor } = await import('../src/frontDoor/frontDoor');
    const { mountIntake } = await import('../src/intake/intake');
    const { installFakeDom } = await import('./theme2050/fakeDom');
    const dom = installFakeDom();
    Object.assign(document, { addEventListener: () => {}, removeEventListener: () => {}, createElementNS: (_: string, t: string) => document.createElement(t) });
    vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal('localStorage', store());
    try {
      const said = 'Skirmish against the AI only: no campaigns, Generals Challenge or multiplayer.';
      const door = document.createElement('div') as unknown as FakeElement;
      mountFrontDoor(door as unknown as HTMLElement, { search: '', navigate: () => {}, releaseBytes: async () => null });
      expect(door.querySelector('.fd-zh')?.textContent).toContain(said);
      const folder = document.createElement('div') as unknown as FakeElement;
      mountIntake({ parent: folder as unknown as HTMLElement, onInstalled: () => {} });
      expect(folder.textContent).toContain('Add your copy of Zero Hour');
      expect(folder.textContent).toContain(said);
    } finally { dom.restore(); vi.unstubAllGlobals(); }
  });
  it('the primary button is the game played last, and 2050 on a first visit', async () => {
    const { primaryGame } = await import('../src/frontDoor/frontDoor');
    expect(primaryGame(null)).toBe('2050');
    expect(primaryGame('zh')).toBe('zh');
    expect(primaryGame('2050')).toBe('2050');
  });
});
