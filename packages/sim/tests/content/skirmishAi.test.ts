// `compileSkirmishAi`: a gen.rules/3 `skirmishAi` entry to the sim's `SkirmishAiDef`, including the eight team keys WP-C's importer carries (onDestroyed, onIdle, enemySighted,
// allClear, onUnitDestroyed, attackCommonTarget, destroyedThreshold, singleton). The real-data case reads the stock pack (GEN_PACKS) and pins literal counts read off the file.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileSkirmishAi } from '../../src/content/skirmishAi';
import type { SkirmishAiInput } from '../../src/content/skirmishAi';
import { realPacks } from '../../../../tests/realData';

const team = (name: string, over: Record<string, unknown> = {}) => ({
  name, units: [{ template: 'fx.Ranger', min: 1, max: 2 }], priority: 5, successIncrease: 1, failureDecrease: 1, maxInstances: 2, productionCondition: null, onCreate: null,
  genericHooks: [], initialIdleFrames: 30, autoReinforce: false, recruitable: true, executeActionsOnCreate: false, aggressiveness: 0, ...over,
});
const entry = (teams: unknown[]): SkirmishAiInput => ({
  id: 'fx.AiUsa', sideInfo: { gatherers: { easy: 1, normal: 2, hard: 3 }, baseDefense: null, skillSets: [] }, buildList: [], teams: teams as SkirmishAiInput['teams'], scripts: [],
  objectLists: [], attackPrioritySets: [], unsupported: [],
});

describe('the team keys carried through', () => {
  it('copies each of the eight keys onto the AiTeamDef', () => {
    const got = compileSkirmishAi([entry([team('T', {
      onDestroyed: 'D', onIdle: 'I', enemySighted: 'S', allClear: 'C', onUnitDestroyed: 'U', attackCommonTarget: true, destroyedThreshold: 0.75, singleton: true,
    })])]).get('fx.AiUsa')?.teams[0];
    expect(got).toMatchObject({ onDestroyed: 'D', onIdle: 'I', enemySighted: 'S', allClear: 'C', onUnitDestroyed: 'U', attackCommonTarget: true, destroyedThreshold: 0.75, singleton: true });
  });

  it('a pack written before the keys existed compiles to EA\'s "unset" values', () => {
    const got = compileSkirmishAi([entry([team('T')])]).get('fx.AiUsa')?.teams[0];
    expect(got).toMatchObject({ onDestroyed: null, onIdle: null, enemySighted: null, allClear: null, onUnitDestroyed: null, attackCommonTarget: false, destroyedThreshold: 0, singleton: false });
  });
});

const real = realPacks({ label: 'stock skirmishAi rules', need: ['zh-rules/rules/skirmishAi.json'] });
const PACKS = real.dir;
const file = join(PACKS, 'zh-rules', 'rules', 'skirmishAi.json');
const haveReal = existsSync(file);

describe.skipIf(!haveReal && process.env.GEN_REAL_REQUIRED !== '1')('the stock pack', () => {
  it('China\'s and America\'s compiled teams carry the keys exactly as the pack holds them (literal counts read off zh.FactionChina: 71 onDestroyed, 6 onIdle, 61 attackCommonTarget, 1 singleton, 115 thresholds)', () => {
    expect(haveReal, `no pack at ${file}`).toBe(true);
    const raw = (JSON.parse(readFileSync(file, 'utf8')) as { entries: SkirmishAiInput[] }).entries;
    const compiled = compileSkirmishAi(raw);
    const count = (id: string, f: (t: { onDestroyed: string | null; onIdle: string | null; attackCommonTarget: boolean; singleton: boolean; destroyedThreshold: number }) => boolean): number =>
      (compiled.get(id)?.teams ?? []).filter(f).length;
    expect(count('zh.FactionChina', (t) => t.onDestroyed !== null)).toBe(71);
    expect(count('zh.FactionChina', (t) => t.onIdle !== null)).toBe(6);
    expect(count('zh.FactionChina', (t) => t.attackCommonTarget)).toBe(61);
    expect(count('zh.FactionChina', (t) => t.singleton)).toBe(1);
    expect(count('zh.FactionChina', (t) => t.destroyedThreshold > 0)).toBe(115);
    for (const e of raw) {
      const teams = compiled.get(e.id)?.teams ?? [];
      expect(teams.length).toBe(e.teams.length);
      e.teams.forEach((t, i) => {
        const c = teams[i];
        expect([c?.onDestroyed, c?.onIdle, c?.attackCommonTarget, c?.destroyedThreshold, c?.singleton]).toEqual([t.onDestroyed ?? null, t.onIdle ?? null, t.attackCommonTarget ?? false, t.destroyedThreshold ?? 0, t.singleton ?? false]);
      });
    }
  });
});
