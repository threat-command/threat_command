// Plan 6.2: a sim scenario on the real 2050 rules proves an ability end to end, and the mutation harness proves the scenario is not inert: each scenario runs twice, once on the committed rules
// (it must pass) and once on a copy of them with the ability's components removed by their `ab.<AbilityId>.` keys (it must fail, and a NAMED check must be the one that does). Phases F and G add the `up.` (upgrade effect), `pw.` (power) and `pr.` (promotion) keys, and two edits for what has no key of its own.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/abilities');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/**
 * A packs directory holding a copy of the 2050 rules in which every component whose key starts with one of `prefixes` is gone, and every weapon slot that names one of `weapons` is empty
 * (an ability that is only a weapon, the Lumen's designator, has no `ab.` component to remove); also says how many were removed.
 */
function packsWithout(prefixes: string[], weapons: string[] = [], edit?: 'supply' | 'science' | 'noFire' | 'noAirInfantry' | 'noClip' | 'railGarrison' | 'noHarvest' | 'noPrimed' | 'noWallLifetime' | 'noPerchedRow' | 'noFieldLanding' | 'shrikeAutoReload'): { dir: string; removed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-mut-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = join(dir, 'u2050-rules/rules/objects.json');
  const doc = JSON.parse(readFileSync(file, 'utf8')) as { entries: { id: string; components: { key: string }[]; weaponSets?: { weapons: { ref: string }[] }[]; prerequisites?: { science?: string }[] }[] };
  let removed = 0;
  for (const o of doc.entries) {
    // the Projector's wall without its lifetime: it stands for ever (the one object the edit touches is the wall)
    const keep = o.components.filter((c) => !prefixes.some((p) => c.key.startsWith(p)) && !(edit === 'noWallLifetime' && o.id === 'u2050.VigilWall' && c.key === 'lifetime'));
    removed += o.components.length - keep.length;
    o.components = keep;
    for (const ws of o.weaponSets ?? []) {
      const kept = ws.weapons.filter((w) => !weapons.includes(w.ref));
      removed += ws.weapons.length - kept.length;
      ws.weapons = kept;
    }
    // an upgrade that only patches a number (Logistics AI) has no component of its own: its patch is reset; a promotion that unlocks a unit is a science prerequisite: it is dropped
    if (edit === 'supply') for (const c of o.components as { config?: Record<string, number | string> }[]) if (Number(c.config?.['upgradedSupplyBoost']) > 0 && c.config?.['upgradedSupplyBoostUpgrade']) { c.config['upgradedSupplyBoost'] = 0; removed++; }
    // the slaved drones stop firing at their master's target (the field that makes an armed slave attack what its master attacks)
    if (edit === 'noFire') for (const c of o.components as { type: string; config?: Record<string, unknown> }[]) if (c.type === 'slaved' && c.config?.['fireAtMasterTarget'] === true) { c.config['fireAtMasterTarget'] = false; removed++; }
    // FI-6a-2: the Ferry's supply AI swapped for the jet AI (an aircraft that does not harvest)
    if (edit === 'noHarvest' && (o as { id?: string }).id === 'u2050.Ferry') for (const c of o.components as { type: string; config?: Record<string, unknown> }[]) if (c.type === 'ai.flyingHarvester') { c.type = 'ai.jet'; removed++; }
    if (edit === 'science') {
      const before = o.prerequisites?.length ?? 0;
      o.prerequisites = (o.prerequisites ?? []).filter((p) => p.science === undefined);
      removed += before - o.prerequisites.length;
    }
  }
  // the Rail Battery's garrison put back: the Blockhouse's garrison component, copied onto it (FI-6a-1 took the line away)
  if (edit === 'railGarrison') {
    const withId = doc.entries as unknown as { id: string; components: { key: string }[] }[];
    const g = withId.find((o) => o.id === 'u2050.Blockhouse')!.components.find((c) => c.key === 'ab.BlockhouseGarrison.0')!;
    withId.find((o) => o.id === 'u2050.RailBattery')!.components.push(JSON.parse(JSON.stringify(g)) as { key: string });
    removed++;
  }
  writeFileSync(file, JSON.stringify(doc, null, 2));
  // the Interceptor's clip made unlimited (clipSize 0): the capacitor's slow refill is what limits its fire
  if (edit === 'noClip') {
    const wfile = join(dir, 'u2050-rules/rules/weapons.json');
    const wdoc = JSON.parse(readFileSync(wfile, 'utf8')) as { entries: { id: string; clipSize: number }[] };
    for (const w of wdoc.entries) if (w.id === 'u2050.Weapon_CapacitorMissile' || w.id === 'u2050.Weapon_InterceptorBanks') { w.clipSize = 0; removed++; }
    writeFileSync(wfile, JSON.stringify(wdoc, null, 2));
  }
  // FI-6a-6: the Lancer's primed bonus row taken out of the game data (an unprimed shot does its plain damage)
  if (edit === 'noPrimed') {
    const gfile = join(dir, 'u2050-rules/rules/gameData.json');
    const gdoc = JSON.parse(readFileSync(gfile, 'utf8')) as { entries: { weaponBonuses?: { condition: string }[] }[] };
    for (const g of gdoc.entries) {
      const rows = g.weaponBonuses ?? [];
      const kept = rows.filter((r) => r.condition !== 'primed');
      removed += rows.length - kept.length;
      if (g.weaponBonuses !== undefined) g.weaponBonuses = kept;
    }
    writeFileSync(gfile, JSON.stringify(gdoc, null, 2));
  }
  // FI-6a-9: the perched range row taken out of the game data (a landed Mantis keeps its plain range)
  if (edit === 'noPerchedRow') {
    const gfile = join(dir, 'u2050-rules/rules/gameData.json');
    const gdoc = JSON.parse(readFileSync(gfile, 'utf8')) as { entries: { weaponBonuses?: { condition: string }[] }[] };
    for (const g of gdoc.entries) {
      const rows = g.weaponBonuses ?? [];
      const kept = rows.filter((r) => r.condition !== 'perched');
      removed += rows.length - kept.length;
      if (g.weaponBonuses !== undefined) g.weaponBonuses = kept;
    }
    writeFileSync(gfile, JSON.stringify(gdoc, null, 2));
  }
  // FI-6a-9: the jet controller's field-landing gate closed (the Mantis's AI config does not say fieldLanding)
  if (edit === 'noFieldLanding') {
    const ofile = join(dir, 'u2050-rules/rules/objects.json');
    const odoc = JSON.parse(readFileSync(ofile, 'utf8')) as { entries: { components: { type: string; config?: Record<string, unknown> }[] }[] };
    for (const o of odoc.entries) for (const c of o.components) if (c.type === 'ai.jet' && c.config?.['fieldLanding'] === true) { c.config['fieldLanding'] = false; removed++; }
    writeFileSync(ofile, JSON.stringify(odoc, null, 2));
  }
  // FI-6a-9: the Shrike's missile reloads at an airfield again (autoReload yes): the controller sends it home when the clip is empty
  if (edit === 'shrikeAutoReload') {
    const wfile = join(dir, 'u2050-rules/rules/weapons.json');
    const wdoc = JSON.parse(readFileSync(wfile, 'utf8')) as { entries: { id: string; autoReload: string }[] };
    for (const w of wdoc.entries) if (w.id === 'u2050.Weapon_ShrikeMissile') { w.autoReload = 'yes'; removed++; }
    writeFileSync(wfile, JSON.stringify(wdoc, null, 2));
  }
  // anti-air that cannot reach flying infantry (the rule of tools/content/build-rules.ts: every weapon with airborneVehicle also lists airborneInfantry)
  if (edit === 'noAirInfantry') {
    const wfile = join(dir, 'u2050-rules/rules/weapons.json');
    const wdoc = JSON.parse(readFileSync(wfile, 'utf8')) as { entries: { targets: string[] }[] };
    for (const w of wdoc.entries) {
      const kept = w.targets.filter((t) => t !== 'airborneInfantry');
      removed += w.targets.length - kept.length;
      w.targets = kept;
    }
    writeFileSync(wfile, JSON.stringify(wdoc, null, 2));
  }
  return { dir, removed };
}

/** The scenarios of `packages/sim/scenarios/u2050/abilities` and, for each, the mutations that must break it and the check that names the break. */
type Mutation = { mutation: string; prefixes: string[]; failing: RegExp; weapons?: string[]; edit?: 'supply' | 'science' | 'noFire' | 'noAirInfantry' | 'noClip' | 'railGarrison' | 'noHarvest' | 'noPrimed' | 'noWallLifetime' | 'noPerchedRow' | 'noFieldLanding' | 'shrikeAutoReload' };
const SCENARIOS: Record<string, Mutation[]> = {
  // WP3 and WP4: the shield's component removed here; the Phalanx's armour and radius, the Auger's drill targets and the hammer's are mutated in phalanxAuger.scenario.test.ts (they are rules edits, not component removals)
  'phalanx-shield.json': [{ mutation: 'the Phalanx shield component is removed', prefixes: ['ab.PhalanxShield.'], failing: /FAIL health: sa health 75, expected 144\.99\.\.145\.01/ }],
  'auger-drill.json': [],
  // the Null Directive basics: proved by editing the rules (the Audit's detectionRange set under the 280 the Glitch stands at fails detector-audit; the Veto without its weapon fails aa-veto), see nullDirectiveBasics.test.ts
  'detector-audit.json': [],
  'aa-veto.json': [],
  'base-stealth.json': [],
  // FI-6a-1: the Rail Battery holds nobody; the proof puts the garrison back and expects the scenario to see an occupant
  'rail-battery-no-garrison.json': [
    { mutation: 'the Rail Battery\'s garrison is put back (the Blockhouse\'s component copied on)', prefixes: [], edit: 'railGarrison', failing: /FAIL garrison: rb holds 1 occupants at tick 140, expected 0/ },
  ],
  'stealth-unless-firing.json': [
    { mutation: 'the Vesper\'s stealth is removed', prefixes: ['ab.VesperStealth.'], failing: /FAIL stealth: b perceives wr as visible at tick 60, expected stealthed/ },
  ],
  'stealth-stationary.json': [
    { mutation: 'the Wraith\'s stealth is removed', prefixes: ['ab.WraithStealth.'], failing: /FAIL stealth: b perceives wr as visible at tick 60, expected stealthed/ },
  ],
  'stealth-stationary-needle.json': [
    { mutation: 'the Needle\'s stealth is removed', prefixes: ['ab.NeedleStealth.'], failing: /FAIL stealth: b perceives nd as stealthed at tick 60, expected stealthed|FAIL stealth: b perceives nd as visible at tick 60, expected stealthed/ },
  ],
  'stealth-always.json': [
    { mutation: 'the Tripwire\'s stealth is removed', prefixes: ['ab.SnarePostStealth.'], failing: /FAIL stealth: b perceives tw as visible at tick 60, expected stealthed/ },
  ],
  'heal-aura-mender.json': [
    { mutation: 'the Mender\'s heal aura is removed', prefixes: ['ab.MenderHealAura.'], failing: /FAIL object: wh health 133 at tick 700, expected 145\.\.145/ },
  ],
  'heal-inside-mender.json': [
    // the carrier and its heal rate come from the transport map, not from an ability line: its component is keyed "contain"
    { mutation: 'the Mender\'s container is removed', prefixes: ['contain'], failing: /FAIL contained: wi is not inside md at tick 300, expected inside/ },
  ],
  // ── Phase E ──
  'conductor-drones.json': [
    { mutation: 'the Conductor\'s drones component is removed', prefixes: ['ab.ConductorDrones.'], failing: /FAIL templateCount: a has 0 u2050.SwarmDrone at tick 20, expected 4\.\.4/ },
  ],
  'conductor-drones-fire.json': [
    { mutation: 'the drones stop firing at their master\'s target (fireAtMasterTarget off)', prefixes: [], edit: 'noFire', failing: /FAIL event: 0 weaponFired events where \{"source":4,"weapon":"u2050.Weapon_DroneGun"\} in ticks 60\.\.400, expected 10\.\.\*/ },
  ],
  'conductor-drones-defend.json': [
    { mutation: 'the drones stop firing at their master\'s target (fireAtMasterTarget off)', prefixes: [], edit: 'noFire', failing: /FAIL event: 0 weaponFired events where \{"source":4,"weapon":"u2050.Weapon_DroneGun"\} in ticks 60\.\.400, expected 10\.\.\*/ },
  ],
  // the wedge, the turret row and the turret corner are sim code, not rules: nothing in a rules copy can break them (the break-and-restore is run on `locomotion.ts` by hand, docs/decisions.md CD-2 and CD-5)
  'conductor-turret-row.json': [],
  'conductor-idle-wedge.json': [],
  'conductor-turret-corner.json': [],
  'buy-plasma-injectors.json': [{ mutation: 'every production queue is removed (the Fusion Plant cannot research Plasma Injectors)', prefixes: ['production'], failing: /FAIL player: a energyProduction 6 at tick 1490, expected 10/ }],
  // FI-6a-1: a clip of four with a 5 s refill (12 s before 2026-12-12), so six shots in 400 ticks, six with Capacitor Banks (the player's upgrade); unlimited clips fire every 45 ticks
  // FI-6a-3: the Hush's jam aura and the Sensor stake's Mesh aura (docs/components/aura.md)
  'hush-jams-defence.json': [{ mutation: 'the Hush\'s jam aura is removed', prefixes: ['ab.HushJam.'], failing: /FAIL event: \d+ weaponFired events where \{"source":"def"\} in ticks 0\.\.120, expected 0/ }],
  'dart-sensor-stake.json': [{ mutation: 'the stake\'s aura is removed (its key is aura)', prefixes: ['aura'], failing: /FAIL event: 0 weaponFired events where \{"source":"longbow"\} in ticks 1860\.\.1920, expected 1\.\.\*/ }],
  // FI-6a-4: pierce and chain (docs/components/pierce-chain.md)
  'needle-pierce.json': [{ mutation: 'the Needle\'s pierce is removed', prefixes: ['ab.NeedlePierce.'], failing: /FAIL alive: l2 alive, expected dead/ }],
  'needle-garrison.json': [{ mutation: 'the Needle\'s garrison weapon is removed', prefixes: [], weapons: ['u2050.Weapon_NeedleGarrisonShot'], failing: /FAIL garrison: cp holds 2 occupants at tick 60, expected 1/ }],
  'rail-battery-line.json': [{ mutation: 'the Rail Battery\'s pierce is removed', prefixes: ['ab.RailBatteryPierce.'], failing: /FAIL object: r2 health 415 at tick 60, expected 0\.01\.\.374\.99/ }],
  // FI-6a-5: Brace and Aegis (docs/components/brace-aegis.md)
  'warden-brace.json': [{ mutation: 'the Warden\'s brace component is removed', prefixes: ['ab.WardenBrace.'], failing: /FAIL health: wb health [\d.]+, expected 144\.99\.\.145\.01/ }],
  'warden-brace-standup.json': [{ mutation: 'the Warden\'s brace component is removed', prefixes: ['ab.WardenBrace.'], failing: /FAIL position: wm / }],
  'sabre-aegis.json': [{ mutation: 'the Sabre\'s shield component is removed', prefixes: ['ab.SabreAegis.'], failing: /FAIL object: s health [\d.]+ at tick 100, expected 239\.99\.\.240\.01/ }],
  // FI-6a-6: Overwatch (docs/components/overwatch.md)
  'lancer-overwatch.json': [
    { mutation: 'the Lancer\'s overwatch component is removed', prefixes: ['ab.LancerOverwatch.'], failing: /FAIL object: h health (?:unavailable|[\d.]+) at tick 400, expected 79\.99\.\.80\.01/ }, // the Lancer no longer holds its fire at the Tinker (card B2 made the unhurt target infantry: a vehicle is now one the stance fires at): it shoots the Tinker, so it ends hurt or dead; either way it is not unhurt
    { mutation: 'the primed damage row is taken out of the game data', prefixes: [], edit: 'noPrimed', failing: /FAIL object: f health [\d.]+ at tick 240, expected 191\.99\.\.192\.01/ },
  ],
  // FI-6a-7: Blink and Override (docs/components/blink-override.md). The saved ledger and the revert are proved by hand mutations (see the end of this file)
  'wraith-blink.json': [{ mutation: 'the Wraith\'s blink component is removed', prefixes: ['ab.WraithBlink.'], failing: /FAIL position: w closest to \(660, 500\) by tick 705: 160 at tick 0/ }],
  'wraith-override.json': [{ mutation: 'the Wraith\'s override component is removed', prefixes: ['ab.WraithOverride.'], failing: /FAIL owner: bh is owned by b at tick 2000, expected a/ }],
  // FI-6a-8: Recall and Projector (docs/components/recall-projector.md)
  'mender-recall.json': [{ mutation: 'the Mender\'s recall component is removed', prefixes: ['ab.MenderRecall.'], failing: /FAIL contained: w1 is inside m at tick 1405, expected not inside/ }],
  'vigil-projector.json': [
    { mutation: 'the Vigil\'s projector component is removed', prefixes: ['ab.VigilProjector.'], failing: /FAIL templateCount: a has 0 u2050\.VigilWall at tick 910, expected 1\.\.1/ },
    { mutation: 'the wall has no lifetime', prefixes: [], edit: 'noWallLifetime', failing: /FAIL templateCount: a has 1 u2050\.VigilWall at tick 1400, expected 0\.\.0/ },
  ],
  // FI-6a-9: Perch and the Shrike's reload in the Mesh (docs/components/perch.md)
  'mantis-perch.json': [
    { mutation: 'the Mantis\'s perch component is removed', prefixes: ['ab.MantisPerch.'], failing: /FAIL altitude: m1 altitude [\d.]+\.\.[\d.]+ over ticks 150\.\.400, expected within 0\.\.1/ },
    { mutation: 'the perched range row is taken out of the game data', prefixes: [], edit: 'noPerchedRow', failing: /FAIL object: h health [\d.]+ at tick 200, expected 207\.\.208/ },
    { mutation: 'the field-landing gate is closed', prefixes: [], edit: 'noFieldLanding', failing: /FAIL altitude: m2 altitude [\d.]+\.\.[\d.]+ over ticks 150\.\.400, expected within 0\.\.1/ },
  ],
  'shrike-mesh-reload.json': [
    { mutation: 'the Shrike\'s meshReload component is removed', prefixes: ['ab.ShrikeMeshReload.'], failing: /FAIL event: 0 weaponFired events where \{"source":"s1"\} in ticks 201\.\.300, expected 1/ },
    { mutation: 'the Shrike\'s missile reloads at an airfield again', prefixes: [], edit: 'shrikeAutoReload', failing: /FAIL event: \d+ weaponFired events where \{"source":"s2"\}, expected 4/ },
  ],
  // FI-6a-10: the Comet's line run (docs/components/line-run.md)
  'comet-line.json': [
    { mutation: 'the Comet\'s lineRun component is removed', prefixes: ['ab.CometLineRun.'], failing: /FAIL event: 0 weaponDetonated events where \{"weapon":"u2050\.Weapon_CometLineRun"\}, expected 6/ },
  ],
  // FI-6a-11: the Shade's loitering munitions (docs/components/loiter.md); the munition's component key is `loiter`
  'shade-loiter.json': [
    { mutation: 'the munition\'s loiter component is removed', prefixes: ['loiter'], failing: /FAIL event: 0 weaponFired events where \{"weapon":"u2050\.Weapon_ShadeDive"\}, expected 8/ },
  ],
  'shade-loiter-expire.json': [
    { mutation: 'the munition\'s loiter component is removed', prefixes: ['loiter'], failing: /FAIL templateCount: a has 8 u2050\.ShadeMunition at tick 800, expected 0\.\.0/ },
  ],
  // FI-6a-12: the Drop Pad's Exchange (docs/components/exchange.md)
  'drop-pad-exchange.json': [
    { mutation: 'the Drop Pad\'s exchange component is removed', prefixes: ['ab.DropPadExchange.'], failing: /FAIL money: a money 0 at tick 350, expected 50\.\.50/ },
  ],
  'drop-pad-exchange-cap.json': [
    { mutation: 'the Drop Pad\'s exchange component is removed', prefixes: ['ab.DropPadExchange.'], failing: /FAIL money: a money 0 at tick 350, expected 130\.\.130/ },
  ],
  'lumen-chain.json': [{ mutation: 'the Lumen\'s chain is removed', prefixes: ['ab.LumenChain.'], failing: /FAIL object: f2 health 280 at tick 10, expected 269\.49\.\.269\.51/ }],
  'interceptor-clip.json': [
    { mutation: 'the clip is made unlimited (clipSize 0)', prefixes: [], edit: 'noClip', failing: /FAIL event: 9 weaponFired events where \{"source":"ib","weapon":"u2050.Weapon_CapacitorMissile"\}, expected 6/ },
    { mutation: 'the Capacitor Banks weapon set is removed', prefixes: ['ab.InterceptorBanks.'], failing: /FAIL event: 0 weaponFired events where \{"source":"ia","weapon":"u2050.Weapon_InterceptorBanks"\}, expected 6/ },
  ],
  // the Dart's gun upgrade: with the weapon set gone the upgraded three never kill their Ram
  'dart-tungsten-rounds.json': [
    { mutation: 'the Tungsten Rounds weapon set is removed', prefixes: ['ab.DartRounds.'], failing: /FAIL alive: ramC alive, expected dead/ },
  ],
  // ── Phases F and G ──
  'power-drone-cloud.json': [{ mutation: 'the Drone Cloud modules are removed', prefixes: ['pw.DroneCloud.'], failing: /FAIL templateCount: a has 0 u2050\.DroneCloudSwarm at tick 8250, expected 1\.\.1/ }],
  'command-hub-radar.json': [{ mutation: 'the Command Hub\'s radar components are removed', prefixes: ['ab.CommandHubRadar.'], failing: /FAIL player: c radar 0 at tick 3, expected true/ }, { mutation: 'the Command Bunker\'s radar components are removed', prefixes: ['ab.CommandBunkerRadar.'], failing: /FAIL player: d radar 0 at tick 3, expected true/ }, { mutation: 'the Hideout\'s radar components are removed', prefixes: ['ab.HideoutRadar.'], failing: /FAIL player: e radar 0 at tick 3, expected true/ }],
  'upgrade-power-plant.json': [{ mutation: 'the Plasma Injectors power component is removed', prefixes: ['up.PlasmaInjectors.'], failing: /FAIL player: a energyProduction 6 at tick 140, expected 10/ }],
  // ── passive income (reports 20261025-190612: the Drop Pad paid nothing) ──
  'ferry-harvest.json': [{ mutation: 'the Ferry is given ai.jet instead of the flying harvester AI', prefixes: [], edit: 'noHarvest', failing: /FAIL event: 0 supplyDelivered events where \{"truck":"fa"\}, expected 2\.\.\*/ }],
  'upgrade-supply-boost.json': [{ mutation: 'the Logistics AI supply patch is reset (upgradedSupplyBoost 0)', prefixes: [], edit: 'supply', failing: /FAIL event: 0 supplyDelivered events where \{"truck":"fa","amount":750\}, expected 1\.\.\*/ }],
};
Object.assign(SCENARIOS, {
  // the Nomad's jet pack (docs/plans/NOMAD_JETPACK_2026-11-08.md): the component and its power are removed; the anti-air rule is removed (no weapon lists airborneInfantry); the carbine is removed
  'nomad-jet-pack.json': [{ mutation: 'the Nomad\'s jet pack components are removed', prefixes: ['ab.NomadJetPack.'], failing: /FAIL event: 0 specialPowerFired events where \{"power":"u2050\.Ability_NomadJetPack"\} in ticks 2705\.\.2707, expected 1/ }],
  'nomad-jet-pack-refused.json': [{ mutation: 'the Nomad\'s jet pack components are removed', prefixes: ['ab.NomadJetPack.'], failing: /FAIL event: 0 specialPowerFired events in ticks 2720\.\.2722, expected 1/ }],
  'nomad-jet-pack-shot-down.json': [
    { mutation: 'no weapon lists airborneInfantry (anti-air cannot reach flying infantry)', prefixes: [], edit: 'noAirInfantry', failing: /FAIL alive: n alive, expected dead/ },
    { mutation: 'the Nomad\'s jet pack components are removed', prefixes: ['ab.NomadJetPack.'], failing: /FAIL alive: n alive, expected dead/ },
  ],
  'nomad-carbine-air.json': [{ mutation: 'the Nomad\'s carbine is removed', prefixes: [], weapons: ['u2050.Weapon_NomadCarbine'], failing: /FAIL alive: d alive, expected dead/ }],
});
const FILES = Object.keys(SCENARIOS).sort();

describe('the ability scenarios on the real 2050 rules', () => {
  it('are the ones this file knows (a runner that finds none would pass vacuously)', () => {
    // the heat-* and scrap-* scenarios share this folder and are run by heat.scenario.test.ts and scrap.scenario.test.ts
    expect(readdirSync(DIR).filter((f) => f.endsWith('.json') && !f.startsWith('heat-') && !f.startsWith('scrap-')).sort()).toEqual(FILES);
    expect(FILES.length).toBe(51); // the Dart Tungsten Rounds scenario; // FI-6 Argent upgrades deleted the Sealed Suits, Combat Uplink and Graphene Plating scenarios; 69 before FI-7 F0 deleted the 13 old power scenarios, the promotion training and the grant-science upgrade; FI-7 S1 to S3 deleted the Orbital Lance, Sunfall and Hailstorm scenarios
  });

  it('pass on the committed rules, every bound and every recorded hash', () => {
    const r = cli([...FILES.map((f) => join(DIR, f)), '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of FILES) expect(r.out, f).toContain(`PASS  u2050.abilities.${f.replace('.json', '')}`);
    expect(r.out).toContain('51 passed, 0 failed, 0 skipped');
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(51);
  }, 240_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const { dir, removed } = packsWithout(m.prefixes, m.weapons ?? [], m.edit);
        expect(removed, 'the mutation removed no component or weapon: it would prove nothing').toBeGreaterThan(0);
        const r = cli([join(DIR, file), '--packs', dir]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.abilities.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }
  describe('save and load', () => {
    it('checkpoints taken mid-wall (tick 1100) and just after a Recall (tick 1402) restore to the same hashes and run on identically (the wall keeps its lifetime)', () => {
      const wall = cli([join(DIR, 'vigil-projector.json'), '--packs', PACKS, '--checkpoint-at', '950,1100,1340', '--checkpoint-continue', '300']);
      expect(wall.err).toBe('');
      expect(wall.code).toBe(0);
      expect(wall.out).toMatch(/checkpoints: 3 of 3 reached \(tick\+continued: 950\+300 1100\+300 1340\+160\)/);
      expect(wall.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
      const recall = cli([join(DIR, 'mender-recall.json'), '--packs', PACKS, '--checkpoint-at', '1390,1402', '--checkpoint-continue', '200']);
      expect(recall.err).toBe('');
      expect(recall.code).toBe(0);
      expect(recall.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }, 240_000);

    it('checkpoints mid-landing (tick 60), just landed (125) and perched (200), and inside the Shrike\'s Mesh wait (150, 205, 420), restore to the same hashes and run on identically (FI-6a-9)', () => {
      const perch = cli([join(DIR, 'mantis-perch.json'), '--packs', PACKS, '--checkpoint-at', '60,100,125,200', '--checkpoint-continue', '200']);
      expect(perch.err).toBe('');
      expect(perch.code).toBe(0);
      expect(perch.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
      const shrike = cli([join(DIR, 'shrike-mesh-reload.json'), '--packs', PACKS, '--checkpoint-at', '150,205,420', '--checkpoint-continue', '200']);
      expect(shrike.err).toBe('');
      expect(shrike.code).toBe(0);
      expect(shrike.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }, 240_000);

    it('checkpoints on the approach (tick 120), mid-run (250) and at the end of the run (300) restore to the same hashes and run on identically (FI-6a-10)', () => {
      const r = cli([join(DIR, 'comet-line.json'), '--packs', PACKS, '--checkpoint-at', '120,250,300', '--checkpoint-continue', '100']);
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
      expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }, 240_000);

    it('checkpoints taken mid-loiter (tick 300 and 500), a tick after the first dive (tick 408) and after the last munition is gone (tick 450) restore to the same hashes and run on identically (FI-6a-11)', () => {
      const dive = cli([join(DIR, 'shade-loiter.json'), '--packs', PACKS, '--checkpoint-at', '300,408,450', '--checkpoint-continue', '150']);
      expect(dive.err).toBe('');
      expect(dive.code).toBe(0);
      expect(dive.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
      const expire = cli([join(DIR, 'shade-loiter-expire.json'), '--packs', PACKS, '--checkpoint-at', '300,500,725', '--checkpoint-continue', '150']);
      expect(expire.err).toBe('');
      expect(expire.code).toBe(0);
      expect(expire.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }, 240_000);

    it('a save that leaves out the loiter munition\'s life-end tick fails at the mid-loiter checkpoint, naming the loiter component', () => {
      const r = cli([join(DIR, 'shade-loiter-expire.json'), '--packs', PACKS, '--checkpoint-at', '500', '--checkpoint-continue', '300', '--checkpoint-omit', 'loiter.until']);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/FAIL checkpoint at tick 500: .*\(loiter\)\.until/);
    }, 120_000);

    it('a checkpoint taken between two Exchange payments (tick 450) and just after one (tick 305) restores to the same hashes and runs on identically (FI-6a-12)', () => {
      const r = cli([join(DIR, 'drop-pad-exchange.json'), '--packs', PACKS, '--checkpoint-at', '305,450', '--checkpoint-continue', '300']);
      expect(r.err).toBe('');
      expect(r.code).toBe(0);
      expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
    }, 240_000);

    it('a save that leaves out the Exchange\'s next-payment tick fails at the checkpoint, naming the exchange component', () => {
      const r = cli([join(DIR, 'drop-pad-exchange.json'), '--packs', PACKS, '--checkpoint-at', '450', '--checkpoint-continue', '300', '--checkpoint-omit', 'exchange.next']);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/FAIL checkpoint at tick 450: .*\(exchange\)\.next/);
    }, 120_000);

    it('a save that leaves out the wall\'s lifetime fails at the mid-wall checkpoint, naming the lifetime component', () => {
      const r = cli([join(DIR, 'vigil-projector.json'), '--packs', PACKS, '--checkpoint-at', '1100', '--checkpoint-continue', '300', '--checkpoint-omit', 'lifetime.dieTick']);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/FAIL checkpoint at tick 1100: .*\(lifetime\)\.dieTick/);
    }, 120_000);
  });
});
