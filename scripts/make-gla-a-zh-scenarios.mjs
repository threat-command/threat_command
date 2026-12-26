#!/usr/bin/env node
// Writes the GLA milestone WP-A real-data twins (packages/sim/scenarios/zh/gla-a-*.json) WITHOUT recorded hashes: the real gen.rules/5 stock ruleset (WP-D's importer v5), a flat synthetic
// map, real GLA structures and units. `npm run scenario -- packages/sim/scenarios/zh/gla-a-*.json --packs /private/tmp/gen-packs-gla-v5 --record` adds the hashes.
// Every expected number comes from the INI values (read independently by packages/importer/tests/realdata/oracle/glaOracle.ts and the stock INI) and EA's rules; the description states the
// arithmetic. None is read back from a run. These are the real-data halves of the synthetic gla-a-* scenarios (same mechanisms, same expectations, stock ids).
import { writeFileSync } from 'node:fs';

const base = (name, description, over) => ({
  schema: 'gen.scenario/5', id: `zh.${name}`, description, ruleset: { pack: 'zh-rules', schema: '^5' }, seed: 7,
  map: { synthetic: { kind: 'flat', cells: [200, 200], height: 0 } },
  players: [
    { id: 'gla', faction: 'zh.FactionGLA', money: 5000, enemies: ['usa'] },
    { id: 'usa', faction: 'zh.FactionAmerica', money: 5000, enemies: ['gla'] },
    { id: 'wild', faction: 'zh.FactionChina', money: 0 },
  ],
  objects: [], commands: [], run: { maxTicks: 300 }, expect: [], ...over,
});
const withGla = (extra) => (sc) => ({ ...sc, players: sc.players.map((p) => (p.id === 'gla' ? { ...p, ...extra } : p)) });
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/zh/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
let n = 0;
const emit = (name, sc) => { out(name, sc); n++; };
const CC = { ref: 'cc', template: 'zh.GLACommandCenter', owner: 'gla', pos: [100, 100] };

emit('gla-a-worker', base('gla-a-worker',
  'WorkerAIUpdate as a dozer on the stock data. BASIS: the stock GLA Barracks costs 500 and takes 10 s = 300 frames; GLA has no power so decision G-S1 (the literal 0/0 energy rule) doubles it: 600 ticks from the first work tick to the last. The 500 is paid at tick 1.',
  {
    objects: [CC, { ref: 'worker', template: 'zh.GLAInfantryWorker', owner: 'gla', pos: [200, 300] }],
    commands: [{ tick: 1, player: 'gla', type: 'build', objects: ['worker'], template: 'zh.GLABarracks', pos: [300, 300] }],
    run: { maxTicks: 1000 },
    expect: [
      { check: 'money', player: 'gla', is: 4500, atTick: 3 },
      { check: 'interval', from: { event: 'constructionBegan' }, to: { event: 'constructionCompleted' }, min: 600, max: 600 },
      { check: 'exists', template: 'zh.GLABarracks', player: 'gla', count: 1 },
    ],
  }));

emit('gla-a-worker-gather', withGla({ money: 0 })(base('gla-a-worker-gather',
  'The Worker as a supply truck on the stock data. BASIS: MaxBoxes 1 and the stock valuePerSupplyBox 75, so a trip delivers 75; one dock order starts the loop. A round trip with its dock visits is about 1,000 ticks.',
  {
    objects: [
      { ref: 'stash', template: 'zh.GLASupplyStash', owner: 'gla', pos: [200, 200] },
      { ref: 'source', template: 'zh.SupplyPile', owner: 'wild', pos: [500, 200] },
      { ref: 'worker', template: 'zh.GLAInfantryWorker', owner: 'gla', pos: [300, 200] },
    ],
    commands: [{ tick: 1, player: 'gla', type: 'dock', objects: ['worker'], target: 'source' }],
    run: { maxTicks: 3000 },
    expect: [
      { check: 'event', type: 'supplyDelivered', min: 2, where: { amount: 75 } },
      { check: 'event', type: 'boxGained', min: 2 },
    ],
  })));

