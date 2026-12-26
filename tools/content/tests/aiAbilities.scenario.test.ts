// Phase J, the match half: three skirmish AIs (Argent, Kiln, Fray, each started at rank 3) buy their sciences, research their upgrades and fire their powers inside a ten-minute match,
// and the same match fails when the plans lose those entries. The CLI is run as a real subprocess, as `npm run scenario -- <file> --packs content/packs --map-refs ...` does.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/ai-abilities.json');
const PACKS = join(REPO, 'content/packs');
const REFS = join(REPO, 'packages/mapkit/cli/mapRefs.ts');

function cli(args: string[]) {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

describe('the AI abilities match (u2050.ai-abilities-3p)', () => {
  it('plays: the AIs buy their sciences, research their upgrades, fire their powers; all 600 recorded hashes hold; the replay from the command log is the same', () => {
    const a = cli([FILE, '--packs', PACKS, '--map-refs', REFS, '--replay']);
    expect(a.err).toBe('');
    expect(a.code).toBe(0);
    expect(a.out).toContain('PASS  u2050.ai-abilities-3p');
    expect(a.out).toMatch(/\d+ upgradeCompleted events where \{"player":2,"upgrade":"u2050\.Upgrade_RailRotors"\}/);
    expect(a.out).toMatch(/SAME/);
  }, 180_000);

  it('fails when the plans lose their sciences, upgrade scripts and power scripts: every bound on a purchase, an upgrade or a fired power goes red, and only those', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-nopowers-'));
    cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
    const file = join(dir, 'u2050-rules/rules/skirmishAi.json');
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    for (const plan of doc.entries) {
      plan.sideInfo.skillSets = [];
      plan.scripts = plan.scripts.filter((s: any) => !s.name.startsWith('Upgrade ') && !s.name.startsWith('Fire '));
    }
    writeFileSync(file, JSON.stringify(doc));
    const sc = JSON.parse(readFileSync(FILE, 'utf8'));
    delete sc.hashes; // the bounds must be what fails
    const path = join(dir, 'ai-abilities.json');
    writeFileSync(path, JSON.stringify(sc));
    const r = cli([path, '--packs', dir, '--map-refs', REFS]);
    expect(r.code).toBe(1);
    // seven bounds go red (eight until the Kiln's Barrage firings moved to the pooled proof, aiAbilities.pooled.scenario.test.ts) after the Zero Hour strip (FI-1): the purchases, upgrades and named powers the plans lost (the any-power count stays green: the abilities doctrine fires Taps and captures with no skill set; the structure and Needle bounds are pooled in aiAbilities.pooled.scenario.test.ts)
    const failed = r.out.split('\n').filter((l) => /^\s+FAIL /.test(l));
    expect(failed.length).toBe(1); // 2026-12-17: the Argent Logistics AI bound moved to the pooled proof (solar.io, Buzz 8z1ggfmg9q3m), so the Kiln Rail Rotors is the one left; // FI-7 F0: the old powers are gone, so the upgrades are the only bounds the plans' scripts carry (the cards arrive with their powers; the six rank grants still read 6)
    for (const l of failed) expect(l, l).toMatch(/upgradeCompleted/);
    expect(r.out).toMatch(/FAIL event: 0 upgradeCompleted events where \{"player":2/);
  }, 180_000);
});
