// Writes the Milestone 3b stock-map scenario packages/sim/scenarios/zh/m3b-winding-river-crossing.json (real data, run with --packs). It holds no hashes: record afterwards,
//   GEN_REAL_REQUIRED=1 npm run scenario -- packages/sim/scenarios/zh/m3b-winding-river-crossing.json --packs <packs> --record
import { writeFileSync } from 'node:fs';

const tank = (ref, x, y) => ({ ref, template: 'zh.AmericaTankCrusader', owner: 'usa', pos: [x, y], yawDeg: 45 });
const usa = [tank('c1', 1380, 1400), tank('c2', 1410, 1370), tank('c3', 1350, 1430), tank('c4', 1440, 1340), tank('c5', 1320, 1460), tank('c6', 1470, 1310)];
const doc = {
  schema: 'gen.scenario/4',
  id: 'zh.m3b-winding-river-crossing',
  description:
    'Six Crusaders on the south-west bank of the real Winding River map are sent across its third bridge, the Kandahar bridge from (1535, 1538) to (1769, 1842), to attack an Overlord that guards the far bank at (1900, 1990). ' +
    'INDEPENDENT BASIS (map data, not a sim run): the river cannot be crossed on the ground, the start-to-start route does not exist without the 4 bridges of the map (scripts/m3b-connectivity.ts), and the bridge is a 60 wide deck that floats 0.25 above the ground at both ends, so the column has to be on the deck (pathfinding layer 1) between its ends. ' +
    'A Crusader has 480 HP, range 150 and 60 damage a shot, an Overlord 1100 HP and range 175, so the Overlord needs 6 hits to kill a Crusader and takes 19: six Crusaders kill it with at most a loss or two. Position and kill bounds are the checks; re-check them whenever movement, pathfinding or combat change.',
  ruleset: { pack: 'zh-rules', schema: '^1' },
  seed: 1,
  map: { stockMap: 'zh.winding-river' },
  players: [
    { id: 'usa', faction: 'zh.FactionAmerica', enemies: ['china'] },
    { id: 'china', faction: 'zh.FactionChina', enemies: ['usa'] },
  ],
  objects: [...usa, { ref: 'o1', template: 'zh.ChinaTankOverlord', owner: 'china', pos: [1900, 1990], yawDeg: 225 }],
  commands: [
    { tick: 1, player: 'china', type: 'guardPosition', objects: ['o1'], at: [1900, 1990] },
    { tick: 1, player: 'usa', type: 'attackMove', objects: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'], to: [1900, 1990] },
  ],
  run: { maxTicks: 3000, until: { anyPlayerHasNoUnits: true } },
  expect: [
    { check: 'winner', is: 'usa' },
    { check: 'alive', ref: 'o1', is: false },
    { check: 'count', owner: 'usa', alive: true, min: 3, max: 6 },
    { check: 'position', ref: 'c1', near: [1652, 1690], within: 40, byTick: 1500 },
  ],
};
writeFileSync('packages/sim/scenarios/zh/m3b-winding-river-crossing.json', JSON.stringify(doc, null, 2) + '\n');
