#!/usr/bin/env node
// Writes the hand-authored GLA milestone WP-A synthetic scenarios (packages/sim/scenarios/synthetic/gla-a-*.json) WITHOUT recorded hashes.
// Run `npm run scenario -- packages/sim/scenarios/synthetic/gla-a-*.json --record` afterwards to add them.
// Every expectation is typed by hand from a stated BASIS (fixture:glaA's literal values, which are the stock INI's for the numbers that matter, and EA's rules), never read from a run.
// The pack is `fixture:glaA` (tests/fixtures/glaA.ts): fixture:gla plus WP-A's templates, a separate pack so the phase 0 scenarios keep their recorded hashes.
// The real-data twins (zh/gla-a-*) wait for WP-D's gen.rules/5 importer; this generator is the synthetic half of the plan's section 9 rows for WP-A.
import { writeFileSync } from 'node:fs';

const base = (id, description, over) => ({
  schema: 'gen.scenario/5', id, description,
  ruleset: { pack: 'fixture:glaA', schema: '^5' }, seed: 11,
  map: { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } },
  players: [
    { id: 'gla', faction: 'fxg.FactionGla', money: 5000, enemies: ['usa'] },
    { id: 'usa', faction: 'fx.FactionUsa', money: 5000, enemies: ['gla'] },
    { id: 'wild', faction: 'fx.FactionChina', money: 0 },
  ],
  objects: [], commands: [], run: { maxTicks: 300 }, ...over,
});
const withGla = (extra) => (sc) => ({ ...sc, players: sc.players.map((p) => (p.id === 'gla' ? { ...p, ...extra } : p)) });
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/synthetic/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
let n = 0;
const emit = (name, sc) => { out(name, sc); n++; };

// ── 1. the worker as a dozer ─────────────────────────────────────────────────────────────
emit('gla-a-worker', base('synthetic.gla-a-worker',
  'ai.worker as a dozer (EA WorkerAIUpdate). BASIS: the stock Barracks costs 600 and takes 10 s = 300 frames; GLA has no power plant and no consumer, so decision G-S1 (the literal 0/0 energy rule) doubles every GLA build: 600 ticks from the first work tick to the last. The worker is ordered to build at tick 1; the 600 is paid then; the build is 100 away so it begins within the first 100 ticks.',
  {
    objects: [{ ref: 'worker', template: 'fxg.WorkerA', owner: 'gla', pos: [200, 300] }],
    commands: [{ tick: 1, player: 'gla', type: 'build', objects: ['worker'], template: 'fxg.BarracksV', pos: [300, 300] }],
    run: { maxTicks: 1000 },
    expect: [
      { check: 'money', player: 'gla', is: 4400, atTick: 3 },
      { check: 'interval', from: { event: 'constructionBegan' }, to: { event: 'constructionCompleted' }, min: 600, max: 600 },
      { check: 'event', type: 'constructionCompleted', count: 1 },
      { check: 'exists', template: 'fxg.BarracksV', player: 'gla', count: 1 },
    ],
  }));

// ── 2. the worker as a gatherer, with and without Worker Shoes ───────────────────────────
const gather = (name, shoes) => emit(name, withGla({ money: 0, ...(shoes ? { upgrades: ['fxg.Upgrade_GLAWorkerShoes'] } : {}) })(base(`synthetic.${name}`,
  `ai.worker as a supply truck (EA WorkerAIUpdate, SupplyTruckAIUpdate). BASIS: valuePerSupplyBox 75 and MaxBoxes 1, so a trip delivers 75; UpgradedSupplyBoost 8 is added once the player owns Upgrade_GLAWorkerShoes${shoes ? ' (here owned: 83)' : ' (not owned: 75)'}. One dock order starts the loop (the truck machine keeps gathering with no further order). The stash is 300 from the supply source: a round trip with its dock visits is about 1,000 ticks (deliveries near ticks 774, 1767, 2760), so 3 deliveries fit in 3000 ticks.`,
  {
    objects: [
      { ref: 'stash', template: 'fxg.Stash', owner: 'gla', pos: [200, 200] },
      { ref: 'source', template: 'fx.SupplyDock', owner: 'wild', pos: [500, 200] },
      { ref: 'worker', template: 'fxg.WorkerA', owner: 'gla', pos: [300, 200] },
    ],
    commands: [{ tick: 1, player: 'gla', type: 'dock', objects: ['worker'], target: 'source' }],
    run: { maxTicks: 3000 },
    expect: [
      { check: 'event', type: 'supplyDelivered', min: 3 },
      { check: 'event', type: 'supplyDelivered', min: 3, where: { amount: shoes ? 83 : 75 } },
      { check: 'event', type: 'supplyDelivered', count: 0, where: { amount: shoes ? 75 : 83 } },
      { check: 'event', type: 'boxGained', min: 3 },
      { check: 'money', player: 'gla', min: shoes ? 249 : 225 },
    ],
  })));
