// Generals slice C1 (docs/plans/2050-generals-build.md section 8, solar.io 2026-12-12): the Comet cannot be targeted or damaged from take-off until its first bomb leaves, is an ordinary target from
// then until it lands, and is covered again on its next sortie (`dropCover`, docs/components/drop-cover.md); and Ablative Airframes, a Flight Deck upgrade, gives every Argent combat aircraft
// an ablative layer that soaks the first damage and is renewed when it rearms (`upgrade.ablativeLayer`, docs/components/ablative-layer.md). The scenarios run on the committed rules (every recorded hash matching, and again from their command logs); each runs again on a copy of the rules with the change taken
// out and must fail on the named check.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { entriesOf, objectOf, REPO, toolchain } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const COVER = join(REPO, 'packages/sim/scenarios/u2050/air/comet-cover.json');
const ABLATIVE = join(REPO, 'packages/sim/scenarios/u2050/air/ablative-airframes.json');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Objects = { entries: { id: string; components?: { type: string }[] }[] };

/** A packs directory holding a copy of the 2050 rules after `edit` changed its objects. */
function packsWith(edit: (doc: Objects) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-c1-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as Objects;
  const changed = edit(doc);
  writeFileSync(file, JSON.stringify(doc, null, 2));
  return { dir, changed };
}

