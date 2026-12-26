// Reads the flight recorder's part of a report (`graphics.flight`, `previousSession`; apps/game/src/flight, docs/client/context-loss.md) as text: the kind of loss first, then the
// contexts and canvases, then the last seconds before the loss. Pure: no fs, so a test feeds it a record.
import type { FlightContext, FlightEvent, FlightFrames, FlightSnapshot, FlightWindow, PreviousSession } from '../../packages/client/src/report/model.ts';
import { classifyLoss } from '../../apps/game/src/flight/lossKind.ts';
import type { ContextFact } from '../../apps/game/src/flight/lossKind.ts';

const KIND_NAME: Record<string, string> = {
  none: 'NO LOSS',
  'gpu-process-lost': 'GPU PROCESS LOST (every context at once)',
  evicted: 'EVICTED (the browser dropped the oldest context, too many made)',
  'single-context-lost': 'ONE CONTEXT LOST (the others stayed up)',
  'sole-context-lost': 'SOLE CONTEXT LOST (cannot tell GPU process from one reset)',
  'partial-loss': 'PARTIAL LOSS (some contexts, not all)',
  'webgl-blocked': 'WEBGL BLOCKED (lost, and the browser refused a new context)',
  'forced-by-page': 'FORCED BY THE PAGE (loseContext() was called)',
};

const sec = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
const rel = (ms: number, t0: number): string => `${ms >= t0 ? '+' : '-'}${(Math.abs(ms - t0) / 1000).toFixed(1)} s`;
const mb = (bytes: number | null | undefined): string => (typeof bytes === 'number' ? `${(bytes / 1048576).toFixed(1)} MB` : '?');

interface FrameRow { t: number; frame: number; cpu: number; draws: number; indicesK: number }

export function frameRows(f: FlightFrames): FrameRow[] {
  const w = f.fields.length;
  const rows: FrameRow[] = [];
  for (let i = 0; i + w <= f.flat.length; i += w) rows.push({ t: f.flat[i] as number, frame: f.flat[i + 1] as number, cpu: f.flat[i + 2] as number, draws: f.flat[i + 3] as number, indicesK: f.flat[i + 4] as number });
  return rows;
}

function describeEvent(e: FlightEvent, t0: number): string {
  const d = e.data;
  const at = rel(e.tMs, t0).padStart(8);
  const n = typeof d.n === 'number' && d.n > 1 ? ` x${d.n}` : '';
  switch (e.kind) {
    case 'tex': return `${at}  texture ${d.w}x${d.h} ${d.format}${typeof d.levels === 'number' && d.levels > 1 ? ` (${d.levels} levels)` : ''} ${mb(d.bytes as number | null)} ${d.label ?? '(no name)'} [${d.call}${d.empty ? ', empty' : ''}]${n}`;
    case 'rb': return `${at}  renderbuffer ${d.w}x${d.h} ${d.format} ${mb(d.bytes as number | null)}${n}`;
    case 'shader': return `${at}  shader ${d.what} ${d.ms} ms`;
    default: return `${at}  ${e.kind} ${Object.entries(d).filter(([, v]) => v !== null).map(([k, v]) => `${k}=${String(v)}`).join(' ')}`;
  }
}

