// FI-7 R1 (docs/plans/2050-fi7-powers.md section 4, R1): Scrap Rain and Bolt-on on the real 2050 rules. The scenarios packages/sim/scenarios/u2050/powers/fray/{scrap-rain,bolt-on}.json run on the committed
// rules (every bound and recorded hash holds, and they replay from their command log), again on copies of the rules with one mechanism taken out or loosened (each must fail, on a NAMED check), and with
// save/load checkpoints taken while the piles stand and mid-repair.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/powers/fray');
const RAIN = join(DIR, 'scrap-rain.json');
const BOLT = join(DIR, 'bolt-on.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Component = { key: string; type: string; config: Record<string, unknown> };
type ObjectEntry = { id: string; components: Component[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed the objects; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (objects: ObjectEntry[]) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-r1-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const objectsPath = join(dir, 'u2050-rules/rules/objects.json');
  const objects = JSON.parse(readFileSync(objectsPath, 'utf8')) as { entries: ObjectEntry[] };
  const changed = edit(objects.entries);
  writeFileSync(objectsPath, JSON.stringify(objects, null, 2));
  return { dir, changed };
}

/** Sets `field` of every component of `type` on every object (or only on `only`), returning how many were set. */
const setConfig = (objects: ObjectEntry[], type: string, field: string, value: unknown, only?: string): number => {
  let n = 0;
  for (const o of objects) if (only === undefined || o.id === only) for (const c of o.components) if (c.type === type) { c.config[field] = value; n++; }
  return n;
};

const MUTATIONS: { scenario: string; id: string; mutation: string; edit: (objects: ObjectEntry[]) => number; failing: RegExp }[] = [{
  scenario: RAIN, id: 'u2050.powers.fray.scrap-rain',
  mutation: 'the piles hold no scrap',
  edit: (objects) => setConfig(objects, 'wreck', 'startScrap', 0, 'u2050.ScrapRainPile'),
  failing: /FAIL player: a scrap 0 at tick 3799, expected 300/,
}, {
  scenario: BOLT, id: 'u2050.powers.fray.bolt-on',
  mutation: 'a health point costs half as much (20 health to the scrap, not 10)',
  edit: (objects) => setConfig(objects, 'power.scrapRepair', 'healthPerScrap', 20),
  failing: /FAIL player: a scrap 9\d at tick 2300, expected 90/,
}, {
  scenario: BOLT, id: 'u2050.powers.fray.bolt-on',
  mutation: 'the press is not refused below 50 scrap',
  edit: (objects) => setConfig(objects, 'power.scrapRepair', 'minScrap', 0),
  failing: /FAIL event: 0 commandRejected events where \{"reason":"cannotAfford"\} in ticks 1810\.\.1810, expected 1/,
}, {
  scenario: BOLT, id: 'u2050.powers.fray.bolt-on',
  mutation: 'the repair does nothing (it heals a millionth of the health a second)',
  edit: (objects) => setConfig(objects, 'power.scrapRepair', 'healFractionPerSecond', 0.000001),
  failing: /FAIL object: rattler health 130(\.\d+)? at tick 2300, expected 219\.99\.\.220\.01/,
}];

describe('Scrap Rain and Bolt-on on the real 2050 rules', () => {
  it('Scrap Rain: five piles land at once, a Tinker takes all 300 scrap, no pile is left, and the run replays from its command log', () => {
    const r = cli([RAIN, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.fray.scrap-rain');
    expect(r.out).toMatch(/exists: a has 5 u2050\.ScrapRainPile at tick 2705, expected 5/);
    expect(r.out).toMatch(/player: a scrap 300 at tick 3799, expected 300/);
    expect(r.out.match(/recorded hashes match/g)?.length).toBe(2); // the run and its replay
  }, 180_000);

  it('Bolt-on: refused below 50 scrap, then a Rattler cut by 100 returns to full (220) and 100 health costs 10 scrap (100 to 90); the run replays', () => {
    const r = cli([BOLT, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.fray.bolt-on');
    expect(r.out).toMatch(/event: 1 commandRejected events where \{"reason":"cannotAfford"\} in ticks 1810\.\.1810, expected 1/);
    expect(r.out).toMatch(/player: a scrap 90 at tick 2300, expected 90/);
    expect(r.out).toMatch(/object: rattler health 220 at tick 2300/);
    expect(r.out.match(/recorded hashes match/g)?.length).toBe(2);
  }, 180_000);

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

  describe('save and load', () => {
    it('Scrap Rain: checkpoints with the piles standing (2705), while they are taken (3000) and after (3700) restore to the same hashes and run on identically', () => {
      const r = cli([RAIN, '--packs', PACKS, '--checkpoint-at', '2705,3000,3700', '--checkpoint-continue', '60']);
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
      expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }, 240_000);

    it('Bolt-on: checkpoints taken mid-repair (2160, 2181) and after it (2400) restore to the same hashes', () => {
      const r = cli([BOLT, '--packs', PACKS, '--checkpoint-at', '2160,2181,2400', '--checkpoint-continue', '60']);
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
      expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }, 240_000);
  });
});
