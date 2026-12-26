// Writes the three Milestone 3b bridge scenarios (packages/sim/scenarios/synthetic/m3b-*.json) on `fixture:bridge`. They hold no hashes: run
//   npm run scenario -- packages/sim/scenarios/synthetic/m3b-*.json --record
// afterwards. The map is the gully of tests/bridge/bridges.test.ts: plateaus at 30 either side of a valley floor at 0 (sample columns 19..41), 61 x 31 samples, so the
// plateaus are not connected on the ground; only a bridge joins them.
import { writeFileSync } from 'node:fs';

const OUT = 'packages/sim/scenarios/synthetic';
const heights = [];
for (let j = 0; j < 31; j++) for (let i = 0; i < 61; i++) heights.push(i <= 18 || i >= 42 ? 30 : 0);
const towers = { fromLeft: 'fx.BrTower', fromRight: 'fx.BrTower', toLeft: 'fx.BrTower', toRight: 'fx.BrTower' };
const bridgeTemplates = { 'fx.BrLandmark': { towers, scaffold: 'fx.BrScaffold', scaffoldSupport: 'fx.BrScaffoldSupport' } };
const recipe = { kind: 'heightField', samples: [61, 31], heights };
const landmark = { ref: 'bridge', template: 'fx.BrLandmark', owner: 'usa', pos: [300, 150, 30] };
const mapWith = (extra) => ({ simMap: { schema: 'gen.sim-map/0', id: 'fx.gully', recipe, bridgeTemplates, ...extra } });
const players = [
  { id: 'usa', faction: 'fx.FactionUsa', money: 0, enemies: ['china'] },
  { id: 'china', faction: 'fx.FactionChina', money: 0, enemies: ['usa'] },
];
const base = { schema: 'gen.scenario/4', ruleset: { pack: 'fixture:bridge', schema: '^3' }, seed: 3, players };
const obj = (ref, template, owner, x, y) => ({ ref, template, owner, pos: [x, y] });
const write = (name, s) => writeFileSync(`${OUT}/${name}.json`, JSON.stringify(s, null, 2) + '\n');

// 1. Three tanks cross a map bridge (60 wide, x 160..440) and kill the tank guarding the far plateau.
write('m3b-bridge-crossing', {
  ...base,
  id: 'synthetic.m3b-bridge-crossing',
  description: 'Three USA tanks start on the west plateau of a gully whose plateaus are joined only by a map bridge (160,150)-(440,150); a China tank stands on the east plateau at (500, 150). INDEPENDENT BASIS: there is no ground route round the gully (the valley is a cliff on both sides, probed by the map recipe), so reaching the east plateau needs the bridge; a tank moves 2 units a tick, so the 340 units to the far end take about 170 ticks. A fx.Tank has 400 hit points, range 150 and 40 damage a shot once a second, so the lone China tank is killed by 10 hits and the three tanks (1200 hit points between them, 10 hits taken at most) all live. Break the bridge layers and the USA column stays on the west plateau and nothing dies.',
  map: mapWith({ bridges: [{ from: [160, 150], to: [440, 150], width: 60, name: 'deck' }] }),
  objects: [obj('u1', 'fx.Tank', 'usa', 100, 140), obj('u2', 'fx.Tank', 'usa', 100, 150), obj('u3', 'fx.Tank', 'usa', 100, 160), obj('c1', 'fx.Tank', 'china', 520, 150)],
  commands: [{ tick: 1, player: 'usa', type: 'attackMove', objects: ['u1', 'u2', 'u3'], to: [480, 150] }],
  run: { maxTicks: 900 },
  expect: [
    { check: 'alive', ref: 'c1', is: false },
    { check: 'count', owner: 'usa', alive: true, min: 3, max: 3 },
    { check: 'position', ref: 'u2', near: [300, 150], within: 15, byTick: 300 },
    { check: 'event', type: 'objectDied', count: 1 },
  ],
});

// 2. A landmark bridge is destroyed under a tank: it dies, the rest cannot cross.
write('m3b-bridge-destroyed', {
  ...base,
  id: 'synthetic.m3b-bridge-destroyed',
  description: 'The same gully with a landmark bridge (box 300 x 80 at (300, 150), deck 150..450). A USA tank is sent over it and is on the deck (x 260, tick about 80) when the bridge is killed at tick 80. INDEPENDENT BASIS (EA BridgeBehavior): a destroyed bridge kills everything standing on it with the splatted death and closes its pathfinding layer, so the tank dies at once (one objectDied, deathType splatted, victim u1), the USA tank on the east plateau lives, and a second tank sent at tick 120 from the west plateau finds no way across: the move is refused as unreachable and it stays where it is (at most 130 from its start). The layer closing is checked through that second tank, which would otherwise cross.',
  map: mapWith({}),
  objects: [landmark, obj('u1', 'fx.Tank', 'usa', 100, 150), obj('u2', 'fx.Tank', 'usa', 520, 150), obj('u3', 'fx.Tank', 'usa', 100, 200)],
  commands: [
    { tick: 1, player: 'usa', type: 'move', objects: ['u1'], to: [500, 150] },
    { tick: 80, player: 'usa', type: 'debug.kill', objects: ['bridge'] },
    { tick: 120, player: 'usa', type: 'move', objects: ['u3'], to: [500, 150] },
  ],
  run: { maxTicks: 500 },
  expect: [
    { check: 'alive', ref: 'u1', is: false },
    { check: 'alive', ref: 'u2', is: true },
    { check: 'event', type: 'objectDied', where: { victim: 'u1', deathType: 'splatted' }, count: 1 },
    { check: 'maxExcursion', ref: 'u3', from: [100, 200], atMost: 130 },
  ],
});

// 3. A dozer repairs the destroyed bridge and a tank crosses afterwards.
write('m3b-bridge-repair', {
  ...base,
  id: 'synthetic.m3b-bridge-repair',
  description: 'The landmark bridge of m3b-bridge-destroyed is killed at tick 1 and a USA dozer is ordered to repair it. INDEPENDENT BASIS (EA W3DDozerAI / BridgeScaffoldBehavior): the dozer works at a bridge tower under a scaffold that must be built first, the bridge stays closed while it is repaired, and its 1000 hit points come back at 2 percent of the maximum a second (20 a second, 1500 ticks), after which the scaffold is taken down and the layer opens. A tank ordered over the bridge at tick 2200 therefore crosses and stands on the east plateau by tick 2600; one ordered at tick 100, while the bridge is still rubble, has no route and stays put.',
  map: mapWith({}),
  objects: [landmark, obj('dozer', 'fx.BDozer', 'usa', 100, 200), obj('early', 'fx.Tank', 'usa', 100, 100), obj('late', 'fx.Tank', 'usa', 100, 150)],
  commands: [
    { tick: 1, player: 'usa', type: 'debug.kill', objects: ['bridge'] },
    { tick: 2, player: 'usa', type: 'repair', objects: ['dozer'], target: 'bridge' },
    { tick: 100, player: 'usa', type: 'move', objects: ['early'], to: [500, 150] },
    { tick: 2200, player: 'usa', type: 'move', objects: ['late'], to: [500, 150] },
  ],
  run: { maxTicks: 2700 },
  expect: [
    { check: 'object', ref: 'bridge', field: 'health', min: 1000, max: 1000, atTick: 2150 },
    { check: 'position', ref: 'late', near: [500, 150], within: 25, byTick: 2600 },
    { check: 'maxExcursion', ref: 'early', from: [100, 100], atMost: 130 },
  ],
});
