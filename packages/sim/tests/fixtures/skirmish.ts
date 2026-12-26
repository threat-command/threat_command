// `fixture:skirmish`: the synthetic Milestone 6 ruleset (plan 12 phase 0 step 4), the skirmish counterpart of `fixture:base`.
// A two-faction mini roster with literal values chosen by hand, never read from Zero Hour data. Ids start `fx.`. It is `fixture:base` (command
// centres, dozer, power plants, barracks, supply centres, war factory, two infantry, a tank, a Patriot) plus what a skirmish needs:
//   - a second tank (`fx.HeavyTank`), a jet (`fx.Jet`) and a helicopter (`fx.Heli`), and an airfield per faction (`fx.Airfield`, `fx.ChinaAirfield`)
//     with literal parking geometry (2 rows x 2 columns, two runways, a helicopter pad; plan 3.6) in a gen.rules/3 `parkingPlace` config;
//   - a third faction `fx.FactionTest` with no skirmish AI plan: the P0 scenarios give it the demo controller of `skirmishEngine.ts`, so they keep
//     their hashes after WP-A's real controller exists (that one only answers factions that have a plan);
//   - a tiny AI plan per faction in engine vocabulary (`skirmishAi`): escalation every 10 s, one wave, two teams, three build-list entries;
//   - the map (`skirmishMap`): 120 x 120 cells, start waypoints, approach paths Center1/2, Flank1/2, Backdoor1/2, areas InnerPerimeter1/2,
//     OuterPerimeter1/2 and CombatZone;
//   - the roster (`skirmishRoster`) and `gameData` AIData / vision values.
//
// The vocabulary of the plan's condition and action kinds is WP-A's to settle (`docs/components/skirmish-ai.md` lists the names this fixture uses); when A
// renames a kind, A edits this file with its plan (tests/fixtures/skirmishA.ts holds A's own templates). Each work package adds what its tests need in
// tests/fixtures/skirmish{A,B,C,D}.ts, spreading this ruleset and never editing it.

