// Fray's Scrap on the real 2050 rules (docs/plans/2050-faction-identity.md section 4.3 and done-when 3, docs/components/scrap.md): the scenarios
// packages/sim/scenarios/u2050/abilities/scrap-{wreck-lifetime,wreck-blocks,gather-kit}.json run on the committed rules (every bound and recorded hash holds), again on copies of the rules with one mechanism taken out
// (each must fail, and a NAMED check must be the one that does), and with save/load checkpoints taken while wrecks are alive (the restored world must agree hash for hash; leaving the wreck's scrap out of the save must fail).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/abilities');
const LIFETIME = join(DIR, 'scrap-wreck-lifetime.json');
const BLOCKS = join(DIR, 'scrap-wreck-blocks.json');
const GATHER = join(DIR, 'scrap-gather-kit.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; kinds: string[]; geometry: Record<string, unknown>; components: Component[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-scrap-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsPath = join(dir, 'u2050-rules/rules/objects.json');
  const objects = JSON.parse(readFileSync(objectsPath, 'utf8')) as { entries: ObjectEntry[] };
  const changed = edit(objects.entries);
  writeFileSync(objectsPath, JSON.stringify(objects, null, 2));
  return { dir, changed };
}

const byId = (objects: ObjectEntry[], id: string): ObjectEntry => objects.find((o) => o.id === id) as ObjectEntry;
const withType = (o: ObjectEntry, type: string): Component[] => o.components.filter((c) => c.type === type);
const dropType = (o: ObjectEntry, type: string): number => { const n = o.components.length; o.components = o.components.filter((c) => c.type !== type); return n - o.components.length; };

const MUTATIONS: { scenario: string; id: string; mutation: string; edit: (objects: ObjectEntry[]) => number; failing: RegExp }[] = [{
  scenario: LIFETIME, id: 'u2050.abilities.scrap-wreck-lifetime',
  mutation: 'a wreck lasts 30 seconds, not 90 to 120',
  edit: (objects) => { const cs = withType(byId(objects, 'u2050.Wreck'), 'wreck'); for (const c of cs) { c.config.lifetimeSeconds = 30; c.config.lifetimeSpanSeconds = 0; } return cs.length; },
  failing: /FAIL exists: neutral has 0 u2050\.Wreck at tick 2600, expected 1/,
}, {
  scenario: LIFETIME, id: 'u2050.abilities.scrap-wreck-lifetime',
  mutation: 'a destroyed vehicle leaves no wreck',
  edit: (objects) => objects.reduce((n, o) => n + dropType(o, 'wreckOnDeath'), 0),
  failing: /FAIL exists: neutral has 0 u2050\.Wreck at tick 10, expected 1/,
}, {
  scenario: LIFETIME, id: 'u2050.abilities.scrap-wreck-lifetime',
  mutation: 'a wreck lasts 10 minutes',
  edit: (objects) => { const cs = withType(byId(objects, 'u2050.Wreck'), 'wreck'); for (const c of cs) c.config.lifetimeSeconds = 600; return cs.length; },
  failing: /FAIL exists: neutral has 1 u2050\.Wreck at tick 3700, expected 0/,
}, {
  scenario: BLOCKS, id: 'u2050.abilities.scrap-wreck-blocks',
  mutation: 'the wreck is no obstacle (it is scenery a unit can stand on)',
  edit: (objects) => { const w = byId(objects, 'u2050.Wreck'); w.kinds = ['prop', 'inert', 'immobile', 'unattackable', 'noCollide']; return 1; },
  failing: /FAIL position: rattler ends 4\d\.\d+ from \(730, 530\)/,
}, {
  scenario: GATHER, id: 'u2050.abilities.scrap-gather-kit',
  mutation: 'the Tinker has no scrap gathering',
  edit: (objects) => dropType(byId(objects, 'u2050.Tinker'), 'scrapGather'),
  failing: /FAIL player: a scrap 0 at tick 690, expected 157/,
}, {
  scenario: GATHER, id: 'u2050.abilities.scrap-gather-kit',
  mutation: 'a wreck holds no scrap',
  edit: (objects) => objects.reduce((n, o) => n + withType(o, 'wreckOnDeath').map((c) => { c.config.scrapFraction = 0; }).length, 0),
  failing: /FAIL player: a scrap 0 at tick 690, expected 157/,
}, {
  scenario: GATHER, id: 'u2050.abilities.scrap-gather-kit',
  mutation: 'the Weld Rig costs 1 scrap',
  edit: (objects) => { let n = 0; for (const c of withType(byId(objects, 'u2050.Rattler'), 'scrapKits')) for (const k of c.config.kits as { upgrade: string; scrap: number }[]) if (k.upgrade === 'u2050.Upgrade_WeldRig') { k.scrap = 1; n++; } return n; },
  failing: /FAIL player: a scrap 1\d\d at tick 760, expected 77/,
}, {
  scenario: GATHER, id: 'u2050.abilities.scrap-gather-kit',
  mutation: 'the Rattler takes no kits',
  edit: (objects) => dropType(byId(objects, 'u2050.Rattler'), 'scrapKits'),
  failing: /FAIL player: a scrap 157 at tick 760, expected 77/,
}];

