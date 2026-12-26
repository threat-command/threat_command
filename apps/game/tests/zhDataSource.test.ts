// "Play from this server's install" (the Zero Hour bypass): the remembered choice, the decision every start makes from it, the front door's controls (shown only when the server has
// the data, pressing goes in with the server's copy, "use my own install instead" turns it off again) and the mod app reading the same source.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DATA_KEY, setZhDataChoice, skipsServerData, useServerData, zhDataChoice } from '../src/frontDoor/dataSource';
import { gameUrl, routeOf } from '../src/frontDoor/route';
import { SERVER_BUTTON_LABEL, createZhSource } from '../src/frontDoor/zhSource';
import { FakeElement, installFakeDom } from './theme2050/fakeDom';

const devRules = vi.hoisted(() => ({ calls: 0, answer: { kind: 'ok', files: {}, source: 'dev-data', label: 'Dev data (GEN_ZH_DATA)' } as { kind: string } }));
vi.mock('../src/mod/devRules', () => ({ loadDevRules: () => { devRules.calls++; return Promise.resolve(devRules.answer); } }));
vi.mock('../src/mod/storedRules', () => ({ loadStoredRules: () => Promise.resolve({ kind: 'no-install', devData: false }) }));

const store = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m } as unknown as Storage & { m: Map<string, string> };
};
const q = (s: string) => new URLSearchParams(s);

describe('the remembered choice', () => {
  it('round-trips, is cleared by null, and ignores a value it does not know', () => {
    const s = store();
    expect(zhDataChoice(s)).toBeNull();
    setZhDataChoice('server', s);
    expect(s.m.get(DATA_KEY)).toBe('server');
    expect(zhDataChoice(s)).toBe('server');
    setZhDataChoice('own', s);
    expect(zhDataChoice(s)).toBe('own');
    setZhDataChoice(null, s);
    expect(s.m.has(DATA_KEY)).toBe(false);
    expect(zhDataChoice(store({ [DATA_KEY]: 'banana' }))).toBeNull();
  });
  it('a choice stored under the old key still reads, moves to the new key, and is cleared with it', () => {
    const s = store({ 'gen.zh.data': 'own' });
    expect(zhDataChoice(s)).toBe('own');
    expect(s.m.get(DATA_KEY)).toBe('own');
    expect(s.m.has('gen.zh.data')).toBe(false);
    const t = store({ 'gen.zh.data': 'banana' });
    expect(zhDataChoice(t)).toBeNull();
    const u = store({ 'gen.zh.data': 'server' });
    setZhDataChoice(null, u);
    expect(zhDataChoice(u)).toBeNull();
  });
  it('blocked storage reads as no choice and never throws', () => {
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } } as unknown as Storage;
    expect(zhDataChoice(blocked)).toBeNull();
    expect(() => setZhDataChoice('server', blocked)).not.toThrow();
    expect(() => setZhDataChoice(null, blocked)).not.toThrow();
  });
});

describe('which source a Zero Hour start reads', () => {
  it('unset keeps today: the server copy exactly when the endpoint answers', () => {
    expect(useServerData(q('game=zh'), true, null)).toBe(true);
    expect(useServerData(q('game=zh'), false, null)).toBe(false);
  });
  it('a remembered "server" still needs the endpoint to answer (otherwise the player\'s own install)', () => {
    expect(useServerData(q('game=zh'), true, 'server')).toBe(true);
    expect(useServerData(q('game=zh'), false, 'server')).toBe(false);
  });
  it('a remembered "own" turns the server copy off, and also skips the probe', () => {
    expect(useServerData(q('game=zh'), true, 'own')).toBe(false);
    expect(skipsServerData(q('game=zh'), 'own')).toBe(true);
    expect(skipsServerData(q('game=zh'), 'server')).toBe(false);
    expect(skipsServerData(q('game=zh'), null)).toBe(false);
  });
  it('explicit URL parameters win over what was remembered', () => {
    expect(useServerData(q('dev-data=1'), false, 'own')).toBe(true);
    expect(skipsServerData(q('dev-data=1'), 'own')).toBe(false);
    expect(useServerData(q('data=store'), true, 'server')).toBe(false);
    expect(skipsServerData(q('data=store&dev-data=1'), null)).toBe(true);
  });
});

