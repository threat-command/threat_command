// The gen.rules/3 validators (Milestone 6 plan sections 6.4 and 7.3): the schema-3 envelope, the converter seam from schema 2,
// the `skirmishAi` kind with its compiled script vocabulary, the AIData and vision keys of `gameData`, and the M6 component
// descriptors. Every earlier version stays valid: schema 1 and 2 files still validate through `validateRulesFile`.
import { describe, expect, it } from 'vitest';
import {
  AI_CMP_VALUES, DEFAULT_AI_DATA_V3, DEFAULT_VISION_V3, ENTRY_SHAPE_V3, RULES_KINDS, RULES_KINDS_V2, RULES_KINDS_V3, RULES_SCHEMA_V2, RULES_SCHEMA_V3,
  upgradeRulesFileV2, validateRulesFile, validateRulesFileV3,
} from '../src/validateRules';
import { COMPONENT_CONFIG_DESCRIPTORS_V3, SIM_COMPONENT_TYPES_V3, isSimComponentTypeV3, validateComponentConfigV3 } from '../src/simComponentsV3';
import { DOCTRINE_FEATURES_V6 } from '../src/rules';
import type { RulesFileV2 } from '../src/rules';
import { clone, rulesFile } from './samples';

type Doc = Record<string, any>;

const point = { x: 0, y: 0, z: 0 };
const step = {
  kind: 'createObject', objects: ['zh.Tank'], count: 1, disposition: ['onGroundAligned'], dispositionIntensity: 0, offset: point, minHealthPercent: 100,
  maxHealthPercent: 100, minLifetimeMs: 0, maxLifetimeMs: 0, containInsideSourceObject: false, inheritsVeterancy: false, skipIfSignificantlyAirborne: false,
  requiresLivePlayer: false, preserveLayer: true, invulnerableTimeMs: 0, spreadFormation: false,
  force: { minMagnitude: 0, maxMagnitude: 0, minPitchDeg: 0, maxPitchDeg: 0 }, spinRateDegPerSec: -1, yawRateDegPerSec: -1, rollRateDegPerSec: -1,
  pitchRateDegPerSec: -1, orientInForceDirection: false, formation: { minDistanceA: 0, minDistanceB: 0, maxDistance: 0 }, putInContainer: null,
  ignorePrimaryObstacle: false, diesOnBadLand: false,
};
const NATIVES = {
  buildCompletion: 'appearsAtRallyPoint', isForbidden: false, isPrerequisite: false, isBridge: false, factoryExitWidth: 0, factoryExtraBibWidth: 0,
  maxSimultaneousOfType: 0, maxSimultaneousBySuperweaponRule: false, maxSimultaneousLinkKey: null, fence: null, skillPointValue: null, enterGuard: false, hijackGuard: false,
};

/** The v1 sample file of a kind lifted to schema 2 (what the converter reads). */
function v2(kind: string): Doc {
  const f = clone(rulesFile(kind as never)) as Doc;
  f.schema = RULES_SCHEMA_V2;
  if (kind === 'objects') {
    f.entries = f.entries.map((e: Doc) => {
      const { components, unmapped, ...head } = e;
      return { ...head, ...NATIVES, components, unmapped };
    });
  } else if (kind === 'objectCreationLists') {
    f.entries = f.entries.map((e: Doc) => ({ id: e.id, steps: [step], unmapped: e.unmapped }));
  } else if (kind === 'gameData') {
    f.entries = f.entries.map((e: Doc) => {
      const { unmapped, ...head } = e;
      return {
        ...head, valuePerSupplyBox: 75, buildSpeed: 1, minDistFromEdgeOfMapForBuild: 30, supplyBuildBorder: 20, allowedHeightVariationForBuilding: 10,
        minLowEnergyProductionSpeed: 0.5, maxLowEnergyProductionSpeed: 0.8, lowEnergyPenaltyModifier: 1, multipleFactory: 1, refundPercent: 50, sellPercentage: 50,
        ranks: [{ level: 1, skillPointsNeeded: 0, sciencesGranted: ['zh.SCIENCE_Rank1'], sciencePurchasePointsGranted: 1 }], unmapped,
      };
    });
  }
  return f;
}
const crates = (): Doc => ({
  schema: RULES_SCHEMA_V2, kind: 'crates',
  entries: [{ id: 'zh.CrateData', creationChance: 0.75, veterancyLevel: 'elite', killedByType: [], killerScience: null, ownedByMaker: false, crates: [{ object: 'zh.Crate', weight: 1 }], unmapped: [] }],
});
const v2File = (kind: string): RulesFileV2 => (kind === 'crates' ? crates() : v2(kind)) as RulesFileV2;

