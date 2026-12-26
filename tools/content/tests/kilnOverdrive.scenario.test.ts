// Kiln Overdrive (docs/plans/2050-long-term-income.md section 3.2, track C): each scenario of packages/sim/scenarios/u2050/kiln named kiln-overdrive* runs on the committed rules (it must pass, every
// recorded hash holding), and the mechanisms are broken one at a time on a copy of the rules (the scenario must fail, and a NAMED check must be the one that does). A save taken mid-cycle must
// restore, and one that leaves out the toggle or the heat must fail.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/overdrive');
const PACKS = join(REPO, 'content/packs');

type Any = Record<string, any>;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A copy of the 2050 rules with `edit` applied to the parsed objects; it returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (furnace: Any) => number): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-overdrive-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: Any[] };
  const changed = edit(doc.entries.find((x) => x.id === 'u2050.FusionFurnace')!);
  expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return dir;
}
const cfg = (furnace: Any, type: string): Any => furnace.components.find((c: Any) => c.type === type).config;

interface Mutation { file: string; mutation: string; edit: (furnace: Any) => number; failing: RegExp }

const MUTATIONS: Mutation[] = [
  {
    file: 'kiln-overdrive.json', mutation: 'the furnace has no exchange component, so the toggle pays nothing',
    edit: (f) => { const n = f.components.length; f.components = f.components.filter((c: Any) => c.type !== 'exchange'); return n - f.components.length; },
    failing: /FAIL money: k money 0 at tick 130, expected 16/,
  },
  {
    file: 'kiln-overdrive.json', mutation: 'the heat gain is half (2.5 a second)',
    edit: (f) => { cfg(f, 'exchange').heatPerSecond = 2.5; return 1; },
    failing: /FAIL object: f heat 5 at tick 160, expected 9\.99\.\.10\.01/,
  },
  {
    file: 'kiln-overdrive.json', mutation: 'the heat has no burn, so a furnace left on at the cap takes no damage',
    edit: (f) => { cfg(f, 'heat').burnPerSecond = 0; return 1; },
    failing: /FAIL object: f health 900 at tick 880, expected 779\.99\.\.780\.01/,
  },
  {
    file: 'kiln-overdrive.json', mutation: 'the splash radius is 1, so the Blockhouse beside the burning furnace is spared',
    edit: (f) => { cfg(f, 'heat').splashRadius = 1; return 1; },
    failing: /FAIL object: b health 850 at tick 880, expected 819\.99\.\.820\.01/,
  },
  {
    file: 'kiln-overdrive-coolant.json', mutation: 'Coolant is not read (the factor is 1), so the heat gain is whole',
    edit: (f) => { cfg(f, 'heat').coolantFactor = 1; return 1; },
    failing: /FAIL object: f heat 100 at tick 700, expected 49\.99\.\.50\.01/,
  },
  {
    file: 'kiln-overdrive-limit.json', mutation: 'the toggle has no limit, so a fourth furnace turns on',
    edit: (f) => { const c = cfg(f, 'exchange'); const had = 'limit' in c; delete c.limit; return had ? 1 : 0; },
    failing: /FAIL object: f4 heat 15 at tick 199, expected 0\.\.0/,
  },
  {
    file: 'kiln-overdrive-locked.json', mutation: 'the toggle has no upgrade lock, so it pays without the Overdrive upgrade',
    edit: (f) => { const c = cfg(f, 'exchange'); const had = 'requiresUpgrade' in c; delete c.requiresUpgrade; return had ? 1 : 0; },
    failing: /FAIL money: k money 160 at tick 400, expected 0/,
  },
];

const FILES = readdirSync(DIR).filter((f) => f.startsWith('kiln-overdrive') && f.endsWith('.json')).sort();

describe('Kiln Overdrive on the real 2050 rules', () => {
  it('the five scenarios are the ones the mutations and checks below cover', () => {
    expect(FILES).toEqual(['kiln-overdrive-coolant.json', 'kiln-overdrive-limit.json', 'kiln-overdrive-locked.json', 'kiln-overdrive-off.json', 'kiln-overdrive.json']);
  });

  it('a furnace on pays 16 a second and reaches the cap at 20 s; left on it burns and its neighbour takes splash', () => {
    const r = cli([join(DIR, 'kiln-overdrive.json'), '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.kiln.overdrive');
    expect(r.out).toMatch(/money: k money 16 at tick 130, expected 16/);
    expect(r.out).toMatch(/heat 95 at tick 699, expected/);
    expect(r.out).toMatch(/heat 100 at tick 700, expected/);
    expect(r.out).toMatch(/money: k money 320 at tick 700, expected 320/);
    expect(r.out).toMatch(/object: f health 780 at tick 880, expected/);
    expect(r.out).toMatch(/object: b health 820 at tick 880, expected/);
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
  }, 240_000);

  it('with Coolant the cap comes at 40 s; a fourth furnace is refused; without the upgrade nothing happens; switched off it cools', () => {
    const files = ['kiln-overdrive-coolant.json', 'kiln-overdrive-limit.json', 'kiln-overdrive-locked.json', 'kiln-overdrive-off.json'];
    const r = cli([...files.map((f) => join(DIR, f)), '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('4 passed, 0 failed, 0 skipped');
    expect(r.out).toMatch(/object: f heat 97\.50 at tick 1299, expected/);
    expect(r.out).toMatch(/object: f heat 100 at tick 1300, expected/);
    expect(r.out).toMatch(/object: f4 heat 0 at tick 199, expected 0\.\.0/);
    expect(r.out).toMatch(/money: k money 48 at tick 130, expected 48/);
    expect(r.out).toMatch(/money: k money 0 at tick 400, expected 0/);
    expect(r.out).toMatch(/money: k money 144 at tick 1000, expected 144/);
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(4);
  }, 240_000);

  for (const m of MUTATIONS) {
    it(`${m.file} fails when ${m.mutation}, on the named check`, () => {
      const dir = mutated(m.edit);
      const r = cli([join(DIR, m.file), '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(m.failing);
    }, 240_000);
  }

  describe('save and load', () => {
    const SCN = join(DIR, 'kiln-overdrive.json');
    it('checkpoints taken while the heat builds (400) and after the first burn (760) restore to the same hashes and run on identically', () => {
      const r = cli([SCN, '--packs', PACKS, '--checkpoint-at', '400,760', '--checkpoint-continue', '200']);
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
      expect(r.out).toMatch(/checkpoints: 2 of 2 reached/);
      expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }, 240_000);

    for (const field of ['exchange.on', 'exchange.next', 'heat.heat']) {
      it(`a save that leaves out ${field} fails at the mid-cycle checkpoint`, () => {
        const r = cli([SCN, '--packs', PACKS, '--checkpoint-at', '400', '--checkpoint-continue', '200', '--checkpoint-omit', field]);
        expect(r.code).toBe(1);
        expect(r.out).toMatch(/FAIL checkpoint at tick 400/);
      }, 240_000);
    }
  });
});