describe('the front door controls', () => {
  const press = (el: FakeElement): void => el.fire('click', { stopPropagation() {} });

  it('shows the button only after the probe answers, and hides everything where the server has no data', async () => {
    const dom = installFakeDom();
    try {
      const yes = createZhSource({ probe: () => Promise.resolve(true), play: () => undefined, storage: store() });
      const b = yes.button as unknown as FakeElement;
      expect(b.hidden).toBe(true); // nothing before the probe has answered
      expect(await yes.refresh()).toBe(true);
      expect(b.hidden).toBe(false);
      expect(b.textContent).toBe(SERVER_BUTTON_LABEL);
      expect((yes.note as unknown as FakeElement).hidden).toBe(false);
      for (const probe of [() => Promise.resolve(false), () => Promise.reject(new Error('network'))]) {
        const no = createZhSource({ probe, play: () => undefined, storage: store() });
        expect(await no.refresh()).toBe(false);
        expect((no.button as unknown as FakeElement).hidden).toBe(true);
        expect((no.note as unknown as FakeElement).hidden).toBe(true);
        expect((no.back as unknown as FakeElement).hidden).toBe(true);
      }
    } finally { dom.restore(); }
  });

  it('pressing it remembers the server copy and starts Zero Hour, which then reads the server with no URL parameter', async () => {
    const dom = installFakeDom();
    try {
      const s = store();
      const started: string[] = [];
      const c = createZhSource({ probe: () => Promise.resolve(true), play: () => started.push(gameUrl('', 'zh')), storage: s });
      await c.refresh();
      press(c.button as unknown as FakeElement);
      expect(started).toEqual(['?game=zh']);
      expect(zhDataChoice(s)).toBe('server');
      // the page that URL opens: the route is Zero Hour and the start reads the server's copy, with nothing added to the URL
      expect(routeOf(started[0]!)).toEqual({ kind: 'game', game: 'zh', explicit: true });
      expect(useServerData(q(started[0]!), true, zhDataChoice(s))).toBe(true);
      expect((c.back as unknown as FakeElement).hidden).toBe(false);
      expect(c.button.classList.contains('fd-btn-primary')).toBe(true);
    } finally { dom.restore(); }
  });

  it('"Use my own install instead" and the card\'s own-install button turn the server copy off again', async () => {
    const dom = installFakeDom();
    try {
      const s = store({ [DATA_KEY]: 'server' });
      const c = createZhSource({ probe: () => Promise.resolve(true), play: () => undefined, storage: s });
      await c.refresh();
      expect((c.back as unknown as FakeElement).hidden).toBe(false);
      press(c.back as unknown as FakeElement);
      expect(zhDataChoice(s)).toBe('own');
      expect(useServerData(q('game=zh'), true, zhDataChoice(s))).toBe(false);
      expect((c.back as unknown as FakeElement).hidden).toBe(true);
      expect(c.button.classList.contains('fd-btn-primary')).toBe(false);
      // and the server button brings it back
      press(c.button as unknown as FakeElement);
      expect(zhDataChoice(s)).toBe('server');
      // choosing one's own install through the card's own button is remembered where the server has data ...
      c.ownInstallChosen();
      expect(zhDataChoice(s)).toBe('own');
      // ... and is left alone where it has none (nothing to override, nothing to remember)
      const s2 = store();
      const none = createZhSource({ probe: () => Promise.resolve(false), play: () => undefined, storage: s2 });
      await none.refresh();
      none.ownInstallChosen();
      expect(zhDataChoice(s2)).toBeNull();
    } finally { dom.restore(); }
  });
});

describe('the mod app reads the same source', () => {
  afterEach(() => { vi.unstubAllGlobals(); devRules.calls = 0; devRules.answer = { kind: 'ok', files: {}, source: 'dev-data', label: 'Dev data (GEN_ZH_DATA)' }; });
  const zhSet = async () => (await import('../src/content/manifests')).knownGames().get('zh') as never;

  it('with the server copy remembered, no ?dev-data=1 is needed', async () => {
    vi.stubGlobal('localStorage', store({ [DATA_KEY]: 'server' }));
    const { loadRules } = await import('../src/mod/sources');
    const r = await loadRules(await zhSet(), q('game=zh'));
    expect(r.kind).toBe('ok');
    expect(devRules.calls).toBe(1);
  });
  it('with nothing remembered, or "own", the dev endpoint is not touched', async () => {
    const { loadRules } = await import('../src/mod/sources');
    for (const init of [{}, { [DATA_KEY]: 'own' }]) {
      vi.stubGlobal('localStorage', store(init));
      const r = await loadRules(await zhSet(), q('game=zh'));
      expect(r.kind).toBe('no-install');
    }
    expect(devRules.calls).toBe(0);
  });
  it('a remembered server copy that no longer answers falls back to the browser\'s own install', async () => {
    devRules.answer = { kind: 'no-install' };
    vi.stubGlobal('localStorage', store({ [DATA_KEY]: 'server' }));
    const { loadRules } = await import('../src/mod/sources');
    expect((await loadRules(await zhSet(), q('game=zh'))).kind).toBe('no-install');
    expect(devRules.calls).toBe(1);
  });
});