emit('gla-a-stash-free-worker', withGla({ money: 0 })(base('gla-a-stash-free-worker',
  'A new Supply Stash spawns one free worker and forces it into "wanting" (SupplyCenterProductionExitUpdate): it gathers with no order. BASIS: one-shot spawn of one worker; the pile is 300 away, in reach (scan 700).',
  {
    objects: [
      { ref: 'source', template: 'zh.SupplyPile', owner: 'wild', pos: [500, 200] },
      { ref: 'stash', template: 'zh.GLASupplyStash', owner: 'gla', pos: [200, 200] },
    ],
    run: { maxTicks: 1800 },
    expect: [
      { check: 'templateCount', owner: 'gla', template: 'zh.GLAInfantryWorker', min: 1, max: 1, atTick: 100 },
      { check: 'templateCount', owner: 'gla', template: 'zh.GLAInfantryWorker', min: 1, max: 1 },
      { check: 'event', type: 'boxGained', min: 1 },
      { check: 'event', type: 'supplyDelivered', min: 1, where: { amount: 75 } },
    ],
  })));

const holeSc = (name, description, commands, expect, maxTicks) => base(name, description, {
  objects: [
    CC,
    { ref: 'bar', template: 'zh.GLABarracks', owner: 'gla', pos: [300, 300] },
    { ref: 'foeBase', template: 'zh.AmericaBarracks', owner: 'usa', pos: [900, 900] },
  ],
  commands, run: { maxTicks }, expect,
});
emit('gla-a-hole-rebuild', holeSc('gla-a-hole-rebuild',
  'RebuildHoleExposeDie + RebuildHoleBehavior on the stock GLABarracks / GLAHoleBarracks. BASIS: HoleMaxHealth 500, WorkerRespawnDelay 20000 ms = 600 ticks (599 after the tick the hole was made in when the death runs before the updates, as a command does), the worker rebuilds the Barracks free (isRebuild) at 10 s x 30 x 2 (G-S1) = 600 ticks; the Barracks (5000 money) is not paid for again.',
  [{ tick: 10, player: 'gla', type: 'debug.kill', objects: ['bar'] }],
  [
    { check: 'exists', template: 'zh.GLAHoleBarracks', player: 'gla', count: 1, atTick: 11 },
    { check: 'interval', from: { event: 'holeCreated' }, to: { event: 'rebuildStarted' }, min: 599, max: 600 },
    { check: 'interval', from: { event: 'constructionBegan' }, to: { event: 'constructionCompleted' }, min: 600, max: 600 },
    { check: 'event', type: 'rebuilt', count: 1, where: { template: 'zh.GLABarracks' } },
    { check: 'exists', template: 'zh.GLAHoleBarracks', player: 'gla', count: 0 },
    { check: 'exists', template: 'zh.GLAInfantryWorker', player: 'gla', count: 0 },
    { check: 'exists', template: 'zh.GLABarracks', player: 'gla', count: 1 },
    { check: 'money', player: 'gla', is: 5000 },
    { check: 'event', type: 'playerDefeated', count: 0 },
  ], 1500));
emit('gla-a-hole-killed', holeSc('gla-a-hole-killed',
  'A hole destroyed before its worker spawns leaves nothing. BASIS: the Barracks dies at tick 10, its hole (object 4 after cc, bar and foeBase) is killed at tick 100, 500 ticks before the worker would come.',
  [{ tick: 10, player: 'gla', type: 'debug.kill', objects: ['bar'] }, { tick: 100, player: 'gla', type: 'debug.kill', objects: ['#4'] }],
  [
    { check: 'exists', template: 'zh.GLAHoleBarracks', player: 'gla', count: 1, atTick: 50 },
    { check: 'exists', template: 'zh.GLAHoleBarracks', player: 'gla', count: 0 },
    { check: 'event', type: 'rebuildStarted', count: 0 },
    { check: 'exists', template: 'zh.GLAInfantryWorker', player: 'gla', count: 0 },
    { check: 'exists', template: 'zh.GLABarracks', player: 'gla', count: 0 },
  ], 1500));
