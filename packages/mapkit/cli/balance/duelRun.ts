// Runs a list of duels, in this process or in `jobs` child processes, in chunks (a duel takes about a tenth of a second, so one message per duel would be mostly overhead).
// Results come back in the order of the list.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { playDuel } from './duel';
import type { DuelResult, DuelSpec } from './duel';

export type DuelWorkerReply = { ok: true; results: DuelResult[] } | { ok: false; error: string };
export const DUEL_CHUNK = 40;

export async function runDuels(specs: readonly DuelSpec[], jobs: number, onDone?: (done: number, total: number) => void): Promise<DuelResult[]> {
  const out: DuelResult[] = new Array(specs.length);
  let done = 0;
  if (jobs <= 1 || specs.length <= DUEL_CHUNK) {
    for (let i = 0; i < specs.length; i++) { out[i] = playDuel(specs[i] as DuelSpec); onDone?.(++done, specs.length); }
    return out;
  }
  const worker = fileURLToPath(new URL('../duelWorker.ts', import.meta.url));
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs, Math.ceil(specs.length / DUEL_CHUNK)) }, () => new Promise<void>((resolve, reject) => {
    const child = fork(worker, [], { execArgv: process.execArgv, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    let from = -1;
    const feed = (): void => {
      if (next >= specs.length) { child.kill(); resolve(); return; }
      from = next;
      next = Math.min(specs.length, next + DUEL_CHUNK);
      child.send(specs.slice(from, next));
    };
    child.on('message', (msg) => {
      const m = msg as DuelWorkerReply;
      if (!m.ok) { child.kill(); reject(new Error(`duel worker failed: ${m.error}`)); return; }
      m.results.forEach((r, i) => { out[from + i] = r; });
      done += m.results.length;
      onDone?.(done, specs.length);
      feed();
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => { if (from >= 0 && out[from] === undefined) reject(new Error(`duel worker ended (code ${code}, signal ${signal})`)); });
    feed();
  })));
  return out;
}