gather('gla-a-worker-gather', false);
gather('gla-a-worker-shoes', true);

emit('gla-a-stash-free-worker', withGla({ money: 0 })(base('synthetic.gla-a-stash-free-worker',
  'A new Supply Stash spawns one free worker and forces it into "wanting" (EA SupplyCenterProductionExitUpdate.cpp:135): it gathers with no order. BASIS: one-shot spawn of one worker; the source is 300 from the stash, in reach (scan 700).',
  {
    objects: [
      { ref: 'source', template: 'fx.SupplyDock', owner: 'wild', pos: [500, 200] },
      { ref: 'stash', template: 'fxg.StashA', owner: 'gla', pos: [200, 200] },
    ],
    run: { maxTicks: 1500 },
    expect: [
      { check: 'templateCount', owner: 'gla', template: 'fxg.WorkerA', min: 1, max: 1, atTick: 100 },
      { check: 'templateCount', owner: 'gla', template: 'fxg.WorkerA', min: 1, max: 1 },
      { check: 'event', type: 'boxGained', min: 1 },
      { check: 'event', type: 'supplyDelivered', min: 1, where: { amount: 75 } },
      { check: 'money', player: 'gla', min: 75 },
    ],
  })));

// ── 3. holes ─────────────────────────────────────────────────────────────────────────────
const holeBase = (id, description, commands, expect, maxTicks) => base(id, description, {
  objects: [
    { ref: 'bar', template: 'fxg.BarracksV', owner: 'gla', pos: [300, 300] },
    { ref: 'foeBase', template: 'fxg.RealBarracksA', owner: 'usa', pos: [900, 900] },
  ],
  commands, run: { maxTicks }, expect,
});
emit('gla-a-hole-rebuild', holeBase('synthetic.gla-a-hole-rebuild',
  'RebuildHoleExposeDie + RebuildHoleBehavior (EA). BASIS (the stock GLAHoleBarracks block): HoleMaxHealth 500, WorkerRespawnDelay 20000 ms = 600 ticks, the worker rebuilds the Barracks free (isRebuild) at 10 s x 30 x 2 (G-S1) = 600 ticks. The Barracks is killed at tick 10: the hole stands at once; the worker comes 600 of the hole updates later (599 after the tick it was made in when the death ran before the updates, as a command does) and walks to the work spot (under 150 ticks); the site is built in 600; the hole and worker go; nothing is charged; the hole counts for victory, so GLA is never defeated while it stands.',
  [{ tick: 10, player: 'gla', type: 'debug.kill', objects: ['bar'] }],
  [
    { check: 'exists', template: 'fxg.HoleBarracksV', player: 'gla', count: 1, atTick: 11 },
    { check: 'exists', template: 'fxg.BarracksV', player: 'gla', count: 0, atTick: 11 },
    { check: 'exists', template: 'fxg.HoleBarracksV', player: 'gla', count: 1, atTick: 700 },
    { check: 'interval', from: { event: 'holeCreated' }, to: { event: 'rebuildStarted' }, min: 599, max: 600 },
    { check: 'interval', from: { event: 'rebuildStarted' }, to: { event: 'constructionBegan' }, min: 1, max: 150 },
    { check: 'interval', from: { event: 'constructionBegan' }, to: { event: 'constructionCompleted' }, min: 600, max: 600 },
    { check: 'event', type: 'holeCreated', count: 1, where: { structure: 'fxg.BarracksV' } },
    { check: 'event', type: 'rebuilt', count: 1, where: { template: 'fxg.BarracksV' } },
    { check: 'event', type: 'playerDefeated', count: 0 },
    { check: 'exists', template: 'fxg.HoleBarracksV', player: 'gla', count: 0 },
    { check: 'exists', template: 'fxg.WorkerA', player: 'gla', count: 0 },
    { check: 'exists', template: 'fxg.BarracksV', player: 'gla', count: 1 },
    { check: 'money', player: 'gla', is: 5000 },
  ], 1500));
