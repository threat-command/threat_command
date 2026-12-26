// FI-7 R2: the Ghost Army, proved end to end on the real 2050 rules (packages/sim/scenarios/u2050/powers/fray/ghost-army.json; the AI test is packages/sim/tests/aiplayer/ghostArmyAbilities.test.ts).
// The scenario runs on the committed rules (it must pass, every recorded hash matching) and again on two copies of the rules, each with one mechanism removed. Each copy must fail on the check
// that mechanism serves: `ghosts removed` (the scout distance is 0, so the ghosts drive on and stay) and `shots at ghosts` (the ghost is `unattackable`, so the Sabre never fires at them).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/powers/fray/ghost-army.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A packs directory holding a copy of the 2050 rules, with `edit` applied to the Ghost template's objects.json row. Returns how many rows the edit changed. */
function packsWith(edit: (ghost: { kinds: string[]; components: { type: string; config: Record<string, unknown> }[] }) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-ghost-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string; kinds: string[]; components: { type: string; config: Record<string, unknown> }[] }[] };
  let changed = 0;
  for (const o of doc.entries) if (o.id === 'u2050.Ghost') changed += edit(o);
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

describe('the Ghost Army on the real 2050 rules', () => {
  it('passes on the committed rules, every bound and every recorded hash, and replays from its command log', () => {
    const r = cli([FILE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.fray.ghost-army');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2); // the run and its replay
  }, 120_000);

  it('ghosts removed: with the scout distance at 0 the ghosts drive on and some are still there at tick 500 (the Sabre only hits those it reaches)', () => {
    const { dir, changed } = packsWith((g) => {
      const c = g.components.find((x) => x.type === 'ghost');
      if (c === undefined) return 0;
      c.config['scoutRadius'] = 0;
      return 1;
    });
    expect(changed, 'the mutation changed no scoutRadius: it would prove nothing').toBe(1);
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL templateCount: f has [1-9]\d* u2050\.Ghost at tick 500, expected 0\.\.0/);
  }, 120_000);

  it('shots at ghosts: with the ghost made untargetable (the `unattackable` kind added) the Sabre never fires at them', () => {
    const { dir, changed } = packsWith((g) => {
      if (g.kinds.includes('unattackable')) return 0;
      g.kinds.push('unattackable');
      return 1;
    });
    expect(changed, 'the mutation added no kind: it would prove nothing').toBe(1);
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL event: 0 weaponFired events, expected 1\.\.20/);
  }, 120_000);

  it('a checkpoint mid-run (tick 120, while the ghosts are out) restores to the same hashes and conforms', () => {
    const r = cli([FILE, '--packs', PACKS, '--checkpoint-at', '120,300', '--checkpoint-continue', '10']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);
});
