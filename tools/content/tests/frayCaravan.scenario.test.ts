// FI-6c-13a (Caravans: Cache and Ark, Quick Hitch): each scenario of packages/sim/scenarios/u2050/units/fray named fray-cache*, fray-caravan*, fray-ark* or fray-quick* runs on the committed rules (it must pass, every
// recorded hash holding) and on a copy in which the mechanism is removed (it must fail, and a NAMED check must be the one that does). A save that leaves out a packed state field fails at the checkpoint.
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

/** A copy of the 2050 rules with `edit` applied to the parsed objects document. */
function mutated(edit: (objects: Any[]) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-caravan-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const ofile = join(dir, 'u2050-rules/rules/objects.json');
  const o = JSON.parse(readFileSync(ofile, 'utf8')) as { entries: Any[] };
  edit(o.entries);
  writeFileSync(ofile, JSON.stringify(o, null, 2));
  return dir;
}

const obj = (objects: Any[], id: string): Any => objects.find((x) => x.id === id)!;

interface Mutation { mutation: string; edit: (objects: Any[]) => void; failing: RegExp }

const SCENARIOS: Record<string, Mutation[]> = {
  'fray-caravan-victory.json': [
    {
      mutation: 'the Caravan does not count for victory (no caravan kind)',
      edit: (objects) => { const o = obj(objects, 'u2050.Caravan'); o.kinds = o.kinds.filter((k: string) => k !== 'caravan'); },
      failing: /FAIL victory: gameOver at tick \d+ with winners \[e\], expected \[f\]/,
    },
  ],
  'fray-cache-relocate.json': [
    {
      mutation: 'the Caravan has no unpack component',
      edit: (objects) => { const o = obj(objects, 'u2050.Caravan'); o.components = o.components.filter((c: Any) => c.type !== 'unpack'); },
      failing: /FAIL templateCount: f has 0 u2050\.Cache at tick 1090, expected 1\.\.1/,
    },
  ],
  'fray-ark-camp.json': [
    {
      mutation: 'the Ark has no unpack component',
      edit: (objects) => { const o = obj(objects, 'u2050.Ark'); o.components = o.components.filter((c: Any) => c.type !== 'unpack'); },
      failing: /FAIL templateCount: f has 1 u2050\.Ark at tick 250, expected 0\.\.0/,
    },
    {
      mutation: 'the Camp has no pack component',
      edit: (objects) => { const o = obj(objects, 'u2050.Camp'); o.components = o.components.filter((c: Any) => c.type !== 'pack'); },
      failing: /FAIL templateCount: f has 0 u2050\.Ark at tick 900, expected 1\.\.1/,
    },
  ],
  'fray-quick-hitch.json': [
    {
      mutation: 'the pack components do not read Quick Hitch (no fastUpgrade)',
      edit: (objects) => {
        for (const o of objects) for (const c of o.components) if (c.type === 'pack' || c.type === 'unpack') delete c.config.fastUpgrade;
      },
      failing: /FAIL templateCount: f has 0 u2050\.Cache at tick 300, expected 1\.\.1/,
    },
  ],
};

const FILES = Object.keys(SCENARIOS).sort();

describe('the Fray 6c-13a Caravan scenarios on the real 2050 rules', () => {
  it('are exactly the scenarios the mutations below cover (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => /^fray-(cache|caravan|ark|quick)/.test(f) && f.endsWith('.json')).sort()).toEqual(FILES);
  });

  it('the Caravan counts for victory, the Cache and the Camp are the only structures that pack, and the Caravan is not bought', () => {
    const doc = JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/objects.json'), 'utf8')) as { entries: Any[] };
    const caravan = obj(doc.entries, 'u2050.Caravan');
    expect(caravan.kinds).toEqual(expect.arrayContaining(['caravan', 'mpCountForVictory', 'vehicle']));
    expect(caravan.kinds).not.toContain('structure');
    expect(caravan.buildable).toBe('no');
    expect(obj(doc.entries, 'u2050.Cache').components.find((c: Any) => c.type === 'pack').config.into).toBe('u2050.Caravan');
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('4 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(8);
  }, 600_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const r = cli([join(DIR, file), '--packs', mutated(m.edit)]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.units.fray.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 180_000);
    }
  }

  it('a checkpoint inside every timed change (the Cache packing, the Caravan unpacking and driving, the Ark unpacking, the Camp packing, the Quick Hitch halves) restores to the same hashes and runs on identically', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS, '--checkpoint-at', '30,100,120,250,350,500,750,1000,1085', '--checkpoint-continue', '150']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 4 of 4 scenarios pass, 0 fail');
  }, 600_000);

  it('a save that leaves out the Camp\'s packable flag fails at the checkpoint inside the Ark\'s unpack, naming the pack component', () => {
    const r = cli([join(DIR, 'fray-ark-camp.json'), '--packs', PACKS, '--checkpoint-at', '120', '--checkpoint-continue', '900', '--checkpoint-omit', 'pack.packable']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL checkpoint at tick 120: .*components\[\d+\]\(pack\)\.packable/);
  }, 300_000);

  it('a save that leaves out the string field `carried` (the restored world\'s own hash then throws) fails at the checkpoint with a named failure, not a crash', () => {
    const r = cli([join(DIR, 'fray-ark-camp.json'), '--packs', PACKS, '--checkpoint-at', '250', '--checkpoint-continue', '150', '--checkpoint-omit', 'pack.carried']);
    expect(r.err).not.toContain('TypeError');
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL checkpoint at tick 250: hash at tick 250: hashing the restored world threw: .*first state difference: a checkpoint of the world threw/);
  }, 300_000);
});
