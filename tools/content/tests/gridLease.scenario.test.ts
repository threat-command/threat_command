// Track E (the Null Directive's Grid Lease, docs/plans/2050-long-term-income.md): each scenario of packages/sim/scenarios/u2050/economy named grid-lease* runs twice, once on the committed rules (it
// must pass, every recorded hash holding) and once on a copy in which the mechanism is removed or loosened (it must fail, and a NAMED check must be the one that does).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/economy');
const PACKS = join(REPO, 'content/packs');

type Any = Record<string, any>;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A copy of the 2050 rules with `edit` applied to the parsed objects document. */
function mutated(edit: (objects: Any[]) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-lease-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const ofile = join(dir, 'u2050-rules/rules/objects.json');
  const o = JSON.parse(readFileSync(ofile, 'utf8')) as { entries: Any[] };
  edit(o.entries);
  writeFileSync(ofile, JSON.stringify(o, null, 2));
  return dir;
}

const reactorExchange = (objects: Any[]): Any => objects.find((x) => x.id === 'u2050.Reactor')!.components.find((c: Any) => c.type === 'exchange')!;

interface Mutation { mutation: string; edit: (objects: Any[]) => void; failing: RegExp }

const SCENARIOS: Record<string, Mutation[]> = {
  'grid-lease.json': [
    {
      mutation: 'the Reactor has no exchange component',
      edit: (objects) => { const o = objects.find((x) => x.id === 'u2050.Reactor')!; o.components = o.components.filter((c: Any) => c.type !== 'exchange'); },
      failing: /FAIL player: n energyProduction 16 at tick 50, expected 10/,
    },
    {
      mutation: 'the lease pays 20 a period',
      edit: (objects) => { reactorExchange(objects).config.rate = 20; },
      failing: /FAIL money: n money 20 at tick 350, expected 40/,
    },
  ],
  'grid-lease-limit.json': [{
    mutation: 'the limit is four',
    edit: (objects) => { reactorExchange(objects).config.limit = 4; },
    failing: /FAIL player: n energyProduction 4 at tick 50, expected 10/,
  }],
  'grid-lease-locked.json': [{
    mutation: 'the Reactor needs no upgrade',
    edit: (objects) => { reactorExchange(objects).config.requiresUpgrade = ''; },
    failing: /FAIL player: n energyProduction 10 at tick 50, expected 16/,
  }],
};

const FILES = Object.keys(SCENARIOS).sort();

describe('the Null Directive Grid Lease scenarios on the real 2050 rules', () => {
  it('are exactly the scenarios the mutations below cover', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('grid-lease') && f.endsWith('.json')).sort()).toEqual(FILES);
  });

  it('pass on the committed rules, every bound and every recorded hash', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('3 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(3);
  }, 240_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const r = cli([join(DIR, file), '--packs', mutated(m.edit)]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.economy.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }

  it('a checkpoint taken between two payments, while the lease is on (and one after it ended, one with a Reactor dead) restores to the same hashes and runs on identically', () => {
    const r = cli([join(DIR, 'grid-lease.json'), '--packs', PACKS, '--checkpoint-at', '450,1000,1550', '--checkpoint-continue', '150']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    expect(r.out).toMatch(/checkpoints: 3 of 3 reached/);
  }, 240_000);

  for (const field of ['next', 'on', 'leased']) {
    it(`a checkpoint between two payments that leaves out ${field} is refused`, () => {
      const r = cli([join(DIR, 'grid-lease.json'), '--packs', PACKS, '--checkpoint-at', '450', '--checkpoint-continue', '150', '--checkpoint-omit', `exchange.${field}`]);
      expect(r.code).not.toBe(0);
      expect(r.out).toMatch(/FAIL checkpoint at tick 450: .*restored world hashes/);
    }, 240_000);
  }
});