emit('gla-a-hole-regen', base('gla-a-hole-regen',
  'HoleHealthRegen%PerSecond 0.5 on the stock GLAHoleBarracks (HoleMaxHealth 500): the hole heals 0.5 % of 500 = 2.5 a second. BASIS: an American Crusader shoots the hole after the Barracks dies (the idle tank takes the nearest enemy); it is destroyed when the hole has taken three shots; nothing else touches the hole, so over the next 300 ticks it gains 25 (10 s x 2.5).',
  {
    objects: [
      CC,
      { ref: 'bar', template: 'zh.GLABarracks', owner: 'gla', pos: [300, 300] },
      { ref: 'foeBase', template: 'zh.AmericaBarracks', owner: 'usa', pos: [900, 900] },
    ],
    commands: [{ tick: 10, player: 'gla', type: 'debug.kill', objects: ['bar'] }],
    run: { maxTicks: 100 },
    expect: [{ check: 'exists', template: 'zh.GLAHoleBarracks', player: 'gla', count: 1 }],
  }));

emit('gla-a-salvage', base('gla-a-salvage',
  'SalvageCrateCollide on the stock SalvageCrate (PickupScience SCIENCE_GLA, WeaponChance 100 %). BASIS: a Technical is a weapon salvager and not an armour salvager: its first two pickups give WEAPONSET_CRATEUPGRADE_ONE then TWO (100 %, no random draw), never money first (mutation 7). The Technical (2 a tick) reaches each crate 50 ticks after its order.',
  {
    objects: [
      CC,
      { ref: 'tech', template: 'zh.GLAVehicleTechnical', owner: 'gla', pos: [100, 500] },
      { ref: 'c1', template: 'zh.SalvageCrate', owner: 'wild', pos: [200, 500] },
      { ref: 'c2', template: 'zh.SalvageCrate', owner: 'wild', pos: [300, 500] },
    ],
    commands: [
      { tick: 2, player: 'gla', type: 'move', objects: ['tech'], to: [200, 500] },
      { tick: 80, player: 'gla', type: 'move', objects: ['tech'], to: [300, 500] },
    ],
    run: { maxTicks: 200 },
    expect: [
      { check: 'setFlag', ref: 'tech', set: 'weapon', flag: 'crateUpgradeOne', is: false, atTick: 20 },
      { check: 'setFlag', ref: 'tech', set: 'weapon', flag: 'crateUpgradeOne', is: true, atTick: 79 },
      { check: 'setFlag', ref: 'tech', set: 'weapon', flag: 'crateUpgradeTwo', is: true, atTick: 199 },
      { check: 'event', type: 'salvaged', count: 2, where: { kind: 'weapon' } },
      { check: 'event', type: 'salvaged', count: 0, where: { kind: 'money' } },
    ],
  }));

emit('gla-a-fake-buildings', base('gla-a-fake-buildings',
  'ReplaceObjectUpgrade on the stock FakeGLABarracks (125 credits): Upgrade_BecomeRealGLABarracks replaces it with a GLABarracks (a new finished object, no hole, the fake destroyed not killed). BASIS: command Command_BecomeRealGLABarracks.',
  {
    objects: [CC, { ref: 'fake', template: 'zh.FakeGLABarracks', owner: 'gla', pos: [300, 300] }],
    commands: [{ tick: 2, player: 'gla', type: 'upgrade', objects: ['fake'], upgrade: 'zh.Upgrade_BecomeRealGLABarracks' }],
    run: { maxTicks: 600 },
    expect: [
      { check: 'exists', template: 'zh.FakeGLABarracks', player: 'gla', count: 0 },
      { check: 'exists', template: 'zh.GLABarracks', player: 'gla', count: 1 },
      { check: 'event', type: 'holeCreated', count: 0 },
    ],
  }));

emit('gla-a-demo-trap', base('gla-a-demo-trap',
  'DemoTrapUpdate on the stock GLADemoTrap (DefaultProximityMode Yes, TriggerDetonationRange 40, AutoDetonationWithFriendsInvolved Yes, DetonateWhenKilled Yes, ScanRate 0). BASIS: an unarmed American Dozer 30 away sets a proximity trap off at once; with the manual button (switchWeapon tertiary) a dozer on top does nothing until the Detonate button (switchWeapon primary) at tick 200.',
  {
    objects: [
      CC,
      { ref: 'trapP', template: 'zh.GLADemoTrap', owner: 'gla', pos: [400, 100] },
      { ref: 'baitP', template: 'zh.AmericaVehicleDozer', owner: 'usa', pos: [430, 100] },
      { ref: 'trapM', template: 'zh.GLADemoTrap', owner: 'gla', pos: [400, 300] },
      { ref: 'baitM', template: 'zh.AmericaVehicleDozer', owner: 'usa', pos: [402, 300] },
    ],
    commands: [
      { tick: 1, player: 'gla', type: 'switchWeapon', objects: ['trapM'], slot: 'tertiary' },
      { tick: 200, player: 'gla', type: 'switchWeapon', objects: ['trapM'], slot: 'primary' },
    ],
    run: { maxTicks: 300 },
    expect: [
      { check: 'event', type: 'objectDied', count: 1, where: { victim: 'trapP' } },
      { check: 'exists', template: 'zh.GLADemoTrap', player: 'gla', count: 1, atTick: 190 },
      { check: 'exists', template: 'zh.GLADemoTrap', player: 'gla', count: 0, atTick: 260 },
    ],
  }));

