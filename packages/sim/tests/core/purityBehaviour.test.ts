// Behavioural purity (plan 5.5; mutation 1): run every synthetic scenario with the forbidden globals replaced by throwing
// functions. A call to Math.sin, Math.random, Date.now or a timer anywhere the scenarios execute fails the run with the name of
// the call. The static scan in purity.test.ts reads source text; this one catches what the code actually does.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { ComponentFactory } from '../../src';
import { compileContent, parseScenario, runScenario } from '../../src';
import type { ScenarioV0 } from '@threat-command/packs/sim';
import { miniParts, miniRuleset } from '../fixtures/miniEngine';

const MATH_FORBIDDEN = [
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
  'exp', 'expm1', 'log', 'log2', 'log10', 'log1p', 'pow', 'hypot', 'cbrt', 'random',
] as const;

type Slot = { owner: Record<string, unknown>; key: string; original: unknown };
let installed: Slot[] = [];

function install(): void {
  const throwing = (name: string) => () => {
    throw new Error(`forbidden call: ${name}`);
  };
  const targets: [Record<string, unknown>, string, string][] = [
    ...MATH_FORBIDDEN.map((n): [Record<string, unknown>, string, string] => [Math as unknown as Record<string, unknown>, n, `Math.${n}`]),
    [Date as unknown as Record<string, unknown>, 'now', 'Date.now'],
    [performance as unknown as Record<string, unknown>, 'now', 'performance.now'],
    [globalThis as unknown as Record<string, unknown>, 'setTimeout', 'setTimeout'],
    [globalThis as unknown as Record<string, unknown>, 'setInterval', 'setInterval'],
    [globalThis as unknown as Record<string, unknown>, 'queueMicrotask', 'queueMicrotask'],
  ];
  for (const [owner, key, name] of targets) {
    installed.push({ owner, key, original: owner[key] });
    owner[key] = throwing(name);
  }
}

function restore(): void {
  for (const s of installed) s.owner[s.key] = s.original;
  installed = [];
}

function underForbidden<T>(fn: () => T): T {
  install();
  try {
    return fn();
  } finally {
    restore();
  }
}

afterEach(restore);

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const fixtureScenarios = readdirSync(root)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ file: f, sc: parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV0 }))
  .filter(({ sc }) => sc.ruleset.pack === 'fixture:mini' && 'synthetic' in sc.map && sc.map.synthetic.kind === 'flat');

const content = compileContent(miniRuleset());
// the ruleset is for the m7 scenarios: they run on a private compile of it, with `overlay.apply` going through the applier, the diff and the in-place update under the same bans
const run = (sc: ScenarioV0) => runScenario(sc, { content, ruleset: miniRuleset(), parts: miniParts });

describe('purity, behavioural (mutation 1)', () => {
  it('covers at least the five fixture scenarios', () => {
    expect(fixtureScenarios.length).toBeGreaterThanOrEqual(5);
    expect(fixtureScenarios.map((s) => s.file)).toContain('determinism.json');
  });

  it.each(fixtureScenarios.map((s) => [s.file, s.sc] as const))('%s runs with every forbidden global throwing, and gives the same result', (_file, sc) => {
    const normal = run(sc);
    const guarded = underForbidden(() => run(sc));
    expect(guarded.finalHash).toBe(normal.finalHash);
    expect(guarded.hashes).toEqual(normal.hashes);
    expect(guarded.endTick).toBe(normal.endTick);
  }, 180_000); // stress-200 runs twice on the real engine; under a parallel full run it can pass 60 s

  it('the guard is live: each forbidden call throws its own name while installed, and everything is restored after', () => {
    const before = Math.sin(1);
    underForbidden(() => {
      for (const name of MATH_FORBIDDEN) expect(() => (Math as unknown as Record<string, () => number>)[name]!()).toThrow(`forbidden call: Math.${name}`);
      expect(() => Date.now()).toThrow('forbidden call: Date.now');
      expect(() => performance.now()).toThrow('forbidden call: performance.now');
      expect(() => setTimeout(() => {}, 1)).toThrow('forbidden call: setTimeout');
    });
    expect(Math.sin(1)).toBe(before);
    expect(typeof Date.now()).toBe('number');
  });

  it('a component that reintroduces Math.sin fails the scenario run naming the call', () => {
    const offender: ComponentFactory = {
      type: 'fixture.offender',
      phase: 'normal',
      status: 'partial',
      create: () => ({ type: 'fixture.offender', key: 'o', update: () => { Math.sin(1); return 1; }, writeHash: () => {} }),
    };
    const base = miniRuleset();
    const content2 = compileContent({ ...base, objects: base.objects.map((o) => (o.id === 'fx.Dummy' ? { ...o, components: [...(o.components ?? []), { key: 'x', type: 'fixture.offender', config: {} }] } : o)) });
    const sc = fixtureScenarios[0]!.sc;
    const parts = (map: Parameters<typeof miniParts>[0], c: Parameters<typeof miniParts>[1]) => {
      const p = miniParts(map, c);
      return { ...p, factories: [...p.factories, offender] };
    };
    expect(() => underForbidden(() => runScenario(sc, { content: content2, parts }))).toThrow('forbidden call: Math.sin');
    // The same run without the guard is fine, so the failure is the guard's doing.
    expect(() => runScenario(sc, { content: content2, parts })).not.toThrow();
  });
});
