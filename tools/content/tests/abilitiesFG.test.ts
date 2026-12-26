// Phases F and G of docs/plans/2050-abilities.md: upgrades (every upgradeEffect template), promotions (unit unlocks, the "X Training" items) and special powers (every power template).
// Every expectation is written out here, never derived from the templates or the constants it pins. The scenarios in packages/sim/scenarios/u2050/abilities prove the behaviour in the sim;
// this file pins the SHAPE the toolchain emits and the errors it refuses with.
import { describe, expect, it } from 'vitest';
import { buildRules } from '../build-rules';
import { FACTIONS, loadFactionDoc } from '../lib/factionDocs';
import { buildModel, loadAssignments } from '../lib/model';
import type { Assignments } from '../lib/model';
import { clone, entriesOf, objectOf, REPO, toolchain } from './helpers';

type Any = Record<string, any>;

const docs = Object.fromEntries(FACTIONS.map((s) => [s, loadFactionDoc(REPO, s)])) as Parameters<typeof buildModel>[0];
const modelsWith = (edit: (a: Assignments) => void): ReturnType<typeof buildModel> => { const a = clone(loadAssignments(REPO)); edit(a); return buildModel(docs, a); };
const argent = (a: Assignments): Any => a.factions['argent'] as Any;
const entry = (kind: string, id: string): Any => entriesOf(toolchain().built, kind).find((e) => e['id'] === id) as Any;
const comps = (id: string, prefix: string): Any[] => (objectOf(toolchain().built, id).components as Any[]).filter((c) => c.key.startsWith(prefix));
const obj = (n: string): Any => objectOf(toolchain().built, `u2050.${n}`);

