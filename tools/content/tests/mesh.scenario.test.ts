// Argent's Mesh on the real 2050 rules (docs/plans/2050-faction-identity.md section 4.1 and FI-3, docs/components/mesh.md): the scenarios
// packages/sim/scenarios/u2050/mesh/*.json run on the committed rules (every bound and recorded hash holds), again on copies of the rules with one mechanism taken out
// (each must fail, and a NAMED check must be the one that does), and with a save/load checkpoint taken while a Longbow is inside the Mesh.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/mesh');
const IN_MESH = join(DIR, 'longbow-in-mesh.json');
const LEAVES = join(DIR, 'longbow-leaves-mesh.json');
const FAR_NODE = join(DIR, 'far-node.json');
const DRONES = join(DIR, 'drones-outside-mesh.json');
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
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-mesh-'));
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

const byId = (objects: ObjectEntry[], id: string): ObjectEntry => objects.find((o) => o.id === id) as ObjectEntry;
const auraOf = (o: ObjectEntry): Component[] => o.components.filter((c) => c.type === 'aura');
const allAuras = (objects: ObjectEntry[]): Component[] => objects.flatMap((o) => auraOf(o));

const MUTATIONS: { scenario: string; id: string; mutation: string; edit: (objects: ObjectEntry[], gameData: GameDataEntry) => number; failing: RegExp }[] = [{
  scenario: IN_MESH, id: 'u2050.mesh.longbow-in-mesh',
  mutation: 'the Command Hub has no aura, so no node joins and the Longbow has no Mesh range',
  edit: (objects) => { const hub = byId(objects, 'u2050.CommandHub'); const before = hub.components.length; hub.components = hub.components.filter((c) => c.type !== 'aura'); return before - hub.components.length; },
  failing: /FAIL position: longbow /,
}, {
  scenario: IN_MESH, id: 'u2050.mesh.longbow-in-mesh',
  mutation: 'the Mesh range row is gone from the weapon bonus table',
  edit: (_o, gd) => { const before = gd.weaponBonuses.length; gd.weaponBonuses = gd.weaponBonuses.filter((b) => b.condition !== 'mesh'); return before - gd.weaponBonuses.length; },
  failing: /FAIL position: longbow /,
}, {
  scenario: IN_MESH, id: 'u2050.mesh.longbow-in-mesh',
  mutation: 'the Mesh radius is 1, so the Longbow 120 from the Hub is outside it',
  edit: (objects) => { const cs = allAuras(objects); for (const c of cs) c.config['radius'] = 1; return cs.length; },
  failing: /FAIL position: longbow /,
}, {
  scenario: LEAVES, id: 'u2050.mesh.longbow-leaves-mesh',
  mutation: 'the Mesh covers the whole map, so a Longbow that has left it still fires at 500',
  edit: (objects) => { const cs = allAuras(objects); for (const c of cs) { c.config['radius'] = 100000; c.config['reach'] = 100000; } return cs.length; },
  failing: /FAIL travel: longbow walked [\d.]+ over ticks 600\.\.900, expected at least 20/,
}, {
  scenario: FAR_NODE, id: 'u2050.mesh.far-node',
  mutation: 'the reach is unlimited, so a Kite flown across the map joins the network and gives its neighbour the range',
  edit: (objects) => { const cs = allAuras(objects); for (const c of cs) c.config['reach'] = 100000; return cs.length; },
  failing: /FAIL travel: farLongbow /,
}, {
  scenario: DRONES, id: 'u2050.mesh.drones-outside-mesh',
  mutation: 'the drones do not check the Mesh (attackWithinAura off), so they fire at the master\'s target from outside it',
  edit: (objects) => {
    const drone = byId(objects, 'u2050.SwarmDrone');
    const slaved = drone.components.filter((c) => c.type === 'slaved');
    for (const c of slaved) c.config['attackWithinAura'] = false;
    return slaved.length;
  },
  failing: /FAIL event: \d+ weaponFired events where \{"source":4\}, expected 0/,
}];

describe('Argent Mesh on the real 2050 rules', () => {
  it('the four Mesh scenarios pass on the committed rules: a Longbow fires from inside the Mesh, stops fire once it leaves, a far node gives nothing, the drones hold outside', () => {
    const r = cli([DIR, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.mesh.longbow-in-mesh');
    expect(r.out).toContain('PASS  u2050.mesh.longbow-leaves-mesh');
    expect(r.out).toContain('PASS  u2050.mesh.far-node');
    expect(r.out).toContain('PASS  u2050.mesh.drones-outside-mesh');
    expect(r.out).toContain('4 passed, 0 failed, 0 skipped');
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

  it('a checkpoint taken while the Longbow is inside the Mesh (tick 100) restores to the same game and runs on identically', () => {
    const r = cli([IN_MESH, '--packs', PACKS, '--checkpoint-at', '100', '--checkpoint-continue', '100']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/checkpoints: 1 of 1 reached/);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 120_000);
});
