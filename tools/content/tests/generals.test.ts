// S3 of docs/plans/2050-generals-build.md: generals as data. A test general file (kept here, never shipped) goes through the toolchain: its upgrade, prerequisites, generated command sets, health
// modules, player effects, `FactionDef.generals`, strings and manifest line are read back from the built rules, and what the build must refuse is refused. Expected values are written out.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateRulesFileV6 } from '@threat-command/packs';
import { buildRules } from '../build-rules';
import type { BuiltRules } from '../build-rules';
import { buildStrings } from '../build-strings';
import { generalIdOf, generalManifest, generalProblems, generalUpgradeIdOf } from '../build-generals';
import { loadArchetypes } from '../lib/archetypes';
import { loadGenerals, parseGeneralsFile } from '../lib/generals';
import type { GeneralsFile } from '../lib/generals';
import { loadModel } from '../lib/model';
import { REPO, clone, entriesOf, objectOf, toolchain } from './helpers';

type Any = Record<string, any>;

/** A general that tilts every way the vocabulary allows, adds and removes on three bars (Foundry, Muster Point, Flight Deck) and the builder's, and waits on an entry that does not exist yet (the Gunship). */
const TESTWING = {
  key: 'testwing', faction: 'argent', label: 'Test Wing', tagline: 'A general for the tests', desc: 'Adds the Talon, the Stratos and the Rookery, removes the Vigil, the Needle and the Rail Battery.',
  adds: [{ slug: 'talon', from: 'start' }, { slug: 'stratos', from: 'card' }, { slug: 'rookery', from: 'card' }, { slug: 'canopy', from: 'card' }, { slug: 'future-gunship', from: 'card', waitsFor: 'slice X: the Gunship entry' }],
  removes: ['vigil', 'needle', 'rail-battery'],
  grants: { upgrade: { on: ['relay-pylon'], effects: [{ use: 'modeLook' }] } },
  tilt: {
    health: [{ kinds: ['aircraft'], notKinds: ['harvester'], percent: 15 }],
    cost: [{ kinds: ['vehicle'], notKinds: ['aircraft', 'drone'], percent: 10 }, { objects: ['hush', 'kite', 'cipher'], percent: -25 }],
    buildTime: [{ kinds: ['fsBaseDefense'], percent: -20 }],
    quantity: { talon: 2 },
    factors: { 'air.rearm': 1.3333333333333333, 'mesh.reach': 1.25 },
  },
};
/** A second general: adds the Forward Relay (which the base Foundry bar then stops listing). */
const RELAYWING = { key: 'relaywing', faction: 'argent', label: 'Relay Wing', tagline: 'Another one', desc: 'Adds the Forward Relay.', adds: [{ slug: 'forward-relay', from: 'start' }], removes: [] };
const FILE = { schema: 'gen.generals/0', generals: [TESTWING, RELAYWING] };

const build = (file: unknown, tweak?: (lib: ReturnType<typeof loadArchetypes>) => void): { models: ReturnType<typeof loadModel>; built: BuiltRules; file: GeneralsFile } => {
  const parsed = parseGeneralsFile(file);
  const lib = loadArchetypes();
  tweak?.(lib);
  const models = loadModel(REPO, undefined, parsed);
  return { models, built: buildRules({ lib, models }), file: parsed };
};

let cached: ReturnType<typeof build> | null = null;
const test = (): ReturnType<typeof build> => (cached ??= build(clone(FILE)));
const slotsOf = (b: BuiltRules, id: string): string[] => ((entriesOf(b, 'commandSets').find((s) => s['id'] === id) as Any).slots as Any[]).map((s) => `${s.slot}:${String(s.command).replace('u2050.Cmd_', '')}`);
const buildFails = (file: unknown, pattern: RegExp, tweak?: Parameters<typeof build>[1]): void => { expect(() => build(file, tweak)).toThrow(pattern); };
const general = (over: Any): Any => ({ ...clone(RELAYWING), key: 'broken', ...over });

