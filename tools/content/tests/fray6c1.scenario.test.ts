// FI-6c-1 (the Fray's data, leftovers and renames): every scenario of packages/sim/scenarios/u2050/units/fray runs twice, once on the committed rules (it must pass, every recorded hash holding) and once on a copy in which the item
// it proves is put back (it must fail, and a NAMED check must be the one that does). Each mutation is the old ruleset for that one item, written out here as an edit of the copied rules files.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/units/fray');
const PACKS = join(REPO, 'content/packs');

type Any = Record<string, any>;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A copy of the 2050 rules with `edit` applied to the parsed objects and weapons documents. */
function mutated(edit: (objects: Any[], weapons: Any[]) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-6c1-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const ofile = join(dir, 'u2050-rules/rules/objects.json');
  const wfile = join(dir, 'u2050-rules/rules/weapons.json');
  const o = JSON.parse(readFileSync(ofile, 'utf8')) as { entries: Any[] };
  const w = JSON.parse(readFileSync(wfile, 'utf8')) as { entries: Any[] };
  edit(o.entries, w.entries);
  writeFileSync(ofile, JSON.stringify(o, null, 2));
  writeFileSync(wfile, JSON.stringify(w, null, 2));
  return dir;
}

const obj = (objects: Any[], id: string): Any => objects.find((x) => x.id === id)!;
const comp = (o: Any, key: string): Any => o.components.find((c: Any) => c.key === key)!;
const copyOf = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

interface Mutation { mutation: string; edit: (objects: Any[], weapons: Any[]) => void; failing: RegExp }

const SCENARIOS: Record<string, Mutation[]> = {
  'trojan-pulse.json': [{
    mutation: 'the pulse affects enemies only (the owner\'s Rattler is spared)',
    edit: (_o, weapons) => { weapons.find((x) => x.id === 'u2050.Weapon_TrojanPulseHit')!.radiusDamageAffects = ['enemies']; },
    failing: /FAIL object: own disabled 0 at tick 60, expected true/,
  }],
  'workshop-no-garrison.json': [{
    mutation: 'the Workshop gets the Blockhouse\'s garrison back',
    edit: (objects) => { obj(objects, 'u2050.Workshop').components.push(copyOf(comp(obj(objects, 'u2050.Blockhouse'), 'ab.BlockhouseGarrison.0'))); },
    failing: /FAIL garrison: wk holds \d+ occupants at tick 100, expected 0/,
  }],
  'bandit-unarmed.json': [
    {
      mutation: 'the Bandit gets its bed gun back (small arms 8, reach 130)',
      edit: (objects, weapons) => {
        const gun = copyOf(weapons.find((x) => x.id === 'u2050.Weapon_RotaryGun')!);
        gun.id = 'u2050.Weapon_BedGun'; gun.damage.primary = 8; gun.range = 130;
        weapons.push(gun);
        const set = copyOf(obj(objects, 'u2050.Thresher').weaponSets[0]);
        set.weapons = [{ slot: 'primary', ref: 'u2050.Weapon_BedGun' }];
        obj(objects, 'u2050.Bandit').weaponSets = [set];
      },
      failing: /FAIL event: [1-9]\d* weaponFired events where \{"source":"bd"\}, expected 0/,
    },
    {
      mutation: 'the Bandit carries 5 again',
      edit: (objects) => { comp(obj(objects, 'u2050.Bandit'), 'contain').config.containMax = 5; },
      failing: /FAIL object: p3 contained 1 at tick 290, expected false/,
    },
  ],
  'flak-nest-turret.json': [{
    mutation: 'the Flak Nest is built with three Barbs inside again',
    edit: (objects) => {
      const c = copyOf(comp(obj(objects, 'u2050.Blockhouse'), 'ab.BlockhouseGarrison.0'));
      c.config.containMax = 3; c.config.initialRoster = { object: 'u2050.Barb', count: 3 }; c.config.initialPayload = { object: 'u2050.Barb', count: 3 };
      obj(objects, 'u2050.FlakNest').components.push(c);
    },
    failing: /FAIL garrison: fn holds \d+ occupants at tick 20, expected 0/,
  }],
};

const FILES = Object.keys(SCENARIOS).sort();
/** Scenarios of the later Fray slices, which have their own tests (`skitterHop.scenario.test.ts`, `slingBunkerBuster.scenario.test.ts`, `tickLatch.scenario.test.ts`). */
const SLICE_FILES = new Set(['ark-thrown-clear.json', 'bandit-tow-friendly.json', 'bandit-tow-friendly-ends.json', 'bandit-tow-friendly-refused.json', 'razor-launch.json', 'nomad-resurrect.json', 'nomad-resurrect-broken.json', 'fray-hideout-shield.json', 'fray-hideout-victory.json', 'fray-pack-hideout.json', 'skitter-hop.json', 'snare-post.json', 'snare-post-reload.json', 'sell-scrap.json', 'sell-scrap-toggle-off.json', 'jack-override.json', 'jack-upkeep.json', 'bandit-tow-yield.json', 'bandit-tow-winch.json', 'tinker-tow-speed.json', 'tick-latch.json', 'tick-latch-timeout.json', 'tick-latch-faraday.json', 'hard-cover.json', 'survive-fall.json', 'fray-cache-relocate.json', 'fray-ark-camp.json', 'fray-quick-hitch.json', 'fray-caravan-victory.json', 'nomad-price.json', 'sling-bunker-buster.json', 'fray-refit-flak-pod.json', 'fray-refit-plow.json', 'fray-refit-weld-rig.json', 'magpie-eat-wreck.json', 'fray-war-rig-flak-pod.json', 'fray-war-rig-plow.json', 'mire-corrodes-machines.json', 'tank-trap-gap.json', 'tank-trap-line.json']);

describe('the Fray 6c-1 scenarios on the real 2050 rules', () => {
  it('are exactly the scenarios the mutations below cover', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.json') && !SLICE_FILES.has(f)).sort()).toEqual(FILES);
    expect(FILES.length).toBe(4);
  });

  it('pass on the committed rules, every bound and every recorded hash', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of FILES) expect(r.out, f).toContain(`PASS  u2050.units.fray.${f.replace('.json', '')}`);
    expect(r.out).toContain('4 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(4);
  }, 240_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const r = cli([join(DIR, file), '--packs', mutated(m.edit)]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.units.fray.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }

  it('a checkpoint taken inside the Trojan\'s pulse and one taken as the Flak Nest opens fire restore to the same hashes and run on identically', () => {
    const r = cli([join(DIR, 'trojan-pulse.json'), join(DIR, 'flak-nest-turret.json'), '--packs', PACKS, '--checkpoint-at', '40,120,200', '--checkpoint-continue', '90']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 2 of 2 scenarios pass, 0 fail');
  }, 240_000);
});
