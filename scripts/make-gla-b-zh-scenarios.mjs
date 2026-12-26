#!/usr/bin/env node
// Writes the GLA WP-B zh twins (packages/sim/scenarios/zh/gla-b-*.json) WITHOUT recorded hashes; they need the gen.rules/5 pack (`--packs /private/tmp/gen-packs-gla-v5`).
// Every number comes from the compiled v5 pack, whose values the importer's gla.real.test.ts checks against the INI (oracle), read here by object id; the arithmetic is in each description.
//   node scripts/make-gla-b-zh-scenarios.mjs [packs dir]     then     npm run scenario -- packages/sim/scenarios/zh/gla-b-*.json --packs <dir> --record
import { readFileSync, writeFileSync } from 'node:fs';

const packs = process.argv[2] ?? '/private/tmp/gen-packs-gla-v5';
const load = (k) => JSON.parse(readFileSync(`${packs}/zh-rules/rules/${k}.json`, 'utf8')).entries;
const objects = load('objects');
const weapons = load('weapons');
const obj = (id) => objects.find((o) => o.id === id) ?? (() => { throw new Error(`no ${id}`); })();
const comp = (id, type) => obj(id).components.find((c) => c.type === type)?.config;
const hp = (id) => obj(id).components.find((c) => c.type.startsWith('body.')).config.maxHealth;
const weapon = (id) => weapons.find((w) => w.id === id);
const ticks = (ms) => Math.ceil((ms * 30) / 1000);

const base = (id, description, over) => ({
  schema: 'gen.scenario/5', id, description,
  ruleset: { pack: 'zh-rules', schema: '^5' }, seed: 11,
  map: { synthetic: { kind: 'flat', cells: [200, 200], height: 0 } },
  players: [{ id: 'gla', faction: 'zh.FactionGLA', money: 5000, enemies: ['usa'] }, { id: 'usa', faction: 'zh.FactionAmerica', money: 5000, enemies: ['gla'] }],
  objects: [], commands: [], run: { maxTicks: 300 }, ...over,
});
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/zh/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
const o = (ref, template, owner, x, y) => ({ ref, template, owner, pos: [x, y] });

// ── tunnel network ────────────────────────────────────────────────────────────────────────
const cap = JSON.parse(readFileSync(`${packs}/zh-rules/rules/gameData.json`, 'utf8')).entries[0].maxTunnelCapacity;
const heal = ticks(comp('zh.GLATunnelNetwork', 'container.tunnel').timeForFullHealMs);
const rebels = Array.from({ length: cap + 1 }, (_, i) => o(`r${i + 1}`, 'zh.GLAInfantryRebel', 'gla', i < 6 ? 150 + i * 14 : 590 + (i - 6) * 14, 300));
out('gla-b-tunnel', base('zh.gla-b-tunnel',
  `The Tunnel Network on the real data. BASIS: gameData.maxTunnelCapacity = ${cap}, shared by both zh.GLATunnelNetwork; TimeForFullHeal ${comp('zh.GLATunnelNetwork', 'container.tunnel').timeForFullHealMs} ms = ${heal} ticks. ${cap} Rebels are ordered in 70 ticks apart (the first ${cap - 4} at the tunnel at (300,200), the rest at the one at (700,200)), so all are inside 100 ticks after the last order; an ${cap + 1}th is refused tunnelFull; destroying the first tunnel keeps everyone, destroying the second is the cave-in.`,
  {
    objects: [o('t1', 'zh.GLATunnelNetwork', 'gla', 300, 200), o('t2', 'zh.GLATunnelNetwork', 'gla', 700, 200), ...rebels],
    commands: [
      ...rebels.slice(0, cap).map((r, i) => ({ tick: 2 + 70 * i, player: 'gla', type: 'enter', objects: [r.ref], target: i < cap - 4 ? 't1' : 't2' })),
      { tick: 2 + 70 * (cap - 1) + 150, player: 'gla', type: 'enter', objects: [`r${cap + 1}`], target: 't1' },
      { tick: 2 + 70 * (cap - 1) + 300, player: 'gla', type: 'debug.kill', objects: ['t1'] },
      { tick: 2 + 70 * (cap - 1) + 400, player: 'gla', type: 'debug.kill', objects: ['t2'] },
    ],
    run: { maxTicks: 2 + 70 * (cap - 1) + 520 },
    expect: [
      { check: 'tunnel', player: 'gla', max: cap, atTick: 10 },
      { check: 'tunnel', player: 'gla', count: cap, atTick: 2 + 70 * (cap - 1) + 200 },
      { check: 'event', type: 'commandRejected', count: 1, where: { reason: 'tunnelFull' } },
      { check: 'tunnel', player: 'gla', count: cap, atTick: 2 + 70 * (cap - 1) + 350 },
      { check: 'tunnel', player: 'gla', count: 0, atTick: 2 + 70 * (cap - 1) + 480 },
      { check: 'event', type: 'caveIn', count: 1 },
      { check: 'alive', ref: `r${cap + 1}` },
      { check: 'alive', ref: 'r1', is: false },
    ],
  }));