describe('the test general in the built rules', () => {
  it('is a player upgrade that costs nothing, is granted not bought, is in the roster, and carries the whole tilt as player effects', () => {
    const { built } = test();
    const up = entriesOf(built, 'upgrades').find((u) => u['id'] === 'u2050.Upgrade_GeneralTestwing') as Any;
    expect(up).toMatchObject({ label: 'Test Wing', type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true });
    expect(up.playerEffects).toEqual({
      cost: [
        { objects: ['u2050.Canopy', 'u2050.Dart', 'u2050.ForwardRelay', 'u2050.Hush', 'u2050.Kite', 'u2050.Longbow', 'u2050.Lumen', 'u2050.Mason', 'u2050.Mender', 'u2050.Rookery', 'u2050.Sabre', 'u2050.Vigil'], percent: 10 },
        { objects: ['u2050.Cipher', 'u2050.Hush', 'u2050.Kite'], percent: -25 },
      ],
      buildTime: [{ objects: ['u2050.Interceptor', 'u2050.RailBattery'], percent: -20 }],
      factors: { 'air.rearm': 1.3333333333333333, 'mesh.reach': 1.25 },
    });
    expect(built.roster.upgrades).toContain('u2050.Upgrade_GeneralTestwing');
    for (const c of entriesOf(built, 'commands')) expect((c as Any)['upgrade']).not.toBe('u2050.Upgrade_GeneralTestwing');
    expect(generalUpgradeIdOf('testwing')).toBe('u2050.Upgrade_GeneralTestwing');
    expect(generalIdOf('testwing')).toBe('u2050.GeneralTestwing');
  });

  it('puts { upgrade } on what it adds and { withoutUpgrade } on what it removes, and names the general on an entry only it fields', () => {
    const { built } = test();
    expect(objectOf(built, 'u2050.Talon').prerequisites).toEqual([{ upgrade: 'u2050.Upgrade_GeneralTestwing' }]); // from the start: the general alone
    expect(objectOf(built, 'u2050.Talon').general).toBe('u2050.GeneralTestwing');
    // from a card: the general AND the unit's own science, which nothing grants until the card slice does
    expect(objectOf(built, 'u2050.Rookery').prerequisites).toEqual([{ anyOfObjects: ['u2050.OpsCenter'] }, { upgrade: 'u2050.Upgrade_GeneralTestwing' }, { science: 'u2050.Science_Unit_Rookery' }]);
    expect(objectOf(built, 'u2050.Rookery').general).toBe('u2050.GeneralTestwing');
    expect(objectOf(built, 'u2050.ForwardRelay').general).toBe('u2050.GeneralRelaywing');
    for (const [id, was] of [['Vigil', 'OpsCenter'], ['Needle', 'OpsCenter'], ['RailBattery', 'OpsCenter']]) {
      expect(objectOf(built, `u2050.${id}`).prerequisites, id).toEqual([{ anyOfObjects: [`u2050.${was}`] }, { withoutUpgrade: 'u2050.Upgrade_GeneralTestwing' }]);
      expect(objectOf(built, `u2050.${id}`).general).toBeNull();
    }
    // the entry that does not exist yet is skipped and reported, not guessed
    expect(entriesOf(built, 'objects').some((o) => String(o['id']).includes('FutureGunship'))).toBe(false);
    expect(built.report.notEncoded.upgrades).toContainEqual({ id: 'u2050.Upgrade_GeneralTestwing', description: 'Test Wing adds "future-gunship" (card)', reason: 'waits for slice X: the Gunship entry' });
  });

  it('generates a command set for every set that lists an added or removed entry, builders included, and swaps it in with the general\'s upgrade', () => {
    const { built } = test();
    // the Foundry: the Vigil is gone, the Rookery is added after the last train button (and the Forward Relay of Relay Wing is not on the base bar)
    expect(slotsOf(built, 'u2050.Set_Foundry')).toEqual(['1:TrainSabre', '2:TrainLongbow', '3:TrainDart', '4:TrainMender', '5:TrainVigil', '6:TrainKite', '7:TrainLumen', '8:TrainHush', '9:UpgradeTungstenRounds', '13:Rally', '14:Sell']);
    expect(slotsOf(built, 'u2050.Set_Foundry_Testwing')).toEqual(['1:TrainSabre', '2:TrainLongbow', '3:TrainDart', '4:TrainMender', '5:TrainKite', '6:TrainLumen', '7:TrainHush', '8:TrainRookery', '9:TrainCanopy', '10:UpgradeTungstenRounds', '13:Rally', '14:Sell']);
    expect(slotsOf(built, 'u2050.Set_Foundry_Relaywing')).toEqual(['1:TrainSabre', '2:TrainLongbow', '3:TrainDart', '4:TrainMender', '5:TrainVigil', '6:TrainKite', '7:TrainLumen', '8:TrainHush', '9:TrainForwardRelay', '10:UpgradeTungstenRounds', '13:Rally', '14:Sell']);
    expect(slotsOf(built, 'u2050.Set_MusterPoint_Testwing')).toEqual(['1:TrainWarden', '2:TrainLancer', '3:TrainWraith', '4:TrainConductor', '5:TrainCipher', '6:UpgradeSwarmExpansion', '13:Rally', '14:Sell']);
    expect(slotsOf(built, 'u2050.Set_FlightDeck')).toEqual(['1:TrainShrike', '2:TrainMantis', '3:TrainComet', '4:TrainShade', '5:UpgradeSeekerMissiles', '6:UpgradeAblativeAirframes', '13:Rally', '14:Sell']);
    expect(slotsOf(built, 'u2050.Set_FlightDeck_Testwing')).toEqual(['1:TrainShrike', '2:TrainMantis', '3:TrainComet', '4:TrainShade', '5:TrainTalon', '6:TrainStratos', '7:UpgradeSeekerMissiles', '8:UpgradeAblativeAirframes', '13:Rally', '14:Sell']);
    // the builder is not a producing structure, and its bar changes too: the Rail Battery is gone from the Mason's
    expect(slotsOf(built, 'u2050.Set_Mason_Testwing')).toEqual(['1:BuildFusionPlant', '2:BuildMusterPoint', '3:BuildFoundry', '4:BuildFlightDeck', '5:BuildDepot', '6:BuildDropPad', '7:BuildOpsCenter', '8:BuildInterceptor', '9:BuildOrbitalLance', '10:BuildRelayPylon', '11:BuildArgentWall', '12:BuildCommandHub']);
    expect(entriesOf(built, 'commandSets').some((s) => s['id'] === 'u2050.Set_Mason_Relaywing')).toBe(false); // nothing to change on the builder's bar
    expect(entriesOf(built, 'commandSets').some((s) => s['id'] === 'u2050.Set_FlightDeck_Relaywing')).toBe(false); // and the Talon is not Relay Wing's
    // an added button is a command of the entry
    expect(entriesOf(built, 'commands').find((c) => c['id'] === 'u2050.Cmd_TrainTalon')).toMatchObject({ action: 'unitBuild', object: 'u2050.Talon' });
    const swap = (id: string, key: string): Any => (objectOf(built, id).components as Any[]).find((c) => c.key === key) as Any;
    expect(swap('u2050.Foundry', 'general.testwing.commandSet')).toMatchObject({ type: 'upgrade.commandSet', config: { triggeredBy: ['u2050.Upgrade_GeneralTestwing'], commandSet: 'u2050.Set_Foundry_Testwing', commandSetAlt: null, triggerAlt: null } });
    expect(swap('u2050.Foundry', 'general.relaywing.commandSet').config.commandSet).toBe('u2050.Set_Foundry_Relaywing');
    expect(swap('u2050.Mason', 'general.testwing.commandSet').config.commandSet).toBe('u2050.Set_Mason_Testwing');
    expect(objectOf(built, 'u2050.Foundry').commandSet).toBe('u2050.Set_Foundry');
    expect((objectOf(built, 'u2050.CommandHub').components as Any[]).some((c) => c.type === 'upgrade.commandSet' && String(c.key).startsWith('general.'))).toBe(false); // the Firewall swap (hacking-roster B8) is the only swap on it
  });

  it('adds the health as one upgrade.maxHealth module per aircraft the general tilts (the Ferry harvester is left out), and the factory\'s batch size', () => {
    const { built } = test();
    const health = (id: string): Any | undefined => (objectOf(built, id).components as Any[]).find((c) => c.key === 'general.testwing.health.0');
    for (const [id, hp, add] of [['Comet', 300, 45], ['Mantis', 345, 52], ['Shade', 255, 38], ['Shrike', 275, 41], ['Stratos', 300, 45], ['Talon', 150, 23]] as const) {
      expect((objectOf(built, `u2050.${id}`).components as Any[]).find((c) => c.key === 'body')!.config.maxHealth, id).toBe(hp);
      expect(health(`u2050.${id}`), id).toMatchObject({ type: 'upgrade.maxHealth', config: { triggeredBy: ['u2050.Upgrade_GeneralTestwing'], addMaxHealth: add, changeType: 'preserveRatio' } });
    }
    for (const id of ['Ferry', 'Sabre', 'Interceptor', 'ShadeMunition']) expect(health(`u2050.${id}`), id).toBeUndefined();
    const production = (objectOf(built, 'u2050.FlightDeck').components as Any[]).find((c) => c.type === 'production')!;
    expect(production.config.quantityModifiers).toEqual([{ object: 'u2050.Talon', quantity: 2 }]);
    // and the general's own mapping from the file's grants: the Relay Pylon's look, triggered by the general's upgrade
    expect((objectOf(built, 'u2050.RelayPylon').components as Any[]).find((c) => c.key === 'up.GeneralTestwing.0')).toMatchObject({ type: 'upgrade.modelCondition', config: { triggeredBy: ['u2050.Upgrade_GeneralTestwing'], conditionFlag: 'user1' } });
  });

  it('gates a card unit on its own science as well as its general: Science_Unit_<Entry>, cost 0, not intrinsic, bought by nothing, in the rules and the pack validator', () => {
    const { built } = test();
    const science = entriesOf(built, 'sciences').filter((x) => String(x['id']).startsWith('u2050.Science_Unit_')).sort((a, b) => String(a['id']).localeCompare(String(b['id'])));
    expect(science).toEqual([
      { id: 'u2050.Science_Unit_Canopy', label: 'Canopy (card)', prerequisites: [], purchaseCost: 0, grantable: false, unmapped: [] },
      { id: 'u2050.Science_Unit_Rookery', label: 'Rookery (card)', prerequisites: [], purchaseCost: 0, grantable: false, unmapped: [] },
      { id: 'u2050.Science_Unit_Stratos', label: 'Stratos (card)', prerequisites: [], purchaseCost: 0, grantable: false, unmapped: [] },
    ]); // Talon is from the start
    const argent = entriesOf(built, 'factions').find((f) => f['id'] === 'u2050.FactionArgent') as Any;
    expect(argent.intrinsicSciences).not.toContain('u2050.Science_Unit_Rookery');
    for (const set of argent.purchaseScienceSets as Any[]) expect(JSON.stringify(entriesOf(built, 'commandSets').find((c) => c['id'] === set.commandSet))).not.toContain('Science_Unit_');
    expect(entriesOf(built, 'commands').some((c) => JSON.stringify(c).includes('Science_Unit_'))).toBe(false);
    // nothing but the three card units (Canopy, Rookery, Stratos) asks for it, and a start unit does not wait for a science
    const askers = entriesOf(built, 'objects').filter((o) => JSON.stringify(o['prerequisites']).includes('Science_Unit_')).map((o) => o['id']);
    expect(askers.sort()).toEqual(['u2050.Canopy', 'u2050.Rookery', 'u2050.Stratos']);
    expect(objectOf(built, 'u2050.Talon').prerequisites).not.toContainEqual(expect.objectContaining({ science: expect.anything() }));
  });

  it('is in FactionDef.generals with the faction\'s own ladder until its cards exist, and Standard (no entry) is the faction alone', () => {
    const { built } = test();
    const argent = entriesOf(built, 'factions').find((f) => f['id'] === 'u2050.FactionArgent') as Any;
    expect(argent.generals).toEqual([
      { id: 'u2050.GeneralTestwing', label: 'Test Wing', upgrade: 'u2050.Upgrade_GeneralTestwing', purchaseScienceSets: argent.purchaseScienceSets },
      { id: 'u2050.GeneralRelaywing', label: 'Relay Wing', upgrade: 'u2050.Upgrade_GeneralRelaywing', purchaseScienceSets: argent.purchaseScienceSets },
    ]);
    expect(argent.purchaseScienceSets).toEqual([]); // Argent's own ladder is `ladders` of generals.json (the document has no promotion rows now), and this test file has none: a general with no ladder of its own takes the faction's, here none
    for (const f of entriesOf(built, 'factions')) if (f['id'] !== 'u2050.FactionArgent') expect((f as Any).generals, String(f['id'])).toBeUndefined();
  });

  it('has the words: general.<key>.name, .tagline and .desc, and the upgrade\'s name and tip', () => {
    const { models, built } = test();
    const strings = new Map(buildStrings(models, built.labels).strings.map((s) => [s.key, s.value]));
    expect(strings.get('general.testwing.name')).toBe('Test Wing');
    expect(strings.get('general.testwing.tagline')).toBe('A general for the tests');
    expect(strings.get('general.testwing.desc')).toBe('Adds the Talon, the Stratos and the Rookery, removes the Vigil, the Needle and the Rail Battery.');
    expect(strings.get('u2050.upgrade_generaltestwing.name')).toBe('Test Wing');
    expect(strings.get('u2050.upgrade_generalrelaywing.desc')).toBe('Another one');
    expect(strings.get('u2050.cmd_traintalon.label')).toBe('Talon');
  });

  it('writes the lobby manifest line and the manifest agrees with the rules: the faction id, the label and an upgrade the rules have', () => {
    const { models, built, file } = test();
    const manifest = generalManifest(file, models);
    expect(manifest).toEqual([
      { key: 'testwing', faction: 'u2050.FactionArgent', label: 'Test Wing', upgrade: 'u2050.Upgrade_GeneralTestwing' },
      { key: 'relaywing', faction: 'u2050.FactionArgent', label: 'Relay Wing', upgrade: 'u2050.Upgrade_GeneralRelaywing' },
    ]);
    const factions = entriesOf(built, 'factions') as Any[];
    for (const m of manifest) {
      const g = (factions.find((f) => f['id'] === m.faction)!.generals as Any[]).find((x) => x.upgrade === m.upgrade);
      expect(g, m.key).toMatchObject({ label: m.label });
      expect(entriesOf(built, 'upgrades').find((u) => u['id'] === m.upgrade)).toMatchObject({ type: 'player' });
    }
  });

  it('passes the pack validator, and the finished rules hold together (the upgrade and the sets exist)', () => {
    const { built } = test();
    for (const [kind, doc] of Object.entries(built.files)) {
      const r = validateRulesFileV6(doc);
      expect(r.ok ? [] : r.errors.slice(0, 3), kind).toEqual([]);
    }
    expect(generalProblems(built.files)).toEqual([]);
  });
});

