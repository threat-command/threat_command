// The 2050 open map (docs/plans/base-shield.md): a computer-owned Longbow fires with no spotter, since every enemy is seen; with a friendly spotter it fires as well. (Before the open map the Longbow held fire without one, review step 2 task F.)
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/fog');
const PACKS = join(REPO, 'content/packs');

describe('the open and spotted Longbow scenarios', () => {
  it('a computer-owned Longbow fires at a target with no spotter, and fires with a friendly spotter in sight of it', () => {
    const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, DIR, '--packs', PACKS], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
    expect(r.stderr).toBe('');
    expect(r.stdout).toMatch(/PASS {2}u2050\.fog\.open-longbow/);
    expect(r.stdout).toMatch(/PASS {2}u2050\.fog\.spotted-longbow/);
    expect(r.stdout).toMatch(/event: \d+ weaponFired events where \{"source":"lb"\}, expected 1\.\.\*/);
    expect(r.stdout).toMatch(/2 passed, 0 failed/);
  }, 240_000);
});
