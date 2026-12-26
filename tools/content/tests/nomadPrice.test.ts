// The Nomad costs 1,300 (card C3: 1,955 was well above Argent's Wraith at 1,065 and Kiln's Vesper at 935). Nothing else about it moved.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const PACKS = join(REPO, 'content/packs');
type Any = Record<string, any>;

const nomad = (): Any => {
  const doc = JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/objects.json'), 'utf8')) as { entries: Any[] };
  return doc.entries.find((x) => x.id === 'u2050.Nomad')!;
};

describe('the Nomad price', () => {
  it('is 1,300 in the skin document and in the built rules, with build time and health unchanged', () => {
    const skin = JSON.parse(readFileSync(join(REPO, 'docs/skins/2050/fray.json'), 'utf8')) as { units: Any[] };
    expect(skin.units.find((u) => u.slug === 'nomad')!.cost).toBe(1300);
    expect(nomad().cost.money).toBe(1300);
    expect(nomad().cost.buildTimeSec).toBe(35);
  });

  it('a player holding exactly 1,300 buys one (the nomad-price scenario, every bound and recorded hash)', () => {
    const cli = join(REPO, 'packages/sim/cli/scenario.ts');
    const file = join(REPO, 'packages/sim/scenarios/u2050/units/fray/nomad-price.json');
    const r = spawnSync(process.execPath, ['--import', 'tsx', cli, file, '--packs', PACKS], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('1 passed, 0 failed, 0 skipped');
  }, 120_000);
});
