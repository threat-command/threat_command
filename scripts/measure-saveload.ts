// Save/load stage 2 measurement (docs/plans/save-load.md section 10): what a full-state checkpoint costs to save and to load, at 10, 30 and 60 game-minutes, in the same games
// stage 1 measured its replay in (section 2). Runs the worker's own `SimHost` in Node (the same V8 as Chrome's worker): plays the game quietly to each mark, saves (the worker's
// checkpoint, then the page's gzip + base64 packing), then loads that save into a new host the way the page does (unpack, `init` with the restore plan, pump until restored)
// and checks the load came back by the checkpoint with the save's hashes.
//   node --import tsx scripts/measure-saveload.ts 2050             a generated 4-player 2050 map, four Hard AIs
//   node --import tsx scripts/measure-saveload.ts zh <packs> [map]  a Zero Hour stock map (default tournament-city), Hard AIs on every start
import { fileURLToPath } from 'node:url';
import { CHECKPOINT_FORMAT } from '@threat-command/sim';
import type { World } from '@threat-command/sim';
import { gzipText, packCheckpoint, unpackCheckpoint } from '../packages/client/src/save/pack';
import { simVersionHash } from '../packages/client/src/dev/simVersionPlugin';
import { SimHost } from '../apps/game/src/sim/simHost';
import type { FromSim, RestorePlan, SimSaveState, SimSetup } from '../apps/game/src/sim/protocol';
import { setup2050, setupZh } from './measureSetups';

const MINUTES = (process.env.GEN_MINUTES ?? '10,30,60').split(',').map(Number);
const TPS = 30;
const simVersion = simVersionHash(fileURLToPath(new URL('..', import.meta.url)));

const kb = (n: number): string => `${(n / 1024).toFixed(0)} KB`;
const mb = (n: number): string => `${(n / 1024 / 1024).toFixed(2)} MB`;

async function loadOnce(setup: SimSetup, state: SimSaveState): Promise<{ unpackMs: number; initMs: number; restoreMs: number; totalMs: number; via: string; hashOk: boolean; fallback: string | undefined }> {
  const packed = await packCheckpoint(state.checkpoint as string);
  // the page reads the save and unpacks its checkpoint (the packing above is the save's, not counted here)
  const u0 = performance.now();
  const json = await unpackCheckpoint(packed.data);
  const unpackMs = performance.now() - u0;
  const plan: RestorePlan = {
    tick: state.tick, log: state.log, pending: state.pending, checkpoints: state.checkpoints, hash: state.hash, controllersHash: state.controllersHash, contentHash: state.contentHash as string,
    state: { simVersion: state.simVersion, format: CHECKPOINT_FORMAT, checkpoints: [{ tick: state.tick, json }] },
  };
  const posted: FromSim[] = [];
  const host = new SimHost({ now: () => performance.now(), simVersion }, (m) => void posted.push(m));
  const i0 = performance.now();
  host.handle({ t: 'init', setup, restore: plan });
  const initMs = performance.now() - i0;
  const r0 = performance.now();
  for (let i = 0; i < 100000 && host.isRestoring; i++) host.pump(performance.now());
  const restoreMs = performance.now() - r0;
  const r = posted.find((p): p is Extract<FromSim, { t: 'restored' }> => p.t === 'restored');
  if (r === undefined) throw new Error(`no restored message: ${posted.filter((p) => p.t === 'error').map((p) => (p as { message: string }).message).join('; ')}`);
  const res = r.result;
  return {
    unpackMs, initMs, restoreMs, totalMs: unpackMs + initMs + restoreMs,
    via: res.ok ? res.via : `refused: ${res.message}`, hashOk: res.ok && res.hash === state.hash && res.controllersHash === state.controllersHash, fallback: res.ok ? res.fallback : undefined,
  };
}

async function main(): Promise<void> {
  const [which, packs, slug] = process.argv.slice(2);
  const setup = which === 'zh' ? await setupZh(packs ?? '/private/tmp/gen-packs-tp3', slug ?? 'tournament-city') : await setup2050();
  let error: string | null = null;
  const host = new SimHost({ now: () => performance.now(), simVersion }, (m) => { if (m.t === 'error') error = m.message; });
  host.handle({ t: 'init', setup });
  if (error) throw new Error(error);
  const world = host.currentWorld as World;
  console.log(`sim version ${simVersion}`);
  for (const min of MINUTES) {
    const target = min * 60 * TPS;
    while (world.tick < target) { host.stepOnce(true); if (error) throw new Error(`tick ${world.tick}: ${error}`); }
    // the save: the worker's state with its checkpoint (one `saveState`), then the page's packing
    const s0 = performance.now();
    const state = host.saveState();
    const workerMs = performance.now() - s0;
    if (state.checkpoint === null) throw new Error(`no checkpoint: ${state.checkpointError ?? '?'}`);
    const p0 = performance.now();
    const packed = await packCheckpoint(state.checkpoint);
    const packMs = performance.now() - p0;
    // the save file: the checkpoint, the command log and the hash list (no `start`, `meta` or map source), as plain JSON and as the gzip the library stores
    const docJson = JSON.stringify({ data: packed.data, log: state.log, pending: state.pending, checkpoints: state.checkpoints });
    const fileGz = (await gzipText(docJson)).length;
    const load = await loadOnce(setup, state);
    console.log([
      `${min} min (${target} ticks, ${world.objects().length} objects):`,
      `save ${Math.round(workerMs + packMs)} ms (checkpoint ${Math.round(state.checkpointMs)} ms in ${Math.round(workerMs)} ms of worker, pack ${Math.round(packMs)} ms),`,
      `checkpoint JSON ${mb(packed.bytes)}, gzip ${kb(packed.packed)}, in the save ${kb(packed.data.length)}, save file ${kb(docJson.length)} plain / ${kb(fileGz)} gzip;`,
      `load ${Math.round(load.totalMs)} ms (unpack ${Math.round(load.unpackMs)}, world ${Math.round(load.initMs)}, restore ${Math.round(load.restoreMs)}) by ${load.via}, hashes ${load.hashOk ? 'equal' : 'DIFFERENT'}${load.fallback === undefined ? '' : ` (${load.fallback})`}`,
    ].join(' '));
  }
}

await main();