describe('the Comet is covered from take-off until its first bomb leaves', () => {
  it('passes on the committed rules, every recorded hash matching, and replays from its command log', () => {
    const r = cli([COVER, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.air.comet-cover ');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2); // the run and its replay
    // both sorties: nothing of the enemy's fires before the drop; after the first drop it does
    expect(r.out).toMatch(/ok\s+event: 0 weaponFired events where \{"source":"aa"\} in ticks 997\.\.1140, expected 0/);
    expect(r.out).toMatch(/ok\s+event: \d+ weaponFired events where \{"source":"aa"\} in ticks 1142\.\.1510, expected 1\.\.\*/);
    expect(r.out).toMatch(/ok\s+event: 0 weaponFired events where \{"source":"aa"\} in ticks 2196\.\.2339, expected 0/);
  }, 240_000);

  it('fails without the dropCover component: the Lumen fires at the Comet on its way out, on the named check', () => {
    const { dir, changed } = packsWith((doc) => {
      let n = 0;
      for (const o of doc.entries) {
        if (o.id !== 'u2050.Comet' || o.components === undefined) continue;
        n += o.components.filter((c) => c.type === 'dropCover').length;
        o.components = o.components.filter((c) => c.type !== 'dropCover');
      }
      return n;
    });
    expect(changed, 'the mutation changed no Comet: it would prove nothing').toBe(1);
    const r = cli([COVER, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL event: [1-9]\d* weaponFired events where \{"source":"aa"\} in ticks 997\.\.1140, expected 0/);
    expect(r.out).toMatch(/FAIL event: [1-9]\d* weaponFired events where \{"source":"aa"\} in ticks 2196\.\.2339, expected 0/);
  }, 240_000);

  it('a checkpoint while it is covered, after its drop and on its second sortie restores to the same hashes', () => {
    const r = cli([COVER, '--packs', PACKS, '--checkpoint-at', '1080,1300,2300', '--checkpoint-continue', '120']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 360_000);

  it('only the Comet and the Strike Corridor\'s aircraft carry the component: no other object of the 2050 rules has it', () => {
    const carriers = entriesOf(toolchain().built, 'objects').filter((o) => ((o['components'] ?? []) as { type: string }[]).some((c) => c.type === 'dropCover')).map((o) => o['id']);
    expect(carriers).toEqual(['u2050.Comet', 'u2050.StrikeCorridorStriker']); // L4: the aircraft the Skyward capstone makes in the air are covered from their first tick
  });
});

describe('Ablative Airframes: a Flight Deck upgrade that gives every Argent combat aircraft a layer that soaks the first damage and is renewed when it rearms', () => {
  const built = toolchain().built;
  const AIRCRAFT = ['Shrike', 'Mantis', 'Comet', 'Shade', 'Talon', 'Stratos']; // the Talon and the Stratos are the Skyward general's (S4)

  it('is a player upgrade bought at the Flight Deck for the faction-line price', () => {
    expect(entriesOf(built, 'upgrades').find((u) => u['id'] === 'u2050.Upgrade_AblativeAirframes')).toMatchObject({ label: 'Ablative Airframes', type: 'player', cost: { money: 850, buildTimeSec: 35 } });
    const flightDeckButtons = (entriesOf(built, 'commandSets') as { id: string; commands?: string[]; buttons?: { command: string }[] }[]).find((c) => c.id === 'u2050.Set_FlightDeck');
    expect(JSON.stringify(flightDeckButtons)).toContain('u2050.Cmd_UpgradeAblativeAirframes');
    expect(objectOf(built, 'u2050.FlightDeck').commandSet).toBe('u2050.Set_FlightDeck');
  });

  it('every Argent aircraft but the Ferry carries a layer of a fifth of its health behind the upgrade, with no armour of its own, and the Ferry carries none', () => {
    const argentAircraft = entriesOf(built, 'objects').filter((o) => o['id']?.toString().startsWith('u2050.') && (o['kinds'] as string[]).includes('aircraft') && o['faction'] === 'u2050.FactionArgent' && o['buildable'] === 'yes');
    expect(argentAircraft.map((o) => o['id']).sort()).toEqual(['u2050.Comet', 'u2050.Ferry', 'u2050.Mantis', 'u2050.Shade', 'u2050.Shrike', 'u2050.Stratos', 'u2050.Talon']);
    for (const t of AIRCRAFT) {
      const o = objectOf(built, `u2050.${t}`);
      const layers = o.components.filter((c: { type: string }) => c.type === 'upgrade.ablativeLayer');
      expect(layers.map((c: { config: unknown }) => c.config), t).toEqual([{ triggeredBy: ['u2050.Upgrade_AblativeAirframes'], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, layerPercent: 20 }]);
      expect(o.armorSets.map((s: { conditions: string[] }) => s.conditions), t).toEqual([[]]);
    }
    expect(objectOf(built, 'u2050.Ferry').components.filter((c: { type: string }) => c.type === 'upgrade.ablativeLayer')).toEqual([]);
    expect(entriesOf(built, 'armors').map((a) => a['id'])).not.toContain('u2050.Armor_AircraftAblative');
  });

  it('on the committed rules a parked Comet with the upgrade soaks 60 points (hits of 40: none reach it, then 20, then all 40), unresistable damage goes through it, and after a sortie that ends in a landing the layer is whole again (every recorded hash matching, replayed from the command log)', () => {
    const r = cli([ABLATIVE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(2);
    // The hit ticks moved with the parks (airfield layout and points, 2026-12-14: 811-813 and 2398-2400, between pad beats); the values did not.
    for (const [hp, tick] of [[300, 811], [280, 812], [240, 813], [290, 2398], [290, 2399], [270, 2400]]) expect(r.out).toContain(`ok   object: jet health ${hp} at tick ${tick}, expected ${hp}`);
  }, 240_000);

  it('fails when the aircraft have no layer: the first hit already costs 40, on the named check', () => {
    const { dir, changed } = packsWith((doc) => {
      let n = 0;
      for (const o of doc.entries) {
        if (o.components === undefined || !AIRCRAFT.includes(o.id.replace('u2050.', ''))) continue;
        n += o.components.filter((c) => c.type === 'upgrade.ablativeLayer').length;
        o.components = o.components.filter((c) => c.type !== 'upgrade.ablativeLayer');
      }
      return n;
    });
    expect(changed, 'the mutation changed no aircraft: it would prove nothing').toBe(AIRCRAFT.length);
    const r = cli([ABLATIVE, '--packs', dir]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL object: jet health 260 at tick 811, expected 300/);
  }, 240_000);
});