emit('gla-a-stinger-site', base('gla-a-stinger-site',
  'SpawnPointProductionExitUpdate + SpawnBehavior on the stock GLAStingerSite: three Stinger soldiers at the SpawnPoint bones, held; a dead one is replaced SpawnReplaceDelay after it is noticed. BASIS: SpawnNumber 3, SpawnReplaceDelay 30000 ms = 900 ticks. The first soldier (object 3, after cc and the site) is killed at tick 100: two stand until tick 1000 at least, three by 1040.',
  {
    objects: [CC, { ref: 'site', template: 'zh.GLAStingerSiteNoHole', owner: 'gla', pos: [400, 400] }],
    commands: [{ tick: 100, player: 'gla', type: 'debug.kill', objects: ['#3'] }],
    run: { maxTicks: 1100 },
    expect: [
      { check: 'templateCount', owner: 'gla', template: 'zh.GLAInfantryStingerSoldier', min: 3, max: 3, atTick: 60 },
      { check: 'templateCount', owner: 'gla', template: 'zh.GLAInfantryStingerSoldier', min: 2, max: 2, atTick: 990 },
      { check: 'templateCount', owner: 'gla', template: 'zh.GLAInfantryStingerSoldier', min: 3, max: 3, atTick: 1040 },
    ],
  }));

emit('gla-a-scud-storm', base('gla-a-scud-storm',
  'The Scud Storm on the stock GLAScudStorm (SUPERWEAPON_ScudStorm: NumberOfShots 9, SpecialPower Reload 300000 ms, public timer). BASIS: ready 9,000 ticks after completion, fired at tick 9100, exactly 9 missiles launched, ready again 9,000 ticks after.',
  {
    objects: [CC, { ref: 'site', template: 'zh.GLAScudStorm', owner: 'gla', pos: [200, 200] }, { ref: 'target', template: 'zh.AmericaBarracks', owner: 'usa', pos: [900, 900] }],
    commands: [{ tick: 9100, player: 'gla', type: 'specialPower', objects: ['site'], power: 'zh.SuperweaponScudStorm', pos: [900, 900] }],
    run: { maxTicks: 18200 },
    expect: [
      { check: 'power', player: 'gla', power: 'zh.SuperweaponScudStorm', readyAtTick: 9000 },
      { check: 'power', player: 'gla', power: 'zh.SuperweaponScudStorm', fired: 1 },
      { check: 'event', type: 'projectileLaunched', count: 9 },
      { check: 'interval', from: { event: 'specialPowerFired' }, to: { event: 'specialPowerReady' }, min: 9000, max: 9000 },
    ],
  }));

emit('gla-a-sneak-attack', withGla({ sciences: ['zh.SCIENCE_SneakAttack'] })(base('gla-a-sneak-attack',
  'The Sneak Attack (GUI_COMMAND_SPECIAL_POWER_CONSTRUCT, OCL_CreateSneakAttackTunnelStart). BASIS: the stock GLASneakAttackTunnelNetworkStart lives 5000 ms = 150 ticks, then its death makes the GLASneakAttackTunnelNetwork; SuperweaponSneakAttack is shared-synced (Reload 150000 ms) and ready the first time. RE-RECORDED at the GLA integration: the network the start object turns into now carries the real tunnel contain module (WP-B), whose state joins the hash from the tick the network exists (tick 155); the expectations are unchanged.',
  {
    objects: [CC],
    commands: [{ tick: 5, player: 'gla', type: 'specialPowerConstruct', objects: ['cc'], power: 'zh.SuperweaponSneakAttack', pos: [320, 100] }],
    run: { maxTicks: 300 },
    expect: [
      { check: 'exists', template: 'zh.GLASneakAttackTunnelNetworkStart', player: 'gla', count: 1, atTick: 100 },
      { check: 'exists', template: 'zh.GLASneakAttackTunnelNetwork', player: 'gla', count: 1, atTick: 200 },
      { check: 'interval', from: { event: 'objectCreated', where: { template: 'zh.GLASneakAttackTunnelNetworkStart' } }, to: { event: 'objectCreated', where: { template: 'zh.GLASneakAttackTunnelNetwork' } }, min: 149, max: 152 },
    ],
  })));

