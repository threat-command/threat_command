// Low power on the real 2050 rules (solar.io's report 20261025-190334, "I'm over power limits, but nothing happened"): the scenarios of packages/sim/scenarios/u2050/power run on the committed
// rules (every bound and recorded hash holds), and each one runs again on a copy of the rules with its mechanism taken out (it must fail, and a NAMED check must be the one that does).
// The mechanisms: production slower while the supply ratio is under 1 (the game-data penalty), the kind `powered` (a powered structure is disabled `underpowered` in a brown-out),
// and the pause of a disabled object's special powers (a sim rule, broken by hand in the report; here the kind is taken from the Lance so it is never off).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/power');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Rules = { entries: { id: string; kinds: string[] }[] };

type Plans = { entries: { id: string; scripts?: { name: string; when: { kind: string }[][] }[] }[] };

/** A packs directory holding a copy of the 2050 rules after `edit` has changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: Rules, gameData: Record<string, unknown>, plans: Plans) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-power-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsFile = join(dir, 'u2050-rules/rules/objects.json');
  const gameFile = join(dir, 'u2050-rules/rules/gameData.json');
  const plansFile = join(dir, 'u2050-rules/rules/skirmishAi.json');
  const objects = JSON.parse(readFileSync(objectsFile, 'utf8')) as Rules;
  const game = JSON.parse(readFileSync(gameFile, 'utf8')) as Record<string, unknown>;
  const plans = JSON.parse(readFileSync(plansFile, 'utf8')) as Plans;
  const changed = edit(objects, game, plans);
  writeFileSync(objectsFile, JSON.stringify(objects, null, 2));
  writeFileSync(gameFile, JSON.stringify(game, null, 2));
  writeFileSync(plansFile, JSON.stringify(plans, null, 2));
  return { dir, changed };
}

/** Takes the power gate out of the Kiln plan's Rotary Turret defence (the `excessPower` condition of its `Build Defense` script). */
const ungateKilnTurret = (_o: Rules, _g: Record<string, unknown>, plans: Plans): number => {
  let n = 0;
  for (const p of plans.entries) if (p.id === 'u2050.FactionKiln') for (const s of p.scripts ?? []) if (s.name === 'Build Defense') for (const g of s.when) {
    const kept = g.filter((c) => c.kind !== 'excessPower');
    n += g.length - kept.length;
    g.splice(0, g.length, ...kept);
  }
  return n;
};

/** Sets each named key wherever it occurs in the document (the game data's own nesting is not this test's business); returns how many it set. */
function setEverywhere(node: unknown, values: Record<string, number>): number {
  let n = 0;
  if (Array.isArray(node)) for (const x of node) n += setEverywhere(x, values);
  else if (typeof node === 'object' && node !== null) {
    const rec = node as Record<string, unknown>;
    for (const k of Object.keys(rec)) {
      if (k in values) { rec[k] = values[k]; n++; } else n += setEverywhere(rec[k], values);
    }
  }
  return n;
}

/** Takes the kind `powered` off the named objects. */
const unpower = (...ids: string[]) => (objects: Rules): number => {
  let n = 0;
  for (const o of objects.entries) if (ids.includes(o.id) && o.kinds.includes('powered')) { o.kinds = o.kinds.filter((k) => k !== 'powered'); n++; }
  return n;
};

const SCENARIOS: Record<string, { mutation: string; edit: (objects: Rules, gameData: Record<string, unknown>) => number; failing: RegExp }[]> = {
  'low-power-production.json': [{
    mutation: 'the low-energy production penalty is taken out of the game data',
    edit: (_o, g) => setEverywhere(g, { lowEnergyPenaltyModifier: 0, maxLowEnergyProductionSpeed: 1 }),
    failing: /FAIL interval: 480 ticks from productionStarted \(tick 1\) to unitProduced \(tick 481\), expected 620\.\.620/,
  }],
  'low-power-defence.json': [{
    mutation: 'the Interceptor is not a powered structure',
    edit: unpower('u2050.Interceptor'),
    failing: /FAIL object: ic disabled 0 at tick 700, expected true/,
  }],
  'low-power-kiln-ai.json': [{
    mutation: 'the Kiln plan builds its Rotary Turret with no spare power (the power gate taken out of Build Defense): the grid browns out',
    edit: ungateKilnTurret,
    failing: /FAIL player: k brownOut 1 at tick 3000, expected false/,
  }],
  'low-power-rotary-turret.json': [{
    mutation: 'the Rotary Turret is not a powered structure (it stays on through the brown-out and fires)',
    edit: unpower('u2050.RotaryTurret'),
    failing: /FAIL object: rt disabled 0 at tick 700, expected true/,
  }],
  'low-power-superweapon.json': [{
    mutation: 'the Orbital Lance is not a powered structure (so it is never off and its countdown never pauses)',
    edit: unpower('u2050.OrbitalLance'),
    failing: /FAIL object: ol disabled 0 at tick 1500, expected true/,
  }, {
    mutation: 'a disabled object\'s special powers are not paused (gameData pausePowersWhenDisabled off)',
    edit: (_o, g) => setEverywhere(g, { pausePowersWhenDisabled: false }),
    failing: /FAIL power: a's u2050\.Power_DroneCloud ready at tick 8200, expected not ready/,
  }],
};
const FILES = Object.keys(SCENARIOS).sort();

describe('low power on the real 2050 rules', () => {
  it('are the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.startsWith('low-power-') && f.endsWith('.json')).sort()).toEqual(FILES); // (the Blackout's scenarios share the folder: blackout.scenario.test.ts)
    expect(FILES.length).toBe(5);
  });

  it('pass on the committed rules, every bound and every recorded hash', () => {
    const r = cli(FILES.map((f) => join(DIR, f)).concat(['--packs', PACKS]));
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of FILES) expect(r.out, f).toContain(`PASS  u2050.power.${f.replace('.json', '')}`);
    expect(r.out).toContain('5 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(5);
    // the numbers the bounds pin: the underpowered base makes its Sabre 140 ticks later, the Interceptor is silent for the brown-out, the Lance is ready 1000 ticks late
    expect(r.out).toMatch(/interval: 480 ticks from productionStarted \(tick 1\) to unitProduced \(tick 481\), expected 480\.\.480/);
    expect(r.out).toMatch(/event: 0 weaponFired events where \{"source":"ic"\} in ticks 600\.\.1199, expected 0/);
    expect(r.out).toMatch(/power: a's u2050\.Power_DroneCloud ready \(rising edge\) at tick 9100, expected 9100/);
  }, 120_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const { dir, changed } = mutated(m.edit);
        expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
        const r = cli([join(DIR, file), '--packs', dir]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.power.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }
});
