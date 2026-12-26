// `npm run bench:profile-report -- <file.cpuprofile> [--top N]`: ranks a V8 CPU profile (from `bench:tick -- --profile`) by self time and by inclusive time, with file:line.
// Inclusive time counts each function once per sample however many times it is on the stack (recursion). A function whose own body calls `.objects()` is flagged `walks`, so the ranking
// shows every whole-world walk that costs time. Line numbers are the source's: the profile's generated lines are mapped back through esbuild's source map, and a function whose mapped
// line does not name it is looked up by its name in the file (`~`).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { relative } from 'node:path';
import { transformSync } from 'esbuild';
import { TraceMap, originalPositionFor } from '@jridgewell/trace-mapping';
import { REPO } from '../testSaves/lib';

interface CallFrame { functionName: string; url: string; lineNumber: number; columnNumber: number }
interface Node { id: number; callFrame: CallFrame; children?: number[] }
interface Profile { nodes: Node[]; samples: number[]; timeDeltas: number[] }

const calleeArg = process.argv.indexOf('--callers') < 0 ? null : (process.argv[process.argv.indexOf('--callers') + 1] as string);
const top = Number(process.argv[process.argv.indexOf('--top') + 1]) || 25;
const file = process.argv.slice(2).find((a) => a.endsWith('.cpuprofile')) as string;
const prof = JSON.parse(readFileSync(file, 'utf8')) as Profile;
const byId = new Map(prof.nodes.map((n) => [n.id, n]));
const parent = new Map<number, number>();
for (const n of prof.nodes) for (const c of n.children ?? []) parent.set(c, n.id);

const keyOf = (f: CallFrame): string => `${f.functionName || '(anonymous)'}|${f.url}|${f.lineNumber}`;
const self = new Map<string, number>();
const incl = new Map<string, number>();
const frames = new Map<string, CallFrame>();
let total = 0;
let auraAny = 0;
const edge = new Map<string, number>();
const callers = new Map<string, Map<string, number>>();
const selfFile = new Map<string, number>();
for (let i = 0; i < prof.samples.length; i++) {
  // V8 attributes the delta that follows a sample to it; the profile's own convention is the delta of the sample itself
  const dt = prof.timeDeltas[i] as number;
  total += dt;
  let id: number | undefined = prof.samples[i];
  const seen = new Set<string>();
  let first = true;
  let inAura = false;
  while (id !== undefined) {
    const n = byId.get(id) as Node;
    const k = keyOf(n.callFrame);
    if (n.callFrame.url.endsWith('combat/aura.ts')) inAura = true;
    if (first) {
      const up = parent.get(n.id);
      const pk = up === undefined ? '(root)' : keyOf((byId.get(up) as Node).callFrame);
      const m = callers.get(k) ?? new Map<string, number>();
      m.set(pk, (m.get(pk) ?? 0) + dt);
      callers.set(k, m);
    }
    if (first) selfFile.set(n.callFrame.url, (selfFile.get(n.callFrame.url) ?? 0) + dt);
    frames.set(k, n.callFrame);
    if (first) { self.set(k, (self.get(k) ?? 0) + dt); first = false; }
    if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) ?? 0) + dt); }
    id = parent.get(id);
  }
  if (inAura) auraAny += dt;
  if (calleeArg !== null) {
    // who the named function was called from (each caller once per sample): the time of the whole call, inclusive
    let c: number | undefined = prof.samples[i];
    const done = new Set<string>();
    while (c !== undefined) {
      const n = byId.get(c) as Node;
      const up = parent.get(c);
      if (n.callFrame.functionName === calleeArg && up !== undefined) {
        const pk = keyOf((byId.get(up) as Node).callFrame);
        if (!done.has(pk)) { done.add(pk); edge.set(pk, (edge.get(pk) ?? 0) + dt); }
      }
      c = up;
    }
  }
}

const cache = new Map<string, { lines: string[]; map: TraceMap | null }>();
function srcOf(url: string): { path: string; lines: string[]; map: TraceMap | null } | null {
  if (!url.startsWith('file://')) return null;
  const path = fileURLToPath(url);
  if (!path.endsWith('.ts')) return null;
  let c = cache.get(path);
  if (c === undefined) {
    const text = readFileSync(path, 'utf8');
    let map: TraceMap | null = null;
    try { const r = transformSync(text, { loader: 'ts', sourcemap: true, sourcefile: path, format: 'esm', target: 'esnext', minifyWhitespace: true, keepNames: true }); map = new TraceMap(r.map); } catch { map = null; }
    c = { lines: text.split('\n'), map };
    cache.set(path, c);
  }
  return { path, ...c };
}

