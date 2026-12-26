// FI-7 K1: Coolant Burst and Stoke on the real 2050 rules (docs/plans/2050-fi7-powers.md section 4, K1; docs/components/heat-set.md), proved end to end by
// packages/sim/scenarios/u2050/powers/kiln/heat-powers.json. The scenario runs on the committed rules (every bound and recorded hash holds), again with a replay of its own command log,
// again on a copy of the rules in which the two modes are swapped (Coolant Burst takes the Rams to 88 instead of 0, Stoke takes ramE to 0 instead of 88): each named check must then fail.
// A checkpoint taken mid-window (after the press, while the Rams are cold) restores to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/powers/kiln/heat-powers.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[] };

/** A packs directory holding a copy of the 2050 rules with the modes of the two heat powers swapped (zero <-> nearCap); returns how many modes it changed. */
function swappedModes(): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-k1-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsPath = join(dir, 'u2050-rules/rules/objects.json');
  const objects = JSON.parse(readFileSync(objectsPath, 'utf8')) as { entries: ObjectEntry[] };
  let changed = 0;
  for (const o of objects.entries) {
    for (const c of o.components) {
      if (c.type !== 'power.heatSet') continue;
      c.config['mode'] = c.config['mode'] === 'zero' ? 'nearCap' : 'zero';
      changed++;
    }
  }
  writeFileSync(objectsPath, JSON.stringify(objects, null, 2));
  return { dir, changed };
}

describe('Coolant Burst and Stoke on the real 2050 rules', () => {
  it('passes on the committed rules: Coolant leaves the Rams cold for 2 s, Stoke makes the next shot hot (130 percent) and burns the stoked Ram, the cold control is untouched', () => {
    const r = cli([FILE, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.kiln.heat-powers');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out).toMatch(/power: a fired u2050\.Power_CoolantBurst 1 times by tick 4000, expected 1/);
    expect(r.out).toMatch(/power: c fired u2050\.Power_Stoke 1 times by tick 4000, expected 1/);
    expect(r.out).toMatch(/object: ramA health 244\.60 at tick 3720, expected 244\.59\.\.244\.61/);
    expect(r.out).toMatch(/object: depotE health 1076\.60 at tick 3620, expected 1076\.59\.\.1076\.61/);
    expect(r.out).toMatch(/object: ramE health 343 at tick 3800, expected 342\.99\.\.343\.01/);
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
  }, 120_000);

  it('replays from its own command log to the same final hash', () => {
    const r = cli([FILE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/replay u2050\.powers\.kiln\.heat-powers: .*final hash cc952722 vs live cc952722: SAME/);
  }, 120_000);

  it('fails when the modes are swapped, on the named checks: the Rams burn again within 2 s of Coolant, and ramE takes the full 18.00 from a cold start', () => {
    const { dir, changed } = swappedModes();
    expect(changed, 'the mutation changed no mode: it would prove nothing').toBe(2);
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  u2050.powers.kiln.heat-powers');
    expect(r.out).toMatch(/FAIL object: ramA health \d+(\.\d+)? at tick 3720, expected 244\.59\.\.244\.61/);
    expect(r.out).toMatch(/FAIL object: depotE health 1082 at tick 3620, expected 1076\.59\.\.1076\.61/);
    expect(r.out).toMatch(/FAIL object: ramE health 415 at tick 3800, expected 342\.99\.\.343\.01/);
  }, 120_000);

  it('a checkpoint taken after the press (tick 3650) restores to the same hashes', () => {
    const r = cli([FILE, '--packs', PACKS, '--checkpoint-at', '3650', '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);
});
