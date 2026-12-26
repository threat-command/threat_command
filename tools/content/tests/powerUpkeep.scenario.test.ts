// Null Directive power upkeep on the real 2050 rules (P2 of the pilot, docs/components/power-upkeep.md): the scenarios of packages/sim/scenarios/u2050/upkeep run on the committed rules
// (every bound and recorded hash holds), and each one runs again on a copy of the rules with one mechanism taken out (it must fail, and a NAMED check must be the one that does).
// The mechanisms: the draw itself (the component `powerUpkeep`), the tiers (the faction's `brownoutTiers`), the fire-rate cut (the game-data weapon bonus row `brownout`), the offline tier
// (the kind `powered`), the production penalty (the game data), and the Herald's negative draw. The sim-side mechanisms (the draw ends at death, recovery is immediate, the tier-2 condition
// is cleared) are broken in source by hand and reported with the change; this file covers what the data can break.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/upkeep');
const PACKS = join(REPO, 'content/packs');
const ND = 'u2050.FactionNullDirective';

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; faction: string; kinds: string[]; components: Component[] };
type Files = { objects: { entries: ObjectEntry[] }; gameData: Record<string, unknown>; factions: { entries: { id: string; brownoutTiers?: unknown }[] } };

/** A packs directory holding a copy of the 2050 rules after `edit` has changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (files: Files) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-upkeep-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const path = (name: string): string => join(dir, `u2050-rules/rules/${name}.json`);
  const files: Files = {
    objects: JSON.parse(readFileSync(path('objects'), 'utf8')) as Files['objects'],
    gameData: JSON.parse(readFileSync(path('gameData'), 'utf8')) as Files['gameData'],
    factions: JSON.parse(readFileSync(path('factions'), 'utf8')) as Files['factions'],
  };
  const changed = edit(files);
  writeFileSync(path('objects'), JSON.stringify(files.objects, null, 2));
  writeFileSync(path('gameData'), JSON.stringify(files.gameData, null, 2));
  writeFileSync(path('factions'), JSON.stringify(files.factions, null, 2));
  return { dir, changed };
}

/** Sets each named key wherever it occurs in the document; returns how many it set. */
function setEverywhere(node: unknown, values: Record<string, number>): number {
  let n = 0;
  if (Array.isArray(node)) for (const x of node) n += setEverywhere(x, values);
  else if (typeof node === 'object' && node !== null) {
    const rec = node as Record<string, unknown>;
    for (const k of Object.keys(rec)) {
      if (k in values) { rec[k] = values[k] as number; n++; } else n += setEverywhere(rec[k], values);
    }
  }
  return n;
}

const nullDirective = (f: Files): ObjectEntry[] => f.objects.entries.filter((o) => o.faction === ND);

/** Takes the component `powerUpkeep` off every Null Directive object (or only the named ones). */
const noUpkeep = (...only: string[]) => (f: Files): number => {
  let n = 0;
  for (const o of nullDirective(f)) {
    if (only.length > 0 && !only.includes(o.id)) continue;
    const before = o.components.length;
    o.components = o.components.filter((c) => c.type !== 'powerUpkeep');
    n += before - o.components.length;
  }
  return n;
};

