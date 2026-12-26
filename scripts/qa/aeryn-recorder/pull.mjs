// Pulls the GPU recorder's evidence for a report from aeryn (docs/qa/aeryn-recorder.md). Reached as `npm run reports -- gpu <id>`; also runnable alone:
//   node scripts/qa/aeryn-recorder/pull.mjs <context.json | ISO time> [--before 10] [--after 5] [--out <dir>] [--host aeryn]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REMOTE_SCRIPT = 'Library/Application Support/gen-recorder/recorder.mjs';

/** The time that matters in a report: the first context loss the page logged (graphics.context.events), else when the report was made. */
export function lossTimeOf(context) {
  const events = context?.graphics?.context?.events ?? [];
  const lost = events.find((e) => e.kind === 'lost');
  if (lost !== undefined) return { at: lost.at, basis: 'first context loss' };
  // a page that reloaded after its loss keeps the loss in the previous page's flight record (report 20261106-205800: the loss was 6 minutes before the report)
  for (const [fl, basis] of [[context?.previousSession?.flight, 'first context loss (previous page, flight recorder)'], [context?.graphics?.flight, 'first context loss (flight recorder)']]) {
    const at = flightLossAt(fl);
    if (at !== null) return { at, basis };
  }
  return { at: context.createdAt, basis: 'report time (no loss event in the report)' };
}

/** The wall-clock time of a flight record's first context loss: its start plus the page time of the loss, from the verdict or else from the `ctx lost` events. Null when none. */
export function flightLossAt(fl) {
  if (fl === undefined || fl === null) return null;
  let ms = typeof fl.verdict?.firstLostAtMs === 'number' ? fl.verdict.firstLostAtMs : null;
  if (ms === null) {
    for (const w of [fl.atFirstLoss, fl.now]) for (const e of w?.events ?? []) if (e.kind === 'ctx' && e.data?.what === 'lost' && (ms === null || e.tMs < ms)) ms = e.tMs;
  }
  const start = Date.parse(fl.startedAt);
  return ms === null || Number.isNaN(start) ? null : new Date(start + ms).toISOString();
}

/** The window around a time: `before` minutes ahead of it to `after` minutes past. */
export function windowAround(at, before = 10, after = 5) {
  const t = Date.parse(at);
  if (Number.isNaN(t)) throw new Error(`not a time: ${at}`);
  return { from: new Date(t - before * 60_000).toISOString(), to: new Date(t + after * 60_000).toISOString() };
}

/** A short reading of what was pulled: the lines a loss would leave, and the samples that changed. */
export function summarize(dir, lossAt = null) {
  const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '');
  // what the time is: a loss, unless the window says otherwise (a soak asks for its whole run, with no loss in it)
  let basis = 'given';
  try { const w = JSON.parse(read('window.json')); basis = w.basis ?? basis; if (lossAt === null) lossAt = w.at ?? null; } catch { /* no window file: the caller's time, or none */ }
  const moment = basis === 'end of soak' ? 'AT THE END OF THE SOAK' : 'AT THE LOSS';
  const log = read('system-log.txt').split('\n').filter(Boolean);
  const samples = read('samples.jsonl').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const gpuLines = log.filter((l) => /IOGPU|AGX|GPU Restart|GPU hang|gpuwd|Metal/i.test(l));
  const memLines = log.filter((l) => /jetsam|memorystatus|memory pressure|low swap/i.test(l) && !/Ignoring jetsam/.test(l));
  const events = samples.filter((s) => s.ev !== undefined);
  const regular = samples.filter((s) => s.ev === undefined);
  const out = [];
  out.push(`system log lines in the window: ${log.length} (GPU driver/Metal: ${gpuLines.length}, memory pressure/jetsam: ${memLines.length})`);
  out.push(`samples: ${regular.length} (every 15 s); events: ${events.length}`);
  if (regular.length > 0) {
    const worst = Math.max(...regular.map((s) => s.pressure ?? 0));
    const minFree = Math.min(...regular.map((s) => s.freePct ?? 100));
    const rc = regular.map((s) => s.agx?.recoveryCount).filter((x) => x !== undefined && x !== null);
    const mem = regular.map((s) => s.agx?.inUseMb).filter((x) => typeof x === 'number');
    // the reading at the loss: the last sample at or before it (else the nearest), then the range over the whole pulled window, labelled as such
    const lossMs = lossAt === null ? NaN : Date.parse(lossAt);
    const stamped = regular.map((s) => ({ s, ms: Date.parse(s.t) })).filter((x) => !Number.isNaN(x.ms));
    if (!Number.isNaN(lossMs) && stamped.length > 0) {
      const before = stamped.filter((x) => x.ms <= lossMs);
      const pick = before.length > 0 ? before.at(-1) : stamped.reduce((a, b) => (Math.abs(b.ms - lossMs) < Math.abs(a.ms - lossMs) ? b : a));
      const gap = Math.round((lossMs - pick.ms) / 1000);
      const s = pick.s;
      out.push(`${moment} (${lossAt}; sample ${s.t}, ${gap >= 0 ? `${gap} s before` : `${-gap} s after`} it): memory pressure level ${s.pressure ?? '?'} (1 normal, 2 warn, 4 critical); free ${s.freePct ?? '?'}%; swap used ${s.swapUsedMb ?? '?'} MB${typeof s.agx?.inUseMb === 'number' ? `; GPU in-use system memory ${s.agx.inUseMb} MB` : ''}`);
    }
    out.push(`over the whole pulled window (${regular[0].t} to ${regular.at(-1).t}${basis === 'end of soak' ? '' : ', NOT the loss'}): memory pressure level worst ${worst} (1 normal, 2 warn, 4 critical); lowest free ${minFree}%; swap used up to ${Math.max(...regular.map((s) => s.swapUsedMb ?? 0))} MB`);
    if (rc.length > 0) out.push(`GPU driver recoveryCount: ${rc[0]} -> ${rc.at(-1)} over the window${rc[0] === rc.at(-1) ? ' (no driver-level GPU recovery)' : ' (THE DRIVER RECOVERED THE GPU)'}`);
    if (mem.length > 0) out.push(`GPU in-use system memory: ${Math.min(...mem)} to ${Math.max(...mem)} MB over the window`);
  }
  for (const e of events) out.push(`event ${e.t} ${e.ev} ${JSON.stringify({ ...e, t: undefined, ev: undefined })}`);
  for (const l of gpuLines.slice(0, 30)) out.push(`  ${l.slice(0, 220)}`);
  for (const l of memLines.slice(0, 15)) out.push(`  ${l.slice(0, 220)}`);
  const cov = (() => { try { return JSON.parse(read('coverage.json')); } catch { return null; } })();
  if (cov !== null) {
    out.push(`record on aeryn: ${cov.recordFrom} to ${cov.recordTo}; ${cov.windowCovered ? 'covers' : 'DOES NOT COVER the start of'} the window`);
    out.push(`crash files near the window: ${cov.crashFiles.length === 0 ? 'none' : cov.crashFiles.join(', ')}`);
  }
  return out.join('\n');
}