/** The frames, events and samples of one window, `t0` being the moment they are counted back from (the first loss). */
function formatWindow(w: FlightWindow, t0: number, title: string, maxEvents: number): string[] {
  const out: string[] = [title];
  const rows = frameRows(w.frames);
  if (rows.length === 0) out.push('  frames    none recorded');
  else {
    const ms = rows.map((r) => r.frame).sort((a, b) => a - b);
    const mean = ms.reduce((s, v) => s + v, 0) / ms.length;
    const slow = rows.filter((r) => r.frame > 50).length;
    const worst = rows.reduce((a, b) => (b.frame > a.frame ? b : a));
    out.push(`  frames    ${rows.length} over ${sec(w.frames.spanMs)}: mean ${mean.toFixed(1)} ms, median ${(ms[Math.floor(ms.length / 2)] as number).toFixed(1)}, p99 ${(ms[Math.floor(ms.length * 0.99)] as number).toFixed(1)}, worst ${worst.frame} ms at ${rel(worst.t, t0)}; ${slow} over 50 ms`);
    const top = [...rows].sort((a, b) => b.frame - a.frame).slice(0, 5).sort((a, b) => a.t - b.t);
    for (const r of top) out.push(`    ${rel(r.t, t0).padStart(8)}  ${r.frame} ms (render ${r.cpu} ms, ${r.draws} draws, ${r.indicesK}k indices)`);
    const last = rows.slice(-3);
    out.push(`    last frames before the end of this window: ${last.map((r) => `${rel(r.t, t0)} ${r.frame} ms ${r.draws} draws`).join(' | ')}`);
  }
  const uploads = w.events.filter((e) => e.kind === 'tex' || e.kind === 'rb');
  if (uploads.length > 0) {
    const total = uploads.reduce((s, e) => s + (typeof e.data.bytes === 'number' ? e.data.bytes : 0), 0);
    out.push(`  uploads   ${uploads.length} texture/renderbuffer allocations in the last ${sec(w.atMs - (w.events[0]?.tMs ?? w.atMs))}, ${mb(total)} in all`);
    for (const e of [...uploads].sort((a, b) => (Number(b.data.bytes) || 0) - (Number(a.data.bytes) || 0)).slice(0, 8)) out.push(`  ${describeEvent(e, t0)}`);
  }
  const shaders = w.events.filter((e) => e.kind === 'shader');
  if (shaders.length > 0) out.push(`  shaders   ${shaders.length} program links; slowest ${Math.max(...shaders.map((e) => Number(e.data.ms) || 0))} ms`);
  const rest = w.events.filter((e) => e.kind !== 'tex' && e.kind !== 'rb' && e.kind !== 'shader');
  if (rest.length > 0) { out.push(`  events    (${rest.length}, newest ${Math.min(rest.length, maxEvents)})`); for (const e of rest.slice(-maxEvents)) out.push(`  ${describeEvent(e, t0)}`); }
  if (w.samples.length > 0) {
    const first = w.samples[0]!;
    const last = w.samples.at(-1)!;
    out.push(`  trend     JS heap ${first.heapMb ?? '?'} -> ${last.heapMb ?? '?'} MB, GPU estimate ${first.gpuMb ?? '?'} -> ${last.gpuMb ?? '?'} MB, textures ${first.textures ?? '?'} -> ${last.textures ?? '?'}, DOM canvases ${first.domCanvases} -> ${last.domCanvases}, live GL contexts ${first.glLive} -> ${last.glLive}, over ${sec(last.tMs - first.tMs)}`);
  }
  const e = w.env;
  out.push(`  display   dpr ${e.dpr}, window ${e.innerWidth}x${e.innerHeight} on a ${e.screenWidth}x${e.screenHeight} screen at ${e.screenX},${e.screenY}, render ${e.renderWidth ?? '?'}x${e.renderHeight ?? '?'}, quality ${e.quality ?? '?'}, ${e.visibility}${e.focused ? '' : ', unfocused'}${e.fullscreen ? ', fullscreen' : ''}`);
  return out;
}

/**
 * A record whose context list is empty but whose events name contexts (`ctx made` / `lost` / `restored`) was written by a recorder that had dropped the WebGL entries from its list
 * (22,000 icon canvases pushed the game's only context out, report 20261106-205800: "no loss, 0 contexts" beside `ctx what=lost`). The contexts and the verdict are rebuilt from the events.
 */
export function repairFlight(f: FlightSnapshot): { flight: FlightSnapshot; repaired: boolean } {
  if (f.contexts.length > 0) return { flight: f, repaired: false };
  const seen = new Set<string>();
  const events: FlightEvent[] = [];
  for (const w of [f.atFirstLoss, f.now]) for (const e of w?.events ?? []) {
    if (e.kind !== 'ctx') continue;
    const key = `${e.tMs}|${JSON.stringify(e.data)}`;
    if (!seen.has(key)) { seen.add(key); events.push(e); }
  }
  events.sort((a, b) => a.tMs - b.tMs);
  const byId = new Map<number, FlightContext>();
  let lastLost: FlightContext | null = null;
  for (const e of events) {
    const d = e.data;
    const id = typeof d.id === 'number' ? d.id : -1;
    if (d.what === 'made' && id >= 0) {
      byId.set(id, { id, api: String(d.api ?? 'webgl2'), role: String(d.role ?? 'untagged'), madeAtMs: e.tMs, lostAtMs: null, restoredAtMs: null, lostNow: false, silent: false, forced: false, statusMessage: null, canvasW: typeof d.w === 'number' ? d.w : null, canvasH: typeof d.h === 'number' ? d.h : null } as FlightContext);
    } else if (d.what === 'lost' && id >= 0) {
      const c = byId.get(id) ?? { id, api: 'webgl2', role: String(d.role ?? 'untagged'), madeAtMs: 0, lostAtMs: null, restoredAtMs: null, lostNow: false, silent: false, forced: false, statusMessage: null, canvasW: null, canvasH: null } as FlightContext;
      byId.set(id, c);
      if (c.lostAtMs === null) { c.lostAtMs = e.tMs; c.lostNow = true; c.silent = d.silent === true || d.via === 'poll'; lastLost = c; }
    } else if (d.what === 'restored' && lastLost !== null && lastLost.restoredAtMs === null) {
      lastLost.restoredAtMs = e.tMs;
    }
  }
  if (byId.size === 0) return { flight: f, repaired: false };
  const contexts = [...byId.values()].sort((a, b) => a.id - b.id);
  const facts: ContextFact[] = contexts.map((c) => ({ id: c.id, role: c.role, madeAtMs: c.madeAtMs, lostAtMs: c.lostAtMs, forced: c.forced, probe: false }));
  return { flight: { ...f, contexts, verdict: classifyLoss(facts, f.probes) }, repaired: true };
}

