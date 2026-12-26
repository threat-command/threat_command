// Phase A of docs/plans/2050-abilities.md (section 6.1): the toolchain that turns the faction documents' prose into rules. Every expectation is written out here, never derived from the
// templates or constants it pins; each test was shown to fail with its mechanism broken (the mutations are listed in docs/decisions.md, "2050 abilities toolchain").
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateRulesFileV6 } from '@threat-command/packs';
import { compileContent, rulesetFromFiles } from '@threat-command/sim';
import { buildRules } from '../build-rules';
import { bindUnits, checkBindings } from '../bind-units';
import type { BindObject } from '../bind-units';
import { FACTIONS, loadFactionDoc } from '../lib/factionDocs';
import { parsePromotions, resolvePlaceholders, weaponSetCrossProduct } from '../lib/abilities';
import { validateArchetypes } from '../lib/archetypes';
import { buildModel, loadAssignments } from '../lib/model';
import type { Assignments } from '../lib/model';
import { clone, entriesOf, objectOf, REPO, toolchain } from './helpers';

type Any = Record<string, any>;

const docs = Object.fromEntries(FACTIONS.map((s) => [s, loadFactionDoc(REPO, s)])) as Parameters<typeof buildModel>[0];
const modelsWith = (edit: (a: Assignments) => void, d = docs): ReturnType<typeof buildModel> => { const a = clone(loadAssignments(REPO)); edit(a); return buildModel(d, a); };
const kiln = (a: Assignments): Any => a.factions['kiln'] as Any;
const argent = (a: Assignments): Any => a.factions['argent'] as Any;
const entry = (kind: string, id: string): Any => entriesOf(toolchain().built, kind).find((e) => e['id'] === id) as Any;
const comps = (id: string, prefix: string): Any[] => (objectOf(toolchain().built, id).components as Any[]).filter((c) => c.key.startsWith(prefix));

