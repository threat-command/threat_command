// C2 of the generals build plan (docs/plans/2050-generals-build.md section 8): four Argent promises of the Field Manual made true. The scenarios in packages/sim/scenarios/u2050/argent/
// run on the committed 2050 rules (every check and every recorded hash holds), and again on a copy of the rules with the one thing taken out (each must fail, and a NAMED check must be the
// one that does): the Kite without its detector, the Vigil without its roof laser (and with a laser that also guards the Vigil itself), the Conductor without the upgrade's drone count, the Mender without its riders' heal rate.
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
type ObjectEntry = { id: string; components: Component[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-c2-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsPath = join(dir, 'u2050-rules/rules/objects.json');
  const objects = JSON.parse(readFileSync(objectsPath, 'utf8')) as { entries: ObjectEntry[] };
  const changed = edit(objects.entries);
  writeFileSync(objectsPath, JSON.stringify(objects, null, 2));
  return { dir, changed };
}

const byId = (objects: ObjectEntry[], id: string): ObjectEntry => objects.find((o) => o.id === id) as ObjectEntry;

const CASES: { file: string; edit: (objects: ObjectEntry[]) => number; mutation: string; failing: RegExp }[] = [{
  file: 'kite-detects-stealth.json',
  mutation: 'the Kite has no stealth detector',
  edit: (objects) => { const k = byId(objects, 'u2050.Kite'); const n = k.components.length; k.components = k.components.filter((c) => c.type !== 'stealthDetector'); return n - k.components.length; },
  failing: /FAIL stealth: b perceives wraith as stealthed at tick 90, expected detected/,
}, {
  file: 'vigil-point-defence.json',
  mutation: 'the Vigil has no laser, so the missiles aimed at its friend land',
  edit: (objects) => { const v = byId(objects, 'u2050.Vigil'); const n = v.components.length; v.components = v.components.filter((c) => c.type !== 'escortLaser'); return n - v.components.length; },
  failing: /FAIL event: 0 weaponFired events where \{"source":"vigil","weapon":"u2050.Weapon_VigilBeam"\}, expected 3\.\.\*/,
}, {
  file: 'vigil-point-defence.json',
  mutation: 'the Vigil\'s laser is the plain point-defence laser, which guards its carrier too, so the missiles aimed at the Vigil are shot down',
  edit: (objects) => { let n = 0; for (const c of byId(objects, 'u2050.Vigil').components) if (c.type === 'escortLaser') { c.type = 'pointDefenseLaser'; n++; } return n; },
  failing: /FAIL object: vigil health \d+ at tick 450, expected 604\.\.604/,
}, {
  file: 'conductor-swarm-expansion.json',
  mutation: 'the Conductor\'s drone module lists no count upgrade',
  edit: (objects) => { let n = 0; for (const c of byId(objects, 'u2050.Conductor').components) if (c.type === 'spawn' && Array.isArray(c.config['spawnCountUpgrades']) && c.config['spawnCountUpgrades'].length > 0) { c.config['spawnCountUpgrades'] = []; n++; } return n; },
  failing: /FAIL templateCount: a has 4 u2050.SwarmDrone at tick 20, expected 6\.\.6/,
}, {
  file: 'mender-heals-riders.json',
  mutation: 'the Mender heals its riders by 0 percent a second',
  edit: (objects) => { let n = 0; for (const c of byId(objects, 'u2050.Mender').components) if (c.key === 'contain') { c.config['healthRegenPercentPerSec'] = 0; n++; } return n; },
  failing: /FAIL object: wi health \d+ at tick 900, expected 145\.\.145/,
}];

describe('C2: Kite detects stealth, Vigil point defence, Swarm Expansion, Mender heals riders', () => {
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

  it('the Muster Point sells Swarm Expansion, and the Conductor\'s drone module names it', () => {
    const rules = (name: string): { entries: { id: string }[] } => JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules', name), 'utf8')) as { entries: { id: string }[] };
    const buy = (rules('commands.json').entries as { id: string; upgrade?: string }[]).find((x) => x.upgrade === 'u2050.Upgrade_SwarmExpansion' && x.id.startsWith('u2050.Cmd_'));
    expect(buy, 'a command that buys Swarm Expansion').toBeDefined();
    const sets = rules('commandSets.json').entries as { id: string; slots: { command: string }[] }[];
    const sellers = sets.filter((s) => s.slots.some((b) => b.command === buy!.id)).map((s) => s.id);
    expect(sellers).toEqual(['u2050.Set_MusterPoint', 'u2050.Set_MusterPoint_Netrunner']); // the Netrunner general's swap of the same bar (it removes the Needle) keeps the button
    const spawn = byId((JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/objects.json'), 'utf8')) as { entries: ObjectEntry[] }).entries, 'u2050.Conductor').components.find((x) => x.type === 'spawn')!;
    expect(spawn.config['spawnCountUpgrades']).toEqual([{ upgrade: 'u2050.Upgrade_SwarmExpansion', add: 2 }]);
  });
});
