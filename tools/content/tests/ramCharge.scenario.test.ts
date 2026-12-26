// FI-6b-5 (the Kiln Ram's charge): the scenario of packages/sim/scenarios/u2050/ram runs on the committed rules (it must pass, every recorded hash holding) and on copies of the rules with one piece of the charge taken
// out (it must fail, and a NAMED check must be the one that does). A checkpoint taken mid-charge restores to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/ram');
const SCENARIO = join(DIR, 'ram-charge.json');
const PACKS = join(REPO, 'content/packs');

type Any = Record<string, any>;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A copy of the 2050 rules with `edit` applied to the parsed objects document. */
function mutated(edit: (objects: Any[]) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-6b5-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const ofile = join(dir, 'u2050-rules/rules/objects.json');
  const o = JSON.parse(readFileSync(ofile, 'utf8')) as { entries: Any[] };
  edit(o.entries);
  writeFileSync(ofile, JSON.stringify(o, null, 2));
  return dir;
}

const ram = (objects: Any[]): Any => objects.find((x) => x.id === 'u2050.Ram')!;
const charge = (objects: Any[]): Any => ram(objects).components.find((c: Any) => c.type === 'ramCharge')!;

interface Mutation { mutation: string; edit: (objects: Any[]) => void; failing: RegExp }

const MUTATIONS: Mutation[] = [
  {
    mutation: 'the Ram has no ramCharge (the press does nothing)',
    edit: (objects) => { ram(objects).components = ram(objects).components.filter((c: Any) => c.type !== 'ramCharge'); },
    failing: /FAIL alive: dc alive, expected dead/,
  },
  {
    mutation: 'the charge gives no speed (a factor of 1)',
    edit: (objects) => { charge(objects).config.speedFactor = 1; },
    failing: /FAIL travel: rc walked [\d.]+ over ticks 925\.\.985, expected at least 130/,
  },
  {
    mutation: 'the charge gives no crusher level that beats a Dart (level 1)',
    edit: (objects) => { charge(objects).config.crusherLevel = 1; },
    failing: /FAIL alive: dc alive, expected dead/,
  },
];

describe('the Ram charge scenario on the real 2050 rules', () => {
  it('is the one scenario of its folder', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.json'))).toEqual(['ram-charge.json']);
  });

  it('passes on the committed rules, every bound and every recorded hash', () => {
    const r = cli([SCENARIO, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.ram.ram-charge');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out).toContain('recorded hashes match (every 30 ticks)');
  }, 240_000);

  for (const m of MUTATIONS) {
    it(`fails when ${m.mutation}, on the named check`, () => {
      const r = cli([SCENARIO, '--packs', mutated(m.edit)]);
      expect(r.code).toBe(1);
      expect(r.out).toContain('FAIL  u2050.ram.ram-charge');
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }

  it('a checkpoint taken just after the press (tick 930), mid-charge (960) and in its last tick (995) restores to the same hashes and runs on identically', () => {
    const r = cli([SCENARIO, '--packs', PACKS, '--checkpoint-at', '930,960,995', '--checkpoint-continue', '200']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/checkpoints: 3 of 3 reached/);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);
});
