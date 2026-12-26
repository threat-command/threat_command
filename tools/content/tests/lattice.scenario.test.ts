// The Sentinel's Lattice Protocol on the real 2050 rules (docs/plans/null-directive-completion.md WP5, docs/components/lattice.md): the scenario packages/sim/scenarios/u2050/generals/grid-linked-sentinels.json
// runs on the committed rules (every bound and recorded hash holds), and again on copies of the rules with one mechanism taken out (it must fail, and a NAMED check must be the one that does).
// The mechanisms: the component `lattice` on the Sentinel, the armour set the Grid general's upgrade switches on, and the grant the lattice waits for (Linked Sentinels came to Grid from Null's Defensive mode, N8).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/generals/grid-linked-sentinels.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed the Sentinel's components; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (sentinel: ObjectEntry) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-lattice-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const path = join(dir, 'u2050-rules/rules/objects.json');
  const objects = JSON.parse(readFileSync(path, 'utf8')) as { entries: ObjectEntry[] };
  const changed = edit(objects.entries.find((o) => o.id === 'u2050.Sentinel') as ObjectEntry);
  writeFileSync(path, JSON.stringify(objects, null, 2));
  return { dir, changed };
}

const MUTATIONS: { mutation: string; edit: (s: ObjectEntry) => number; failing: RegExp }[] = [{
  mutation: 'the Sentinel has no lattice component',
  edit: (s) => { const before = s.components.length; s.components = s.components.filter((c) => c.type !== 'lattice'); return before - s.components.length; },
  failing: /FAIL health: a1 health 6[0-9.]+, expected 641\.87\.\.641\.89/,
}, {
  mutation: 'the Grid grant does not switch the lattice armour on (the armour-set module is off the Sentinel)',
  edit: (s) => { const before = s.components.length; s.components = s.components.filter((c) => c.type !== 'upgrade.armorSet'); return before - s.components.length; },
  failing: /FAIL health: a1 health 6[0-9.]+, expected 641\.87\.\.641\.89/,
}, {
  mutation: 'the lattice waits for the Swarm general instead of Grid (the Grid player no longer shares)',
  edit: (s) => { let n = 0; for (const c of s.components) if (c.type === 'lattice') { c.config.requiresUpgrade = 'u2050.Upgrade_GeneralSwarm'; n++; } return n; },
  failing: /FAIL health: a2 health 650, expected 641\.87\.\.641\.89/,
}];

describe('the Lattice Protocol on the real 2050 rules', () => {
  it('passes on the committed rules: every bound and every recorded hash', () => {
    const r = cli([FILE, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.generals.grid-linked-sentinels');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    // the numbers the bounds pin: c1, with no lattice, loses 30.45; each of a's three loses 8.12 (30.45 x 0.8 lattice armour / 3); the far Sentinel and c's others nothing
    expect(r.out).toMatch(/health: a1 health 641\.88, expected 641\.87\.\.641\.89/);
    expect(r.out).toMatch(/health: a3 health 641\.88, expected 641\.87\.\.641\.89/);
    expect(r.out).toMatch(/health: aFar health 650, expected/);
    expect(r.out).toMatch(/health: c1 health 619\.55, expected 619\.54\.\.619\.56/);
    expect(r.out).toMatch(/health: c2 health 650, expected/);
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
  }, 120_000);

  for (const m of MUTATIONS) {
    it(`fails when ${m.mutation}, on the named check`, () => {
      const { dir, changed } = mutated(m.edit);
      expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
      const r = cli([FILE, '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain('FAIL  u2050.generals.grid-linked-sentinels');
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }
});