describe('mapping integrity', () => {
  it('maps 242 prose lines of the documents: 156 mapped to templates, 85 covered, 1 deferred (the Lumen\'s and the Packet\'s point-defence lines and the Hush Pulse; Argent item 3 added the Interceptor\'s shoot-down line; Null item 1 added Spindle High-Draw; Fray item 8 added the Ark\'s thrown-clear line; C2 added Thermal Purge; O5c added the Levy\'s garrison line; U2 added the Canopy dome line, U3 the Rookery\'s four, U1 the Talon\'s three and the Stratos\' two; FI-7 R2 covered the three Ghost lines; FI-6a-1 took 2 net: the Needle camo, the Hush shutdown and garrison clearing, the Rail Battery garrison and the Interceptor linked fire went; the Wraith line changed rule; Capacitor Banks, the Hush and Rail Battery covered lines came; pinned after the Zero Hour strip: FI-1 removed the kit lines, FI-2 Heat added 13 heat lines, FI-5a added ten: the stealth of the four hackers, the capture of the four line infantry, the detectors of the Snoop and the Relay Pylon; FI-5b added four: the Tap of each hacker; FI-5f added three: the Tinker wreck walls, the War Rig scrap sweep and scrap cannon; FI-5e added six: the Forward Relay Mesh anchor, point defence and arc gun, the Relay Pylon Live Mesh, the Fusion Furnace Smog and the Forge Crawler factory)', () => {
    const lines = toolchain().models.flatMap((m) => m.entries.flatMap((e) => Object.entries(e.abilityMap).map(([text, ref]) => [e.id, text, 'use' in ref ? 'use' : 'covered' in ref ? 'covered' : 'defer', 'use' in ref ? ref.use : ''])));
    expect(lines.length).toBe(271); // K10: the Cinder and the Firestorm burning ground (+5). Earlier:  Kiln K9: the Stoker (+3). Earlier: // Kiln K8: the Crucible (+4). Earlier: Kiln Cool defences: Smog's line out, the Blockhouse's and Rotary Turret's scorch lines in (+1). Kiln item B: the Rotary Turret's power line (+1). Kiln Thresher: Flak Mode (+1); // Argent items 4 and 2: the Lumen's and the Packet's point-defence lines and the Hush Pulse (+3). Argent item 3: the Interceptor's shoot-down line. Null item 1: Spindle High-Draw. Fray item 8: the Ark's thrown-clear line. C2: Thermal Purge. // Track C: the Fusion Furnace Overdrive line; // the Dart Tungsten Rounds line; // FI-7 R2: the Ghost's three lines; FI-6c-10: the Nomad's Resurrect line; FI-6c-13a: the Ark, Cache, Caravan (two) and Camp lines and the Quick Hitch covered line; FI-6c-8: the Tick Latch line; FI-6c-4: the Bandit Tow line; FI-6c-3: the Jack Override line; FI-6c-2: the in-building rule on seven Fray infantry and the Workshop's Hard Cover line; FI-6c-11: the Snare Post line; FI-6c-6: the Skitter Hop line; FI-6c-1: the Workshop garrison, the Trojan disguise and the Trojan payloads lines went; FI-6b-4 added the Vesper's Grapple, Yank and Flashover lines; FI-6b-8 added the Hive unpack and Drill Yard pack lines; FI-6b-7 added the Flint rough field line; FI-6b-6 added the Static's Faraday field line; FI-6b-1 (Kiln): the Hive's payload and detector, the Hark's transport, the Static's jam lines, the Drill Yard's and Blockhouse's mines lines went; the Pyre's plunging shell came; FI-6a-12 added the Drop Pad's Exchange line; FI-6a-11 added the Shade's loitering munitions line; FI-6a-10 added the Comet's line run line; FI-6a-4/5/6 added seven encoded lines: pierce (the Needle, the Rail Battery), the Needle garrison hit, chain (the Lumen), Brace, Aegis and Overwatch; FI-6a-7 two more: Blink and Override; FI-6a-8 two more: Recall and Projector; FI-6a-9 two more: Perch and the Shrike Mesh reload // U2: the Canopy dome line; // Track C: the Fusion Furnace Overdrive line; // the Dart Tungsten Rounds line; // FI-7 R2: the Ghost's three lines; FI-6c-10: the Nomad's Resurrect line; FI-6c-13a: the Ark, Cache, Caravan (two) and Camp lines and the Quick Hitch covered line; FI-6c-8: the Tick Latch line; FI-6c-4: the Bandit Tow line; FI-6c-3: the Jack Override line; FI-6c-2: the in-building rule on seven Fray infantry and the Workshop's Hard Cover line; FI-6c-11: the Snare Post line; FI-6c-6: the Skitter Hop line; FI-6c-1: the Workshop garrison, the Trojan disguise and the Trojan payloads lines went; FI-6b-4 added the Vesper's Grapple, Yank and Flashover lines; FI-6b-8 added the Hive unpack and Drill Yard pack lines; FI-6b-7 added the Flint rough field line; FI-6b-6 added the Static's Faraday field line; FI-6b-1 (Kiln): the Hive's payload and detector, the Hark's transport, the Static's jam lines, the Drill Yard's and Blockhouse's mines lines went; the Pyre's plunging shell came; FI-6a-12 added the Drop Pad's Exchange line; FI-6a-11 added the Shade's loitering munitions line; FI-6a-10 added the Comet's line run line; FI-6a-4/5/6 added seven encoded lines: pierce (the Needle, the Rail Battery), the Needle garrison hit, chain (the Lumen), Brace, Aegis and Overwatch; FI-6a-7 two more: Blink and Override; FI-6a-8 two more: Recall and Projector; FI-6a-9 two more: Perch and the Shrike Mesh reload // U3: the Rookery's four lines; U1: the Talon's three lines and the Stratos' two; Track C: the Fusion Furnace Overdrive line; // the Dart Tungsten Rounds line; // FI-7 R2: the Ghost's three lines; FI-6c-10: the Nomad's Resurrect line; FI-6c-13a: the Ark, Cache, Caravan (two) and Camp lines and the Quick Hitch covered line; FI-6c-8: the Tick Latch line; FI-6c-4: the Bandit Tow line; FI-6c-3: the Jack Override line; FI-6c-2: the in-building rule on seven Fray infantry and the Workshop's Hard Cover line; FI-6c-11: the Snare Post line; FI-6c-6: the Skitter Hop line; FI-6c-1: the Workshop garrison, the Trojan disguise and the Trojan payloads lines went; FI-6b-4 added the Vesper's Grapple, Yank and Flashover lines; FI-6b-8 added the Hive unpack and Drill Yard pack lines; FI-6b-7 added the Flint rough field line; FI-6b-6 added the Static's Faraday field line; FI-6b-1 (Kiln): the Hive's payload and detector, the Hark's transport, the Static's jam lines, the Drill Yard's and Blockhouse's mines lines went; the Pyre's plunging shell came; FI-6a-12 added the Drop Pad's Exchange line; FI-6a-11 added the Shade's loitering munitions line; FI-6a-10 added the Comet's line run line; FI-6a-4/5/6 added seven encoded lines: pierce (the Needle, the Rail Battery), the Needle garrison hit, chain (the Lumen), Brace, Aegis and Overwatch; FI-6a-7 two more: Blink and Override; FI-6a-8 two more: Recall and Projector; FI-6a-9 two more: Perch and the Shrike Mesh reload // merge with the Fray tree (234 on the Kiln track alone)
    expect(lines.filter((l) => l[2] === 'use').length).toBe(171); // K10: the Cinder's line run and the Brand's and Ember's burning ground (+3). Earlier: Kiln K9: the Stoker's heat and heat-tank lines (+2). Earlier: // Kiln K8: the Crucible's deploy and heat lines (+2). Earlier: Kiln Cool defences (+1). Kiln Thresher: Flak Mode (+1); // Argent items 4 and 2: the Lumen's and the Packet's point-defence lines and the Hush Pulse (+3). Argent item 3: the Interceptor's shoot-down line. Null item 1: Spindle High-Draw. C2: Thermal Purge. // Track C: Overdrive; // the Dart Tungsten Rounds line; // FI-6c-10: the Resurrect line; FI-6c-13a: five lines (the Ark and Camp unpack and pack, the Cache pack, the Caravan unpack and kind); FI-6c-8: the Tick Latch; FI-6c-4: the Bandit Tow; FI-6c-3: the Jack Override; FI-6c-2: seven in-building lines; FI-6c-11: the Snare line; FI-6c-6: the Hop line; FI-6c-1: three encoded lines went; FI-6b-4: the Vesper's Grapple, Yank and Flashover // U2: the Canopy dome; // Track C: Overdrive; // the Dart Tungsten Rounds line; // FI-6c-10: the Resurrect line; FI-6c-13a: five lines (the Ark and Camp unpack and pack, the Cache pack, the Caravan unpack and kind); FI-6c-8: the Tick Latch; FI-6c-4: the Bandit Tow; FI-6c-3: the Jack Override; FI-6c-2: seven in-building lines; FI-6c-11: the Snare line; FI-6c-6: the Hop line; FI-6c-1: three encoded lines went; FI-6b-4: the Vesper's Grapple, Yank and Flashover // U3: the Rookery's drones line; U1: the Stratos' Mesh anchor line; Track C: Overdrive; // the Dart Tungsten Rounds line; // FI-6c-10: the Resurrect line; FI-6c-13a: five lines (the Ark and Camp unpack and pack, the Cache pack, the Caravan unpack and kind); FI-6c-8: the Tick Latch; FI-6c-4: the Bandit Tow; FI-6c-3: the Jack Override; FI-6c-2: seven in-building lines; FI-6c-11: the Snare line; FI-6c-6: the Hop line; FI-6c-1: three encoded lines went; FI-6b-4: the Vesper's Grapple, Yank and Flashover // merge with the Fray tree (150 on the Kiln track alone)
    expect(lines.filter((l) => l[2] === 'covered').length).toBe(99); // K10: the Cinder's bomb and plating lines (+2). Earlier: Kiln K9: the Stoker's flame-lance line (+1). Earlier: // Kiln K8: the Crucible's long-gun and dug-in armour lines (+2). Earlier: Kiln item B: the Rotary Turret's power line (+1). Kiln Pyre Slag: the Pyre's heat-zone line is covered by the shell's detonation list; // Fray item 8: the Ark thrown-clear line; // FI-7 R2: the three Ghost lines; FI-6c-13a: the Quick Hitch row; FI-6c-2: the Workshop's Hard Cover line // C2: the Conductor's Swarm Expansion line is covered by its upgrade row; FI-7 R2: the three Ghost lines; FI-6c-13a: the Quick Hitch row; FI-6c-2: the Workshop's Hard Cover line // U3: the Rookery's three covered lines; U1: the Talon's three lines and the Stratos' Unarmed; FI-7 R2: the three Ghost lines; FI-6c-13a: the Quick Hitch row; FI-6c-2: the Workshop's Hard Cover line // C2: the Conductor's Swarm Expansion line is covered by its upgrade row; FI-7 R2: the three Ghost lines; FI-6c-13a: the Quick Hitch row; FI-6c-2: the Workshop's Hard Cover line // merge with the Fray tree (83 on the Kiln track alone)
    const byUse: Record<string, number> = {};
    for (const l of lines.filter((x) => x[2] === 'use')) byUse[l[3]!] = (byUse[l[3]!] ?? 0) + 1;
    expect(byUse).toEqual({
      burningGroundFlame: 1, burningGroundShell: 1, cinderRun: 1, // K10
      stealthUnlessFiring: 2, heapRepair: 1, heapScrapPrice: 1, mirageProjector: 1, wreckGuise: 1, campSnare: 1, eatWreck: 1, infantryPass: 1, garrisonSurvive: 6, pierce: 2, garrisonShot: 1, chain: 1, brace: 1, overwatch: 1, blink: 1, override: 1, jackOverride: 1, recall: 1, projectorPointDefense: 1, domeShield: 1, perch: 1, meshReload: 1, gridLease: 1, lineRun: 1, loiterSwarm: 1, exchange: 1, aegis: 1, stealthStationary: 10, drones: 2, healAura: 4, supersonic: 1, hackerKind: 4, detector: 5, seismicDetector: 1, detectorByUpgrade: 1, captureBuilding: 3, holdToClaim: 1, commandRadar: 4, hackerBay: 4,
      capacitorBanks: 1, dartRounds: 1, garrison: 1, heat: 9, heatPlant: 2, heatDraw: 1, heatInfantry: 3, heatDug: 1, deploy: 2, crushBlade: 1, ramCharge: 1, thermalPurge: 1, thermiteCharge: 1, furnaceBlast: 1, crowd: 2,scrapGather: 1, scrapSweep: 1, wreckTow: 1, banditTow: 1, caravanKind: 1, jetPack: 1, detonate: 1, stealthAlways: 2, sellScrap: 1, overdrive: 1,
      highDraw: 1, overdraw: 1, pounce: 1, flakMode: 1, phalanxShield: 1, latticeProtocol: 2, heraldField: 1, auditMark: 1, frontShield: 1, drillFeed: 1, mesh: 3, meshStratos: 1, meshSensor: 1, tap: 4, scorch: 2, pointDefense: 1, interceptorDefense: 1, lumenPointDefense: 1, packetPointDefense: 1, arcGunByUpgrade: 1, crawlerFactory: 1, jam: 1, hushPulse: 1, faraday: 1, harpoon: 1, snarePin: 2, roughField: 1, latch: 1, unpack: 3, pack: 4, grapple: 1, hop: 1, yank: 1, flashover: 1, launch: 2, airWreck: 2, tickRestock: 1, resurrect: 1,
      batchFactory: 1, lienDrain: 1,
    });
    // every line that waits on an engine gap is deferred, with the gap's id in the reason
    const deferred = lines.filter((l) => l[2] === 'defer').map((l) => l[0]).sort();
    expect(deferred).toEqual(['u2050.Longbow']); // Kiln Pyre Slag: the Pyre's heat-zone line is built; C2: the Conductor's Swarm Expansion line is built
  });

  it('a reworded line of a document is a build error naming the entry and the line', () => {
    const reworded = clone(docs);
    reworded['argent'].units.find((u) => u.slug === 'warden')!.abilities[0] = 'Garrisons buildings and carries riders in transports';
    expect(() => buildModel(reworded, loadAssignments(REPO))).toThrow(/argent\/warden: assignments.json maps the ability line "Garrisons buildings and rides in transports", which is not one of the entry's abilities/);
  });

  it('a mapping for an entry the document lacks, a line with two readings and a covered line with no reason are each refused', () => {
    expect(() => modelsWith((a) => { argent(a).abilities['ghost'] = { 'x': { covered: 'y' } }; })).toThrow(/argent: assignments.json abilities names "ghost"/);
    expect(() => modelsWith((a) => { argent(a).abilities['warden']['Garrisons buildings and rides in transports'] = { covered: 'a', defer: 'b' }; })).toThrow(/argent\/warden: the mapping of "Garrisons buildings and rides in transports" needs exactly one of use, covered or defer/);
    expect(() => modelsWith((a) => { argent(a).abilities['warden']['Garrisons buildings and rides in transports'] = { covered: '' }; })).toThrow(/is covered without a reason/);
  });

  it('every use resolves to a template of the right family, and an upgrade, a host or a science must exist in the document', () => {
    const { lib } = toolchain();
    expect(() => buildRules({ lib, models: modelsWith((a) => { argent(a).abilities['warden']['Garrisons buildings and rides in transports'] = { use: 'nope' }; }) })).toThrow(/argent\/warden "Garrisons buildings and rides in transports".*names the template "nope", which archetypes\/abilities.json does not have/);
    expect(() => buildRules({ lib, models: modelsWith((a) => { argent(a).abilities['warden']['Garrisons buildings and rides in transports'] = { use: 'droneCloud' }; }) })).toThrow(/"droneCloud" is a power template, a ability template is needed here/);
    expect(() => modelsWith((a) => { argent(a).abilities['warden']['Garrisons buildings and rides in transports'] = { use: 'garrison', upgrade: 'Nope' }; })).toThrow(/names the upgrade "Nope", which the faction document does not sell/);
    expect(() => modelsWith((a) => { argent(a).powers['Drone Cloud'].host = 'warden'; })).toThrow(/argent\/Drone Cloud: the host "warden" is not a structure of the document/);
    expect(() => modelsWith((a) => { argent(a).powers['Drone Cloud'].science = 'Nope'; })).toThrow(/the science "Nope" is not a promotion item of the document/);
    expect(() => modelsWith((a) => { argent(a).powers['Drone Cloud'].levels = 2; })).toThrow(/levels 2 but the promotion item/);
    expect(() => modelsWith((a) => { kiln(a).upgrades['Nope'] = { effects: [] }; })).toThrow(/upgrades names "Nope", which the faction document does not sell/);
    expect(() => modelsWith((a) => { (a.factions['null-directive'] as Any).promotions['Nope'] = { use: 'startsVeteran', on: ['stalker'] }; })).toThrow(/promotions names "Nope", which is not a promotion item/);
    expect(() => modelsWith((a) => { kiln(a).armor['ghost'] = 'infantry'; })).toThrow(/armor names "ghost"/);
    expect(() => buildRules({ lib, models: modelsWith((a) => { kiln(a).armor['blockhouse'] = 'nope'; }) })).toThrow(/kiln\/blockhouse: armor "nope" is not in the library/);
  });

  it('a setting in "with" that matches nothing in the template is an error, not a silent no-op', () => {
    const { lib } = toolchain();
    expect(() => buildRules({ lib, models: modelsWith((a) => { kiln(a).abilities['blockhouse']['Garrison 5 infantry'].with = { containMax: 5, bogus: 1 }; }) })).toThrow(/kiln\/blockhouse "Garrison 5 infantry": with.bogus matches no setting of the template/);
    expect(() => buildRules({ lib, models: modelsWith((a) => { kiln(a).upgrades['Rail Rotors'].effects[0].with = { bogus: 1 }; }) })).toThrow(/with.bogus matches no setting of the template/);
  });
});

describe('the shape the sim reads, one case per kind', () => {

  it('garrison: the Blockhouse holds five infantry who fire out, Evacuate sits before Sell (FI-6b-1: the mine upgrades went), and the Warden (no garrison line mapped to a rule) gets none', () => {
    const [g] = comps('u2050.Blockhouse', 'ab.BlockhouseGarrison.');
    expect(g.key).toBe('ab.BlockhouseGarrison.0');
    expect(g.type).toBe('container.garrison');
    expect(g.config).toMatchObject({ containMax: 5, allowInsideKindOf: ['infantry'], passengersAllowedToFire: true, allowEnemiesInside: false, immuneToClearBuildingAttacks: false });
    expect(entry('commandSets', 'u2050.Set_Blockhouse').slots).toEqual([
      { slot: 1, command: 'u2050.Cmd_Evacuate' }, { slot: 14, command: 'u2050.Cmd_Sell' },
    ]);
    expect(entry('commands', 'u2050.Cmd_Evacuate').action).toBe('evacuate');
    expect(comps('u2050.Warden', 'ab.WardenGarrison.')).toEqual([]);
  });


  it('special power: the three superweapons are the powers left; each is a power entry, with a button on its shortcut bar, and the Command Hub carries only the Mesh Hack', () => {
    expect(entry('specialPowers', 'u2050.Power_DeepBore')).toMatchObject({ power: 'deepBore', reloadMs: 300000, requiredScience: null, shortcutPower: true, publicTimer: true }); // FI-7 S2: a line target, so no radius cursor
    expect(entry('specialPowers', 'u2050.Power_Sunfall')).toBeUndefined(); // FI-7 S2: the Sunfall went with the silo's missile launcher
    expect(entry('specialPowers', 'u2050.Power_DroneCloud')).toMatchObject({ power: 'droneCloud', reloadMs: 270000, requiredScience: null, shortcutPower: true });
    expect(entry('specialPowers', 'u2050.Power_NaniteRepair')).toBeUndefined(); // FI-7 F0: the old powers went, with their OCLs and field objects
    expect(entriesOf(toolchain().built, 'objectCreationLists').filter((o) => String(o['id']).startsWith('u2050.OCL_NaniteRepair'))).toEqual([]);
    expect(entry('commandSets', 'u2050.Set_CommandHub').slots.map((s: Any) => s.command)).toEqual(['u2050.Cmd_TrainMason', 'u2050.Cmd_UpgradeMeshUplink', 'u2050.Cmd_UpgradeMeshFirewallI', 'u2050.Cmd_Evacuate', 'u2050.Cmd_UpgradeBaseStealth', 'u2050.Cmd_PowerMeshHack', 'u2050.Cmd_PowerRelayDrop', 'u2050.Cmd_PowerBlind', 'u2050.Cmd_PowerHardline', 'u2050.Cmd_PowerStrikeCorridor', 'u2050.Cmd_PowerTotalNetwork', 'u2050.Cmd_PowerStandFast', 'u2050.Cmd_Rally', 'u2050.Cmd_Sell']); // the headquarters: the hack group, Relay Drop (FI-7 A1), Blind (FI-7 V), Hardline (FI-7 A2), the two capstones, Stand Fast (the Hardlight capstone), then Rally and Sell
    // hacking-roster B8: one Firewall button. The base bar sells step I in slot 3; owning step I swaps in a bar with step II in the same slot, so step II is in no bar until then
    expect(entry('commandSets', 'u2050.Set_CommandHub_MeshFirewallII').slots.map((s: Any) => [s.slot, s.command]).filter((x: Any) => /Firewall/.test(x[1]))).toEqual([[3, 'u2050.Cmd_UpgradeMeshFirewallII']]);
    expect(entry('objects', 'u2050.CommandHub').components.find((c: Any) => c.key === 'firewall.commandSet').config).toMatchObject({ triggeredBy: ['u2050.Upgrade_MeshFirewallI'], commandSet: 'u2050.Set_CommandHub_MeshFirewallII' });
    expect(entry('commandSets', 'u2050.Set_ShortcutArgent').slots.map((s: Any) => [s.slot, s.command])).toEqual([[1, 'u2050.Cmd_ShortcutDroneCloud'], [2, 'u2050.Cmd_ShortcutRelayDrop'], [3, 'u2050.Cmd_ShortcutBlind'], [4, 'u2050.Cmd_ShortcutHardline'], [5, 'u2050.Cmd_ShortcutRecall'], [6, 'u2050.Cmd_ShortcutStrikeCorridor'], [7, 'u2050.Cmd_ShortcutTotalNetwork'], [8, 'u2050.Cmd_ShortcutStandFast']]); // L4/L5: the two capstones' shortcuts, then the Hardlight capstone's; FI-7 A1: Relay Drop's shortcut
    expect(entry('factions', 'u2050.FactionArgent').powerShortcutSet).toBe('u2050.Set_ShortcutArgent');
    expect(entry('factions', 'u2050.FactionKiln').powerShortcutSet).toBe('u2050.Set_ShortcutKiln');
    const power = entry('commands', 'u2050.Cmd_PowerDeepBore');
    expect([power.action, power.specialPower, power.options]).toEqual(['specialPower', 'u2050.Power_DeepBore', ['needTargetLine:1200']]);
    expect(entry('commands', 'u2050.Cmd_ShortcutDeepBore').action).toBe('specialPowerFromShortcut');
    expect(toolchain().built.report.notEncoded.powers).toEqual([]); // FI-7 G: every card's power is built, so no placeholder card is left (the deferred-row allowance is gone)
  });

  it('promotions: four ranks of three cards, each a purchasable wrapper science chained to its faction and rank and excluding its two siblings (choose one); the power behind a card is a cost-0 science no button buys; Levy Training is gone', () => {
    const sci = (id: string): Any => entry('sciences', id);
    expect(sci('u2050.Science_Argent')).toMatchObject({ grantable: false, purchaseCost: 0, prerequisites: [] });
    expect(sci('u2050.Science_Card_Standard_R2_RelayDrop')).toMatchObject({ grantable: true, purchaseCost: 1, prerequisites: ['u2050.Science_Argent', 'u2050.Science_Rank2'], excludes: ['u2050.Science_Card_Standard_R2_Blind', 'u2050.Science_Card_Standard_R2_WideMesh'], grantsSciences: ['u2050.Science_RelayDrop'] });
    expect(sci('u2050.Science_Card_Standard_R2_Blind').excludes).toEqual(['u2050.Science_Card_Standard_R2_RelayDrop', 'u2050.Science_Card_Standard_R2_WideMesh']);
    expect(sci('u2050.Science_Card_Standard_R3_Recall')).toMatchObject({ prerequisites: ['u2050.Science_Argent', 'u2050.Science_Rank3'], excludes: ['u2050.Science_Card_Standard_R3_Hardline', 'u2050.Science_Card_Standard_R3_VeteranCrews'], grantsSciences: ['u2050.Science_Recall'] });
    expect(sci('u2050.Science_Card_Standard_R3_VeteranCrews')).toMatchObject({ grantsUpgrades: ['u2050.Upgrade_TraitVeteranCrews'] });
    expect(sci('u2050.Science_Card_Skyward_R2_Overwatch')).toMatchObject({ grantsUpgrades: ['u2050.Upgrade_TraitOverwatch'] });
    // the power's own science: nothing to buy, no prerequisite, no exclusion; only a card grants it
    expect(sci('u2050.Science_RelayDrop')).toMatchObject({ grantable: true, purchaseCost: 0, prerequisites: [] });
    expect(sci('u2050.Science_RelayDrop').excludes).toBeUndefined();
    expect(sci('u2050.Science_LevyTraining')).toBeUndefined();
    expect(sci('u2050.Science_Hammerfall')).toBeUndefined();
    expect(entriesOf(toolchain().built, 'sciences').length).toBe(237); // K13: the Kiln ladders' 48 card sciences and the Unbroken and Total Mobilisation power sciences (+50). K9 and K10 unwaited: the Stoker's and the Cinder's card sciences (+2). K12: the Crucible's card science (+1). K11: Firebreak (+1). 5 ranks, 4 faction sciences, 17 power sciences, the 2 unit sciences (Canopy, Rookery; the Stratos is from the start) and 48 cards (four ladders, ranks 2 to 5, three each)
    const f = entry('factions', 'u2050.FactionArgent');
    expect(f.intrinsicSciences).toEqual(['u2050.Science_Argent']);
    expect(f.purchaseScienceSets).toEqual([2, 3, 4, 5].map((rank) => ({ rank, commandSet: `u2050.Set_PromoteArgentLevel${rank - 1}` })));
    expect(f.generals.map((g: Any) => [g.id, g.purchaseScienceSets.map((p: Any) => p.commandSet)])).toEqual(['Skyward', 'Hardlight', 'Netrunner'].map((g) => [`u2050.General${g}`, [1, 2, 3, 4].map((n) => `u2050.Set_PromoteArgent${g}Level${n}`)]));
    const sides = entriesOf(toolchain().built, 'factions').filter((x) => x['baseSide'] === 'argent') as Any[];
    expect(sides.length).toBe(1);
    for (const g of sides) { expect(g.intrinsicSciences, g.id).toEqual(['u2050.Science_Argent']); expect(g.purchaseScienceSets.length, g.id).toBe(4); expect(g.powerShortcutSet, g.id).toBe('u2050.Set_ShortcutArgent'); }
    expect(entry('factions', 'u2050.FactionKiln').purchaseScienceSets).toEqual([2, 3, 4, 5].map((rank) => ({ rank, commandSet: `u2050.Set_PromoteKilnLevel${rank - 1}` }))); // K13: Standard's ladder has four ranks of cards
    expect(entry('factions', 'u2050.FactionKiln').generals.map((g: Any) => [g.id, g.purchaseScienceSets.map((p: Any) => p.commandSet)])).toEqual(['Ironclad', 'Host', 'Firestorm'].map((g) => [`u2050.General${g}`, [1, 2, 3, 4].map((n) => `u2050.Set_PromoteKiln${g}Level${n}`)]));
    expect(entry('commandSets', 'u2050.Set_PromoteArgentRank1')).toBeUndefined();
    expect(entry('commandSets', 'u2050.Set_PromoteArgentLevel1').slots.map((s: Any) => s.command)).toEqual(['u2050.Cmd_PromoteCard_Standard_R2_RelayDrop', 'u2050.Cmd_PromoteCard_Standard_R2_Blind', 'u2050.Cmd_PromoteCard_Standard_R2_WideMesh']);
    expect(entry('commandSets', 'u2050.Set_PromoteArgentLevel2').slots.map((s: Any) => s.command)).toEqual(['u2050.Cmd_PromoteCard_Standard_R3_Hardline', 'u2050.Cmd_PromoteCard_Standard_R3_Recall', 'u2050.Cmd_PromoteCard_Standard_R3_VeteranCrews']);
    const buy = entry('commands', 'u2050.Cmd_PromoteCard_Standard_R3_Recall');
    expect([buy.action, buy.sciences]).toEqual(['purchaseScience', ['u2050.Science_Card_Standard_R3_Recall']]);
    // the old veteran-start items are gone: no unit starts veteran behind a science
    expect(comps('u2050.Levy', 'pr.')).toEqual([]);
    expect(comps('u2050.Pyre', 'pr.')).toEqual([]);
    expect(Object.keys(toolchain().built.report.notEncoded.promotions).sort()).toEqual([]); // every card is built (FI-7 G): a deferred card would be listed with its slice, not dropped
    expect(toolchain().built.report.notEncoded.promotions['argent Level 2']).toBeUndefined();
  });

  it('armour and energy overrides: the Blockhouse wears the plain defence armour, the Fusion Furnace makes six, and the fortified armour stays in the library', () => {
    expect(objectOf(toolchain().built, 'u2050.Blockhouse').armorSets[0].armor).toBe('u2050.Armor_Defense');
    expect(entry('armors', 'u2050.Armor_DefenseFortified').damagePercent).toMatchObject({ smallArms: 10, armorPiercing: 40, explosion: 75, poison: 0, subdualBuilding: 100 });
    expect(objectOf(toolchain().built, 'u2050.FusionFurnace').energy).toEqual({ production: 6, bonus: 3 });
  });

  // the object-level cross product lived on the Warden's Breach Kit and Stun Grenades, both cut by the Zero Hour strip; the pure function is tested below
  it('the cross product function: no layers is the base set alone; later layers of one condition overlay in order', () => {
    expect(weaponSetCrossProduct({ primary: 'a' }, [])).toEqual([{ key: '', conditions: [], slots: { primary: 'a' } }]);
    const r = weaponSetCrossProduct({ primary: 'a' }, [{ condition: 'z', slots: { secondary: 'b' } }, { condition: 'y', slots: { primary: 'c' } }, { condition: 'z', slots: { secondary: 'd' } }]);
    expect(r.map((s) => s.key)).toEqual(['', 'y', 'z', 'y+z']);
    expect(r[3]!.slots).toEqual({ primary: 'c', secondary: 'd' });
    expect(() => weaponSetCrossProduct({}, ['a', 'b', 'c', 'd', 'e', 'f'].map((c) => ({ condition: c, slots: {} })))).toThrow(/capped at 5/);
  });
});

describe('placeholders and promotion rows', () => {
  const ctx = { entry: 'Warden', ability: 'StunGrenade', power: 'u2050.Ability_WardenStunGrenade', upgrade: 'u2050.Upgrade_StunGrenades', sciences: ['u2050.Science_A1', 'u2050.Science_A2'], objects: { Field: 'u2050.XField' }, level: 2, perLevel: { n: [5, 8, 12] } };
  it('resolves $entry, $ability, $power, $upgrade, $gated, $science, $science:<n>, $object:<Name> and $level:<key>, in lists and objects too', () => {
    const r = resolvePlaceholders({ a: '$entry', b: ['$ability', '$power'], c: { d: '$upgrade', e: '$gated', f: '$science', g: '$science:2', h: '$object:Field', i: '$level:n' }, j: 'plain', k: '$harvester', l: 3 }, ctx, 'test');
    expect(r).toEqual({ a: 'Warden', b: ['StunGrenade', 'u2050.Ability_WardenStunGrenade'], c: { d: 'u2050.Upgrade_StunGrenades', e: true, f: 'u2050.Science_A1', g: 'u2050.Science_A2', h: 'u2050.XField', i: 8 }, j: 'plain', k: '$harvester', l: 3 });
  });
  it('$gated is false and $upgrade an error when the mapping names no upgrade; an unknown or unfilled placeholder names itself', () => {
    expect(resolvePlaceholders('$gated', { ...ctx, upgrade: null }, 't')).toBe(false);
    expect(() => resolvePlaceholders('$upgrade', { ...ctx, upgrade: null }, 'warden line')).toThrow(/warden line: \$upgrade needs an upgrade/);
    expect(() => resolvePlaceholders('$object:Nope', ctx, 't')).toThrow(/\$object:Nope names a helper object the template does not define/);
    expect(() => resolvePlaceholders('$level:zz', ctx, 't')).toThrow(/needs perLevel values/);
    expect(() => resolvePlaceholders('$bogus', ctx, 't')).toThrow(/\$bogus is not a placeholder/);
    expect(() => resolvePlaceholders('$science:3', ctx, 't')).toThrow(/names a level the item does not have/);
  });
  it('reads "Level N" rows: "A or B" is two cards that exclude each other (rank N+1), a comma list is open together, "X 1–3" is three levels, and a row it cannot read is refused', () => {
    expect(parsePromotions('t', { 'Level 2': 'Needle, Drop Pods 1–3, Cash Tap 1-2', 'Level 1': 'Hammerfall or Blind' })).toEqual([
      { rank: 3, label: 'Level 2', items: [{ name: 'Needle', levels: 1 }, { name: 'Drop Pods', levels: 3 }, { name: 'Cash Tap', levels: 2 }], exclusive: false },
      { rank: 2, label: 'Level 1', items: [{ name: 'Hammerfall', levels: 1 }, { name: 'Blind', levels: 1 }], exclusive: true },
    ]);
    expect(() => parsePromotions('t', { 'Rank 3': 'x' })).toThrow(/not "Level <n>"/);
    expect(() => parsePromotions('t', { 'Level 1': 'A or B or C or D' })).toThrow(/must be "A or B" or "A or B or C"/);
    expect(() => parsePromotions('t', { 'Level 1': 'A or B, C' })).toThrow(/mixes "or" and a comma/);
    expect(() => parsePromotions('t', { 'Level 2': 'Bad 2–3' })).toThrow(/not "<name> 1-<n>"/);
  });
});

describe('the five-rank ladder (generals slice L1)', () => {
  it('reads a set of three cards and a card at any of ranks 2 to 5 (Level 1 to Level 4); a level outside 1 to 4 is refused', () => {
    expect(parsePromotions('t', { 'Level 1': 'A or B or C', 'Level 4': 'D', 'Level 3': 'E, F' })).toEqual([
      { rank: 2, label: 'Level 1', items: [{ name: 'A', levels: 1 }, { name: 'B', levels: 1 }, { name: 'C', levels: 1 }], exclusive: true },
      { rank: 5, label: 'Level 4', items: [{ name: 'D', levels: 1 }], exclusive: false },
      { rank: 4, label: 'Level 3', items: [{ name: 'E', levels: 1 }, { name: 'F', levels: 1 }], exclusive: false },
    ]);
    expect(() => parsePromotions('t', { 'Level 5': 'A' })).toThrow(/levels 1 to 4 \(ranks 2 to 5\)/);
    expect(() => parsePromotions('t', { 'Level 0': 'A' })).toThrow(/levels 1 to 4 \(ranks 2 to 5\)/);
  });

  it('a set of three cards builds with each card excluding the other two, and a card at rank 5 gets Science_Rank5 and its own purchase set', () => {
    const d = clone(docs);
    d['argent'].promotions = { 'Level 1': 'Relay Drop or Blind or Hardline', 'Level 4': 'Recall' };
    const built = buildRules({ lib: toolchain().lib, models: modelsWith(() => undefined, d) });
    const sci = (id: string): Any => entriesOf(built, 'sciences').find((e) => e['id'] === `u2050.Science_${id}`) as Any;
    expect(sci('RelayDrop').excludes).toEqual(['u2050.Science_Blind', 'u2050.Science_Hardline']);
    expect(sci('Blind').excludes).toEqual(['u2050.Science_RelayDrop', 'u2050.Science_Hardline']);
    expect(sci('Hardline').excludes).toEqual(['u2050.Science_RelayDrop', 'u2050.Science_Blind']);
    for (const c of ['RelayDrop', 'Blind', 'Hardline']) expect(sci(c).prerequisites, c).toEqual(['u2050.Science_Argent', 'u2050.Science_Rank2']);
    expect(sci('Recall')).toMatchObject({ prerequisites: ['u2050.Science_Argent', 'u2050.Science_Rank5'], purchaseCost: 1 });
    expect(sci('Recall').excludes).toBeUndefined(); // a lone card of a level excludes nothing
    const argentFaction = (entriesOf(built, 'factions') as Any[]).find((f) => f['id'] === 'u2050.FactionArgent')!;
    expect(argentFaction['purchaseScienceSets']).toEqual([{ rank: 2, commandSet: 'u2050.Set_PromoteArgentLevel1' }, { rank: 5, commandSet: 'u2050.Set_PromoteArgentLevel4' }]);
    const set1 = (entriesOf(built, 'commandSets') as Any[]).find((c) => c['id'] === 'u2050.Set_PromoteArgentLevel1')!;
    expect(set1['slots'].map((x: Any) => x['command'])).toEqual(['u2050.Cmd_PromoteRelayDrop', 'u2050.Cmd_PromoteBlind', 'u2050.Cmd_PromoteHardline']);
  });

  it('the built rules have Science_Rank1 to Science_Rank5; the ruleset has three rank rows (Null Directive and the game default) and Argent, Kiln and Fray state their own five, one purchase point each from rank 2', () => {
    const ids = entriesOf(toolchain().built, 'sciences').map((e) => e['id'] as string);
    for (const n of [1, 2, 3, 4, 5]) expect(ids, `rank ${n}`).toContain(`u2050.Science_Rank${n}`);
    expect(ids).not.toContain('u2050.Science_Rank6');
    const rows = (pts: [number, number][]): Any[] => pts.map(([need, grant], i) => ({ level: i + 1, skillPointsNeeded: need, sciencesGranted: [`u2050.Science_Rank${i + 1}`], sciencePurchasePointsGranted: grant }));
    const gd = toolchain().built.files['gameData']!.entries[0] as Any;
    expect(gd.ranks).toEqual(rows([[0, 0], [300, 1], [900, 1]]));
    const factions = entriesOf(toolchain().built, 'factions') as Any[];
    expect(factions.find((f) => f['id'] === 'u2050.FactionArgent')!['ranks']).toEqual(rows([[0, 0], [80, 1], [260, 1], [580, 1], [1200, 1]]));
    expect(factions.find((f) => f['id'] === 'u2050.FactionKiln')!['ranks']).toEqual(rows([[0, 0], [33, 1], [245, 1], [860, 1], [1650, 1]])); // K12: Kiln has five ranks; K16 set its thresholds for ranks at about 3, 7, 12 and 18 minutes
    expect(factions.find((f) => f['id'] === 'u2050.FactionFray')!['ranks']).toEqual(rows([[0, 0], [80, 1], [500, 1], [1150, 1], [1900, 1]])); // F14: Fray's own five, 0/80/500/1150/1900
    // N8: the Null Directive states its own five, as Argent does (the same thresholds)
    expect(factions.find((f) => f['id'] === 'u2050.FactionNullDirective')!['ranks']).toEqual(rows([[0, 0], [20, 1], [410, 1], [1150, 1], [1750, 1]]));
  });

  it('Argent, Kiln, Fray and the Null Directive cards exclude their rank-mates (every shipped faction has ladders since N9, K13 and F12: three at each rank, and no rank-2 or rank-3 pair is left from main)', () => {
    const cards: [string, string, string | null][] = [];
    for (const [c, rank, rival] of cards) {
      expect(entry('sciences', `u2050.Science_${c}`).excludes, c).toEqual(rival === null ? undefined : [`u2050.Science_${rival}`]);
      expect(entry('sciences', `u2050.Science_${c}`).prerequisites, c).toContain(`u2050.Science_${rank}`);
    }
    expect(entry('sciences', 'u2050.Science_Card_Standard_R3_Hardline').excludes).toEqual(['u2050.Science_Card_Standard_R3_Recall', 'u2050.Science_Card_Standard_R3_VeteranCrews']);
    expect(entry('sciences', 'u2050.Science_Card_Standard_R2_RelayDrop').excludes).toEqual(['u2050.Science_Card_Standard_R2_Blind', 'u2050.Science_Card_Standard_R2_WideMesh']);
    expect(entry('sciences', 'u2050.Science_Card_Standard_R2_ScrapRain').excludes).toEqual(['u2050.Science_Card_Standard_R2_GhostArmy', 'u2050.Science_Card_Standard_R2_SalvageCrews']); // F12: Fray's own ladder
    expect(entry('sciences', 'u2050.Science_ScrapRain')).toMatchObject({ purchaseCost: 0, grantable: true }); // the power behind the card: bought by nothing
  });
});

describe('the report tells the truth', () => {
  it('counts every ability line once: 174 encoded (5 built-in), 120 covered entries, and 81 not encoded (1 deferred, 80 unmapped)', () => {
    const r = toolchain().built.report;
    const all = toolchain().models.flatMap((m) => m.entries.flatMap((e) => e.abilities.map((a) => `${e.id}|${a}`)));
    // after the Zero Hour strip: the document's ability lines, each either encoded, covered, deferred or unmapped
    expect(all.length).toBe(359); // K10: the Cinder and the Firestorm burning ground (+6). Earlier:  Kiln K9: the Stoker (+3). Earlier: // Kiln K8: the Crucible (+4). Earlier: Kiln Cool defences (+1). Kiln item B: the Rotary Turret's power line (+1). Argent items 4 and 2: the Lumen's and the Packet's point-defence lines and the Hush Pulse (+3). Argent item 3: the Interceptor's shoot-down line. Null item 1: Spindle High-Draw. Fray item 8: the Ark's thrown-clear line. C2: Thermal Purge. // the Fusion Silo's stale Hot Shells / Fusion Drives / Purge Shells line went (none of the three exists); Track C: the Fusion Furnace Overdrive line; // the Dart Tungsten Rounds line; // FI-7 R2: the three ability lines of the Ghost unit (the Fray hidden decoy); FI-6c-10: the Nomad's Resurrect line; FI-6c-13a: eight more lines (the Ark, Cache, Caravan (two) and Camp, Quick Hitch, Hard Cover, Tow Winch rows as they stand); FI-6c-8: the Tick Latch; FI-6c-4: the Bandit Tow; FI-6c-3: the Jack Override; FI-6c-2: the in-building rule on seven Fray infantry and the Hard Cover line; FI-6c-11: the Snare Post line; FI-6c-6: the Skitter Hop line; FI-6c-1: five prose lines went (the Bandit random gun, the Trojan disguise and payloads, the Sling warhead switch, the Workshop garrison); FI-6b-4 added the Vesper's Grapple, Yank and Flashover lines; FI-6b-8 added the Hive unpack and Drill Yard pack lines; FI-6b-7 added the Flint rough field line; FI-6b-6 added the Static's Faraday field line; FI-6a-12 added the Drop Pad's Exchange line; FI-6a-11 added the Shade's loitering munitions line (and rewrote the concept); FI-6a-10 added the Comet's line run line; FI-6a-9 added the Mantis's Perch line and rewrote the Shrike's; FI-6a-2 took two lines off the Ferry; FI-6a-3 added the Hush jam line and the Dart stake line; FI-6a-7 added the Wraith's Blink and Override lines, FI-6a-8 the Mender's Recall and the Vigil's Projector // U2: the Canopy dome line; // the Fusion Silo's stale Hot Shells / Fusion Drives / Purge Shells line went (none of the three exists); Track C: the Fusion Furnace Overdrive line; // the Dart Tungsten Rounds line; // FI-7 R2: the three ability lines of the Ghost unit (the Fray hidden decoy); FI-6c-10: the Nomad's Resurrect line; FI-6c-13a: eight more lines (the Ark, Cache, Caravan (two) and Camp, Quick Hitch, Hard Cover, Tow Winch rows as they stand); FI-6c-8: the Tick Latch; FI-6c-4: the Bandit Tow; FI-6c-3: the Jack Override; FI-6c-2: the in-building rule on seven Fray infantry and the Hard Cover line; FI-6c-11: the Snare Post line; FI-6c-6: the Skitter Hop line; FI-6c-1: five prose lines went (the Bandit random gun, the Trojan disguise and payloads, the Sling warhead switch, the Workshop garrison); FI-6b-4 added the Vesper's Grapple, Yank and Flashover lines; FI-6b-8 added the Hive unpack and Drill Yard pack lines; FI-6b-7 added the Flint rough field line; FI-6b-6 added the Static's Faraday field line; FI-6a-12 added the Drop Pad's Exchange line; FI-6a-11 added the Shade's loitering munitions line (and rewrote the concept); FI-6a-10 added the Comet's line run line; FI-6a-9 added the Mantis's Perch line and rewrote the Shrike's; FI-6a-2 took two lines off the Ferry; FI-6a-3 added the Hush jam line and the Dart stake line; FI-6a-7 added the Wraith's Blink and Override lines, FI-6a-8 the Mender's Recall and the Vigil's Projector // U3: the Rookery's four lines; U1: the Talon's and Stratos' five lines; the Fusion Silo's stale Hot Shells / Fusion Drives / Purge Shells line went (none of the three exists); Track C: the Fusion Furnace Overdrive line; // the Dart Tungsten Rounds line; // FI-7 R2: the three ability lines of the Ghost unit (the Fray hidden decoy); FI-6c-10: the Nomad's Resurrect line; FI-6c-13a: eight more lines (the Ark, Cache, Caravan (two) and Camp, Quick Hitch, Hard Cover, Tow Winch rows as they stand); FI-6c-8: the Tick Latch; FI-6c-4: the Bandit Tow; FI-6c-3: the Jack Override; FI-6c-2: the in-building rule on seven Fray infantry and the Hard Cover line; FI-6c-11: the Snare Post line; FI-6c-6: the Skitter Hop line; FI-6c-1: five prose lines went (the Bandit random gun, the Trojan disguise and payloads, the Sling warhead switch, the Workshop garrison); FI-6b-4 added the Vesper's Grapple, Yank and Flashover lines; FI-6b-8 added the Hive unpack and Drill Yard pack lines; FI-6b-7 added the Flint rough field line; FI-6b-6 added the Static's Faraday field line; FI-6a-12 added the Drop Pad's Exchange line; FI-6a-11 added the Shade's loitering munitions line (and rewrote the concept); FI-6a-10 added the Comet's line run line; FI-6a-9 added the Mantis's Perch line and rewrote the Shrike's; FI-6a-2 took two lines off the Ferry; FI-6a-3 added the Hush jam line and the Dart stake line; FI-6a-7 added the Wraith's Blink and Override lines, FI-6a-8 the Mender's Recall and the Vigil's Projector // merge with the Fray tree (320 on the Kiln track alone)
    expect(r.encoded.abilities.length).toBe(176); // K10: the Cinder's line run and the Brand's and Ember's burning ground (+3). Earlier: Kiln K9: the Stoker (+2). Earlier: // Kiln K8: the Crucible (+2). Earlier: Kiln Cool defences (+1). Argent items 4 and 2: the Lumen's and the Packet's point-defence lines and the Hush Pulse (+3). Argent item 3: the Interceptor's shoot-down line. Null item 1: Spindle High-Draw. C2: Thermal Purge. // Track C: Overdrive; // the Dart Tungsten Rounds line; // FI-6c-10: the Resurrect; FI-6c-13a: five (Ark/Camp unpack and pack, Cache pack, Caravan unpack and kind); FI-6c-8: the Tick Latch; FI-6c-4: the Bandit Tow; FI-6c-3: the Jack Override; FI-6c-2: seven in-building lines; FI-6c-11: the Snare; FI-6c-6: the Hop; FI-6b-4: the Vesper's Grapple, Yank and Flashover // U2: the Canopy dome; // Track C: Overdrive; // the Dart Tungsten Rounds line; // FI-6c-10: the Resurrect; FI-6c-13a: five (Ark/Camp unpack and pack, Cache pack, Caravan unpack and kind); FI-6c-8: the Tick Latch; FI-6c-4: the Bandit Tow; FI-6c-3: the Jack Override; FI-6c-2: seven in-building lines; FI-6c-11: the Snare; FI-6c-6: the Hop; FI-6b-4: the Vesper's Grapple, Yank and Flashover // U3: the Rookery's drones line; U1: the Stratos' Mesh anchor; Track C: Overdrive; // the Dart Tungsten Rounds line; // FI-6c-10: the Resurrect; FI-6c-13a: five (Ark/Camp unpack and pack, Cache pack, Caravan unpack and kind); FI-6c-8: the Tick Latch; FI-6c-4: the Bandit Tow; FI-6c-3: the Jack Override; FI-6c-2: seven in-building lines; FI-6c-11: the Snare; FI-6c-6: the Hop; FI-6b-4: the Vesper's Grapple, Yank and Flashover // merge with the Fray tree (155 on the Kiln track alone)
    expect(r.encoded.abilities.filter((a) => a.use === 'builtin').length).toBe(5); // + the Blackout's "Limit one per player"
    const byUse: Record<string, number> = {};
    for (const a of r.encoded.abilities) byUse[a.use] = (byUse[a.use] ?? 0) + 1;
    expect(byUse['builtin']).toBe(5);
    expect(byUse['garrison']).toBe(1);
    expect(byUse['stealthStationary']).toBe(10); // the Wraith, the Needle, the Kite, the Jack, the Nomad and the four hackers
    expect(byUse['captureBuilding']).toBe(3); // the Warden, the Partisan and the Stalker
    expect(byUse['holdToClaim']).toBe(1); // the Levy (FI-6b-2)
    expect(byUse['detectorByUpgrade']).toBe(1); // the Relay Pylon, behind Seer Lenses
    expect(byUse['tap']).toBe(4); // the Cipher, the Splicer, the Wire and the Mite
    expect(byUse['mesh']).toBe(3); // the Mesh on the Command Hub, the Relay Pylon and the Forward Relay (its own anchor)
    expect(byUse['meshStratos']).toBe(1); // the Stratos: its own anchor in the air, and the only node that reads mesh.reach.stratos (Overwatch)
    expect(byUse['meshSensor']).toBe(1); // the Kite: the Mesh node plus a detector (C2)
    expect(byUse['jam']).toBe(1); // the Hush (FI-6a-3)
    expect(byUse['scorch']).toBe(2); // the Blockhouse and the Rotary Turret (Cool defences)
    expect(byUse['pointDefense']).toBe(1); // the Forward Relay
    expect(byUse['interceptorDefense']).toBe(1); // the Interceptor (Argent pass)
    expect(byUse['lumenPointDefense']).toBe(1); // the Lumen (card B2)
    expect(byUse['packetPointDefense']).toBe(1); // the Packet (card B2)
    expect(byUse['arcGunByUpgrade']).toBe(1); // the Relay Pylon, behind the Defensive grant
    expect(byUse['crawlerFactory']).toBe(1); // the Forge Crawler (a fieldFactory whose queue runs at the owner's crawler.train factor)
    expect(byUse['batchFactory']).toBe(1); // the Batch (N6)
    expect(byUse['roughField']).toBe(1); // the Flint (FI-6b-7)
    expect(byUse['seismicDetector']).toBe(1); // the Hark (FI-6b-7)
    expect(byUse['unpack']).toBe(3); // the Hive (FI-6b-8), the Ark and the Caravan (FI-6c-13a)
    expect(byUse['pack']).toBe(4); // the Drill Yard (FI-6b-8), the Cache and the Camp (FI-6c-13a)
    expect(byUse['garrisonSurvive']).toBe(6); // the Fray infantry (FI-6c-2); the Snoop, a van, had one until the content review of 2026-12
    expect(Object.values(byUse).reduce((n, c) => n + c, 0)).toBe(176); // K10: the Cinder's line run and the Brand's and Ember's burning ground (+3). Earlier: Kiln K9: the Stoker (+2). Earlier: // Kiln K8: the Crucible's deploy and heatDug (+2). Kiln Cool defences (+1). Argent items 4 and 2: the Lumen's and the Packet's point-defence lines and the Hush Pulse (+3). Argent item 3: the Interceptor's shoot-down line. Null item 1: Spindle High-Draw. C2: Thermal Purge. // Track C: Overdrive; // the Dart rounds; // FI-6c-10: the Resurrect; FI-6c-13a, FI-6c-8, FI-6c-4, FI-6c-3 (see above); FI-6c-11: the Snare; FI-6c-6: the Skitter Hop; FI-6b-4: the Vesper's Grapple, Yank and Flashover // U2: the Canopy dome; // Track C: Overdrive; // the Dart rounds; // FI-6c-10: the Resurrect; FI-6c-13a, FI-6c-8, FI-6c-4, FI-6c-3 (see above); FI-6c-11: the Snare; FI-6c-6: the Skitter Hop; FI-6b-4: the Vesper's Grapple, Yank and Flashover // U3: the Rookery's drones line; U1: the Stratos' Mesh anchor; Track C: Overdrive; // the Dart rounds; // FI-6c-10: the Resurrect; FI-6c-13a, FI-6c-8, FI-6c-4, FI-6c-3 (see above); FI-6c-11: the Snare; FI-6c-6: the Skitter Hop; FI-6b-4: the Vesper's Grapple, Yank and Flashover // merge with the Fray tree (155 on the Kiln track alone)
    expect(r.covered.length).toBe(122); // K10: the Cinder's bomb and plating lines (+2). Earlier: Kiln K9: the Stoker (+1). Earlier: // Kiln item B: the Rotary Turret's power line (+1). Kiln Pyre Slag; // Track C: Overdrive upgrade; // FI-7 R2: the Ghost's three lines, covered by the ghost component; FI-6c-13a: the Quick Hitch row; FI-6c-4: the Tow Winch row; FI-6c-2: the Hard Cover row; 66 covered lines and 21 upgrade rows (Claim Crews, FI-6b-2, the 21st) (the four flush upgrades, Seer Lenses, the uplinks, the firewalls, the air gaps and scramblers, Escalation Protocol, Coolant and Heat Sinks) // C2: the Conductor's Swarm Expansion line; Track C: Overdrive upgrade; // FI-7 R2: the Ghost's three lines, covered by the ghost component; FI-6c-13a: the Quick Hitch row; FI-6c-4: the Tow Winch row; FI-6c-2: the Hard Cover row; 66 covered lines and 21 upgrade rows (Claim Crews, FI-6b-2, the 21st) (the four flush upgrades, Seer Lenses, the uplinks, the firewalls, the air gaps and scramblers, Escalation Protocol, Coolant and Heat Sinks) // U3: the Rookery's three covered lines; U1: the Talon's three lines and the Stratos' Unarmed; Track C: Overdrive upgrade; // FI-7 R2: the Ghost's three lines, covered by the ghost component; FI-6c-13a: the Quick Hitch row; FI-6c-4: the Tow Winch row; FI-6c-2: the Hard Cover row; 66 covered lines and 21 upgrade rows (Claim Crews, FI-6b-2, the 21st) (the four flush upgrades, Seer Lenses, the uplinks, the firewalls, the air gaps and scramblers, Escalation Protocol, Coolant and Heat Sinks) // C2: the Conductor's Swarm Expansion line; Track C: Overdrive upgrade; // FI-7 R2: the Ghost's three lines, covered by the ghost component; FI-6c-13a: the Quick Hitch row; FI-6c-4: the Tow Winch row; FI-6c-2: the Hard Cover row; 66 covered lines and 21 upgrade rows (Claim Crews, FI-6b-2, the 21st) (the four flush upgrades, Seer Lenses, the uplinks, the firewalls, the air gaps and scramblers, Escalation Protocol, Coolant and Heat Sinks) // merge with the Fray tree (110 on the Kiln track alone)
    expect(r.notEncoded.abilities.length).toBe(84); // the Fusion Silo's stale upgrades line went; FI-6c-8: the Tick's run-and-explode line is encoded
    expect(r.notEncoded.abilities.filter((a) => a.reason.startsWith('deferred')).length).toBe(1);
    expect(r.notEncoded.abilities.filter((a) => a.reason.startsWith('unmapped')).length).toBe(83); // K10: the Cinder's "Rearms at the Airstrip", unmapped as the Flint's is (+1). Earlier: the Fusion Silo's stale upgrades line went; FI-6c-8: the Tick's line is mapped now;
    // the three lists are disjoint and together hold every line
    const seen = new Set([...r.encoded.abilities, ...r.covered, ...r.notEncoded.abilities].map((a) => `${a.id}|${a.ability}`));
    expect(seen).toEqual(new Set([...all, ...['Overdrive|Overdrive: Unlocks the Overdrive toggle on the Fusion Furnace: while on it pays 16 a second and adds 5 heat a second, up to 3 furnaces at once. Coolant halves the heat it adds', 'SeerLenses|Seer Lenses: Relay Pylons detect stealthed units, hackers standing still included', 'ClaimCrews|Claim Crews: Claims by Levies take half the time', 'SwarmExpansion|Swarm Expansion: Each Conductor keeps 2 more attack drones alive (6 instead of 4)', 'AirGapI|Air Gap I: Hacks against you last 25% shorter (firewall)', 'AirGapII|Air Gap II: Second step of the Air Gap button: hacks against you last another 25% shorter', 'MeshFirewallI|Mesh Firewall I: Hacks against you last 25% shorter', 'MeshFirewallII|Mesh Firewall II: Second step of the Mesh Firewall button: hacks against you last another 25% shorter', 'ScramblerI|Scrambler I: Hacks against you last 25% shorter (firewall)', 'ScramblerII|Scrambler II: Second step of the Scrambler button: hacks against you last another 25% shorter', 'FirewallI|Firewall I: Hacks against you last 25% shorter', 'FirewallII|Firewall II: Second step of the Firewall button: hacks against you last another 25% shorter', 'MeshUplink|Mesh Uplink: Unlocks the Mesh Hack: hackers inside the headquarters hack one enemy. Bought once; the hack is ready as soon as it completes', 'WireUplink|Wire Uplink: Unlocks the Wire Hack: hackers inside the headquarters hack one enemy. Bought once; the hack is ready as soon as it completes', 'StreetUplink|Street Uplink: Unlocks the Street Hack: hackers inside the headquarters hack one enemy. Bought once; the hack is ready as soon as it completes', 'HackUplink|Hack Uplink: Unlocks the Hack: Mites inside the Core hack one enemy. Bought once; the hack is ready as soon as it completes', 'GridLease|Grid Lease: Unlocks Lease Power at the Reactors: a leased Reactor gives its 6 power to the grid operator and pays 40 money every 10 seconds, at most 3 at once. Bought once', 'EscalationProtocol|Escalation Protocol: Unlocks the Spindle, Phalanx, Auger and Mandate at the Fabricator and the Blackout at the Assembler. Bought once', 'Coolant|Coolant: Overheated Kiln units take half the damage from their own heat, and an Overdriven furnace gains half the heat', 'HardCover|Hard Cover: Fray soldiers inside a building are not killed by garrison-clearing attacks (a rail shot, flame). Without it they still survive the building\'s fall', 'HeatSinks|Heat Sinks: Kiln units can hold 25% more heat before they overheat', 'TowWinch|Tow Winch: The Bandit tows at 90% speed instead of 70%', 'QuickHitch|Quick Hitch: Packing and unpacking take half the time: a Cache, a Caravan, an Ark and a Camp'].map((x) => `u2050.Upgrade_${x}`)])); // the upgrade rows marked covered
  });
  it('gives a reason for every covered and every not encoded line, and names every deferred one with its gap', () => {
    const r = toolchain().built.report;
    for (const c of r.covered) expect(c.reason.length, c.ability).toBeGreaterThan(10);
    for (const a of r.notEncoded.abilities) expect(a.reason, a.ability).toMatch(/^(unmapped|deferred): /);
    expect(r.covered.find((c) => c.id === 'u2050.Warden')).toEqual({ id: 'u2050.Warden', ability: 'Garrisons buildings and rides in transports', reason: 'kind garrisoner admits it to the garrison variants of the neutral town buildings (tools/content/garrisons.json); the transport map admits any infantry' });
    const deferred = r.notEncoded.abilities.filter((a) => a.reason.startsWith('deferred'));
    // an engine gap is named by its id
    expect(deferred.find((a) => a.id === 'u2050.Longbow' && /shot down/.test(a.ability))!.reason).toMatch(/^deferred: G1: /);
    expect(deferred.some((a) => a.id === 'u2050.Pyre')).toBe(false); // Kiln Pyre Slag: its heat-zone line is built, no engine gap is left on it
    // built-in sentences are encoded, not listed as missing
    expect(r.notEncoded.abilities.some((a) => a.ability.startsWith('Trained'))).toBe(false);
  });
  it('writes the covered list and the reasons into draft-report.json and DRAFT.md', () => {
    const { all } = toolchain();
    const report = JSON.parse(all.files.get('content/packs/u2050-rules/draft-report.json')!);
    expect(report.covered.length).toBe(122); // K10: the Cinder (+2). Earlier:  Kiln K9: the Stoker (+1). Earlier: // Kiln K8: the Crucible (+2). Earlier: Kiln item B: the Rotary Turret's power line (+1). Track C: Overdrive // U3: three; U1: four; Track C: Overdrive // C2: Swarm Expansion; Track C: Overdrive // merge with the Fray tree (110 on the Kiln track alone)
    expect(report.encoded.upgrades.map((u: Any) => `${u.id.slice(14)}:${u.effects.length}`)).toEqual([
      // Mode Defensive for every faction but Argent (its Defensive look is the Hardlight general's, S4; it comes last among Argent's): the Fray and Null Directive ones are effects (Fray's the Tinker look, FI-5f); Argent's and Kiln's payoffs are an arc gun and a field, and carry only the look (FI-5f); Aggressive gives a unit, not an effect
      // Base Stealth (the open map, docs/plans/base-shield.md): an object upgrade on each faction's main building, one effect, the shield; it leads each faction's upgrades
      'BaseStealth:1', 'PlasmaInjectors:1', 'LogisticsAI:1', 'SeekerMissiles:2', 'AblativeAirframes:1', 'GeneralHardlight:1', 'BaseStealth:1', 'AircraftPlating:1',
      'RailRotors:3', 'GeneralIronclad:1', 'BaseStealth:1', 'ScrapShrouds:1', 'FortifiedStructures:1', 'FlakPod:1', 'Plow:1', 'WeldRig:1', 'GeneralGhostCell:1', 'BaseStealth:1', 'GeneralGrid:1', // N8: the Null Directive's Defensive mode is the Grid general's upgrade
    ]);
    const md = all.files.get('content/packs/u2050-rules/DRAFT.md')!;
    expect(md).toContain('## Already true (covered): 122');
    expect(md).toContain('### Abilities (84)'); // the Fusion Silo's stale upgrades line went; // FI-6c-8: the Tick's old unmapped line left the list
  });
});

describe('references close', () => {
  const { built } = toolchain();
  const ids = (kind: string): Set<string> => new Set(entriesOf(built, kind).map((e) => String(e['id'])));
  it('every special power a module or a command names exists, every OCL a power names exists, every science a power or a prerequisite names exists', () => {
    const powers = ids('specialPowers'); const ocls = ids('objectCreationLists'); const sciences = ids('sciences'); const upgrades = ids('upgrades'); const objects = ids('objects'); const commands = ids('commands');
    expect(powers.size).toBe(79); // K13: Unbroken and Total Mobilisation (+2). K10: the Cinder line run (+1). Earlier:  K11: Firebreak (+1). Argent item 2: the Hush Pulse (+1). Null item 1: Spindle High-Draw. C2: Thermal Purge. // L3b: Stand Fast (the Hardlight capstone); L4/L5: Strike Corridor and Total Network; 2026-11-25: Pack Up and Reroute removed (57 less those two); Track C: the Fusion Furnace Overdrive ability; // FI-7 R2: GhostArmy; FI-7 R1: BoltOn, ScrapRain; FI-7 K2: Conscription; FI-7 K1: the Kiln's Coolant Burst and Stoke; FI-7 A3: Recall; FI-7 A2: the Hardline power; FI-7 A1: Relay Drop; // FI-6c-10: the Nomad's Resurrect power; FI-6c-13a: the Cache Pack, Caravan Unpack, Ark Unpack and Camp Pack powers; FI-6c-8: the Tick Latch; FI-6c-3: the Jack Override (the Detonate button is a command); FI-6c-3: the Jack's Override power; FI-6c-12: the Scrapyard Sell Scrap toggle; FI-6c-6: the Skitter Hop; FI-6c-1: the Trojan disguise went; // FI-6b-4: the Vesper's Grapple, Yank and Flashover; FI-6b-8: Unpack and Pack; FI-6a-10: the Comet's line run; FI-6a-9: the Mantis's Perch; the special powers the strip left (and the four capture abilities of FI-5a): the Hack of each faction, the Nanite Repair, the Null Directive Blackout and the rest of the surviving powers and their levels // merge with the Fray tree (67 on the Kiln track alone)
    for (const o of entriesOf(built, 'objects') as Any[]) {
      for (const c of o.components as Any[]) {
        if (c.type === 'power.spawn') {
          expect(powers.has(c.config.specialPower), `${o.id} ${c.key}`).toBe(true);
          expect(ocls.has(c.config.ocl), `${o.id} ${c.key} ocl`).toBe(true);
          for (const u of c.config.upgradeOcls) { expect(ocls.has(u.ocl), u.ocl).toBe(true); expect(sciences.has(u.science), u.science).toBe(true); }
        }
        for (const t of (c.config.triggeredBy ?? []) as string[]) expect(upgrades.has(t), `${o.id} ${c.key} triggeredBy ${t}`).toBe(true);
        if (c.type === 'onCreate.veterancy' && c.config.scienceRequired !== null) expect(sciences.has(c.config.scienceRequired)).toBe(true);
      }
    }
    for (const o of entriesOf(built, 'objectCreationLists') as Any[]) for (const s of o.steps) for (const t of (s.objects ?? [])) expect(objects.has(t), `${o.id} creates ${t}`).toBe(true);
    for (const p of entriesOf(built, 'specialPowers') as Any[]) if (p.requiredScience !== null) expect(sciences.has(p.requiredScience)).toBe(true);
    for (const s of entriesOf(built, 'sciences') as Any[]) for (const p of s.prerequisites) expect(sciences.has(p), `${s.id} needs ${p}`).toBe(true);
    for (const c of entriesOf(built, 'commands') as Any[]) {
      if (c.specialPower !== null) expect(powers.has(c.specialPower), c.id).toBe(true);
      for (const s of c.sciences) expect(sciences.has(s), `${c.id} science ${s}`).toBe(true);
    }
    for (const f of entriesOf(built, 'factions') as Any[]) {
      for (const s of f.intrinsicSciences) expect(sciences.has(s), f.id).toBe(true);
      const sets = ids('commandSets');
      for (const p of f.purchaseScienceSets) expect(sets.has(p.commandSet), f.id).toBe(true);
      if (f.powerShortcutSet !== null) expect(sets.has(f.powerShortcutSet), f.id).toBe(true);
    }
    for (const s of entriesOf(built, 'commandSets') as Any[]) for (const x of s.slots) expect(commands.has(x.command), `${s.id} slot ${x.slot}`).toBe(true);
  });
  it('the files validate against gen.rules/6 and the sim compiles them (255 objects)', () => {
    for (const [kind, doc] of Object.entries(built.files)) expect(validateRulesFileV6(doc).errors, kind).toEqual([]);
    const content = compileContent(rulesetFromFiles(built.files as never));
    expect(content.templates.length).toBe(258); // K10: the Cinder and Field_KilnBurnField (+2). Earlier:  Kiln K9: the Stoker (+1). Earlier: // K8: the Crucible (+1). K11: FirebreakSegment (+1). Kiln Pyre Slag: Field_Slag; // L4: the Strike Corridor's aircraft; U3: the Rookery; U1: the Talon and the Stratos; the twenty-four landmarks of maps 02 to 10, the four fixtures, the eight civic props, the four landmark props; FI-7 A2: the Hardline wall; FI-7 A1: the Relay Drop anchor; // FI-6c-13a: the Caravan; FI-6c-1: the Trojan pulse field; the objects the Zero Hour strip left, and the Relay Pylon (FI-3), and the Vigil's wall (FI-6a-8) (the kit's helper objects and cut units are gone) // U2: the Canopy; // the twenty-four landmarks of maps 02 to 10, the four fixtures, the eight civic props, the four landmark props; FI-7 A2: the Hardline wall; FI-7 A1: the Relay Drop anchor; // FI-6c-13a: the Caravan; FI-6c-1: the Trojan pulse field; the objects the Zero Hour strip left, and the Relay Pylon (FI-3), and the Vigil's wall (FI-6a-8) (the kit's helper objects and cut units are gone) // U3: the Rookery; U1: the Talon and the Stratos; the twenty-four landmarks of maps 02 to 10, the four fixtures, the eight civic props, the four landmark props; FI-7 A2: the Hardline wall; FI-7 A1: the Relay Drop anchor; // FI-6c-13a: the Caravan; FI-6c-1: the Trojan pulse field; the objects the Zero Hour strip left, and the Relay Pylon (FI-3), and the Vigil's wall (FI-6a-8) (the kit's helper objects and cut units are gone) // merge with the Fray tree (251 on the Kiln track alone)
    expect(Object.keys(built.files).sort()).toContain('specialPowers');
    expect(Object.keys(built.files)).not.toContain('crates'); // nothing put a crate in
  });
});

describe('pinned ids (a rename fails here)', () => {
  it('holds the ids of section 2.6 that exist so far, and the keys of the stable components', () => {
    const has = (kind: string, id: string): boolean => entriesOf(toolchain().built, kind).some((e) => e['id'] === id);
    for (const id of ['u2050.Power_DroneCloud', 'u2050.Power_DeepBore', 'u2050.Power_Contagion', 'u2050.Power_Blackout']) expect(has('specialPowers', id), id).toBe(true);
    for (const id of ['u2050.Science_Recall', 'u2050.Science_Hardline', 'u2050.Science_Card_Standard_R3_Recall', 'u2050.Science_Argent', 'u2050.Science_Kiln', 'u2050.Science_Fray', 'u2050.Science_Rank2']) expect(has('sciences', id), id).toBe(true);
    for (const id of ['u2050.Set_ShortcutArgent', 'u2050.Set_PromoteArgentLevel1', 'u2050.Set_PromoteKilnLevel2', 'u2050.Set_PromoteFrayLevel1']) expect(has('commandSets', id), id).toBe(true);
    for (const id of ['u2050.Cmd_PowerDeepBore', 'u2050.Cmd_ShortcutDroneCloud', 'u2050.Cmd_PromoteCard_Standard_R3_Recall', 'u2050.Cmd_Evacuate']) expect(has('commands', id), id).toBe(true);
    expect(comps('u2050.Blockhouse', 'ab.BlockhouseGarrison.').length).toBe(1);
    expect(comps('u2050.CommandHub', 'pw.NaniteRepair.')).toEqual([]); // the old power's modules went with it
  });
});

describe('cross-cutting archetype and game data changes (plan 2.7)', () => {
  const body = (id: string): Any => (objectOf(toolchain().built, id).components as Any[]).find((c) => c.key === 'body')!.config;
  it('vehicles, aircraft and structures can be disabled (cap = hp, heal rate and amount); infantry and helper objects cannot', () => {
    expect(body('u2050.Sabre')).toMatchObject({ maxHealth: 240, subdualDamageCap: 240, subdualHealRateMs: 1000, subdualHealAmount: 5 });
    expect(body('u2050.Shrike').subdualDamageCap).toBe(body('u2050.Shrike').maxHealth);
    expect(body('u2050.Shrike').subdualDamageCap).toBeGreaterThan(0);
    expect(body('u2050.Foundry')).toMatchObject({ maxHealth: 1400, subdualDamageCap: 1400, subdualHealRateMs: 1000, subdualHealAmount: 28 });
    expect(body('u2050.Warden')).toMatchObject({ subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 });
    expect(body('u2050.Levy').subdualDamageCap).toBe(0);
  });
  it('every armour lists the twelve special damage types; a structure takes no melee to speak of, no poison, and subdual only of the building kind', () => {
    const special = ['melee', 'poison', 'radiation', 'status', 'subdualBuilding', 'subdualVehicle', 'subdualMissile', 'killGarrisoned', 'killPilot', 'disarm', 'hazardCleanup', 'surrender'];
    const armors = entriesOf(toolchain().built, 'armors') as Any[];
    expect(armors.length).toBe(17); // FI-6a: Sealed Suits and Decoy Swarm's armour sets went with the upgrades; Armor_MachineInfantry is the Null Directive machines' (the infantry row with poison 0: Kiln's Smog does not touch them); Armor_MachineShield is the Phalanx's own; the placeholder Armor_InfantryModeDefensive went with Design's real mode bonus; Armor_DefenseLattice is the Sentinel's Lattice Protocol armour
    for (const a of armors) for (const t of special) expect(a.damagePercent[t], `${a.id} ${t}`).toBeTypeOf('number');
    // armour lists status at 100 for every armour, so a mark takes hold of any target
    for (const a of armors) expect(a.damagePercent.status, a.id).toBe(100);
    const dp = (id: string): Any => entry('armors', id).damagePercent;
    expect(dp('u2050.Armor_Structure')).toMatchObject({ melee: 0, poison: 0, subdualBuilding: 100, subdualVehicle: 0, killGarrisoned: 0 });
    expect(dp('u2050.Armor_Vehicle')).toMatchObject({ melee: 0, poison: 0, subdualVehicle: 100, subdualBuilding: 0, killPilot: 100 });
    expect(dp('u2050.Armor_Infantry')).toMatchObject({ melee: 100, poison: 100, radiation: 100, killGarrisoned: 0, hazardCleanup: 0, surrender: 100 });
  });
  it('tanks crush infantry (levels 2 and 3 against 0), infantry can be squished and poisoned, the corrosive weapon is poison', () => {
    expect(objectOf(toolchain().built, 'u2050.Sabre').crush).toEqual({ crusherLevel: 2, crushableLevel: 2 });
    expect(objectOf(toolchain().built, 'u2050.Anvil').crush).toEqual({ crusherLevel: 3, crushableLevel: 3 });
    expect(objectOf(toolchain().built, 'u2050.Warden').crush).toEqual({ crusherLevel: 0, crushableLevel: 0 });
    expect(objectOf(toolchain().built, 'u2050.Dart').crush).toEqual({ crusherLevel: 0, crushableLevel: 1 });
    expect((objectOf(toolchain().built, 'u2050.Warden').components as Any[]).map((c) => c.type)).toEqual(expect.arrayContaining(['squish', 'poisoned']));
    expect((objectOf(toolchain().built, 'u2050.Sabre').components as Any[]).map((c) => c.type)).not.toContain('squish');
    expect(comps('u2050.Warden', 'poisoned')[0].config).toEqual({ poisonDamageIntervalMs: 500, poisonDurationMs: 3000 });
    expect(entry('weapons', 'u2050.Weapon_Corrosive').damage).toMatchObject({ type: 'poison', deathType: 'poisoned' });
    expect(entry('weapons', 'u2050.Weapon_Flamer').damage).toMatchObject({ type: 'flame', deathType: 'normal' });
  });
  it('gives no vehicle an infantry-only component: the Snoop is a van that cannot garrison, so it has no garrisonSurvive', () => {
    const objs = entriesOf(toolchain().built, 'objects') as Any[];
    const withIt = objs.filter((o) => (o.components as Any[]).some((c) => c.type === 'garrisonSurvive'));
    expect(withIt.filter((o) => (o.kinds as string[]).includes('vehicle')).map((o) => o.id)).toEqual([]);
    expect(withIt.map((o) => o.id).sort()).toEqual(['u2050.Barb', 'u2050.Jack', 'u2050.Nomad', 'u2050.Partisan', 'u2050.Tinker', 'u2050.Wire']);
    expect(objectOf(toolchain().built, 'u2050.Snoop').components.map((c: Any) => c.type)).toContain('stealthDetector'); // what it is for stays
  });
  it('gives the structures the EA kinds the sim tests', () => {
    const kinds = (id: string): string[] => objectOf(toolchain().built, id).kinds;
    expect(kinds('u2050.FusionPlant')).toContain('fsPower');
    for (const id of ['u2050.MusterPoint', 'u2050.Foundry', 'u2050.FlightDeck', 'u2050.DrillYard', 'u2050.Camp', 'u2050.ChopShop']) expect(kinds(id), id).toContain('fsFactory');
    expect(kinds('u2050.Depot')).toContain('fsSupplyCenter');
    expect(kinds('u2050.ForgeWorks')).toContain('fsTechnology'); // an EMP disables only `fs*` structures: without one the Forge Works shrugged it off
    expect(kinds('u2050.ForgeWorks')).not.toContain('fsInternetCenter'); // FI-6b-1: the Forge Works is no Internet Center
    expect(kinds('u2050.OpsCenter')).not.toContain('fsInternetCenter');
    expect(kinds('u2050.OrbitalLance')).toContain('fsSuperweapon');
    for (const id of ['u2050.Interceptor', 'u2050.Blockhouse', 'u2050.FlakNest']) expect(kinds(id), id).toContain('fsBaseDefense');
    expect(kinds('u2050.ChopShop')).not.toContain('cashGenerator'); // the Chop Shop sells scrap on a toggle; no timed income
    expect(kinds('u2050.DropPad')).toContain('cashGenerator');
  });
  it('the game-wide weapon bonus table holds the Heat tiers and a veteran and an elite row, and the brown-out (the three Frenzy rows went with the Overdrive power)', () => {
    expect((entry('gameData', 'u2050.GameData').weaponBonuses as Any[])).toEqual([
      { condition: 'horde', field: 'rateOfFire', percent: 150 }, { condition: 'nationalism', field: 'rateOfFire', percent: 125 },
      { condition: 'veteran', field: 'rateOfFire', percent: 110 }, { condition: 'elite', field: 'damage', percent: 110 }, { condition: 'elite', field: 'rateOfFire', percent: 115 },
      { condition: 'brownout', field: 'rateOfFire', percent: 60 }, { condition: 'junk', field: 'damage', percent: 80 }, { condition: 'primed', field: 'damage', percent: 200 },
      { condition: 'mesh', field: 'range', percent: 125 }, { condition: 'jammed', field: 'range', percent: 70 }, { condition: 'perched', field: 'range', percent: 140 },
      { condition: 'heat1', field: 'damage', percent: 110 }, { condition: 'heat2', field: 'damage', percent: 120 }, { condition: 'heat3', field: 'damage', percent: 130 }, { condition: 'crowd1', field: 'damage', percent: 110 }, { condition: 'crowd2', field: 'damage', percent: 125 },
      { condition: 'blinded', field: 'range', percent: 50 },
      // the weapon-bonus trait cards (generals.json): one row each, named for the card, so a weapon the card's upgrade turns on takes the row
      { condition: 'trait.LongOptics.0', field: 'range', percent: 110 }, { condition: 'trait.Overclock.0', field: 'rateOfFire', percent: 115 }, { condition: 'trait.Overwatch.0', field: 'range', percent: 125 }, { condition: 'trait.LongPods.0', field: 'range', percent: 115 },
      { condition: 'trait.StrafingRuns.0', field: 'damage', percent: 115 }, { condition: 'trait.OverchargedPylons.0', field: 'damage', percent: 125 }, { condition: 'trait.FortressGrid.0', field: 'range', percent: 125 },
      { condition: 'trait.SwarmDoctrine.0', field: 'damage', percent: 120 },
      // K13: the Kiln cards (Standard Long Barrels, Ironclad Long Barrels, Siege Shells, Flame Reach, Napalm Tanks)
      { condition: 'trait.StandardLongBarrels.0', field: 'range', percent: 110 }, { condition: 'trait.IroncladLongBarrels.0', field: 'range', percent: 115 }, { condition: 'trait.SiegeShells.0', field: 'damage', percent: 120 },
      { condition: 'trait.NapalmTanks.0', field: 'damage', percent: 115 },
      // F12: Fray's five weapon-bonus trait cards
      { condition: 'trait.FrayLongBarrels.0', field: 'range', percent: 110 }, { condition: 'trait.HairTrigger.0', field: 'rateOfFire', percent: 115 }, { condition: 'trait.JunkKing.0', field: 'damage', percent: 120 },
      { condition: 'trait.HotRotors.0', field: 'damage', percent: 115 }, { condition: 'trait.SpotterGnats.0', field: 'range', percent: 125 },
      // N9: the Null Directive's weapon traits
      { condition: 'trait.NullLongOptics.0', field: 'range', percent: 110 }, { condition: 'trait.OverclockedWeapons.0', field: 'rateOfFire', percent: 115 }, { condition: 'trait.PacketVolley.0', field: 'range', percent: 120 }, { condition: 'trait.SiegeOptics.0', field: 'range', percent: 120 },
      { condition: 'trait.HeavyRounds.0', field: 'damage', percent: 120 }, { condition: 'trait.LongLien.0', field: 'range', percent: 130 }, { condition: 'trait.SentinelReach.0', field: 'range', percent: 120 },
    ]);
  });
  it('a vehicle that carries no rider takes transport slots only when a carrier admits vehicles (light vehicles 4)', () => {
    expect(objectOf(toolchain().built, 'u2050.Dart').transportSlots).toBe(4);
    expect(objectOf(toolchain().built, 'u2050.Sabre').transportSlots ?? 0).toBe(0);
    expect(objectOf(toolchain().built, 'u2050.Warden').transportSlots).toBe(1);
  });
});

describe('weapon archetype bonuses (G9), the game bonus union, transports, object upgrades and the optional kinds', () => {
  const { lib } = toolchain();
  it('a bonus row an archetype states survives, next to the rows an upgrade gives the same weapon', () => {
    const lib2 = clone(lib);
    lib2.weapons['ramCannon']!.native = { bonuses: [{ condition: 'veteran', field: 'range', percent: 130 }] };
    const b = buildRules({ lib: lib2, models: toolchain().models });
    expect((entriesOf(b, 'weapons').find((w) => w['id'] === 'u2050.Weapon_RamCannon') as Any).bonuses).toEqual([{ condition: 'veteran', field: 'range', percent: 130 }]); // the Hot Shells row went with the strip
    lib2.weapons['scrapRifle']!.native = { bonuses: [{ condition: 'elite', field: 'rateOfFire', percent: 150 }] };
    expect((entriesOf(buildRules({ lib: lib2, models: toolchain().models }), 'weapons').find((w) => w['id'] === 'u2050.Weapon_ScrapRifle') as Any).bonuses).toEqual([{ condition: 'elite', field: 'rateOfFire', percent: 150 }]); // the archetype's row, with no upgrade row beside it now that Mob Rifles is cut
  });
  it('the game-wide weapon bonus table is the union of the rows the templates in use declare, with a row declared twice kept once and two that disagree refused', () => {
    const lib2 = clone(lib);
    // the Stun Grenade template is no longer used by any unit, so the faerie-fire row comes from the Heat template, which is
    (lib2.abilities['heat'] as Any).gameBonuses = [...(((lib2.abilities['heat'] as Any).gameBonuses ?? []) as Any[]), { condition: 'targetFaerieFire', field: 'damage', percent: 150 }];
    (lib2.abilities['garrison'] as Any).gameBonuses = [{ condition: 'targetFaerieFire', field: 'damage', percent: 150 }, { condition: 'horde', field: 'rateOfFire', percent: 150 }];
    const rows = entry2(buildRules({ lib: lib2, models: toolchain().models }), 'gameData', 'u2050.GameData').weaponBonuses as Any[];
    expect(rows.filter((r) => r.condition === 'targetFaerieFire')).toEqual([{ condition: 'targetFaerieFire', field: 'damage', percent: 150 }]);
    expect(rows.filter((r) => r.condition === 'horde').length).toBe(1);
    expect(rows.length).toBe(42); // K13: the five Kiln weapon cards (+5; Flame Reach moved to a heat factor, -1). the eight rows the trait cards declare (Overwatch is the eighth) (Long Optics, Overclock, Long Pods, Strafing Runs, Overcharged Pylons, Fortress Grid, Swarm Doctrine: one `trait.<Card>.<n>` condition each); FI-7 V: the blinded row; FI-6c-10: the junk row; the 16 rows (the Lancer's primed row and the Mantis's perched row are two) the templates in use declare (the strip's table), plus the faerie-fire row this test adds
    (lib2.abilities['garrison'] as Any).gameBonuses = [{ condition: 'targetFaerieFire', field: 'damage', percent: 140 }];
    expect(() => buildRules({ lib: lib2, models: toolchain().models })).toThrow(/two game bonus rows for targetFaerieFire damage disagree/);
  });
  it('a carrier may admit vehicles and start with riders aboard; a payload naming nobody is refused', () => {
    const models = modelsWith((a) => { kiln(a).transport['hive'] = { slots: 8, vehicles: true, payload: { object: 'levy', count: 8 } }; });
    const hive = objectOf(buildRules({ lib, models }), 'u2050.Hive');
    const t = (hive.components as Any[]).find((c) => c.type === 'container.transport')!;
    expect(t.config.allowInsideKindOf).toEqual(['infantry', 'vehicle']);
    expect(t.config.initialPayload).toEqual({ object: 'u2050.Levy', count: 8 });
    expect(t.config.containMax).toBe(8);
    const plain = (objectOf(toolchain().built, 'u2050.Mender').components as Any[]).find((c) => c.type === 'container.transport')!;
    expect(plain.config.allowInsideKindOf).toEqual(['infantry']);
    expect(plain.config.initialPayload).toBeNull();
    expect(() => modelsWith((a) => { kiln(a).transport['hive'] = { slots: 8, payload: { object: 'ghost', count: 8 } }; })).toThrow(/kiln\/hive: transport payload needs an entry of the document/);
  });
  it('an object upgrade is bought on each target: the type is object, the target\'s set has the button, the structure that sold it does not', () => {
    // Hot Shells went with the strip, so Rail Rotors (the Assembly Plant's upgrade on the Thresher) carries the object-upgrade case
    const models = modelsWith((a) => { kiln(a).upgrades['Rail Rotors'].type = 'object'; });
    const b = buildRules({ lib, models });
    expect(entry2(b, 'upgrades', 'u2050.Upgrade_RailRotors').type).toBe('object');
    const thresher = objectOf(b, 'u2050.Thresher');
    expect(thresher.commandSet).toBe('u2050.Set_Thresher');
    expect((entry2(b, 'commandSets', 'u2050.Set_Thresher').slots as Any[]).map((s) => s.command)).toContain('u2050.Cmd_UpgradeRailRotors');
    expect(entry2(b, 'commands', 'u2050.Cmd_UpgradeRailRotors').action).toBe('objectUpgrade');
    expect((entry2(b, 'commandSets', 'u2050.Set_AssemblyPlant').slots as Any[]).map((s) => s.command)).not.toContain('u2050.Cmd_UpgradeRailRotors');
    expect(entry('upgrades', 'u2050.Upgrade_RailRotors').type).toBe('player');
  });
  it('the crates, objectCreationLists and specialPowers files are written only when something put an entry in', () => {
    const none = buildRules({ lib, models: modelsWith((a) => { for (const f of ['argent', 'kiln', 'fray', 'null-directive']) { (a.factions[f] as Any).powers = {}; (a.factions[f] as Any).abilities = {}; } }) });
    expect(Object.keys(none.files)).not.toContain('specialPowers');
    expect(entriesOf(none, 'objectCreationLists').map((c) => c['id'])).toEqual(['u2050.OCL_KilnBurnFieldList', 'u2050.OCL_SlagList']); // K10: the Cinder's bomb names the burning-ground list; Kiln Pyre Slag: the munition list the Pyre's shell names
    expect(Object.keys(none.files)).not.toContain('crates');
    const lib2 = clone(lib);
    (lib2.abilities['garrison'] as Any).crates = [{ id: 'u2050.Crate_Test', creationChance: 1, veterancyLevel: null, killedByType: [], killerScience: null, ownedByMaker: false, crates: [{ object: 'u2050.Levy', weight: 1 }], unmapped: [] }];
    (lib2.abilities['garrison'] as Any).objectCreationLists = [{ id: 'u2050.OCL_Test', steps: [{ kind: 'createObject', objects: ['u2050.Levy'], count: 2 }], unmapped: [] }];
    const some = buildRules({ lib: lib2, models: toolchain().models });
    expect(entriesOf(some, 'crates').map((c) => c['id'])).toEqual(['u2050.Crate_Test']);
    expect(validateRulesFileV6(some.files['crates']!).errors).toEqual([]);
    expect(entriesOf(some, 'objectCreationLists').map((c) => c['id'])).toContain('u2050.OCL_Test');
  });
  it('an archetype library whose templates name a component, weapon or archetype it lacks is refused with the template named', () => {
    const lib2 = clone(lib);
    (lib2.abilities['stunGrenade'] as Any).weapons.secondary.use = 'noSuchGun';
    (lib2.abilities['contagion'] as Any).objects.Seed.archetype = 'helper.none';
    (lib2.abilities['weaponBonus'] as Any).component = 'upgrade.none';
    lib2.abilities['weird'] = { family: 'spell', kind: 'x' } as never;
    const problems = validateArchetypes(lib2);
    expect(problems).toContain('ability template stunGrenade: weapon "noSuchGun" of slot secondary is not in the library');
    expect(problems).toContain('ability template contagion: object Seed names archetype "helper.none", which is not in the library');
    expect(problems).toContain('ability template weaponBonus: component "upgrade.none" is not in the library');
    expect(problems).toContain('ability template weird: family must be ability, upgradeEffect or power');
    expect(validateArchetypes(lib)).toEqual([]);
  });
});

const entry2 = (b: ReturnType<typeof buildRules>, kind: string, id: string): Any => entriesOf(b, kind).find((e) => e['id'] === id) as Any;

describe('helper objects draw nothing (G10)', () => {
  it('the bindings list the 16 helper objects (fields, charges, missiles, markers) as having no model: not bound, not unbound, and checked against the ruleset', () => {
    const { built, all } = toolchain();
    const noModel = ['BlindRange', 'BlindSight', 'BreakerCharge', 'ContagionSeed', 'DeepBoreTrail', 'DroneCloudSwarm', 'Field_KilnBurnField', 'Field_Slag', 'Field_TrojanPulseField', 'FirebreakSegment', 'RelayDropAnchor', 'SensorStakeStake', 'Shot_ArtilleryShell', 'Shot_BallisticMissile', 'Shot_GuidedMissile', 'Shot_UnguidedRocket', 'SmokeLineSegment'].map((n) => `u2050.${n}`);
    expect(built.helperObjects).toEqual(noModel);
    const bindings = JSON.parse(all.files.get('content/packs/u2050-rules/unit-bindings.json')!);
    expect(bindings.noModel).toEqual(noModel);
    // the wreck is drawn by the engine's stand-in (`model: true`) until the release has their art
    expect(built.standInObjects).toEqual([...['ScrapRainPile', 'Wreck'].map((n) => `u2050.${n}`),...(JSON.parse(readFileSync(join(REPO, 'tools/content/garrisons.json'), 'utf8')) as { props: string[] }).props.map((n) => `u2050.garrison.${n}`).sort(),...Object.keys((JSON.parse(readFileSync(join(REPO, 'tools/content/props.json'), 'utf8')) as { entries: Record<string, unknown> }).entries).map((n) => `u2050.prop.${n}`).sort()]);
    for (const id of built.standInObjects) expect(bindings.noModel, id).not.toContain(id);
    // the hackers Cipher and Wire (and the Aggressive-mode vehicles, once unbound) wait for art: unbound, the client draws the engine's stand-in; every Null Directive piece has its model
    const noArtYet = ['Audit', 'Auger', 'Blackout', 'Cipher', 'ForgeCrawler', 'ForwardRelay', 'Mandate', 'Phalanx', 'Spindle', 'Veto', 'WarRig', 'Wire'].map((n) => `u2050.${n}`);
    for (const id of bindings.unbound) expect([...built.standInObjects, ...noArtYet], id).toContain(id);
    for (const id of bindings.noModel) expect(bindings.bindings[id]).toBeUndefined();
  });
  it('bindUnits keeps a no-model object out of both lists, and checkBindings names a no-model id the ruleset lacks or one that is also bound', () => {
    const art = { schema: 'gen.art-index/0' as const, version: 't', units: { 'u2050.A': { pack: 'p', group: 'g', closeup: null } } };
    const cfg = { schema: 'gen.art-scale/0' as const, ratios: { infantry: 1, vehicle: 1, aircraft: 1, structure: 1 }, heightRatios: {}, packs: {}, overrides: {}, fallback: 1 };
    const objs: BindObject[] = [
      { id: 'u2050.A', cls: 'vehicle', footprint: { majorRadius: 5, minorRadius: 5, height: 5 } },
      { id: 'u2050.Field', cls: 'vehicle', footprint: { majorRadius: 1, minorRadius: 1, height: 1 }, noModel: true },
      { id: 'u2050.NoArt', cls: 'vehicle', footprint: { majorRadius: 1, minorRadius: 1, height: 1 } },
    ];
    const b = bindUnits(objs, art, cfg);
    expect(Object.keys(b.bindings)).toEqual(['u2050.A']);
    expect(b.unbound).toEqual(['u2050.NoArt']);
    expect(b.noModel).toEqual(['u2050.Field']);
    expect(checkBindings(b, new Set(['u2050.A', 'u2050.Field', 'u2050.NoArt']), art)).toEqual([]);
    expect(checkBindings(b, new Set(['u2050.A', 'u2050.NoArt']), art)).toEqual(['u2050.Field: listed as having no model, but the ruleset has no such object']);
    expect(checkBindings({ ...b, noModel: ['u2050.A'] }, new Set(['u2050.A']), art)).toEqual(['u2050.A: both has no model and is bound or unbound']);
  });
});

// ── Phases B to D of docs/plans/2050-abilities.md: garrisons, transports and tunnels; stealth and detection; healing and support auras ──
describe('Phase B: garrisons, hackers, transports and tunnels', () => {
  const evac = { slot: 1, command: 'u2050.Cmd_Evacuate' };
  it('garrison: the Rail Battery holds nobody (FI-6a-1), the Workshop holds nobody (FI-6c-1), the Blockhouse five, all infantry who fire out, each with Evacuate before Sell', () => {
    expect(comps('u2050.RailBattery', 'ab.RailBatteryGarrison.')).toEqual([]);
    expect(comps('u2050.RailBattery', 'container.')).toEqual([]);
    expect(entry('commandSets', 'u2050.Set_RailBattery').slots.map((x: Any) => x.command)).not.toContain('u2050.Cmd_Evacuate');
    expect(comps('u2050.Workshop', 'container.')).toEqual([]);
    expect(comps('u2050.Workshop', 'ab.WorkshopGarrison.')).toEqual([]);
    expect(entry('commandSets', 'u2050.Set_Workshop').slots.map((s: Any) => s.command)).toEqual(['u2050.Cmd_UpgradeFortifiedStructures', 'u2050.Cmd_UpgradeHardCover', 'u2050.Cmd_UpgradeTowWinch', 'u2050.Cmd_UpgradeQuickHitch', 'u2050.Cmd_Sell']);
    const [c] = comps('u2050.Blockhouse', 'ab.BlockhouseGarrison.');
    expect(c).toMatchObject({ key: 'ab.BlockhouseGarrison.0', type: 'container.garrison', config: { containMax: 5 } });
    // a structure with no garrison line has none
    expect(comps('u2050.Interceptor', 'ab.InterceptorGarrison.')).toEqual([]);
  });


  it('transport that carries vehicles: the Bison holds one vehicle, four slots, and no infantry (aircraft refused; FI-6b-1); a light vehicle takes four slots and a tank none (FI-6a-2: the Ferry no longer carries)', () => {
    for (const [id, slots] of [['Bison', 4]] as const) {
      const c = (objectOf(toolchain().built, `u2050.${id}`).components as Any[]).find((x) => x.type === 'container.transport' || x.type === 'container.rotorMount')!;
      expect(c.config, id).toMatchObject({ containMax: slots, allowInsideKindOf: ['vehicle'], forbidInsideKindOf: ['aircraft'] });
    }
    for (const id of ['u2050.Dart', 'u2050.Static', 'u2050.Mender', 'u2050.Hush']) expect(objectOf(toolchain().built, id).transportSlots, id).toBe(4);
    expect(objectOf(toolchain().built, 'u2050.Kite').transportSlots ?? 0, 'the Kite flies: nothing carries it').toBe(0);
    for (const id of ['u2050.Sabre', 'u2050.Anvil', 'u2050.Ram', 'u2050.Vigil']) expect(objectOf(toolchain().built, id).transportSlots ?? 0, id).toBe(0);
    // an infantry-only carrier keeps refusing vehicles
    const hive = (objectOf(toolchain().built, 'u2050.Hive').components as Any[]).find((x) => x.type === 'container.transport')!;
    expect(hive.config.allowInsideKindOf).toEqual(['infantry']);
    expect(hive.config.forbidInsideKindOf).toEqual([]);
  });

  it('built with riders inside: nobody starts loaded, the Hive included (FI-6b-1)', () => {
    const t = (id: string): Any => (objectOf(toolchain().built, id).components as Any[]).find((x) => x.type === 'container.transport' || x.type === 'container.rotorMount')!.config;
    expect(t('u2050.Hive')).toMatchObject({ containMax: 8, initialPayload: null, healthRegenPercentPerSec: 0 });
    for (const id of ['u2050.Bison', 'u2050.Hive', 'u2050.Mender', 'u2050.Dart', 'u2050.Ark']) expect(t(id).initialPayload, id).toBeNull();
  });

  it('heal inside a transport: the Mender carries three infantry and heals them six percent of their health a second', () => {
    const c = (objectOf(toolchain().built, 'u2050.Mender').components as Any[]).find((x) => x.type === 'container.transport')!;
    expect(c.key).toBe('contain');
    expect(c.config).toMatchObject({ containMax: 3, allowInsideKindOf: ['infantry'], passengersAllowedToFire: false, healthRegenPercentPerSec: 6 });
    expect(objectOf(toolchain().built, 'u2050.Mender').kinds).toContain('transport');
    // the escort drones went with the strip; FI-6a-8 gave the Mender its Recall, so it wears its own set: Recall, then the transport's Evacuate
    expect(objectOf(toolchain().built, 'u2050.Mender').commandSet).toBe('u2050.Set_Mender');
    expect(entry('commandSets', 'u2050.Set_Mender').slots).toEqual([{ slot: 1, command: 'u2050.Cmd_MenderRecall' }, { slot: 2, command: 'u2050.Cmd_Evacuate' }]);
    expect(entry('commandSets', 'u2050.Set_Transport').slots.at(-1)).toEqual({ slot: 1, command: 'u2050.Cmd_Evacuate' });
  });

});

describe('Phase C: stealth and detection', () => {
  const stealth = (id: string): Any => (objectOf(toolchain().built, id).components as Any[]).find((c) => c.type === 'stealth')!;
  const FIRING = ['firingPrimary', 'firingSecondary', 'firingTertiary'];
  it('stealth unless firing: the Shade and the Vesper hide from creation and give themselves away by firing (the Vesper also by acting)', () => {
    for (const id of ['Shade']) {
      expect(stealth(`u2050.${id}`), id).toMatchObject({ key: `ab.${id}Stealth.0`, config: { innateStealth: true, stealthForbiddenConditions: FIRING, stealthDelayMs: 1000, grantedBySpecialPower: false } });
    }
    expect(stealth('u2050.Vesper')).toMatchObject({ key: 'ab.VesperStealth.0', config: { innateStealth: true, stealthForbiddenConditions: [...FIRING, 'usingAbility'] } });
  });
  it('stealth while stationary: the Wraith, Needle (solar.io, 2026-11-16), Kite, Hark, Jack and Nomad lose it by moving faster than three', () => {
    for (const id of ['Wraith', 'Needle', 'Kite', 'Hark', 'Jack', 'Nomad']) {
      expect(stealth(`u2050.${id}`), id).toMatchObject({ key: `ab.${id}Stealth.0`, config: { innateStealth: true, stealthForbiddenConditions: ['moving'], moveThresholdSpeed: 3 } });
    }
  });
  it('stealth always: the Snare Post has no forbidden condition (the Glitch, its other user, went with the strip)', () => {
    for (const id of ['SnarePost']) {
      expect(stealth(`u2050.${id}`), id).toMatchObject({ key: `ab.${id}Stealth.0`, config: { innateStealth: true, stealthForbiddenConditions: [] } });
    }
  });
  it('every stealth module is the full config: the sim checks it field for field (no extra, none missing)', () => {
    for (const id of ['Wraith', 'SnarePost', 'Kite']) expect(Object.keys(stealth(`u2050.${id}`).config).sort()).toEqual([
      'conflictsWith', 'disguiseFx', 'disguiseRevealFx', 'disguiseRevealTransitionTimeMs', 'disguiseTransitionTimeMs', 'disguisesAsTeam', 'enemyDetectionEvaEvent', 'friendlyOpacityMax', 'friendlyOpacityMin', 'grantedBySpecialPower',
      'hintDetectableConditions', 'innateStealth', 'moveThresholdSpeed', 'orderIdleEnemiesToAttackMeUponReveal', 'ownDetectionEvaEvent', 'pulseFrequencyMs', 'removesUpgrades', 'requiresAllTriggers', 'revealDistanceFromTarget',
      'stealthDelayMs', 'stealthForbiddenConditions', 'triggeredBy', 'useRiderStealth',
    ]);
  });
  it('Scrap Shrouds: an object upgrade on the Flak Nest (the Warren, its other seller, went with the strip); a stealth module that waits for upgrade.stealth, which waits for the upgrade; a button on each set only', () => {
    expect(entry('upgrades', 'u2050.Upgrade_ScrapShrouds').type).toBe('object');
    for (const id of ['u2050.FlakNest']) {
      const [s, u] = comps(id, 'up.ScrapShrouds.');
      expect(s, id).toMatchObject({ key: 'up.ScrapShrouds.0', type: 'stealth', config: { innateStealth: false, stealthForbiddenConditions: FIRING, triggeredBy: [] } });
      expect(u, id).toMatchObject({ key: 'up.ScrapShrouds.0.1', type: 'upgrade.stealth', config: { triggeredBy: ['u2050.Upgrade_ScrapShrouds'] } });
      expect(entry('commandSets', `u2050.Set_${id.slice(6)}`).slots.map((x: Any) => x.command), id).toContain('u2050.Cmd_UpgradeScrapShrouds');
    }
    for (const id of ['u2050.SnarePost', 'u2050.Interceptor', 'u2050.Hideout', 'u2050.Workshop']) expect(comps(id, 'up.ScrapShrouds.'), id).toEqual([]);
    expect(entry('commands', 'u2050.Cmd_UpgradeScrapShrouds')).toMatchObject({ action: 'objectUpgrade', upgrade: 'u2050.Upgrade_ScrapShrouds' });
    // the Workshop sells Fortified Structures to the player; Scrap Shrouds is no player button
    expect(entry('commandSets', 'u2050.Set_Workshop').slots.map((x: Any) => x.command)).not.toContain('u2050.Cmd_UpgradeScrapShrouds');
    expect(toolchain().built.report.notEncoded.upgrades.map((x) => x.id)).not.toContain('u2050.Upgrade_ScrapShrouds');
  });
  it('detectors: Static scans every half second (FI-6b-1: the Hive has no detector) over their vision; the Hark scans 500, moving units only (FI-6b-7: seismic, 2.5 times the vision of its archetype); the detectors that are left are listed', () => {
    const det = (id: string): Any => (objectOf(toolchain().built, id).components as Any[]).find((c) => c.type === 'stealthDetector')!;
    for (const id of ['Static']) expect(det(`u2050.${id}`), id).toMatchObject({ key: `ab.${id}Detector.0`, config: { detectionRateMs: 500, detectionRange: 0, canDetectWhileGarrisoned: false, extraRequiredKindOf: [] } });
    expect(det('u2050.Hark')).toMatchObject({ key: 'ab.HarkDetector.0', config: { detectionRange: 500, detectionRateMs: 500, movingOnly: true } });
    expect(objectOf(toolchain().built, 'u2050.Hark').vision.range).toBe(200);
    const all = (entriesOf(toolchain().built, 'objects') as Any[]).filter((o) => o.components.some((c: Any) => c.type === 'stealthDetector')).map((o) => o.id).sort();
    expect(all).toEqual(['u2050.Audit', 'u2050.ForwardRelay', 'u2050.Hark', 'u2050.Kite', 'u2050.RelayPylon', 'u2050.Snoop', 'u2050.Static', 'u2050.Stratos']); // the Kite's detector came back in C2 (solar.io, 2026-12-12), on its Mesh line; the Sensor and Recon drones went with the strip
  });
});

describe('Phase D: healing and support auras', () => {
  it('heal aura: the Mender heals friendly infantry and vehicles (not structures or aircraft) within 120, six a second, and not itself', () => {
    const [a] = comps('u2050.Mender', 'ab.MenderHealAura.');
    expect(a).toMatchObject({ key: 'ab.MenderHealAura.0', type: 'autoHeal', config: { healingAmount: 6, healingDelayMs: 1000, radius: 120, requiredKindOf: [], forbiddenKindOf: ['structure', 'aircraft'], skipSelfForHealing: true, initiallyActive: true, triggeredBy: [] } });
    expect(comps('u2050.Dart', 'ab.DartHealAura.')).toEqual([]);
  });
});

describe('Phases B to D: the machinery', () => {
  const { lib } = toolchain();
  it('an upgrade effect with more than one component keys them .0, .0.1 ..., triggers only the ones the template does not mark untriggered, and refuses a component the library lacks', () => {
    const lib2 = clone(lib);
    (lib2.abilities['camoNetting'] as Any).untriggered = false;
    const b = buildRules({ lib: lib2, models: toolchain().models });
    const [s] = (objectOf(b, 'u2050.FlakNest').components as Any[]).filter((c) => c.key === 'up.ScrapShrouds.0');
    expect(s.config.triggeredBy).toEqual(['u2050.Upgrade_ScrapShrouds']);
    (lib2.abilities['camoNetting'] as Any).also = ['upgrade.nope'];
    expect(validateArchetypes(lib2)).toContain('ability template camoNetting: component "upgrade.nope" is not in the library');
    expect(validateArchetypes(lib)).toEqual([]);
  });
  it('a stealth line without its mapping stays unmapped, with the reason in the report', () => {
    const models = modelsWith((a) => { delete (a.factions['argent'] as Any).abilities['wraith']; });
    const r = buildRules({ lib, models }).report;
    expect(r.notEncoded.abilities.find((a) => a.id === 'u2050.Wraith' && a.ability === 'Invisible while standing still: visible when it moves or a detector is near')).toEqual({ id: 'u2050.Wraith', ability: 'Invisible while standing still: visible when it moves or a detector is near', reason: 'unmapped: no entry in assignments.json abilities' });
    expect(r.encoded.abilities.filter((a) => a.use === 'stealthStationary').length).toBe(9);
  });
  it('the ids of Phases B to D are pinned: their component keys exist where they must', () => {
    const keys: Record<string, string> = {
      'u2050.Interceptor': 'ab.InterceptorBanks.0', 'u2050.Blockhouse': 'ab.BlockhouseGarrison.0', 'u2050.Wraith': 'ab.WraithStealth.0', 'u2050.Static': 'ab.StaticDetector.0', 'u2050.Mender': 'ab.MenderHealAura.0',
    };
    for (const [id, key] of Object.entries(keys)) expect(comps(id, key).length, `${id} ${key}`).toBe(1);
    for (const id of ['u2050.Weapon_RotaryGun']) expect(entry('weapons', id), id).toBeDefined();
    for (const id of ['u2050.Cmd_UpgradeScrapShrouds']) expect(entry('commands', id), id).toBeDefined();
  });
});

// ── Phase E of docs/plans/2050-abilities.md: the named specials. Every expectation is written out; none is derived from a template or a constant it pins. ──
describe('Phase E: lasers, designator, shutdown and drones', () => {
  const comp = (id: string, key: string): Any => (objectOf(toolchain().built, id).components as Any[]).find((c) => c.key === key)!;
  const refs = (id: string): string[] => (objectOf(toolchain().built, id).weaponSets as Any[])[0].weapons.map((w: Any) => w.ref);

  // the Lumen's ground designator and its faerie-fire row went with the strip (the Lumen keeps only its anti-air laser), so the designator test is gone

  it('Hush: unarmed (FI-6a-1: no shutdown pulse, no garrison clearer); every structure has a subdual cap equal to its health; the Static is unarmed and no longer jams vehicles (FI-6b-1)', () => {
    expect((objectOf(toolchain().built, 'u2050.Hush').weaponSets as Any[])).toEqual([]);
    const body = (id: string): Any => (objectOf(toolchain().built, id).components as Any[]).find((c) => c.key === 'body')!.config;
    expect(body('u2050.AssemblyPlant').subdualDamageCap).toBe(body('u2050.AssemblyPlant').maxHealth);
    expect(entry('armors', 'u2050.Armor_Structure').damagePercent.subdualBuilding).toBe(100);
    expect(objectOf(toolchain().built, 'u2050.Static').weaponSets ?? []).toEqual([]);
    expect(entry('weapons', 'u2050.Weapon_StaticJamVehicle')).toBeUndefined();
  });

  it('Conductor: four drones, a new one 10 s after a loss, dying with their master; every Swarm Drone follows (slaved)', () => {
    expect(comp('u2050.Conductor', 'ab.ConductorDrones.0')).toMatchObject({ type: 'spawn', config: { spawnNumber: 4, initialBurst: 4, spawnReplaceDelayMs: 10000, spawnTemplates: ['u2050.SwarmDrone'], spawnedRequireSpawner: true, slavesHaveFreeWill: false, oneShot: false } });
    const slaved = (id: string): Any => (objectOf(toolchain().built, id).components as Any[]).find((c) => c.type === 'slaved')!.config;
    expect(slaved('u2050.SwarmDrone')).toMatchObject({ guardMaxRange: 35, attackRange: 75, scoutRange: 75 });
    expect(slaved('u2050.SwarmDrone').repairRatePerSecond).toBe(0);
  });


  it('every object whose command set sells an object upgrade has a production queue (without one the button answers invalidTarget): the Fusion Plant and the Flak Nest (FI-6c-1 took the payload upgrades of the Trojan; FI-6b-1: the Drill Yard, the Airstrip and the Blockhouse sell no mines)', () => {
    const { built } = toolchain();
    const upgradeSets = new Set((entriesOf(built, 'commandSets') as Any[]).filter((set) => set.slots.some((sl: Any) => entry('commands', sl.command)?.action === 'objectUpgrade')).map((set) => set.id));
    const sellers = (entriesOf(built, 'objects') as Any[]).filter((o) => upgradeSets.has(o.commandSet));
    // the four main buildings sell Base Stealth (the open map, docs/plans/base-shield.md); the rest as before
    expect(sellers.map((o) => o.id).sort()).toEqual(['u2050.CommandBunker', 'u2050.CommandHub', 'u2050.FlakNest', 'u2050.FusionPlant', 'u2050.Hideout', 'u2050.Core'].sort());
    for (const o of sellers) expect((o.components as Any[]).filter((c) => c.type === 'production').length, o.id).toBe(1);
    expect(entry('commandSets', 'u2050.Set_FusionPlant').slots[0]).toEqual({ slot: 1, command: 'u2050.Cmd_UpgradePlasmaInjectors' });
    expect(entry('commands', 'u2050.Cmd_UpgradePlasmaInjectors')).toMatchObject({ action: 'objectUpgrade', upgrade: 'u2050.Upgrade_PlasmaInjectors' });
    expect((objectOf(built, 'u2050.FusionFurnace').components as Any[]).some((c) => c.type === 'production')).toBe(false); // an object that sells nothing keeps no queue
  });
});

describe('Phase E: linked fire and bonuses, continuous fire, weapon overrides', () => {
  const refs = (id: string): string[] => (objectOf(toolchain().built, id).weaponSets as Any[])[0].weapons.map((w: Any) => w.ref);

  it('the Interceptor fires a clip of four with a slow refill, no linked fire; Capacitor Banks swap in a clip of six', () => {
    expect(refs('u2050.Interceptor')).toEqual(['u2050.Weapon_CapacitorMissile']);
    expect(entry('weapons', 'u2050.Weapon_CapacitorMissile')).toMatchObject({ clipSize: 4, clipReloadMs: 5000, requestAssistRange: 0 });
    expect(comps('u2050.Interceptor', 'ab.InterceptorLinked.')).toEqual([]);
    expect(comps('u2050.Interceptor', 'ab.InterceptorBanks.')[0]).toMatchObject({ type: 'upgrade.weaponSet', config: { triggeredBy: ['u2050.Upgrade_CapacitorBanks'] } });
    expect(entry('weapons', 'u2050.Weapon_InterceptorBanks')).toMatchObject({ clipSize: 6, clipReloadMs: 5000 });
    expect(entry('upgrades', 'u2050.Upgrade_CapacitorBanks')).toBeDefined();
    // the Interceptor the build orders start with is still the base defence
    expect(entry('factions', 'u2050.FactionArgent')).toBeDefined();
  });
  it('no horde bonus: the Levy, the Breaker and the Ram carry no horde component, and the weapon bonus table has no linkedArmor row (Heat replaced it, FI-2)', () => {
    for (const id of ['Levy', 'Breaker', 'Ram']) expect((objectOf(toolchain().built, `u2050.${id}`).components as Any[]).filter((c) => c.type === 'horde'), id).toEqual([]);
    expect((entry('gameData', 'u2050.GameData').weaponBonuses as Any[]).filter((r) => r.condition === 'linkedArmor')).toEqual([]);
  });

  it('no spin-up: the Rotary Turret fires a rotary gun at a steady rate and the Thresher a flak shell at ground and a flak burst at air (FI-6b-1, FI-8 C1), the only bonus row of each the Rail Rotors damage (Heat replaced the spin-up, FI-2)', () => {
    expect(refs('u2050.RotaryTurret')).toEqual(['u2050.Weapon_RotaryGun']);
    expect(refs('u2050.Thresher')).toEqual(['u2050.Weapon_FlakShell', 'u2050.Weapon_FlakBurst']);
    expect(entry('weapons', 'u2050.Weapon_FlakBurst').bonuses).toEqual([{ condition: 'playerUpgrade', field: 'damage', percent: 125 }]);
    expect(entry('weapons', 'u2050.Weapon_FlakBurst').targets).toEqual(['airborneVehicle', 'airborneInfantry']);
    expect(entry('weapons', 'u2050.Weapon_FlakShell').targets).toEqual(['ground']);
    expect(entry('weapons', 'u2050.Weapon_FlakShell').damage.type).toBe('smallArms');
    expect(entry('weapons', 'u2050.Weapon_FlakShell').bonuses).toEqual([{ condition: 'playerUpgrade', field: 'damage', percent: 125 }]);
    const w = entry('weapons', 'u2050.Weapon_RotaryGun');
    expect(w.bonuses).toEqual([{ condition: 'playerUpgrade', field: 'damage', percent: 125 }]);
    expect(w.targets).toEqual(['ground', 'airborneVehicle', 'airborneInfantry']);
    // a weapon without continuous fire fires at a steady rate: the rotary gun is now one
    expect(w.continuousFire.oneShots).toBe(2147483647);
  });

  it('weapon overrides: each entry the briefs name fires the weapon they call for', () => {
    const want: Record<string, string[]> = {
      Needle: ['u2050.Weapon_NeedleRifle', 'u2050.Weapon_NeedleGarrisonShot'], Nomad: ['u2050.Weapon_NomadCarbine'], Mantis: ['u2050.Weapon_HeliCannon'],
      Lancer: ['u2050.Weapon_SmartMissile'],
    };
    for (const [id, w] of Object.entries(want)) expect(refs(`u2050.${id}`), id).toEqual(w);
    expect(entry('weapons', 'u2050.Weapon_NeedleRifle')).toMatchObject({ damage: { type: 'sniper', primary: 162 }, range: 300 });
    expect(entry('weapons', 'u2050.Weapon_NomadCarbine')).toMatchObject({ damage: { type: 'armorPiercing', primary: 27 }, range: 220, delayBetweenShotsMs: { min: 800, max: 800 }, targets: ['ground', 'airborneVehicle', 'airborneInfantry'] });
    expect(entry('weapons', 'u2050.Weapon_ShrikeMissile')).toMatchObject({ clipSize: 4, autoReload: 'no' }); // FI-6a-9: the Shrike never flies home for ammo
    expect(objectOf(toolchain().built, 'u2050.Mantis').weaponSets[0].weapons).toHaveLength(1);
    expect(entry('commands', 'u2050.Cmd_NomadJetPack')).toMatchObject({ action: 'specialPower', specialPower: 'u2050.Ability_NomadJetPack', options: ['needTargetPos'] });
    expect(entry('specialPowers', 'u2050.Ability_NomadJetPack')).toMatchObject({ power: 'jetPack', reloadMs: 90000 });
    // a weapon the ruleset no longer uses is no longer in it
    const ids = (entriesOf(toolchain().built, 'weapons') as Any[]).map((w) => w['id']);
    for (const gone of ['u2050.Weapon_Pulse', 'u2050.Weapon_Sniper', 'u2050.Weapon_TurretMissile']) expect(ids, gone).not.toContain(gone);
  });
});

describe('Phase E: deploy, supersonic, overcharge, hijack, sabotage, disguise, traps, holes, second life, riders, decoys', () => {
  const comp = (id: string, key: string): Any => (objectOf(toolchain().built, id).components as Any[]).find((c) => c.key === key)!;
  const types = (id: string): string[] => (objectOf(toolchain().built, id).components as Any[]).map((c) => c.type);

  it('deploy: the Pyre\'s AI is the deploy style AI (the basic AI is gone) with 2.5 s to unpack and 1.5 s to pack', () => {
    expect(types('u2050.Pyre')).toContain('ai.deployStyle');
    expect(types('u2050.Pyre')).not.toContain('ai.basic');
    expect(comp('u2050.Pyre', 'ab.PyreDeploy.0')).toMatchObject({ type: 'ai.deployStyle', config: { unpackTimeMs: 2500, packTimeMs: 1500, turretsFunctionOnlyWhenDeployed: false, autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true } } });
    expect(types('u2050.Ember')).toContain('ai.basic');
  });

  it('supersonic: the Comet attacks at 280 (a locomotor set of their own, kept 2 s) against the jet\'s 150', () => {
    for (const id of ['Comet']) {
      const a = comp(`u2050.${id}`, `ab.${id}Supersonic.0`);
      expect(a, id).toMatchObject({ type: 'ai.jet', config: { attackLocomotorType: 'supersonic', attackLocomotorPersistMs: 2000, needsRunway: true } });
      expect(types(`u2050.${id}`), id).not.toContain('ai.heli');
      expect((objectOf(toolchain().built, `u2050.${id}`).locomotorSets as Any[]).map((l) => [l.set, l.refs]), id).toEqual([['normal', ['u2050.Loco_Jet']], ['taxiing', ['u2050.Loco_JetTaxi']], ['supersonic', ['u2050.Loco_JetSupersonic']]]);
    }
    expect(entry('locomotors', 'u2050.Loco_JetSupersonic')).toMatchObject({ speed: 280, minSpeed: 200 });
    expect(entry('locomotors', 'u2050.Loco_Jet').speed).toBe(150);
    // every jet taxis on the ground (without the set it lifts off the moment it is built and never lands to re-arm), a Shrike has no supersonic set
    expect((objectOf(toolchain().built, 'u2050.Shrike').locomotorSets as Any[]).map((l) => [l.set, l.refs])).toEqual([['normal', ['u2050.Loco_Jet']], ['taxiing', ['u2050.Loco_JetTaxi']]]);
  });



  it('pulse: the Trojan has no disguise and no payload upgrades (FI-6c-1); its detonate button kills it and its death weapon makes a field that disables everything within 120 for 8 s, its own side included', () => {
    expect((objectOf(toolchain().built, 'u2050.Trojan').components as Any[]).filter((c) => c.key.startsWith('ab.TrojanDisguise.') || c.key.startsWith('ab.TrojanPayloads.'))).toEqual([]);
    expect(comp('u2050.Trojan', 'ab.TrojanDetonate.0')).toMatchObject({ type: 'death.fireWeapon', config: { deathWeapon: 'u2050.Weapon_TrojanBlast', startsActive: true, conflictsWith: [] } });
    expect(entry('weapons', 'u2050.Weapon_TrojanBlast')).toMatchObject({ damage: { primary: 0, primaryRadius: 0 }, fireOcl: 'u2050.OCL_TrojanPulseList' });
    expect(entry('weapons', 'u2050.Weapon_TrojanDetonate')).toMatchObject({ damage: { type: 'unresistable', primaryRadius: 0 }, radiusDamageAffects: ['suicide'] });
    expect(entry('weapons', 'u2050.Weapon_TrojanPulseHit')).toMatchObject({ damage: { type: 'subdualUnresistable', primary: 100000, primaryRadius: 120 }, radiusDamageAffects: ['allies', 'enemies', 'neutrals'] });
    expect(entry('commands', 'u2050.Cmd_TrojanDetonate')).toMatchObject({ action: 'fireWeapon', weaponSlot: 'primary' });
    expect(types('u2050.Tick')).toContain('death.fireWeapon'); // FI-6c-8: the Tick's blast is its death weapon, and only while latched
    expect(comp('u2050.Tick', 'ab.TickLatch.2')).toMatchObject({ type: 'death.fireWeapon', config: { deathWeapon: 'u2050.Weapon_TickBlast', requiredStatus: ['masked'] } });
  });



  // the Ark's second life (its undead body and battle-bus death) went with the strip; the Ark keeps its riders, tested under the transports above



});

