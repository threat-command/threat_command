// The challenge scenarios' stored setting and shipped words (docs/plans/challenges.md section 5): `gen.2050.challenges` in localStorage, and content/help/u2050/challenges.md against the definitions.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { helpBook } from '../../src/help/helpBook';
import { loadChallenges, saveChallenges } from '../../src/settings';
import { CHALLENGES } from '../../src/ui/theme2050/challenges/defs';
import { challengeWords } from '../../src/ui/theme2050/challenges/words';

describe('the stored setting', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const stub = (): Map<string, string> => {
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) });
    return map;
  };

  it('reads a fresh browser as empty, keeps what it is given under its own key, and drops a damaged value', () => {
    const map = stub();
    expect(loadChallenges()).toEqual({ v: 1, best: {} });
    const s = { v: 1 as const, best: { 'argent-clean-sweep': { medal: 'silver' as const, metric: 9, tick: 18000, at: 1 } } };
    saveChallenges(s);
    expect(map.get('gen.2050.challenges')).toBe('{"v":1,"best":{"argent-clean-sweep":{"medal":"silver","metric":9,"tick":18000,"at":1}}}');
    expect(loadChallenges()).toEqual(s);
    map.set('gen.2050.challenges', 'not json');
    expect(loadChallenges()).toEqual({ v: 1, best: {} });
  });

  it('survives blocked storage', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(loadChallenges()).toEqual({ v: 1, best: {} });
    expect(() => saveChallenges({ v: 1, best: {} })).not.toThrow();
  });
});

describe('the shipped words', () => {
  const clock = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  it('has a card for every challenge with all six parts, and the tier lines name the thresholds of the definition', async () => {
    const book = await helpBook();
    expect(book.problems).toEqual([]);
    for (const c of CHALLENGES) {
      const card = book.card(c.card);
      expect(card, c.id).toBeDefined();
      expect(card?.title, c.id).toBe(c.name);
      expect(card?.topic, c.id).toMatch(/^factions\//);
      const w = challengeWords(card?.text ?? '');
      for (const part of ['brief', 'setup', 'goal', 'bronze', 'silver', 'gold'] as const) expect(w[part].length, `${c.id} ${part}`).toBeGreaterThan(4);
      const g = c.goal;
      if (g.kind === 'winMetric') {
        const word = (n: number): string => (g.metric === 'brownoutSeconds' && n === 0 ? 'no time' : String(n));
        expect(w.silver, c.id).toContain(word(g.tiers[1]));
        expect(w.gold, c.id).toContain(word(g.tiers[2]));
      } else {
        expect(w.bronze, c.id).toContain(clock(g.tiersSeconds[0]));
        expect(w.silver, c.id).toContain(clock(g.tiersSeconds[1]));
        expect(w.gold, c.id).toContain(clock(g.tiersSeconds[2]));
      }
    }
  }, 60000);
});