const script = (over: Doc = {}): Doc => ({
  name: 'Power plant', active: true, oneShot: false, difficulties: ['easy', 'normal'], subroutine: false, delaySeconds: 2,
  when: [[{ kind: 'builtByPlayer', args: ['zh.AmericaCommandCenter', { cmp: 'ge' }, 1] }]],
  then: [{ kind: 'buildBuilding', args: ['zh.AmericaPowerPlant'] }],
  otherwise: [],
  ...over,
});
const skirmishAi = (): Doc => ({
  schema: RULES_SCHEMA_V3, kind: 'skirmishAi',
  entries: [{
    id: 'zh.FactionAmerica',
    sideInfo: { gatherers: { easy: 2, normal: 2, hard: 2 }, baseDefense: 'zh.AmericaPatriotBattery', skillSets: [['zh.SCIENCE_A']] },
    buildList: [{ template: 'zh.AmericaCommandCenter', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true }],
    teams: [{
      name: 'USA N 1ST Wave Rangers', units: [{ template: 'zh.AmericaInfantryRanger', min: 2, max: 3 }], priority: 5, successIncrease: 1, failureDecrease: 1,
      maxInstances: 2, productionCondition: 'Power plant', onCreate: null, genericHooks: ['Power plant'], initialIdleFrames: 0, autoReinforce: false,
      recruitable: true, executeActionsOnCreate: false, aggressiveness: 0,
      onDestroyed: null, onIdle: null, enemySighted: null, allClear: null, onUnitDestroyed: null, attackCommonTarget: false, destroyedThreshold: 1, singleton: false,
    }],
    scripts: [script(), script({ name: 'Zone', when: [[{ kind: 'teamInsideArea', args: [{ team: 'this' }, { area: 'myInner' }, { area: { map: 'CombatZone' } }, { player: { named: 'SkirmishChina' } }] }]] })],
    objectLists: [{ name: 'Tanks', templates: ['zh.AmericaTankCrusader'] }],
    attackPrioritySets: [{ name: 'Base', defaultPriority: 1, entries: [{ template: 'zh.AmericaPowerPlant', priority: 3 }] }],
    unsupported: [{ kind: 'skirmishFireSpecialPower', scripts: 20 }],
    unmapped: [],
  }],
});

describe('gen.rules/3 vocabulary', () => {
  it('has the thirteen v2 kinds plus skirmishAi, each with an entry shape', () => {
    expect(RULES_KINDS_V3).toEqual([...RULES_KINDS_V2, 'skirmishAi']);
    expect(Object.keys(ENTRY_SHAPE_V3).sort()).toEqual([...RULES_KINDS_V3].sort());
  });
});

