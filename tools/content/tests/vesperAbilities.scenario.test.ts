// FI-6b-4: the Kiln Vesper's three powers, proved end to end on the real 2050 rules: Grapple (the `jetPack` component with a `maxRange`, docs/components/jet-pack.md), Yank (a `pull` tether,
// docs/components/tether.md) and Flashover (docs/components/flashover.md). Each scenario runs on the committed rules (it must pass, every recorded hash matching, and replay from its command log)
// and again on copies of the rules in which one mechanism is gone or loosened (it must fail, on a named check): no jet pack, no range limit, no pull, no reach, no Flashover, a mark that never
// ends. A checkpoint inside each effect restores to the same hashes and runs on identically.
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

type Component = { key: string; type: string; config: Record<string, unknown> };

/** A packs directory holding a copy of the 2050 rules in which `edit` has changed the Vesper's components; how many it changed. */
function vesperEdited(edit: (components: Component[]) => { components: Component[]; changed: number }): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-vesper-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string; components: Component[] }[] };
  let changed = 0;
  for (const o of doc.entries) {
    if (o.id !== 'u2050.Vesper') continue;
    const r = edit(o.components);
    o.components = r.components;
    changed += r.changed;
  }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

const without = (type: string) => vesperEdited((cs) => ({ components: cs.filter((c) => c.type !== type), changed: cs.filter((c) => c.type === type).length }));
const set = (type: string, patch: (c: Component) => void) => vesperEdited((cs) => {
  let changed = 0;
  for (const c of cs) if (c.type === type) { patch(c); changed++; }
  return { components: cs, changed };
});

interface Case { file: string; id: string; mutations: { what: string; make: () => { dir: string; changed: number }; failing: RegExp[] }[] }

const CASES: Case[] = [
  {
    file: 'vesper-grapple.json', id: 'u2050.units.kiln.vesper-grapple',
    mutations: [
      { what: 'the Vesper has no jet pack component (she does not cross the wall)', make: () => without('jetPack'), failing: [/FAIL position: v1 closest to \(1100, 300\) by tick 700/] },
      { what: 'the jet pack has no range limit (the point 600 away is flown to)', make: () => set('jetPack', (c) => { delete c.config['maxRange']; }), failing: [/FAIL maxExcursion: v2 got [\d.]+ from \(800, 600\)/, /FAIL event: 0 commandRejected events, expected 1/] },
    ],
  },
  {
    file: 'vesper-yank.json', id: 'u2050.units.kiln.vesper-yank',
    mutations: [
      { what: 'the Vesper has no tether component (the target stays where it is)', make: () => without('tether'), failing: [/FAIL position: s1 ends [\d.]+ from \(200, 300\), expected within 30/] },
      { what: 'the tether has no reach limit (the target 300 away is pulled)', make: () => set('tether', (c) => { c.config['range'] = 9999; c.config['leash'] = 9999; }), failing: [/FAIL maxExcursion: s2 got [\d.]+ from \(500, 600\)/] },
    ],
  },
  {
    file: 'vesper-flashover.json', id: 'u2050.units.kiln.vesper-flashover',
    mutations: [
      { what: 'the Vesper has no flashover component (the marked Depot\'s attacker builds heat and burns)', make: () => without('flashover'), failing: [/FAIL health: ramA health [\d.]+, expected 414\.99\.\.415\.01/] },
      { what: 'the mark never ends (the shots after tick 1510 stay cold)', make: () => set('flashover', (c) => { c.config['seconds'] = 9999; }), failing: [/FAIL health: depotA health 830, expected 826\.39\.\.826\.41/] },
    ],
  },
];

describe('the Vesper\'s Grapple, Yank and Flashover on the real 2050 rules', () => {
  it('has the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('vesper-') && f.endsWith('.json')).sort()).toEqual(CASES.map((c) => c.file).sort());
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([...CASES.map((c) => join(DIR, c.file)), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const c of CASES) expect(r.out, c.file).toContain(`PASS  ${c.id}`);
    expect(r.out).toContain('3 passed, 0 failed, 0 skipped');
  }, 240_000);

  for (const c of CASES) {
    for (const m of c.mutations) {
      it(`${c.file} fails when ${m.what}, on the named check`, () => {
        const { dir, changed } = m.make();
        expect(changed, 'the mutation changed no component: it would prove nothing').toBe(1);
        const r = cli([join(DIR, c.file), '--packs', dir]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  ${c.id}`);
        for (const re of m.failing) expect(r.out).toMatch(re);
      }, 240_000);
    }
  }

  it('a checkpoint inside the Grapple flight (620, 630), inside the Yank pull (615, 620) and inside the Flashover mark (1300, 1520) restores to the same hashes and runs on identically', () => {
    for (const [file, at] of [['vesper-grapple.json', '620,630,700'], ['vesper-yank.json', '615,620,700'], ['vesper-flashover.json', '1300,1520,1680']] as const) {
      const r = cli([join(DIR, file), '--packs', PACKS, '--checkpoint-at', at, '--checkpoint-continue', '10']);
      expect(r.err, file).toBe('');
      expect(r.code, file).toBe(0);
      expect(r.out, file).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }
  }, 300_000);
});
