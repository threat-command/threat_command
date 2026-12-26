// FI-6c-6: the Fray Skitter's Hop, proved end to end on the real 2050 rules: the `jetPack` component with a `maxRange` (docs/components/jet-pack.md), its first use on a vehicle. The scenario runs
// on the committed rules (it must pass, every recorded hash matching, and replay from its command log) and again on copies of the rules in which one mechanism is gone or loosened (it must fail,
// on a named check): no jet pack, no range limit. A checkpoint inside the flight restores to the same hashes and runs on identically.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/fray');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };

/** A packs directory holding a copy of the 2050 rules in which `edit` has changed the Skitter's components; how many it changed. */
function skitterEdited(edit: (components: Component[]) => { components: Component[]; changed: number }): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-skitter-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string; components: Component[] }[] };
  let changed = 0;
  for (const o of doc.entries) {
    if (o.id !== 'u2050.Skitter') continue;
    const r = edit(o.components);
    o.components = r.components;
    changed += r.changed;
  }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

const without = (type: string) => skitterEdited((cs) => ({ components: cs.filter((c) => c.type !== type), changed: cs.filter((c) => c.type === type).length }));
const set = (type: string, patch: (c: Component) => void) => skitterEdited((cs) => {
  let changed = 0;
  for (const c of cs) if (c.type === type) { patch(c); changed++; }
  return { components: cs, changed };
});

const FILE = 'skitter-hop.json';
const ID = 'u2050.units.fray.skitter-hop';
const MUTATIONS: { what: string; make: () => { dir: string; changed: number }; failing: RegExp[] }[] = [
  { what: 'the Skitter has no jet pack component (it does not cross the wall)', make: () => without('jetPack'), failing: [/FAIL position: s1 closest to \(1040, 300\) by tick 700/] },
  { what: 'the jet pack has no range limit (the point 300 away is flown to, no refusal event)', make: () => set('jetPack', (c) => { delete c.config['maxRange']; }), failing: [/FAIL maxExcursion: s2 got [\d.]+ from \(800, 600\)/, /FAIL event: 0 commandRejected events, expected 1/] },
];

describe("the Skitter's Hop on the real 2050 rules", () => {
  it('has the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('skitter-') && f.endsWith('.json')).sort()).toEqual([FILE]);
  });

  it('passes on the committed rules, every bound and every recorded hash, and replays from its command log', () => {
    const r = cli([join(DIR, FILE), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain(`PASS  ${ID}`);
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
  }, 240_000);

  for (const m of MUTATIONS) {
    it(`${FILE} fails when ${m.what}, on the named check`, () => {
      const { dir, changed } = m.make();
      expect(changed, 'the mutation changed no component: it would prove nothing').toBe(1);
      const r = cli([join(DIR, FILE), '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  ${ID}`);
      for (const re of m.failing) expect(r.out).toMatch(re);
    }, 240_000);
  }

  it('a checkpoint inside the flight (620, 630) and after the landing (700) restores to the same hashes and runs on identically', () => {
    const r = cli([join(DIR, FILE), '--packs', PACKS, '--checkpoint-at', '620,630,700', '--checkpoint-continue', '10']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 300_000);
});
