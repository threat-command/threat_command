// The GPU recorder (docs/qa/aeryn-recorder.md): runs on aeryn as a user launchd agent and keeps a rolling, size-bounded record of what macOS says around a browser's WebGL context
// loss, which a page cannot see: GPU driver / Metal / WindowServer / memory-pressure / browser-helper log lines, a sample every 15 s (GPU driver recovery count and memory, memory pressure,
// the browsers' GPU-process pids), and copies of new crash files. It reads system logs and crash folders only: no browser profile is opened, written or launched.
//   node recorder.mjs                          run (what launchd does)
//   node recorder.mjs --extract <from> <to> <outDir>   copy the window (ISO times) out of the record, for `npm run reports -- gpu <id>`
//   node recorder.mjs --status                 what the record holds
import { spawn, execFile } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync, copyFileSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ROOT = process.env.GEN_RECORDER_DIR ?? join(homedir(), 'Library', 'Application Support', 'gen-recorder');
export const SEG_MS = 5 * 60_000;
/** The system log: bounded by size (the cap is what "a few hundred MB" means) and by age, whichever bites first. At the 2026-11 rate (a few MB an hour) the age bites. */
export const LIMITS = {
  log: { maxBytes: 250 * 1024 * 1024, maxAgeMs: 24 * 3600_000 },
  samples: { maxBytes: 50 * 1024 * 1024, maxAgeMs: 72 * 3600_000 },
  crashes: { maxBytes: 200 * 1024 * 1024, maxAgeMs: 30 * 24 * 3600_000 },
};

const BROWSER_WORDS = ['gpu', 'metal', 'angle', 'crash', 'jetsam', 'memory', 'terminat', 'killed', 'abort', 'signal', 'iosurface', 'watchdog', 'context lost', 'sigkill', 'exited'];
/** The predicates, one `log stream` each: OR-ed into one, logd tests every message in the system against every clause (measured on aeryn: 5% of a core against about 1.3% for the five apart, because a lone process-scoped predicate is filtered before the message is read). Found by reading aeryn's log (2026-11-06): what a GPU / WebGL loss leaves in the unified log. Found by reading aeryn's log (2026-11-06): WindowServer alone is ~20 lines a second, so only its GPU-ish lines are kept. */
export const PREDICATES = [
  'process == "gpuwd" OR process == "ReportCrash" OR process == "crashreporterd" OR process == "MTLCompilerService" OR process == "chrome_crashpad_handler"',
  '(process == "kernel" AND NOT (eventMessage CONTAINS "idle-exit" OR eventMessage CONTAINS "killing_idle_process" OR eventMessage CONTAINS "failed to update pid") AND (eventMessage CONTAINS[c] "memorystatus" OR eventMessage CONTAINS[c] "jetsam" OR eventMessage CONTAINS[c] "GPU" OR eventMessage CONTAINS[c] "IOGPU" OR eventMessage CONTAINS[c] "AGX" OR eventMessage CONTAINS[c] "low swap" OR eventMessage CONTAINS[c] "compressor"))',
  'subsystem == "com.apple.Metal"',
  '(process == "WindowServer" AND (eventMessage CONTAINS[c] "GPU" OR eventMessage CONTAINS[c] "watchdog" OR eventMessage CONTAINS[c] "IOSurface" OR eventMessage CONTAINS[c] "hang" OR eventMessage CONTAINS[c] "timed out") AND NOT eventMessage CONTAINS "RunningBoard")',
  '(process == "launchd" AND (eventMessage CONTAINS "Helper" OR eventMessage CONTAINS "GPU" OR eventMessage CONTAINS "Brave" OR eventMessage CONTAINS "Chrome"))',
  // the browsers say a lot that is not about the GPU (XPC, keychain, launch services: ~300 lines a minute from Brave alone): keep their errors and the words a GPU or memory loss uses
  `((process BEGINSWITH "Brave Browser" OR process BEGINSWITH "Google Chrome") AND (messageType == error OR messageType == fault OR ${BROWSER_WORDS.map((w) => `eventMessage CONTAINS[c] "${w}"`).join(' OR ')}))`,
];
export const PREDICATE = PREDICATES.join(' OR ');

