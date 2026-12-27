// The Null Directive's three generals on the real 2050 rules (docs/plans/2050-generals-null-build.md slice N8): the scenarios packages/sim/scenarios/u2050/generals/{swarm,colossus,grid,grid-tap,
// grid-blackout,standard-null}.json run on the committed rules (every bound and recorded hash holds), again on copies of the rules with one mechanism taken out (each must fail, and a NAMED
// check must be the one that does), and with save/load checkpoints taken inside the production and the Tap. Every expected number is written out in the scenario files and here. (The Herald and
// the linked Sentinels were the Null Directive's Aggressive and Defensive modes: grid-herald-prerequisite and grid-linked-sentinels are those scenarios, run by modes.test.ts and
// lattice.scenario.test.ts.)
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/generals');
const SWARM = join(DIR, 'swarm.json');
const COLOSSUS = join(DIR, 'colossus.json');
const GRID = join(DIR, 'grid.json');
const TAP = join(DIR, 'grid-tap.json');
const BLACKOUT = join(DIR, 'grid-blackout.json');
const HERALD = join(DIR, 'grid-herald-prerequisite.json');
const STANDARD = join(DIR, 'standard-null.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[]; commandSet?: string; prerequisites?: unknown[] };
type UpgradeEntry = { id: string; playerEffects?: Record<string, unknown> };

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[], upgrades: UpgradeEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-null-generals-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const read = <T>(file: string): { path: string; json: { entries: T[] } } => { const path = join(dir, 'u2050-rules/rules', file); return { path, json: JSON.parse(readFileSync(path, 'utf8')) as { entries: T[] } }; };
  const objects = read<ObjectEntry>('objects.json');
  const upgrades = read<UpgradeEntry>('upgrades.json');
  const changed = edit(objects.json.entries, upgrades.json.entries);
  for (const f of [objects, upgrades]) writeFileSync(f.path, JSON.stringify(f.json, null, 2));
  return { dir, changed };
}

const byId = (objects: ObjectEntry[], id: string): ObjectEntry => objects.find((o) => o.id === id) as ObjectEntry;
/** Drops the components of an object whose key is `key` (the general's own effects are keyed `general.<key>.<kind>.<n>`). */
const dropKey = (o: ObjectEntry, key: string): number => { const before = o.components.length; o.components = o.components.filter((c) => c.key !== key); return before - o.components.length; };
const effectsOf = (upgrades: UpgradeEntry[], id: string): Record<string, unknown> => (upgrades.find((u) => u.id === id) as UpgradeEntry).playerEffects as Record<string, unknown>;
/** Takes one key out of the general's own upgrade: `playerEffects[kind]`, or one factor of `playerEffects.factors`. */
const dropEffect = (upgrades: UpgradeEntry[], id: string, kind: string, factor?: string): number => {
  const e = effectsOf(upgrades, id);
  if (factor === undefined) { const had = e[kind] === undefined ? 0 : 1; delete e[kind]; return had; }
  const f = e['factors'] as Record<string, number>;
  const had = f[factor] === undefined ? 0 : 1;
  delete f[factor];
  return had;
};

