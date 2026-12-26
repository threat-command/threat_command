// FI-6c-5 (the Bandit tows disabled friendlies home): the scenarios bandit-tow-friendly, bandit-tow-friendly-ends and bandit-tow-friendly-refused of packages/sim/scenarios/u2050/units/fray run twice, once on the
// committed rules (they must pass, every recorded hash holding, and replay from their command logs) and once on a copy in which the `ownDisabled` target class is taken off the Bandit's tow (the first two must fail,
// and a NAMED check must be the one that does). The refused scenario pins what the class leaves alone (a healthy own vehicle, an enemy's disabled one): it has no mutation, as loosening that is a code change.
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

/** A copy of the 2050 rules with the Bandit's tow no longer taking own disabled vehicles. */
function withoutOwnDisabled(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-6c5-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: Any[] };
  const tow = doc.entries.find((x) => x.id === 'u2050.Bandit')!.components.find((c: Any) => c.type === 'wreckTow')!;
  delete tow.config.ownDisabled;
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return dir;
}

const FILES = ['bandit-tow-friendly-ends.json', 'bandit-tow-friendly-refused.json', 'bandit-tow-friendly.json'];
const MUTATED: Record<string, RegExp> = {
  'bandit-tow-friendly.json': /FAIL travel: rat walked [\d.]+ over ticks 60\.\.400, expected at least 300/,
  'bandit-tow-friendly-ends.json': /FAIL travel: rat walked [\d.]+ over ticks 60\.\.160, expected at least 80/,
};

describe('the Fray 6c-5 friendly-tow scenarios on the real 2050 rules', () => {
  it('are exactly the scenarios this test knows about', () => {
    expect(readdirSync(DIR).filter((f) => /^bandit-tow-friendly/.test(f) && f.endsWith('.json')).sort()).toEqual(FILES);
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('3 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(6);
  }, 240_000);

  for (const [file, failing] of Object.entries(MUTATED)) {
    it(`${file} fails when the Bandit's tow has no ownDisabled class, on the named check`, () => {
      const r = cli([join(DIR, file), '--packs', withoutOwnDisabled()]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  u2050.units.fray.${file.replace('.json', '')}`);
      expect(r.out).toMatch(failing);
    }, 120_000);
  }

  it('a checkpoint taken while the Rattler is on the hitch (200) and after it is set down (450) restores to the same hashes and runs on identically', () => {
    const r = cli([join(DIR, 'bandit-tow-friendly.json'), '--packs', PACKS, '--checkpoint-at', '200,450', '--checkpoint-continue', '90']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);

  it('a checkpoint that leaves the hitched vehicle out is refused', () => {
    const r = cli([join(DIR, 'bandit-tow-friendly.json'), '--packs', PACKS, '--checkpoint-at', '200', '--checkpoint-continue', '90', '--checkpoint-omit', 'wreckTow.hitched']);
    expect(r.code).not.toBe(0);
  }, 240_000);
});