/** Crash files worth keeping: a GPU helper or renderer, the browsers, the window server, the GPU watchdog, jetsam (memory kills), panics. */
export const CRASH_NAME = /brave|chrome|helper|windowserver|gpu|agx|metal|mtl|jetsam|panic|kernel/i;
const CRASHPAD_BASES = ['BraveSoftware/Brave-Browser', 'BraveSoftware/Brave-Browser-Beta', 'BraveSoftware/Brave-Browser-Nightly', 'Google/Chrome', 'Google/Chrome Beta', 'Google/Chrome Canary'];

const pad = (n, w = 2) => String(n).padStart(w, '0');
/** `2026-11-06 16:29:55.425`, in the machine's local time: how `log` prints a line. */
export const localStamp = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`; };
/** The time a compact log line starts with, in ms, or null. */
export const lineTime = (line) => { const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)\.(\d{3})/.exec(line); return m === null ? null : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7]).getTime(); };

/** The files to delete: oldest first, until the set is inside the size and age limits. The newest file is never deleted (it is being written). */
export function prune(files, { maxBytes, maxAgeMs }, now = Date.now()) {
  const sorted = [...files].sort((a, b) => a.mtimeMs - b.mtimeMs);
  const drop = [];
  let total = sorted.reduce((s, f) => s + f.size, 0);
  for (const f of sorted.slice(0, -1)) {
    if (total > maxBytes || now - f.mtimeMs > maxAgeMs) { drop.push(f.name); total -= f.size; }
  }
  return drop;
}

/** A segment file's start, from its name (`log-<epoch ms>.log`). */
export const segStart = (name) => { const m = /-(\d+)\.[a-z]+$/.exec(name); return m === null ? null : Number(m[1]); };
/** The segments that can hold a window: those that start before its end and whose successor starts after its start. */
export function segmentsFor(names, fromMs, toMs) {
  const segs = names.map((n) => ({ n, s: segStart(n) })).filter((x) => x.s !== null).sort((a, b) => a.s - b.s);
  return segs.filter((x, i) => x.s <= toMs && (i + 1 >= segs.length ? true : segs[i + 1].s > fromMs)).map((x) => x.n);
}

/** Pull the numbers out of the AGX driver's PerformanceStatistics dictionary. */
export function parseAgx(text) {
  const m = /"PerformanceStatistics" = \{([^}]*)\}/.exec(text);
  if (m === null) return null;
  const kv = {};
  for (const p of m[1].matchAll(/"([^"]+)"=(-?\d+)/g)) kv[p[1]] = Number(p[2]);
  return {
    recoveryCount: kv.recoveryCount ?? null, lastRecoveryTime: kv.lastRecoveryTime ?? null,
    deviceUtilPct: kv['Device Utilization %'] ?? null, rendererUtilPct: kv['Renderer Utilization %'] ?? null,
    inUseMb: kv['In use system memory'] === undefined ? null : Math.round(kv['In use system memory'] / 1048576),
    allocMb: kv['Alloc system memory'] === undefined ? null : Math.round(kv['Alloc system memory'] / 1048576),
  };
}

/** Browser processes from `ps -axo pid=,rss=,etime=,command=`: the GPU helpers (pid, rss, age), the renderer count and total rss, per browser. */
export function parseBrowsers(psText) {
  const out = {};
  for (const line of psText.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (m === null) continue;
    const cmd = m[4];
    const b = /\/(Brave Browser[^/]*|Google Chrome[^/]*)\.app\//.exec(cmd);
    if (b === null) continue;
    const name = b[1].startsWith('Brave') ? 'brave' : 'chrome';
    const e = (out[name] ??= { gpu: [], renderers: 0, rssMb: 0 });
    const rssMb = Math.round(Number(m[2]) / 1024);
    e.rssMb += rssMb;
    // Chromium names its processes by flag: the GPU one carries how many times the browser has already restarted it (`--gpu-recent-crash-count`)
    if (/--type=gpu-process|Helper \(GPU\)/.test(cmd)) e.gpu.push({ pid: Number(m[1]), rssMb, age: m[3], recentCrashes: Number(/--gpu-recent-crash-count=(\d+)/.exec(cmd)?.[1] ?? -1) });
    else if (/--type=renderer/.test(cmd)) e.renderers++;
  }
  return out;
}

const run = (cmd, args, timeout = 6000) => new Promise((res) => execFile(cmd, args, { timeout, maxBuffer: 8 << 20 }, (err, stdout) => res(err && !stdout ? '' : String(stdout))));

class Segments {
  constructor(dir, prefix, ext, limits) { this.dir = dir; this.prefix = prefix; this.ext = ext; this.limits = limits; this.end = 0; this.stream = null; mkdirSync(dir, { recursive: true }); }
  write(data) {
    const now = Date.now();
    if (now >= this.end || this.stream === null) {
      this.stream?.end();
      const start = now - (now % SEG_MS);
      this.end = start + SEG_MS;
      this.stream = createWriteStream(join(this.dir, `${this.prefix}-${start}.${this.ext}`), { flags: 'a' });
      this.stream.on('error', (e) => console.error('segment write failed', e.message));
      this.prune();
    }
    this.stream.write(data);
  }
  prune() { pruneDir(this.dir, this.limits); }
}

function listFiles(dir) {
  try { return readdirSync(dir).map((name) => { const st = statSync(join(dir, name)); return { name, size: st.size, mtimeMs: st.mtimeMs }; }); } catch { return []; }
}
export function pruneDir(dir, limits) {
  for (const n of prune(listFiles(dir), limits)) { try { unlinkSync(join(dir, n)); } catch { /* gone */ } }
}

function startLogStream(seg, state, predicate, n) {
  const child = spawn('/usr/bin/log', ['stream', '--style', 'compact', '--level', 'info', '--predicate', predicate], { stdio: ['ignore', 'pipe', 'ignore'] });
  state.logPids[n] = child.pid;
  let rest = '';
  // the streams share a file: a write is whole lines only, or two streams cut each other's lines
  child.stdout.on('data', (d) => {
    state.lastLogAt = Date.now();
    rest += d.toString('utf8');
    const i = rest.lastIndexOf('\n');
    if (i >= 0) { seg.write(rest.slice(0, i + 1)); rest = rest.slice(i + 1); }
  });
  child.on('exit', (code) => { state.restarts++; setTimeout(() => startLogStream(seg, state, predicate, n), 5000); seg.write(`${localStamp(Date.now())} recorder: log stream ${n} exited (${code}), restarting\n`); });
}

async function sampleOnce(samples, prev) {
  const [agxText, pressure, swap, mp, ps] = await Promise.all([
    run('/usr/sbin/ioreg', ['-r', '-d', '1', '-w0', '-c', 'AGXAccelerator']),
    run('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level']),
    run('/usr/sbin/sysctl', ['-n', 'vm.swapusage']),
    run('/usr/bin/memory_pressure', ['-Q']),
    run('/bin/ps', ['-axo', 'pid=,rss=,etime=,command=']),
  ]);
  const agx = parseAgx(agxText);
  const browsers = parseBrowsers(ps);
  const free = /free percentage: (\d+)%/.exec(mp);
  const used = /used = ([\d.]+)M/.exec(swap);
  const now = Date.now();
  const rec = { t: new Date(now).toISOString(), pressure: Number(pressure.trim()) || null, freePct: free ? Number(free[1]) : null, swapUsedMb: used ? Math.round(Number(used[1])) : null, agx, browsers };
  const events = [];
  if (prev.agx && agx && agx.recoveryCount !== prev.agx.recoveryCount) events.push({ ev: 'gpu-recovery-count-changed', from: prev.agx.recoveryCount, to: agx.recoveryCount });
  for (const name of new Set([...Object.keys(browsers), ...Object.keys(prev.browsers ?? {})])) {
    const a = (prev.browsers?.[name]?.gpu ?? []).map((g) => `${g.pid}/${g.recentCrashes}`).sort().join(','), b = (browsers[name]?.gpu ?? []).map((g) => `${g.pid}/${g.recentCrashes}`).sort().join(',');
    if (prev.browsers && a !== b) events.push({ ev: 'gpu-process-changed', browser: name, from: a, to: b });
  }
  if (prev.pressure !== undefined && rec.pressure !== prev.pressure) events.push({ ev: 'memory-pressure-changed', from: prev.pressure, to: rec.pressure });
  samples.write(`${JSON.stringify(rec)}\n`);
  for (const e of events) samples.write(`${JSON.stringify({ t: rec.t, ...e })}\n`);
  return { agx, browsers, pressure: rec.pressure };
}

export function crashSources(home = homedir()) {
  const lib = join(home, 'Library');
  return [
    { kind: 'diag', dir: join(lib, 'Logs', 'DiagnosticReports'), filter: (n) => /\.(ips|diag|crash|panic)$/.test(n) && CRASH_NAME.test(n) },
    { kind: 'diag-system', dir: '/Library/Logs/DiagnosticReports', filter: (n) => /\.(ips|diag|crash|panic)$/.test(n) && CRASH_NAME.test(n) },
    ...CRASHPAD_BASES.flatMap((b) => ['completed', 'pending'].map((sub) => ({ kind: `crashpad-${b.split('/').pop().toLowerCase()}`, dir: join(lib, 'Application Support', b, 'Crashpad', sub), filter: (n) => /\.dmp$/.test(n) }))),
  ];
}

/** Copy the matching files not copied before. The first scan keeps only the last three days, so history that is not about this recorder's time is not mass-copied. */
export function scanCrashes(root, sources, now = Date.now()) {
  const stateFile = join(root, 'state.json');
  let state = { seen: {} };
  const first = !existsSync(stateFile);
  try { if (!first) state = JSON.parse(readFileSync(stateFile, 'utf8')); } catch { /* start over */ }
  const dest = join(root, 'crashes');
  mkdirSync(dest, { recursive: true });
  const copied = [];
  for (const src of sources) {
    for (const f of listFiles(src.dir)) {
      if (!src.filter(f.name)) continue;
      const key = `${src.dir}/${f.name}`;
      if (state.seen[key] === f.mtimeMs) continue;
      if (now - f.mtimeMs < 2000) continue; // still being written: the next scan gets it
      state.seen[key] = f.mtimeMs;
      if (first && now - f.mtimeMs > 3 * 24 * 3600_000) continue;
      if (f.size > 64 * 1024 * 1024) continue;
      try {
        const name = `${new Date(f.mtimeMs).toISOString().replace(/[:.]/g, '-')}__${src.kind}__${basename(f.name)}`;
        copyFileSync(join(src.dir, f.name), join(dest, name));
        copied.push(name);
      } catch { delete state.seen[key]; }
    }
  }
  writeFileSync(stateFile, JSON.stringify(state));
  if (copied.length > 0) pruneDir(dest, LIMITS.crashes);
  return copied;
}

/** The window out of the record, into `outDir`: system-log.txt, samples.jsonl, crashes/, coverage.json. Returns the coverage. */
export function extract(root, fromMs, toMs, outDir) {
  mkdirSync(outDir, { recursive: true });
  const logNames = (() => { try { return readdirSync(join(root, 'log')); } catch { return []; } })();
  const sampNames = (() => { try { return readdirSync(join(root, 'samples')); } catch { return []; } })();
  const lines = [];
  for (const n of segmentsFor(logNames, fromMs, toMs)) {
    for (const l of readFileSync(join(root, 'log', n), 'utf8').split('\n')) { const t = lineTime(l); if (t !== null && t >= fromMs && t <= toMs) lines.push(l); }
  }
  writeFileSync(join(outDir, 'system-log.txt'), lines.length ? `${lines.join('\n')}\n` : '');
  const samples = [];
  for (const n of segmentsFor(sampNames, fromMs, toMs)) {
    for (const l of readFileSync(join(root, 'samples', n), 'utf8').split('\n')) { if (l === '') continue; try { const t = Date.parse(JSON.parse(l).t); if (t >= fromMs && t <= toMs) samples.push(l); } catch { /* torn line */ } }
  }
  writeFileSync(join(outDir, 'samples.jsonl'), samples.length ? `${samples.join('\n')}\n` : '');
  // a crash file is written after the crash: look 30 minutes past the window
  const crashes = [];
  mkdirSync(join(outDir, 'crashes'), { recursive: true });
  for (const f of listFiles(join(root, 'crashes'))) {
    const t = Date.parse(f.name.split('__')[0].replace(/^(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d)-(\d{3}Z)$/, '$1:$2:$3.$4'));
    if (t >= fromMs - 60_000 && t <= toMs + 30 * 60_000) { copyFileSync(join(root, 'crashes', f.name), join(outDir, 'crashes', f.name)); crashes.push(f.name); }
  }
  const starts = logNames.map(segStart).filter((x) => x !== null).sort((a, b) => a - b);
  const coverage = {
    window: { from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString() },
    recordFrom: starts.length ? new Date(starts[0]).toISOString() : null, recordTo: starts.length ? new Date(starts.at(-1) + SEG_MS).toISOString() : null,
    windowCovered: starts.length > 0 && starts[0] <= fromMs, logLines: lines.length, samples: samples.length, crashFiles: crashes,
  };
  writeFileSync(join(outDir, 'coverage.json'), `${JSON.stringify(coverage, null, 1)}\n`);
  return coverage;
}

export function status(root) {
  const sz = (d) => listFiles(join(root, d)).reduce((s, f) => s + f.size, 0);
  const logs = listFiles(join(root, 'log')).map((f) => segStart(f.name)).filter((x) => x !== null).sort((a, b) => a - b);
  return { root, logMb: Math.round(sz('log') / 1048576), samplesMb: +(sz('samples') / 1048576).toFixed(2), crashesMb: +(sz('crashes') / 1048576).toFixed(2), crashFiles: listFiles(join(root, 'crashes')).length, oldest: logs.length ? new Date(logs[0]).toISOString() : null, newest: logs.length ? new Date(logs.at(-1)).toISOString() : null };
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === '--extract') { const [, from, to, out] = argv; console.log(JSON.stringify(extract(ROOT, Date.parse(from), Date.parse(to), out))); return; }
  if (argv[0] === '--status') { console.log(JSON.stringify(status(ROOT))); return; }
  mkdirSync(ROOT, { recursive: true });
  const seg = new Segments(join(ROOT, 'log'), 'log', 'log', LIMITS.log);
  const samples = new Segments(join(ROOT, 'samples'), 'samples', 'jsonl', LIMITS.samples);
  const state = { restarts: 0, lastLogAt: Date.now(), logPids: [] };
  appendFileSync(join(ROOT, 'recorder.log'), `${new Date().toISOString()} started pid ${process.pid}\n`);
  PREDICATES.forEach((p, n) => startLogStream(seg, state, p, n));
  let prev = {};
  const tick = async () => { try { prev = await sampleOnce(samples, prev); } catch (e) { console.error('sample failed', e.message); } };
  setInterval(tick, 15_000);
  setInterval(() => { try { scanCrashes(ROOT, crashSources()); } catch (e) { console.error('crash scan failed', e.message); } }, 30_000);
  setInterval(() => { pruneDir(join(ROOT, 'log'), LIMITS.log); pruneDir(join(ROOT, 'samples'), LIMITS.samples); }, 10 * 60_000);
  await tick();
  scanCrashes(ROOT, crashSources());
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
