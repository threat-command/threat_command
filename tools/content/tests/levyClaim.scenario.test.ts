// FI-6b-2: the Kiln Levy's hold-to-claim, proved end to end on the real 2050 rules (docs/components/hold-to-claim.md). Each scenario runs on the committed rules (it must pass, every recorded hash
// matching) and again on a copy in which the claim is broken one way (it must fail, on a named check). Save and replay: checkpoints inside the claim restore to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/claim');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

interface Component { key: string; type: string; config: Record<string, unknown> }

/** A packs directory holding a copy of the 2050 rules in which every component of every object has been through `edit` (it returns the components to keep), and how many it changed. */
function packsEdited(edit: (c: Component) => Component | null): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-claim-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { components: Component[] }[] };
  let changed = 0;
  for (const o of doc.entries) {
    const next: Component[] = [];
    for (const c of o.components) {
      const e = edit(c);
      if (e !== c) changed++;
      if (e !== null) next.push(e);
    }
    o.components = next;
  }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

const withoutClaim = (c: Component): Component | null => (c.type === 'holdToClaim' ? null : c);
const noCrews = (c: Component): Component => (c.type === 'holdToClaim' ? { ...c, config: { ...c.config, crewsFactor: 1 } } : c);
const noContest = (c: Component): Component => (c.type === 'holdToClaim' ? { ...c, config: { ...c.config, contestRange: 1 } } : c);

const SCENARIOS: Record<string, { mutation: string; edit: (c: Component) => Component | null; failing: RegExp }> = {
  'levy-claim.json': { mutation: 'the Levy has no hold-to-claim component', edit: withoutClaim, failing: /FAIL owner: depot is owned by n at tick 1110, expected b/ },
  'levy-claim-crews.json': { mutation: 'the claim ignores Claim Crews', edit: noCrews, failing: /FAIL owner: depot is owned by n at tick 660, expected b/ },
  'levy-claim-contest.json': { mutation: 'enemy infantry no longer contests (range 1)', edit: noContest, failing: /FAIL owner: depot is owned by b at tick 1200, expected n/ },
  'levy-claim-garrison.json': { mutation: 'the Levy has no hold-to-claim component', edit: withoutClaim, failing: /FAIL owner: c1 is owned by n at tick 400, expected b/ },
};

describe('the Levy\'s hold-to-claim on the real 2050 rules', () => {
  it('has the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()).toEqual(Object.keys(SCENARIOS).sort());
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([DIR, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of Object.keys(SCENARIOS)) expect(r.out, f).toContain(`PASS  u2050.units.claim.${f.replace('.json', '')}`);
    expect(r.out).toContain('4 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(8); // each scenario twice: the run and its replay
  }, 300_000);

  for (const [file, m] of Object.entries(SCENARIOS)) {
    it(`${file} fails when ${m.mutation}, on the named check`, () => {
      const { dir, changed } = packsEdited(m.edit);
      expect(changed, 'the mutation changed no component: it would prove nothing').toBe(1);
      const r = cli([join(DIR, file), '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  u2050.units.claim.${file.replace('.json', '')}`);
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }

  it('a checkpoint on the way in (tick 400), at 20 s into the claim (796) and just before the finish (1090) restores to the same hashes and runs on identically', () => {
    const r = cli([DIR, '--packs', PACKS, '--checkpoint-at', '400,796,1090', '--checkpoint-continue', '100']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 4 of 4 scenarios pass, 0 fail');
  }, 300_000);
});
