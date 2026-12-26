#!/usr/bin/env node
// Writes the hand-authored Milestone 6b WP-B synthetic scenarios (packages/sim/scenarios/synthetic/m6b-b-*.json) WITHOUT recorded hashes.
// Run `npm run scenario -- <file> --record` afterwards to add them. Every expected number is derived by hand from the fixture templates
// (packages/sim/tests/fixtures/m6bB.ts) and EA's rules, in the description of each scenario; none is read back from a run.
import { writeFileSync } from 'node:fs';

const flat = { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } };
const players = [
  { id: 'usa', faction: 'fx.FactionUsa', money: 100, enemies: ['china'] },
  { id: 'china', faction: 'fx.FactionChina', money: 0, enemies: ['usa'] },
];
const base = (id, description, over) => ({
  schema: 'gen.scenario/4', id, description, ruleset: { pack: 'fixture:m6b', schema: '^4' }, seed: 11, map: flat, players, objects: [], commands: [], ...over,
});
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/synthetic/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);

// ---- stealth ----------------------------------------------------------------------------------------------------------------------------
out('m6b-b-stealth', base('synthetic.m6b-b-stealth',
  'Stealth and detection. fx.B.Pathfinder (stealth delay 0, forbidden condition moving above 3) stands at (300, 300): usa perceives it as stealthed within a few ticks. A second one at (300, 600) stands 40 from a usa '
  + 'fx.B.Scanner (detector, 500 ms = 15-tick scan, range 100): detected. A third at (480, 600) is 140 from the scanner (range 100): still stealthed. At tick 80 the first is ordered to (500, 300); while it walks '
  + 'usa perceives it as visible (moving above the threshold drops stealth, mutation 12); long after it stops it is stealthed again. '
  + 'INDEPENDENT BASIS (StealthUpdate.cpp:131-940, StealthDetectorUpdate.cpp:88-426): a delay of 0 stealths on the first update; a detector marks objects of its enemies in range each scan for the period plus one tick, '
  + 'so a scanned object stays detected without a gap; moving above MoveThresholdSpeed is a forbidden condition.',
  {
    objects: [
      { ref: 'pf', template: 'fx.B.Pathfinder', owner: 'china', pos: [300, 300] },
      { ref: 'pf2', template: 'fx.B.Pathfinder', owner: 'china', pos: [300, 600] },
      { ref: 'pf3', template: 'fx.B.Pathfinder', owner: 'china', pos: [480, 600] },
      { ref: 'scan', template: 'fx.B.Scanner', owner: 'usa', pos: [340, 600] },
    ],
    commands: [{ tick: 80, player: 'china', type: 'move', objects: ['pf'], to: [500, 300] }],
    run: { maxTicks: 700 },
    expect: [
      { check: 'stealth', viewer: 'usa', ref: 'pf', is: 'stealthed', atTick: 60 },
      { check: 'stealth', viewer: 'usa', ref: 'pf2', is: 'detected', atTick: 60 },
      { check: 'stealth', viewer: 'usa', ref: 'pf3', is: 'stealthed', atTick: 60 },
      { check: 'stealth', viewer: 'usa', ref: 'pf', is: 'visible', atTick: 90 },
      { check: 'stealth', viewer: 'usa', ref: 'pf', is: 'stealthed', atTick: 690 },
      { check: 'stealth', viewer: 'china', ref: 'pf', is: 'visible', atTick: 60 },
    ],
  }));