// ── Battle Bus ────────────────────────────────────────────────────────────────────────────
const bus = comp('zh.GLAVehicleBattleBus', 'body.undead');
const busDie = comp('zh.GLAVehicleBattleBus', 'slowDeath.battleBus');
const rebelHp = hp('zh.GLAInfantryRebel');
const gun = weapon('zh.CrusaderTankGun');
out('gla-b-battle-bus', base('zh.gla-b-battle-bus',
  `The Battle Bus on the real data. BASIS: ${bus.maxHealth} HP, second life ${bus.secondLifeMaxHealth}; PercentDamageToPassengers ${busDie.percentDamageToPassengers} %, so each Rebel (${rebelHp} HP) takes ${(rebelHp * busDie.percentDamageToPassengers) / 100} from the throw; EmptyHulkDestructionDelay ${busDie.emptyHulkDestructionDelayMs} ms. A Crusader (${gun.damage.primary} damage a shot) kills it in the first life: the first lethal hit leaves 1 HP and starts the second life (650 HP, secondLife armour), two Rebels aboard take ${(rebelHp * busDie.percentDamageToPassengers) / 100} each (a damaged event of that size).`,
  {
    objects: [o('bus', 'zh.GLAVehicleBattleBus', 'gla', 600, 600), o('p1', 'zh.GLAInfantryRebel', 'gla', 580, 600), o('p2', 'zh.GLAInfantryRebel', 'gla', 570, 600), o('crusader', 'zh.AmericaTankCrusader', 'usa', 700, 600)],
    commands: [
      { tick: 2, player: 'gla', type: 'enter', objects: ['p1', 'p2'], target: 'bus' },
      { tick: 150, player: 'usa', type: 'attackObject', objects: ['crusader'], target: 'bus' },
    ],
    run: { maxTicks: 1200 },
    expect: [
      { check: 'contained', ref: 'p1', in: 'bus', atTick: 140 },
      { check: 'contained', ref: 'p2', in: 'bus', atTick: 140 },
      { check: 'event', type: 'damaged', where: { victim: 'p1', amount: (rebelHp * busDie.percentDamageToPassengers) / 100 }, min: 1 },
      { check: 'setFlag', ref: 'bus', set: 'armor', flag: 'secondLife', is: true },
      { check: 'object', ref: 'bus', field: 'health', min: 1 },
    ],
  }));

// ── Combat Bike ───────────────────────────────────────────────────────────────────────────
const bike = comp('zh.GLAVehicleCombatBike', 'container.riderChange');
const rider = (i) => bike.riders.find((r) => r.index === i);
out('gla-b-combat-bike', base('zh.gla-b-combat-bike',
  `The Combat Bike on the real data. BASIS: the bike starts with ${bike.initialPayload.object} (RIDER2, ${rider(2).weaponSetFlag}); Jarmen Kell is rider ${rider(4).index} (${rider(4).weaponSetFlag}); the Terrorist is rider ${rider(5).index} on the ${rider(5).locomotorSet} locomotor. ScuttleDelay ${bike.scuttleDelayMs} ms = ${ticks(bike.scuttleDelayMs)} ticks: an emptied bike is gone that long after.`,
  {
    objects: [o('bike', 'zh.GLAVehicleCombatBike', 'gla', 400, 400), o('kell', 'zh.GLAInfantryJarmenKell', 'gla', 430, 400), o('terr', 'zh.GLAInfantryTerrorist', 'gla', 430, 440), o('bike2', 'zh.GLAVehicleCombatBike', 'gla', 400, 700)],
    commands: [
      { tick: 2, player: 'gla', type: 'enter', objects: ['kell'], target: 'bike' },
      { tick: 100, player: 'gla', type: 'enter', objects: ['terr'], target: 'bike' },
      { tick: 200, player: 'gla', type: 'evacuate', objects: ['bike2'] },
    ],
    run: { maxTicks: 300 },
    expect: [
      { check: 'rider', ref: 'bike', template: bike.initialPayload.object, atTick: 1 },
      { check: 'setFlag', ref: 'bike', set: 'weapon', flag: rider(2).weaponSetFlag, is: true, atTick: 1 },
      { check: 'rider', ref: 'bike', template: rider(4).template, atTick: 90 },
      { check: 'setFlag', ref: 'bike', set: 'weapon', flag: rider(4).weaponSetFlag, is: true, atTick: 90 },
      { check: 'setFlag', ref: 'bike', set: 'weapon', flag: rider(2).weaponSetFlag, is: false, atTick: 90 },
      { check: 'rider', ref: 'bike', template: rider(5).template, atTick: 190 },
      { check: 'setFlag', ref: 'bike', set: 'weapon', flag: rider(5).weaponSetFlag, is: true, atTick: 190 },
      { check: 'exists', template: 'zh.GLAVehicleCombatBike', player: 'gla', count: 2, atTick: 200 + ticks(bike.scuttleDelayMs) - 2 },
      { check: 'exists', template: 'zh.GLAVehicleCombatBike', player: 'gla', count: 1, atTick: 200 + ticks(bike.scuttleDelayMs) + 8 },
    ],
  }));

