import { describe, expect, it } from 'vitest';
import type { EntryKind } from '../../../src/rules/contracts';
import { DOMAINS, domainOf, restDomain } from '../../../src/rules/map/domains';
import { STOCK_KEYS, STOCK_OBJECT_BLOCKS, STOCK_OCL_BLOCKS } from './stockKeys';
import { runMapper } from './helpers';

const KINDS: readonly EntryKind[] = ['object', 'weapon', 'armor', 'locomotor', 'upgrade', 'science', 'specialPower', 'commandSet', 'command', 'objectCreationList', 'faction', 'gameData', 'crateData'];
/** the tables describe gen.rules/4, the schema whose mappers consume the natives (gen.rules/4 moved the special-power view keys, the purchase sets and the DeliverPayload block to native) */
const OPTS3 = { rulesSchema: 4 as const };
const HEADER: Record<EntryKind, string> = {
  object: 'Object', weapon: 'Weapon', armor: 'Armor', locomotor: 'Locomotor', upgrade: 'Upgrade', science: 'Science', specialPower: 'SpecialPower',
  commandSet: 'CommandSet', command: 'CommandButton', objectCreationList: 'ObjectCreationList', faction: 'PlayerTemplate', gameData: 'GameData',
  crateData: 'CrateData',
};

describe('domain tables cover the stock keys (acceptance 3: unknownKeys = 0)', () => {
  const expected: Partial<Record<EntryKind, number>> = {
    object: 84, weapon: 71, armor: 1, locomotor: 60, upgrade: 8, science: 5, specialPower: 12, commandSet: 15, command: 17, faction: 31,
  };
  for (const [kind, count] of Object.entries(expected) as [EntryKind, number][]) {
    it(`${kind}: the probe's ${count} stock keys all have a row`, () => {
      const stock = STOCK_KEYS[kind]!;
      expect(stock.length).toBe(count);
      expect(new Set(stock).size).toBe(count);
      const missing = stock.filter((k) => !(k in DOMAINS[kind].keys));
      expect(missing).toEqual([]);
    });
  }
  it('object blocks: every stock block type has a row', () => {
    expect(STOCK_OBJECT_BLOCKS.filter((b) => !(b in DOMAINS.object.blocks))).toEqual([]);
  });
  it('object creation list: every nugget type has a row', () => {
    expect(STOCK_OCL_BLOCKS.filter((b) => !(b in DOMAINS.objectCreationList.blocks))).toEqual([]);
  });
});

describe('domain lookups', () => {
  it('classify known keys', () => {
    expect(domainOf('object', 'BuildCost', false)).toBe('native');
    expect(domainOf('object', 'FenceWidth', false)).toBe('native'); // gen.rules/2 object natives
    expect(domainOf('object', 'ThreatValue', false)).toBe('rules');
    expect(domainOf('objectCreationList', 'CreateDebris', true)).toBe('skin'); // M5-D3
    expect(domainOf('objectCreationList', 'DeliverPayload', true)).toBe('native'); // gen.rules/4, M6b-D2
    expect(domainOf('specialPower', 'RadiusCursorRadius', false)).toBe('native'); // moved out of the skin, M6b-D3
    expect(domainOf('faction', 'PurchaseScienceCommandSetRank8', false)).toBe('native');
    expect(domainOf('object', 'VoiceSelect', false)).toBe('skin');
    expect(domainOf('object', 'Draw', true)).toBe('skin');
    expect(domainOf('object', 'WeaponSet', true)).toBe('native');
    expect(domainOf('weapon', 'FireSound', false)).toBe('skin');
    expect(domainOf('weapon', 'AttackRange', false)).toBe('native');
    expect(domainOf('command', 'ButtonImage', false)).toBe('skin');
  });
  it('ignore case, as the INI parser does', () => {
    expect(domainOf('object', 'buildcost', false)).toBe('native');
    expect(domainOf('weapon', 'FIRESOUND', false)).toBe('skin');
  });
  it('a key or block type the table does not list is rules', () => {
    expect(domainOf('object', 'NeverHeardOfIt', false)).toBe('rules');
    expect(domainOf('weapon', 'NeverHeardOfIt', true)).toBe('rules');
  });
  it('a key and a block of the same name are separate rows', () => {
    expect(domainOf('object', 'Shadow', false)).toBe('skin');
    expect(domainOf('object', 'Shadow', true)).toBe('rules');
  });
  it('restDomain sends only skin to the skin', () => {
    const f = restDomain('object');
    expect(f('VoiceSelect', false)).toBe('skin');
    expect(f('BuildCost', false)).toBe('rules');
    expect(f('UnitSpecificSounds', true)).toBe('skin');
    expect(f('Unknown', true)).toBe('rules');
  });
  it('the same name can be native in one store and skin in another', () => {
    expect(domainOf('upgrade', 'DisplayName', false)).toBe('native');
    expect(domainOf('science', 'Description', false)).toBe('skin');
    expect(domainOf('command', 'Object', false)).toBe('native');
  });
});

