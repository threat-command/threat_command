// FI-6c-12 (the Sell Scrap toggle, moved from the cut Scrapyard to the Chop Shop): each scenario of packages/sim/scenarios/u2050/units/fray named sell-scrap* runs twice, once on the committed rules (it must pass,
// every recorded hash holding) and once on a copy in which the mechanism is removed or loosened (it must fail, and a NAMED check must be the one that does).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/fray');
const PACKS = join(REPO, 'content/packs');

type Any = Record<string, any>;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A copy of the 2050 rules with `edit` applied to the parsed objects and weapons documents. */
function mutated(edit: (objects: Any[], weapons: Any[]) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-6c12-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const ofile = join(dir, 'u2050-rules/rules/objects.json');
  const wfile = join(dir, 'u2050-rules/rules/weapons.json');
  const o = JSON.parse(readFileSync(ofile, 'utf8')) as { entries: Any[] };
  const w = JSON.parse(readFileSync(wfile, 'utf8')) as { entries: Any[] };
  edit(o.entries, w.entries);
  writeFileSync(ofile, JSON.stringify(o, null, 2));
  writeFileSync(wfile, JSON.stringify(w, null, 2));
  return dir;
}

const obj = (objects: Any[], id: string): Any => objects.find((x) => x.id === id)!;
const comp = (o: Any, key: string): Any => o.components.find((c: Any) => c.key === key)!;
const copyOf = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

interface Mutation { mutation: string; edit: (objects: Any[], weapons: Any[]) => void; failing: RegExp }

const SCENARIOS: Record<string, Mutation[]> = {
  'sell-scrap.json': [
    {
      mutation: 'the Chop Shop has no exchange component',
      edit: (objects) => { const o = obj(objects, 'u2050.ChopShop'); o.components = o.components.filter((c: Any) => c.type !== 'exchange'); },
      failing: /FAIL money: f money 237 at tick 1100, expected 246/,
    },
    {
      mutation: 'the Chop Shop has no reserve',
      edit: (objects) => { const o = obj(objects, 'u2050.ChopShop'); o.components.find((c: Any) => c.type === 'exchange')!.config.reserve = 0; },
      failing: /FAIL player: f scrap \d+ at tick 1700, expected 300/,
    },
  ],
  'sell-scrap-toggle-off.json': [{
    mutation: 'the Chop Shop has no exchange component',
    edit: (objects) => { const o = obj(objects, 'u2050.ChopShop'); o.components = o.components.filter((c: Any) => c.type !== 'exchange'); },
    failing: /FAIL player: f scrap 475 at tick 1400, expected 455/,
  }],
};

const FILES = Object.keys(SCENARIOS).sort();

describe('the Fray 6c-12 Sell Scrap scenarios on the real 2050 rules', () => {
  it('are exactly the scenarios the mutations below cover', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('sell-scrap') && f.endsWith('.json')).sort()).toEqual(FILES);
  });

  it('the Chop Shop has no passive income', () => {
    const doc = JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/objects.json'), 'utf8')) as { entries: Any[] };
    expect(obj(doc.entries, 'u2050.ChopShop').components.map((c: Any) => c.type)).not.toContain('autoDeposit');
  });

  it('pass on the committed rules, every bound and every recorded hash', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('2 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2);
  }, 240_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const r = cli([join(DIR, file), '--packs', mutated(m.edit)]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.units.fray.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }

  it('a checkpoint taken while the sale runs (and one after it stops) restores to the same hashes and runs on identically', () => {
    const r = cli([join(DIR, 'sell-scrap.json'), join(DIR, 'sell-scrap-toggle-off.json'), '--packs', PACKS, '--checkpoint-at', '1045,1200,1750', '--checkpoint-continue', '90']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 2 of 2 scenarios pass, 0 fail');
  }, 240_000);

  it('a checkpoint that leaves the toggle out is refused', () => {
    const r = cli([join(DIR, 'sell-scrap.json'), '--packs', PACKS, '--checkpoint-at', '1045', '--checkpoint-continue', '90', '--checkpoint-omit', 'exchange.on']);
    expect(r.code).not.toBe(0);
  }, 240_000);
});