emit('gla-a-hole-killed', holeBase('synthetic.gla-a-hole-killed',
  'A hole destroyed before its worker spawns leaves nothing (RebuildHoleBehavior::onDie destroys the worker and the hole; no worker was made). BASIS: the Barracks dies at tick 10 and its hole (object 3, after the two scenario objects) is killed at tick 100, 500 ticks before the worker would come. With the hole gone GLA owns no counting structure and is defeated.',
  [{ tick: 10, player: 'gla', type: 'debug.kill', objects: ['bar'] }, { tick: 100, player: 'gla', type: 'debug.kill', objects: ['#3'] }],
  [
    { check: 'exists', template: 'fxg.HoleBarracksV', player: 'gla', count: 1, atTick: 50 },
    { check: 'exists', template: 'fxg.HoleBarracksV', player: 'gla', count: 0 },
    { check: 'event', type: 'rebuildStarted', count: 0 },
    { check: 'exists', template: 'fxg.WorkerA', player: 'gla', count: 0 },
    { check: 'exists', template: 'fxg.BarracksV', player: 'gla', count: 0 },
    { check: 'victory', defeated: ['gla'], minTick: 100, maxTick: 110 },
  ], 1500));

// ── 4. salvage ───────────────────────────────────────────────────────────────────────────
emit('gla-a-salvage', base('synthetic.gla-a-salvage',
  'SalvageCrateCollide (EA SalvageCrateCollide.cpp:75): a unit that is both an armour and a weapon salvager takes ARMOUR first (no chance), then WEAPON (the stock WeaponChance is 100 %), never money before them. BASIS: four crates 100 apart on a line; the tank (60 a second = 2 a tick) reaches each 50 ticks after its order: crates 1 and 2 give armour ONE then TWO, crates 3 and 4 give weapon ONE then TWO; no money is paid (mutation 7 would pay it for crate 3).',
  {
    objects: [
      { ref: 'tank', template: 'fxg.SalvagerFull', owner: 'gla', pos: [100, 500] },
      { ref: 'c1', template: 'fxg.SalvageCrate', owner: 'wild', pos: [200, 500] },
      { ref: 'c2', template: 'fxg.SalvageCrate', owner: 'wild', pos: [300, 500] },
      { ref: 'c3', template: 'fxg.SalvageCrate', owner: 'wild', pos: [400, 500] },
      { ref: 'c4', template: 'fxg.SalvageCrate', owner: 'wild', pos: [500, 500] },
    ],
    commands: [
      { tick: 2, player: 'gla', type: 'move', objects: ['tank'], to: [200, 500] },
      { tick: 62, player: 'gla', type: 'move', objects: ['tank'], to: [300, 500] },
      { tick: 122, player: 'gla', type: 'move', objects: ['tank'], to: [400, 500] },
      { tick: 182, player: 'gla', type: 'move', objects: ['tank'], to: [500, 500] },
    ],
    run: { maxTicks: 260 },
    expect: [
      { check: 'setFlag', ref: 'tank', set: 'armor', flag: 'crateUpgradeOne', is: false, atTick: 20 },
      { check: 'setFlag', ref: 'tank', set: 'armor', flag: 'crateUpgradeOne', is: true, atTick: 58 },
      { check: 'setFlag', ref: 'tank', set: 'armor', flag: 'crateUpgradeTwo', is: true, atTick: 118 },
      { check: 'setFlag', ref: 'tank', set: 'armor', flag: 'crateUpgradeOne', is: false, atTick: 118 },
      { check: 'setFlag', ref: 'tank', set: 'weapon', flag: 'crateUpgradeOne', is: false, atTick: 118 },
      { check: 'setFlag', ref: 'tank', set: 'weapon', flag: 'crateUpgradeOne', is: true, atTick: 178 },
      { check: 'setFlag', ref: 'tank', set: 'weapon', flag: 'crateUpgradeTwo', is: true, atTick: 256 },
      { check: 'event', type: 'salvaged', count: 2, where: { kind: 'armor' } },
      { check: 'event', type: 'salvaged', count: 2, where: { kind: 'weapon' } },
      { check: 'event', type: 'salvaged', count: 0, where: { kind: 'money' } },
      { check: 'money', player: 'gla', is: 5000 },
    ],
  }));
