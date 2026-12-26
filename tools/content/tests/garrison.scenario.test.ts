// O5 (docs/plans/2050-objectives-build.md section 3; solar.io, 2026-12-12: "All four line infantry"): garrisonable neutral buildings, proved on the real 2050 rules. Each scenario in
// packages/sim/scenarios/u2050/garrison runs on the committed rules (it must pass, every recorded hash matching, and again from its own command log) and again on a copy of the
// rules with one feature stripped (it must fail, on a named check). The rules are also read directly for the shape of the variants.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/garrison');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

interface Component { key: string; type: string; config: Record<string, unknown> }
interface Obj { id: string; kinds: string[]; commandSet?: string | null; components: Component[] }

const LINE_INFANTRY = ['u2050.Levy', 'u2050.Partisan', 'u2050.Stalker', 'u2050.Warden'];
const rulesOf = (packs: string): Obj[] => (JSON.parse(readFileSync(join(packs, 'u2050-rules/rules/objects.json'), 'utf8')) as { entries: Obj[] }).entries;
const variantsOf = (objects: Obj[]): Obj[] => objects.filter((o) => o.id.startsWith('u2050.garrison.'));
const garrisonOf = (o: Obj): Component => o.components.find((c) => c.type === 'container.garrison') as Component;

/** A packs directory holding a copy of the 2050 rules in which every object has been through `edit` (it returns whether it changed the object), and how many it changed. */
function packsEdited(edit: (o: Obj) => boolean): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-garrison-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: Obj[] };
  let changed = 0;
  for (const o of doc.entries) if (edit(o)) changed++;
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

const onVariants = (change: (g: Component, o: Obj) => void) => (o: Obj): boolean => {
  if (!o.id.startsWith('u2050.garrison.')) return false;
  change(garrisonOf(o), o);
  return true;
};
const withoutGarrisoner = (id: string) => (o: Obj): boolean => {
  if (o.id !== id) return false;
  o.kinds = o.kinds.filter((k) => k !== 'garrisoner');
  return true;
};

const SCENARIOS: Record<string, { mutation: string; edit: (o: Obj) => boolean; changes: number; failing: RegExp }[]> = {
  'enter-fire.json': [
    { mutation: 'a neutral building admits nobody', edit: onVariants((g) => { g.config['allowNeutralInside'] = false; }), changes: 16, failing: /FAIL owner: st-warden is owned by n at tick 400, expected a/ },
    { mutation: 'the Warden is not a garrisoner', edit: withoutGarrisoner('u2050.Warden'), changes: 1, failing: /FAIL owner: st-warden is owned by n at tick 400, expected a/ },
    { mutation: 'the Partisan is not a garrisoner', edit: withoutGarrisoner('u2050.Partisan'), changes: 1, failing: /FAIL owner: st-partisan is owned by n at tick 400, expected a/ },
    { mutation: 'the Levy is not a garrisoner', edit: withoutGarrisoner('u2050.Levy'), changes: 1, failing: /FAIL owner: st-levy is owned by n at tick 400, expected a/ },
    { mutation: 'the Stalker is not a garrisoner', edit: withoutGarrisoner('u2050.Stalker'), changes: 1, failing: /FAIL owner: st-stalker is owned by n at tick 400, expected a/ },
    { mutation: 'the building is a transport that lets nobody fire (the garrison always lets its occupants fire)', edit: onVariants((g) => { g.type = 'container.transport'; g.config['passengersAllowedToFire'] = false; }), changes: 16, failing: /FAIL object: foe-warden health 1100 at tick 400, expected 0\.\.1090/ },
  ],
  'enemy-attacks.json': [
    { mutation: 'the variants cannot be attacked', edit: onVariants((_g, o) => { o.kinds = [...o.kinds, 'unattackable']; }), changes: 16, failing: /FAIL object: st health 1200 at tick 600, expected 0\.\.1190/ },
  ],
  'needle-kills-rider.json': [
    { mutation: 'the building is immune to garrison-clearing attacks', edit: onVariants((g) => { g.config['immuneToClearBuildingAttacks'] = true; }), changes: 16, failing: /FAIL garrison: st holds 4 occupants at tick 330, expected 3/ },
  ],
  'destroyed-exits.json': [
    { mutation: 'the fall does not hurt the riders', edit: onVariants((g) => { g.config['damagePercentToUnits'] = 0; }), changes: 16, failing: /FAIL object: warden health 145 at tick 505, expected 71\.05\.\.73\.95/ },
    { mutation: 'the fall kills the riders', edit: onVariants((g) => { g.config['damagePercentToUnits'] = 100; }), changes: 16, failing: /FAIL alive: warden dead, expected alive/ },
  ],
  'evacuate.json': [], // the garrison always honours Evacuate (no rule to strip): see the test below, which takes the order out of a copy of the scenario
  'non-line-refused.json': [
    { mutation: 'the building admits any infantry', edit: onVariants((g) => { g.config['allowInsideKindOf'] = ['infantry']; }), changes: 16, failing: /FAIL garrison: st-needle holds 1 occupants at tick 300, expected 0/ },
  ],
};