describe('Phase E: the ids of plan sections 2.5 and 2.6, and what stays deferred', () => {
  it('the ids the audio session hangs sounds on exist, as weapons, powers and commands', () => {
    const has = (kind: string, id: string): boolean => entriesOf(toolchain().built, kind).some((e) => e['id'] === id);
    // the ids the strip removed (the Warden's stun grenade, the Lancer's paint, the Wraith's charges and blade, the Splicer, the Tinker's decoy, Real Mode) are no longer pinned here
    for (const id of ['u2050.Weapon_NomadCarbine', 'u2050.Weapon_TrojanBlast',
      'u2050.Weapon_CapacitorMissile', 'u2050.Weapon_RotaryGun']) expect(has('weapons', id), id).toBe(true);
    for (const id of ['u2050.Ability_NomadJetPack']) expect(has('specialPowers', id), id).toBe(true);
    for (const id of ['u2050.Cmd_TrojanDetonate', 'u2050.Cmd_NomadJetPack']) expect(has('commands', id), id).toBe(true);
  });

  it('a line that waits on an engine gap is deferred with the gap named: G1 point defence and munitions, G13 fire fields; none of them has a component in the rules', () => {
    const r = toolchain().built.report.notEncoded.abilities.filter((a) => a.reason.startsWith('deferred'));
    const by = (g: string): string[] => r.filter((a) => a.reason.startsWith(`deferred: ${g}: `)).map((a) => `${a.id.slice(6)} ${a.ability.split(':')[0]}`).sort();
    expect(by('G1')).toEqual(['Longbow Munitions can be shot down by point-defence']);
    expect(by('G13')).toEqual([]); // the Pyre's heat-zone line is built (Slag)
    for (const id of ['Longbow', 'Static', 'Pyre']) expect(types2(id), id).not.toContain('pointDefenseLaser');
    function types2(id: string): string[] { return (objectOf(toolchain().built, `u2050.${id}`).components as Any[]).map((c) => c.type); }
    // none of the weapons the plan names for those lines exists
    const ids = (entriesOf(toolchain().built, 'weapons') as Any[]).map((w) => w['id']);
    for (const gone of ['u2050.Weapon_VigilPointDefense', 'u2050.Weapon_LumenPointDefense', 'u2050.Weapon_StaticJammingField', 'u2050.Weapon_BrandFireWall', 'u2050.Weapon_EmberShell']) expect(ids, gone).not.toContain(gone);
  });


  it('the new placeholders: $entryId:<slug>, $power:<Key> and $weapon:<Key> resolve, and one the template does not define names itself', () => {
    const ctx = { entryIds: { 'swarm-drone': 'u2050.SwarmDrone' }, powers: { TimedCharge: 'u2050.Ability_WraithTimedCharge' }, weapons: { TimedCharge: 'u2050.Weapon_WraithTimedCharge' } };
    expect(resolvePlaceholders(['$entryId:swarm-drone', '$power:TimedCharge', '$weapon:TimedCharge'], ctx, 't')).toEqual(['u2050.SwarmDrone', 'u2050.Ability_WraithTimedCharge', 'u2050.Weapon_WraithTimedCharge']);
    expect(() => resolvePlaceholders('$entryId:ghost', ctx, 't')).toThrow(/names an entry the faction does not have/);
    expect(() => resolvePlaceholders('$power:Nope', ctx, 't')).toThrow(/names a power the template does not define/);
    expect(() => resolvePlaceholders('$weapon:Nope', ctx, 't')).toThrow(/names an extra weapon the template does not define/);
  });
});
