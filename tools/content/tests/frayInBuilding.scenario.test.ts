// FI-6c-2 (the Fray in-building rule and Hard Cover): the scenarios of packages/sim/scenarios/u2050/units/fray that prove it run twice, once on the committed rules (they must pass, every recorded hash
// holding) and once on a copy in which the mechanism is taken out or loosened (each must fail, and a NAMED check must be the one that does). A checkpoint taken inside the Needle's reload restores
// and runs on identically.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/fray');
const PACKS = join(REPO, 'content/packs');
const FALL = join(DIR, 'survive-fall.json');
const COVER = join(DIR, 'hard-cover.json');

type Any = Record<string, any>;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A copy of the 2050 rules with `edit` applied to the parsed objects document. */
function mutated(edit: (objects: Any[]) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-6c2-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const ofile = join(dir, 'u2050-rules/rules/objects.json');
  const o = JSON.parse(readFileSync(ofile, 'utf8')) as { entries: Any[] };
  edit(o.entries);
  writeFileSync(ofile, JSON.stringify(o, null, 2));
  return dir;
}

const partisan = (objects: Any[]): Any => objects.find((x) => x.id === 'u2050.Partisan')!;

describe('the Fray in-building scenarios on the real 2050 rules', () => {
  it('the directory holds both of this slice\'s scenarios', () => {
    const files = readdirSync(DIR);
    expect(files).toContain('survive-fall.json');
    expect(files).toContain('hard-cover.json');
  });

  it('pass on the committed rules, every bound and every recorded hash', () => {
    const r = cli([FALL, COVER, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.units.fray.survive-fall');
    expect(r.out).toContain('PASS  u2050.units.fray.hard-cover');
    expect(r.out).toContain('2 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2);
  }, 240_000);

  it('survive-fall fails when the Partisan has no garrisonSurvive, on the Partisan that dies in the fall', () => {
    const r = cli([FALL, '--packs', mutated((objects) => { const p = partisan(objects); p.components = p.components.filter((c: Any) => c.type !== 'garrisonSurvive'); })]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  u2050.units.fray.survive-fall');
    expect(r.out).toContain('FAIL alive: p1 dead, expected alive');
    expect(r.out).toContain('FAIL alive: p2 dead, expected alive');
    expect(r.out).toContain('ok   alive: l1 dead, expected dead');
  }, 120_000);

  it('hard-cover fails when the upgrade is not the one the component reads, on the Partisans the Needle then kills', () => {
    const r = cli([COVER, '--packs', mutated((objects) => { partisan(objects).components.find((c: Any) => c.type === 'garrisonSurvive').config.clearImmuneUpgrade = 'u2050.Upgrade_Nothing'; })]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  u2050.units.fray.hard-cover');
    expect(r.out).toContain('FAIL alive: p3 dead, expected alive');
    expect(r.out).toContain('FAIL alive: p4 dead, expected alive');
  }, 120_000);

  it('a checkpoint taken inside the Needle\'s shots (tick 600) restores to the same hashes and runs on identically', () => {
    const r = cli([COVER, '--packs', PACKS, '--checkpoint-at', '600', '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);
});
