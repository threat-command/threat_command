// Start-to-start ground routes on the stock skirmish maps, with and without their bridges (Milestone 3b gate).
//
//   GEN_MAPS_PACKS=<packs> npx tsx scripts/m3b-connectivity.ts [--all]
//
// For every 2-player map (every map with `--all`: start 1 to each other start) a mover of the fixture ground locomotor is asked for a path from start 1 to start 2,
// first on the map as imported (bridges in) and then with its bridges taken out. The table says whether the route exists, whether it is partial, how long it is and
// whether it crosses a bridge deck. Fixtures only: no ruleset, no Zero Hour template (the path depends on the grid and the footprint of a tank).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MapSource } from '../packages/sim/src';
import { TREADS, mover, moveWorld, spawn } from '../packages/sim/tests/fixtures/move';
import { loadStockMap } from '../packages/sim/cli/stockMaps';

const packs = process.env.GEN_MAPS_PACKS ?? '';
if (packs === '') throw new Error('set GEN_MAPS_PACKS to the packs directory of a stock import');
const all = process.argv.includes('--all');
const index = JSON.parse(readFileSync(join(packs, 'zh-maps', 'maps.json'), 'utf8')) as { maps: { id: string; players: number; skirmish: boolean }[] };

interface Route { found: boolean; partial: boolean; length: number; bridges: number[]; ticks: number }

function route(map: MapSource, a: readonly number[], b: readonly number[]): Route {
  const m = moveWorld({ map, templates: [mover('t.tank', TREADS)] });
  const t = spawn(m.world, 't.tank', 1, a[0] as number, a[1] as number);
  const h = m.pf.request(t, { x: b[0] as number, y: b[1] as number }, { surfaces: ['ground'], mode: 'move' });
  let ticks = 0;
  while (m.pf.status(h) === 'pending' && ticks < 400) {
    m.pf.step();
    ticks++;
  }
  const r = m.pf.take(h);
  if (r === null) return { found: false, partial: false, length: 0, bridges: [], ticks };
  const p = r.path;
  let length = 0;
  for (let i = 1; i < p.length; i++) length += Math.hypot((p.x[i] as number) - (p.x[i - 1] as number), (p.y[i] as number) - (p.y[i - 1] as number));
  const bridges = [...new Set(p.layer.filter((l) => l > 0))];
  return { found: true, partial: r.partial, length: Math.round(length), bridges, ticks };
}

const fmt = (r: Route): string => (!r.found ? 'NO PATH' : `${r.partial ? 'PARTIAL ' : 'ok      '}${String(r.length).padStart(5)}u${r.bridges.length > 0 ? ` via bridge ${r.bridges.join(',')}` : ''}`);

console.log('map'.padEnd(26), 'bridges'.padEnd(8), 'with bridges'.padEnd(34), 'without bridges');
for (const entry of index.maps) {
  if (!entry.skirmish || (!all && entry.players !== 2)) continue;
  const map = await loadStockMap(packs, entry.id);
  if (map === null) continue;
  const starts = map.waypoints.filter((w) => /^player\dStart$/.test(w.name)).sort((x, y) => (x.name < y.name ? -1 : 1));
  const bare: MapSource = { ...map, bridges: [] };
  const first = starts[0];
  if (first === undefined) continue;
  for (const other of starts.slice(1)) {
    const a = [first.pos.x, first.pos.y];
    const b = [other.pos.x, other.pos.y];
    const withB = route(map, a, b);
    const without = route(bare, a, b);
    const label = starts.length > 2 ? `${entry.id.slice(3)} ${first.name}>${other.name}` : entry.id.slice(3);
    console.log(label.padEnd(26), String(map.bridges?.length ?? 0).padEnd(8), fmt(withB).padEnd(34), fmt(without));
  }
}
