// Kiln K11: Firebreak, the Firestorm capstone, on the real 2050 rules (docs/plans/2050-generals-kiln-build.md; packages/sim/scenarios/u2050/powers/kiln/firebreak.json and
// firebreak-friendly-heat.json). Each scenario runs on the committed rules (it must pass, every recorded hash matching) and again on a copy of the rules with one mechanism removed
// (it must fail, on the named check).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/powers/kiln');
const WALL = join(DIR, 'firebreak.json');
const HEAT = join(DIR, 'firebreak-friendly-heat.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Doc = { entries: Record<string, unknown>[] };
type Comp = { type: string; config: Record<string, unknown> };

/** A packs directory holding a copy of the 2050 rules, with `edit` applied to the Firebreak segment (it returns how many things it changed: 0 would prove nothing). */
function mutatedSegment(edit: (comps: Comp[]) => number): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-firebreak-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const path = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(path, 'utf8')) as Doc;
  const seg = doc.entries.find((e) => e['id'] === 'u2050.FirebreakSegment') as unknown as { components: Comp[] };
  expect(edit(seg.components), 'the mutation changed nothing: it would prove nothing').toBe(1);
  writeFileSync(path, JSON.stringify(doc, null, 2));
  return dir;
}
const drop = (type: string) => (comps: Comp[]): number => {
  const n = comps.length;
  comps.splice(0, comps.length, ...comps.filter((c) => c.type !== type));
  return n - comps.length;
};

describe('Firebreak on the real 2050 rules', () => {
  it('both scenarios pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([WALL, HEAT, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.kiln.firebreak ');
    expect(r.out).toContain('PASS  u2050.powers.kiln.firebreak-friendly-heat');
    expect(r.out).toContain('2 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(4);
  }, 480_000);

  it('fails when the segments have no burn: nothing is hurt crossing or standing in the wall, on the `stand` check', () => {
    const dir = mutatedSegment(drop('fireWeapon.periodic'));
    const r = cli([WALL, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL object: stand health 260 at tick 9100/);
  }, 240_000);

  it('fails when the segments never expire: the wall outlives its 30 s, on the segment count at tick 9970', () => {
    const dir = mutatedSegment(drop('lifetime'));
    const r = cli([WALL, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL templateCount: .*FirebreakSegment.* at tick 9970/);
  }, 240_000);

  it('fails when the segments are not Kiln fire fields: under fire.friendlyHeat 1 the Ram in the wall gains no heat, on the `ram heat` check', () => {
    const dir = mutatedSegment(drop('kilnFire'));
    const r = cli([HEAT, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL object: ram heat 0 at tick 9200/);
  }, 240_000);
});