describe('what the build refuses', () => {
  it('an unknown tilt key, an unknown factor, a nonsense change, a reserved or repeated key, and a card list this file does not take yet', () => {
    const tilt = (t: Any): Any => general({ tilt: t });
    expect(() => parseGeneralsFile({ schema: 'gen.generals/0', generals: [tilt({ armour: [{ kinds: ['vehicle'], percent: 10 }] })] })).toThrow(/unknown tilt key "armour"/);
    expect(() => parseGeneralsFile({ schema: 'gen.generals/0', generals: [tilt({ factors: { 'air.refuel': 1.2 } })] })).toThrow(/unknown factor "air.refuel"/);
    expect(() => parseGeneralsFile({ schema: 'gen.generals/0', generals: [tilt({ factors: { 'air.rearm': 0 } })] })).toThrow(/positive number/);
    expect(() => parseGeneralsFile({ schema: 'gen.generals/0', generals: [tilt({ cost: [{ percent: 10 }] })] })).toThrow(/selects nothing/);
    expect(() => parseGeneralsFile({ schema: 'gen.generals/0', generals: [tilt({ cost: [{ kinds: ['vehicle'], percent: 0 }] })] })).toThrow(/percent is a number other than 0/);
    expect(() => parseGeneralsFile({ schema: 'gen.generals/0', generals: [tilt({ quantity: { talon: 1 } })] })).toThrow(/whole number of 2 or more/);
    expect(() => parseGeneralsFile({ schema: 'gen.generals/0', generals: [general({ key: 'standard' })] })).toThrow(/reserved key/);
    expect(() => parseGeneralsFile({ schema: 'gen.generals/0', generals: [general({}), general({})] })).toThrow(/duplicate key/);
    expect(() => parseGeneralsFile({ schema: 'gen.generals/0', generals: [general({ cards: {} })] })).toThrow(/unknown key "cards"/);
    expect(() => parseGeneralsFile({ schema: 'gen.generals/0', generals: [general({ faction: 'zeta' })] })).toThrow(/faction must be one of/);
  });

  it('an unknown tilt key in an otherwise good general fails the build', () => {
    expect(() => build({ schema: 'gen.generals/0', generals: [clone({ ...TESTWING, tilt: { ...TESTWING.tilt, armour: [] } })] })).toThrow(/unknown tilt key "armour"/);
  });

  it('an entry the faction document does not have (unless the add waits for it), one that is there but still marked waiting, a role and a removal of something already hidden', () => {
    buildFails({ schema: 'gen.generals/0', generals: [general({ adds: [{ slug: 'zeppelin', from: 'start' }] })] }, /adds "zeppelin", which the faction document does not have/);
    buildFails({ schema: 'gen.generals/0', generals: [general({ adds: [{ slug: 'talon', from: 'start', waitsFor: 'slice X' }] })] }, /"talon" is in the document now: drop its waitsFor/);
    buildFails({ schema: 'gen.generals/0', generals: [general({ adds: [], removes: ['foundry'] })] }, /removes "foundry", a role of the faction/);
    buildFails({ schema: 'gen.generals/0', generals: [general({ adds: [], removes: ['mason'] })] }, /removes "mason", a role of the faction/);
    buildFails({ schema: 'gen.generals/0', generals: [general({ faction: 'fray', adds: [], removes: ['caravan'] })] }, /removes "caravan", which is hidden/);
    buildFails({ schema: 'gen.generals/0', generals: [general({ adds: [{ slug: 'vigil', from: 'start' }], removes: ['vigil'] })] }, /adds and removes "vigil"/);
    buildFails({ schema: 'gen.generals/0', generals: [general({ adds: [], tilt: { quantity: { zeppelin: 2 } } })] }, /tilt.quantity names "zeppelin", which the faction document does not have/);
    buildFails({ schema: 'gen.generals/0', generals: [general({ adds: [], tilt: { health: [{ kinds: ['spaceship'], percent: 10 }] } })] }, /selects no object of argent/);
    buildFails({ schema: 'gen.generals/0', generals: [general({ adds: [], tilt: { cost: [{ objects: ['zeppelin'], percent: 10 }] } })] }, /objects names "zeppelin"/);
  });

  it('an entry two generals add: refused (one { upgrade } prerequisite each would all be required at once, so nobody could build it)', () => {
    buildFails({ schema: 'gen.generals/0', generals: [clone(TESTWING), general({ adds: [{ slug: 'talon', from: 'start' }], removes: [] })] }, /"talon" is added by testwing and broken: an entry is added by one general only/);
  });

  it('a quantity tilt on an entry another general can also build: refused (the batch size belongs to the factory, so it would reach every player)', () => {
    buildFails({ schema: 'gen.generals/0', generals: [clone(TESTWING), general({ adds: [{ slug: 'talon', from: 'start' }], removes: [] })] }, /general testwing \(argent\): tilt.quantity on "talon", which broken can also build/);
  });

  it('an object whose command set a general would swap but which carries an upgrade.commandSet of its own: the swaps would fight', () => {
    buildFails({ schema: 'gen.generals/0', generals: [general({ adds: [{ slug: 'forward-relay', from: 'start' }], removes: [] })] }, /Foundry already has an upgrade.commandSet of its own: the swaps would fight/, (lib) => {
      lib.objects['structure.vehicles']!.components.push('upgrade.commandSet');
    });
  });
});