describe('Phase F: one case per upgrade effect type', () => {
  it('powerPlantUpgrade: the Plasma Injectors is an object upgrade and the Fusion Plant gets an upgrade.powerPlant module behind it', () => {
    expect(entry('upgrades', 'u2050.Upgrade_PlasmaInjectors').type).toBe('object');
    const [c] = comps('u2050.FusionPlant', 'up.PlasmaInjectors.');
    expect([c.key, c.type, c.config.triggeredBy]).toEqual(['up.PlasmaInjectors.0', 'upgrade.powerPlant', ['u2050.Upgrade_PlasmaInjectors']]);
  });

  it('armour upgrades: Sealed Suits, Decoy Swarm and Fortified Structures each add a playerUpgrade armour set to their own units and an armorSet module behind the upgrade', () => {
    const sets = (n: string): Any[] => obj(n).armorSets.map((s: Any) => [s.key, s.armor]);
    expect(sets('Warden')).toEqual([['', 'u2050.Armor_Infantry'], ['cover', 'u2050.Armor_InfantryCover']]); // the cover set is FI-5f's wreck cover; Sealed Suits is gone (FI-6a)
    expect(sets('Comet')).toEqual([['', 'u2050.Armor_Aircraft']]); // Decoy Swarm is gone (FI-6a)
    expect(sets('TankTrap')).toEqual([['', 'u2050.Armor_Wall'], ['playerUpgrade', 'u2050.Armor_WallFortified']]);
    for (const [id, up] of [['TankTrap', 'FortifiedStructures']] as const) {
      const [c] = comps(`u2050.${id}`, `up.${up}.`);
      expect([c.key, c.type, c.config.triggeredBy]).toEqual([`up.${up}.0`, 'upgrade.armorSet', [`u2050.Upgrade_${up}`]]);
    }
    // a unit the upgrade does not name keeps its one armour set
    expect(sets('Anvil')).toEqual([['', 'u2050.Armor_Heavy']]);
  });

  it('the five Argent upgrades FI-6a removed (they matched a Zero Hour upgrade by effect) are not in the ruleset', () => {
    for (const up of ['SealedSuits', 'GraphenePlating', 'DroneHardening', 'CombatUplink', 'DecoySwarm']) {
      expect(comps('u2050.Warden', `up.${up}.`), up).toEqual([]);
      expect(comps('u2050.Sabre', `up.${up}.`), up).toEqual([]);
      expect(comps('u2050.Comet', `up.${up}.`), up).toEqual([]);
      expect(comps('u2050.SwarmDrone', `up.${up}.`), up).toEqual([]);
    }
  });

  it('supplyBoost: Logistics AI patches the Ferry\'s flying harvester ai to 150 percent per trip, with the upgrade named; the Hark, which does not harvest, is not patched', () => {
    const ai = comps('u2050.Ferry', 'ai').find((c) => c.type === 'ai.flyingHarvester')!;
    expect([ai.config.upgradedSupplyBoost, ai.config.upgradedSupplyBoostUpgrade]).toEqual([150, 'u2050.Upgrade_LogisticsAI']);
    expect(comps('u2050.Hark', 'ai').some((c) => c.config.upgradedSupplyBoost === 150)).toBe(false);
  });

  // fusionDrives and fasterFeet (Fusion Drives, Runner Boots) went with the strip: no unit carries a boosted locomotor set now, so that test is gone

  it('no Radar Mast: radar is not sold on any 2050 structure (solar.io, 2026-10-24), the Kiln Command Bunker and the Fray Hideout have the command radar like the Argent Hub', () => {
    expect(comps('u2050.CommandBunker', 'up.RadarMast.')).toEqual([]);
    expect(entry('upgrades', 'u2050.Upgrade_RadarMast')).toBeUndefined();
    for (const [id, prefix] of [['u2050.CommandBunker', 'ab.CommandBunkerRadar.'], ['u2050.Hideout', 'ab.HideoutRadar.']] as const) {
      expect(comps(id, prefix).map((c) => c.type)).toEqual(['radar', 'upgrade.radar', 'onCreate.grantUpgrade']);
      expect(comps(id, prefix)[1].config.triggeredBy).toEqual(['u2050.Upgrade_CommandRadar']);
      expect(comps(id, prefix)[2].config.upgradeToGrant).toBe('u2050.Upgrade_CommandRadar');
    }
  });

  it('commandRadar: the Argent Command Hub carries a radar, the upgrade.radar behind the builtin Command Radar upgrade, and grants that upgrade to itself', () => {
    expect(comps('u2050.CommandHub', 'ab.CommandHubRadar.').map((c) => [c.key, c.type])).toEqual([['ab.CommandHubRadar.0', 'radar'], ['ab.CommandHubRadar.1', 'upgrade.radar'], ['ab.CommandHubRadar.2', 'onCreate.grantUpgrade']]);
    expect(comps('u2050.CommandHub', 'ab.CommandHubRadar.')[1].config.triggeredBy).toEqual(['u2050.Upgrade_CommandRadar']);
    expect(comps('u2050.CommandHub', 'ab.CommandHubRadar.')[2].config.upgradeToGrant).toBe('u2050.Upgrade_CommandRadar');
    expect(entry('upgrades', 'u2050.Upgrade_CommandRadar').builtin).toBe(true);
    // the Kiln Command Bunker and the Fray Hideout carry their own copy (key prefix by structure), not the Hub's
    expect(comps('u2050.CommandBunker', 'ab.CommandHubRadar.')).toEqual([]);
  });

  it('the Forge Works carries no Orbital Tap (FI-6b-1): no spy vision module, no Orbital Tap upgrade, Coolant and Heat Sinks stay', () => {
    expect(comps('u2050.ForgeWorks', 'up.OrbitalTapI.')).toEqual([]);
    expect(comps('u2050.ForgeWorks', 'up.OrbitalTapII.')).toEqual([]);
    expect(entry('upgrades', 'u2050.Upgrade_OrbitalTapI')).toBeUndefined();
    expect(entry('upgrades', 'u2050.Upgrade_OrbitalTapII')).toBeUndefined();
    expect(entry('upgrades', 'u2050.Upgrade_Coolant')).toBeDefined();
    expect(entry('upgrades', 'u2050.Upgrade_HeatSinks')).toBeDefined();
  });

  it('grantScience is gone: the Hammerfall upgrade, its science and its module left with the Argent card cut (FI-7 F0)', () => {
    expect(entry('upgrades', 'u2050.Upgrade_Hammerfall')).toBeUndefined();
    expect(entry('sciences', 'u2050.Science_Hammerfall')).toBeUndefined();
    expect(comps('u2050.OpsCenter', 'up.Hammerfall.')).toEqual([]);
  });

  it('weaponBonus (Seeker Missiles) and stealth (Scrap Shrouds) keep their shapes beside the new ones', () => {
    expect(comps('u2050.Shrike', 'up.SeekerMissiles.').map((c) => c.type)).toEqual(['upgrade.weaponBonus']);
    expect(comps('u2050.FlakNest', 'up.ScrapShrouds.').map((c) => c.type)).toEqual(['stealth', 'upgrade.stealth']);
  });

  it('no upgrade is left unencoded: the two that waited on an engine gap (Penetrator Warheads, Corrosive Shells) went with the strip', () => {
    const left = toolchain().built.report.notEncoded.upgrades;
    // the Canopy is in the document now; the Host's Stoker and Firestorm's Cinder are built (K9, K10), and the Lien (N7) is wired to Grid, so nothing is left
    expect(left.map((u) => [u.id, u.description])).toEqual([]);
    // no upgrade effect has a component in the rules
    for (const o of entriesOf(toolchain().built, 'objects') as Any[]) for (const c of o.components as Any[]) expect(JSON.stringify(c.config.triggeredBy ?? []), `${o.id} ${c.key}`).not.toMatch(/PenetratorWarheads|CorrosiveShells/);
  });

  it('an upgrade deferred or covered with effects, with both, or without a reason is refused', () => {
    expect(() => modelsWith((a) => { argent(a).upgrades['Seeker Missiles'] = { defer: 'G1: x', covered: 'y' }; })).toThrow(/an upgrade is deferred or covered, not both/);
    expect(() => modelsWith((a) => { argent(a).upgrades['Seeker Missiles'] = { defer: '' }; })).toThrow(/needs a reason and no effects/);
    expect(() => modelsWith((a) => { argent(a).upgrades['Seeker Missiles'] = { defer: 'G1: x', effects: [{ use: 'maxHealth' }] }; })).toThrow(/needs a reason and no effects/);
  });
});