describe('converter seam: gen.rules/2 reads as gen.rules/3', () => {
  for (const kind of RULES_KINDS_V2) {
    it(`a schema-2 ${kind} file upgrades to a valid schema-3 file`, () => {
      const up = upgradeRulesFileV2(v2File(kind));
      expect(up.schema).toBe(RULES_SCHEMA_V3);
      const r = validateRulesFileV3(up);
      expect(r.ok, JSON.stringify(r.errors)).toBe(true);
      expect(validateRulesFile(up).ok).toBe(true); // the dispatching entry point accepts it too
    });
  }

  it('gameData gains the stock AIData and vision values, and nothing else changes', () => {
    const v2gd = v2File('gameData');
    const up = upgradeRulesFileV2(v2gd);
    const e = up.entries[0] as Doc;
    expect(e.aiData).toEqual(DEFAULT_AI_DATA_V3);
    expect(e.vision).toEqual(DEFAULT_VISION_V3);
    const { aiData, vision, ...rest } = e;
    expect(aiData).toBeDefined();
    expect(vision).toBeDefined();
    expect(rest).toEqual((v2gd.entries[0] as Doc));
  });

  it('the stock defaults are the values of plan 3.1 and 3.5', () => {
    expect(DEFAULT_AI_DATA_V3).toMatchObject({
      structureSeconds: 0, teamSeconds: 10, wealthy: 7000, poor: 2000, structuresWealthyRate: 2, structuresPoorRate: 0.6, teamResourcesToStart: 0.1,
      maxRecruitRadius: 500, skirmishBaseDefenseExtraDistance: 150, rotateSkirmishBases: false, supplyCenterSafeRadius: 300, rebuildDelaySeconds: 30,
      dozerBoredRadiusModifier: 2, crushesInfantry: true,
    });
    expect(DEFAULT_VISION_V3).toEqual({ unlookPersistDurationMs: 5000, fogAlpha: 127, shroudAlpha: 0, shroudColor: [255, 255, 255] });
  });

  it('the upgrade does not mutate its input and the defaults are copies', () => {
    const before = JSON.stringify(v2File('gameData'));
    const input = v2File('gameData');
    const up = upgradeRulesFileV2(input);
    expect(JSON.stringify(input)).toBe(before);
    (up.entries[0] as Doc).vision.shroudColor[0] = 0;
    expect(DEFAULT_VISION_V3.shroudColor[0]).toBe(255);
  });

  it('earlier schemas stay valid: schema 1 and schema 2 files still validate', () => {
    for (const kind of RULES_KINDS) expect(validateRulesFile(rulesFile(kind)).ok, kind).toBe(true);
    for (const kind of RULES_KINDS_V2) expect(validateRulesFile(v2File(kind)).ok, kind).toBe(true);
  });

  it('a v2 object whose Milestone 6 module still has the empty config of a pack made before its mapper is not valid at schema 3 (the v3 mappers fill it)', () => {
    const up = upgradeRulesFileV2(v2File('objects')) as unknown as Doc;
    up.entries[0].components.push({ key: 'm6', type: 'flammable', config: {}, unmapped: [] });
    const r = validateRulesFileV3(up);
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.path.endsWith('.config.aflameDurationMs') && e.message === 'missing')).toBe(true);
    // ... while the same file is a valid schema-2 file, which is how every earlier pack stays valid
    up.schema = RULES_SCHEMA_V2;
    expect(validateRulesFile(up).ok).toBe(true);
  });

  it('a schema-2 gameData entry is not a valid schema-3 entry (aiData and vision are required)', () => {
    const f = clone(v2File('gameData')) as Doc;
    f.schema = RULES_SCHEMA_V3;
    const r = validateRulesFileV3(f);
    expect(r.ok).toBe(false);
    expect(r.errors.map((e) => e.path)).toEqual(expect.arrayContaining(['$.entries[0].aiData', '$.entries[0].vision']));
  });
});

