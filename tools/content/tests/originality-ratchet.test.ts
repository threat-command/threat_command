// The ratchet (tools/content/tests/originality-ratchet.json): no Zero Hour copying count may rise above the number committed there (docs/plans/2050-faction-identity.md section 10).
// The originality counts need no Zero Hour data. The roster-map counts need a local rules import and are skipped without one.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ZH_RULES, originality, repoInput, type FindingKind } from '../originality';
import { repoRosterInput, rosterMap, type Line } from '../roster-map';
import { REPO } from './helpers';

interface Ratchet {
  originality: Record<FindingKind, number>;
  rosterMap: {
    twins: Record<'argent' | 'kiln' | 'fray', number>;
    rankGates: number;
    preservedEdges: number;
    powers: Record<'argent' | 'kiln' | 'fray' | 'nullDirective', number>;
    upgradeMatches: Record<'argent' | 'kiln' | 'fray', number>;
  };
}
const ratchet = JSON.parse(readFileSync(join(REPO, 'tools/content/tests/originality-ratchet.json'), 'utf8')) as Ratchet;
const per = (ls: readonly Line[], f: string): number => ls.filter((l) => l.faction === f).length;

describe('the originality ratchet', () => {
  it('holds a whole number for every count', () => {
    const numbers = (v: unknown): number[] => (typeof v === 'number' ? [v] : typeof v === 'object' && v !== null ? Object.values(v).flatMap(numbers) : []);
    const all = numbers(ratchet);
    expect(all.length).toBe(5 + 3 + 1 + 1 + 4 + 3);
    expect(all.filter((n) => !Number.isInteger(n) || n < 0)).toEqual([]);
  });

  it('no originality finding count is above the ratchet', () => {
    const findings = originality(repoInput(null));
    const counts = Object.fromEntries((Object.keys(ratchet.originality) as FindingKind[]).map((k) => [k, findings.filter((f) => f.kind === k).length])) as Record<FindingKind, number>;
    for (const k of Object.keys(ratchet.originality) as FindingKind[]) expect(counts[k], `${k} findings (ratchet ${ratchet.originality[k]})`).toBeLessThanOrEqual(ratchet.originality[k]);
  });

  it('the checker would fail a rise: one more component finding is above the ratchet', () => {
    const real = repoInput(null);
    const extra = originality({ ...real, objects: [...real.objects, { id: 'u2050.Extra', components: [{ type: 'horde' }] }] });
    expect(extra.filter((f) => f.kind === 'component').length).toBeGreaterThan(ratchet.originality.component);
  });
});

describe.skipIf(!existsSync(join(DEFAULT_ZH_RULES, 'zh-rules/rules/objects.json')))('the roster-map ratchet, on a local Zero Hour import', () => {
  it('no roster-map count is above the ratchet', () => {
    // built inside the test: a skipped describe still runs its body, and with no import there is no input
    const r = rosterMap(repoRosterInput(DEFAULT_ZH_RULES)!);
    const m = ratchet.rosterMap;
    for (const f of ['argent', 'kiln', 'fray'] as const) {
      expect(per(r.twins, f), `${f} twins`).toBeLessThanOrEqual(m.twins[f]);
      expect(per(r.upgrades, f), `${f} upgrade matches`).toBeLessThanOrEqual(m.upgradeMatches[f]);
      expect(per(r.powers, f), `${f} powers`).toBeLessThanOrEqual(m.powers[f]);
    }
    expect(per(r.powers, 'nullDirective'), 'nullDirective powers').toBeLessThanOrEqual(m.powers.nullDirective);
    expect(r.powers.length, 'powers in all').toBeLessThanOrEqual(m.powers.argent + m.powers.kiln + m.powers.fray + m.powers.nullDirective);
    expect(r.rankGates.length, 'rank gates').toBeLessThanOrEqual(m.rankGates);
    expect(r.preservedEdges.length, 'preserved edges').toBeLessThanOrEqual(m.preservedEdges);
  });
});
