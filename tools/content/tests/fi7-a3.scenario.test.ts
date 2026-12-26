// FI-7 A3: Argent's Recall, proved end to end on the real 2050 rules (packages/sim/scenarios/u2050/powers/argent/recall.json; unit test packages/sim/tests/combat/recallUnits.test.ts).
// The scenario runs on the committed rules (it must pass, every recorded hash matching, and replay from its command log) and again on a copy in which the Hub's `power.recallUnits` module is
// gone (it must fail, on the named checks: no Sabre stands within 120 of the Hub). A checkpoint taken after the refused presses (tick 2803) and one just after the recall (tick 2805) restore
// to the same hashes. The ownership check of the verdict is code, not rules: the unit test names `enemy id refused` and `seventh id refused`, and the slice's report shows them failing with
// the check taken out of the source.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/powers/argent/recall.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A packs directory holding a copy of the 2050 rules in which no object has a `power.recallUnits` component, and how many were removed. */
function packsWithoutRecall(): { dir: string; removed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-recall-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { components: { type: string }[] }[] };
  let removed = 0;
  for (const o of doc.entries) {
    const keep = o.components.filter((c) => c.type !== 'power.recallUnits');
    removed += o.components.length - keep.length;
    o.components = keep;
  }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, removed };
}

describe('Recall on the real 2050 rules', () => {
  it('passes on the committed rules, every bound and every recorded hash, and replays from its command log', () => {
    const r = cli([FILE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.argent.recall');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2); // the run and its replay
    expect(r.out.match(/ok   position: s[1-6] closest to \(400, 300\)/g)?.length).toBe(6);
  }, 240_000);

  it('fails when the Hub has no `power.recallUnits` module: no Sabre stands within 120 of the Hub, and nothing is teleported', () => {
    const { dir, removed } = packsWithoutRecall();
    expect(removed, 'the mutation removed no component: it would prove nothing').toBe(1);
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL position: s1 closest to \(400, 300\) by tick 2805: \d{4}/);
    expect(r.out).toMatch(/FAIL event: 0 teleported events, expected 6/);
  }, 240_000);

  it('a checkpoint after the refused presses (tick 2803), after the recall (tick 2805) and at the end restores to the same hashes', () => {
    const r = cli([FILE, '--packs', PACKS, '--checkpoint-at', '2803,2805,2899', '--checkpoint-continue', '10']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 400_000);
});
