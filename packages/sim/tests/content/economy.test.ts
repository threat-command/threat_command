// compileContent v2 (Milestone 5 phase 0; plan 5.6, docs/components/content-units.md "M5 fields"): the economy fields of
// a template, the new ruleset kinds and the game-data economy keys, from gen.rules/2 inputs and from v1 inputs with defaults.
import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_DATA, compileContent, rulesetFromFiles } from '../../src';
import type { OclStep, RulesetInput } from '../../src';

const body = { key: 'body', type: 'body.structure', config: { maxHealth: 100, initialHealth: 100 } };

describe('template economy fields', () => {
  it('reads v2 natives and the v1 cost, energy and prerequisite fields', () => {
    const c = compileContent({
      objects: [{
        id: 'x.Factory',
        kinds: ['structure'],
        cost: { money: 2000, buildTimeSec: 20, refund: 400 },
        buildable: 'yes',
        prerequisites: [{ anyOfObjects: ['x.Center', 'x.Other'] }, { science: 'x.SCIENCE_Rank3' }],
        commandSet: 'x.FactoryCommandSet',
        energy: { production: -1, bonus: 0 },
        transportSlots: 5,
        buildCompletion: 'appearsAtRallyPoint',
        isPrerequisite: true,
        isForbidden: false,
        isBridge: true,
        maxSimultaneousOfType: 2,
        maxSimultaneousLinkKey: 'x.Key',
        factoryExitWidth: 63,
        factoryExtraBibWidth: 4,
        skillPointValue: [10, 20, 30, 40],
        fence: { width: 12, xOffset: 3 },
        enterGuard: true,
        hijackGuard: true,
        components: [body],
      }],
    });
    const t = c.template('x.Factory');
    expect(t).toMatchObject({
      cost: { money: 2000, buildTimeSec: 20, refund: 400 },
      buildable: 'yes',
      prerequisites: [{ anyOfObjects: ['x.Center', 'x.Other'] }, { science: 'x.SCIENCE_Rank3' }],
      commandSet: 'x.FactoryCommandSet',
      energy: { production: -1, bonus: 0 },
      transportSlots: 5,
      buildCompletion: 'appearsAtRallyPoint',
      isPrerequisite: true,
      isForbidden: false,
      isBridge: true,
      maxSimultaneousOfType: 2,
      maxSimultaneousLinkKey: 'x.Key',
      factoryExitWidth: 63,
      factoryExtraBibWidth: 4,
      skillPointValue: [10, 20, 30, 40],
      fence: { width: 12, xOffset: 3 },
      enterGuard: true,
      hijackGuard: true,
      dock: null,
    });
  });

  it('a v1 object (no v2 natives) gets the template constructor defaults', () => {
    const t = compileContent({ objects: [{ id: 'x.Old', kinds: ['vehicle'], components: [] }] }).template('x.Old');
    expect(t).toMatchObject({
      cost: { money: 0, buildTimeSec: 0, refund: 0 }, buildable: 'no', prerequisites: [], commandSet: null, energy: { production: 0, bonus: 0 },
      buildCompletion: 'placedByPlayer', isPrerequisite: false, isForbidden: false, isBridge: false, maxSimultaneousOfType: 0,
      maxSimultaneousLinkKey: null, factoryExitWidth: 0, factoryExtraBibWidth: 0, transportSlots: 0, skillPointValue: null, fence: null,
      enterGuard: false, hijackGuard: false, dock: null,
    });
  });

  it('copies the first dock component\'s geometry onto the template, and a null geometry stays null', () => {
    const geometry = { start: { x: 1, y: 2, z: 0 }, action: null, end: { x: 5, y: 6, z: 0 }, waiting: [{ x: 9, y: 9, z: 0 }] };
    const t = compileContent({ objects: [{ id: 'x.Dock', components: [{ key: 'd', type: 'dock.supplyWarehouse', config: { geometry } }] }, { id: 'x.Bare', components: [{ key: 'd', type: 'dock.repair', config: { geometry: null } }] }] });
    expect(t.template('x.Dock')?.dock).toEqual({ start: { x: 1, y: 2, z: 0 }, action: null, end: { x: 5, y: 6, z: 0 }, waiting: [{ x: 9, y: 9, z: 0 }] });
    expect(t.template('x.Bare')?.dock).toBeNull();
  });
});