emit('gla-a-salvage-drop', base('synthetic.gla-a-salvage-drop',
  'The salvage crate (EA CreateCrateDie: KilledByType SALVAGER, KillerScience SCIENCE_GLA, CreationChance 1.0): a salvager of a player with SCIENCE_GLA that kills a vehicle makes one crate where it died; a killer that is not a salvager makes none. BASIS: two passive 40-hit-point vehicles, one killed by a salvager tank (one shot of 40), one by a plain tank.',
  {
    objects: [
      { ref: 'salvager', template: 'fxg.SalvagerFull', owner: 'gla', pos: [200, 200] },
      { ref: 'victim1', template: 'fxg.DropTank', owner: 'usa', pos: [260, 200] },
      { ref: 'hunter', template: 'fxg.Hunter', owner: 'gla', pos: [200, 700] },
      { ref: 'victim2', template: 'fxg.DropTank', owner: 'usa', pos: [260, 700] },
    ],
    commands: [
      { tick: 2, player: 'gla', type: 'attackObject', objects: ['salvager'], target: 'victim1' },
      { tick: 2, player: 'gla', type: 'attackObject', objects: ['hunter'], target: 'victim2' },
    ],
    run: { maxTicks: 150 },
    expect: [
      { check: 'alive', ref: 'victim1', is: false },
      { check: 'alive', ref: 'victim2', is: false },
      { check: 'event', type: 'objectCreated', count: 1, where: { template: 'fxg.SalvageCrate' } },
    ],
  }));

// ── 5. fake buildings ────────────────────────────────────────────────────────────────────
emit('gla-a-fake-buildings', base('synthetic.gla-a-fake-buildings',
  'ReplaceObjectUpgrade (EA ReplaceObjectUpgrade.cpp:67): the Become Real upgrade destroys the fake and creates the real template at its place (a new, finished object; no hole; the fake is destroyed, not killed). BASIS: the upgrade costs 0 and takes 1 s = 30 ticks; the fake costs 125 (fxg.FakeBarracksA), the real one is fxg.RealBarracksA.',
  {
    objects: [{ ref: 'fake', template: 'fxg.FakeBarracksA', owner: 'gla', pos: [300, 300], yawDeg: 30 }],
    commands: [{ tick: 2, player: 'gla', type: 'upgrade', objects: ['fake'], upgrade: 'fxg.UpgradeBecomeRealA' }],
    run: { maxTicks: 150 },
    expect: [
      { check: 'exists', template: 'fxg.FakeBarracksA', player: 'gla', count: 1, atTick: 20 },
      { check: 'exists', template: 'fxg.FakeBarracksA', player: 'gla', count: 0 },
      { check: 'exists', template: 'fxg.RealBarracksA', player: 'gla', count: 1 },
      { check: 'event', type: 'holeCreated', count: 0 },
      { check: 'event', type: 'objectDied', count: 0 },
      { check: 'position', ref: 'fake', near: [300, 300], within: 1 },
    ],
  }));
emit('gla-a-fake-detonate', base('synthetic.gla-a-fake-detonate',
  'The fake building\'s Detonate button (`fireWeapon` of the suicide weapon, EA Command_DetonateFakeBuilding). BASIS: fxg.SuicideGun does 500 damage in radius 80; the enemy vehicle (100 hit points, passive) stands 40 away.',
  {
    objects: [
      { ref: 'fake', template: 'fxg.FakeBarracksA', owner: 'gla', pos: [300, 300] },
      { ref: 'brick', template: 'fxg.Brick', owner: 'usa', pos: [340, 300] },
    ],
    commands: [{ tick: 2, player: 'gla', type: 'fireWeapon', objects: ['fake'], slot: 'primary' }],
    run: { maxTicks: 100 },
    expect: [
      { check: 'event', type: 'weaponFired', min: 1, where: { weapon: 'fxg.SuicideGun' } },
      { check: 'alive', ref: 'brick', is: false },
    ],
  }));

// ── 6. Cash Bounty ───────────────────────────────────────────────────────────────────────
const bounty = (name, sciences, amount, note) => emit(name, withGla({ sciences })(base(`synthetic.${name}`,
  `CashBountyPower + Player::doBountyForKill (EA). BASIS: the victim vehicle costs 800; Bounty is 5 % / 10 % / 20 % for SCIENCE_CashBounty1..3 (fxg.SCIENCE_Bounty1..3), paid as ceil(800 x share) in float32 for an enemy kill; only the highest level applies. ${note}`,
  {
    objects: [
      { ref: 'cc', template: 'fxg.BountyCC', owner: 'gla', pos: [100, 100] },
      { ref: 'hunter', template: 'fxg.Hunter', owner: 'gla', pos: [300, 300] },
      { ref: 'victim', template: 'fxg.DropTank', owner: 'usa', pos: [350, 300] },
    ],
    commands: [{ tick: 2, player: 'gla', type: 'attackObject', objects: ['hunter'], target: 'victim' }],
    run: { maxTicks: 200 },
    expect: [
      { check: 'alive', ref: 'victim', is: false },
      { check: 'event', type: 'cashBounty', count: 1, where: { amount } },
      { check: 'money', player: 'gla', is: 5000 + amount },
    ],
  })));
