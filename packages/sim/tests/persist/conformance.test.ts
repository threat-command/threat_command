// Save/load stage 2, the checkpoint conformance check in-process (docs/plans/save-load.md section 10, decision SL-D11). Every synthetic scenario (the fixture
// engines; the Zero Hour, 2050, native and map-kit scenarios need their packs and run through the CLI: `npm run scenario -- <dir> --checkpoint 4`) is run with
// checkpoints at four ticks: each checkpoint goes through JSON, a second world is built from the same setup and restored from it, and the two must agree on the
// world and controller hashes and the whole state graph; then the restored world runs beside the original for 300 ticks with the same commands and every tick's
// hashes must agree, and the graphs again at the end. The mutation tests drop one field of one component from the checkpoint and require the check to fail
// naming that component: the proof that a forgotten field cannot pass.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioV2 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario } from '../../src';
import type { CheckpointCheck, CheckpointConformance, EnginePartsProvider, RulesetInput } from '../../src';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const scenarios = readdirSync(root).filter((f) => f.endsWith('.json')).sort().map((f) => ({ file: f, sc: parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV2 }));

const engines = new Map<string, Promise<{ ruleset: () => RulesetInput; parts: EnginePartsProvider }>>();
const engineOf = (pack: string): Promise<{ ruleset: () => RulesetInput; parts: EnginePartsProvider }> => {
  const name = pack.slice('fixture:'.length);
  let e = engines.get(name);
  if (e === undefined) {
    e = import(pathToFileURL(fileURLToPath(new URL(`../fixtures/${name}Engine.ts`, import.meta.url))).href).then((m: Record<string, unknown>) => ({
      ruleset: m[`${name}Ruleset`] as () => RulesetInput,
      parts: m[`${name}Parts`] as EnginePartsProvider,
    }));
    engines.set(name, e);
  }
  return e;
};
const content = new Map<string, ReturnType<typeof compileContent>>();

/** The CLI's ticks: the first tick, then spread over the run. */
const ticksOf = (max: number, n = 4): number[] => [...new Set([1, ...Array.from({ length: n - 1 }, (_, i) => Math.max(2, Math.round(max * (0.1 + (0.8 * i) / (n - 2)))))])].filter((t) => t <= max);

async function conform(sc: ScenarioV2, omit?: CheckpointConformance['omit'], continueTicks = 300): Promise<{ checks: CheckpointCheck[]; ok: boolean }> {
  const { ruleset, parts } = await engineOf(sc.ruleset.pack);
  const key = sc.ruleset.pack;
  if (!content.has(key)) content.set(key, compileContent(ruleset()));
  const checks: CheckpointCheck[] = [];
  const r = runScenario(sc, {
    content: content.get(key) as ReturnType<typeof compileContent>, ruleset: ruleset(), parts,
    checkpoints: { ticks: ticksOf(sc.run.maxTicks), continueTicks, ...(omit === undefined ? {} : { omit }), onResult: (c) => checks.push(c) },
  });
  return { checks, ok: r.ok };
}

/** A mutation: the checkpoint leaves out `field` of every component of `type` (or of its `$state` record). */
const omitOf = (type: string, field: string): CheckpointConformance['omit'] => {
  const records = new WeakSet<object>();
  return {
    field,
    match(v: object): boolean {
      const c = v as { type?: unknown; writeHash?: unknown; $state?: unknown };
      if (c.type === type && typeof c.writeHash === 'function') {
        if (typeof c.$state === 'object' && c.$state !== null) records.add(c.$state);
        return true;
      }
      return records.has(v);
    },
  };
};

describe('checkpoint conformance: every synthetic scenario', () => {
  it('finds every committed synthetic scenario, each on a fixture engine', () => {
    expect(scenarios.length).toBeGreaterThan(160);
    expect(scenarios.every((s) => s.sc.ruleset.pack.startsWith('fixture:'))).toBe(true);
  });

  it.each(scenarios.map((s) => [s.file, s.sc] as const))('%s: restored at four ticks, hash for hash and state for state', async (_f, sc) => {
    const { checks, ok } = await conform(sc);
    expect(ok).toBe(true); // the scenario's own expectations and recorded hashes still hold with the checkpoints taken
    expect(checks.length).toBeGreaterThan(0); // not vacuous: at least the first-tick checkpoint ran
    expect(checks.filter((c) => !c.ok).map((c) => `tick ${c.tick}: ${c.failure} at ${c.at}: ${c.detail}`)).toEqual([]);
  });
});