// each mutation takes one mechanism out of the rules and must fail the check that names it
const MUTATIONS: { scenario: string; id: string; mutation: string; edit: (objects: ObjectEntry[], upgrades: UpgradeEntry[]) => number; failing: RegExp }[] = [{
  scenario: SWARM, id: 'u2050.generals.swarm',
  mutation: 'Swarm\'s Stalkers and Rippers come one to an order (no quantity)',
  edit: (_o, upgrades) => dropEffect(upgrades, 'u2050.Upgrade_GeneralSwarm', 'quantity'),
  failing: /FAIL templateCount: a has 1 u2050\.Stalker at tick 1300, expected 2\.\.2/,
}, {
  scenario: SWARM, id: 'u2050.generals.swarm',
  mutation: 'a Swarm Stalker draws the full 2 (no upkeep.small reader input)',
  edit: (_o, upgrades) => dropEffect(upgrades, 'u2050.Upgrade_GeneralSwarm', 'factors', 'upkeep.small'),
  failing: /FAIL player: a energyConsumption 5 at tick 100, expected 3/,
}, {
  scenario: SWARM, id: 'u2050.generals.swarm',
  mutation: 'Swarm\'s Writ costs the Standard price',
  edit: (_o, upgrades) => dropEffect(upgrades, 'u2050.Upgrade_GeneralSwarm', 'cost'),
  failing: /FAIL money: a money 98225 at tick 1300, expected 97999\.5\.\.98000\.5/,
}, {
  scenario: SWARM, id: 'u2050.generals.swarm',
  mutation: 'the Fabricator keeps the Mandate and the Auger for Swarm (its command set swap is gone)',
  edit: (objects) => dropKey(byId(objects, 'u2050.Fabricator'), 'general.swarm.commandSet'),
  failing: /FAIL event: [0-9]+ commandRejected events where \{"reason":"notInCommandSet","player":1\}, expected 2/,
}, {
  scenario: COLOSSUS, id: 'u2050.generals.colossus',
  mutation: 'Colossus prices are the Standard ones (no cost change)',
  edit: (_o, upgrades) => dropEffect(upgrades, 'u2050.Upgrade_GeneralColossus', 'cost'),
  failing: /FAIL money: a money 96735 at tick 1000, expected 96929\.5\.\.96930\.5/,
}, {
  scenario: COLOSSUS, id: 'u2050.generals.colossus',
  mutation: 'Colossus large units keep their full health',
  edit: (objects) => dropKey(byId(objects, 'u2050.Writ'), 'general.colossus.health.0'),
  failing: /FAIL health: writ_a health 300, expected 344\.5\.\.345\.5/,
}, {
  scenario: COLOSSUS, id: 'u2050.generals.colossus',
  mutation: 'Colossus large units draw the full power (no upkeep.large)',
  edit: (_o, upgrades) => dropEffect(upgrades, 'u2050.Upgrade_GeneralColossus', 'factors', 'upkeep.large'),
  failing: /FAIL player: a energyConsumption 9 at tick 700, expected 7/,
}, {
  scenario: COLOSSUS, id: 'u2050.generals.colossus',
  mutation: 'the Fabricator keeps the Ripper and the Spindle for Colossus (its command set swap is gone)',
  edit: (objects) => dropKey(byId(objects, 'u2050.Fabricator'), 'general.colossus.commandSet'),
  failing: /FAIL event: [0-9]+ commandRejected events where \{"reason":"notInCommandSet","player":1\}, expected 2/,
}, {
  scenario: GRID, id: 'u2050.generals.grid',
  mutation: 'the Grid health cut comes back (Grid Stalkers lose a tenth of their health)',
  edit: (objects) => { byId(objects, 'u2050.Stalker').components.push({ key: 'general.grid.health.0', type: 'upgrade.maxHealth', config: { triggeredBy: ['u2050.Upgrade_GeneralGrid'], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, addMaxHealth: -14, changeType: 'preserveRatio' } }); return 1; },
  failing: /FAIL health: stalker_a health 131, expected 144\.5\.\.145\.5/,
}, {
  scenario: GRID, id: 'u2050.generals.grid',
  mutation: 'Standard builds the Herald (the Fabricator keeps Grid\'s command set)',
  edit: (objects) => { byId(objects, 'u2050.Fabricator').commandSet = 'u2050.Set_Fabricator_Grid'; return 1; },
  failing: /FAIL event: 2 commandRejected events where \{"reason":"notInCommandSet","player":2\}, expected 1/,
}, {
  scenario: TAP, id: 'u2050.generals.grid-tap',
  mutation: 'Grid\'s Tap takes the Standard half (no tap.take)',
  edit: (_o, upgrades) => dropEffect(upgrades, 'u2050.Upgrade_GeneralGrid', 'factors', 'tap.take'),
  failing: /FAIL player: b energyConsumption 3 at tick 1000, expected 4/,
}, {
  scenario: BLACKOUT, id: 'u2050.generals.grid-blackout',
  mutation: 'Grid\'s Blackout lasts the usual 10 s (no blackout.duration)',
  edit: (_o, upgrades) => dropEffect(upgrades, 'u2050.Upgrade_GeneralGrid', 'factors', 'blackout.duration'),
  failing: /FAIL event: 0 blackoutStarted events where \{"by":1,"durationTicks":450\}/,
}, {
  scenario: HERALD, id: 'u2050.generals.grid-herald-prerequisite',
  mutation: 'the Herald asks for nothing and every Fabricator lists it',
  edit: (objects) => { byId(objects, 'u2050.Fabricator').commandSet = 'u2050.Set_Fabricator_Grid'; byId(objects, 'u2050.Herald').prerequisites = []; return 1; },
  failing: /FAIL event: 0 commandRejected events where \{"player":3,"reason":"notInCommandSet"\}, expected 1/,
}, {
  scenario: STANDARD, id: 'u2050.generals.standard-null',
  mutation: 'a player with no general builds the Herald and the Decree (the Fabricator keeps Grid\'s bar and they ask for nothing)',
  edit: (objects) => { byId(objects, 'u2050.Fabricator').commandSet = 'u2050.Set_Fabricator_Grid'; byId(objects, 'u2050.Herald').prerequisites = []; return 1; },
  failing: /FAIL event: [0-9]+ commandRejected events where \{"reason":"notInCommandSet","player":1\}, expected 2/,
}];

