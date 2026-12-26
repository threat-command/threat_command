// Netrunner's carrier on the real 2050 rules (docs/plans/2050-generals-build.md, slice U3): the Rookery, a large Argent vehicle that launches four attack drones and replaces them. It reuses the
// Conductor's drones ability (a `spawn` of the Swarm Drone plus the drone's own `slaved`), so there is one drone system. It belongs to the Netrunner general (slice S4, by card), so
// the scenarios in packages/sim/scenarios/u2050/generals place it directly. The scenarios run on the committed rules (every bound and recorded hash holds), again on copies of the rules with one
// mechanism taken out (each must fail, and a NAMED check must be the one that does), and the toolchain is rebuilt without generals.json to show that the general is what keeps a Standard player from
// building it. Every expected number is written out here.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildRules } from '../build-rules';
import { FACTIONS, loadFactionDoc } from '../lib/factionDocs';
import { buildModel, loadAssignments } from '../lib/model';
import { clone, entriesOf, objectOf, REPO, toolchain } from './helpers';

type Any = Record<string, any>;

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/generals');
const LAUNCH = join(DIR, 'rookery-launch.json');
const REPLACE = join(DIR, 'rookery-replace.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[]; weaponSets?: { weapons: { slot: string; ref: string }[] }[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-u3-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsPath = join(dir, 'u2050-rules/rules/objects.json');
  const objects = JSON.parse(readFileSync(objectsPath, 'utf8')) as { entries: ObjectEntry[] };
  const changed = edit(objects.entries);
  writeFileSync(objectsPath, JSON.stringify(objects, null, 2));
  return { dir, changed };
}

const byId = (rows: ObjectEntry[], id: string): ObjectEntry => rows.find((o) => o.id === id) as ObjectEntry;
const spawnOf = (o: ObjectEntry): Component[] => o.components.filter((c) => c.type === 'spawn');

const MUTATIONS: { scenario: string; id: string; mutation: string; edit: (objects: ObjectEntry[]) => number; failing: RegExp }[] = [{
  scenario: LAUNCH, id: 'u2050.generals.rookery-launch',
  mutation: 'the Rookery has no drone bay (no spawn component), so no Swarm Drone is launched',
  edit: (objects) => { const r = byId(objects, 'u2050.Rookery'); const before = r.components.length; r.components = r.components.filter((c) => c.type !== 'spawn'); return before - r.components.length; },
  failing: /FAIL templateCount: a has 0 u2050\.SwarmDrone at tick 20, expected 4\.\.4/,
}, {
  scenario: LAUNCH, id: 'u2050.generals.rookery-launch',
  mutation: 'the Rookery has no weapon, so it cannot be ordered to attack and its four drones never get a target',
  edit: (objects) => { const r = byId(objects, 'u2050.Rookery'); let n = 0; for (const s of r.weaponSets ?? []) { n += s.weapons.length; s.weapons = []; } return n; },
  failing: /FAIL event: 0 weaponFired events where \{"source":4,"weapon":"u2050\.Weapon_DroneGun"\} in ticks 60\.\.400, expected 10\.\.\*/,
}, {
  scenario: LAUNCH, id: 'u2050.generals.rookery-launch',
  mutation: 'the Rookery bay holds two drones, so the third and fourth never launch',
  edit: (objects) => { const cs = spawnOf(byId(objects, 'u2050.Rookery')); for (const c of cs) { c.config['spawnNumber'] = 2; c.config['initialBurst'] = 2; } return cs.length; },
  failing: /FAIL templateCount: a has 2 u2050\.SwarmDrone at tick 20, expected 4\.\.4/,
}, {
  scenario: REPLACE, id: 'u2050.generals.rookery-replace',
  mutation: 'the bay takes the Conductor\'s 10 seconds to replace a drone, so at tick 290 the fourth is still missing',
  edit: (objects) => { const cs = spawnOf(byId(objects, 'u2050.Rookery')); for (const c of cs) c.config['spawnReplaceDelayMs'] = 10000; return cs.length; },
  failing: /FAIL templateCount: a has 3 u2050\.SwarmDrone at tick 290, expected 4\.\.4/,
}, {
  scenario: REPLACE, id: 'u2050.generals.rookery-replace',
  mutation: 'the bay never replaces a destroyed drone (one-shot), so three stay three',
  edit: (objects) => { const cs = spawnOf(byId(objects, 'u2050.Rookery')); for (const c of cs) c.config['oneShot'] = true; return cs.length; },
  failing: /FAIL templateCount: a has 3 u2050\.SwarmDrone at tick 290, expected 4\.\.4/,
}];