describe('the Kiln vocabulary: speed, a quantity on an entry the general does not add, presence factors', () => {
  const kind = (over: Any): Any => general({ adds: [], removes: [], ...over });
  it('compiles tilt.speed into one upgrade.speed module per selected object, triggered by the general\'s upgrade', () => {
    const { built } = build({ schema: 'gen.generals/0', generals: [kind({ key: 'slowwing', tilt: { speed: [{ kinds: ['aircraft'], notKinds: ['harvester'], percent: -10 }] } })] });
    const mod = (id: string): Any | undefined => (objectOf(built, id).components as Any[]).find((c) => c.key === 'general.slowwing.speed.0');
    for (const id of ['Comet', 'Talon', 'Mantis']) expect(mod(`u2050.${id}`), id).toMatchObject({ key: 'general.slowwing.speed.0', type: 'upgrade.speed', config: { triggeredBy: ['u2050.Upgrade_GeneralSlowwing'], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, factor: 0.9 } });
    for (const id of ['Ferry', 'Foundry', 'Mason']) expect(mod(`u2050.${id}`), id).toBeUndefined();
  });

  it('compiles tilt.quantity on an entry the general does not add into playerEffects.quantity, and leaves the factory alone', () => {
    const { built } = build({ schema: 'gen.generals/0', generals: [kind({ key: 'levywing', tilt: { quantity: { kite: 3 } } })] });
    const up = entriesOf(built, 'upgrades').find((u) => u['id'] === 'u2050.Upgrade_GeneralLevywing') as Any;
    expect(up.playerEffects).toEqual({ quantity: [{ object: 'u2050.Kite', quantity: 3 }] });
    for (const o of entriesOf(built, 'objects') as Any[]) for (const c of o.components as Any[]) if (c.type === 'production') expect(JSON.stringify(c.config.quantityModifiers ?? []), String(o.id)).not.toContain('Kite');
  });

  it('keeps both: a quantity on an added entry is the factory\'s, one on another entry is the player\'s', () => {
    const { built } = test();
    const up = entriesOf(built, 'upgrades').find((u) => u['id'] === 'u2050.Upgrade_GeneralTestwing') as Any;
    expect(up.playerEffects.quantity).toBeUndefined();
  });

  it('knows the Kiln factors, and takes 0 only for a presence factor', () => {
    const f = (factors: Any): unknown => parseGeneralsFile({ schema: 'gen.generals/0', generals: [kind({ tilt: { factors } })] });
    expect(() => f({ 'heat.armour': 1, 'heat.start': 0.5, 'heat.start.plant': 0.5, 'heat.cap': 1.25, 'heat.bonus': 1.1, 'heat.splash': 0, 'fire.friendlyHeat': 1, 'fire.duration': 2, 'fire.radius': 1.25, 'crawler.train': 0.75 })).not.toThrow();
    expect(() => f({ 'heat.cap': 0 })).toThrow(/positive number/);
    expect(() => f({ 'heat.armour': 0 })).toThrow(/positive number/);
    expect(() => f({ 'heat.splash': -1 })).toThrow(/positive number/);
    expect(() => f({ 'heat.warmth': 1 })).toThrow(/unknown factor "heat.warmth"/);
  });

  it('still refuses an unknown tilt key and a speed change that selects nothing', () => {
    expect(() => parseGeneralsFile({ schema: 'gen.generals/0', generals: [kind({ tilt: { armour: [] } })] })).toThrow(/unknown tilt key "armour"/);
    expect(() => parseGeneralsFile({ schema: 'gen.generals/0', generals: [kind({ tilt: { speed: [{ percent: -10 }] } })] })).toThrow(/selects nothing/);
  });
});