// ---- garrison ---------------------------------------------------------------------------------------------------------------------------
out('m6b-b-garrison', base('synthetic.m6b-b-garrison',
  'Garrisons. A usa bunker (ContainMax 3) is entered by four usa rangers: three get in, the fourth is refused (mutation 13). A usa hut (ContainMax 4) and a usa Fire Base (ContainMax 4, ImmuneToClearBuildingAttacks) each '
  + 'hold two rangers; a china Microwave tank (killGarrisoned weapon: floor(damage 1) = one occupant per shot, one shot per 15 ticks, range 120) is ordered at the hut and a second at the Fire Base. The hut is emptied; '
  + 'the Fire Base keeps both rangers (mutation 14). '
  + 'INDEPENDENT BASIS (GarrisonContain.cpp, ContainModule): Admission is refused over ContainMax; DAMAGE_KILL_GARRISONED kills floor(amount) occupants per hit unless the building is immune; two shots clear the hut.',
  {
    objects: [
      { ref: 'bunker', template: 'fx.Bunker', owner: 'usa', pos: [600, 300] },
      { ref: 'r1', template: 'fx.Ranger', owner: 'usa', pos: [540, 300] },
      { ref: 'r2', template: 'fx.Ranger', owner: 'usa', pos: [540, 320] },
      { ref: 'r3', template: 'fx.Ranger', owner: 'usa', pos: [540, 340] },
      { ref: 'r4', template: 'fx.Ranger', owner: 'usa', pos: [540, 360] },
      { ref: 'hut', template: 'fx.B.Hut', owner: 'usa', pos: [300, 700] },
      { ref: 'h1', template: 'fx.Ranger', owner: 'usa', pos: [250, 700] },
      { ref: 'h2', template: 'fx.Ranger', owner: 'usa', pos: [250, 720] },
      { ref: 'fb', template: 'fx.B.FireBase', owner: 'usa', pos: [900, 700] },
      { ref: 'f1', template: 'fx.Ranger', owner: 'usa', pos: [850, 700] },
      { ref: 'f2', template: 'fx.Ranger', owner: 'usa', pos: [850, 720] },
      { ref: 'mw1', template: 'fx.B.Microwave', owner: 'china', pos: [300, 840] },
      { ref: 'mw2', template: 'fx.B.Microwave', owner: 'china', pos: [900, 840] },
    ],
    commands: [
      ...['r1', 'r2', 'r3', 'r4'].map((r) => ({ tick: 1, player: 'usa', type: 'enter', objects: [r], target: 'bunker' })),
      ...['h1', 'h2'].map((r) => ({ tick: 1, player: 'usa', type: 'enter', objects: [r], target: 'hut' })),
      ...['f1', 'f2'].map((r) => ({ tick: 1, player: 'usa', type: 'enter', objects: [r], target: 'fb' })),
      { tick: 150, player: 'china', type: 'attackObject', objects: ['mw1'], target: 'hut' },
      { tick: 150, player: 'china', type: 'attackObject', objects: ['mw2'], target: 'fb' },
    ],
    run: { maxTicks: 500 },
    expect: [
      { check: 'garrison', ref: 'bunker', count: 3, atTick: 140 },
      { check: 'alive', ref: 'r4' },
      { check: 'garrison', ref: 'hut', count: 2, atTick: 140 },
      { check: 'garrison', ref: 'fb', count: 2, atTick: 140 },
      { check: 'garrison', ref: 'hut', count: 0, atTick: 500 },
      { check: 'garrison', ref: 'fb', count: 2, atTick: 500 },
      { check: 'owner', ref: 'bunker', is: 'usa', atTick: 500 },
    ],
  }));

// ---- civilian collapse --------------------------------------------------------------------------------------------------------------------
out('m6b-b-civilian-collapse', base('synthetic.m6b-b-civilian-collapse',
  'A civilian bank (fx.B.Bank, height 100, StructureCollapse: delay 500..1000 ms = 15..30 ticks, damping 0) is killed at tick 10. It stays in the world as a ruin and sinks by its own height. '
  + 'INDEPENDENT BASIS (StructureCollapseUpdate.cpp:170-272): update k lowers it by (k-1) a with a = gravity (1 - damping) = 64 / 900 = 0.0711; it has sunk its own height at k = 54 (a * 53 * 54 / 2 = 101.7 >= 100, 52 * 53 gives 98.1), '
  + 'so the FINAL list runs 53 updates after the sink starts, which is 15..30 ticks after the death: 68..83 ticks after it (the unit test CV1 pins the altitude). The INITIAL list goes off at death. A ranger garrisoned inside walks out alive (DamagePercentToUnits default 0).',
  {
    objects: [
      { ref: 'bank', template: 'fx.B.Bank', owner: 'china', pos: [600, 600] },
      { ref: 'ranger', template: 'fx.Ranger', owner: 'china', pos: [550, 600] },
    ],
    commands: [
      { tick: 1, player: 'china', type: 'enter', objects: ['ranger'], target: 'bank' },
      { tick: 10, player: 'china', type: 'debug.kill', objects: ['bank'] },
    ],
    run: { maxTicks: 200 },
    expect: [
      { check: 'event', type: 'oclRequested', where: { ocl: 'fx.B.OclInitial' }, count: 1 },
      { check: 'interval', from: { event: 'objectDied', where: { victim: 'bank' } }, to: { event: 'oclRequested', where: { ocl: 'fx.B.OclFinal' } }, min: 68, max: 83 },
      { check: 'alive', ref: 'ranger' },
    ],
  }));

// ---- tech buildings -----------------------------------------------------------------------------------------------------------------------
out('m6b-b-tech-buildings', base('synthetic.m6b-b-tech-buildings',
  'Tech buildings. A derrick (fx.B.OilDerrick: autoDeposit every 12000 ms = 360 ticks, 200, capture bonus 1000) placed for usa pays usa 200 at ticks 360, 720 and 1080: money 100 + 600 = 700 at tick 1100. A scenario-placed '
  + 'derrick gets no capture bonus (the bonus is armed by the first period, "during load the team is set"; mutation 16 pays it at load and breaks every money check). A scenario cannot place a neutral object, so the pay-nobody-before-capture rule is pinned by the unit test TB1. '
  + 'INDEPENDENT BASIS (AutoDepositUpdate.cpp:105-216): deposit tick = creation + DepositTiming, then every DepositTiming; the owner must be a player.',
  {
    objects: [
      { ref: 'derrick', template: 'fx.B.OilDerrick', owner: 'usa', pos: [300, 300] },
    ],
    run: { maxTicks: 1100 },
    expect: [
      { check: 'money', player: 'usa', is: 100, atTick: 359 },
      { check: 'money', player: 'usa', is: 300, atTick: 361 },
      { check: 'money', player: 'usa', is: 700, atTick: 1100 },
      { check: 'money', player: 'china', is: 0, atTick: 1100 },
    ],
  }));

