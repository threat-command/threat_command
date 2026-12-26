// FI-7 F0: the choose-one promotion cards, proved end to end on the real 2050 rules (packages/sim/scenarios/u2050/powers/cards/choose-one.json; unit test packages/sim/tests/u2050/fi7-cards.test.ts).
// The scenario runs on the committed rules (it must pass, every recorded hash matching) and again on a copy in which no science row has `excludes` (it must fail, on the named check: the rival
// card B is bought instead of refused). A checkpoint taken after the first card, and one after the refusal, restore to the same hashes, and the refusal is still given after the restore.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/powers/cards/choose-one.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A packs directory holding a copy of the 2050 rules with `excludes` removed from every science, and how many rows lost it. */
function packsWithoutExcludes(): { dir: string; removed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-cards-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/sciences.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { excludes?: string[] }[] };
  let removed = 0;
  for (const s of doc.entries) if (s.excludes !== undefined) { delete s.excludes; removed++; }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, removed };
}

describe('the choose-one cards on the real 2050 rules', () => {
  it('passes on the committed rules, every bound and every recorded hash, and replays from its command log', () => {
    const r = cli([FILE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.cards.choose-one');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2); // the run and its replay
  }, 120_000);

  it('fails when the science rows have no `excludes`: the Blind card is bought after the Relay Drop card, on the named check', () => {
    const { dir, removed } = packsWithoutExcludes();
    expect(removed, 'the mutation removed no `excludes`: it would prove nothing').toBe(192); // every Argent and Kiln card (eight ladders, ranks 2 to 5, three each: 96) and the pairs of Fray and the Null Directive (4) exclude their rank-mates
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL science: a owns u2050\.Science_Card_Standard_R2_Blind at tick 7, expected not owned/);
    expect(r.out).toMatch(/FAIL event: 0 commandRejected events where \{"reason":"excluded"\}, expected 3/);
  }, 120_000);

  it('a checkpoint after the first card (tick 5), after the refusal (tick 7) and at the end restores to the same hashes, and the second refusal at tick 60 is still given', () => {
    const r = cli([FILE, '--packs', PACKS, '--checkpoint-at', '5,7,30,89', '--checkpoint-continue', '10']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);
});
