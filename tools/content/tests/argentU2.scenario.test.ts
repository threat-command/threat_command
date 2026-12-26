// U2 of the generals build plan (docs/plans/2050-generals-build.md section 8): the Argent Canopy. The scenarios in packages/sim/scenarios/u2050/argent/ run on the committed 2050 rules (every check
// and every recorded hash holds), and again on a copy of the rules with the one thing taken out (each must fail, and a NAMED check must be the one that does): the Canopy without its dome, with a
// dome that never recharges, with a dome that stops no missile. A last test shows only the Hardlight general can build the Canopy (its rank-2 card gives the science).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/argent');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; buildable?: string; components: Component[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-u2-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsPath = join(dir, 'u2050-rules/rules/objects.json');
  const objects = JSON.parse(readFileSync(objectsPath, 'utf8')) as { entries: ObjectEntry[] };
  const changed = edit(objects.entries);
  writeFileSync(objectsPath, JSON.stringify(objects, null, 2));
  return { dir, changed };
}

const byId = (objects: ObjectEntry[], id: string): ObjectEntry => objects.find((o) => o.id === id) as ObjectEntry;
const noDome = (objects: ObjectEntry[]): number => { const c = byId(objects, 'u2050.Canopy'); const n = c.components.length; c.components = c.components.filter((x) => x.type !== 'domeShield'); return n - c.components.length; };
const setDome = (key: string, value: unknown) => (objects: ObjectEntry[]): number => { let n = 0; for (const c of byId(objects, 'u2050.Canopy').components) if (c.type === 'domeShield') { c.config[key] = value; n++; } return n; };

const CASES: { file: string; edit: (objects: ObjectEntry[]) => number; mutation: string; failing: RegExp }[] = [{
  file: 'canopy-dome-soaks.json',
  mutation: 'the Canopy has no dome, so the Anvil under it takes the fire in full',
  edit: noDome,
  failing: /FAIL object: covered health 740 at tick 150, expected 1010\.\.1010/,
}, {
  file: 'canopy-dome-runs-out.json',
  mutation: 'the Canopy has no dome, so there is no pool to run out',
  edit: noDome,
  failing: /FAIL object: canopy shield 0 at tick 150, expected 60\.\.60/,
}, {
  file: 'canopy-dome-runs-out.json',
  mutation: 'the dome never recharges',
  edit: setDome('rechargePerSecond', 0),
  failing: /FAIL object: canopy shield 0 at tick 520, expected 408\.\.408/,
}, {
  file: 'canopy-stops-missiles.json',
  mutation: 'the Canopy has no dome, so the missiles aimed at the Anvil under it land',
  edit: noDome,
  failing: /FAIL object: covered health 794 at tick 400, expected 1010\.\.1010/,
}, {
  file: 'canopy-stops-missiles.json',
  mutation: 'the dome stops no missile kind: the missiles reach the Anvil and the pool pays their damage, not 60 each',
  edit: setDome('interceptKinds', []),
  failing: /FAIL object: canopy shield \d+ at tick 400, expected 420\.\.420/,
}];

describe('U2: the Canopy\'s dome soaks fire, runs out, recharges and stops missiles', () => {
  for (const c of CASES) {
    const file = join(DIR, c.file);
    it(`${c.file} passes on the committed rules`, () => {
      const r = cli([file, '--packs', PACKS]);
      expect(r.out, r.out + r.err).toMatch(/1 passed, 0 failed/);
    }, 120_000);
    it(`${c.file} fails, on the named check, when ${c.mutation}`, () => {
      const { dir, changed } = mutated(c.edit);
      expect(changed).toBeGreaterThan(0);
      const r = cli([file, '--packs', dir]);
      expect(r.code).not.toBe(0);
      expect(r.out).toMatch(c.failing);
    }, 120_000);
  }

  it('the Canopy is the Hardlight general\'s card unit: buildable only with that general and its card, and only the Hardlight Foundry bar trains it', () => {
    const rules = (name: string): { entries: Record<string, unknown>[] } => JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules', name), 'utf8')) as { entries: Record<string, unknown>[] };
    const canopy = byId(rules('objects.json').entries as unknown as ObjectEntry[], 'u2050.Canopy');
    expect(canopy.buildable).toBe('yes');
    expect((canopy as unknown as { prerequisites: unknown[] }).prerequisites).toEqual([{ upgrade: 'u2050.Upgrade_GeneralHardlight' }, { science: 'u2050.Science_Unit_Canopy' }]);
    const sets = (rules('commandSets.json').entries as { id: string; slots: { command: string }[] }[]).filter((c) => c.slots.some((x) => x.command === 'u2050.Cmd_TrainCanopy')).map((c) => c.id);
    expect(sets).toEqual(['u2050.Set_Foundry_Hardlight']);
    expect(canopy.components.find((x) => x.type === 'domeShield')?.config).toEqual({ radius: 110, capacity: 600, rechargePerSecond: 60, delaySeconds: 5, interceptCost: 60, interceptKinds: ['smallMissile', 'ballisticMissile', 'artilleryShell'] });
  });
});