describe('what the finished rules must hold (the pack validator does not check these)', () => {
  const files = (): BuiltRules['files'] => clone(test().built.files);

  it('a general whose upgrade is missing, whose upgrade is not a player upgrade, or whose ladder names a set that is not there', () => {
    let f = files();
    f['upgrades']!.entries = f['upgrades']!.entries.filter((u) => u['id'] !== 'u2050.Upgrade_GeneralTestwing');
    expect(generalProblems(f)).toContain('u2050.FactionArgent general u2050.GeneralTestwing: its upgrade u2050.Upgrade_GeneralTestwing is not in the rules');
    f = files();
    (f['upgrades']!.entries.find((u) => u['id'] === 'u2050.Upgrade_GeneralTestwing') as Any).type = 'object';
    expect(generalProblems(f)).toContain('u2050.FactionArgent general u2050.GeneralTestwing: u2050.Upgrade_GeneralTestwing is not a player upgrade');
    f = files();
    (((f['factions']!.entries.find((x) => x['id'] === 'u2050.FactionArgent') as Any).generals as Any[])[0]!.purchaseScienceSets as Any[]).push({ rank: 2, commandSet: 'u2050.Set_Nowhere' }); // the test file has no ladder, so the general has no set yet
    expect(generalProblems(f)).toContain('u2050.FactionArgent general u2050.GeneralTestwing: its promotion set u2050.Set_Nowhere is not in the rules');
  });

  it('a swap that names a command set that does not exist, and a prerequisite on an upgrade that does not exist', () => {
    let f = files();
    f['commandSets']!.entries = f['commandSets']!.entries.filter((s) => s['id'] !== 'u2050.Set_Foundry_Testwing');
    expect(generalProblems(f)).toContain('u2050.Foundry: its general swap names the command set u2050.Set_Foundry_Testwing, which is not in the rules');
    f = files();
    ((f['objects']!.entries.find((o) => o['id'] === 'u2050.Vigil') as Any).prerequisites as Any[]).push({ withoutUpgrade: 'u2050.Upgrade_GeneralGhost' });
    expect(generalProblems(f)).toContain('u2050.Vigil: its withoutUpgrade prerequisite u2050.Upgrade_GeneralGhost is not in the rules');
  });

  it('a cost effect is allowed on a general\'s upgrade and on a trait a card grants (refunds use the price paid), refused on an upgrade bought at a structure', () => {
    const withCard = (effects: Any): BuiltRules['files'] => {
      const f = files();
      f['upgrades']!.entries.push({ id: 'u2050.Upgrade_TraitExample', label: 'Trait', type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, unmapped: [], playerEffects: effects });
      f['sciences']!.entries.push({ id: 'u2050.Science_CardExample', label: 'Card', prerequisites: [], purchaseCost: 1, grantable: true, grantsUpgrades: ['u2050.Upgrade_TraitExample'], unmapped: [] });
      return f;
    };
    // a trait card (grantsUpgrades) with a price change
    expect(generalProblems(withCard({ cost: [{ kinds: ['vehicle'], percent: -10 }] }))).toEqual([]);
    // the same price change on an upgrade bought at a structure, with no card at all
    const bought = files();
    bought['upgrades']!.entries.push({ id: 'u2050.Upgrade_BoughtExample', label: 'Bought', type: 'player', cost: { money: 500, buildTimeSec: 10 }, builtin: false, unmapped: [], playerEffects: { cost: [{ objects: ['u2050.Sabre'], percent: 5 }] } });
    expect(generalProblems(bought)).toEqual(['u2050.Upgrade_BoughtExample: a cost effect may only hang on a general\'s own upgrade or a trait a card grants, never on one bought or granted by a power']);
    // what a card may do: a build time, a factor (neither changes what a queued unit was paid)
    expect(generalProblems(withCard({ buildTime: [{ kinds: ['vehicle'], percent: -10 }], factors: { 'mesh.reach': 1.1 } }))).toEqual([]);
    // and a card may not hand out a general's own upgrade
    const grantsGeneral = files();
    grantsGeneral['sciences']!.entries.push({ id: 'u2050.Science_CardGeneral', label: 'Card', prerequisites: [], purchaseCost: 1, grantable: true, grantsUpgrades: ['u2050.Upgrade_GeneralTestwing'], unmapped: [] });
    expect(generalProblems(grantsGeneral)).toEqual(['u2050.Science_CardGeneral: a science may not grant the general upgrade u2050.Upgrade_GeneralTestwing']);
  });
});

