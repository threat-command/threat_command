// FI-6c-4 (the Bandit's wreck tow and yield, the tow-cap fix and Tow Winch): the scenarios bandit-tow-yield, tinker-tow-speed and bandit-tow-winch of packages/sim/scenarios/u2050/units/fray run twice, once on the
// committed rules (they must pass, every recorded hash holding, and replay from their command logs) and once on a copy in which the mechanism is removed or loosened (each must fail, and a NAMED check must be
// the one that does). The tow cap's other half, the code reading `speedFraction` instead of `speedPercent`, is pinned by packages/sim/tests/scrap/towCap.test.ts.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/fray');
const PACKS = join(REPO, 'content/packs');

type Any = Record<string, any>;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A copy of the 2050 rules with `edit` applied to the parsed objects document. */
function mutated(edit: (objects: Any[]) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-6c4-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: Any[] };
  edit(doc.entries);
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return dir;
}

const tow = (objects: Any[], id: string): Any => objects.find((x) => x.id === id)!.components.find((c: Any) => c.type === 'wreckTow')!;
const without = (objects: Any[], id: string): void => { const o = objects.find((x) => x.id === id)!; o.components = o.components.filter((c: Any) => c.type !== 'wreckTow'); };

interface Mutation { mutation: string; edit: (objects: Any[]) => void; failing: RegExp }

const SCENARIOS: Record<string, Mutation[]> = {
  'bandit-tow-yield.json': [
    { mutation: 'the Bandit has no wreckTow component', edit: (o) => without(o, 'u2050.Bandit'), failing: /FAIL player: f scrap 0 at tick 700, expected 235/ },
    { mutation: 'the yield is 1 times the scrap, not 1.5', edit: (o) => { tow(o, 'u2050.Bandit').config.yieldFactor = 1; }, failing: /FAIL player: f scrap 157 at tick 700, expected 235/ },
    {
      mutation: 'the Bandit has no delivery point (the wreck stands where it is set down)',
      edit: (o) => { const c = tow(o, 'u2050.Bandit').config; delete c.deliverAt; delete c.deliverRange; delete c.yieldFactor; delete c.moneyPerScrap; },
      failing: /FAIL exists: neutral has 1 u2050.Wreck/,
    },
  ],
  'tinker-tow-speed.json': [
    { mutation: 'the Tinker tows at full speed (the cap as it was before the fix, which slowed nothing)', edit: (o) => { tow(o, 'u2050.Tinker').config.speedPercent = 100; }, failing: /FAIL position: tow ends [\d.]+ from \(536\.6, 500\)/ },
  ],
  'bandit-tow-winch.json': [
    {
      mutation: 'the Bandit has no winch cap (Tow Winch changes nothing)',
      edit: (o) => { const c = tow(o, 'u2050.Bandit').config; delete c.winchUpgrade; delete c.winchSpeedPercent; },
      failing: /FAIL position: winch ends [\d.]+ from \(799, 503\)/,
    },
  ],
};

const FILES = Object.keys(SCENARIOS).sort();

describe('the Fray 6c-4 tow scenarios on the real 2050 rules', () => {
  it('are exactly the scenarios the mutations below cover', () => {
    expect(readdirSync(DIR).filter((f) => /^(bandit-tow-(yield|winch)|tinker-tow)/.test(f) && f.endsWith('.json')).sort()).toEqual(FILES);
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('3 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(6); // each scenario once on its own run and once on the replay
  }, 240_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const r = cli([join(DIR, file), '--packs', mutated(m.edit)]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.units.fray.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }

  it('a checkpoint taken while the wreck is on the hitch (300, 450) and after the break-up (600) restores to the same hashes and runs on identically', () => {
    const r = cli([join(DIR, 'bandit-tow-yield.json'), join(DIR, 'tinker-tow-speed.json'), '--packs', PACKS, '--checkpoint-at', '300,450,600', '--checkpoint-continue', '90']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 2 of 2 scenarios pass, 0 fail');
  }, 240_000);

  it('a checkpoint that leaves the hitched wreck out is refused', () => {
    const r = cli([join(DIR, 'tinker-tow-speed.json'), '--packs', PACKS, '--checkpoint-at', '300', '--checkpoint-continue', '90', '--checkpoint-omit', 'wreckTow.hitched']);
    expect(r.code).not.toBe(0);
  }, 240_000);
});
