// FI-6c-9 (the Razor's Launch, docs/components/launch-passenger.md): the scenarios `razor-*` of packages/sim/scenarios/u2050/units/fray run once on the committed rules (they must pass, every
// recorded hash holding, and replay from their command logs) and once on copies of the rules in which the mechanism is taken out or loosened (each must fail, on a NAMED check). A checkpoint taken
// in the air (tick 135, mid-flight) and while the Tick holds (tick 170) restores to the same hashes and runs on identically, and a save that leaves out the latch's `thrown` state fails at the
// flight's checkpoint naming it.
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

/** A packs directory holding a copy of the 2050 rules in which `edit` has changed the components of the object `id`; how many components it changed. */
function edited(id: string, edit: (components: Component[]) => { components: Component[]; changed: number }): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-razor-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string; components: Component[] }[] };
  let changed = 0;
  for (const o of doc.entries) {
    if (o.id !== id) continue;
    const r = edit(o.components);
    o.components = r.components;
    changed += r.changed;
  }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

const without = (id: string, type: string) => edited(id, (cs) => ({ components: cs.filter((c) => c.type !== type), changed: cs.filter((c) => c.type === type).length }));
const set = (id: string, type: string, patch: (c: Component) => void) => edited(id, (cs) => {
  let changed = 0;
  for (const c of cs) if (c.type === type) { patch(c); changed++; }
  return { components: cs, changed };
});

const FILES = ['razor-launch.json'];
const MUTATIONS: { file: string; id: string; what: string; make: () => { dir: string; changed: number }; failing: RegExp[] }[] = [
  {
    file: 'razor-launch.json', id: 'u2050.units.fray.razor-launch',
    what: 'the Razor has no launch component (its Launch is refused, the Tick never leaves the Razor)',
    make: () => without('u2050.Razor', 'launchPassenger'),
    failing: [/FAIL object: v2 disabled 0 at tick 200, expected 1/],
  },
  {
    file: 'razor-launch.json', id: 'u2050.units.fray.razor-launch',
    what: 'the landing range is 0 (a Tick that lands against a vehicle\'s edge does not clamp on)',
    make: () => set('u2050.Tick', 'latch', (c) => { c.config['landRange'] = 0; }),
    failing: [/FAIL object: v2 disabled 0 at tick 200, expected 1/],
  },
  {
    file: 'razor-launch.json', id: 'u2050.units.fray.razor-launch',
    what: 'the landing range is 100 (a free Tick lands 70 short of a Ram and clamps on, where it should land free)',
    make: () => set('u2050.Tick', 'latch', (c) => { c.config['landRange'] = 100; }),
    failing: [/FAIL object: v3 disabled 1 at tick 200, expected 0/],
  },
];

describe("the Razor's Launch on the real 2050 rules", () => {
  it('has the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('razor-') && f.endsWith('.json')).sort()).toEqual(FILES);
    expect(new Set(MUTATIONS.map((m) => m.file))).toEqual(new Set(FILES));
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const m of MUTATIONS) expect(r.out).toContain(`PASS  ${m.id}`);
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2); // the live run and its replay
    expect(r.out.match(/: SAME/g)?.length).toBe(1);
  }, 300_000);

  for (const m of MUTATIONS) {
    it(`${m.file} fails when ${m.what}, on the named check`, () => {
      const { dir, changed } = m.make();
      expect(changed, 'the mutation changed no component: it would prove nothing').toBe(1);
      const r = cli([join(DIR, m.file), '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  ${m.id}`);
      for (const re of m.failing) expect(r.out).toMatch(re);
    }, 240_000);
  }

  it('checkpoints taken in the air (135) and while the Tick holds (170) restore to the same hashes and run on identically', () => {
    const r = cli([join(DIR, 'razor-launch.json'), '--packs', PACKS, '--checkpoint-at', '135,170', '--checkpoint-continue', '200']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 300_000);

  it("a save that leaves out the latch's thrown state fails at the checkpoint in the air, naming the latch", () => {
    const r = cli([join(DIR, 'razor-launch.json'), '--packs', PACKS, '--checkpoint-at', '135', '--checkpoint-continue', '200', '--checkpoint-omit', 'latch.thrown']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL checkpoint at tick 135: .*\(latch\)\.thrown/);
  }, 120_000);
});