// ── Kell's snipe and the re-crew ──────────────────────────────────────────────────────────
const snipe = weapon('zh.GLAJarmenKellVehiclePilotSniperRifle');
const crusaderHp = hp('zh.AmericaTankCrusader');
out('gla-b-kell-snipe', base('zh.gla-b-kell-snipe',
  `Jarmen Kell's vehicle snipe (${snipe.id}, range ${snipe.range}, damage type ${snipe.damage.type}) and the re-crew. BASIS: the snipe leaves the Crusader (${crusaderHp} HP) unmanned and neutral with its health untouched; a Rebel entering it takes it (owner gla, one recrewed event).`,
  {
    objects: [o('kell', 'zh.GLAInfantryJarmenKell', 'gla', 400, 400), o('crusader', 'zh.AmericaTankCrusader', 'usa', 400 + Math.min(200, snipe.range - 20), 400), o('rebel', 'zh.GLAInfantryRebel', 'gla', 420, 450)],
    commands: [
      { tick: 2, player: 'gla', type: 'fireWeapon', objects: ['kell'], slot: 'secondary', target: 'crusader' },
      { tick: 150, player: 'gla', type: 'stop', objects: ['kell'] },
      { tick: 160, player: 'gla', type: 'enter', objects: ['rebel'], target: 'crusader' },
    ],
    run: { maxTicks: 450 },
    expect: [
      { check: 'owner', ref: 'crusader', is: 'neutral', atTick: 140 },
      { check: 'object', ref: 'crusader', field: 'health', is: crusaderHp, atTick: 140 },
      { check: 'event', type: 'vehicleSniped', count: 1, where: { vehicle: 'crusader' } },
      { check: 'owner', ref: 'crusader', is: 'gla' },
      { check: 'event', type: 'recrewed', count: 1, where: { vehicle: 'crusader' } },
      { check: 'alive', ref: 'rebel', is: false },
    ],
  }));

// ── Angry Mob ─────────────────────────────────────────────────────────────────────────────
const mobSpawn = comp('zh.GLAInfantryAngryMobNexus', 'spawn');
const exitQ = comp('zh.GLAInfantryAngryMobNexus', 'productionExit.queue');
const members = new Set(mobSpawn.spawnTemplates);
out('gla-b-mob', base('zh.gla-b-mob',
  `The Angry Mob nexus on the real data. BASIS: SpawnNumber ${mobSpawn.spawnNumber}, InitialBurst ${mobSpawn.initialBurst}, exit delay ${exitQ.exitDelayMs} ms = ${ticks(exitQ.exitDelayMs)} ticks: ${mobSpawn.initialBurst} members at once, then one every ${ticks(exitQ.exitDelayMs)} ticks (budding), ${mobSpawn.spawnNumber} in all by tick ${(mobSpawn.spawnNumber - mobSpawn.initialBurst) * ticks(exitQ.exitDelayMs) + 15}. The members are ${[...members].length} templates, counted by the nexus's own slaves.`,
  {
    objects: [o('nexus', 'zh.GLAInfantryAngryMobNexus', 'gla', 600, 600)],
    run: { maxTicks: (mobSpawn.spawnNumber - mobSpawn.initialBurst) * ticks(exitQ.exitDelayMs) + 120 },
    expect: [{ check: 'event', type: 'objectCreated', count: 1 + mobSpawn.spawnNumber }],
  }));

// ── Toxin Truck ───────────────────────────────────────────────────────────────────────────
const cd = comp('zh.GLAVehicleToxinTruck', 'spawnAfterCooldown');
const spray = weapon('zh.ToxinTruckSprayer');
out('gla-b-toxin-truck', base('zh.gla-b-toxin-truck',
  `The Toxin Truck's puddle on the real data. BASIS: ${cd.weaponSlot} slot (${spray.id}, shot every ${spray.delayBetweenShotsMs.min} ms), MinShotsToCreateOCL ${cd.minShotsToCreateOcl}, ${cd.oclLifetimePerSecondMs} ms of life per second fired, capped at ${cd.oclLifetimeMaxCapMs} ms. The truck is ordered to fire its secondary (the sprayer, AutoChooseSources SECONDARY NONE) at a Ranger and is stopped; a puddle appears after the stop and lives (seconds fired x ${cd.oclLifetimePerSecondMs / 1000}) seconds.`,
  {
    objects: [o('truck', 'zh.GLAVehicleToxinTruck', 'gla', 400, 400), o('target', 'zh.AmericaInfantryRanger', 'usa', 450, 400)],
    commands: [
      { tick: 2, player: 'gla', type: 'fireWeapon', objects: ['truck'], slot: 'secondary', target: 'target' },
      { tick: 122, player: 'gla', type: 'stop', objects: ['truck'] },
    ],
    run: { maxTicks: 400 },
    expect: [{ check: 'event', type: 'oclRequested', min: 1, where: { ocl: cd.ocl } }],
  }));
console.log('wrote 6 zh scenarios');