bounty('gla-a-cash-bounty-1', ['fxg.SCIENCE_Bounty1'], 40, 'Level 1 only: 5 % = 40.');
bounty('gla-a-cash-bounty-2', ['fxg.SCIENCE_Bounty2'], 80, 'Level 2 only: 10 % = 80.');
bounty('gla-a-cash-bounty-3', ['fxg.SCIENCE_Bounty3'], 160, 'Level 3 only: 20 % = 160.');
bounty('gla-a-cash-bounty', ['fxg.SCIENCE_Bounty1', 'fxg.SCIENCE_Bounty2', 'fxg.SCIENCE_Bounty3'], 160, 'All three levels owned: the highest applies, 160, not 5 + 10 + 20 % = 280 (mutation 10).');

// ── 7. the Stinger Site ──────────────────────────────────────────────────────────────────
emit('gla-a-stinger-site', base('synthetic.gla-a-stinger-site',
  'SpawnPointProductionExitUpdate + SpawnBehavior (EA): the Stinger Site keeps three soldiers at its spawn points; a dead one is replaced SpawnReplaceDelay after it is noticed. BASIS: SpawnNumber 3, SpawnReplaceDelay 30000 ms = 900 ticks, noticed within one spawn tick (15). The first soldier (object 2) is killed at tick 100: two stand until the replacement, which cannot come before tick 1000 and comes by 1040.',
  {
    objects: [{ ref: 'site', template: 'fxg.StingerSite', owner: 'gla', pos: [400, 400] }],
    commands: [{ tick: 100, player: 'gla', type: 'debug.kill', objects: ['#2'] }],
    run: { maxTicks: 1100 },
    expect: [
      { check: 'templateCount', owner: 'gla', template: 'fxg.StingerSoldier', min: 3, max: 3, atTick: 60 },
      { check: 'templateCount', owner: 'gla', template: 'fxg.StingerSoldier', min: 2, max: 2, atTick: 990 },
      { check: 'templateCount', owner: 'gla', template: 'fxg.StingerSoldier', min: 3, max: 3, atTick: 1040 },
      { check: 'event', type: 'objectCreated', count: 4, where: { template: 'fxg.StingerSoldier' } },
    ],
  }));

// ── 8. the Demo Trap ─────────────────────────────────────────────────────────────────────
emit('gla-a-demo-trap', base('synthetic.gla-a-demo-trap',
  'DemoTrapUpdate (EA). BASIS (stock GLADemoTrap): TriggerDetonationRange 40, DefaultProximityMode, DetonateWhenKilled; the blast is the trap\'s death module (300 in radius 60 here). Proximity: a vehicle 30 away sets the trap off. Manual (fxg.TrapStrict starts manual): a vehicle on top of it does nothing until the Detonate button (a switchWeapon on the primary slot) at tick 200. Killed: a vehicle 55 away (outside 40, inside the blast) dies of the blast. All three vehicles have 100 hit points and cannot shoot.',
  {
    objects: [
      { ref: 'trapP', template: 'fxg.TrapA', owner: 'gla', pos: [400, 100] },
      { ref: 'brickP', template: 'fxg.Brick', owner: 'usa', pos: [430, 100] },
      { ref: 'trapM', template: 'fxg.TrapStrict', owner: 'gla', pos: [400, 300] },
      { ref: 'brickM', template: 'fxg.Brick', owner: 'usa', pos: [402, 300] },
      { ref: 'trapK', template: 'fxg.TrapA', owner: 'gla', pos: [700, 500] },
      { ref: 'brickK', template: 'fxg.Brick', owner: 'usa', pos: [755, 500] },
    ],
    commands: [
      { tick: 50, player: 'gla', type: 'debug.kill', objects: ['trapK'] },
      { tick: 200, player: 'gla', type: 'switchWeapon', objects: ['trapM'], slot: 'primary' },
    ],
    run: { maxTicks: 300 },
    expect: [
      { check: 'event', type: 'objectDied', count: 1, where: { victim: 'trapP' } },
      { check: 'exists', template: 'fxg.TrapA', player: 'gla', count: 1, atTick: 40 },
      { check: 'exists', template: 'fxg.TrapA', player: 'gla', count: 0, atTick: 100 },
      { check: 'exists', template: 'fxg.TrapStrict', player: 'gla', count: 1, atTick: 190 },
      { check: 'exists', template: 'fxg.TrapStrict', player: 'gla', count: 0, atTick: 230 },
      { check: 'alive', ref: 'brickP', is: false },
      { check: 'alive', ref: 'brickM', is: false },
      { check: 'alive', ref: 'brickK', is: false },
    ],
  }));