// ---- mines --------------------------------------------------------------------------------------------------------------------------------
out('m6b-b-mines', base('synthetic.m6b-b-mines',
  'Mines. A china fx.B.MineBarracks is given the mines upgrade at tick 5 and lays one ring of ceil(2 PI 86.85 / 60) = 10 mines (radius 56.85 + 30). A usa fx.B.ClearDozer (detector with ExtraRequiredKindOf mine, range = its '
  + 'vision 150) stands 80 east of the ring\'s east mine (686.85, 600) and is ordered to fire its mine-clearing weapon at it at tick 60: it finds the stealthed mine (mutation 11), disarms it without setting it off '
  + 'and takes no damage. A usa tank then drives across the ring toward the west and sets off at least one virtual mine. '
  + 'INDEPENDENT BASIS (GenerateMinefieldBehavior.cpp:378-457, MinefieldBehavior.cpp:275-335): ring count from the circumference over the mine diameter; mines are stealthed, a dozer\'s detector finds them; '
  + 'things clearing mines are immune while they collide; an enemy crossing the ring overlaps a mine (spacing 53 < diameter 60) and sets off one virtual mine of 100 damage.',
  {
    objects: [
      { ref: 'barracks', template: 'fx.B.MineBarracks', owner: 'china', pos: [600, 600] },
      { ref: 'dozer', template: 'fx.B.ClearDozer', owner: 'usa', pos: [767, 600] },
      { ref: 'tank', template: 'fx.Tank', owner: 'usa', pos: [600, 400] },
    ],
    commands: [
      { tick: 5, player: 'china', type: 'debug.setUpgrade', objects: ['barracks'], upgrade: 'fx.UpgradeMines', on: true },
      { tick: 60, player: 'usa', type: 'fireWeapon', objects: ['dozer'], slot: 'primary', pos: [686.85, 600] },
      { tick: 200, player: 'usa', type: 'move', objects: ['tank'], to: [600, 800] },
    ],
    run: { maxTicks: 700 },
    expect: [
      { check: 'templateCount', owner: 'china', template: 'fx.B.RealMine', min: 10, max: 10, atTick: 30 },
      { check: 'position', ref: 'dozer', near: [686.85, 600], within: 50, byTick: 300 },
      { check: 'object', ref: 'dozer', field: 'health', is: 200 },
      { check: 'event', type: 'mineDetonated', where: { victim: 'dozer' }, count: 0 },
      { check: 'event', type: 'mineDetonated', min: 1 },
    ],
  }));

// ---- battle plans -------------------------------------------------------------------------------------------------------------------------
out('m6b-b-battle-plans', base('synthetic.m6b-b-battle-plans',
  'Battle plans. A usa Strategy Center chooses Hold the Line at tick 1; the plan is active 210 ticks later (7,000 ms animation). A china rifleman (5 damage per 15 ticks) shoots a usa ranger from tick 300: every hit is 5 x 0.9 = 4.5 '
  + '(Hold the Line damage scalar). A second ranger, shot by a second china rifleman from tick 5 to tick 100 (before the plan is active), takes the plain 5 per hit. A ranger made later in the match gets the bonus too '
  + '(mutation 15) - see the unit test BP2; this scenario pins the timing. '
  + 'INDEPENDENT BASIS (BattlePlanUpdate.cpp:322-403, Player.cpp:3406-3640): the player\'s plan counts only while ACTIVE; a member takes damage x HoldTheLinePlanArmorDamageScalar.',
  {
    objects: [
      { ref: 'centre', template: 'fx.StrategyCentre', owner: 'usa', pos: [500, 500] },
      { ref: 'r1', template: 'fx.Ranger', owner: 'usa', pos: [700, 700] },
      { ref: 'e1', template: 'fx.B.Enemy', owner: 'china', pos: [850, 700] },
      { ref: 'r2', template: 'fx.Ranger', owner: 'usa', pos: [700, 900] },
      { ref: 'e2', template: 'fx.B.Enemy', owner: 'china', pos: [740, 900] },
    ],
    commands: [
      { tick: 1, player: 'usa', type: 'battlePlan', objects: ['centre'], plan: 'holdTheLine' },
      { tick: 5, player: 'china', type: 'attackObject', objects: ['e2'], target: 'r2' },
      { tick: 100, player: 'china', type: 'debug.kill', objects: ['e2'] },
      { tick: 300, player: 'china', type: 'attackObject', objects: ['e1'], target: 'r1' },
    ],
    run: { maxTicks: 480 },
    expect: [
      { check: 'event', type: 'damaged', where: { victim: 'r2', amount: 5 }, min: 5 },
      { check: 'event', type: 'damaged', where: { victim: 'r2', amount: 4.5 }, count: 0 },
      { check: 'event', type: 'damaged', where: { victim: 'r1', amount: 4.5 }, min: 5 },
      { check: 'event', type: 'damaged', where: { victim: 'r1', amount: 5 }, count: 0 },
    ],
  }));