// The tables must say what the mappers do. Each key is mapped alone: a `native` key must be read through the cursor
// (its line ends up native and nothing is left over), a `rules` key must end up in the entry's `unmapped`, a `skin`
// key in the skin leftovers.
const NATIVE_LINES: Readonly<Record<EntryKind, Readonly<Record<string, string>>>> = {
  object: {
    DisplayName: 'DisplayName = OBJECT:X', TransportSlotCount: 'TransportSlotCount = 2', VisionRange: 'VisionRange = 10', ShroudClearingRange: 'ShroudClearingRange = 12',
    ShroudRevealToAllRange: 'ShroudRevealToAllRange = 5', ExperienceValue: 'ExperienceValue = 1 2 3 4', ExperienceRequired: 'ExperienceRequired = 1 2 3 4',
    IsTrainable: 'IsTrainable = Yes', Side: 'Side = America', Buildable: 'Buildable = Yes', BuildCost: 'BuildCost = 5', BuildTime: 'BuildTime = 2',
    RefundValue: 'RefundValue = 1', EnergyProduction: 'EnergyProduction = 1', EnergyBonus: 'EnergyBonus = 1', EditorSorting: 'EditorSorting = VEHICLE',
    KindOf: 'KindOf = SELECTABLE', CommandSet: 'CommandSet = CS', BuildVariations: 'BuildVariations = Other', Geometry: 'Geometry = BOX',
    GeometryMajorRadius: 'GeometryMajorRadius = 2', GeometryMinorRadius: 'GeometryMinorRadius = 2', GeometryHeight: 'GeometryHeight = 2',
    GeometryIsSmall: 'GeometryIsSmall = Yes', CrusherLevel: 'CrusherLevel = 1', CrushableLevel: 'CrushableLevel = 1', Locomotor: 'Locomotor = SET_NORMAL L',
    // gen.rules/2 natives
    FenceWidth: 'FenceWidth = 19', FenceXOffset: 'FenceXOffset = 2', IsBridge: 'IsBridge = Yes', FactoryExitWidth: 'FactoryExitWidth = 63', FactoryExtraBibWidth: 'FactoryExtraBibWidth = 5',
    SkillPointValue: 'SkillPointValue = 1 2 3 4', EnterGuard: 'EnterGuard = Yes', HijackGuard: 'HijackGuard = Yes', BuildCompletion: 'BuildCompletion = PLACED_BY_PLAYER',
    IsForbidden: 'IsForbidden = Yes', IsPrerequisite: 'IsPrerequisite = Yes', MaxSimultaneousOfType: 'MaxSimultaneousOfType = 2', MaxSimultaneousLinkKey: 'MaxSimultaneousLinkKey = Superweapon',
  },
  weapon: {
    PrimaryDamage: 'PrimaryDamage = 1', PrimaryDamageRadius: 'PrimaryDamageRadius = 1', SecondaryDamage: 'SecondaryDamage = 1', SecondaryDamageRadius: 'SecondaryDamageRadius = 1',
    AttackRange: 'AttackRange = 1', MinimumAttackRange: 'MinimumAttackRange = 1', DamageType: 'DamageType = FLAME', DeathType: 'DeathType = BURNED', WeaponSpeed: 'WeaponSpeed = 1',
    ProjectileObject: 'ProjectileObject = P', ClipSize: 'ClipSize = 1', ClipReloadTime: 'ClipReloadTime = 1', DelayBetweenShots: 'DelayBetweenShots = 1',
    RadiusDamageAffects: 'RadiusDamageAffects = SELF', AntiAirborneVehicle: 'AntiAirborneVehicle = Yes', AntiGround: 'AntiGround = Yes', AntiProjectile: 'AntiProjectile = Yes',
    AntiSmallMissile: 'AntiSmallMissile = Yes', AntiMine: 'AntiMine = Yes', AntiParachute: 'AntiParachute = Yes', AntiAirborneInfantry: 'AntiAirborneInfantry = Yes',
    AntiBallisticMissile: 'AntiBallisticMissile = Yes', AutoReloadsClip: 'AutoReloadsClip = NO', WeaponBonus: 'WeaponBonus = ELITE DAMAGE 110%', PreAttackDelay: 'PreAttackDelay = 1',
    PreAttackType: 'PreAttackType = PER_CLIP',
    // gen.rules/1 natives
    ScatterRadius: 'ScatterRadius = 3', ScatterRadiusVsInfantry: 'ScatterRadiusVsInfantry = 4', ScatterTargetScalar: 'ScatterTargetScalar = 2',
    ScatterTarget: 'ScatterTarget = X:1 Y:2', MinTargetPitch: 'MinTargetPitch = -10', MaxTargetPitch: 'MaxTargetPitch = 10',
    ProjectileCollidesWith: 'ProjectileCollidesWith = ENEMIES', ShotsPerBarrel: 'ShotsPerBarrel = 2', AutoReloadWhenIdle: 'AutoReloadWhenIdle = 1000',
    AcceptableAimDelta: 'AcceptableAimDelta = 5', DamageDealtAtSelfPosition: 'DamageDealtAtSelfPosition = Yes', RadiusDamageAngle: 'RadiusDamageAngle = 90',
    LeechRangeWeapon: 'LeechRangeWeapon = Yes', ContinuousFireOne: 'ContinuousFireOne = 3', ContinuousFireTwo: 'ContinuousFireTwo = 6',
    ContinuousFireCoast: 'ContinuousFireCoast = 500', MinWeaponSpeed: 'MinWeaponSpeed = 100', ScaleWeaponSpeed: 'ScaleWeaponSpeed = Yes',
    ShockWaveAmount: 'ShockWaveAmount = 1', ShockWaveRadius: 'ShockWaveRadius = 2', ShockWaveTaperOff: 'ShockWaveTaperOff = 0.5', RequestAssistRange: 'RequestAssistRange = 80',
    // gen.rules/4 (WP-C keys)
    DamageStatusType: 'DamageStatusType = FAERIE_FIRE', FireOCL: 'FireOCL = OCL_A', ProjectileDetonationOCL: 'ProjectileDetonationOCL = OCL_A', ProjectileStreamName: 'ProjectileStreamName = P',
    HistoricBonusTime: 'HistoricBonusTime = 2000', HistoricBonusRadius: 'HistoricBonusRadius = 50', HistoricBonusCount: 'HistoricBonusCount = 3', HistoricBonusWeapon: 'HistoricBonusWeapon = W',
    CapableOfFollowingWaypoints: 'CapableOfFollowingWaypoints = Yes', ContinueAttackRange: 'ContinueAttackRange = 40', MissileCallsOnDie: 'MissileCallsOnDie = Yes',
  },
  armor: { Armor: 'Armor = FLAME 50%' },
  locomotor: {
    Surfaces: 'Surfaces = GROUND', Speed: 'Speed = 1', SpeedDamaged: 'SpeedDamaged = 1', TurnRate: 'TurnRate = 1', TurnRateDamaged: 'TurnRateDamaged = 1', Acceleration: 'Acceleration = 1',
    AccelerationDamaged: 'AccelerationDamaged = 1', Lift: 'Lift = 1', LiftDamaged: 'LiftDamaged = 1', Braking: 'Braking = 1', MinSpeed: 'MinSpeed = 1', MinTurnSpeed: 'MinTurnSpeed = 1',
    PreferredHeight: 'PreferredHeight = 1', ZAxisBehavior: 'ZAxisBehavior = ABSOLUTE_HEIGHT', Appearance: 'Appearance = TREADS',
    // gen.rules/1 natives
    PreferredHeightDamping: 'PreferredHeightDamping = 0.5', CirclingRadius: 'CirclingRadius = 200', Extra2DFriction: 'Extra2DFriction = 3', SpeedLimitZ: 'SpeedLimitZ = 70',
    MaxThrustAngle: 'MaxThrustAngle = 30', GroupMovementPriority: 'GroupMovementPriority = MOVES_FRONT', AccelerationPitchLimit: 'AccelerationPitchLimit = 5',
    DecelerationPitchLimit: 'DecelerationPitchLimit = 6', BounceAmount: 'BounceAmount = 20', PitchStiffness: 'PitchStiffness = 0.2', RollStiffness: 'RollStiffness = 0.3',
    PitchDamping: 'PitchDamping = 0.8', RollDamping: 'RollDamping = 0.7', ThrustRoll: 'ThrustRoll = 0.1', ThrustWobbleRate: 'ThrustWobbleRate = 0.2',
    ThrustMinWobble: 'ThrustMinWobble = -0.1', ThrustMaxWobble: 'ThrustMaxWobble = 0.1', PitchInDirectionOfZVelFactor: 'PitchInDirectionOfZVelFactor = 0.4',
    ForwardVelocityPitchFactor: 'ForwardVelocityPitchFactor = 0.5', LateralVelocityRollFactor: 'LateralVelocityRollFactor = 0.6',
    ForwardAccelerationPitchFactor: 'ForwardAccelerationPitchFactor = 0.7', LateralAccelerationRollFactor: 'LateralAccelerationRollFactor = 0.8',
    UniformAxialDamping: 'UniformAxialDamping = 0.9', TurnPivotOffset: 'TurnPivotOffset = -0.5', Apply2DFrictionWhenAirborne: 'Apply2DFrictionWhenAirborne = Yes',
    DownhillOnly: 'DownhillOnly = Yes', AllowAirborneMotiveForce: 'AllowAirborneMotiveForce = Yes', LocomotorWorksWhenDead: 'LocomotorWorksWhenDead = Yes',
    AirborneTargetingHeight: 'AirborneTargetingHeight = 30', StickToGround: 'StickToGround = Yes', CanMoveBackwards: 'CanMoveBackwards = Yes',
    HasSuspension: 'HasSuspension = Yes', FrontWheelTurnAngle: 'FrontWheelTurnAngle = 25', MaximumWheelExtension: 'MaximumWheelExtension = 1.5',
    MaximumWheelCompression: 'MaximumWheelCompression = 2.5', CloseEnoughDist: 'CloseEnoughDist = 4', CloseEnoughDist3D: 'CloseEnoughDist3D = Yes',
    SlideIntoPlaceTime: 'SlideIntoPlaceTime = 1000', WanderWidthFactor: 'WanderWidthFactor = 0.5', WanderLengthFactor: 'WanderLengthFactor = 2',
    WanderAboutPointRadius: 'WanderAboutPointRadius = 60', RudderCorrectionDegree: 'RudderCorrectionDegree = 3', RudderCorrectionRate: 'RudderCorrectionRate = 4',
    ElevatorCorrectionDegree: 'ElevatorCorrectionDegree = 5', ElevatorCorrectionRate: 'ElevatorCorrectionRate = 6',
  },
  upgrade: { DisplayName: 'DisplayName = U:A', Type: 'Type = OBJECT', BuildTime: 'BuildTime = 1', BuildCost: 'BuildCost = 1' },
  science: { PrerequisiteSciences: 'PrerequisiteSciences = A', SciencePurchasePointCost: 'SciencePurchasePointCost = 1', IsGrantable: 'IsGrantable = No', DisplayName: 'DisplayName = S:A' },
  specialPower: {
    Enum: 'Enum = SPECIAL_DAISY_CUTTER', ReloadTime: 'ReloadTime = 1', RequiredScience: 'RequiredScience = A', PublicTimer: 'PublicTimer = Yes', SharedSyncedTimer: 'SharedSyncedTimer = Yes',
    // gen.rules/4 natives
    DetectionTime: 'DetectionTime = 3000', ViewObjectDuration: 'ViewObjectDuration = 30000', ViewObjectRange: 'ViewObjectRange = 250', ShortcutPower: 'ShortcutPower = Yes',
    RadiusCursorRadius: 'RadiusCursorRadius = 150',
  },
  commandSet: Object.fromEntries(Array.from({ length: 18 }, (_, i) => [String(i + 1), `${i + 1} = Cmd`])),
  command: {
    Command: 'Command = STOP', Options: 'Options = CHECK_LIKE', Object: 'Object = O', Upgrade: 'Upgrade = U', WeaponSlot: 'WeaponSlot = PRIMARY', Science: 'Science = S', SpecialPower: 'SpecialPower = P',
  },
  objectCreationList: {},
  crateData: {
    CreationChance: 'CreationChance = 0.5', VeterancyLevel: 'VeterancyLevel = ELITE', KilledByType: 'KilledByType = SALVAGER', KillerScience: 'KillerScience = S',
    OwnedByMaker: 'OwnedByMaker = Yes', CrateObject: 'CrateObject = O 0.5',
  },
  faction: {
    Side: 'Side = America', BaseSide: 'BaseSide = USA', PlayableSide: 'PlayableSide = Yes', DisplayName: 'DisplayName = F:A', StartMoney: 'StartMoney = 5', StartingBuilding: 'StartingBuilding = B',
    ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`StartingUnit${i}`, `StartingUnit${i} = U`])), IntrinsicSciences: 'IntrinsicSciences = S',
    // gen.rules/4 natives
    PurchaseScienceCommandSetRank1: 'PurchaseScienceCommandSetRank1 = CS1', PurchaseScienceCommandSetRank3: 'PurchaseScienceCommandSetRank3 = CS3',
    PurchaseScienceCommandSetRank8: 'PurchaseScienceCommandSetRank8 = CS8', SpecialPowerShortcutCommandSet: 'SpecialPowerShortcutCommandSet = CSS',
  },
  gameData: {
    Gravity: 'Gravity = -64', UnitDamagedThreshold: 'UnitDamagedThreshold = 0.7', UnitReallyDamagedThreshold: 'UnitReallyDamagedThreshold = 0.35',
    PartitionCellSize: 'PartitionCellSize = 40', MovementPenaltyDamageState: 'MovementPenaltyDamageState = REALLYDAMAGED',
    BaseRegenHealthPercentPerSecond: 'BaseRegenHealthPercentPerSecond = 0.3%', BaseRegenDelay: 'BaseRegenDelay = 3000', DefaultStartingCash: 'DefaultStartingCash = 10000',
    DefaultStructureRubbleHeight: 'DefaultStructureRubbleHeight = 10', HealthBonus_Veteran: 'HealthBonus_Veteran = 120%', HealthBonus_Elite: 'HealthBonus_Elite = 130%',
    HealthBonus_Heroic: 'HealthBonus_Heroic = 150%', WeaponBonus: 'WeaponBonus = VETERAN DAMAGE 110%',
    // gen.rules/2 economy keys
    ValuePerSupplyBox: 'ValuePerSupplyBox = 75', BuildSpeed: 'BuildSpeed = 1.0', MinDistFromEdgeOfMapForBuild: 'MinDistFromEdgeOfMapForBuild = 30', SupplyBuildBorder: 'SupplyBuildBorder = 20',
    AllowedHeightVariationForBuilding: 'AllowedHeightVariationForBuilding = 10', MinLowEnergyProductionSpeed: 'MinLowEnergyProductionSpeed = 0.5',
    MaxLowEnergyProductionSpeed: 'MaxLowEnergyProductionSpeed = 0.8', LowEnergyPenaltyModifier: 'LowEnergyPenaltyModifier = 1.0', MultipleFactory: 'MultipleFactory = 1.0',
    RefundPercent: 'RefundPercent = 50%', SellPercentage: 'SellPercentage = 50%',
    // gen.rules/3 fog-of-war keys
    UnlookPersistDuration: 'UnlookPersistDuration = 5000', FogAlpha: 'FogAlpha = 127', ShroudAlpha: 'ShroudAlpha = 0', ShroudColor: 'ShroudColor = R:255 G:255 B:255',
  },
};
const NATIVE_BLOCKS: Readonly<Partial<Record<EntryKind, Readonly<Record<string, string>>>>> = {
  object: {
    ArmorSet: 'ArmorSet\nConditions = None\nArmor = A\nEnd', WeaponSet: 'WeaponSet\nConditions = None\nWeapon = PRIMARY W\nEnd', Prerequisites: 'Prerequisites\nObject = O\nEnd',
  },
  gameData: { AIData: 'AIData\nGuardChaseUnitsDuration = 10000\nEnd' }, // `Rank N` blocks come from Rank.ini, attached by the loader: see gameData.v2.test.ts
  objectCreationList: {
    CreateObject: 'CreateObject\nObjectNames = A\nEnd', ApplyRandomForce: 'ApplyRandomForce\nSpinRate = 1\nEnd', FireWeapon: 'FireWeapon\nWeapon = W\nEnd', Attack: 'Attack\nNumberOfShots = 2\nEnd',
    DeliverPayload: 'DeliverPayload\nTransport = O\nDeliveryDistance = 450\nEnd',
  },
};