import type { MapArea, MapSource, MapWaypoint, Roster, RulesetInput } from '../../src';
import { flat } from '../../src';
import { baseRuleset } from './base';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const p3 = (x: number, y: number, z = 0) => ({ x, y, z });
const body = (hp: number) => ({ key: 'body', type: 'body.structure', config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const unitBody = (hp: number) => ({ key: 'body', type: 'body.active', config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const die = { key: 'die', type: 'death.destroy', config: {} };
const physics = { key: 'physics', type: 'physics', config: {} };
const common = { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };
const ai = (type: string, extra: Record<string, unknown> = {}) => ({ key: 'ai', type, config: { ...common, ...extra } });
const jetConfig = (airfieldJet: boolean) => ({
  outOfAmmoDamagePerSecondPercent: 0, needsRunway: airfieldJet, keepsParkingSpaceWhenAirborne: airfieldJet, takeoffDistForMaxLiftPercent: 100, takeoffPauseMs: 500,
  minHeight: 10, parkingOffset: 0, sneakyOffsetWhenAttacking: 0, attackLocomotorType: 'normal', attackLocomotorPersistMs: 0, attackersMissPersistMs: 0,
  returnForAmmoLocomotorType: 'normal', returnToBaseIdleMs: 0,
});

/** The airfield's parking geometry in the object's local frame: runways along x at y = -30 and y = 30, two slots on each. */
const PARKING = {
  numRows: 2, numCols: 2, hasRunways: true, approachHeight: 50, landingDeckHeightOffset: 0, healAmountPerSec: 10, parkInHangars: false, heliPad: p3(0, 0),
  runways: [{ start: p3(-60, -30), end: p3(60, -30) }, { start: p3(-60, 30), end: p3(60, 30) }],
  slots: [
    { hangar: p3(-20, -10), parking: p3(-30, -20), prep: p3(-45, -30), runway: 0 },
    { hangar: p3(20, -10), parking: p3(30, -20), prep: p3(-50, -30), runway: 0 },
    { hangar: p3(-20, 10), parking: p3(-30, 20), prep: p3(-45, 30), runway: 1 },
    { hangar: p3(20, 10), parking: p3(30, 20), prep: p3(-50, 30), runway: 1 },
  ],
} as const;

function airfield(id: string): Obj {
  return {
    id,
    geometry: { shape: 'box', majorRadius: 40, minorRadius: 40, height: 20 },
    vision: { range: 200, shroudClearRange: 200, revealToAllRange: 0 },
    armorSets: [{ key: '', conditions: [], armor: ARMOR }],
    kinds: ['selectable', 'structure'],
    cost: { money: 1000, buildTimeSec: 20, refund: 0 },
    buildable: 'yes',
    buildCompletion: 'placedByPlayer',
    prerequisites: [{ anyOfObjects: ['fx.SupplyCenter', 'fx.ChinaSupplyCenter'] }],
    energy: { production: -1, bonus: 0 },
    commandSet: 'fx.AirfieldSet',
    isPrerequisite: true,
    components: [
      body(800),
      // an airfield has no production-exit module: the parking place is the exit (plan 3.6)
      {
        key: 'production', type: 'production',
        config: { maxQueueEntries: 9, numDoorAnimations: 0, doorOpeningTimeMs: 0, doorWaitOpenTimeMs: 0, doorCloseTimeMs: 0, constructionCompleteDurationMs: 0, quantityModifiers: [], disabledTypesToProcess: ['held'] },
      },
      { key: 'parking', type: 'parkingPlace', config: PARKING },
      die,
    ],
  };
}

const unit = (id: string, hp: number, loco: string, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 },
  vision: { range: 150, shroudClearRange: 150, revealToAllRange: 0 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  locomotorSets: [{ set: 'normal', refs: [loco] }],
  ...extra,
  kinds: ['selectable', ...(extra.kinds ?? ['vehicle'])],
  components: [unitBody(hp), ...(extra.components ?? []), physics, die],
});

// ── the AI plan, in the engine vocabulary of docs/components/skirmish-ai.md ───────────────────────────────────────────────────────────────
const step = (kind: string, ...args: unknown[]) => ({ kind, args });
const cmp = (c: 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne') => ({ cmp: c });

function plan(faction: string, p: { commandCenter: string; powerPlant: string; barracks: string; infantry: string; heavy: string }): NonNullable<RulesetInput['skirmishAi']>[number] {
  const scripts = [
    // escalation every 10 s (delay 10 s): the counter that gates the wave
    { name: 'Escalation', active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delaySeconds: 10, when: [[step('always')]], then: [step('incrementCounter', '_ESCALATION', 1)], otherwise: [] },
    // base building: the power plant first (always), the barracks once a power plant stands
    { name: 'Build power', active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delaySeconds: 2, when: [[step('hasObjectCount', p.powerPlant, cmp('lt'), 1)]], then: [step('buildBuilding', p.powerPlant)], otherwise: [] },
    { name: 'Build barracks', active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delaySeconds: 2, when: [[step('builtByPlayer', p.powerPlant, cmp('ge'), 1), step('hasObjectCount', p.barracks, cmp('lt'), 1)]], then: [step('buildBuilding', p.barracks)], otherwise: [] },
    // one wave: at escalation 3 the wave flag is set once, and the launch flag follows it
    { name: 'Wave set', active: true, oneShot: true, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delaySeconds: 5, when: [[step('counter', '_ESCALATION', cmp('ge'), 3)]], then: [step('setFlag', '_ATTACK_WAVE', true)], otherwise: [] },
    { name: 'Wave launch', active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delaySeconds: 5, when: [[step('flag', '_ATTACK_WAVE', true)]], then: [step('setFlag', '_LAUNCH_ATTACK', true)], otherwise: [step('setFlag', '_LAUNCH_ATTACK', false)] },
    { name: 'Wave attack', active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: true, delaySeconds: 0, when: [[step('always')]], then: [step('teamFollowPath', { team: 'this' }, { area: 'enemyInner' }, 'Center'), step('teamHunt', { team: 'this' })], otherwise: [] },
    { name: 'Guard inner', active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: true, delaySeconds: 0, when: [[step('always')]], then: [step('teamGuardArea', { team: 'this' }, { area: 'myInner' })], otherwise: [] },
  ];
  return {
    id: faction,
    sideInfo: { gatherers: { easy: 1, normal: 2, hard: 2 }, baseDefense: 'fx.Patriot', skillSets: [] },
    buildList: [
      { template: p.commandCenter, pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true },
      { template: p.powerPlant, pos: { x: 80, y: 0 }, angleDeg: 90, rebuilds: 0, initiallyBuilt: false, automatic: false },
      { template: p.barracks, pos: { x: 0, y: 90 }, angleDeg: 180, rebuilds: 0, initiallyBuilt: false, automatic: false },
    ],
    teams: [
      { name: `${faction} Wave Infantry`, units: [{ template: p.infantry, min: 2, max: 3 }], priority: 5, successIncrease: 1, failureDecrease: 1, maxInstances: 2, productionCondition: 'Wave launch', onCreate: 'Guard inner', genericHooks: ['Wave attack'], initialIdleFrames: 0, autoReinforce: false, recruitable: true, executeActionsOnCreate: false, aggressiveness: 0 },
      { name: `${faction} Wave Tanks`, units: [{ template: p.heavy, min: 1, max: 1 }], priority: 8, successIncrease: 2, failureDecrease: 1, maxInstances: 1, productionCondition: 'Wave launch', onCreate: 'Guard inner', genericHooks: ['Wave attack'], initialIdleFrames: 30, autoReinforce: true, recruitable: false, executeActionsOnCreate: true, aggressiveness: 1 },
    ],
    scripts,
    objectLists: [{ name: 'Defenders', templates: [p.infantry, p.heavy] }],
    attackPrioritySets: [{ name: 'Base', defaultPriority: 1, entries: [{ template: p.powerPlant, priority: 3 }, { template: p.barracks, priority: 2 }] }],
    unsupported: [],
  } as unknown as NonNullable<RulesetInput['skirmishAi']>[number];
}

export function skirmishRuleset(): RulesetInput {
  const base = baseRuleset();
  const objects: Obj[] = [
    airfield('fx.Airfield'),
    airfield('fx.ChinaAirfield'),
    unit('fx.HeavyTank', 900, 'fx.TreadLoco', {
      kinds: ['vehicle', 'canAttack'],
      geometry: { shape: 'box', majorRadius: 18, minorRadius: 12, height: 12 },
      cost: { money: 1200, buildTimeSec: 15, refund: 0 },
      buildable: 'yes',
      buildCompletion: 'appearsAtRallyPoint',
      prerequisites: [{ anyOfObjects: ['fx.WarFactory'] }],
      experience: { value: [30, 30, 60, 120], required: [0, 100, 200, 400], trainable: true },
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.TankGun' }] }],
      components: [ai('ai.basic')],
    }),
    unit('fx.Jet', 150, 'fx.JetLoco', {
      kinds: ['aircraft', 'canAttack'],
      geometry: { shape: 'box', majorRadius: 12, minorRadius: 10, height: 6 },
      cost: { money: 1000, buildTimeSec: 12, refund: 0 },
      buildable: 'yes',
      buildCompletion: 'appearsAtRallyPoint',
      prerequisites: [{ anyOfObjects: ['fx.Airfield', 'fx.ChinaAirfield'] }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.JetMissile' }] }],
      components: [ai('ai.jet', jetConfig(true))],
    }),
    unit('fx.Heli', 220, 'fx.HoverLoco', {
      kinds: ['aircraft', 'canAttack'],
      geometry: { shape: 'cylinder', majorRadius: 14, minorRadius: 14, height: 8 },
      cost: { money: 900, buildTimeSec: 10, refund: 0 },
      buildable: 'yes',
      buildCompletion: 'appearsAtRallyPoint',
      prerequisites: [{ anyOfObjects: ['fx.Airfield', 'fx.ChinaAirfield'] }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.JetMissile' }] }],
      components: [ai('ai.jet', jetConfig(false))],
    }),
  ];
  const cmd = (id: string, action: string, extra: Record<string, unknown> = {}) => ({ id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], ...extra });
  const commandSets = (base.commandSets ?? []).map((s) => {
    if (s.id === 'fx.DozerSet') return { ...s, slots: [...s.slots, { slot: 5, command: 'fx.CmdBuildAirfield' }, { slot: 6, command: 'fx.CmdBuildChinaAirfield' }] };
    if (s.id === 'fx.WarFactorySet') return { ...s, slots: [{ slot: 1, command: 'fx.CmdTrainTank' }, { slot: 2, command: 'fx.CmdTrainHeavyTank' }, ...s.slots.filter((x) => x.slot > 1)] };
    if (s.id === 'fx.BarracksSet') return { ...s, slots: [{ slot: 1, command: 'fx.CmdTrainRanger' }, { slot: 2, command: 'fx.CmdTrainRedGuard' }, ...s.slots.filter((x) => x.slot > 1)] };
    return s;
  });
  return {
    ...base,
    objects: [...(base.objects ?? []), ...objects],
    weapons: [
      ...(base.weapons ?? []),
      { id: 'fx.JetMissile', damage: { primary: 40, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' }, range: 200, minRange: 0, projectile: null, projectileSpeed: 600, delayBetweenShotsMs: { min: 300, max: 300 }, clipSize: 2, clipReloadMs: 2000, autoReload: 'returnToBase', targets: ['ground'], bonuses: [] },
    ],
    locomotors: [
      ...(base.locomotors ?? []),
      { id: 'fx.JetLoco', surfaces: ['air'], speed: 150, acceleration: 90, braking: 180, lift: 150, turnRateDegPerSec: 90, preferredHeight: 80, appearance: 'wings', zAxis: 'surfaceRelativeHeight' },
    ],
    commandSets: [
      ...commandSets,
      { id: 'fx.AirfieldSet', slots: [{ slot: 1, command: 'fx.CmdTrainJet' }, { slot: 2, command: 'fx.CmdTrainHeli' }, { slot: 13, command: 'fx.CmdRally' }, { slot: 14, command: 'fx.CmdSell' }] },
    ],
    commands: [
      ...(base.commands ?? []),
      cmd('fx.CmdTrainHeavyTank', 'unitBuild', { object: 'fx.HeavyTank' }),
      cmd('fx.CmdTrainRedGuard', 'unitBuild', { object: 'fx.RedGuard' }),
      cmd('fx.CmdTrainJet', 'unitBuild', { object: 'fx.Jet' }),
      cmd('fx.CmdTrainHeli', 'unitBuild', { object: 'fx.Heli' }),
      cmd('fx.CmdBuildAirfield', 'dozerConstruct', { object: 'fx.Airfield' }),
      cmd('fx.CmdBuildChinaAirfield', 'dozerConstruct', { object: 'fx.ChinaAirfield' }),
    ],
    factions: [
      ...(base.factions ?? []),
      // no skirmish AI plan: the P0 scenarios give this faction the demo controller (see the header)
      { id: 'fx.FactionTest', side: 'fx.usa', playable: true, startMoney: 0, startingBuilding: 'fx.CommandCenter', startingUnits: ['fx.Dozer'], intrinsicSciences: [] },
    ],
    skirmishAi: [
      plan('fx.FactionUsa', { commandCenter: 'fx.CommandCenter', powerPlant: 'fx.PowerPlant', barracks: 'fx.Barracks', infantry: 'fx.Ranger', heavy: 'fx.HeavyTank' }),
      plan('fx.FactionChina', { commandCenter: 'fx.ChinaCommandCenter', powerPlant: 'fx.ChinaPowerPlant', barracks: 'fx.ChinaBarracks', infantry: 'fx.RedGuard', heavy: 'fx.HeavyTank' }),
    ],
    gameData: {
      ...(base.gameData ?? {}),
      // AIData: structure and team timers as literal seconds (plan 11.1: the synthetic plan sets the wealthy and poor timers to 5 s so the rates are visible)
      aiData: {
        structureSeconds: 5, teamSeconds: 10, wealthy: 7000, poor: 2000, structuresWealthyRate: 2, structuresPoorRate: 0.6, teamsWealthyRate: 2, teamsPoorRate: 0.6,
        teamResourcesToStart: 0.1, maxRecruitRadius: 500, skirmishBaseDefenseExtraDistance: 150, rotateSkirmishBases: false, supplyCenterSafeRadius: 300,
        rebuildDelaySeconds: 30, dozerBoredRadiusModifier: 2, crushesInfantry: true,
      },
      vision: { unlookPersistDurationMs: 5000, fogAlpha: 127, shroudAlpha: 0, shroudColor: [255, 255, 255] },
    },
  };
}

/** The fixture's roster: the objects and upgrades a match with `roster: "fixture"` may build. `fx.Tank` is deliberately outside it. */
export const skirmishRoster = {
  objects: [
    'fx.Airfield', 'fx.Barracks', 'fx.ChinaAirfield', 'fx.ChinaBarracks', 'fx.ChinaCommandCenter', 'fx.ChinaPowerPlant', 'fx.ChinaSupplyCenter', 'fx.CommandCenter',
    'fx.Dozer', 'fx.HeavyTank', 'fx.Heli', 'fx.Jet', 'fx.PowerPlant', 'fx.Ranger', 'fx.RedGuard', 'fx.SupplyCenter', 'fx.Truck', 'fx.WarFactory',
  ],
  upgrades: ['fx.UpgradeControlRods', 'fx.UpgradeSupplyLines'],
} as const satisfies { objects: readonly string[]; upgrades: readonly string[] };

export function skirmishRosterSets(): Roster {
  return { objects: new Set(skirmishRoster.objects), upgrades: new Set(skirmishRoster.upgrades) };
}

// ── the map ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Start positions of the two bases, world units on the 1,200 x 1,200 map. */
export const SKIRMISH_STARTS = [{ x: 150, y: 150 }, { x: 1050, y: 1050 }] as const;

const START_NAMES = ['player1Start', 'player2Start'];

function path(label: string, points: readonly [number, number][]): MapWaypoint[] {
  return points.map(([x, y], i) => ({
    name: `${label}${String.fromCharCode(97 + i)}`,
    pos: p3(x, y),
    labels: [label],
    ...(i < points.length - 1 ? { links: [`${label}${String.fromCharCode(98 + i)}`] } : {}),
  }));
}

/** Approach paths end at the start they are named for: `Center1` leads to start 1, `Flank2` to start 2 ... three waypoints each, far end first. */
export function skirmishWaypoints(): MapWaypoint[] {
  return [
    { name: START_NAMES[0] as string, pos: p3(150, 150) },
    { name: START_NAMES[1] as string, pos: p3(1050, 1050) },
    ...path('Center1', [[600, 600], [400, 400], [220, 220]]),
    ...path('Center2', [[600, 600], [800, 800], [980, 980]]),
    ...path('Flank1', [[1000, 300], [600, 250], [250, 150]]),
    ...path('Flank2', [[300, 1000], [600, 950], [950, 1050]]),
    ...path('Backdoor1', [[150, 1000], [100, 600], [120, 250]]),
    ...path('Backdoor2', [[1000, 150], [1100, 600], [1080, 950]]),
  ];
}

const square = (x0: number, y0: number, x1: number, y1: number): { x: number; y: number }[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

export function skirmishAreas(): MapArea[] {
  return [
    { name: 'InnerPerimeter1', points: square(50, 50, 250, 250), water: false, river: false },
    { name: 'OuterPerimeter1', points: square(0, 0, 400, 400), water: false, river: false },
    { name: 'InnerPerimeter2', points: square(950, 950, 1150, 1150), water: false, river: false },
    { name: 'OuterPerimeter2', points: square(800, 800, 1200, 1200), water: false, river: false },
    { name: 'CombatZone', points: square(400, 400, 800, 800), water: false, river: false },
  ];
}

/** The 120 x 120-cell map: flat, with the start waypoints, approach paths and areas above. */
export function skirmishMap(): MapSource {
  return flat(120, 120, 0, { id: 'fx.skirmish', waypoints: skirmishWaypoints(), areas: skirmishAreas() });
}

/** The same map as a `gen.sim-map/0` document, for scenario files. */
export function skirmishSimMap(): Record<string, unknown> {
  return {
    schema: 'gen.sim-map/0', id: 'fx.skirmish', recipe: { kind: 'flat', cells: [120, 120], height: 0 },
    waypoints: skirmishWaypoints().map((w) => ({ name: w.name, pos: [w.pos.x, w.pos.y, w.pos.z], ...(w.labels === undefined ? {} : { labels: w.labels }), ...(w.links === undefined ? {} : { links: w.links }) })),
    areas: skirmishAreas().map((a) => ({ name: a.name, points: a.points.map((p) => [p.x, p.y]) })),
  };
}
