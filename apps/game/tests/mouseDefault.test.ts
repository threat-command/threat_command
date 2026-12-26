import { afterEach, describe, expect, it, vi } from 'vitest';
import { alternateMouseDefault, optionDefaultsOf } from '@threat-command/client/ui/optionsModel';
import { loadSettings, saveAlternateMouse } from '../src/settings';

const store = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
};
afterEach(() => vi.unstubAllGlobals());

describe('the mouse model is per game; right click orders by default in both games (solar.io, 2026-10-23)', () => {
  it('defaults to the alternate model (right click orders) in 2050 and in zh', () => {
    vi.stubGlobal('localStorage', store());
    expect(loadSettings('2050').alternateMouse).toBe(true);
    expect(loadSettings('zh').alternateMouse).toBe(true);
    expect(alternateMouseDefault('2050')).toBe(true);
    expect(alternateMouseDefault('zh')).toBe(true);
    expect(optionDefaultsOf('2050').alternateMouse).toBe(true);
    expect(optionDefaultsOf('zh').alternateMouse).toBe(true);
  });
  it('lets a saved choice win in each game, and keeps the games independent', () => {
    vi.stubGlobal('localStorage', store());
    saveAlternateMouse(false, '2050');
    expect(loadSettings('2050').alternateMouse).toBe(false);
    expect(loadSettings('zh').alternateMouse).toBe(true); // 2050's choice did not flip zh
    saveAlternateMouse(false, 'zh');
    expect(loadSettings('zh').alternateMouse).toBe(false);
    saveAlternateMouse(true, 'zh');
    expect(loadSettings('zh').alternateMouse).toBe(true);
    expect(loadSettings('2050').alternateMouse).toBe(false); // zh's choice did not flip 2050
    saveAlternateMouse(true, '2050'); saveAlternateMouse(false, 'zh');
    expect(loadSettings('2050').alternateMouse).toBe(true);
    expect(loadSettings('zh').alternateMouse).toBe(false);
  });
  it('ignores the key earlier versions wrote (it mostly held EA\'s old default), so Zero Hour starts on right-click orders', () => {
    const s = store();
    vi.stubGlobal('localStorage', s);
    s.setItem('gen.settings.alternateMouse', '0');
    expect(loadSettings('zh').alternateMouse).toBe(true);
    expect(loadSettings('2050').alternateMouse).toBe(true);
  });
});