/** The marks of every line: the set of dispositions the mapper gave it. */
const dispositions = (marks: Map<string, Set<string>>): string[] => [...new Set([...marks.values()].flatMap((s) => [...s]))].sort();

describe('every native key is consumed by its mapper and every other key is routed as the table says', () => {
  for (const kind of KINDS) {
    const t = DOMAINS[kind];
    const nativeKeys = Object.entries(t.keys).filter(([, d]) => d === 'native').map(([k]) => k);

    it(`${kind}: the test has a sample line for each native key and no extra`, () => {
      expect(Object.keys(NATIVE_LINES[kind]).sort()).toEqual([...nativeKeys].sort());
      expect(Object.keys(NATIVE_BLOCKS[kind] ?? {}).sort()).toEqual(Object.entries(t.blocks).filter(([b, d]) => d === 'native' && b !== 'Rank').map(([b]) => b).sort());
    });

    for (const key of nativeKeys) {
      it(`${kind}.${key} (native) is read, not left over`, () => {
        const r = runMapper<{ unmapped?: unknown[] }>(kind, `${HEADER[kind]} N\n${NATIVE_LINES[kind][key]}\nEnd\n`, OPTS3);
        expect(dispositions(r.marks), 'dispositions of its line').toEqual(['native']);
        expect(r.entry.unmapped ?? []).toEqual([]);
        expect(r.skin).toEqual([]);
      });
    }
    for (const [block, sample] of Object.entries(NATIVE_BLOCKS[kind] ?? {})) {
      it(`${kind}.${block} (native block) is read, not left over`, () => {
        const r = runMapper<{ unmapped?: unknown[] }>(kind, `${HEADER[kind]} N\n${sample}\nEnd\n`, OPTS3);
        expect(dispositions(r.marks)).toEqual(['native']);
        expect(r.entry.unmapped ?? []).toEqual([]);
        expect(r.skin).toEqual([]);
      });
    }

    const others = Object.entries(t.keys).filter(([, d]) => d !== 'native');
    it(`${kind}: ${others.length} non-native keys are routed to the side the table names`, () => {
      const wrong: string[] = [];
      for (const [key, domain] of others) {
        const r = runMapper<{ unmapped?: unknown[] }>(kind, `${HEADER[kind]} N\n${key} = 1\nEnd\n`, OPTS3);
        const where = dispositions(r.marks).join('+');
        const want = domain === 'skin' ? 'skin' : 'unmapped';
        if (where !== want) wrong.push(`${key}: ${where}, table says ${domain}`);
      }
      expect(wrong).toEqual([]);
    });
  }

  it('non-native object blocks (rules and skin) are routed as the table says', () => {
    const wrong: string[] = [];
    for (const [block, domain] of Object.entries(DOMAINS.object.blocks)) {
      if (domain === 'native' || ['Behavior', 'Body', 'Draw', 'ClientUpdate'].includes(block)) continue; // modules route by the module map
      const r = runMapper('object', `Object N\n${block}\nA = 1\nEnd\nEnd\n`, OPTS3);
      const where = dispositions(r.marks).join('+');
      if (where !== (domain === 'skin' ? 'skin' : 'unmapped')) wrong.push(`${block}: ${where}, table says ${domain}`);
    }
    expect(wrong).toEqual([]);
  });
  it('object creation list nuggets the sim does not run are routed as the table says: debris to the skin, payload deliveries to the rules', () => {
    for (const [block, domain] of Object.entries(DOMAINS.objectCreationList.blocks)) {
      if (domain === 'native') continue;
      const r = runMapper('objectCreationList', `ObjectCreationList N\n${block}\nA = 1\nEnd\nEnd\n`, OPTS3);
      expect(dispositions(r.marks), block).toEqual([domain === 'skin' ? 'skin' : 'unmapped']);
    }
  });
});