/** The verdict and everything under it, as lines to put in `reports show`. */
export function formatFlight(original: FlightSnapshot): string[] {
  const { flight: f, repaired } = repairFlight(original);
  const v = f.verdict;
  const lines: string[] = [];
  lines.push(`  LOSS      ${KIND_NAME[v.kind] ?? v.kind}`);
  lines.push(`            ${v.summary}`);
  if (v.firstLostAtMs !== null) lines.push(`            first lost at page time ${sec(v.firstLostAtMs)}; ${v.lostCount} of ${v.liveBefore} live context(s) in the first burst, spread ${v.spreadMs ?? 0} ms`);
  lines.push(`  contexts  ${f.contexts.length} WebGL context(s) made by this page${repaired ? ' (rebuilt from the recorder\'s events: its own list had lost them)' : ''}`);
  for (const c of f.contexts) {
    const state = c.lostAtMs === null ? (c.lostNow ? 'LOST (found by asking)' : 'ok') : `LOST at ${sec(c.lostAtMs)}${c.silent ? ' with no event (found by asking)' : ''}${c.restoredAtMs !== null ? `, restored ${sec(c.restoredAtMs)}` : ''}${c.forced ? ', loseContext() by the page' : ''}${c.statusMessage ? `, browser said "${c.statusMessage}"` : ''}`;
    lines.push(`    #${c.id} ${c.role}${c.site ? ` (${c.site})` : ''}  ${c.api}  ${c.canvasW ?? '?'}x${c.canvasH ?? '?'}  made ${sec(c.madeAtMs)}  ${state}`);
  }
  const cv = f.canvases;
  lines.push(`  canvases  ${cv.created} given a context, ${cv.alive} still alive, ${cv.collected} collected, ${cv.inDom} in the page now`);
  for (const r of cv.roles.slice(0, 12)) lines.push(`    ${r.role.padEnd(18)} ${String(r.created).padStart(3)} made, ${r.alive} alive (${r.gl} WebGL, ${r.twoD} 2D), ${r.megapixels} MP`);
  if (f.probes.length > 0) {
    lines.push('  probes    a 1x1 throwaway WebGL context asked for right after the loss');
    for (const p of f.probes) lines.push(`    ${p.afterLossMs === null ? 'before any loss' : `+${(p.afterLossMs / 1000).toFixed(2)} s`}  ${p.outcome}${p.note ? ` (${p.note})` : ''}`);
  }
  const t = f.totals;
  lines.push(`  totals    ${t.uploads} texture/renderbuffer allocations (${t.uploadMb} MB), ${t.shaderLinks} program links, ${t.frames} frames, ${t.events} events since the page started (${sec(f.atMs)} ago, started ${f.startedAt})`);
  if (f.atFirstLoss !== null) {
    lines.push('');
    lines.push(...formatWindow(f.atFirstLoss, f.atFirstLoss.atMs, `  BEFORE THE FIRST LOSS (frames: the last 15 s; events: the last 60 s; times counted back from the loss at ${sec(f.atFirstLoss.atMs)})`, 30));
    lines.push('');
    lines.push(...formatWindow(f.now, f.atFirstLoss.atMs, `  SINCE (recorder state when the report was made, ${sec(f.now.atMs - f.atFirstLoss.atMs)} after the loss)`, 20));
  } else {
    lines.push('');
    lines.push(...formatWindow(f.now, f.now.atMs, '  LAST SECONDS (times counted back from the report)', 30));
  }
  return lines;
}

export function formatPrevious(p: PreviousSession): string[] {
  const why = p.ended === 'no-clean-close' ? 'ended without a clean close (a tab crash, a killed browser, or a power loss: the page never said goodbye)' : 'lost its WebGL context and closed before its own report went out';
  return [
    `  PREVIOUS PAGE  ${why}`,
    `            started ${p.startedAt}, last saved ${p.lastSavedAt}`,
    ...formatFlight(p.flight).map((l) => (l === '' ? l : `  ${l}`)),
  ];
}