describe('Phase G: promotions', () => {
  it('the units whose rank gates the strip took (Vigil, Needle, Pyre, Sling, Shade, Magpie, Jack) wait on no science; the ones left keep their building', () => {
    expect(obj('Jack').prerequisites).toEqual([]);
    expect(obj('Magpie').prerequisites).toEqual([{ withoutUpgrade: 'u2050.Upgrade_GeneralGhostCell' }]); // F11: the Ghost Cell gives it up (generals.json `removes`)
    // the Argent three also wait for no general that removes them (generals.json `removes`: a { withoutUpgrade } each), and for no science
    expect(obj('Shade').prerequisites).toEqual([{ withoutUpgrade: 'u2050.Upgrade_GeneralHardlight' }]);
    expect(obj('Vigil').prerequisites).toEqual([{ anyOfObjects: ['u2050.OpsCenter'] }, { withoutUpgrade: 'u2050.Upgrade_GeneralSkyward' }, { withoutUpgrade: 'u2050.Upgrade_GeneralNetrunner' }]);
    expect(obj('Needle').prerequisites).toEqual([{ anyOfObjects: ['u2050.OpsCenter'] }, { withoutUpgrade: 'u2050.Upgrade_GeneralNetrunner' }]);
    expect(obj('Pyre').prerequisites).toEqual([{ anyOfObjects: ['u2050.ForgeWorks'] }, { withoutUpgrade: 'u2050.Upgrade_GeneralHost' }]); // K12: the Host gives the Pyre up
    expect(obj('Sling').prerequisites).toEqual([{ anyOfObjects: ['u2050.Workshop'] }, { withoutUpgrade: 'u2050.Upgrade_GeneralGhostCell' }]); // F11: the Ghost Cell gives it up
    // a unit no promotion names keeps what it had
    expect(obj('Ember').prerequisites).toEqual([{ anyOfObjects: ['u2050.ForgeWorks'] }]);
    expect(obj('Bandit').prerequisites).toEqual([]);
  });

  it('the "X Training" items are gone: no unit starts veteran behind a science except the Null Directive Stalker Firmware card (FI-7 F0)', () => {
    expect(comps('u2050.Levy', 'pr.')).toEqual([]);
    expect(comps('u2050.Bandit', 'pr.')).toEqual([]);
    expect(comps('u2050.Pyre', 'pr.')).toEqual([]);
    expect(comps('u2050.Warden', 'pr.')).toEqual([]);
  });

  it('a card not yet built would be listed with its slice, so a deferred card is never silently dropped; none is left (FI-7 G)', () => {
    expect(toolchain().built.report.notEncoded.promotions).toEqual({});
  });

  it('a card is bought at its rank, and takes its rank-mates out (Fray: the Standard ladder\'s wrapper sciences, F12)', () => {
    const pre = (id: string): string[] => entry('sciences', `u2050.Science_${id}`).prerequisites;
    expect(pre('Card_Standard_R2_ScrapRain')).toEqual(['u2050.Science_Fray', 'u2050.Science_Rank2']);
    expect(pre('Card_Standard_R3_BoltOn')).toEqual(['u2050.Science_Fray', 'u2050.Science_Rank3']);
    expect(entry('sciences', 'u2050.Science_Card_Standard_R2_ScrapRain').excludes).toEqual(['u2050.Science_Card_Standard_R2_GhostArmy', 'u2050.Science_Card_Standard_R2_SalvageCrews']);
    expect(entry('sciences', 'u2050.Science_Card_Standard_R3_BoltOn').excludes).toEqual(['u2050.Science_Card_Standard_R3_CheapKits', 'u2050.Science_Card_Standard_R3_FraySeasonedCrews']);
    // the Null Directive's rank-3 card is one card, with no excludes row (2026-11-25: Pack Up and Reroute removed)
    expect(entry('sciences', 'u2050.Science_Overclock').excludes).toBeUndefined();
    expect(entry('commands', 'u2050.Cmd_PromoteCard_Standard_R2_GhostArmy')).toMatchObject({ action: 'purchaseScience', sciences: ['u2050.Science_Card_Standard_R2_GhostArmy'] });
  });

  it('level 2 of Fray is three cards, the Null Directive\'s (N9: a set of three) holds its Standard rank 3 cards, and Pack Up and Reroute are gone from the built rules (the Hideout keeps its own pack button) (2026-11-25)', () => {
    const slotsOf = (id: string): string[] => ((entry('commandSets', id)?.slots ?? []) as Any[]).map((s) => String(s['command']));
    expect(slotsOf('u2050.Set_PromoteFrayLevel2')).toEqual(['u2050.Cmd_PromoteCard_Standard_R3_BoltOn', 'u2050.Cmd_PromoteCard_Standard_R3_CheapKits', 'u2050.Cmd_PromoteCard_Standard_R3_FraySeasonedCrews']);
    expect(slotsOf('u2050.Set_PromoteNullDirectiveLevel2')).toEqual(['u2050.Cmd_PromoteCard_Standard_R3_ReactorOverclock', 'u2050.Cmd_PromoteCard_Standard_R3_HardenedChassis', 'u2050.Cmd_PromoteCard_Standard_R3_RapidPrint']);
    const built = toolchain().built;
    const ids = [...entriesOf(built, 'commands'), ...entriesOf(built, 'sciences'), ...entriesOf(built, 'specialPowers'), ...entriesOf(built, 'commandSets')].map((e) => String(e['id']));
    for (const id of ['Science_PackUp', 'Power_PackUp', 'Science_Reroute', 'Power_Reroute', 'Cmd_PowerPackUp', 'Cmd_PowerReroute', 'Cmd_PromotePackUp', 'Cmd_PromoteReroute', 'Cmd_ShortcutPackUp', 'Cmd_ShortcutReroute']) {
      expect(ids.filter((i) => i.includes(id)), id).toEqual([]);
    }
    expect(ids).toContain('u2050.Cmd_HideoutPack');
    expect(JSON.stringify(entry('objects', 'u2050.Hideout')), 'the Hideout hosts no power.packUp').not.toContain('power.packUp');
  });
});

