// gen.rules/3 component config mappers (Milestone 6 plan 7.3 item 2, WP-C acceptance 1): every one of the 15 M6 component types has a
// hand-written block here with a literal expected config, and the keys a mapper consumes leave `unmapped` (mutation 20: a mapper that leaves a
// consumed key in `unmapped`, or that drops the key and lets the default stand, fails the test of its type below).
import { describe, expect, it } from 'vitest';
import type { ObjectEntryV2 } from '@threat-command/packs';
import { SIM_COMPONENT_TYPES_V2, SIM_COMPONENT_TYPES_V3, validateComponentConfigV3 } from '@threat-command/packs/sim';
import type { BoneLookup } from '../../../src/rules/contracts';
import { COMPONENT_MAPPERS_V2, COMPONENT_MAPPERS_V3, componentMapperForSchema } from '../../../src/rules/map/components/index';
import { MODULE_MAP } from '../../../src/rules/moduleMap';
import { runMapper } from './helpers';

const IDS = {
  object: ['Tank', 'Flare'],
  upgrade: ['Upgrade_Countermeasures', 'Upgrade_Subliminal', 'Upgrade_Other', 'Upgrade_B'],
  weapon: ['NapalmWeapon', 'DeathBlast'],
  science: ['SCIENCE_Training'],
};
// an airfield: 2 rows x 2 columns, bone names exactly as ParkingPlaceBehavior.cpp reads them
const BONES: BoneLookup = (model) => {
  if (model !== 'airfield') return undefined;
  const m = new Map<string, { x: number; y: number; z: number }>();
  let n = 1;
  for (let row = 1; row <= 2; row++) {
    for (let col = 1; col <= 2; col++) {
      m.set(`runway${col}park${row}han`.toLowerCase(), { x: n, y: 100 + row, z: 0 });
      m.set(`runway${col}parking${row}`.toLowerCase(), { x: n, y: 200 + row, z: 1 });
      m.set(`runway${col}prep${row}`.toLowerCase(), { x: n, y: 300 + row, z: 2 });
      n++;
    }
  }
  m.set('runwaystart1', { x: -50, y: 10, z: 0 }); m.set('runwayend1', { x: 50, y: 10, z: 0 });
  m.set('runwaystart2', { x: -50, y: 20, z: 0 }); m.set('runwayend2', { x: 50, y: 20, z: 0 });
  m.set('helipark01', { x: 7, y: 8, z: 9 });
  return m;
};
const DRAW = 'Draw = W3DModelDraw ModuleTag_Draw\nDefaultConditionState\nModel = Airfield\nEnd\nEnd\n';
const run = (body: string, bones: BoneLookup | null = BONES) =>
  runMapper<ObjectEntryV2>('object', `Object T\n${DRAW}${body}\nEnd\n`, { modules: MODULE_MAP, ids: IDS, rulesSchema: 3, ...(bones ? { bones } : {}) });
const one = (body: string, bones: BoneLookup | null = BONES) => {
  const r = run(body, bones);
  const components = r.entry.components.filter((c) => c.type !== 'renderer.model');
  expect(components).toHaveLength(1);
  return { ...r, c: components[0]!, errors: r.diags.filter((d) => d.severity === 'error') };
};