describe('ruleset kinds', () => {
  const input: RulesetInput = {
    objects: [],
    upgrades: [{ id: 'x.Up', type: 'player', cost: { money: 800, buildTimeSec: 30 }, builtin: false }],
    sciences: [{ id: 'x.Sci', prerequisites: ['x.Other'], purchaseCost: 1, grantable: true }],
    commandSets: [{ id: 'x.Set', slots: [{ slot: 1, command: 'x.Cmd' }] }],
    commands: [{ id: 'x.Cmd', action: 'unitBuild', object: 'x.Tank' }],
    crates: [{ id: 'x.Crates', creationChance: 0.75, veterancyLevel: 'elite', killedByType: ['vehicle'], crates: [{ object: 'x.Money', weight: 3 }] }],
    factions: [{ id: 'x.Faction', side: 'usa', playable: true, startingBuilding: 'x.Center', startingUnits: ['x.Dozer'] }],
    objectCreationLists: [{
      id: 'x.Ocl',
      steps: [
        { kind: 'createObject', objects: ['x.Rider'], count: 2, disposition: ['likeExisting'], dispositionIntensity: 0, offset: { x: 1, y: 2, z: 3 }, minHealthPercent: 50, maxHealthPercent: 100, minLifetimeMs: 2000, maxLifetimeMs: 4000, containInsideSourceObject: true, inheritsVeterancy: true, skipIfSignificantlyAirborne: false, requiresLivePlayer: false, preserveLayer: true, invulnerableTimeMs: 1000, spreadFormation: false },
        { kind: 'fireWeapon', weapon: 'x.Gun' },
        { kind: 'applyRandomForce', spinRate: 1, minForce: 2, maxForce: 3, minPitchDeg: 0, maxPitchDeg: 180 },
        { kind: 'attack', numberOfShots: 3, weaponSlot: 'secondary', deliveryDecalRadius: 5 },
        { kind: 'somethingNew' },
      ],
    }],
  };

  it('compiles every kind into a map by id', () => {
    const c = compileContent(input);
    expect(c.upgrades.get('x.Up')).toEqual({ id: 'x.Up', type: 'player', cost: { money: 800, buildTimeSec: 30 }, builtin: false });
    expect(c.sciences.get('x.Sci')).toEqual({ id: 'x.Sci', prerequisites: ['x.Other'], purchaseCost: 1, grantable: true, excludes: [] }); // a row with no `excludes` (every Zero Hour science) compiles to an empty list
    expect(c.commandSets.get('x.Set')?.slots).toEqual([{ slot: 1, command: 'x.Cmd' }]);
    expect(c.commands.get('x.Cmd')).toEqual({ id: 'x.Cmd', action: 'unitBuild', object: 'x.Tank', upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [] });
    expect(c.crates.get('x.Crates')).toEqual({ id: 'x.Crates', creationChance: 0.75, veterancyLevel: 'elite', killedByType: ['vehicle'], killerScience: null, ownedByMaker: false, crates: [{ object: 'x.Money', weight: 3 }] });
    expect(c.factions.get('x.Faction')).toMatchObject({ side: 'usa', playable: true, startMoney: 0, startingBuilding: 'x.Center', startingUnits: ['x.Dozer'] });
  });

  it('converts creation list durations to ticks, percents to fractions and degrees to radians, and drops unknown step kinds', () => {
    const steps = compileContent(input).ocls.get('x.Ocl')?.steps ?? [];
    expect(steps).toHaveLength(4);
    expect(steps[0]).toMatchObject({
      kind: 'createObject', count: 2, minHealthFraction: 0.5, maxHealthFraction: 1, minLifetimeTicks: 60, maxLifetimeTicks: 120, invulnerableTicks: 30,
      containInsideSourceObject: true, offset: { x: 1, y: 2, z: 3 },
    });
    expect(steps[1]).toEqual({ kind: 'fireWeapon', weapon: 'x.Gun' });
    expect(steps[2]).toMatchObject({ kind: 'applyRandomForce', minPitchRad: 0 });
    expect((steps[2] as { maxPitchRad: number }).maxPitchRad).toBeCloseTo(Math.PI, 12);
    expect(steps[3]).toEqual({ kind: 'attack', numberOfShots: 3, weaponSlot: 'secondary', deliveryDecalRadius: 5 });
  });

  it('compiles the createObject refinements of gen.rules/2: force in radians, rates per tick (-1 stays -1), formation, container', () => {
    const step = {
      kind: 'createObject', objects: ['x.Rider'], count: 1, disposition: ['randomForce'], dispositionIntensity: 0, offset: { x: 0, y: 0, z: 0 },
      minHealthPercent: 100, maxHealthPercent: 100, minLifetimeMs: 0, maxLifetimeMs: 0, containInsideSourceObject: false, inheritsVeterancy: false,
      skipIfSignificantlyAirborne: false, requiresLivePlayer: false, preserveLayer: true, invulnerableTimeMs: 0, spreadFormation: true,
      force: { minMagnitude: 5, maxMagnitude: 8, minPitchDeg: 90, maxPitchDeg: 180 }, spinRateDegPerSec: 90, yawRateDegPerSec: -1, rollRateDegPerSec: 180, pitchRateDegPerSec: -1,
      orientInForceDirection: true, formation: { minDistanceA: 1, minDistanceB: 2, maxDistance: 9 }, putInContainer: 'x.Hull', ignorePrimaryObstacle: true, diesOnBadLand: true,
    };
    const out = compileContent({ objects: [], objectCreationLists: [{ id: 'x.Refined', steps: [step] }, { id: 'x.Plain', steps: [{ ...step, force: undefined, spinRateDegPerSec: undefined, putInContainer: undefined }] }] });
    const refined = out.ocls.get('x.Refined')!.steps[0] as Extract<OclStep, { kind: 'createObject' }>;
    expect(refined.force?.minMagnitude).toBe(5);
    expect(refined.force?.maxMagnitude).toBe(8);
    expect(refined.force?.minPitchRad).toBeCloseTo(Math.PI / 2, 12);
    expect(refined.force?.maxPitchRad).toBeCloseTo(Math.PI, 12);
    expect(refined.spinRate).toBeCloseTo((Math.PI / 2) / 30, 12); // 90 deg/s over 30 ticks
    expect(refined.rollRate).toBeCloseTo(Math.PI / 30, 12);
    expect([refined.yawRate, refined.pitchRate]).toEqual([-1, -1]);
    expect([refined.orientInForceDirection, refined.formation, refined.putInContainer, refined.ignorePrimaryObstacle, refined.diesOnBadLand])
      .toEqual([true, { minDistanceA: 1, minDistanceB: 2, maxDistance: 9 }, 'x.Hull', true, true]);
    const plain = out.ocls.get('x.Plain')!.steps[0] as typeof refined;
    expect([plain.force, plain.spinRate, plain.putInContainer]).toEqual([{ minMagnitude: 0, maxMagnitude: 0, minPitchRad: 0, maxPitchRad: 0 }, -1, null]);
  });

  it('a v1 creation list (no steps) compiles to no steps, and absent kinds are empty maps', () => {
    const c = compileContent({ objects: [], objectCreationLists: [{ id: 'x.Old' }] });
    expect(c.ocls.get('x.Old')?.steps).toEqual([]);
    expect([c.upgrades.size, c.sciences.size, c.commandSets.size, c.commands.size, c.crates.size, c.factions.size]).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('rulesetFromFiles reads the new kinds from parsed rules files, and the content hash covers them', () => {
    const files = { objects: { entries: [] }, upgrades: { entries: input.upgrades ?? [] }, commandSets: { entries: input.commandSets ?? [] } };
    const fromFiles = rulesetFromFiles(files);
    expect(fromFiles.upgrades).toHaveLength(1);
    expect(fromFiles.commandSets).toHaveLength(1);
    expect(compileContent(fromFiles).contentHash).not.toBe(compileContent({ objects: [] }).contentHash);
  });
});

describe('game data economy keys', () => {
  it('default to the stock values', () => {
    const gd = compileContent({ objects: [] }).gameData;
    expect(gd).toMatchObject({
      valuePerSupplyBox: 75, buildSpeed: 1, minDistFromEdgeOfMapForBuild: 30, supplyBuildBorder: 20, allowedHeightVariationForBuilding: 10,
      minLowEnergyProductionSpeed: 0.5, maxLowEnergyProductionSpeed: 0.8, lowEnergyPenaltyModifier: 1, multipleFactory: 1,
      refundPercent: 0.5, sellPercentage: 0.5, baseRegenFractionPerSecond: 0.003, baseRegenDelayTicks: 90, defaultStartingCash: 10000,
    });
    expect(gd.ranks).toEqual([]); // the engine assumes no game's rank table
    expect(gd.hooks).toEqual({ veteranUpgrade: null, eliteUpgrade: null, heroicUpgrade: null, nationalismUpgrade: null, fanaticismUpgrade: null, workerSupplyBoostUpgrade: null, bridgeTemplate: null });
    expect(gd).toEqual(DEFAULT_GAME_DATA);
  });

  it('the ruleset\'s hooks name its upgrades and its bridge; an empty or absent slot is null', () => {
    const gd = compileContent({ objects: [], gameData: { hooks: { veteranUpgrade: 'x.Vet', bridgeTemplate: 'x.Span', eliteUpgrade: null } } }).gameData;
    expect(gd.hooks).toEqual({ veteranUpgrade: 'x.Vet', eliteUpgrade: null, heroicUpgrade: null, nationalismUpgrade: null, fanaticismUpgrade: null, workerSupplyBoostUpgrade: null, bridgeTemplate: 'x.Span' });
  });

  it('convert INI percents and milliseconds: refund 50 is 0.5, base regen 0.3 is 0.003, 3000 ms is 90 ticks', () => {
    const gd = compileContent({
      objects: [],
      gameData: {
        valuePerSupplyBox: 80, buildSpeed: 2, multipleFactory: 0.8, refundPercent: 40, sellPercentage: 60, baseRegenHealthPercentPerSecond: 0.5, baseRegenDelayMs: 1000,
        defaultStartingCash: 5000, minLowEnergyProductionSpeed: 0.25,
        ranks: [{ level: 1, skillPointsNeeded: 0, sciencesGranted: ['x.R1'], sciencePurchasePointsGranted: 2 }],
      },
    }).gameData;
    expect(gd).toMatchObject({ valuePerSupplyBox: 80, buildSpeed: 2, multipleFactory: 0.8, refundPercent: 0.4, sellPercentage: 0.6, baseRegenFractionPerSecond: 0.005, baseRegenDelayTicks: 30, defaultStartingCash: 5000, minLowEnergyProductionSpeed: 0.25 });
    expect(gd.ranks).toEqual([{ level: 1, skillPointsNeeded: 0, sciencesGranted: ['x.R1'], sciencePurchasePointsGranted: 2 }]);
  });
});
