// The computer's Interceptor shoots down projectiles, for each Argent side that fields it (Standard, Skyward, Hardlight, Netrunner). Real matches on a small generated map as `npm run balance`
// plays them: the Argent AI builds Interceptors from its own build order (tools/content/ai/build-orders/argent.json) and plays the match v the Null Directive, whose rockets and shells meet them.
// The point defence is the sim's own (combat/pointDefense.ts, `interceptorDefense`): the AI has nothing to decide, so what the test shows is that a built Interceptor of the computer spends
// missiles of its clip on enemy shells and missiles ("intercepted" counts the point-defence shots, `Weapon_InterceptorShot`). The same match twice gives the same hash and the same count.
import { describe, expect, it } from 'vitest';
import { playOne } from '../cli/balance/factionUse';
import type { Row } from '../cli/balance/factionUse';

const SIDES: { name: string; general: string; seed?: number }[] = [
  { name: 'Standard', general: '', seed: 2 }, // seed 1 meets no shell or missile since the Null Directive pass merged with the Fray and Kiln work (2026-12-18)
  { name: 'Skyward', general: 'skyward', seed: 2 }, // seed 1 meets no shell or missile since the Null Directive moves on legs and tracks: a match is chaotic in unit movement
  { name: 'Hardlight', general: 'hardlight' },
  { name: 'Netrunner', general: 'netrunner', seed: 2 }, // seed 1 meets no shell or missile since main's ally step-aside fix merged with the Null generals rework (2026-12-19); seeds 2 to 5 all do
];

const row = (general: string): Row => ({ id: 'interceptor', why: 'the Argent AI builds Interceptors and they shoot down projectiles', minutes: 10, ...(general === '' ? {} : { generals: { Argent: general } }), matches: [{ opponent: 'NullDirective', seed: 1 }] });

describe('the computer\'s Interceptor intercepts', () => {
  for (const { name, general, seed = 1 } of SIDES) {
    it(`${name}: an Interceptor the computer built shoots down a shell or missile`, async () => {
      const m = await playOne('Argent', row(general), { opponent: 'NullDirective', seed });
      const side = m.sides.find((s) => s.faction === 'Argent')!;
      expect(side.created['Interceptor'] ?? 0, 'Interceptors built').toBeGreaterThanOrEqual(1);
      expect(side.intercepted['Interceptor'] ?? 0, 'projectiles shot down').toBeGreaterThanOrEqual(1);
    }, 300_000);
  }

  it('is deterministic: the same match twice gives the same hash and the same number of interceptions', async () => {
    const a = await playOne('Argent', row('hardlight'), { opponent: 'NullDirective', seed: 1 });
    const b = await playOne('Argent', row('hardlight'), { opponent: 'NullDirective', seed: 1 });
    expect(b.hash).toBe(a.hash);
    expect(b.sides[0]!.intercepted).toEqual(a.sides[0]!.intercepted);
  }, 600_000);
});
