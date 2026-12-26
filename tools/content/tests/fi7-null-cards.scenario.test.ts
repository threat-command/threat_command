// FI-7 N: the Null Directive's power cards (Lean Draw, Overclock; Reroute went 2026-11-25) proved end to end on the real 2050 rules (packages/sim/scenarios/u2050/powers/null-directive/*.json; unit test
// packages/sim/tests/u2050/fi7-null-cards.test.ts). Each scenario runs on the committed rules (it must pass, every recorded hash matching, and replay from its command log) and again on a copy of
// the rules in which one effect is changed (it must fail on the named check). A checkpoint inside every timed effect restores to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/powers/null-directive');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A packs directory holding a copy of the 2050 rules in which the `power.nullCard` config of `effect` is changed; it proves nothing unless exactly one row changed. */
function packsWith(effect: string, change: (config: Record<string, unknown>) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-nullcards-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { components: { type: string; config: Record<string, unknown> }[] }[] };
  let changed = 0;
  for (const o of doc.entries) for (const c of o.components) if (c.type === 'power.nullCard' && c.config['effect'] === effect) { change(c.config); changed++; }
  expect(changed, `the mutation of ${effect} changed ${changed} rows: it would prove nothing`).toBe(1);
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return dir;
}

const CARDS = ['lean-draw', 'overclock'] as const;

describe('the Null Directive cards on the real 2050 rules', () => {
  for (const card of CARDS) {
    it(`${card}: passes on the committed rules, every bound and every recorded hash, and replays from its command log`, () => {
      const r = cli([join(DIR, `${card}.json`), '--packs', PACKS, '--replay']);
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
      expect(r.out).toContain(`PASS  u2050.powers.null-directive.${card}`);
      expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
      expect(r.out.match(/recorded hashes match/g)?.length).toBe(2); // the run and its replay
    }, 120_000);
  }

  it('lean-draw fails when the effect lasts 30 s instead of 60: the demand is already 9 where 5 is expected', () => {
    const dir = packsWith('leanDraw', (c) => { c['seconds'] = 30; });
    const r = cli([join(DIR, 'lean-draw.json'), '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL player: a energyConsumption \d+ at tick 1819, expected 5/);
  }, 120_000);

  it('overclock fails when the offline time is 1 s instead of 15: the output is not 0 while the plants should be offline', () => {
    const dir = packsWith('overclock', (c) => { c['offlineSeconds'] = 1; });
    const r = cli([join(DIR, 'overclock.json'), '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL player: a energyProduction \d+ at tick (999|1001|1389), expected/);
  }, 120_000);

  it('a checkpoint inside each timed effect, after its end and at the finish restores to the same hashes', () => {
    const r = cli([DIR, '--packs', PACKS, '--checkpoint-at', '30,100,500,700,1000,1300,1500', '--checkpoint-continue', '10']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 2 of 2 scenarios pass, 0 fail');
  }, 360_000);
});
