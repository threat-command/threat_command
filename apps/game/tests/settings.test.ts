import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadColorOptions, saveColorOptions, loadKeyOverrides, saveKeyOverrides, loadSettings, saveAdaptiveQuality, saveAlternateMouse, saveDetail, saveDoubleClickGuard, saveGamma, saveRes, saveRetaliation, saveScrollSpeed, saveWasdCamera } from '../src/settings';

const store = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
};
afterEach(() => vi.unstubAllGlobals());

describe('settings (WASD camera)', () => {
  it('is on by default, remembers off, and remembers on again', () => {
    vi.stubGlobal('localStorage', store());
    expect(loadSettings().wasdCamera).toBe(true);
    saveWasdCamera(false);
    expect(loadSettings().wasdCamera).toBe(false);
    saveWasdCamera(true);
    expect(loadSettings().wasdCamera).toBe(true);
  });
  it('stays on when storage is blocked', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(loadSettings().wasdCamera).toBe(true);
    expect(() => saveWasdCamera(false)).not.toThrow();
  });
});

describe('settings (the options menu)', () => {
  it('start at EA defaults and keep every choice', () => {
    vi.stubGlobal('localStorage', store());
    expect(loadSettings()).toEqual({ wasdCamera: true, scrollSpeed: 50, gamma: 50, retaliation: true, doubleClickGuard: false, alternateMouse: true, detail: null, res: '', adaptiveQuality: true });
    saveScrollSpeed(96); saveGamma(90); saveRetaliation(false); saveDoubleClickGuard(true); saveAlternateMouse(true); saveDetail('low'); saveRes('1920x1080'); saveWasdCamera(false); saveAdaptiveQuality(false);
    expect(loadSettings()).toEqual({ wasdCamera: false, scrollSpeed: 96, gamma: 90, retaliation: false, doubleClickGuard: true, alternateMouse: true, detail: 'low', res: '1920x1080', adaptiveQuality: false });
    saveAdaptiveQuality(true);
    expect(loadSettings().adaptiveQuality).toBe(true);
  });
  it('clamps what it reads: scroll to the slider\'s 10..145, gamma to 0..100, and drops a resolution or detail it does not know', () => {
    const s = store();
    vi.stubGlobal('localStorage', s);
    s.setItem('gen.settings.scrollSpeed', '9999'); s.setItem('gen.settings.gamma', '-5'); s.setItem('gen.ui.res', 'huge'); s.setItem('gen.settings.detail', 'ultra');
    expect(loadSettings()).toMatchObject({ scrollSpeed: 145, gamma: 0, res: '', detail: null });
  });
  it('falls back to the defaults and never throws when storage is blocked', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(loadSettings()).toMatchObject({ scrollSpeed: 50, gamma: 50, retaliation: true, doubleClickGuard: false });
    expect(() => { saveGamma(10); saveRes(''); }).not.toThrow();
  });
});

describe('settings (key overrides, per game)', () => {
  it('round-trip per game, drop malformed entries, and clear on empty', () => {
    const st = store();
    vi.stubGlobal('localStorage', st);
    expect(loadKeyOverrides('2050')).toEqual({});
    saveKeyOverrides({ 'order.stop': ['x'] }, '2050');
    expect(st.getItem('gen.settings.keys.2050')).toBe('{"order.stop":["x"]}');
    expect(loadKeyOverrides('2050')).toEqual({ 'order.stop': ['x'] });
    expect(loadKeyOverrides('zh')).toEqual({});
    st.setItem('gen.settings.keys.zh', '{"a":["k"],"b":"k","c":[1]}');
    expect(loadKeyOverrides('zh')).toEqual({ a: ['k'] });
    st.setItem('gen.settings.keys.zh', 'not json');
    expect(loadKeyOverrides('zh')).toEqual({});
    saveKeyOverrides({}, '2050');
    expect(st.getItem('gen.settings.keys.2050')).toBeNull();
  });
});

describe('settings (colours, per game: K7)', () => {
  it('start standard with relation colours off, keep each game apart, and read anything unknown as standard', () => {
    const s = store();
    vi.stubGlobal('localStorage', s);
    expect(loadColorOptions('2050')).toEqual({ palette: 'standard', relations: false });
    saveColorOptions({ palette: 'safe', relations: true }, '2050');
    expect(loadColorOptions('2050')).toEqual({ palette: 'safe', relations: true });
    expect(s.getItem('gen.settings.palette.2050')).toBe('safe');
    expect(s.getItem('gen.settings.relationColors.2050')).toBe('1');
    // Zero Hour never sees the 2050 choice
    expect(loadColorOptions('zh')).toEqual({ palette: 'standard', relations: false });
    s.setItem('gen.settings.palette.2050', 'neon');
    expect(loadColorOptions('2050').palette).toBe('standard');
  });
});
