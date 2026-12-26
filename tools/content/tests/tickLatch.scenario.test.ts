// FI-6c-8 (the Fray Tick's Latch, docs/components/latch.md): the scenarios `tick-*` of packages/sim/scenarios/u2050/units/fray run twice, once on the committed rules (they must pass, every recorded hash
// holding, and replay from their command logs) and once on copies of the rules in which the mechanism is taken out or loosened (each must fail, on a NAMED check). A checkpoint taken while the Tick
// holds (tick 100, inside the clamp) and after the blast (250) restores to the same hashes and runs on identically, and a save that leaves out the latch record fails at that checkpoint naming it.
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
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-tick-'));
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

const FILES = ['tick-latch-faraday.json', 'tick-latch-timeout.json', 'tick-latch.json'];
const MUTATIONS: { file: string; id: string; what: string; make: () => { dir: string; changed: number }; failing: RegExp[] }[] = [
  {
    file: 'tick-latch.json', id: 'u2050.units.fray.tick-latch',
    what: 'the Tick has no latch component (the order is refused, the Rigger is never held)',
    make: () => without('u2050.Tick', 'latch'),
    failing: [/FAIL object: v disabled 0 at tick 150, expected 1/],
  },
  {
    file: 'tick-latch-timeout.json', id: 'u2050.units.fray.tick-latch-timeout',
    what: 'the hold is 60 seconds instead of 15 (the Tick has not blown at tick 500)',
    make: () => set('u2050.Tick', 'latch', (c) => { c.config['seconds'] = 60; }),
    failing: [/FAIL object: v disabled 1 at tick 500, expected 0/],
  },
  {
    file: 'tick-latch-faraday.json', id: 'u2050.units.fray.tick-latch-faraday',
    what: 'the Static has no Faraday aura (the Rigger beside it is latched, nothing is refused)',
    make: () => without('u2050.Static', 'aura'),
    failing: [/FAIL event: 0 commandRejected events where \{"reason":"invalidTarget"\}, expected 1/],
  },
];

describe("the Tick's Latch on the real 2050 rules", () => {
  it('has the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('tick-') && f.endsWith('.json')).sort()).toEqual(FILES);
    expect(new Set(MUTATIONS.map((m) => m.file))).toEqual(new Set(FILES));
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const m of MUTATIONS) expect(r.out).toContain(`PASS  ${m.id}`);
    expect(r.out).toContain('3 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(6); // each scenario: the live run and its replay
    expect(r.out.match(/: SAME/g)?.length).toBe(3);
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

  it('checkpoints taken while the Tick holds (100) and after the blast (250) restore to the same hashes and run on identically', () => {
    const r = cli([join(DIR, 'tick-latch.json'), '--packs', PACKS, '--checkpoint-at', '100,250', '--checkpoint-continue', '200']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 300_000);

  for (const field of ['until', 'vehicle']) {
    it(`a save that leaves out the latch's ${field} fails at the checkpoint inside the hold, naming the latch`, () => {
      const r = cli([join(DIR, 'tick-latch.json'), '--packs', PACKS, '--checkpoint-at', '100', '--checkpoint-continue', '200', '--checkpoint-omit', `latch.${field}`]);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(new RegExp(`FAIL checkpoint at tick 100: .*\\(latch\\)\\.${field}`));
    }, 120_000);
  }
});
