#!/usr/bin/env node
// Writes the hand-authored GLA milestone phase 0 synthetic scenarios (packages/sim/scenarios/synthetic/gla-p0-*.json) WITHOUT recorded hashes.
// Run `npm run scenario -- packages/sim/scenarios/synthetic/gla-p0-*.json --record` afterwards to add them.
// Every expectation is typed by hand from a stated BASIS (the fixture's literal values and EA's rules), never read from a run. They exercise the phase 0 seams on `fixture:gla`:
// build variations, the tunnel network, the enter-and-collide seam with power sabotage, specialPowerConstruct, and the new scenario checks (disguise, setFlag, rider, exists, contained, tunnel).
import { writeFileSync } from 'node:fs';

const base = (id, description, over) => ({
  schema: 'gen.scenario/5', id, description,
  ruleset: { pack: 'fixture:gla', schema: '^5' }, seed: 11,
  map: { synthetic: { kind: 'flat', cells: [120, 120], height: 0 } },
  players: [{ id: 'gla', faction: 'fxg.FactionGla', money: 5000, enemies: ['usa'] }, { id: 'usa', faction: 'fx.FactionUsa', money: 5000, enemies: ['gla'] }],
  objects: [], commands: [], run: { maxTicks: 300 }, ...over,
});
const out = (name, sc) => writeFileSync(new URL(`../packages/sim/scenarios/synthetic/${name}.json`, import.meta.url), `${JSON.stringify(sc, null, 2)}\n`);
const at = (p) => [p[0], p[1]];

// ── 1. build variations ──────────────────────────────────────────────────────────────────
out('gla-p0-variation', base('synthetic.gla-p0-variation',
  'Build variations (EA ThingFactory::newObject draws one variation, ThingFactory.cpp:310-317). BASIS: six fxg.Technical are placed; each is created as one of its three chassis, so no object of the parent template exists (exists count 0) and six objects were created (event count 6). Which chassis each took is pinned by the recorded hashes (the logic stream decides), not by an expectation.',
  {
    objects: Array.from({ length: 6 }, (_, i) => ({ ref: `t${i + 1}`, template: 'fxg.Technical', owner: 'gla', pos: [100 + i * 40, 100] })),
    run: { maxTicks: 30 },
    expect: [
      { check: 'exists', template: 'fxg.Technical', player: 'gla', count: 0 },
      { check: 'event', type: 'objectCreated', count: 6 },
      { check: 'count', owner: 'gla', min: 6, max: 6 },
    ],
  }));

// ── 2. the tunnel network ─────────────────────────────────────────────────────────────────
const rebels = Array.from({ length: 11 }, (_, i) => ({ ref: `r${i + 1}`, template: 'fxg.Rebel', owner: 'gla', pos: i < 6 ? [60 + i * 10, 150] : [260 + (i - 6) * 10, 150] }));
out('gla-p0-tunnels', base('synthetic.gla-p0-tunnels',
  'The player-wide tunnel network (EA TunnelTracker.cpp). BASIS: gameData.maxTunnelCapacity 10 is shared by BOTH tunnels. Eleven Rebels are ordered in one at a time, 70 ticks apart (six at tunnel A, five at B) so none crowds another at a door and each is inside before the next is ordered: the first ten are inside by tick 800 (tunnel count 10, capacity 10) and the eleventh, ordered when the network is full, stays out. Destroying tunnel A at tick 850 keeps everyone (B stands, the passengers are re-pointed at it); destroying B at tick 950 kills everyone inside (cave-in: one caveIn event, count 0, only the eleventh Rebel lives).',
  {
    objects: [
      { ref: 'tunA', template: 'fxg.TunnelA', owner: 'gla', pos: [100, 100] },
      { ref: 'tunB', template: 'fxg.TunnelB', owner: 'gla', pos: [300, 100] },
      ...rebels,
    ],
    commands: [
      ...rebels.map((r, i) => ({ tick: 2 + 70 * i, player: 'gla', type: 'enter', objects: [r.ref], target: i < 6 ? 'tunA' : 'tunB' })),
      { tick: 850, player: 'gla', type: 'debug.kill', objects: ['tunA'] },
      { tick: 950, player: 'gla', type: 'debug.kill', objects: ['tunB'] },
    ],
    run: { maxTicks: 1100 },
    expect: [
      { check: 'tunnel', player: 'gla', max: 10, atTick: 10 },
      { check: 'tunnel', player: 'gla', count: 10, atTick: 800 },
      { check: 'contained', ref: 'r1', in: 'tunnels', atTick: 800 },
      { check: 'contained', ref: 'r10', in: 'tunnels', atTick: 800 },
      { check: 'contained', ref: 'r11', in: 'tunnels', is: false, atTick: 800 },
      { check: 'tunnel', player: 'gla', count: 10, atTick: 900 },
      { check: 'contained', ref: 'r1', in: 'tunnels', atTick: 900 },
      { check: 'alive', ref: 'r1', is: false },
      { check: 'tunnel', player: 'gla', count: 0, atTick: 1000 },
      { check: 'event', type: 'caveIn', count: 1 },
      { check: 'count', owner: 'gla', alive: true, min: 1, max: 1 },
    ],
  }));

