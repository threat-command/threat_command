// FI-6b-8: the Kiln Hive's unpack and the Drill Yard's pack, proved end to end on the real 2050 rules (docs/components/pack-unpack.md). The scenario runs on the committed rules (it must pass, every recorded hash
// matching) and again on a copy in which the Hive cannot unpack (it must fail, on a named check). Save and replay: checkpoints before, inside and after the change restore to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/hive');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

interface Component { key: string; type: string; config: Record<string, unknown> }

/** A packs directory holding a copy of the 2050 rules in which every component of every object has been through `edit` (it returns the components to keep), and how many it changed. */
function packsEdited(edit: (c: Component, objectId: string) => Component | null): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-hive-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string; components: Component[] }[] };
  let changed = 0;
  for (const o of doc.entries) {
    const next: Component[] = [];
    for (const c of o.components) {
      const e = edit(c, o.id);
      if (e !== c) changed++;
      if (e !== null) next.push(e);
    }
    o.components = next;
  }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

// only the Hive's and the Drill Yard's own components: since FI-6c-13a the Ark, the Caravan, the Cache and the Camp pack and unpack too, and their scenarios have a test of their own
const withoutUnpack = (c: Component, id: string): Component | null => (c.type === 'unpack' && id === 'u2050.Hive' ? null : c);
const withoutPack = (c: Component, id: string): Component | null => (c.type === 'pack' && id === 'u2050.DrillYard' ? null : c);

const SCENARIOS: Record<string, { mutation: string; edit: (c: Component, id: string) => Component | null; failing: RegExp }> = {
  'hive-deploy.json': { mutation: 'the Hive has no unpack component', edit: withoutUnpack, failing: /FAIL exists: b has 0 u2050\.DrillYard at tick 245, expected 1/ },
};

describe('the Hive unpack and the Drill Yard pack on the real 2050 rules', () => {
  it('has the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()).toEqual(Object.keys(SCENARIOS).sort());
  });

  it('passes on the committed rules, every bound and every recorded hash, and replays from its command log', () => {
    const r = cli([DIR, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.units.hive.hive-deploy');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2);
  }, 300_000);

  for (const [file, m] of Object.entries(SCENARIOS)) {
    it(`${file} fails when ${m.mutation}, on the named check`, () => {
      const { dir, changed } = packsEdited(m.edit);
      expect(changed, 'the mutation changed no component: it would prove nothing').toBe(1);
      const r = cli([join(DIR, file), '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  u2050.units.hive.${file.replace('.json', '')}`);
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }

  it('the Drill Yard without pack stays a Yard: the scenario fails at the pack check', () => {
    const { dir, changed } = packsEdited(withoutPack);
    expect(changed).toBe(1);
    const r = cli([join(DIR, 'hive-deploy.json'), '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL exists: b has 1 u2050\.DrillYard at tick 685, expected 0/);
  }, 120_000);

  it('a checkpoint before the press (30), mid-unpack (100), mid-pack (640) and after (700) restores to the same hashes and runs on identically', () => {
    const r = cli([DIR, '--packs', PACKS, '--checkpoint-at', '30,100,500,640,700', '--checkpoint-continue', '100']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 300_000);
});
