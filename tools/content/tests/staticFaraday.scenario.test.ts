// FI-6b-6: the Kiln Static's Faraday field, proved end to end on the real 2050 rules (docs/components/aura.md "Status aura"). Each scenario runs on the committed rules (it must pass, every recorded hash
// matching) and again on a copy in which the Static's aura component is gone (it must fail, on a named check). Save and replay: a checkpoint inside the field's effect restores to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/kiln');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A packs directory holding a copy of the 2050 rules without the components whose key starts with `prefix`, and how many were removed. */
function packsWithout(prefix: string): { dir: string; removed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-faraday-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { components: { key: string }[] }[] };
  let removed = 0;
  for (const o of doc.entries) {
    const keep = o.components.filter((c) => !c.key.startsWith(prefix));
    removed += o.components.length - keep.length;
    o.components = keep;
  }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, removed };
}

const SCENARIOS: Record<string, { what: string; failing: RegExp }> = {
  'static-faraday.json': { what: 'the Ram beside the Static is subdued like the one 205 away', failing: /FAIL object: r1 disabled 1 at tick 15, expected false/ },
  'static-faraday-override.json': { what: 'the Wraith turns the Blockhouse the Static stands beside', failing: /FAIL owner: bh is owned by a at tick 2000, expected b/ },
  'static-faraday-tap.json': { what: 'a Tap is placed on the furnace the Static stands beside', failing: /FAIL event: 0 commandRejected events where \{"reason":"invalidTarget"\}, expected 1/ },
};

describe('the Static\'s Faraday field on the real 2050 rules', () => {
  it('has the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('static-faraday') && f.endsWith('.json')).sort()).toEqual(Object.keys(SCENARIOS).sort());
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([...Object.keys(SCENARIOS).map((f) => join(DIR, f)), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of Object.keys(SCENARIOS)) expect(r.out, f).toContain(`PASS  u2050.units.kiln.${f.replace('.json', '')}`);
    expect(r.out).toContain('3 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(6); // each scenario twice: the run and its replay
  }, 240_000);

  for (const [file, m] of Object.entries(SCENARIOS)) {
    it(`${file} fails when the Static has no Faraday aura (${m.what}), on the named check`, () => {
      const { dir, removed } = packsWithout('ab.StaticFaraday.');
      expect(removed, 'the mutation removed no component: it would prove nothing').toBe(1);
      const r = cli([join(DIR, file), '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  u2050.units.kiln.${file.replace('.json', '')}`);
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }

  it('a checkpoint inside the subdual (tick 12), after it ends (300) and at the end of the run (590) restores to the same hashes and runs on identically', () => {
    const r = cli([join(DIR, 'static-faraday.json'), '--packs', PACKS, '--checkpoint-at', '12,300,590', '--checkpoint-continue', '10']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);
});