describe('the M6 mapper table', () => {
  it('is exactly the 15 types of simComponentsV3 and shares none with the M5 table', () => {
    expect(Object.keys(COMPONENT_MAPPERS_V3).sort()).toEqual([...SIM_COMPONENT_TYPES_V3].sort());
    for (const t of SIM_COMPONENT_TYPES_V3) expect(Object.keys(COMPONENT_MAPPERS_V2).includes(t), t).toBe(false);
    expect(SIM_COMPONENT_TYPES_V3).toHaveLength(15);
  });
  it('schema 3 adds the M6 set; schemas 2 and below do not know the M6 types', () => {
    for (const t of SIM_COMPONENT_TYPES_V3) {
      expect(componentMapperForSchema(t, 3), t).toBeDefined();
      expect(componentMapperForSchema(t, 2), t).toBeUndefined();
    }
    for (const t of SIM_COMPONENT_TYPES_V2) expect(componentMapperForSchema(t, 3), t).toBe(componentMapperForSchema(t, 2));
  });
  it('every M6 type is a row of the module map with domain rules', () => {
    for (const t of SIM_COMPONENT_TYPES_V3) {
      const rows = MODULE_MAP.filter((r) => r.type === t);
      expect(rows.length, t).toBeGreaterThan(0);
      for (const row of rows) expect(row.domain, `${t} ${row.zh}`).toBe('rules');
    }
  });

  for (const type of SIM_COMPONENT_TYPES_V3) {
    it(`${type}: an empty module maps to a complete config (constructor defaults) that validates, leaving nothing behind`, () => {
      const zh = MODULE_MAP.find((r) => r.type === type)!.zh;
      const { c, unaccounted, errors } = one(`Behavior = ${zh} ModuleTag_B\nEnd`);
      expect(c.type).toBe(type);
      expect(validateComponentConfigV3(type, c.config)).toEqual({ ok: true, errors: [] });
      expect(c.unmapped).toEqual([]);
      expect(unaccounted).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

describe('air', () => {
  it('ParkingPlaceBehavior: the keys, and the slots, runways and pad read from the bones (row-major, runway = column)', () => {
    const { c, errors } = one(`Behavior = ParkingPlaceBehavior ModuleTag_P
      NumRows = 2
      NumCols = 2
      HasRunways = Yes
      ApproachHeight = 50
      LandingDeckHeightOffset = 3
      HealAmountPerSecond = 10
      ParkInHangars = Yes
    End`);
    expect(errors).toEqual([]);
    expect(c.type).toBe('parkingPlace');
    expect(c.config).toEqual({
      numRows: 2, numCols: 2, hasRunways: true, approachHeight: 50, landingDeckHeightOffset: 3, healAmountPerSec: 10, parkInHangars: true,
      heliPad: { x: 7, y: 8, z: 9 },
      runways: [{ start: { x: -50, y: 10, z: 0 }, end: { x: 50, y: 10, z: 0 } }, { start: { x: -50, y: 20, z: 0 }, end: { x: 50, y: 20, z: 0 } }],
      slots: [
        { hangar: { x: 1, y: 101, z: 0 }, parking: { x: 1, y: 201, z: 1 }, prep: { x: 1, y: 301, z: 2 }, runway: 0 },
        { hangar: { x: 2, y: 101, z: 0 }, parking: { x: 2, y: 201, z: 1 }, prep: { x: 2, y: 301, z: 2 }, runway: 1 },
        { hangar: { x: 3, y: 102, z: 0 }, parking: { x: 3, y: 202, z: 1 }, prep: { x: 3, y: 302, z: 2 }, runway: 0 },
        { hangar: { x: 4, y: 102, z: 0 }, parking: { x: 4, y: 202, z: 1 }, prep: { x: 4, y: 302, z: 2 }, runway: 1 },
      ],
    });
    expect(c.unmapped).toEqual([]);
  });

  it('ParkingPlaceBehavior without HasRunways has no runway bones; without a bone lookup the geometry is empty (migrate-rules without --data)', () => {
    const body = `Behavior = ParkingPlaceBehavior ModuleTag_P\nNumRows = 1\nNumCols = 2\nEnd`;
    const a = one(body).c.config as { runways: unknown[]; slots: unknown[]; hasRunways: boolean };
    expect(a.hasRunways).toBe(false);
    expect(a.runways).toEqual([]);
    expect(a.slots).toHaveLength(2);
    const b = one(body, null);
    expect(b.c.config).toMatchObject({ numRows: 1, numCols: 2, heliPad: null, runways: [], slots: [] });
    expect(b.diags.filter((d) => d.code === 'missing-bone')).toEqual([]);
  });

  it('ParkingPlaceBehavior: a bone the model lacks is reported and read as the origin', () => {
    const { c, diags } = one(`Behavior = ParkingPlaceBehavior ModuleTag_P\nNumRows = 3\nNumCols = 1\nEnd`);
    const slots = (c.config as { slots: { hangar: unknown; runway: number }[] }).slots;
    expect(slots).toHaveLength(3);
    expect(slots[2]!.hangar).toEqual({ x: 0, y: 0, z: 0 });
    expect(diags.filter((d) => d.code === 'missing-bone').length).toBeGreaterThan(0);
  });

  it('CountermeasuresBehavior: the volley fields, the percent evasion rate and the upgrade mux', () => {
    const { c } = one(`Behavior = CountermeasuresBehavior ModuleTag_C
      FlareTemplateName = Flare
      FlareBoneBaseName = Flare
      VolleySize = 2
      VolleyArcAngle = 60.0
      VolleyVelocityFactor = 2.0
      DelayBetweenVolleys = 1000
      NumberOfVolleys = 3
      ReloadTime = 4000
      EvasionRate = 30%
      ReactionLaunchLatency = 100
      MissileDecoyDelay = 200
      TriggeredBy = Upgrade_Countermeasures
    End`);
    expect(c.config).toEqual({
      triggeredBy: ['zh.Upgrade_Countermeasures'], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false,
      flareTemplateName: 'zh.Flare', flareBoneBaseName: 'Flare', volleySize: 2, volleyArcAngleDeg: 60, volleyVelocityFactor: 2, delayBetweenVolleysMs: 1000,
      numberOfVolleys: 3, reloadTimeMs: 4000, evasionRatePercent: 30, reactionLaunchLatencyMs: 100, missileDecoyDelayMs: 200,
    });
    expect(c.unmapped).toEqual([]);
  });

  it('AssistedTargetingUpdate: clip size, slot and the two laser names', () => {
    const { c } = one(`Behavior = AssistedTargetingUpdate ModuleTag_A
      AssistingClipSize = 4
      AssistingWeaponSlot = SECONDARY
      LaserFromAssisted = PatriotBinaryDataStream
      LaserToTarget = PatriotBinaryDataStream
    End`);
    expect(c.config).toEqual({ assistingClipSize: 4, assistingWeaponSlot: 'secondary', laserFromAssisted: 'PatriotBinaryDataStream', laserToTarget: 'PatriotBinaryDataStream' });
    expect(c.unmapped).toEqual([]);
  });
});

describe('fire, death and crush', () => {
  it('FlammableUpdate: the burn numbers; a module that omits the limit and the expiration gets the constructor values (20, 2000 ms)', () => {
    const full = one(`Behavior = FlammableUpdate ModuleTag_F
      AflameDuration = 3500
      AflameDamageAmount = 5
      AflameDamageDelay = 500
      FlameDamageLimit = 2
      FlameDamageExpiration = 0
      BurnedDelay = 2500
      BurningSoundName = GenericFireMediumLoop
    End`);
    expect(full.c.config).toEqual({
      aflameDurationMs: 3500, aflameDamageAmount: 5, aflameDamageDelayMs: 500, flameDamageLimit: 2, flameDamageExpirationDelayMs: 0, burnedDelayMs: 2500,
      burningSoundName: 'GenericFireMediumLoop',
    });
    expect(full.c.unmapped).toEqual([]);
    const short = one('Behavior = FlammableUpdate ModuleTag_F\nAflameDuration = 5000\nAflameDamageAmount = 3\nAflameDamageDelay = 500\nEnd');
    expect(short.c.config).toEqual({
      aflameDurationMs: 5000, aflameDamageAmount: 3, aflameDamageDelayMs: 500, flameDamageLimit: 20, flameDamageExpirationDelayMs: 2000, burnedDelayMs: 0, burningSoundName: null,
    });
  });

  it('FireWeaponUpdate: weapon and delays', () => {
    const { c } = one('Behavior = FireWeaponUpdate ModuleTag_W\nWeapon = NapalmWeapon\nInitialDelay = 2500\nExclusiveWeaponDelay = 1000\nEnd');
    expect(c.type).toBe('fireWeapon.periodic');
    expect(c.config).toEqual({
      triggeredBy: [], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, weapon: 'zh.NapalmWeapon', initialDelayMs: 2500, exclusiveWeaponDelayMs: 1000,
    });
    expect(c.unmapped).toEqual([]);
  });

  it('FireWeaponWhenDeadBehavior: the death weapon, the start state, the die filter and the mux', () => {
    const { c } = one(`Behavior = FireWeaponWhenDeadBehavior ModuleTag_D
      DeathWeapon = DeathBlast
      StartsActive = No
      DeathTypes = NONE +SUICIDED +BURNED
      RequiredStatus = STATUS_RIDER5
      TriggeredBy = Upgrade_Other
      RequiresAllTriggers = Yes
      ConflictsWith = Upgrade_B
    End`);
    expect(c.type).toBe('death.fireWeapon');
    expect(c.config).toMatchObject({
      deathWeapon: 'zh.DeathBlast', startsActive: false, triggeredBy: ['zh.Upgrade_Other'], conflictsWith: ['zh.Upgrade_B'], requiresAllTriggers: true,
      deathTypes: ['burned', 'suicided'], requiredStatus: ['rider5'],
    });
    expect(c.unmapped).toEqual([]);
  });

  it('SquishCollide has no fields', () => {
    const { c } = one('Behavior = SquishCollide ModuleTag_S\nEnd');
    expect(c.type).toBe('squish');
    expect(c.config).toEqual({});
  });
});

describe('horde, propaganda and healing', () => {
  it('HordeUpdate: count, radius, kinds, relation and the rub-off radius; Action HORDE names the horde bonus', () => {
    const { c } = one(`Behavior = HordeUpdate ModuleTag_H
      UpdateRate = 1000
      KindOf = INFANTRY
      Count = 5
      Radius = 30
      RubOffRadius = 60
      AlliesOnly = Yes
      ExactMatch = No
      Action = HORDE
    End`);
    expect(c.config).toEqual({
      updateRateMs: 1000, kindOf: ['infantry'], minCount: 5, radius: 30, alliesOnly: true, exactMatch: false, rubOffRadius: 60, bonusCondition: 'horde', allowedNationalism: true,
    });
    expect(c.unmapped).toEqual([]);
  });

  it('HordeUpdate: exact match, vehicles, no nationalism', () => {
    const { c } = one('Behavior = HordeUpdate ModuleTag_H\nKindOf = VEHICLE\nCount = 5\nRadius = 75\nExactMatch = Yes\nAllowedNationalism = No\nEnd');
    expect(c.config).toMatchObject({ kindOf: ['vehicle'], radius: 75, exactMatch: true, allowedNationalism: false, rubOffRadius: 20, updateRateMs: 1000 });
  });

  it('PropagandaTowerBehavior: percents stay percents; the constructor gives 1 and 2 percent and a 3333 ms scan', () => {
    const { c } = one(`Behavior = PropagandaTowerBehavior ModuleTag_P
      Radius = 150.0
      DelayBetweenUpdates = 2000
      HealPercentEachSecond = 1%
      UpgradedHealPercentEachSecond = 2%
      UpgradeRequired = Upgrade_Subliminal
      PulseFX = FX_Pulse
      UpgradedPulseFX = FX_Subliminal
      AffectsSelf = Yes
    End`);
    expect(c.config).toEqual({
      radius: 150, delayBetweenUpdatesMs: 2000, healPercentEachSecond: 1, upgradedHealPercentEachSecond: 2, upgradeRequired: 'zh.Upgrade_Subliminal',
      pulseFx: 'zh.FX_Pulse', upgradedPulseFx: 'zh.FX_Subliminal', affectsSelf: true,
    });
    expect(c.unmapped).toEqual([]);
    const bare = one('Behavior = PropagandaTowerBehavior ModuleTag_P\nEnd');
    expect(bare.c.config).toEqual({
      radius: 1, delayBetweenUpdatesMs: 3333, healPercentEachSecond: 1, upgradedHealPercentEachSecond: 2, upgradeRequired: null, pulseFx: null, upgradedPulseFx: null, affectsSelf: false,
    });
  });

  it('HealContain: an OpenContain core (capacity, allowed kinds, relations) plus the heal time', () => {
    const { c } = one(`Behavior = HealContain ModuleTag_H
      ContainMax = 10
      TimeForFullHeal = 2000
      AllowInsideKindOf = INFANTRY
      AllowAlliesInside = Yes
      AllowEnemiesInside = No
      AllowNeutralInside = No
    End`);
    expect(c.type).toBe('container.heal');
    expect(c.config).toMatchObject({
      containMax: 10, timeForFullHealMs: 2000, allowInsideKindOf: ['infantry'], forbidInsideKindOf: [], allowAlliesInside: true, allowEnemiesInside: false, allowNeutralInside: false,
      passengersAllowedToFire: false, numberOfExitPaths: 1, exitDelayMs: 0,
    });
    expect(c.unmapped).toEqual([]);
  });

  it('HealContain: with no keys the capacity is unlimited and every kind is allowed (OpenContain, not TransportContain)', () => {
    const { c } = one('Behavior = HealContain ModuleTag_H\nEnd');
    expect(c.config).toMatchObject({ containMax: 0x7fffffff, allowInsideKindOf: [], allowAlliesInside: true, allowEnemiesInside: true, allowNeutralInside: true, timeForFullHealMs: 0 });
  });

  it('AutoFindHealingUpdate: scan rate and range and the two health fractions', () => {
    const { c } = one('Behavior = AutoFindHealingUpdate ModuleTag_A\nScanRate = 1000\nScanRange = 300\nNeverHeal = 0.85\nAlwaysHeal = 0.25\nEnd');
    expect(c.config).toEqual({ scanRateMs: 1000, scanRange: 300, neverHeal: 0.85, alwaysHeal: 0.25 });
    expect(c.unmapped).toEqual([]);
    const bare = one('Behavior = AutoFindHealingUpdate ModuleTag_A\nEnd');
    expect(bare.c.config).toEqual({ scanRateMs: 0, scanRange: 0, neverHeal: 0.95, alwaysHeal: 0.25 });
  });
});

describe('create-time modules', () => {
  it('VeterancyGainCreate: the level and the science', () => {
    const { c } = one('Behavior = VeterancyGainCreate ModuleTag_V\nStartingLevel = ELITE\nScienceRequired = SCIENCE_Training\nEnd');
    expect(c.config).toEqual({ startingLevel: 'elite', scienceRequired: 'zh.SCIENCE_Training' });
    expect(c.unmapped).toEqual([]);
    expect(one('Behavior = VeterancyGainCreate ModuleTag_V\nStartingLevel = VETERAN\nEnd').c.config).toEqual({ startingLevel: 'veteran', scienceRequired: null });
  });

  it('LockWeaponCreate: the slot', () => {
    const { c } = one('Behavior = LockWeaponCreate ModuleTag_L\nSlotToLock = SECONDARY\nEnd');
    expect(c.config).toEqual({ slotToLock: 'secondary' });
    expect(c.unmapped).toEqual([]);
  });
});

describe('stealth', () => {
  it('StealthUpdate: delay, forbidden conditions, opacity percents, the disguise fields and the mux-free flags', () => {
    const { c } = one(`Behavior = StealthUpdate ModuleTag_S
      StealthDelay = 2500
      StealthForbiddenConditions = FIRING_PRIMARY FIRING_SECONDARY TAKING_DAMAGE
      MoveThresholdSpeed = 3
      InnateStealth = No
      OrderIdleEnemiesToAttackMeUponReveal = Yes
      FriendlyOpacityMin = 30.0%
      FriendlyOpacityMax = 80.0%
      PulseFrequency = 500
      DisguiseFX = FX_Disguise
      DisguiseRevealFX = FX_Reveal
      DisguiseTransitionTime = 2000
      DisguiseRevealTransitionTime = 1000
      DisguisesAsTeam = Yes
      RevealDistanceFromTarget = 100.0f
      GrantedBySpecialPower = Yes
      HintDetectableConditions = IS_FIRING_WEAPON USING_ABILITY
      UseRiderStealth = Yes
      EnemyDetectionEvaEvent = EnemyDetected
      OwnDetectionEvaEvent = OwnDetected
    End`);
    expect(c.config).toEqual({
      triggeredBy: [], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, stealthDelayMs: 2500,
      stealthForbiddenConditions: ['firingPrimary', 'firingSecondary', 'takingDamage'], moveThresholdSpeed: 3, innateStealth: false,
      orderIdleEnemiesToAttackMeUponReveal: true, friendlyOpacityMin: 30, friendlyOpacityMax: 80, pulseFrequencyMs: 500, disguiseFx: 'zh.FX_Disguise',
      disguiseRevealFx: 'zh.FX_Reveal', disguiseTransitionTimeMs: 2000, disguiseRevealTransitionTimeMs: 1000, disguisesAsTeam: true, revealDistanceFromTarget: 100,
      grantedBySpecialPower: true, hintDetectableConditions: ['isFiring', 'usingAbility'], useRiderStealth: true, enemyDetectionEvaEvent: 'EnemyDetected',
      ownDetectionEvaEvent: 'OwnDetected',
    });
    expect(c.unmapped).toEqual([]);
  });

  it('StealthUpdate: constructor defaults are innate stealth on, never stealthing by delay, opacity 50..100', () => {
    const { c } = one('Behavior = StealthUpdate ModuleTag_S\nEnd');
    expect(c.config).toMatchObject({ innateStealth: true, stealthDelayMs: Math.round((4294967295 * 1000) / 30), friendlyOpacityMin: 50, friendlyOpacityMax: 100, pulseFrequencyMs: 1000 });
  });

  it('StealthDetectorUpdate: rate, range, the kind filter and the ping presentation keys stay in unmapped', () => {
    const { c } = one(`Behavior = StealthDetectorUpdate ModuleTag_D
      DetectionRate = 500
      DetectionRange = 200
      CanDetectWhileGarrisoned = No
      CanDetectWhileContained = Yes
      ExtraRequiredKindOf = MINE
      InitiallyDisabled = Yes
      PingSound = IRPing
    End`);
    expect(c.config).toEqual({
      triggeredBy: [], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, detectionRateMs: 500, detectionRange: 200, canDetectWhileGarrisoned: false,
      canDetectWhileContained: true, extraRequiredKindOf: ['mine'], extraForbiddenKindOf: [], initiallyDisabled: true,
    });
    expect(c.unmapped).toEqual([{ block: 'Behavior StealthDetectorUpdate ModuleTag_D', entries: ['PingSound IRPing'] }]);
  });
});
