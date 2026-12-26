// FI-7 A2: Hardline, proved end to end on the real 2050 rules (packages/sim/scenarios/u2050/powers/argent/hardline.json, the block, and hardline-through.json, the walk-through, and hardline-shot.json, an instant-hit shot across the line; unit test
// packages/sim/tests/aiplayer/hardlineAbilities.test.ts). The scenarios run on the committed rules (they must pass, every recorded hash matching, and replay from their command logs). The block runs
// again on a copy of the rules in which the wall has no `structure` and no `defensiveWall` kind (it must fail, on the named check: the Ram walks through). A checkpoint taken while the walls stand
// (after the line is drawn, mid-run and near the end of their 20 seconds) restores to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const BLOCK = join(REPO, 'packages/sim/scenarios/u2050/powers/argent/hardline.json');
const THROUGH = join(REPO, 'packages/sim/scenarios/u2050/powers/argent/hardline-through.json');
const SHOT = join(REPO, 'packages/sim/scenarios/u2050/powers/argent/hardline-shot.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A packs directory holding a copy of the 2050 rules with the Hardline wall's `structure` and `defensiveWall` kinds removed. */
function packsWithoutWallKinds(): { dir: string; removed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-hardline-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string; kinds?: string[] }[] };
  let removed = 0;
  for (const o of doc.entries) if (o.id === 'u2050.HardlineWall') { o.kinds = []; removed++; }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, removed };
}

/**
 * A packs directory holding a copy of the 2050 rules with the Hardline wall's `hardLight` component removed, and its `defensiveWall` kind with it: a plain defensive wall stops an
 * instant-hit shot by itself (combat/wallBlock.ts), so a copy that only lost the component would still block, by the other rule.
 */
function packsWithoutHardLight(): { dir: string; removed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-hardlight-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string; kinds?: string[]; components?: { type: string }[] }[] };
  let removed = 0;
  for (const o of doc.entries) {
    if (o.id !== 'u2050.HardlineWall' || o.components === undefined) continue;
    removed += o.components.filter((c) => c.type === 'hardLight').length;
    o.components = o.components.filter((c) => c.type !== 'hardLight');
    o.kinds = (o.kinds ?? []).filter((k) => k !== 'defensiveWall');
  }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, removed };
}

describe('Hardline on the real 2050 rules', () => {
  it('the block, the walk-through and the shot pass on the committed rules, every recorded hash matching, and all replay from their command logs', () => {
    const r = cli([BLOCK, THROUGH, SHOT, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.argent.hardline ');
    expect(r.out).toContain('PASS  u2050.powers.argent.hardline-through ');
    expect(r.out).toContain('PASS  u2050.powers.argent.hardline-shot ');
    expect(r.out).toContain('3 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(6); // each run and its replay
  }, 240_000);

  it('fails when the wall has no structure and no defensiveWall kind: the Ram walks through the line, on the named check', () => {
    const { dir, removed } = packsWithoutWallKinds();
    expect(removed, 'the mutation changed no wall: it would prove nothing').toBe(1);
    const r = cli([BLOCK, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL maxExcursion: r got \d+(\.\d+)? from \(120, 45\) at tick \d+, expected at most 25/);
  }, 240_000);

  it('fails when the wall has no hardLight component (and is no defensive wall either): an instant-hit shot crosses the line and hurts the Mender, on the named check', () => {
    const { dir, removed } = packsWithoutHardLight();
    expect(removed, 'the mutation changed no wall: it would prove nothing').toBe(1);
    const r = cli([SHOT, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL object: v health (unavailable|\d+\.?\d*) at tick 600, expected 170\.\.\*/);
  }, 240_000);

  it('a checkpoint while the walls stand (mid-build, then in their second half of life) restores to the same hashes in both files', () => {
    const block = cli([BLOCK, '--packs', PACKS, '--checkpoint-at', '15,300,590', '--checkpoint-continue', '10']);
    expect(block.err).toBe('');
    expect(block.code).toBe(0);
    expect(block.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    const through = cli([THROUGH, '--packs', PACKS, '--checkpoint-at', '15,300,630', '--checkpoint-continue', '10']);
    expect(through.err).toBe('');
    expect(through.code).toBe(0);
    expect(through.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    const shot = cli([SHOT, '--packs', PACKS, '--checkpoint-at', '15,300,590', '--checkpoint-continue', '10']);
    expect(shot.err).toBe('');
    expect(shot.code).toBe(0);
    expect(shot.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 480_000);
});