describe('Fray Scrap on the real 2050 rules', () => {
  it('a destroyed vehicle leaves a wreck that stands for 90 to 120 seconds and is gone after', () => {
    const r = cli([LIFETIME, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.abilities.scrap-wreck-lifetime');
    expect(r.out).toMatch(/exists: neutral has 1 u2050\.Wreck at tick 2600, expected 1/);
    expect(r.out).toMatch(/exists: neutral has 0 u2050\.Wreck at tick 3700, expected 0/);
    expect(r.out).toMatch(/recorded hashes match/);
  }, 180_000);

  it('the wreck blocks movement: a Rattler ordered onto it comes to rest beside it', () => {
    const r = cli([BLOCKS, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.abilities.scrap-wreck-blocks');
    expect(r.out).toMatch(/position: rattler ends 0 from \(730, 530\)/);
    expect(r.out).toMatch(/recorded hashes match/);
  }, 120_000);

  it('a Tinker collects 157 scrap from a Ram\'s wreck, and 80 of it buys a Weld Rig fitted where the Rattler stands (77 left, 220 health)', () => {
    const r = cli([GATHER, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.abilities.scrap-gather-kit');
    expect(r.out).toMatch(/player: a scrap 157 at tick 690, expected 157/);
    expect(r.out).toMatch(/player: a scrap 77 at tick 760, expected 77/);
    expect(r.out).toMatch(/object: rattler health 220 at tick 760/);
    expect(r.out).toMatch(/recorded hashes match/);
  }, 120_000);

  for (const m of MUTATIONS) {
    it(`fails when ${m.mutation}, on the named check`, () => {
      const { dir, changed } = mutated(m.edit);
      expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
      const r = cli([m.scenario, '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  ${m.id}`);
      expect(r.out).toMatch(m.failing);
    }, 180_000);
  }

  describe('save and load with wrecks alive', () => {
    it('checkpoints taken as the wreck stands (8), while it is gathered (150, 300) and after (450) restore to the same hashes and run on identically', () => {
      const r = cli([GATHER, '--packs', PACKS, '--checkpoint-at', '8,150,300,450', '--checkpoint-continue', '300']);
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
      expect(r.out).toMatch(/checkpoints: 4 of 4 reached \(tick\+continued: 8\+300 150\+300 300\+300 450\+300\)/);
      expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }, 180_000);

    it('a save that leaves out the wreck\'s scrap fails at the checkpoint taken while it is gathered, naming the wreck component', () => {
      const r = cli([GATHER, '--packs', PACKS, '--checkpoint-at', '150', '--checkpoint-continue', '300', '--checkpoint-omit', 'wreck.scrap']);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/FAIL checkpoint at tick 150: .*\(wreck\)\.scrap/);
    }, 180_000);

    it('a checkpoint taken with a wreck alive and a long way from its end restores it too (tick 1500 of the lifetime scenario)', () => {
      const r = cli([LIFETIME, '--packs', PACKS, '--checkpoint-at', '1500', '--checkpoint-continue', '2500']);
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
      expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }, 180_000);
  });
});
