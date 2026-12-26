// Kiln's Heat on the real 2050 rules (docs/plans/2050-faction-identity.md section 4.2 and done-when 3, docs/components/heat.md): the scenarios
// packages/sim/scenarios/u2050/abilities/heat-{overheat,coolant,crowd}.json run on the committed rules (every bound and recorded hash holds), again on copies of the rules with one mechanism taken out
// (each must fail, and a NAMED check must be the one that does), and with save/load checkpoints taken mid-overheat (the restored world must agree hash for hash; leaving the heat out of the save must fail).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/abilities');
const OVERHEAT = join(DIR, 'heat-overheat.json');
const COOLANT = join(DIR, 'heat-coolant.json');
const CROWD = join(DIR, 'heat-crowd.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[] };
type GameDataEntry = { weaponBonuses: { condition: string; field: string; percent: number }[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[], gameData: GameDataEntry) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-heat-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsPath = join(dir, 'u2050-rules/rules/objects.json');
  const gameDataPath = join(dir, 'u2050-rules/rules/gameData.json');
  const objects = JSON.parse(readFileSync(objectsPath, 'utf8')) as { entries: ObjectEntry[] };
  const gameData = JSON.parse(readFileSync(gameDataPath, 'utf8')) as { entries: GameDataEntry[] };
  const changed = edit(objects.entries, gameData.entries[0] as GameDataEntry);
  writeFileSync(objectsPath, JSON.stringify(objects, null, 2));
  writeFileSync(gameDataPath, JSON.stringify(gameData, null, 2));
  return { dir, changed };
}

const ram = (objects: ObjectEntry[]): ObjectEntry => objects.find((o) => o.id === 'u2050.Ram') as ObjectEntry;
const heatConfigs = (objects: ObjectEntry[]): Record<string, unknown>[] => ram(objects).components.filter((c) => c.type === 'heat').map((c) => c.config);

const MUTATIONS: { scenario: string; id: string; mutation: string; edit: (objects: ObjectEntry[], gameData: GameDataEntry) => number; failing: RegExp }[] = [{
  scenario: OVERHEAT, id: 'u2050.abilities.heat-overheat',
  mutation: 'the Ram has no heat component, so nothing overheats or burns',
  edit: (objects) => { const r = ram(objects); const before = r.components.length; r.components = r.components.filter((c) => c.type !== 'heat'); return before - r.components.length; },
  failing: /FAIL health: ramA health 415, expected 282\.99\.\.283\.01/,
}, {
  scenario: OVERHEAT, id: 'u2050.abilities.heat-overheat',
  mutation: 'the heat bonus rows are gone from the weapon bonus table, so hot fire hits no harder',
  edit: (_o, gd) => { const before = gd.weaponBonuses.length; gd.weaponBonuses = gd.weaponBonuses.filter((b) => !b.condition.startsWith('heat')); return before - gd.weaponBonuses.length; },
  failing: /FAIL health: depot health 740, expected 658\.99\.\.659\.01/,
}, {
  scenario: OVERHEAT, id: 'u2050.abilities.heat-overheat',
  mutation: 'the splash radius is 1, so the Ram beside the burning one is spared',
  edit: (objects) => { const cs = heatConfigs(objects); for (const c of cs) c.splashRadius = 1; return cs.length; },
  failing: /FAIL health: ramB health 415, expected 381\.99\.\.382\.01/,
}, {
  scenario: OVERHEAT, id: 'u2050.abilities.heat-overheat',
  mutation: 'the cap is 100000, so the Ram never overheats',
  edit: (objects) => { const cs = heatConfigs(objects); for (const c of cs) c.cap = 100000; return cs.length; },
  failing: /FAIL health: ramA health 415, expected 282\.99\.\.283\.01/,
}, {
  scenario: COOLANT, id: 'u2050.abilities.heat-coolant',
  mutation: 'Coolant is not read (the factor is 1), so the burn is whole',
  edit: (objects) => { const cs = heatConfigs(objects); for (const c of cs) c.coolantFactor = 1; return cs.length; },
  failing: /FAIL health: ramA health 283, expected 348\.99\.\.349\.01/,
}, {
  scenario: CROWD, id: 'u2050.abilities.heat-crowd',
  mutation: 'the share does not grow with the overheated neighbours (crowdStep 0)',
  edit: (objects) => { const cs = heatConfigs(objects); for (const c of cs) c.crowdStep = 0; return cs.length; },
  failing: /FAIL health: ramA health 250, expected 230\.19\.\.230\.21/,
}];

describe('Kiln Heat on the real 2050 rules', () => {
  it('a Ram firing without pause reaches the cap and takes self-damage, a Ram beside it takes less, one far away none; the heat raised the damage', () => {
    const r = cli([OVERHEAT, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.abilities.heat-overheat');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    // 11 burns of 12 on the firing Ram, 11 shares of 3 on the one beside it; 24.5 x 18 = 441 on the Depot (1100 down to 659)
    expect(r.out).toMatch(/health: ramA health 283, expected 282\.99\.\.283\.01/);
    expect(r.out).toMatch(/health: ramB health 382, expected 381\.99\.\.382\.01/);
    expect(r.out).toMatch(/health: ramC health 415, expected 414\.99\.\.415\.01/);
    expect(r.out).toMatch(/health: depot health 659\.00, expected 658\.99\.\.659\.01/);
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
  }, 120_000);

  it('with Coolant both Rams take half: 66 and 16.5 against 132 and 33', () => {
    const r = cli([COOLANT, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.abilities.heat-coolant');
    expect(r.out).toMatch(/health: ramA health 349, expected 348\.99\.\.349\.01/);
    expect(r.out).toMatch(/health: ramB health 398\.50, expected 398\.49\.\.398\.51/);
    expect(r.out).toMatch(/health: depot health 659\.00, expected/);
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
  }, 120_000);

  it('a crowd that overheats hurts itself more: two Rams end at 230.2, a lone one beside an idle neighbour at 283', () => {
    const r = cli([CROWD, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.abilities.heat-crowd');
    expect(r.out).toMatch(/health: ramA health 230\.20, expected 230\.19\.\.230\.21/);
    expect(r.out).toMatch(/health: ramB health 230\.20, expected 230\.19\.\.230\.21/);
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
  }, 120_000);

  for (const m of MUTATIONS) {
    it(`fails when ${m.mutation}, on the named check`, () => {
      const { dir, changed } = mutated(m.edit);
      expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
      const r = cli([m.scenario, '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  ${m.id}`);
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }

  describe('save and load', () => {
    it('checkpoints taken before the cap (100), mid-overheat (250) and after the first burn (290) restore to the same hashes and run on identically', () => {
      const r = cli([OVERHEAT, '--packs', PACKS, '--checkpoint-at', '100,250,290', '--checkpoint-continue', '300']);
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
      expect(r.out).toMatch(/checkpoints: 3 of 3 reached \(tick\+continued: 100\+300 250\+300 290\+300\)/);
      expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }, 120_000);

    for (const field of ['overheated', 'heat']) {
      it(`a save that leaves out the heat's ${field} fails at the mid-overheat checkpoint, naming the heat component`, () => {
        const r = cli([OVERHEAT, '--packs', PACKS, '--checkpoint-at', '250', '--checkpoint-continue', '300', '--checkpoint-omit', `heat.${field}`]);
        expect(r.code).toBe(1);
        expect(r.out).toMatch(new RegExp(`FAIL checkpoint at tick 250: .*\\(heat\\)\\.${field}`));
      }, 120_000);
    }
  });
});