describe('checkpoint conformance: a forgotten field fails, naming the component', () => {
  const byId = (id: string): ScenarioV2 => (scenarios.find((s) => s.sc.id === id) as { sc: ScenarioV2 }).sc;

  it('a hashed field (body.active health): the restored world hashes differently, and the state difference names body.active.health', async () => {
    const { checks } = await conform(byId('synthetic.attack-move'), omitOf('body.active', 'health'), 30);
    const bad = checks.filter((c) => !c.ok);
    expect(bad.length).toBeGreaterThan(0);
    expect(bad[0]?.failure).toBe('hash');
    expect(bad[0]?.detail).toMatch(/components\[\d+\]\(body\.active\)\.health/);
  });

  it('an unhashed timer (the EMP pulse\'s dieTick): the hashes agree at the restore, the state check names emp.$state.dieTick', async () => {
    const { checks } = await conform(byId('synthetic.m6b-a-emp-pulse'), omitOf('emp', 'dieTick'), 30);
    const bad = checks.filter((c) => !c.ok);
    expect(bad.length).toBeGreaterThan(0);
    expect(bad[0]?.failure).toBe('state');
    expect(bad[0]?.detail).toMatch(/\(emp\)\.\$state\.dieTick/);
  });

  it('the A* scratch (AStar.parent): the checkpoint holds the current search, so leaving the array out fails naming the path', async () => {
    const omit: CheckpointConformance['omit'] = { field: 'parent', match: (v: object) => v.constructor?.name === 'AStar' };
    const { checks } = await conform(byId('synthetic.attack-move'), omit, 30);
    const bad = checks.filter((c) => !c.ok);
    expect(bad.length).toBeGreaterThan(0);
    expect(bad[0]?.detail).toMatch(/services\.pathfinder\.\$state1?\.searcher\.parent|searcher\.parent/);
  });

  // Campaign (docs/plans/campaign.md section 6): the director's record and the mission's state hang off the kernel record, so a checkpoint that leaves either out fails by name.
  // `isKernel` recognises the kernel record by two of its fields.
  const isKernel = (v: object): boolean => 'previousEvents' in v && 'byName' in v && 'controllers' in v;

  it('a checkpoint missing the director\'s state (kernel.director): the controllers hash differs at the restore, and the state difference names kernel.director', async () => {
    const { checks } = await conform(byId('synthetic.mission-win'), { field: 'director', match: isKernel }, 30);
    const bad = checks.filter((c) => !c.ok);
    expect(bad.length).toBeGreaterThan(0);
    expect(bad[0]?.failure).toBe('controllers');
    expect(bad[0]?.detail).toMatch(/root\.kernel\.director/);
  });

  it('a checkpoint missing the mission\'s state (kernel.mission): the world hash differs at the restore, and the state difference names kernel.mission', async () => {
    const { checks } = await conform(byId('synthetic.mission-win'), { field: 'mission', match: isKernel }, 30);
    const bad = checks.filter((c) => !c.ok);
    expect(bad.length).toBeGreaterThan(0);
    expect(bad[0]?.failure).toBe('hash');
    expect(bad[0]?.detail).toMatch(/root\.kernel\.mission/);
  });

  // Campaign T1: the started timers are part of `ws.mission`. A checkpoint that leaves them out fails at the restore (the hash folds them in, behind a tag), naming the field.
  const isMissionState = (v: object): boolean => 'objectives' in v && 'teams' in v && 'ended' in v && 'timers' in v;

  it('a checkpoint missing the mission\'s timers (kernel.mission.timers): the world hash differs at the restore, and the state difference names kernel.mission.timers', async () => {
    const { checks } = await conform(byId('synthetic.mission-timers'), { field: 'timers', match: isMissionState }, 30);
    const bad = checks.filter((c) => !c.ok);
    expect(bad.length).toBeGreaterThan(0);
    expect(bad[0]?.failure).toBe('hash');
    expect(bad[0]?.detail).toMatch(/root\.kernel\.mission\.timers/);
  });

  // Campaign act 4 E1 (docs/plans/campaign-act4.md section 5): a checkpoint taken inside a timed brownout's hold (tick 60 of the scenario) carries the hold; one that leaves it out
  // restores to a different world and controller hash at that tick, and the scenario passes without the mutation.
  const isDirectorState = (v: object): boolean => 'fired' in v && 'flags' in v && 'held' in v;

  it('a checkpoint inside a brownout hold (director.holds): leaving the hold out fails at that tick, naming it', async () => {
    const { checks } = await conform(byId('synthetic.mission-brownout-hold'), { field: 'holds', match: isDirectorState }, 30);
    const bad = checks.filter((c) => !c.ok);
    expect(bad.some((c) => c.tick === 60)).toBe(true);
    expect(bad.find((c) => c.tick === 60)?.detail).toMatch(/holds/);
  });

  it('the brownout hold scenario passes checkpoints inside and outside its holds, with no mutation', async () => {
    const { checks } = await conform(byId('synthetic.mission-brownout-hold'), undefined, 300);
    expect(checks.map((c) => c.tick)).toEqual([1, 60, 300, 540]);
    expect(checks.every((c) => c.ok)).toBe(true);
  });

  it('the mission scenarios pass without those mutations', async () => {
    for (const id of ['synthetic.mission-win', 'synthetic.mission-lose', 'synthetic.mission-forged', 'synthetic.mission-timers']) {
      const { checks } = await conform(byId(id), undefined, 30);
      expect(checks.length).toBeGreaterThan(0);
      expect(checks.every((c) => c.ok)).toBe(true);
    }
  });

  it('the same scenarios pass without the mutation (the failures above are the mutation\'s)', async () => {
    for (const id of ['synthetic.attack-move', 'synthetic.m6b-a-emp-pulse']) {
      const { checks } = await conform(byId(id), undefined, 30);
      expect(checks.length).toBeGreaterThan(0);
      expect(checks.every((c) => c.ok)).toBe(true);
    }
  });
});
