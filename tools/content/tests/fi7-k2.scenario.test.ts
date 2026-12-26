// FI-7 K2: Conscription (the Kiln level 2 card), proved end to end on the real 2050 rules (packages/sim/scenarios/u2050/powers/kiln/conscription.json; the AI rule is
// packages/sim/tests/aiplayer/conscriptionAbilities.test.ts). The scenario runs on the committed rules (it must pass, every recorded hash matching, and replay from its command log), then on
// two copies of the rules, each with one mechanism removed, and must fail on the NAMED check:
//   - the target filter loosened to any own or allied object (`needTargetAllyObject`): the press on the Assembly Plant is accepted, so "no Levy at tick 11" and "the refusal at tick 10" fail;
//   - the second batch removed from the creation list (the count of the power no longer reads two batches of the Levy): four Levies become two.
// A checkpoint taken at the refused press, at the first press and between the presses restores to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/powers/kiln/conscription.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A packs directory holding a copy of the 2050 rules, with `edit` applied to one rules file (and how many rows it changed). */
function mutated(file: string, edit: (entries: Record<string, unknown>[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-k2-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const path = join(dir, 'u2050-rules/rules', file);
  const doc = JSON.parse(readFileSync(path, 'utf8')) as { entries: Record<string, unknown>[] };
  const changed = edit(doc.entries);
  writeFileSync(path, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

describe('Conscription on the real 2050 rules', () => {
  it('passes on the committed rules, every check and every recorded hash, and replays from its command log', () => {
    const r = cli([FILE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.kiln.conscription');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2); // the run and its replay
    expect(r.out).toContain('ok   templateCount: a has 4 u2050.Levy at tick 12, expected 4..4');
    expect(r.out).toContain('ok   templateCount: a has 8 u2050.Levy at tick 14, expected 8..8');
  }, 120_000);

  it('fails when the target filter is loosened: the Assembly Plant is accepted, on the named checks', () => {
    const { dir, changed } = mutated('commands.json', (entries) => {
      let n = 0;
      for (const e of entries) {
        const options = e['options'] as string[] | undefined;
        if (options === undefined) continue;
        const i = options.findIndex((o) => o.startsWith('needTargetOwnObject:'));
        if (i >= 0) { options[i] = 'needTargetAllyObject'; n++; }
      }
      return n;
    });
    expect(changed, 'the mutation changed the host button and the shortcut button of Conscription and of Final Notice (N9)').toBe(4);
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL templateCount: a has 4 u2050\.Levy at tick 11, expected 0\.\.0/);
    expect(r.out).toMatch(/FAIL event: 0 commandRejected events where \{"reason":"invalidTarget"\} in ticks 10\.\.10, expected 1/);
  }, 120_000);

  it('fails when the creation list makes one batch, not two: four Levies become two, on the named check', () => {
    const { dir, changed } = mutated('objectCreationLists.json', (entries) => {
      const ocl = entries.find((e) => e['id'] === 'u2050.OCL_Conscription') as { steps: unknown[] } | undefined;
      if (ocl === undefined) return 0;
      ocl.steps.pop();
      return 1;
    });
    expect(changed, 'the mutation found the Conscription list').toBe(1);
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL templateCount: a has 2 u2050\.Levy at tick 12, expected 4\.\.4/);
  }, 120_000);

  it('a checkpoint at the refused press (tick 10), the first press (12), between the presses (13) and the end restores to the same hashes', () => {
    const r = cli([FILE, '--packs', PACKS, '--checkpoint-at', '10,12,13,59', '--checkpoint-continue', '10']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);
});
