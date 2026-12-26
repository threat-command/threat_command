// FI-6c-13b (Caravans: the Hideout packs and unpacks): each scenario of packages/sim/scenarios/u2050/units/fray named fray-pack-hideout or fray-hideout-* runs on the committed rules (it must pass, every
// recorded hash holding) and on a copy in which the mechanism is removed (it must fail, and a NAMED check must be the one that does). A save that leaves out what the packed Caravan holds fails at the
// checkpoint taken while it is packed: the persistence break.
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
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-hideout-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const ofile = join(dir, 'u2050-rules/rules/objects.json');
  const o = JSON.parse(readFileSync(ofile, 'utf8')) as { entries: Any[] };
  edit(o.entries);
  writeFileSync(ofile, JSON.stringify(o, null, 2));
  return dir;
}

const obj = (objects: Any[], id: string): Any => objects.find((x) => x.id === id)!;
const component = (o: Any, type: string): Any => o.components.find((c: Any) => c.type === type);

/** The Hideout's pack and the Caravan's unpack no longer carry what the structure hosts (power times, object upgrades). */
const noCarry = (objects: Any[]): void => {
  component(obj(objects, 'u2050.Hideout'), 'pack').config.carry = false;
  component(obj(objects, 'u2050.Caravan'), 'unpack').config.carry = false;
};

interface Mutation { mutation: string; edit: (objects: Any[]) => void; failing: RegExp }

const SCENARIOS: Record<string, Mutation[]> = {
  'fray-hideout-shield.json': [
    {
      mutation: 'the Hideout does not carry its object upgrades through the Caravan',
      edit: noCarry,
      failing: /FAIL sight: a sees hq as visible at tick 1300, expected obscured/,
    },
  ],
  'fray-hideout-victory.json': [
    {
      mutation: 'the Caravan does not count for victory (no caravan kind)',
      edit: (objects) => { const o = obj(objects, 'u2050.Caravan'); o.kinds = o.kinds.filter((k: string) => k !== 'caravan'); },
      failing: /FAIL event: 1 gameOver events in ticks 0\.\.599, expected 0/,
    },
  ],
  'fray-pack-hideout.json': [
    {
      mutation: 'the Hideout does not carry its power times through the Caravan',
      edit: noCarry,
      failing: /FAIL power: f's u2050\.Power_StreetHack ready at tick 5779, expected not ready/,
    },
    {
      mutation: 'the Hideout has no pack component',
      edit: (objects) => { const o = obj(objects, 'u2050.Hideout'); o.components = o.components.filter((c: Any) => c.type !== 'pack'); },
      failing: /FAIL templateCount: f has 1 u2050\.Hideout at tick 400, expected 0\.\.0/,
    },
  ],
};

const FILES = Object.keys(SCENARIOS).sort();

describe('the Fray 6c-13b Hideout scenarios on the real 2050 rules', () => {
  it('are exactly the scenarios the mutations below cover (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => /^fray-(pack-hideout|hideout)/.test(f) && f.endsWith('.json')).sort()).toEqual(FILES);
  });

  it('the Hideout packs into the Caravan, which unpacks back, and both carry what the structure hosts', () => {
    const doc = JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/objects.json'), 'utf8')) as { entries: Any[] };
    const pack = component(obj(doc.entries, 'u2050.Hideout'), 'pack').config;
    expect(pack).toMatchObject({ into: 'u2050.Caravan', always: true, carry: true });
    expect(component(obj(doc.entries, 'u2050.Caravan'), 'unpack').config).toMatchObject({ into: null, always: true, carry: true });
    expect(component(obj(doc.entries, 'u2050.Cache'), 'pack').config.carry).toBe(false);
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('3 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(6);
  }, 600_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const r = cli([join(DIR, file), '--packs', mutated(m.edit)]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.units.fray.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 240_000);
    }
  }

  it('a checkpoint inside every timed change (the Hideout packing, the Caravan packed, the Caravan unpacking, the powers recharging, Base Stealth bought) restores to the same hashes and runs on identically', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS, '--checkpoint-at', '100,250,400,600,900,1100', '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 3 of 3 scenarios pass, 0 fail');
  }, 600_000);

  it('a save that leaves out the power times the packed Caravan holds fails at the checkpoint taken while it is packed, naming the unpack component', () => {
    const r = cli([join(DIR, 'fray-pack-hideout.json'), '--packs', PACKS, '--checkpoint-at', '400', '--checkpoint-continue', '300', '--checkpoint-omit', 'unpack.heldTimers']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL checkpoint at tick 400: .*components\[\d+\]\(unpack\)\.heldTimers/);
  }, 300_000);

  it('a save that leaves out the object upgrades the packed Caravan holds fails at the checkpoint taken while it is packed, naming the unpack component', () => {
    const r = cli([join(DIR, 'fray-hideout-shield.json'), '--packs', PACKS, '--checkpoint-at', '1000', '--checkpoint-continue', '300', '--checkpoint-omit', 'unpack.heldUpgrades']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL checkpoint at tick 1000: .*components\[\d+\]\(unpack\)\.heldUpgrades/);
  }, 300_000);
});