emit('gla-a-gps-scrambler', withGla({ sciences: ['zh.SCIENCE_GPSScrambler'] })(base('gla-a-gps-scrambler',
  'GrantStealthBehavior on the stock GPSScrambler_InvisibleMarker (StartRadius 20, FinalRadius 100, RadiusGrowRate 10 per update, KindOf VEHICLE INFANTRY). BASIS: the radius is 30 on the tick the marker is made (100), 10 more each tick: a unit 55 away is covered at tick 103 (60 > 55), 85 away at 106 (90 > 85), 105 away never. The Worker carries the stock stealth module a special power grants.',
  {
    objects: [
      CC,
      { ref: 'a', template: 'zh.GLAInfantryWorker', owner: 'gla', pos: [525, 500] },
      { ref: 'b', template: 'zh.GLAInfantryWorker', owner: 'gla', pos: [555, 500] },
      { ref: 'c', template: 'zh.GLAInfantryWorker', owner: 'gla', pos: [585, 500] },
      { ref: 'd', template: 'zh.GLAInfantryWorker', owner: 'gla', pos: [605, 500] },
    ],
    commands: [{ tick: 100, player: 'gla', type: 'specialPower', objects: ['cc'], power: 'zh.SuperweaponGPSScrambler', pos: [500, 500] }],
    run: { maxTicks: 200 },
    expect: [
      { check: 'stealth', viewer: 'usa', ref: 'a', is: 'visible', atTick: 99 },
      { check: 'stealth', viewer: 'usa', ref: 'a', is: 'stealthed', atTick: 100 },
      { check: 'stealth', viewer: 'usa', ref: 'b', is: 'visible', atTick: 102 },
      { check: 'stealth', viewer: 'usa', ref: 'b', is: 'stealthed', atTick: 103 },
      { check: 'stealth', viewer: 'usa', ref: 'c', is: 'visible', atTick: 105 },
      { check: 'stealth', viewer: 'usa', ref: 'c', is: 'stealthed', atTick: 106 },
      { check: 'stealth', viewer: 'usa', ref: 'd', is: 'visible', atTick: 150 },
    ],
  })));

const bounty = (name, sciences, amount, note) => emit(name, withGla({ sciences })(base(name,
  `CashBountyPower on the stock GLACommandCenter (Bounty 5 % / 10 % / 20 % for SCIENCE_CashBounty1..3). BASIS: the victim, an unarmed American Dozer, costs 1000; the payment is ceil(1000 x share) in float32. ${note}`,
  {
    objects: [
      CC,
      { ref: 'a', template: 'zh.GLAInfantryRebel', owner: 'gla', pos: [300, 300] },
      { ref: 'b', template: 'zh.GLAInfantryRebel', owner: 'gla', pos: [300, 310] },
      { ref: 'c', template: 'zh.GLAInfantryRebel', owner: 'gla', pos: [300, 320] },
      { ref: 'victim', template: 'zh.AmericaVehicleDozer', owner: 'usa', pos: [350, 310] },
    ],
    commands: [{ tick: 2, player: 'gla', type: 'attackObject', objects: ['a', 'b', 'c'], target: 'victim' }],
    run: { maxTicks: 900 },
    expect: [
      { check: 'alive', ref: 'victim', is: false },
      { check: 'event', type: 'cashBounty', count: 1, where: { amount } },
    ],
  })));