describe('the Rookery on the real 2050 rules (slice U3)', () => {
  it('the three scenarios pass on the committed rules and match their recorded hashes every 30 ticks: four drones launch and attack, a destroyed drone is replaced after 8 seconds and the drones die with the carrier, and a player cannot build it', () => {
    const r = cli([LAUNCH, REPLACE, join(DIR, 'rookery-hidden.json'), '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('3 passed, 0 failed, 0 skipped');
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
  }, 300_000);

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

  it('a checkpoint taken while the swarm is out and one drone is missing (tick 100) restores to the same game and runs on identically', () => {
    const r = cli([REPLACE, '--packs', PACKS, '--checkpoint-at', '100', '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/checkpoints: 1 of 1 reached/);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 120_000);
});

describe('the Rookery in the built rules', () => {
  const buttons = (built: ReturnType<typeof toolchain>['built']): string[] => (entriesOf(built, 'commandSets') as Any[]).flatMap((s) => s.slots.map((x: Any) => x.command as string));
  const spawnConfig = (id: string): Any => (objectOf(toolchain().built, id).components as Any[]).find((c) => c.type === 'spawn')!.config;

  it('the Rookery is a $1,450 vehicle of 520 health with a small gun (ground only, small arms 6, range 120) on wheels, large next to the Longbow and the Vigil', () => {
    const { built } = toolchain();
    const r = objectOf(built, 'u2050.Rookery');
    expect(r.cost).toEqual({ money: 1450, buildTimeSec: 18, refund: 0 });
    expect(r.kinds).toEqual(expect.arrayContaining(['vehicle', 'canAttack']));
    expect(r.kinds).not.toContain('aircraft');
    expect((r.components as Any[]).find((c) => c.type === 'body.active')!.config.maxHealth).toBe(520);
    expect(r.geometry).toMatchObject({ shape: 'box', majorRadius: 22, minorRadius: 13, height: 12 });
    expect(r.weaponSets[0].weapons).toEqual([{ slot: 'primary', ref: 'u2050.Weapon_CarrierGun' }]);
    expect(entriesOf(built, 'weapons').find((w) => w['id'] === 'u2050.Weapon_CarrierGun')).toMatchObject({ targets: ['ground'], range: 120, clipSize: 0, damage: { primary: 6, type: 'smallArms' } });
    expect(objectOf(built, 'u2050.Longbow').geometry.majorRadius).toBe(16); // the footprint is larger than the Longbow's and the Vigil's
    expect(objectOf(built, 'u2050.Vigil').geometry.majorRadius).toBe(16);
  });

  it('the drone bay is the Conductor\'s drones ability: four Swarm Drones at once, one rebuilt every 8 seconds instead of 10, no Swarm Expansion, dropped with the carrier', () => {
    const rookery = spawnConfig('u2050.Rookery');
    expect(rookery).toEqual({ slavesHaveFreeWill: false, spawnedRequireSpawner: true, spawnNumber: 4, spawnReplaceDelayMs: 8000, spawnTemplates: ['u2050.SwarmDrone'], oneShot: false, canReclaimOrphans: false, aggregateHealth: false, exitByBudding: false, initialBurst: 4, spawnCountUpgrades: [] });
    const conductor = spawnConfig('u2050.Conductor');
    expect(conductor['spawnTemplates']).toEqual(rookery['spawnTemplates']); // one drone object, not a second drone system
    expect(conductor['spawnReplaceDelayMs']).toBe(10000);
    expect(conductor['spawnNumber']).toBe(rookery['spawnNumber']);
  });

  it('it is the Netrunner general\'s: on no base bar, on the Netrunner Foundry bar, behind the general and its own card science, and no longer hidden', () => {
    const { built } = toolchain();
    const bar = (id: string): string[] => (entriesOf(built, 'commandSets').find((s) => s['id'] === id) as Any).slots.map((x: Any) => x.command);
    expect(bar('u2050.Set_Foundry')).not.toContain('u2050.Cmd_TrainRookery');
    expect(bar('u2050.Set_Foundry_Netrunner')).toEqual(expect.arrayContaining(['u2050.Cmd_TrainRookery', 'u2050.Cmd_TrainDart']));
    expect(objectOf(built, 'u2050.Rookery').buildable).toBe('yes');
    expect(objectOf(built, 'u2050.Rookery').prerequisites).toEqual([{ anyOfObjects: ['u2050.OpsCenter'] }, { upgrade: 'u2050.Upgrade_GeneralNetrunner' }, { science: 'u2050.Science_Unit_Rookery' }]);
    expect(objectOf(built, 'u2050.Rookery').general).toBe('u2050.GeneralNetrunner');
    expect(built.report.hidden.some((h) => h.id === 'u2050.Rookery')).toBe(false);
    expect(bar('u2050.Set_Foundry')).toContain('u2050.Cmd_TrainDart'); // the control: the base Foundry still trains its own
  });

  it('without generals.json the base Foundry trains it: the general is what keeps a Standard player from building it', () => {
    const { lib } = toolchain();
    const docs = Object.fromEntries(FACTIONS.map((s) => [s, loadFactionDoc(REPO, s)])) as Parameters<typeof buildModel>[0];
    const open = buildRules({ lib, models: buildModel(docs, clone(loadAssignments(REPO))) });
    const foundry = (entriesOf(open, 'commandSets').find((s) => s['id'] === 'u2050.Set_Foundry') as Any).slots.map((x: Any) => x.command);
    expect(foundry).toContain('u2050.Cmd_TrainRookery');
    expect(objectOf(open, 'u2050.Rookery').prerequisites).toEqual([{ anyOfObjects: ['u2050.OpsCenter'] }]);
  });
});
