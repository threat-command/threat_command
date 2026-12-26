// Save/load design measurement (docs/plans/save-load.md section 2): how long the sim host takes to fast-forward a game the way a replay-based load does (quiet steps, no
// snapshots), at 10, 30 and 60 game-minutes. Runs the same `SimHost` the worker runs, in Node (the same V8 as Chrome's worker).
//   node --import tsx scripts/measure-replay.ts 2050            a generated 4-player 2050 map, four Hard AIs (the human slot under autopilot)
//   node --import tsx scripts/measure-replay.ts zh <packs> [map] a Zero Hour stock map from a packs folder (zh-rules, zh-maps), Hard AIs on every start
import type { World } from '@threat-command/sim';
import { SimHost } from '../apps/game/src/sim/simHost';
import { setup2050, setupZh } from './measureSetups';

const MINUTES = [10, 30, 60];
const TPS = 30;

async function main(): Promise<void> {
  const [which, packs, slug] = process.argv.slice(2);
  const setup = which === 'zh' ? await setupZh(packs ?? '/private/tmp/gen-packs-tp3', slug ?? 'tournament-desert') : await setup2050();
  let error: string | null = null;
  const host = new SimHost({ now: () => performance.now() }, (m) => { if (m.t === 'error') error = m.message; });
  const t0 = performance.now();
  host.handle({ t: 'init', setup });
  if (error) throw new Error(error);
  console.log(`init ${Math.round(performance.now() - t0)} ms`);
  const world = host.currentWorld as World;
  const start = performance.now();
  for (const min of MINUTES) {
    const target = min * 60 * TPS;
    while (world.tick < target) { host.stepOnce(true); if (error) throw new Error(`tick ${world.tick}: ${error}`); }
    const ms = performance.now() - start;
    console.log(`${min} min (${target} ticks): ${(ms / 1000).toFixed(1)} s cumulative, ${(ms / target).toFixed(3)} ms/tick average, ${world.objects().length} objects, ${world.commandLog().length} logged commands (${world.commandLog().filter((c) => c.source !== 'ai').length} not ai)`);
  }
}

await main();