// ── 9. the Scud Storm ────────────────────────────────────────────────────────────────────
emit('gla-a-scud-storm', base('synthetic.gla-a-scud-storm',
  'The Scud Storm (EA SUPERWEAPON_ScudStorm: AttackNugget NumberOfShots 9, Reload 300000 ms, public timer). BASIS: 300,000 ms = 9,000 ticks; ready 9,000 ticks after completion and again 9,000 after it is fired at tick 9100 (so 18,100); exactly 9 shots, nine ticks apart, at the target (the second coordinate of the power); the weapon (80 in radius 30) destroys the 300 hit point building in four shots.',
  {
    objects: [
      { ref: 'site', template: 'fxg.ScudSite', owner: 'gla', pos: [200, 200] },
      { ref: 'target', template: 'fxg.Trapped', owner: 'usa', pos: [900, 900] },
    ],
    commands: [{ tick: 9100, player: 'gla', type: 'specialPower', objects: ['site'], power: 'fxg.PowerScud', pos: [900, 900] }],
    run: { maxTicks: 18200 },
    expect: [
      { check: 'power', player: 'gla', power: 'fxg.PowerScud', readyAtTick: 9000 },
      { check: 'power', player: 'gla', power: 'fxg.PowerScud', ready: false, atTick: 9150 },
      { check: 'power', player: 'gla', power: 'fxg.PowerScud', fired: 1 },
      { check: 'event', type: 'weaponFired', count: 9, where: { weapon: 'fxg.ScudGun' } },
      { check: 'alive', ref: 'target', is: false },
      { check: 'event', type: 'specialPowerReady', count: 2 },
      { check: 'interval', from: { event: 'specialPowerFired' }, to: { event: 'specialPowerReady' }, min: 9000, max: 9000 },
    ],
  }));

// ── 10. the Sneak Attack ─────────────────────────────────────────────────────────────────
emit('gla-a-sneak-attack', withGla({ sciences: ['fxg.SCIENCE_SneakAttack'] })(base('synthetic.gla-a-sneak-attack',
  'The Sneak Attack (EA GUI_COMMAND_SPECIAL_POWER_CONSTRUCT, OCL_CreateSneakAttackTunnelStart). BASIS: the stock start object lives 5000 ms = 150 ticks, then its death makes the tunnel, which joins the player\'s network; the power is shared-synced with Reload 150000 ms = 4500 ticks and ready the first time (a shared timer with the science owned). Placed at tick 5 near the command centre, in its sight.',
  {
    objects: [{ ref: 'cc', template: 'fxg.SneakCCReal', owner: 'gla', pos: [100, 100] }],
    commands: [{ tick: 5, player: 'gla', type: 'specialPowerConstruct', objects: ['cc'], power: 'fxg.PowerSneakReal', pos: [200, 150] }],
    run: { maxTicks: 300 },
    expect: [
      { check: 'exists', template: 'fxg.SneakStart', player: 'gla', count: 1, atTick: 100 },
      { check: 'exists', template: 'fxg.SneakNet', player: 'gla', count: 0, atTick: 100 },
      { check: 'exists', template: 'fxg.SneakStart', player: 'gla', count: 0, atTick: 200 },
      { check: 'exists', template: 'fxg.SneakNet', player: 'gla', count: 1, atTick: 200 },
      { check: 'interval', from: { event: 'objectCreated', where: { template: 'fxg.SneakStart' } }, to: { event: 'objectCreated', where: { template: 'fxg.SneakNet' } }, min: 149, max: 152 },
      { check: 'power', player: 'gla', power: 'fxg.PowerSneakReal', fired: 1 },
      { check: 'power', player: 'gla', power: 'fxg.PowerSneakReal', ready: false },
    ],
  })));

