// Runs a list of matches, in this process or in `jobs` child processes (never more than asked), and returns the results in the order of the list.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildableRosterIds } from '@threat-command/sim';
import { U2050_FACTIONS, readU2050Rules } from '../u2050Host';
import type { MatchResult, MatchSpec } from './match';
import { playMatch } from './match';

export type WorkerReply = { ok: true; result: MatchResult } | { ok: false; id: string; error: string };

export async function runMatches(specs: readonly MatchSpec[], jobs: number, onDone?: (r: MatchResult, done: number, total: number) => void): Promise<MatchResult[]> {
  const out: MatchResult[] = new Array(specs.length);
  let done = 0;
  if (jobs <= 1 || specs.length <= 1) {
    for (let i = 0; i < specs.length; i++) { out[i] = await playMatch(specs[i] as MatchSpec); onDone?.(out[i] as MatchResult, ++done, specs.length); }
    return out;
  }
  const worker = fileURLToPath(new URL('../balanceWorker.ts', import.meta.url));
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs, specs.length) }, () => new Promise<void>((resolve, reject) => {
    const child = fork(worker, [], { execArgv: process.execArgv, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    let current = -1;
    const feed = (): void => {
      if (next >= specs.length) { child.kill(); resolve(); return; }
      current = next++;
      child.send(specs[current] as MatchSpec);
    };
    child.on('message', (msg) => {
      const m = msg as WorkerReply;
      if (!m.ok) { child.kill(); reject(new Error(`match ${m.id} failed: ${m.error}`)); return; }
      out[current] = m.result;
      onDone?.(m.result, ++done, specs.length);
      feed();
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => { if (current >= 0 && out[current] === undefined) reject(new Error(`balance worker ended (code ${code}, signal ${signal}) during ${specs[current]?.map.kind}`)); });
    feed();
  })));
  return out;
}

/** Every buildable unit and structure of each playable 2050 faction, from the committed ruleset. */
export function u2050Roster(): Record<string, string[]> {
  const entries = (readU2050Rules()['objects']?.entries ?? []) as Record<string, unknown>[];
  const out: Record<string, string[]> = {};
  for (const [name, id] of Object.entries(U2050_FACTIONS)) out[name] = buildableRosterIds(entries, id);
  return out;
}