describe('garrisonable neutral buildings on the real 2050 rules', () => {
  it('has the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()).toEqual(Object.keys(SCENARIOS).sort());
  });

  it('builds 16 variants of the civic props, entered by exactly the four line infantry, capacity by class, riders hurt by half', () => {
    const objects = rulesOf(PACKS);
    const variants = variantsOf(objects);
    expect(variants.map((o) => o.id).sort()).toEqual([
      'u2050.garrison.Barn', 'u2050.garrison.Church', 'u2050.garrison.CivBlock', 'u2050.garrison.CivCottage', 'u2050.garrison.CivHouse', 'u2050.garrison.CivShop', 'u2050.garrison.CivWarehouse', 'u2050.garrison.Farmhouse',
      'u2050.garrison.FireStation', 'u2050.garrison.Hospital', 'u2050.garrison.Motel', 'u2050.garrison.PoliceStation', 'u2050.garrison.RowShop', 'u2050.garrison.SkiLodge', 'u2050.garrison.Supermarket', 'u2050.garrison.TownHouse',
    ]);
    for (const v of variants) {
      expect(v.kinds, v.id).toEqual(expect.arrayContaining(['structure', 'selectable', 'garrisonableUntilDestroyed', 'immuneToCapture']));
      expect(v.kinds, v.id).not.toContain('prop');
      expect(v.kinds, v.id).not.toContain('unattackable');
      const g = garrisonOf(v).config;
      expect(g['allowInsideKindOf'], v.id).toEqual(['garrisoner']);
      expect([g['allowNeutralInside'], g['allowAlliesInside'], g['allowEnemiesInside'], g['damagePercentToUnits']], v.id).toEqual([true, true, false, 50]);
    }
    const capacity = (id: string): unknown => garrisonOf(variants.find((o) => o.id === id) as Obj).config['containMax'];
    expect([capacity('u2050.garrison.CivCottage'), capacity('u2050.garrison.TownHouse'), capacity('u2050.garrison.PoliceStation'), capacity('u2050.garrison.Hospital')]).toEqual([3, 3, 5, 5]);
    expect(objects.filter((o) => o.kinds.includes('garrisoner')).map((o) => o.id).sort()).toEqual(LINE_INFANTRY);
    // the player gets Evacuate and nothing else on the building: it is not theirs to sell
    const sets = (JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/commandSets.json'), 'utf8')) as { entries: { id: string; slots: { slot: number; command: string }[] }[] }).entries;
    expect(sets.find((x) => x.id === 'u2050.Set_Garrison')?.slots).toEqual([{ slot: 1, command: 'u2050.Cmd_Evacuate' }]);
    expect([...new Set(variants.map((v) => v.commandSet))]).toEqual(['u2050.Set_Garrison']);
    // the props themselves are untouched: still scenery
    expect(objects.find((o) => o.id === 'u2050.prop.PoliceStation')?.kinds).toEqual(['structure', 'prop', 'immobile']);
    // Kiln's Blockhouse keeps admitting any infantry
    expect(garrisonOf(objects.find((o) => o.id === 'u2050.Blockhouse') as Obj).config['allowInsideKindOf']).toEqual(['infantry']);
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([DIR, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of Object.keys(SCENARIOS)) expect(r.out, f).toContain(`PASS  u2050.garrison.${f.replace('.json', '')}`);
    expect(r.out).toContain('6 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(12); // each scenario twice: the run and its replay
  }, 300_000);

  for (const [file, list] of Object.entries(SCENARIOS)) {
    for (const m of list) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const { dir, changed } = packsEdited(m.edit);
        expect(changed, 'the mutation changed nothing: it would prove nothing').toBe(m.changes);
        const r = cli([join(DIR, file), '--packs', dir]);
        expect(r.code).toBe(1);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }

  it('evacuate.json fails when nobody orders the evacuation: the riders stay in on their own (the check is not vacuous)', () => {
    const sc = JSON.parse(readFileSync(join(DIR, 'evacuate.json'), 'utf8')) as { commands: { type: string }[] };
    sc.commands = sc.commands.filter((c) => c.type !== 'evacuate');
    expect(sc.commands.length, 'the copy still enters and nothing else').toBe(4);
    const path = join(mkdtempSync(join(tmpdir(), 'gen-u2050-garrison-')), 'evacuate.json');
    writeFileSync(path, JSON.stringify(sc));
    const r = cli([path, '--packs', PACKS]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL contained: warden is inside st-warden at tick 400, expected not inside/);
    expect(r.out).toMatch(/FAIL owner: st-levy is owned by a at tick 400, expected n/);
  }, 120_000);

  it('the Stalker\'s mutation leaves the other three lanes alone (each line infantry is checked on its own)', () => {
    const { dir } = packsEdited(withoutGarrisoner('u2050.Stalker'));
    const r = cli([join(DIR, 'enter-fire.json'), '--packs', dir]);
    expect(r.out).toMatch(/FAIL owner: st-stalker/);
    for (const name of ['warden', 'partisan', 'levy']) expect(r.out).not.toMatch(new RegExp(`FAIL [a-z]+: (st|foe)-${name}`));
  }, 120_000);
});