// ── 3. hijack and power sabotage through the seam ─────────────────────────────────────────
out('gla-p0-infiltrate', base('synthetic.gla-p0-infiltrate',
  'The enter-and-collide seam (docs/components/enter-collide.md) with the fixture\'s stand-in modules, and power sabotage (EA Energy.cpp:87: ratio 0 while sabotaged; Player.cpp:730 clears it the tick after). BASIS: the Hijacker walks 60 units to the enemy supply truck (a vehicle, unarmed) and takes it (owner gla, one hijacked event, the Hijacker gone); the Saboteur does the same to the enemy power plant: the enemy is browned out for the 900 ticks that follow the contact and the brown-out is over by tick 1500. The contact happens within 200 ticks (a 60-unit walk at 30 units a second).',
  {
    objects: [
      { ref: 'hij', template: 'fxg.Hijacker', owner: 'gla', pos: [100, 100] },
      { ref: 'tank', template: 'fx.Truck', owner: 'usa', pos: [160, 100] },
      { ref: 'sab', template: 'fxg.Saboteur', owner: 'gla', pos: [100, 400] },
      { ref: 'plant', template: 'fx.PowerPlant', owner: 'usa', pos: [160, 400] },
      { ref: 'radio', template: 'fxg.Radio', owner: 'usa', pos: [300, 400] },
    ],
    commands: [
      { tick: 3, player: 'gla', type: 'enterAndCollide', objects: ['hij'], target: 'tank', kind: 'hijack' },
      { tick: 3, player: 'gla', type: 'enterAndCollide', objects: ['sab'], target: 'plant', kind: 'sabotage' },
    ],
    run: { maxTicks: 1600 },
    expect: [
      { check: 'owner', ref: 'tank', is: 'gla', atTick: 250 },
      { check: 'event', type: 'hijacked', count: 1 },
      { check: 'alive', ref: 'hij', is: false },
      { check: 'event', type: 'sabotaged', count: 1 },
      { check: 'player', player: 'usa', field: 'brownOut', is: false, atTick: 2 },
      { check: 'player', player: 'usa', field: 'brownOut', is: true, atTick: 400 },
      { check: 'player', player: 'usa', field: 'brownOut', is: true, atTick: 900 },
      { check: 'player', player: 'usa', field: 'brownOut', is: false, atTick: 1500 },
      { check: 'object', ref: 'radio', field: 'disabled', is: true, atTick: 400 },
      { check: 'object', ref: 'radio', field: 'disabled', is: false, atTick: 1500 },
    ],
  }));