// ── 11. the GPS Scrambler ────────────────────────────────────────────────────────────────
emit('gla-a-gps-scrambler', withGla({ sciences: ['fxg.SCIENCE_GPSScrambler'] })(base('synthetic.gla-a-gps-scrambler',
  'GrantStealthBehavior (EA): the marker scans StartRadius 20 + RadiusGrowRate 10 PER UPDATE (the stock GPSScrambler_InvisibleMarker: 20, 100, 10, KindOf VEHICLE INFANTRY), so the radius is 30 on the tick it is made (tick 100) and 10 more each tick: it covers a unit 25 away at once, 55 away at tick 103 (radius 60 > 55, 50 is not), 85 away at tick 106 (90 > 85), and a unit 105 away never; an enemy in the circle is not an ally and is not granted. The plan\'s "10 per second" is not in the source.',
  {
    objects: [
      { ref: 'cc', template: 'fxg.GpsCCReal', owner: 'gla', pos: [100, 100] },
      { ref: 'a', template: 'fxg.Ghost', owner: 'gla', pos: [525, 500] },
      { ref: 'b', template: 'fxg.Ghost', owner: 'gla', pos: [555, 500] },
      { ref: 'c', template: 'fxg.Ghost', owner: 'gla', pos: [585, 500] },
      { ref: 'd', template: 'fxg.Ghost', owner: 'gla', pos: [605, 500] },
      { ref: 'foe', template: 'fxg.Ghost', owner: 'usa', pos: [500, 540] },
    ],
    commands: [{ tick: 100, player: 'gla', type: 'specialPower', objects: ['cc'], power: 'fxg.PowerGpsReal', pos: [500, 500] }],
    run: { maxTicks: 200 },
    expect: [
      { check: 'stealth', viewer: 'usa', ref: 'a', is: 'visible', atTick: 99 },
      { check: 'stealth', viewer: 'usa', ref: 'a', is: 'stealthed', atTick: 100 },
      { check: 'stealth', viewer: 'usa', ref: 'b', is: 'visible', atTick: 102 },
      { check: 'stealth', viewer: 'usa', ref: 'b', is: 'stealthed', atTick: 103 },
      { check: 'stealth', viewer: 'usa', ref: 'c', is: 'visible', atTick: 105 },
      { check: 'stealth', viewer: 'usa', ref: 'c', is: 'stealthed', atTick: 106 },
      { check: 'stealth', viewer: 'usa', ref: 'd', is: 'visible', atTick: 150 },
      { check: 'stealth', viewer: 'gla', ref: 'foe', is: 'visible', atTick: 150 },
      { check: 'stealth', viewer: 'usa', ref: 'a', is: 'stealthed', atTick: 199 },
    ],
  })));

// ── 12. the powers that already work ─────────────────────────────────────────────────────
const ambush = (level) => emit(`gla-a-ambush-${level}`, withGla({ sciences: [1, 2, 3].filter((l) => l <= level).map((l) => `fxg.SCIENCE_RebelAmbush${l}`) })(base(`synthetic.gla-a-ambush-${level}`,
  `Rebel Ambush ${level} (EA SUPERWEAPON_RebelAmbush${level}). BASIS: the stock lists create ${[4, 8, 16][level - 1]} Rebels (UpgradeOCL picks the highest science owned), FormationSpread 20 to 30, within 400 of the target; Reload 240000 ms on the player's shared timer (ready the first time).`,
  {
    objects: [{ ref: 'cc', template: 'fxg.AmbushCC', owner: 'gla', pos: [100, 100] }],
    commands: [{ tick: 5, player: 'gla', type: 'specialPower', objects: ['cc'], power: 'fxg.PowerAmbush', pos: [400, 400] }],
    run: { maxTicks: 60 },
    expect: [
      { check: 'templateCount', owner: 'gla', template: 'fxg.Rebel', min: [4, 8, 16][level - 1], max: [4, 8, 16][level - 1], atTick: 20 },
      { check: 'templateCount', owner: 'gla', template: 'fxg.Rebel', min: 0, max: 0, atTick: 4 },
      { check: 'power', player: 'gla', power: 'fxg.PowerAmbush', fired: 1 },
    ],
  })));
[1, 2, 3].forEach(ambush);

emit('gla-a-emergency-repair', withGla({ sciences: ['fxg.SCIENCE_EmergencyRepair1'] })(base('synthetic.gla-a-emergency-repair',
  'Emergency Repair 1 (EA SUPERWEAPON_RepairVehicles1: the marker heals vehicles within 100 once, 100 hit points at level 1). BASIS: an enemy Hunter (40 per shot, one shot every 30 ticks) shoots the GLA tank until it is killed at tick 80, so the tank has taken exactly three shots of 40 (400 -> 280); the power at tick 200 heals the vehicle within 100 of the target by 100 (-> 380) and leaves the one 150 away alone.',
  {
    objects: [
      { ref: 'cc', template: 'fxg.RepairCC', owner: 'gla', pos: [100, 100] },
      { ref: 'near', template: 'fx.Tank', owner: 'gla', pos: [330, 300] },
      { ref: 'far', template: 'fx.Tank', owner: 'gla', pos: [450, 300] },
      { ref: 'shooter', template: 'fxg.Hunter', owner: 'usa', pos: [330, 400] },
    ],
    commands: [
      { tick: 2, player: 'usa', type: 'attackObject', objects: ['shooter'], target: 'near' },
      { tick: 80, player: 'usa', type: 'debug.kill', objects: ['shooter'] },
      { tick: 200, player: 'gla', type: 'specialPower', objects: ['cc'], power: 'fxg.PowerRepairA', pos: [300, 300] },
    ],
    run: { maxTicks: 260 },
    expect: [
      { check: 'event', type: 'damaged', count: 3, where: { victim: 'near' } },
      { check: 'health', ref: 'near', min: 380, max: 380 },
      { check: 'health', ref: 'far', min: 400, max: 400 },
    ],
  })));