describe('the Null Directive\'s generals on the real 2050 rules (N8)', () => {
  it('pass on the committed rules: every bound and every recorded hash', () => {
    const r = cli([SWARM, COLOSSUS, GRID, TAP, BLACKOUT, HERALD, STANDARD, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('7 passed, 0 failed, 0 skipped');
    // the numbers the bounds pin: Swarm has 2 Stalkers and 2 Rippers to Standard's 1 and 1, a Writ at 1,725 ($98,000 left of 100,000), each side at 4 power after the Rippers; Colossus pays 180 for a Stalker and
    // 1,275 for a Writ ($96,930 left), its Writ has 345 health and draws 4; Grid's Stalker has 145 health, its Tap takes 4 of the plant's 6, its Blackout runs 450 ticks
    expect(r.out).toMatch(/templateCount: a has 2 u2050\.Stalker at tick 1300/);
    expect(r.out).toMatch(/money: a money 98000 at tick 1300/);
    expect(r.out).toMatch(/health: writ_a health 345, expected/);
    expect(r.out).toMatch(/money: a money 96930 at tick 1000/);
    expect(r.out).toMatch(/player: a energyConsumption 7 at tick 700/);
    expect(r.out).toMatch(/health: stalker_a health 145, expected/);
    expect(r.out).toMatch(/player: b energyConsumption 4 at tick 1000/);
    expect(r.out).toMatch(/player: b brownOut 1 at tick 5049/);
    expect(r.out).toMatch(/player: d brownOut 0 at tick 4900/);
  }, 480_000);

  for (const m of MUTATIONS) {
    it(`fails when ${m.mutation}, on the named check`, () => {
      const { dir, changed } = mutated(m.edit);
      expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
      const r = cli([m.scenario, '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  ${m.id}`);
      expect(r.out).toMatch(m.failing);
    }, 240_000);
  }

  it('checkpoints taken inside the batched production (tick 100), the power ledger (tick 300) and the Tap (tick 600) restore and replay to the same hash', () => {
    const r = cli([SWARM, COLOSSUS, TAP, '--packs', PACKS, '--checkpoint-at', '100,300,600', '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 3 of 3 scenarios pass, 0 fail');
  }, 480_000);
});
