// FI-6c-11 (the Fray's Snare Post): the scenarios of packages/sim/scenarios/u2050/units/fray that prove it run twice, once on the committed rules (they must pass, every recorded hash holding) and once on a copy in which
// the mechanism is taken out or loosened (each must fail, and a NAMED check must be the one that does). A checkpoint taken inside the pin and inside the reload restores and runs on identically, and a save that
// leaves out the reload fails naming the tether.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/fray');
const PACKS = join(REPO, 'content/packs');
const PIN = join(DIR, 'snare-post.json');
const RELOAD = join(DIR, 'snare-post-reload.json');

type Any = Record<string, any>;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A copy of the 2050 rules with `edit` applied to the parsed objects document. */
function mutated(edit: (objects: Any[]) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-6c11-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const ofile = join(dir, 'u2050-rules/rules/objects.json');
  const o = JSON.parse(readFileSync(ofile, 'utf8')) as { entries: Any[] };
  edit(o.entries);
  writeFileSync(ofile, JSON.stringify(o, null, 2));
  return dir;
}

const post = (objects: Any[]): Any => objects.find((x) => x.id === 'u2050.SnarePost')!;

describe('the Snare Post scenarios on the real 2050 rules', () => {
  it('pass on the committed rules, every bound and every recorded hash', () => {
    const r = cli([PIN, RELOAD, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.units.fray.snare-post ');
    expect(r.out).toContain('PASS  u2050.units.fray.snare-post-reload');
    expect(r.out).toContain('2 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2);
  }, 240_000);

  it('snare-post fails when the post has no tether, on the Ram that drives off', () => {
    const r = cli([PIN, '--packs', mutated((objects) => { const p = post(objects); p.components = p.components.filter((c: Any) => c.type !== 'tether'); })]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  u2050.units.fray.snare-post');
    expect(r.out).toMatch(/FAIL maxExcursion: r1 got [1-9]\d*(\.\d+)? from \(201, 251\.5\) at tick \d+, expected at most 3/);
  }, 120_000);

  it('snare-post-reload fails when the reload is 0, on the second Ram that is pinned', () => {
    const r = cli([RELOAD, '--packs', mutated((objects) => { post(objects).components.find((c: Any) => c.type === 'tether').config.reloadSeconds = 0; })]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  u2050.units.fray.snare-post-reload');
    expect(r.out).toMatch(/FAIL position: r2 ends \d+(\.\d+)? from \(544\.7, 355\), expected within 12/);
  }, 120_000);

  it('checkpoints taken inside the pin (120) and inside the reload (300) restore to the same hashes and run on identically', () => {
    const r = cli([RELOAD, '--packs', PACKS, '--checkpoint-at', '120,300', '--checkpoint-continue', '200']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);

  it('a save that leaves out the tether\'s reload fails at the checkpoint inside the reload, naming the tether', () => {
    const r = cli([RELOAD, '--packs', PACKS, '--checkpoint-at', '300', '--checkpoint-continue', '200', '--checkpoint-omit', 'tether.readyAt']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL checkpoint at tick 300: .*\(tether\)\.readyAt/);
  }, 120_000);
});