describe('skirmishAi entries', () => {
  const check = (d: Doc) => validateRulesFileV3(d);
  const rejected = (mutate: (d: Doc) => void, path: string, part?: string): void => {
    const d = clone(skirmishAi());
    mutate(d);
    const r = check(d);
    expect(r.ok, JSON.stringify(r.errors)).toBe(false);
    const hit = r.errors.find((e) => e.path === path);
    expect(hit, JSON.stringify(r.errors)).toBeDefined();
    if (part) expect(hit?.message).toContain(part);
  };

  it('a complete entry validates through both entry points', () => {
    expect(check(skirmishAi()).errors).toEqual([]);
    expect(validateRulesFile(skirmishAi()).ok).toBe(true);
  });

  it('the doctrine block of a 2050 plan (docs/plans/2050-ai-roster.md): optional, a list of the six features, nothing else', () => {
    const d = clone(skirmishAi());
    expect(d.entries[0].doctrine).toBeUndefined(); // a plan without it (every Zero Hour plan) is valid
    for (const features of [[], ['ledger'], [...DOCTRINE_FEATURES_V6]]) {
      d.entries[0].doctrine = { features };
      expect(check(d).errors, features.join()).toEqual([]);
    }
    rejected((x) => (x.entries[0].doctrine = { features: ['clairvoyance'] }), '$.entries[0].doctrine.features[0]', 'expected one of');
    rejected((x) => (x.entries[0].doctrine = {}), '$.entries[0].doctrine.features');
    rejected((x) => (x.entries[0].doctrine = { features: [], style: 'turtle' }), '$.entries[0].doctrine.style');
    expect(DOCTRINE_FEATURES_V6).toEqual(['ledger', 'composition', 'abilities', 'powers', 'purchases', 'support']);
  });

  it('every comparison word of the vocabulary is accepted and an unknown one is not', () => {
    for (const cmp of AI_CMP_VALUES) {
      const d = clone(skirmishAi());
      d.entries[0].scripts[0].when[0][0].args[1] = { cmp };
      expect(check(d).ok, cmp).toBe(true);
    }
    rejected((d) => (d.entries[0].scripts[0].when[0][0].args[1] = { cmp: 'gte' }), '$.entries[0].scripts[0].when[0][0].args[1].cmp');
  });

  it('rejects malformed argument tokens', () => {
    rejected((d) => (d.entries[0].scripts[0].then[0].args[0] = { area: 'middle' }), '$.entries[0].scripts[0].then[0].args[0].area', 'expected one of');
    rejected((d) => (d.entries[0].scripts[0].then[0].args[0] = { cmp: 'lt', area: 'myInner' }), '$.entries[0].scripts[0].then[0].args[0]', 'exactly one key');
    rejected((d) => (d.entries[0].scripts[0].then[0].args[0] = { bogus: 1 }), '$.entries[0].scripts[0].then[0].args[0].bogus', 'unknown token key');
    rejected((d) => (d.entries[0].scripts[0].then[0].args[0] = [1]), '$.entries[0].scripts[0].then[0].args[0]');
    rejected((d) => (d.entries[0].scripts[0].then[0].args[0] = null), '$.entries[0].scripts[0].then[0].args[0]');
  });

  it('rejects an unknown difficulty and a duplicate team', () => {
    rejected((d) => (d.entries[0].scripts[0].difficulties = ['impossible']), '$.entries[0].scripts[0].difficulties[0]');
    rejected((d) => d.entries[0].teams.push(clone(d.entries[0].teams[0])), '$.entries[0].teams', 'duplicate');
  });

  it('accepts what the stock lists contain: a script with no condition group and teams that name scripts the list does not define', () => {
    for (const edit of [
      (d: Doc) => (d.entries[0].scripts[0].when = []),
      (d: Doc) => (d.entries[0].teams[0].productionCondition = 'No such script'),
      (d: Doc) => (d.entries[0].teams[0].genericHooks = ['Nope']),
    ]) {
      const d = clone(skirmishAi());
      edit(d);
      const r = validateRulesFile(d);
      expect(r.ok, JSON.stringify(r.errors)).toBe(true);
    }
  });

  it('rejects a missing, an unknown and a mistyped key', () => {
    rejected((d) => delete d.entries[0].sideInfo, '$.entries[0].sideInfo', 'missing required key');
    rejected((d) => (d.entries[0].extra = 1), '$.entries[0].extra', 'unknown key');
    rejected((d) => (d.entries[0].buildList[0].rebuilds = 1.5), '$.entries[0].buildList[0].rebuilds', 'integer');
  });

  it('rejects a skirmishAi entry in a schema-2 file (the kind is new at 3)', () => {
    const d = clone(skirmishAi());
    d.schema = RULES_SCHEMA_V2;
    expect(validateRulesFile(d).ok).toBe(false);
  });
});

