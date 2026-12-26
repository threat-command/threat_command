// The gen.rules/2 validators (Milestone 5 plan section 7 item 1): one valid file per kind, and the rejections that matter:
// the schema-2 envelope, the object natives, M5 component configs against their descriptors, the tagged creation list steps,
// ranks numbered in order, the `crates` kind, and the widened kind lists of provenance and the skin leftovers.
import { describe, expect, it } from 'vitest';
import { ENTRY_SHAPE_V2, RULES_KINDS, RULES_KINDS_V2, RULES_SCHEMA_V2, validateProvenance, validateRulesFile, validateRulesFileV2, validateSkinUnmapped } from '../src/validateRules';
import type { ValidationResult } from '../src/validate';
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

/** The v1 sample file of a kind, lifted to schema 2: the entries get what changed. */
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
        ranks: [{ level: 1, skillPointsNeeded: 0, sciencesGranted: ['zh.SCIENCE_Rank1'], sciencePurchasePointsGranted: 1 }, { level: 2, skillPointsNeeded: 800, sciencesGranted: [], sciencePurchasePointsGranted: 1 }],
        unmapped,
      };
    });
  }
  return f;
}
const crates = (): Doc => ({
  schema: RULES_SCHEMA_V2, kind: 'crates',
  entries: [{ id: 'zh.EliteTankCrateData', creationChance: 0.75, veterancyLevel: 'elite', killedByType: [], killerScience: null, ownedByMaker: false, crates: [{ object: 'zh.1000DollarCrate', weight: 0.75 }], unmapped: [] }],
});

const check = (v: unknown): ValidationResult<unknown> => validateRulesFile(v);
function rejected(doc: Doc, mutate: (d: Doc) => void, path: string, part?: string): void {
  const d = clone(doc) as Doc;
  mutate(d);
  const r = check(d);
  expect(r.ok, JSON.stringify(r.errors)).toBe(false);
  const hit = r.errors.find((e) => e.path === path);
  expect(hit, `errors: ${JSON.stringify(r.errors)}`).toBeDefined();
  if (part) expect(hit?.message).toContain(part);
}

describe('kinds and shapes', () => {
  it('schema 2 has the twelve kinds of schema 1 plus crates, in that order; every kind has an entry shape', () => {
    expect(RULES_KINDS_V2).toEqual([...RULES_KINDS, 'crates']);
    expect(Object.keys(ENTRY_SHAPE_V2).sort()).toEqual([...RULES_KINDS_V2].sort());
  });
});

describe('validateRulesFile accepts a valid schema-2 file of every kind (it dispatches on the schema field)', () => {
  for (const kind of RULES_KINDS) {
    it(kind, () => {
      const f = v2(kind);
      expect(f.entries.length).toBeGreaterThan(0);
      expect(check(f)).toMatchObject({ ok: true, errors: [] });
      expect(validateRulesFileV2(f).ok).toBe(true);
    });
  }
  it('crates', () => {
    expect(check(crates())).toMatchObject({ ok: true, errors: [] });
  });
  it('a schema-1 file is still checked against the schema-1 shapes (a v2 object entry is not a v1 one)', () => {
    const f = v2('objects');
    f.schema = 'gen.rules/1';
    expect(check(f).ok).toBe(false);
  });
  it('rejects crates in a schema-1 file', () => {
    const f = crates();
    f.schema = 'gen.rules/1';
    expect(check(f).ok).toBe(false);
  });
});

describe('objects at schema 2', () => {
  const doc = (): Doc => v2('objects');
  it('requires every native and rejects an unknown one', () => {
    for (const k of Object.keys(NATIVES)) rejected(doc(), (d) => delete d.entries[0][k], `$.entries[0].${k}`, 'missing required key');
    rejected(doc(), (d) => (d.entries[0].extra = 1), '$.entries[0].extra', 'unknown key');
  });
  it('types the natives', () => {
    rejected(doc(), (d) => (d.entries[0].buildCompletion = 'whenever'), '$.entries[0].buildCompletion');
    rejected(doc(), (d) => (d.entries[0].fence = { width: 1 }), '$.entries[0].fence.xOffset', 'missing required key');
    rejected(doc(), (d) => (d.entries[0].skillPointValue = [1, 2, 3]), '$.entries[0].skillPointValue', 'exactly 4 items');
    rejected(doc(), (d) => (d.entries[0].maxSimultaneousOfType = 1.5), '$.entries[0].maxSimultaneousOfType', 'integer');
    expect(check((() => { const d = doc(); d.entries[0].fence = { width: 19, xOffset: 0 }; d.entries[0].skillPointValue = [1, 2, 3, 4]; return d; })()).ok).toBe(true);
  });
  it('checks an M5 component config against its descriptor and an M4 one against its own', () => {
    const d = doc();
    d.entries[0].components = [{ key: 'ModuleTag_P', type: 'production', config: { maxQueueEntries: 9 }, unmapped: [] }];
    const r = check(d);
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => e.path === '$.entries[0].components[0].config.numDoorAnimations' && e.message === 'missing')).toBe(true);
    const ok = doc();
    ok.entries[0].components = [{
      key: 'ModuleTag_P', type: 'production',
      config: { maxQueueEntries: 9, numDoorAnimations: 0, doorOpeningTimeMs: 0, doorWaitOpenTimeMs: 0, doorCloseTimeMs: 0, constructionCompleteDurationMs: 0, quantityModifiers: [], disabledTypesToProcess: ['held'] },
      unmapped: [],
    }];
    expect(check(ok)).toMatchObject({ ok: true });
  });
  it('an M5-looking type outside the list is not constrained', () => {
    const d = doc();
    d.entries[0].components = [{ key: 'ModuleTag_X', type: 'upgrade.stealth', config: {}, unmapped: [{ block: 'Behavior StealthUpgrade ModuleTag_X', entries: ['TriggeredBy Upgrade_A'] }] }];
    expect(check(d).ok).toBe(true);
  });
});

