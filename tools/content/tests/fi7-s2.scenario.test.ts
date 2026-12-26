// FI-7 S2 (the Deep Bore, docs/components/bore.md): the scenario `powers/kiln/deep-bore.json` on the real 2050 rules must pass, and the mutation harness proves it is not inert. Each mutation runs
// the scenario on a copy of the rules; the run must fail on a NAMED check. The plan's two: the collapse weapon zeroed (the Depots stand), and the reach widened to 200 (the Depot 120 off the line is hit). The unit share zeroed leaves the Sabre and the silo owner's Jack at full health (solar.io, 2026-11-25: the bore also hurts units on the line).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const SCENARIO = join(REPO, 'packages/sim/scenarios/u2050/powers/kiln/deep-bore.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A packs directory holding a copy of the 2050 rules, edited by `edit` (which says how many values it changed). */
function packsEdited(edit: (rules: { weapons: { id: string; damage: { primary: number } }[]; objects: { id: string; components: { key: string; config: Record<string, unknown> }[] }[] }) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-s2-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const weaponsFile = join(dir, 'u2050-rules/rules/weapons.json');
  const objectsFile = join(dir, 'u2050-rules/rules/objects.json');
  const weapons = JSON.parse(readFileSync(weaponsFile, 'utf8')) as { entries: never[] };
  const objects = JSON.parse(readFileSync(objectsFile, 'utf8')) as { entries: never[] };
  const changed = edit({ weapons: weapons.entries, objects: objects.entries });
  writeFileSync(weaponsFile, JSON.stringify(weapons));
  writeFileSync(objectsFile, JSON.stringify(objects));
  return { dir, changed };
}

describe('the Deep Bore on the real 2050 rules (FI-7 S2)', () => {
  it('passes every check and every recorded hash of powers/kiln/deep-bore.json', () => {
    const r = cli([SCENARIO, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.kiln.deep-bore');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
  }, 240_000);

  it('a checkpoint taken mid-bore (the drill, then the travel) restores to the same hashes and runs on identically', () => {
    const r = cli([SCENARIO, '--packs', PACKS, '--checkpoint-at', '9050,9200', '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/checkpoints: 2 of 2 reached \(tick\+continued: 9050\+300 9200\+300\)/);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);

  it('fails on a named check when the collapse weapon does no damage: the Depots stand', () => {
    const { dir, changed } = packsEdited((rules) => {
      const w = rules.weapons.find((e) => e.id === 'u2050.Weapon_DeepBoreCollapse');
      if (w === undefined) throw new Error('the collapse weapon is missing');
      w.damage.primary = 0;
      return 1;
    });
    expect(changed).toBe(1);
    const r = cli([SCENARIO, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  u2050.powers.kiln.deep-bore');
    expect(r.out).toMatch(/FAIL alive: s[123] alive, expected dead/);
  }, 240_000);

  it('fails on the Depot 120 off the line when the reach is widened to 200 (the bore hits what it should not)', () => {
    const { dir, changed } = packsEdited((rules) => {
      const fs = rules.objects.find((e) => e.id === 'u2050.FusionSilo');
      const bore = fs?.components.find((c) => c.key === 'pw.DeepBore.1');
      if (bore === undefined) throw new Error('the bore component is missing');
      bore.config['reach'] = 200;
      return 1;
    });
    expect(changed).toBe(1);
    const r = cli([SCENARIO, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  u2050.powers.kiln.deep-bore');
    expect(r.out).toMatch(/FAIL event: [1-9]\d* damaged events where \{"victim":"off"\}, expected 0/);
  }, 240_000);

  it('fails on named health checks when the unit share is zeroed: the Sabre on the line and the silo owner\'s own Jack keep full health', () => {
    const { dir, changed } = packsEdited((rules) => {
      const fs = rules.objects.find((e) => e.id === 'u2050.FusionSilo');
      const bore = fs?.components.find((c) => c.key === 'pw.DeepBore.1');
      if (bore === undefined) throw new Error('the bore component is missing');
      bore.config['unitFraction'] = 0;
      return 1;
    });
    expect(changed).toBe(1);
    const r = cli([SCENARIO, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  u2050.powers.kiln.deep-bore');
    expect(r.out).toMatch(/FAIL health: sab health 240, expected 191\.99\.\.192\.01/);
    expect(r.out).toMatch(/FAIL health: own health 90, expected 71\.99\.\.72\.01/);
  }, 240_000);
});