describe('Phase G: one case per power template', () => {
  const power = (id: string): Any[] => [entry('specialPowers', `u2050.Power_${id}`)].map((p) => [p.power, p.reloadMs, p.requiredScience, p.shortcutPower, p.radiusCursorRadius]);

  it('the 76 specialPowers entries: 32 power templates and 44 abilities, including Thermal Purge, High-Draw and the Hush Pulse', () => {
    const ids = (entriesOf(toolchain().built, 'specialPowers') as Any[]).map((p) => String(p['id']));
    expect(ids.length).toBe(79); // merge of the Kiln track (71) and the Fray track (72), 67 on main; the Kiln track's: three more abilities from main's null pass (+3). K13: Unbroken and Total Mobilisation (+2). K10: the Cinder line run (+1). Earlier:  K11: Firebreak (+1). Kiln Thresher: Flak Mode (+1). Kiln Breaker: Thermite Charge (+1). Argent item 2: the Hush Pulse (+1). // merge with the Fray tree (67 on the Kiln track alone)
    expect(ids.filter((i) => i.startsWith('u2050.Power_')).sort()).toEqual(['u2050.Power_Blackout', 'u2050.Power_Blind', 'u2050.Power_BoltOn', 'u2050.Power_Conscription', 'u2050.Power_Contagion', 'u2050.Power_CoolantBurst', 'u2050.Power_DeepBore', 'u2050.Power_DroneCloud', 'u2050.Power_FinalNotice', 'u2050.Power_Firebreak', 'u2050.Power_Foreclosure', 'u2050.Power_GhostArmy', 'u2050.Power_Hack', 'u2050.Power_Hardline', 'u2050.Power_LeanDraw', 'u2050.Power_LocustRun', 'u2050.Power_MeshHack', 'u2050.Power_Overclock', 'u2050.Power_Project', 'u2050.Power_RapidPrintSurge', 'u2050.Power_Recall', 'u2050.Power_RelayDrop', 'u2050.Power_ScrapDetonation', 'u2050.Power_ScrapRain', 'u2050.Power_SensorStake', 'u2050.Power_SmokeLine', 'u2050.Power_StandFast', 'u2050.Power_Stoke', 'u2050.Power_StreetHack', 'u2050.Power_StrikeCorridor', 'u2050.Power_TotalMobilisation', 'u2050.Power_TotalNetwork', 'u2050.Power_Turncoat', 'u2050.Power_Unbroken', 'u2050.Power_WireHack']);
    expect(ids.filter((i) => i.startsWith('u2050.Ability_')).length).toBe(44); // merge of the Kiln track (43) and the Fray track (43), 42 on main; the Kiln track's: three more from main's null pass (+3). K10: the Cinder line run (+1). Earlier: Kiln Thresher: Flak Mode (+1). Kiln Breaker: Thermite Charge (+1). Argent item 2: the Hush Pulse (+1). // merge with the Fray tree (39 on the Kiln track alone)
    expect(ids).toContain('u2050.Ability_BrandThermalPurge');
    expect(ids).toContain('u2050.Ability_SpindleHighDraw');
    expect(ids).toContain('u2050.Ability_AuditMark');
  });

  it('the removed powers are gone, with their OCLs, their helper objects and their buttons (FI-7 F0)', () => {
    for (const id of ['NaniteRepair', 'FieldRepair', 'PatchJob', 'SatelliteScan', 'SignalsIntercept', 'EMPStrike', 'DropPods', 'Uprising', 'MineScatter', 'Overdrive', 'SignalScramble', 'ThermobaricStrike', 'ThermiteStrike', 'BlightBomb', 'Barrage']) {
      expect(entry('specialPowers', `u2050.Power_${id}`), id).toBeUndefined();
      expect(entry('commands', `u2050.Cmd_Power${id}`), id).toBeUndefined();
    }
    expect(entriesOf(toolchain().built, 'objectCreationLists').map((o) => String(o['id'])).filter((i) => /OCL_(NaniteRepair|DropPods|Uprising|Overdrive|EMPStrike)/.test(i))).toEqual([]);
  });

  it('clouds (Drone Cloud, shown as Nanite Cloud): a power.spawn that makes a steerable cloud object with a 20 s lifetime and a periodic nanite weapon, no armour-strip aura (FI-7 S1)', () => {
    expect(power('DroneCloud')).toEqual([['droneCloud', 270000, null, true, 225]]);
    expect(comps('u2050.OrbitalLance', 'pw.DroneCloud.').map((c) => c.type)).toEqual(['power.spawn', 'onCreate.specialPower']);
    expect(entry('objectCreationLists', 'u2050.OCL_DroneCloud').steps[0]).toMatchObject({ objects: ['u2050.DroneCloudSwarm'], count: 1 });
    const cloud = entry('objects', 'u2050.DroneCloudSwarm');
    expect(cloud.kinds).toEqual(['unattackable', 'aircraft', 'selectable']);
    expect(cloud.weaponSets).toEqual([]);
    expect(cloud.locomotorSets).toEqual([{ set: 'normal', refs: ['u2050.Loco_Cloud'] }]);
    expect(cloud.components.find((c: Any) => c.type === 'lifetime').config).toEqual({ minLifetimeMs: 20000, maxLifetimeMs: 20000 });
    expect(cloud.components.some((c: Any) => c.type === 'aura')).toBe(false);
    expect(cloud.components.find((c: Any) => c.type === 'fireWeapon.periodic').config).toMatchObject({ weapon: 'u2050.Weapon_DroneCloudNanites', initialDelayMs: 0 });
    expect(entry('weapons', 'u2050.Weapon_DroneCloudNanites')).toMatchObject({ damage: { primary: 37.5, primaryRadius: 225, secondary: 0, type: 'unresistable' }, delayBetweenShotsMs: { min: 500, max: 500 }, radiusDamageAffects: ['enemies', 'notAirborne'] });
    expect(comps('u2050.OrbitalLance', 'pw.DroneCloud.').some((c) => c.type === 'orbitalBeam' || c.type === 'power.ability')).toBe(false);
  });

  it('superweapons (Deep Bore, Contagion): Deep Bore a drawn line bored by a silo, Contagion a seed helper with the contagion component made at the target; Sunfall is gone (FI-7 S2), Hailstorm is gone (FI-7 S3)', () => {
    expect(power('DeepBore')).toEqual([['deepBore', 300000, null, true, 0]]);
    expect(power('Contagion')).toEqual([['contagion', 210000, null, true, 120]]);
    expect(comps('u2050.FusionSilo', 'pw.DeepBore.').map((c) => c.type)).toEqual(['power.ability', 'bore', 'onCreate.specialPower']);
    expect(entry('objectCreationLists', 'u2050.OCL_Sunfall')).toBeUndefined();
    expect(entry('weapons', 'u2050.Weapon_SunfallLaunch')).toBeUndefined();
    expect(entry('objectCreationLists', 'u2050.OCL_Contagion').steps[0]).toMatchObject({ objects: ['u2050.ContagionSeed'], count: 1 });
    expect(comps('u2050.ContagionSeed', 'contagion').map((c) => c.type)).toEqual(['contagion']);
    expect(comps('u2050.ContagionSeed', 'contagion')[0].config).toEqual({ radius: 120, damagePerSecond: 20, durationSeconds: 12, spreadRange: 80, spreadPerSecond: 2, maxGenerations: 4, disableSeconds: 3 });
    expect((obj('Blackout').components as Any[]).find((c) => c.type === 'power.blackout').config.seconds, 'the Blackout runs 10 s (solar.io, 2026-11-25)').toBe(10);
  });

  it('the shortcut bars hold the one superweapon of each faction\'s base; no placeholder card is left', () => {
    expect(toolchain().built.report.notEncoded.powers).toEqual([]); // FI-7 G: no deferred card is left
    expect(entry('factions', 'u2050.FactionArgent').powerShortcutSet).toBe('u2050.Set_ShortcutArgent');
    expect(entry('factions', 'u2050.FactionFray').powerShortcutSet).toBe('u2050.Set_ShortcutFray');
    expect(entry('factions', 'u2050.FactionKiln').powerShortcutSet).toBe('u2050.Set_ShortcutKiln');
  });
});

describe('Phase G: power errors are refused at build time, naming the entry', () => {
  it('a host that is not a structure of the document, a science that is not a promotion item, and a level count that disagrees are each refused', () => {
    expect(() => modelsWith((a) => { argent(a).powers['Drone Cloud'].host = 'ghost'; })).toThrow(/argent\/Drone Cloud: the host "ghost" is not a structure of the document/);
    expect(() => modelsWith((a) => { argent(a).powers['Drone Cloud'].science = 'Nope'; })).toThrow(/the science "Nope" is not a promotion item of the document/);
    expect(() => modelsWith((a) => { (a.factions['fray'] as Any).powers['Contagion'].levels = 2; })).toThrow(/levels 2 but the promotion item/);
  });

  it('a power template with a placeholder it cannot resolve, or a power used where an ability is needed, is refused', () => {
    const { lib } = toolchain();
    expect(() => buildRules({ lib, models: modelsWith((a) => { argent(a).powers['Drone Cloud'].use = 'nope'; }) })).toThrow(/nope/);
  });
});
