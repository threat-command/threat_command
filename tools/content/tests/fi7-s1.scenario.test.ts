// FI-7 S1: the Nanite Cloud (rules ids still DroneCloud), proved on the real 2050 rules (packages/sim/scenarios/u2050/powers/argent/drone-cloud.json; docs/components/drone-cloud.md).
// The scenario runs on the committed rules (it must pass, every recorded hash matching) and again on copies of the rules with the mechanism removed (each must fail, on the named check):
// with no nanite weapon the Command Bunker under the cloud keeps its 2,600 and the soldiers live, with a 40 s lifetime the cloud is still alive at the end, with the weapon hitting allies
// AND the game's friendly-fire switch on (the 2050 rules turn it off, so a weapon that lists allies still does them no harm) the cloud's own Jack and Assembly Plant are hurt, with a radius of 150 (main's) the Jack 215 away lives, with 300 the Jack 240 away dies, and with no locomotor the cloud never leaves its place. A checkpoint
// taken while the cloud flies (tick 330), after it has stopped (520) and just before it expires (580) restores to the same hashes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/powers/argent/drone-cloud.json');
const PACKS = join(REPO, 'content/packs');
const CLOUD = 'u2050.DroneCloudSwarm';

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

interface Obj { id: string; components: { type: string; config?: Record<string, unknown> }[]; locomotorSets?: unknown[] }
interface Weapon { id: string; damage: { primary: number; primaryRadius: number }; radiusDamageAffects: string[] }
const NANITES = 'u2050.Weapon_DroneCloudNanites';

/** A packs directory holding a copy of the 2050 rules in which `change` has been applied to the cloud object (`CLOUD`) or to the nanite weapon (`NANITES`); `change` says whether it changed anything. */
function packsWith(target: string, change: ((o: Obj) => boolean) | ((w: Weapon) => boolean)): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-cloud-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, `u2050-rules/rules/${target === CLOUD ? 'objects' : 'weapons'}.json`);
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string }[] };
  const entry = doc.entries.find((o) => o.id === target);
  expect(entry, `${target} is in the rules`).toBeDefined();
  expect((change as (e: never) => boolean)(entry as never), 'the mutation changed nothing: it would prove nothing').toBe(true);
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return dir;
}

/** Turns the game's friendly-fire switch on in the copy of the 2050 rules in `dir` (the committed rules set it false, so no weapon harms its own side or allies). */
function friendlyFireOn(dir: string): string {
  const file = join(dir, 'u2050-rules/rules/gameData.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { friendlyFire?: boolean }[] };
  const entry = doc.entries[0];
  expect(entry?.friendlyFire, 'the committed rules turn friendly fire off').toBe(false);
  (entry as { friendlyFire: boolean }).friendlyFire = true;
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return dir;
}

describe('the Nanite Cloud on the real 2050 rules', () => {
  it('passes on the committed rules, every bound and every recorded hash, and replays from its command log', () => {
    const r = cli([FILE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.powers.argent.drone-cloud');
    expect(r.out).toContain('ok   health: plantIn health 1100, expected 1099.99..1100.01');
    expect(r.out).toContain('ok   health: jackOut health 90, expected 89.99..90.01');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2); // the run and its replay
  }, 120_000);

  it('fails when the cloud has no nanite weapon: the bunker under it keeps 2,600 and the soldiers live', () => {
    const dir = packsWith(NANITES, (w) => { w.damage.primary = 0; return true; });
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL health: plantIn health 2600, expected 1099\.99\.\.1100\.01/);
    expect(r.out).toMatch(/FAIL alive: jackIn alive, expected dead/);
    expect(r.out).toMatch(/ok {3}health: jackOut health 90/);
  }, 120_000);

  it('fails when the cloud lives 40 s: it is still there at the end (the 20 s lifetime)', () => {
    const dir = packsWith(CLOUD, (o) => {
      const life = o.components.find((c) => c.type === 'lifetime');
      if (life === undefined) return false;
      life.config = { minLifetimeMs: 40000, maxLifetimeMs: 40000 };
      return true;
    });
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL alive: cloud alive, expected dead/);
  }, 120_000);

  it('fails when the nanites hit allies and friendly fire is on: the cloud\'s own Jack is hurt', () => {
    const dir = friendlyFireOn(packsWith(NANITES, (w) => { w.radiusDamageAffects = ['enemies', 'allies', 'notAirborne']; return true; }));
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL health: ownJack health [\d.]+, expected 89\.99\.\.90\.01/);
    expect(r.out).toMatch(/FAIL health: ownPlant health [\d.]+, expected 1499\.99\.\.1500\.01/);
  }, 120_000);

  it('fails on the edge: main\'s radius of 150 leaves the Jack 215 away alive, a radius of 300 kills the Jack 240 away', () => {
    const small = cli([FILE, '--packs', packsWith(NANITES, (w) => { w.damage.primaryRadius = 150; return true; })]);
    expect(small.code).toBe(1);
    expect(small.out).toMatch(/FAIL alive: jackEdge alive, expected dead/);
    const big = cli([FILE, '--packs', packsWith(NANITES, (w) => { w.damage.primaryRadius = 300; return true; })]);
    expect(big.code).toBe(1);
    expect(big.out).toMatch(/FAIL health: jackOut health [\d.]+, expected 89\.99\.\.90\.01/);
  }, 240_000);

  it('fails when the cloud has no locomotor: it stays where it was made (cloud moved)', () => {
    const dir = packsWith(CLOUD, (o) => { const had = o.locomotorSets !== undefined; o.locomotorSets = []; return had; });
    const r = cli([FILE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL position: cloud closest to \(800, 600\) by tick 560: 200 at tick 0, expected within 20/);
  }, 120_000);

  it('a checkpoint while the cloud flies (330), after it stops (520) and near its end (580) restores to the same hashes', () => {
    const r = cli([FILE, '--packs', PACKS, '--checkpoint-at', '330,520,580', '--checkpoint-continue', '100']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);
});
