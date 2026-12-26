// Fray cuts (cards C3 star and C6): the Tank Trap stops ground vehicles and lets infantry through. The two scenarios of packages/sim/scenarios/u2050/units/fray named tank-trap-* each run twice, once on the
// committed rules (every bound and every recorded hash holding) and once on a copy in which the mechanism is removed (it must fail, and a NAMED check must be the one that does).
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

/** A copy of the 2050 rules with `edit` applied to the parsed objects and locomotors documents. */
function mutated(edit: (objects: Any[], locomotors: Any[]) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-tanktrap-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const ofile = join(dir, 'u2050-rules/rules/objects.json');
  const lfile = join(dir, 'u2050-rules/rules/locomotors.json');
  const o = JSON.parse(readFileSync(ofile, 'utf8')) as { entries: Any[] };
  const l = JSON.parse(readFileSync(lfile, 'utf8')) as { entries: Any[] };
  edit(o.entries, l.entries);
  writeFileSync(ofile, JSON.stringify(o, null, 2));
  writeFileSync(lfile, JSON.stringify(l, null, 2));
  return dir;
}

const obj = (objects: Any[], id: string): Any => objects.find((x) => x.id === id)!;
const loco = (locomotors: Any[], id: string): Any => locomotors.find((x) => x.id === id)!;
const noPass = (objects: Any[]): void => { const o = obj(objects, 'u2050.TankTrap'); o.components = o.components.filter((c: Any) => c.type !== 'infantryPass'); };
const infantryCannot = (_objects: Any[], locomotors: Any[]): void => { for (const id of ['u2050.Loco_Legs']) loco(locomotors, id).surfaces = ['ground']; };
const vehiclesCan = (_objects: Any[], locomotors: Any[]): void => { for (const id of ['u2050.Loco_Treads', 'u2050.Loco_Wheels', 'u2050.Loco_TreadsFast', 'u2050.Loco_WheelsFast']) loco(locomotors, id).surfaces = ['ground', 'rubble']; };

interface Mutation { mutation: string; edit: (objects: Any[], locomotors: Any[]) => void; failing: RegExp }
const SCENARIOS: Record<string, Mutation[]> = {
  'tank-trap-line.json': [
    { mutation: 'the Tank Trap has no infantryPass component (the line is an obstacle to everyone, as before)', edit: noPass, failing: /FAIL position: fi closest to \(100, 500\) by tick 450/ },
    { mutation: 'the infantry locomotor does not list the rubble surface', edit: infantryCannot, failing: /FAIL position: fi closest to \(100, 500\) by tick 450/ },
    { mutation: 'the vehicle locomotors list the rubble surface', edit: vehiclesCan, failing: /FAIL maxExcursion: fv got/ },
  ],
  'tank-trap-gap.json': [
    { mutation: 'the Tank Trap has no infantryPass component', edit: noPass, failing: /FAIL position: fi closest to \(100, 500\) by tick 450/ },
    { mutation: 'the vehicle locomotors list the rubble surface (the vehicles drive over the line instead of round it)', edit: vehiclesCan, failing: /FAIL position: fv closest to \(510, 300\) by tick 600/ },
  ],
};

const FILES = Object.keys(SCENARIOS).sort();

describe('the Tank Trap scenarios on the real 2050 rules', () => {
  it('are exactly the scenarios the mutations below cover', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('tank-trap') && f.endsWith('.json')).sort()).toEqual(FILES);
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

  it('a checkpoint taken while the infantry walk the line (tick 150) and after they arrive (400) restores to the same hashes and runs on identically', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS, '--checkpoint-at', '150,400', '--checkpoint-continue', '90']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 2 of 2 scenarios pass, 0 fail');
  }, 240_000);
});
