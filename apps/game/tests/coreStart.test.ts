// The page's first decisions (main.ts), before the App and its menu exist: whether the background download starts (UI-D5: only for a player who chose it, never before the terms), and the
// two pages shown in place of the game, for a missing mouse and for a browser with no 3D graphics.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { coreDownloadWanted } from '../src/content/coreWanted';
import { gameUrl } from '../src/frontDoor/route';

const started = vi.fn(async () => {});
const stopped = vi.fn((_parent: unknown, _why: string): Promise<void> => new Promise(() => {}));
const appAsked = vi.fn();

interface Visitor { choice?: 'all' | 'play'; terms?: string; width?: number; coarse?: boolean; no3d?: boolean; blocked?: boolean; anyway?: boolean }
/** A player who accepted the terms and chose to download everything, on a computer. */
const PLAYER: Visitor = { choice: 'all', terms: '1' };

/** Runs main.ts on a URL. The App's chunk never arrives, so whatever happens here happens before there is an App or a menu. */
async function boot(search: string, who: Visitor = PLAYER): Promise<void> {
  vi.resetModules();
  started.mockClear(); stopped.mockClear(); appAsked.mockClear();
  const noop = (): void => {};
  vi.doMock('../src/content/coreBoot', () => ({ startCoreDownload: started }));
  vi.doMock('../src/app', () => { appAsked(); return new Promise(() => {}); });
  vi.doMock('../src/flight', () => ({ installFlight: noop, flight: () => null }));
  vi.doMock('../src/report/reporter', () => ({ installReporter: noop, autoReport: noop }));
  vi.doMock('../src/ui/devChrome', () => ({ installDevChrome: noop }));
  vi.doMock('../src/ui/fullscreen', () => ({ installFullscreenKey: noop }));
  vi.doMock('../src/boot/bootGate', () => ({ bootGate: { begin: noop, progress: noop, shellVisible: noop } }));
  vi.doMock('../src/boot/stopPage', () => ({ showStop: stopped }));
  vi.doMock('../src/frontDoor/frontDoor', () => ({ mountFrontDoor: noop }));
  const kept = new Map<string, string>([...(who.choice === undefined ? [] : [['gen.2050.downloads', who.choice] as const]), ...(who.terms === undefined ? [] : [['gen.settings.terms.accepted', who.terms] as const])]);
  const tab = new Map<string, string>(who.anyway === true ? [['gen.anyway', '1']] : []);
  const storage = (m: Map<string, string>) => ({ getItem: (k: string) => { if (who.blocked === true) throw new Error('blocked'); return m.get(k) ?? null; }, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
  vi.stubGlobal('localStorage', storage(kept));
  vi.stubGlobal('sessionStorage', storage(tab));
  vi.stubGlobal('location', { search, assign: noop });
  vi.stubGlobal('document', { getElementById: () => ({}), body: {}, createElement: () => ({ getContext: () => (who.no3d === true ? null : { getExtension: () => null }) }) });
  vi.stubGlobal('window', { addEventListener: noop, setTimeout: noop, innerWidth: who.width ?? 1440, matchMedia: () => ({ matches: who.coarse === true }) });
  void import('../src/main');
  // started: wait for it; not started: give main.ts the same time it took to start above
  await vi.waitFor(() => { expect(started).toHaveBeenCalled(); }, { timeout: 3000 }).catch(() => {});
}

describe('when the core download starts', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('starts on the page Play 2050 opens, with no App or menu yet, for a player who chose to download everything', async () => {
    await boot(gameUrl('', '2050'));
    expect(started).toHaveBeenCalledOnce();
    expect(stopped).not.toHaveBeenCalled();
  }, 30_000);

  it('does not start for a new player, one who downloads as they play, before the terms in force are accepted, or in a browser that remembers nothing', async () => {
    const visitors: [string, Visitor][] = [
      ['a first visit', {}], ['terms accepted, not asked yet', { terms: '1' }], ['downloads as they play', { terms: '1', choice: 'play' }],
      ['chose, but the terms are not accepted', { choice: 'all' }], ['chose, but the terms are newer', { choice: 'all', terms: '0' }], ['storage blocked', { ...PLAYER, blocked: true }],
    ];
    for (const [name, who] of visitors) {
      await boot(gameUrl('', '2050'), who);
      expect(appAsked, name).toHaveBeenCalled(); // the game did open
      expect(started, name).not.toHaveBeenCalled();
    }
  }, 60_000);

  it('does not start on the front door, in Zero Hour or in the map editor', async () => {
    for (const search of ['', '?game=zh', '?game=2050&editor=new']) {
      await boot(search);
      expect(started, search).not.toHaveBeenCalled();
    }
  }, 30_000);

  it('is not wanted by a direct match start', () => {
    const player = { choice: 'all', terms: '1' } as const;
    expect(coreDownloadWanted('?game=2050', player)).toBe(true);
    for (const s of ['?game=2050&mapseed=4', '?game=2050&mapcore=redcut', '?game=2050&scenario=x', '?game=2050&content=bundled']) expect(coreDownloadWanted(s, player), s).toBe(false);
    // an automated page never shows the terms, so it cannot have accepted them
    expect(coreDownloadWanted('?game=2050&qa=x', { choice: 'all', terms: null })).toBe(true);
  });
});

describe('the page in place of the game', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('a phone is told the game needs a mouse and keyboard, and neither the game nor any download is asked for', async () => {
    for (const phone of [{ width: 390 }, { width: 1024, coarse: true }]) {
      await boot('?game=2050', { ...PLAYER, ...phone });
      expect(stopped.mock.calls.map((c) => c[1])).toEqual(['mouse']);
      expect([started.mock.calls.length, appAsked.mock.calls.length]).toEqual([0, 0]);
    }
  }, 30_000);

  it('a player who went on without a mouse is not asked again in that tab, and a computer or an automated page never is', async () => {
    for (const [search, who] of [['?game=2050', { ...PLAYER, width: 390, anyway: true }], ['?game=2050', PLAYER], ['?game=2050&qa=x', { ...PLAYER, width: 390 }]] as const) {
      await boot(search, who);
      expect(stopped).not.toHaveBeenCalled();
      expect(appAsked).toHaveBeenCalled();
    }
  }, 30_000);

  it('a browser with no 3D graphics is told so, on a phone too, with nothing of the game asked for; the front door needs none', async () => {
    for (const [search, who] of [['?game=2050', {}], ['?game=zh', {}], ['?game=2050', { width: 390 }]] as const) {
      await boot(search, { ...PLAYER, ...who, no3d: true });
      expect(stopped.mock.calls.map((c) => c[1]), search).toEqual(['graphics']);
      expect([started.mock.calls.length, appAsked.mock.calls.length]).toEqual([0, 0]);
    }
    await boot('', { ...PLAYER, no3d: true });
    expect(stopped).not.toHaveBeenCalled();
  }, 30_000);
});