describe('M6 component configs inside an object entry', () => {
  function objectWith(type: string, config: unknown): Doc {
    const f = upgradeRulesFileV2(v2File('objects')) as unknown as Doc;
    f.entries[0].components.push({ key: 'm6', type, config, unmapped: [] });
    return f;
  }
  const valid: Record<string, Doc> = {
    'parkingPlace': {
      numRows: 2, numCols: 2, hasRunways: true, approachHeight: 50, landingDeckHeightOffset: 0, healAmountPerSec: 10, parkInHangars: true, heliPad: null,
      runways: [{ start: point, end: { x: 100, y: 0, z: 0 } }], slots: [{ hangar: point, parking: point, prep: point, runway: 0 }],
    },
    'horde': { updateRateMs: 1000, kindOf: ['infantry'], minCount: 5, radius: 30, alliesOnly: true, exactMatch: false, rubOffRadius: 60, bonusCondition: 'horde', allowedNationalism: true },
    'squish': {},
    'onCreate.lockWeapon': { slotToLock: 'secondary' },
  };

  it('a valid parkingPlace, horde, squish and lockWeapon config validates', () => {
    for (const [type, config] of Object.entries(valid)) {
      const r = validateRulesFileV3(objectWith(type, config));
      expect(r.ok, `${type}: ${JSON.stringify(r.errors)}`).toBe(true);
    }
  });

  it('a wrong config is rejected with the path to the field', () => {
    const r = validateRulesFileV3(objectWith('horde', { ...valid.horde, radius: 'wide' }));
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.path.endsWith('.config.radius'))).toBe(true);
  });

  it('an M6 type is not constrained at schema 2 (the validator there does not know it)', () => {
    const f = objectWith('horde', { anything: true });
    f.schema = RULES_SCHEMA_V2;
    expect(validateRulesFile(f).ok).toBe(true);
  });
});

describe('M6 component descriptors', () => {
  it('there is a descriptor for every M6 type and none for anything else', () => {
    expect(Object.keys(COMPONENT_CONFIG_DESCRIPTORS_V3).sort()).toEqual([...SIM_COMPONENT_TYPES_V3].sort());
    expect(SIM_COMPONENT_TYPES_V3.length).toBe(15);
    expect(isSimComponentTypeV3('horde')).toBe(true);
    expect(isSimComponentTypeV3('production')).toBe(false);
  });

  it('an unknown type or a non-object config is reported, not thrown', () => {
    expect(validateComponentConfigV3('production', {}).ok).toBe(false);
    expect(validateComponentConfigV3('horde', null).ok).toBe(false);
    expect(validateComponentConfigV3('horde', []).ok).toBe(false);
  });

  it('squish takes no fields and rejects extras; stealth carries the upgrade-mux fields', () => {
    expect(validateComponentConfigV3('squish', {}).ok).toBe(true);
    expect(validateComponentConfigV3('squish', { level: 1 }).ok).toBe(false);
    const stealth = {
      triggeredBy: [], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, stealthDelayMs: 2000, stealthForbiddenConditions: ['attacking'],
      moveThresholdSpeed: 3, innateStealth: false, orderIdleEnemiesToAttackMeUponReveal: false, friendlyOpacityMin: 50, friendlyOpacityMax: 100, pulseFrequencyMs: 500, disguiseFx: null,
      disguiseRevealFx: null, disguiseTransitionTimeMs: 2000, disguiseRevealTransitionTimeMs: 1000, disguisesAsTeam: false, revealDistanceFromTarget: 100,
      grantedBySpecialPower: true, hintDetectableConditions: [], useRiderStealth: false, enemyDetectionEvaEvent: null, ownDetectionEvaEvent: null,
    };
    expect(validateComponentConfigV3('stealth', stealth).ok).toBe(true);
    const { triggeredBy, ...missing } = stealth;
    expect(triggeredBy).toEqual([]);
    expect(validateComponentConfigV3('stealth', missing).ok).toBe(false);
  });
});
