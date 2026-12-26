// O4: the four capturable neutral structures (docs/plans/2050-objectives-build.md section 2), proved end to end on the real 2050 rules. Each scenario runs on the committed rules (it must pass,
// every recorded hash matching) and again on a copy in which one feature of the structure is stripped (it must fail, on a named check).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/objectives');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

interface Component { key: string; type: string; config: Record<string, unknown> }
interface ObjectEntry { id: string; kinds: string[]; components: Component[]; weaponSets: { key: string; conditions: string[]; weapons: unknown[]; shareReloadTime: boolean; lockSharedAcrossSets: boolean; unmapped: unknown[] }[] }
interface WeaponEntry { id: string; [k: string]: unknown }

/** A packs directory holding a copy of the 2050 rules in which `edit` has been through the object `id` (and the weapons), and how many things it changed. */
function packsEdited(edit: { object?: [string, (o: ObjectEntry) => number]; weapon?: [string, (w: WeaponEntry) => number] }): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-obj-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  let changed = 0;
  if (edit.object !== undefined) {
    const file = join(dir, 'u2050-rules/rules/objects.json');
    const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: ObjectEntry[] };
    for (const o of doc.entries) if (o.id === edit.object[0]) changed += edit.object[1](o);
    writeFileSync(file, JSON.stringify(doc, null, 2));
  }
  if (edit.weapon !== undefined) {
    const file = join(dir, 'u2050-rules/rules/weapons.json');
    const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: WeaponEntry[] };
    for (const w of doc.entries) if (w.id === edit.weapon[0]) changed += edit.weapon[1](w);
    writeFileSync(file, JSON.stringify(doc, null, 2));
  }
  return { dir, changed };
}

const stripComponent = (type: string) => (o: ObjectEntry): number => {
  const before = o.components.length;
  o.components = o.components.filter((c) => c.type !== type);
  return before - o.components.length;
};
const stripKind = (kind: string) => (o: ObjectEntry): number => {
  const before = o.kinds.length;
  o.kinds = o.kinds.filter((k) => k !== kind);
  return before - o.kinds.length;
};
const setObjective = (patch: Record<string, unknown>) => (o: ObjectEntry): number => {
  const c = o.components.find((x) => x.type === 'objective');
  if (c === undefined) return 0;
  c.config = { ...c.config, ...patch };
  return 1;
};

/** The tower's held state with a weapon set that has no weapon in it (the design where a held tower stops shooting, which solar.io's rule rules out). */
const emptyHeldSet = (o: ObjectEntry): number => {
  o.weaponSets.push({ key: 'playerUpgrade', conditions: ['playerUpgrade'], weapons: [], shareReloadTime: false, lockSharedAcrossSets: false, unmapped: [] });
  return setObjective({ heldWeaponSetFlag: 'playerUpgrade' })(o);
};

const CANNON = 'u2050.obj.MisfireCannon';
const TOWER = 'u2050.obj.DroneTower';
const SOLAR = 'u2050.obj.SolarTower';
const FACTORY = 'u2050.obj.WarFactory';

interface Mutation { name: string; edit: Parameters<typeof packsEdited>[0]; failing: RegExp }
const MUTATIONS: Record<string, Mutation[]> = {
  'cannon.json': [
    { name: 'the cannon has no objective component (nothing is hit unheld)', edit: { object: [CANNON, stripComponent('objective')] }, failing: /FAIL object: ta health 1400 at tick 100/ },
    { name: 'the cannon is not capturable (the recapture is refused)', edit: { object: [CANNON, stripKind('capturable')] }, failing: /FAIL owner: cannon is owned by a at tick 2100, expected b/ },
    { name: 'the held weapon set is not swapped (no heldWeaponSetFlag)', edit: { object: [CANNON, setObjective({ heldWeaponSetFlag: null })] }, failing: /FAIL object: tb health/ },
    { name: 'the unheld shell does not reach neutrals', edit: { weapon: ['u2050.Weapon_ObjMisfireShell', (w) => { w.radiusDamageAffects = ['enemies']; return 1; }] }, failing: /FAIL object: ta health 1400 at tick 100/ },
    { name: "the held cannon fires on everyone but its holder (hostileWhenHeld nonAllies: the unrelated third player's Foundry is hit)", edit: { object: [CANNON, setObjective({ hostileWhenHeld: 'nonAllies' })] }, failing: /FAIL object: tc health/ },
  ],
  'drone-tower.json': [
    { name: 'the tower has no objective component (nothing is hit unheld)', edit: { object: [TOWER, stripComponent('objective')] }, failing: /FAIL object: bf health/ },
    { name: 'the tower is not capturable (the recapture is refused)', edit: { object: [TOWER, stripKind('capturable')] }, failing: /FAIL owner: tower is owned by a at tick 1800, expected b/ },
    { name: 'the tower has no autoHeal (the holder is not healed)', edit: { object: [TOWER, stripComponent('autoHeal')] }, failing: /FAIL object: wa2 health/ },
    { name: 'the tower stops attacking once held (an empty held weapon set)', edit: { object: [TOWER, emptyHeldSet] }, failing: /FAIL object: bf3 health/ },
    { name: "the held tower spares whoever is not its holder's enemy (hostileWhenHeld enemies, not nonAllies: the unrelated third player's Warden is untouched)", edit: { object: [TOWER, setObjective({ hostileWhenHeld: 'enemies' })] }, failing: /FAIL object: cw health/ },
  ],
  'solar-tower.json': [
    { name: 'the tower has no deposit component (nobody is paid)', edit: { object: [SOLAR, stripComponent('autoDeposit')] }, failing: /FAIL money: a/ },
    { name: 'the tower is not capturable (the recapture is refused)', edit: { object: [SOLAR, stripKind('capturable')] }, failing: /FAIL owner: solar is owned by a at tick 2000, expected b/ },
  ],
  'war-factory.json': [
    { name: 'the factory has no objective component (no group is made)', edit: { object: [FACTORY, stripComponent('objective')] }, failing: /FAIL templateCount: a has 0 u2050.Warden at tick 1900/ },
    { name: 'the factory has no exit (the rally point is refused)', edit: { object: [FACTORY, stripComponent('productionExit.default')] }, failing: /FAIL event: .* commandRejected/ },
  ],
};

describe('the capturable neutral structures on the real 2050 rules', () => {
  it('has the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()).toEqual(Object.keys(MUTATIONS).sort());
  });

  it('pass on the committed rules, every bound and every recorded hash, and replay from their command logs', () => {
    const r = cli([DIR, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of Object.keys(MUTATIONS)) expect(r.out, f).toContain(`PASS  u2050.objectives.${f.replace('.json', '')}`);
    expect(r.out).toContain('4 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(8); // each scenario twice: the run and its replay
  }, 400_000);

  for (const [file, list] of Object.entries(MUTATIONS)) {
    for (const m of list) {
      it(`${file} fails when ${m.name}, on the named check`, () => {
        const { dir, changed } = packsEdited(m.edit);
        expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThanOrEqual(1);
        const r = cli([join(DIR, file), '--packs', dir]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.objectives.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }
});