describe('the shipped generals.json, the manifest and the committed rules', () => {
  it('generals.json is read, and the 2050 manifest\'s setup.generals is what it and the rules say (key, faction id, label, upgrade)', () => {
    const { models } = toolchain();
    const file = loadGenerals(REPO);
    const manifest = (JSON.parse(readFileSync(join(REPO, 'content/games/2050.json'), 'utf8')).setup as Any).generals ?? [];
    expect(manifest).toEqual(generalManifest(file, models));
    const committed = JSON.parse(readFileSync(join(REPO, 'content/packs/u2050-rules/rules/upgrades.json'), 'utf8')).entries as Any[];
    for (const m of manifest as Any[]) expect(committed.find((u) => u.id === m.upgrade), m.key).toMatchObject({ type: 'player', builtin: true });
  });

  it('Zero Hour and the test game have no generals in their manifests', () => {
    for (const game of ['zh', 'test-native']) expect(((JSON.parse(readFileSync(join(REPO, `content/games/${game}.json`), 'utf8')).setup as Any | undefined) ?? {}).generals).toBeUndefined();
  });
});

describe('the War Factory objective drop (N12b audit)', () => {
  it('no general is dropped a unit it gives up: each general\'s group (its own byGeneral entry, else the faction default) holds no removed unit', () => {
    const { models } = toolchain();
    const file = loadGenerals(REPO);
    const objects = JSON.parse(readFileSync(join(REPO, 'content/packs/u2050-rules/rules/objects.json'), 'utf8')).entries as Any[];
    const factory = objects.find((o) => o.id === 'u2050.obj.WarFactory') as Any;
    const spawns = (factory.components as Any[]).find((c) => c.config?.spawns !== undefined)!.config.spawns as Any[];
    expect(spawns.length).toBe(4);
    let checked = 0;
    for (const g of file.generals) {
      const model = models.find((m) => m.slug === g.faction)!;
      const spawn = spawns.find((x) => x.faction === model.id) as Any;
      const own = (spawn.byGeneral as Any[]).find((b) => b.general === generalUpgradeIdOf(g.key));
      const templates = ((own?.groups ?? spawn.default) as Any[]).map((x) => x.template as string);
      const removed = g.removes.map((slug) => model.bySlug.get(slug)!.id);
      expect(removed.length, g.key).toBeGreaterThan(0);
      expect(templates.filter((t) => removed.includes(t)), `${g.key} is dropped a unit it removed`).toEqual([]);
      checked++;
    }
    expect(checked).toBe(12);
  });
});