interface Where { loc: string; walks: number }
function whereOf(f: CallFrame): Where {
  const s = srcOf(f.url);
  if (s === null) return { loc: f.url === '' ? '(native)' : `${f.url.replace(/^.*node_modules\//, '')}:${f.lineNumber + 1}`, walks: 0 };
  const name = f.functionName.replace(/^(get |set |static |async )/, '').split('.').pop() as string;
  let line = -1;
  let approx = false;
  if (s.map !== null) {
    const o = originalPositionFor(s.map, { line: f.lineNumber + 1, column: f.columnNumber });
    if (o.line !== null && name !== '' && (s.lines[o.line - 1] ?? '').includes(name)) line = o.line;
  }
  if (line < 0 && name !== '') {
    const re = new RegExp(`(function\\*?\\s+${name}\\b|^\\s*(public |private |protected |static |async |get |set |readonly )*${name}\\s*[(=<:]|\\b${name}\\s*=\\s*(async\\s*)?(\\(|function))`);
    const hits = s.lines.map((l, i) => (re.test(l) ? i + 1 : -1)).filter((i) => i > 0);
    if (hits.length > 0) { line = hits[0] as number; approx = true; }
  }
  if (line < 0) return { loc: `${relative(REPO, s.path)}:?`, walks: 0 };
  // the function's own body: from its line to the first later line that closes at (or above) the indentation it started at
  const start = s.lines[line - 1] as string;
  const indent = start.length - start.trimStart().length;
  let end = line;
  if (!/\{\s*$/.test(start) && /=>|\{/.test(start) && !start.includes('{')) end = line; else {
    for (let i = line; i < s.lines.length; i++) { const l = s.lines[i] as string; if (l.trim() !== '' && l.length - l.trimStart().length <= indent && /^\s*[})\]]/.test(l)) { end = i + 1; break; } }
  }
  let walks = 0;
  for (let i = line - 1; i < end; i++) walks += ((s.lines[i] as string).match(/\.objects\(\)/g) ?? []).length;
  return { loc: `${relative(REPO, s.path)}:${line}${approx ? '~' : ''}`, walks };
}

const pct = (x: number): string => `${((x / total) * 100).toFixed(1).padStart(5)}%`;
const ms = (x: number): string => `${(x / 1000).toFixed(0).padStart(7)} ms`;
const row = (k: string, v: number): string => { const f = frames.get(k) as CallFrame; const w = whereOf(f); return `${pct(v)} ${ms(v)}  ${(f.functionName || '(anonymous)').padEnd(34)} ${w.loc}${w.walks > 0 ? `   walks objects() x${w.walks}` : ''}`; };

console.log(`profile ${file}: ${(total / 1000).toFixed(0)} ms sampled, ${prof.samples.length} samples\n`);
console.log(`TOP ${top} BY SELF TIME`);
for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, top)) console.log(row(k, v));
console.log(`\nTOP ${top} BY INCLUSIVE TIME`);
for (const [k, v] of [...incl.entries()].sort((a, b) => b[1] - a[1]).filter(([k]) => !/^(\(root\)|\(program\)|\(idle\))\|/.test(k)).slice(0, top)) console.log(row(k, v));

console.log('\nFUNCTIONS THAT WALK world.objects() (own body), by inclusive time');
const walkers = [...incl.entries()].filter(([k]) => whereOf(frames.get(k) as CallFrame).walks > 0).sort((a, b) => b[1] - a[1]);
for (const [k, v] of walkers.slice(0, 40)) console.log(`${row(k, v)}    self ${pct(self.get(k) ?? 0)}`);

const aura = ['sweepAura', 'joined', 'auraCovers', 'statusAuraCovers', 'inFaradayField', 'affects', 'update', 'sweepAllAuras'];
console.log('\nCALLERS OF THE TOP 6 SELF-TIME FUNCTIONS (the immediate caller of the sampled frame, share of the window)');
for (const [k] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)) {
  console.log(`  ${(frames.get(k) as CallFrame).functionName || '(anonymous)'} (${whereOf(frames.get(k) as CallFrame).loc})`);
  for (const [pk, v] of [...(callers.get(k) ?? new Map()).entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)) console.log(`      ${pct(v)}  ${(frames.get(pk)?.functionName ?? pk) || '(anonymous)'}  ${frames.get(pk) === undefined ? '' : whereOf(frames.get(pk) as CallFrame).loc}`);
}
console.log('\nSELF TIME BY FILE');
for (const [u, v] of [...selfFile.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`${pct(v)} ${ms(v)}  ${u.startsWith('file://') ? relative(REPO, fileURLToPath(u)) : u || '(native)'}`);

console.log(`\nAURA (packages/sim/src/combat/aura.ts): ${pct(auraAny)} of the window has an aura.ts frame on the stack`);
for (const [k, v] of [...incl.entries()].sort((a, b) => b[1] - a[1])) {
  const f = frames.get(k) as CallFrame;
  if (!f.url.endsWith('combat/aura.ts') || !aura.includes(f.functionName)) continue;
  console.log(`${row(k, v)}    self ${pct(self.get(k) ?? 0)}`);
}

if (calleeArg !== null) {
  console.log(`\nCALLERS OF ${calleeArg} (inclusive time of the call, by calling function)`);
  for (const [pk, v] of [...edge.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`${pct(v)} ${ms(v)}  ${(frames.get(pk) as CallFrame).functionName || '(anonymous)'}  ${whereOf(frames.get(pk) as CallFrame).loc}`);
}