const SCENARIOS: Record<string, { mutation: string; edit: (f: Files) => number; failing: RegExp }[]> = {
  'null-directive-brownout-tiers.json': [{
    mutation: 'no unit draws power (the component powerUpkeep is off every Null Directive object)',
    edit: noUpkeep(),
    failing: /FAIL player: a energyConsumption 1 at tick 10, expected 9/,
  }, {
    mutation: 'the faction has no brown-out tiers',
    edit: (f) => { let n = 0; for (const e of f.factions.entries) if (e.id === ND && e.brownoutTiers !== undefined) { delete e.brownoutTiers; n++; } return n; },
    failing: /FAIL player: a brownoutTier 0 at tick 610, expected 1/,
  }, {
    mutation: 'a tier-2 brown-out does not cut the rate of fire (the game data row brownout is 100 percent)',
    edit: (f) => { let n = 0; setEverywhere(f.gameData, {}); const walk = (x: unknown): void => { if (Array.isArray(x)) x.forEach(walk); else if (typeof x === 'object' && x !== null) { const r = x as Record<string, unknown>; if (r.condition === 'brownout') { r.percent = 100; n++; } else Object.values(r).forEach(walk); } }; walk(f.gameData); return n; },
    failing: /FAIL event: (2[0-4]) weaponFired events where \{"source":"s1"\} in ticks 1300\.\.1599, expected 12\.\.16/,
  }, {
    mutation: 'the Sentinel is not a powered structure (it never goes offline)',
    edit: (f) => { let n = 0; for (const o of f.objects.entries) if (o.id === 'u2050.Sentinel' && o.kinds.includes('powered')) { o.kinds = o.kinds.filter((k) => k !== 'powered'); n++; } return n; },
    failing: /FAIL object: sn disabled 0 at tick 1810, expected true/,
  }, {
    mutation: 'the low-energy production penalty is taken out of the game data',
    edit: (f) => setEverywhere(f.gameData, { lowEnergyPenaltyModifier: 0, maxLowEnergyProductionSpeed: 1 }),
    failing: /FAIL templateCount: a has 3 u2050\.Mite at tick 795, expected 2\.\.2/,
  }],
  'null-directive-herald-and-death.json': [{
    mutation: 'the Herald draws nothing (its negative draw is gone)',
    edit: noUpkeep('u2050.Herald'),
    failing: /FAIL player: a energyProduction 4 at tick 310, expected 8/,
  }, {
    mutation: 'the Herald draws power instead of supplying it (draw +4)',
    edit: (f) => { let n = 0; for (const o of nullDirective(f)) if (o.id === 'u2050.Herald') for (const c of o.components) if (c.type === 'powerUpkeep') { c.config.draw = 4; n++; } return n; },
    failing: /FAIL player: a energyProduction 4 at tick 310, expected 8/,
  }],
  'null-directive-herald-field.json': [{
    mutation: 'the Herald has no field (the component heraldField is off the Herald)',
    edit: (f) => { let n = 0; for (const o of nullDirective(f)) if (o.id === 'u2050.Herald') { const before = o.components.length; o.components = o.components.filter((c) => c.type !== 'heraldField'); n += before - o.components.length; } return n; },
    failing: /FAIL event: 1[0-9] weaponFired events where \{"source":"s1"\} in ticks 200\.\.499, expected 20\.\.24/,
  }, {
    mutation: 'the field covers the whole map (range 100000)',
    edit: (f) => { let n = 0; for (const o of nullDirective(f)) if (o.id === 'u2050.Herald') for (const c of o.components) if (c.type === 'heraldField') { c.config.range = 100000; n++; } return n; },
    failing: /FAIL event: 2[0-9] weaponFired events where \{"source":"s2"\} in ticks 200\.\.499, expected 11\.\.15/,
  }],
};
const FILES = Object.keys(SCENARIOS).sort();

describe('Null Directive power upkeep on the real 2050 rules', () => {
  it('are the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()).toEqual(FILES);
    expect(FILES.length).toBe(3);
  });

  it('pass on the committed rules, every bound and every recorded hash', () => {
    const r = cli([DIR, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of FILES) expect(r.out, f).toContain(`PASS  u2050.upkeep.${f.replace('.json', '')}`);
    expect(r.out).toContain('3 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(3);
    // the numbers the bounds pin: the tiers in order, the shots cut from 22 to 13 in 300 ticks, the Sentinel silent for the offline tier, the Herald's 8 supply
    expect(r.out).toMatch(/player: a brownoutTier 1 at tick 610, expected 1/);
    expect(r.out).toMatch(/player: a brownoutTier 2 at tick 1210, expected 2/);
    expect(r.out).toMatch(/player: a brownoutTier 3 at tick 1810, expected 3/);
    expect(r.out).toMatch(/player: a brownoutTier 0 at tick 2610, expected 0/);
    expect(r.out).toMatch(/event: 21 weaponFired events where \{"source":"s1"\} in ticks 700\.\.999/);
    expect(r.out).toMatch(/event: 13 weaponFired events where \{"source":"s1"\} in ticks 1300\.\.1599/);
    expect(r.out).toMatch(/event: 0 weaponFired events where \{"source":"sn"\} in ticks 1810\.\.2599, expected 0/);
    expect(r.out).toMatch(/player: a energyProduction 8 at tick 310, expected 8/);
    // the Herald's field: beside it the Stalker fires 21 times in 300 ticks, 500 away 13 (the rate cut to 60 percent), and once the Herald is dead both fire 13
    expect(r.out).toMatch(/event: 21 weaponFired events where \{"source":"s1"\} in ticks 200\.\.499, expected 20\.\.24/);
    expect(r.out).toMatch(/event: 13 weaponFired events where \{"source":"s2"\} in ticks 200\.\.499, expected 11\.\.15/);
    expect(r.out).toMatch(/event: 13 weaponFired events where \{"source":"s1"\} in ticks 700\.\.999, expected 11\.\.15/);
  }, 120_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const { dir, changed } = mutated(m.edit);
        expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
        const r = cli([join(DIR, file), '--packs', dir]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.upkeep.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }
});