// ── 4. specialPowerConstruct ──────────────────────────────────────────────────────────────
out('gla-p0-sneak-attack', base('synthetic.gla-p0-sneak-attack',
  'specialPowerConstruct (EA GUI_COMMAND_SPECIAL_POWER_CONSTRUCT, the Sneak Attack). BASIS: the fixture power fxg.PowerSneak reloads in 3,000 ms = 90 ticks, so it is ready at tick 100. At tick 100 the order places the start object at (400, 400): it exists once (the power fired once). At tick 120 the power is recharging: the same order is refused notReady. At tick 300 the site overlaps the command centre: refused illegalLocation. The shortcut order at tick 400 (after the recharge) places a second one.',
  {
    objects: [{ ref: 'cc', template: 'fxg.GlaCC', owner: 'gla', pos: [100, 100] }],
    commands: [
      { tick: 1, player: 'gla', type: 'debug.reveal', toPlayer: 'gla' },
      { tick: 100, player: 'gla', type: 'specialPowerConstruct', objects: ['cc'], power: 'fxg.PowerSneak', pos: [400, 400], yawDeg: 0 },
      { tick: 120, player: 'gla', type: 'specialPowerConstruct', objects: ['cc'], power: 'fxg.PowerSneak', pos: [500, 400], yawDeg: 0 },
      { tick: 300, player: 'gla', type: 'specialPowerConstruct', objects: ['cc'], power: 'fxg.PowerSneak', pos: [105, 105], yawDeg: 0 },
      { tick: 400, player: 'gla', type: 'specialPowerConstructShortcut', power: 'fxg.PowerSneak', pos: [600, 400], yawDeg: 90 },
    ],
    run: { maxTicks: 500 },
    expect: [
      { check: 'exists', template: 'fxg.TunnelStart', player: 'gla', count: 0, atTick: 99 },
      { check: 'exists', template: 'fxg.TunnelStart', player: 'gla', count: 1, atTick: 110 },
      { check: 'exists', template: 'fxg.TunnelStart', player: 'gla', count: 1, atTick: 350 },
      { check: 'exists', template: 'fxg.TunnelStart', player: 'gla', count: 2, atTick: 800 },
      { check: 'event', type: 'specialPowerFired', count: 2 },
      { check: 'event', type: 'commandRejected', count: 1, where: { reason: 'notReady' } },
      { check: 'event', type: 'commandRejected', count: 1, where: { reason: 'illegalLocation' } },
    ],
  }));

// ── 5. disguise, flags, rider, exists ─────────────────────────────────────────────────────
out('gla-p0-checks', base('synthetic.gla-p0-checks',
  'The perception and flag checks. BASIS: the fixture\'s stand-in disguise shows the Bomb Truck as a USA Tank 60 ticks after it is built. The USA (not an ally of the owner) perceives a Tank from tick 60; the owner perceives its own truck; before tick 60 nobody is fooled. The Rebel\'s weapon-set and armour-set playerUpgrade flags are off until the upgrade is given at tick 20 (EA upgrade.weaponSet / upgrade.armorSet). The stand-in rider bike holds a Rebel from creation; an empty vehicle holds none.',
  {
    objects: [
      { ref: 'truck', template: 'fxg.BombTruck', owner: 'gla', pos: [100, 100] },
      { ref: 'scout', template: 'fx.Tank', owner: 'usa', pos: [160, 100] },
      { ref: 'reb', template: 'fxg.Rebel', owner: 'gla', pos: [200, 300] },
      { ref: 'bike', template: 'fxg.Bike', owner: 'gla', pos: [300, 300] },
    ],
    commands: [{ tick: 20, player: 'gla', type: 'debug.setUpgrade', objects: ['reb'], upgrade: 'fxg.UpgradeRebel', on: true }],
    run: { maxTicks: 100 },
    expect: [
      { check: 'disguise', viewer: 'usa', ref: 'truck', as: null, atTick: 30 },
      { check: 'disguise', viewer: 'usa', ref: 'truck', as: 'fx.Tank', atTick: 70 },
      { check: 'disguise', viewer: 'gla', ref: 'truck', as: null, atTick: 70 },
      { check: 'setFlag', ref: 'reb', set: 'weapon', flag: 'playerUpgrade', is: false, atTick: 10 },
      { check: 'setFlag', ref: 'reb', set: 'weapon', flag: 'playerUpgrade', is: true, atTick: 40 },
      { check: 'setFlag', ref: 'reb', set: 'armor', flag: 'playerUpgrade', is: false, atTick: 10 },
      { check: 'setFlag', ref: 'reb', set: 'armor', flag: 'playerUpgrade', is: true, atTick: 40 },
      { check: 'rider', ref: 'bike', template: 'fxg.Rebel', atTick: 5 },
      { check: 'rider', ref: 'truck', template: null },
      { check: 'exists', template: 'fxg.Rebel', player: 'gla', count: 2, atTick: 5 },
      { check: 'contained', ref: 'reb', in: 'bike', is: false },
    ],
  }));
void at;
console.log('wrote 5 scenarios');