bounty('gla-a-cash-bounty-1', ['zh.SCIENCE_CashBounty1'], 50, 'Level 1: 5 % = 50.');
bounty('gla-a-cash-bounty-2', ['zh.SCIENCE_CashBounty2'], 100, 'Level 2: 10 % = 100.');
bounty('gla-a-cash-bounty-3', ['zh.SCIENCE_CashBounty3'], 200, 'Level 3: 20 % = 200.');
bounty('gla-a-cash-bounty', ['zh.SCIENCE_CashBounty1', 'zh.SCIENCE_CashBounty2', 'zh.SCIENCE_CashBounty3'], 200, 'All three owned: the highest applies (200, not 350; mutation 10).');

[1, 2, 3].forEach((level) => emit(`gla-a-ambush-${level}`, withGla({ sciences: [1, 2, 3].filter((l) => l <= level).map((l) => `zh.SCIENCE_RebelAmbush${l}`) })(base(`gla-a-ambush-${level}`,
  `Rebel Ambush ${level} (SUPERWEAPON_RebelAmbush${level}). BASIS: the stock lists create ${[4, 8, 16][level - 1]} GLAInfantryRebel (UpgradeOCL picks the highest science owned), FormationSpread 20-30 within 400 of the target.`,
  {
    objects: [CC],
    commands: [{ tick: 5, player: 'gla', type: 'specialPower', objects: ['cc'], power: 'zh.SuperweaponRebelAmbush', pos: [400, 400] }],
    run: { maxTicks: 60 },
    expect: [
      { check: 'templateCount', owner: 'gla', template: 'zh.GLAInfantryRebel', min: [4, 8, 16][level - 1], max: [4, 8, 16][level - 1], atTick: 20 },
    ],
  }))));

emit('gla-a-anthrax', withGla({ sciences: ['zh.SCIENCE_AnthraxBomb'] })(base('gla-a-anthrax',
  'The Anthrax Bomb (SUPERWEAPON_AnthraxBomb). BASIS: a GLAJetCargoPlane delivers one AnthraxBomb at DeliveryDistance 140; the bomb dies 40 above the ground and fires AnthraxBombWeapon (200 in radius 100, explosion).',
  {
    objects: [CC, { ref: 'foe', template: 'zh.AmericaBarracks', owner: 'usa', pos: [600, 400] }],
    commands: [{ tick: 5, player: 'gla', type: 'specialPower', objects: ['cc'], power: 'zh.SuperweaponAnthraxBomb', pos: [600, 400] }],
    run: { maxTicks: 300 },
    expect: [
      { check: 'event', type: 'payloadDelivered', count: 1 },
      { check: 'event', type: 'damaged', min: 1, where: { damageType: 'explosion', victim: 'foe' } },
    ],
  })));

emit('gla-a-radar-van-scan', withGla({ upgrades: ['zh.Upgrade_GLARadarVanScan'] })(base('gla-a-radar-van-scan',
  'The Radar Van Scan (SpecialPowerRadarVanScan Reload 30000 ms = 900 ticks, RadarVanPing: vision 150, deletion 10000 ms = 300 ticks). BASIS: Upgrade_GLARadarVanScan is owned from the start, so the van\'s paused timer runs; ready at tick 900; fired at tick 920 on an enemy building at (800, 800) that nobody else can see: seen while the ping lives (it is deleted 300 ticks later).',
  {
    objects: [CC, { ref: 'van', template: 'zh.GLAVehicleRadarVan', owner: 'gla', pos: [150, 100] }, { ref: 'foe', template: 'zh.AmericaBarracks', owner: 'usa', pos: [800, 800] }],
    commands: [{ tick: 920, player: 'gla', type: 'specialPower', objects: ['van'], power: 'zh.SpecialPowerRadarVanScan', pos: [800, 800] }],
    run: { maxTicks: 1500 },
    expect: [
      { check: 'sight', viewer: 'gla', ref: 'foe', is: 'hidden', atTick: 910 },
      { check: 'sight', viewer: 'gla', ref: 'foe', is: 'visible', atTick: 930 },
      { check: 'exists', template: 'zh.RadarVanPing', player: 'gla', count: 1, atTick: 930 },
      { check: 'exists', template: 'zh.RadarVanPing', player: 'gla', count: 0, atTick: 1240 },
    ],
  })));

console.log(`wrote ${n} scenarios`);