emit('gla-a-radar-van-scan', base('synthetic.gla-a-radar-van-scan',
  'The Radar Van Scan (EA SUPERWEAPON_RadarVanScan, RadarVanPing). BASIS: the van\'s Scan starts paused and the Radar Van Scan upgrade (given at tick 3) starts its timer: Reload 30000 ms = 900 ticks, so ready at tick 903; the ping has vision 150, lives 10000 ms = 300 ticks (deletion) and shrinks after 7500 ms. Fired at tick 920 on an enemy building at (800, 800) that nobody else can see: seen from tick 921 until the ping is gone.',
  {
    objects: [
      { ref: 'van', template: 'fxg.RadarVan', owner: 'gla', pos: [100, 100] },
      { ref: 'foe', template: 'fxg.Trapped', owner: 'usa', pos: [800, 800] },
    ],
    commands: [
      { tick: 3, player: 'gla', type: 'debug.setUpgrade', objects: ['van'], upgrade: 'fxg.Upgrade_RadarVanScan', on: true },
      { tick: 920, player: 'gla', type: 'specialPower', objects: ['van'], power: 'fxg.PowerRadarScan', pos: [800, 800] },
    ],
    run: { maxTicks: 1500 },
    expect: [
      { check: 'sight', viewer: 'gla', ref: 'foe', is: 'hidden', atTick: 910 },
      { check: 'sight', viewer: 'gla', ref: 'foe', is: 'visible', atTick: 930 },
      { check: 'sight', viewer: 'gla', ref: 'foe', is: 'visible', atTick: 1200 },
      { check: 'exists', template: 'fxg.RadarPing', player: 'gla', count: 1, atTick: 930 },
      { check: 'exists', template: 'fxg.RadarPing', player: 'gla', count: 0, atTick: 1240 },
      { check: 'power', player: 'gla', power: 'fxg.PowerRadarScan', fired: 1 },
    ],
  }));

emit('gla-a-anthrax', withGla({ sciences: ['fxg.SCIENCE_AnthraxBomb'] })(base('synthetic.gla-a-anthrax',
  'The Anthrax Bomb (EA SUPERWEAPON_AnthraxBomb). BASIS: a cargo plane comes from the map edge and lets the bomb go within DeliveryDistance 140 of the target; the bomb falls straight down (the plane\'s KeepContainerVelocityOnExit is the transport keys of WP-B) and dies 40 above the ground, firing AnthraxBombWeapon: 200 in radius 100 against the buildings\' edges. The building 20 from where it lands (and the one at the target, 120 away) take 200 of 300; the one 240 away takes none. The plane is the player\'s.',
  {
    objects: [
      { ref: 'cc', template: 'fxg.AnthraxCC', owner: 'gla', pos: [100, 100] },
      { ref: 'atTarget', template: 'fxg.Trapped', owner: 'usa', pos: [600, 400] },
      { ref: 'nearDrop', template: 'fxg.Trapped', owner: 'usa', pos: [600, 300] },
      { ref: 'beyond', template: 'fxg.Trapped', owner: 'usa', pos: [600, 520] },
    ],
    commands: [{ tick: 5, player: 'gla', type: 'specialPower', objects: ['cc'], power: 'fxg.PowerAnthrax', pos: [600, 400] }],
    run: { maxTicks: 250 },
    expect: [
      { check: 'event', type: 'payloadDelivered', count: 1 },
      { check: 'event', type: 'specialPowerCompleted', min: 1, where: { power: 'fxg.PowerAnthrax' } },
      { check: 'health', ref: 'nearDrop', min: 100, max: 100 },
      { check: 'health', ref: 'atTarget', min: 100, max: 100 },
      { check: 'health', ref: 'beyond', min: 300, max: 300 },
      { check: 'power', player: 'gla', power: 'fxg.PowerAnthrax', fired: 1 },
    ],
  })));

console.log(`wrote ${n} scenarios`);
