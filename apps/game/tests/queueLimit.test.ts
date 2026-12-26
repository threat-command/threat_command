// "Build queue size" in the game app: the remembered choice (localStorage, every access guarded) and the "queue is full" text that names the limit that applied.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadQueueLimit, rememberedQueue, saveQueueLimit } from '../src/settings';
import { reasonText } from '../src/ui/controlBar';

const store = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
};
afterEach(() => vi.unstubAllGlobals());

describe('the remembered build queue size', () => {
  it('is Original until a choice is saved, then comes back, and Original clears it', () => {
    vi.stubGlobal('localStorage', store());
    expect(loadQueueLimit()).toBeNull();
    expect(rememberedQueue()).toEqual({});
    saveQueueLimit(15);
    expect(loadQueueLimit()).toBe(15);
    expect(rememberedQueue()).toEqual({ queueLimit: 15 });
    saveQueueLimit(null);
    expect(loadQueueLimit()).toBeNull();
    expect(rememberedQueue()).toEqual({});
  });

  it('ignores a stored value that is not a limit', () => {
    const s = store();
    vi.stubGlobal('localStorage', s);
    for (const bad of ['0', '-4', '2.5', '1000', 'ten', '']) {
      s.setItem('gen.setup.queueLimit', bad);
      expect(loadQueueLimit()).toBeNull();
    }
  });

  it('works without storage: Original, and saving does not throw', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } });
    expect(loadQueueLimit()).toBeNull();
    expect(() => saveQueueLimit(20)).not.toThrow();
    expect(() => saveQueueLimit(null)).not.toThrow();
  });
});

describe('reasonText', () => {
  it('a full queue names the limit that applied', () => {
    expect(reasonText('queueFull', 15)).toBe('The queue is full (15 entries)');
    expect(reasonText('queueFull', 9)).toBe('The queue is full (9 entries)');
  });
  it('without a known limit it falls back to the plain text; other reasons ignore the limit', () => {
    expect(reasonText('queueFull')).toBe('The queue is full');
    expect(reasonText('cannotAfford', 15)).toBe('Not enough money');
  });
});