export function pull({ at, basis = 'given', before = 10, after = 5, out, host = 'aeryn' }) {
  const { from, to } = windowAround(at, before, after);
  const remote = `/tmp/gen-gpu-extract-${process.pid}`;
  mkdirSync(out, { recursive: true });
  const ssh = (args, opts = {}) => execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', host, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000, ...opts });
  ssh([`rm -rf '${remote}'; /opt/homebrew/bin/node "$HOME/${REMOTE_SCRIPT}" --extract '${from}' '${to}' '${remote}' >/dev/null`]);
  // the files come back as a tar stream; the extraction folder on aeryn is removed after
  const tar = execFileSync('ssh', ['-o', 'BatchMode=yes', host, `tar -C '${remote}' -cf - . ; rm -rf '${remote}'`], { maxBuffer: 512 << 20, stdio: ['ignore', 'pipe', 'ignore'], timeout: 120_000 });
  execFileSync('tar', ['-xf', '-', '-C', out], { input: tar });
  writeFileSync(join(out, 'window.json'), `${JSON.stringify({ at, basis, from, to, pulledAt: new Date().toISOString(), host }, null, 1)}\n`);
  const text = summarize(out);
  writeFileSync(join(out, 'summary.txt'), `${text}\n`);
  return { out, text };
}

const argOf = (argv, name, d) => { const i = argv.indexOf(`--${name}`); return i < 0 ? d : argv[i + 1]; };
export const defaultOut = (id) => resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '.scratch', 'gpu-evidence', id);

/** `reports -- gpu <id> [--before 10] [--after 5] [--at <ISO>] [--out <dir>] [--host aeryn]`; `read` is the reports tool's reader. */
export async function main(argv, dir, read) {
  const idArg = argv.find((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--')));
  if (idArg === undefined) { console.error('usage: npm run reports -- gpu <id> [--before 10] [--after 5] [--at <ISO time>] [--out <dir>] [--host aeryn]'); return 2; }
  const r = read(dir, idArg);
  const given = argOf(argv, 'at', null);
  const found = given !== null ? { at: given, basis: '--at' } : lossTimeOf(r.context);
  const out = argOf(argv, 'out', defaultOut(r.summary.id));
  const res = pull({ ...found, before: Number(argOf(argv, 'before', '10')), after: Number(argOf(argv, 'after', '5')), out, host: argOf(argv, 'host', 'aeryn') });
  console.log(`${r.summary.id}\nanchor ${found.at} (${found.basis})\nsaved to ${res.out}\n\n${res.text}`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const src = argv[0];
  if (src === undefined) { console.error('usage: pull.mjs <context.json | ISO time> [--before 10] [--after 5] [--out <dir>] [--host aeryn]'); process.exit(2); }
  const found = existsSync(src) ? lossTimeOf(JSON.parse(readFileSync(src, 'utf8'))) : { at: src, basis: 'given' };
  const out = argOf(argv, 'out', defaultOut(`manual-${found.at.replace(/[:.]/g, '-')}`));
  const res = pull({ ...found, before: Number(argOf(argv, 'before', '10')), after: Number(argOf(argv, 'after', '5')), out, host: argOf(argv, 'host', 'aeryn') });
  console.log(`saved to ${res.out}\n\n${res.text}`);
}
void readdirSync; void rmSync;