describe('gameData at schema 2', () => {
  const doc = (): Doc => v2('gameData');
  it('requires the economy keys and the ranks', () => {
    for (const k of ['valuePerSupplyBox', 'buildSpeed', 'sellPercentage', 'ranks']) rejected(doc(), (d) => delete d.entries[0][k], `$.entries[0].${k}`, 'missing required key');
  });
  it('ranks are numbered 1, 2, 3 ... in order', () => {
    rejected(doc(), (d) => (d.entries[0].ranks[1].level = 3), '$.entries[0].ranks[1].level', 'numbered 1, 2, 3');
    rejected(doc(), (d) => (d.entries[0].ranks[0].skillPointsNeeded = -1), '$.entries[0].ranks[0].skillPointsNeeded');
  });
});

describe('crates', () => {
  it('rejects a bad veterancy level, a missing weight and an unknown key', () => {
    rejected(crates(), (d) => (d.entries[0].veterancyLevel = 'legendary'), '$.entries[0].veterancyLevel');
    rejected(crates(), (d) => delete d.entries[0].crates[0].weight, '$.entries[0].crates[0].weight', 'missing required key');
    rejected(crates(), (d) => (d.entries[0].bogus = 1), '$.entries[0].bogus', 'unknown key');
  });
  it('accepts a null veterancy level and a killer science', () => {
    const d = crates();
    d.entries[0].veterancyLevel = null;
    d.entries[0].killerScience = 'zh.SCIENCE_GLA';
    d.entries[0].killedByType = ['salvager'];
    expect(check(d).ok).toBe(true);
  });
});

describe('object creation list steps', () => {
  const doc = (): Doc => v2('objectCreationLists');
  it('accepts the four step kinds', () => {
    const d = doc();
    d.entries[0].steps = [
      step, { kind: 'fireWeapon', weapon: 'zh.Gun' },
      { kind: 'applyRandomForce', spinRate: 120, minForce: 60, maxForce: 100, minPitchDeg: 70, maxPitchDeg: 90 },
      { kind: 'attack', numberOfShots: 9, weaponSlot: 'secondary', deliveryDecalRadius: 200 },
    ];
    expect(check(d)).toMatchObject({ ok: true });
  });
  it('rejects an unknown kind, a missing field of a step and a wrong slot', () => {
    rejected(doc(), (d) => (d.entries[0].steps[0].kind = 'explode'), '$.entries[0].steps[0].kind', 'expected one of');
    rejected(doc(), (d) => delete d.entries[0].steps[0].formation, '$.entries[0].steps[0].formation', 'missing required key');
    rejected(doc(), (d) => (d.entries[0].steps = [{ kind: 'attack', numberOfShots: 1, weaponSlot: 'quaternary', deliveryDecalRadius: 0 }]), '$.entries[0].steps[0].weaponSlot');
  });
});

describe('provenance and skin leftovers accept the crates kind, sorted after gameData', () => {
  it('provenance', () => {
    const entry = (kind: string, id: string) => ({ kind, id, file: 'f.ini', line: 1, endLine: 2, copiedFrom: null, redefinedAt: [], components: [] });
    const ok = { schema: 'gen.provenance/0', entries: [entry('gameData', 'zh.GameData'), entry('crates', 'zh.C')] };
    expect(validateProvenance(ok).ok).toBe(true);
    expect(validateProvenance({ ...ok, entries: [entry('crates', 'zh.C'), entry('gameData', 'zh.GameData')] }).ok).toBe(false);
  });
  it('skin leftovers', () => {
    const ok = { schema: 'gen.skin-unmapped/0', entries: [{ kind: 'objectCreationLists', id: 'zh.O', entries: ['A 1'] }, { kind: 'crates', id: 'zh.C', entries: [] }] };
    expect(validateSkinUnmapped(ok).ok).toBe(true);
    expect(validateSkinUnmapped({ ...ok, entries: [...ok.entries].reverse() }).ok).toBe(false);
  });
});
