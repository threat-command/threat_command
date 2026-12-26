// `npm run map -- candidates [--slate content/maps/core/slate.json] [--out .scratch/maps/candidates] [--slot ID[,ID]] [--count 20] [--offset 0] [--jobs N]`
// (docs/plans/maps-2050.md 6.1 steps 2 and 3, task M3a). For every slot of the slate: `count` seeds (seed = the slot's seedBase + offset + 1 ...), each generated under the slot's
// settings, analysed against the 2050 ruleset, drawn as a preview and written as a source folder with its report. The candidates of a slot are ranked by the analyser's findings and
// how evenly the bases are served, with a variety pull so the top of the list does not show one layout twenty times; then the contact sheet (tools/maps/contact-sheet.ts) is written.
// Nothing here changes the generator: it runs whatever generator version is current, and records which in results.json, so the command can be run again after a new version.

import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import type { MapGenSettingsV0, MapPaletteV0 } from '@threat-command/packs';
import { GENERATOR_ID, GENERATOR_VERSION, analyze, compile, encodeFolder, laneGradeBarOf, generateChecked, layoutSignature, renderPreview, symmetryOf, varietyOf } from '../src';
import type { LayoutSignature, MapAnalysis } from '../src';
import { loadBiome, loadPalette } from './fixtureHost';
import { u2050Host } from './u2050Host';

const deflate = (b: Uint8Array): Uint8Array => new Uint8Array(deflateSync(b, { level: 9 }));
export const DEFAULT_SLATE = 'content/maps/core/slate.json';
export const DEFAULT_OUT = '.scratch/maps/candidates';

export interface SlateSlot {
  id: string;
  players: number;
  size: 'S' | 'M' | 'L' | 'XL';
  /** What the slot shows, in words for the contact sheet. */
  feature: string;
  seedBase: number;
  /** Generator settings without schema, generator and seed. */
  settings: Partial<MapGenSettingsV0>;
}

export interface Slate { schema: 'gen.map-slate/0'; note?: string; palette: string; biome: string; perSlot: number; slots: SlateSlot[] }

export function parseSlate(text: string): Slate {
  const s = JSON.parse(text) as Slate;
  if (s.schema !== 'gen.map-slate/0') throw new Error(`not a slate (schema ${String(s.schema)})`);
  const ids = new Set<string>();
  for (const slot of s.slots) {
    if (ids.has(slot.id)) throw new Error(`slate: slot "${slot.id}" appears twice`);
    ids.add(slot.id);
    if (!/^[0-9A-Za-z]+$/.test(slot.id)) throw new Error(`slate: slot id "${slot.id}" must be letters and digits (it is the start of each candidate's label)`);
    if (slot.settings.players !== undefined && slot.settings.players !== slot.players) throw new Error(`slate: slot ${slot.id} says ${slot.players} players but its settings say ${slot.settings.players}`);
  }
  return s;
}

/** "2pSa-07": the slot id, then the candidate's number (at least two digits). The label is what solar.io replies with. */
export const candidateLabel = (slotId: string, n: number): string => `${slotId}-${String(n).padStart(2, '0')}`;

/** Candidate number `n` (1-based) of a slot: its seed is `seedBase + n`, so more candidates later (`--offset 20`) never repeat one. */
export function candidateSettings(slate: Slate, slot: SlateSlot, n: number): MapGenSettingsV0 {
  return { schema: 'gen.mapgen-settings/0', generator: GENERATOR_ID, ...slot.settings, players: slot.players, size: slot.size, biome: slate.biome, seed: slot.seedBase + n } as MapGenSettingsV0;
}

export interface Finding { code: string; message: string }
export interface Range { min: number; max: number }

export interface CandidateSummary {
  label: string;
  slot: string;
  n: number;
  seed: number;
  logicHash: string;
  generatorVersion: string;
  /** The generator found an attempt with no hard finding. */
  passed: boolean;
  attempt: number;
  attempts: number;
  errors: Finding[];
  warnings: Finding[];
  layout: string;
  symmetry: string;
  /** What the generator made of the terrain features (a river's width, crossings, ...). */
  features: string[];
  signature: LayoutSignature;
  /** How fairly the bases are served, as ranges over the starts. */
  fairness: { enemyDistance: Range; supplyNear: Range; contested: Range; baseArea: Range };
  penalty: number;
  ms: number;
}

const range = (xs: readonly number[]): Range => ({ min: xs.length === 0 ? 0 : Math.min(...xs), max: xs.length === 0 ? 0 : Math.max(...xs) });
/** (max - min) / max: 0 when every start gets the same, 1 when one gets nothing. */
export const spreadOf = (r: Range): number => (r.max <= 0 ? 0 : (r.max - r.min) / r.max);

/**
 * The analyser score of a candidate, lower is better: a hard error or a failed generation weighs 100 each, a warning 3, and the spreads of what each start gets (distance to the
 * nearest enemy, supply sites in reach, contested sites, base area; each 0..1) add up to at most 10 each.
 */
export function penaltyOf(c: Pick<CandidateSummary, 'passed' | 'errors' | 'warnings' | 'fairness'>): number {
  const f = c.fairness;
  return (c.passed ? 0 : 100) + 100 * c.errors.length + 3 * c.warnings.length + 10 * (spreadOf(f.enemyDistance) + spreadOf(f.supplyNear) + spreadOf(f.contested) + spreadOf(f.baseArea));
}

export function fairnessOf(r: MapAnalysis): CandidateSummary['fairness'] {
  return {
    enemyDistance: range(r.perStart.map((s) => s.enemyDistance[0] ?? 0)),
    supplyNear: range(r.perStart.map((s) => s.supplyNear)),
    contested: range(r.perStart.map((s) => s.contested)),
    baseArea: range(r.perStart.map((s) => s.baseArea)),
  };
}

export interface Ranked extends CandidateSummary {
  /** 1 = the first to look at. */
  rank: number;
  /** 0..1, from the penalty (1 = nothing found and every start served alike). */
  quality: number;
  /** How different this layout is from the candidates ranked above it, 0..1 (1 for the first). */
  distinct: number;
}

const QUALITY_WEIGHT = 0.6;
const DISTINCT_FULL = 0.8;
/** Two layouts this far apart in `varietyOf` count as fully different. */
const dist = (a: LayoutSignature, b: LayoutSignature): number => varietyOf([a, b]);

/**
 * Orders the candidates of one slot: the best by analyser score first, then each next one is the best trade of quality against looking different from the ones already ranked
 * (a layout that repeats a higher one loses up to 40% of its pull), so the top of the list shows the range of shapes the slot can make.
 */
export function rankSlot(cands: readonly CandidateSummary[]): Ranked[] {
  const rest = cands.map((c) => ({ c, quality: 1 / (1 + c.penalty / 10) }));
  rest.sort((a, b) => a.c.penalty - b.c.penalty || a.c.n - b.c.n);
  const out: Ranked[] = [];
  while (rest.length > 0) {
    let best = 0;
    let bestScore = -1;
    let bestDistinct = 1;
    for (let i = 0; i < rest.length; i++) {
      const r = rest[i] as (typeof rest)[number];
      const distinct = out.length === 0 ? 1 : Math.min(1, Math.min(...out.map((o) => dist(o.signature, r.c.signature))) / DISTINCT_FULL);
      const score = QUALITY_WEIGHT * r.quality + (1 - QUALITY_WEIGHT) * distinct;
      if (score > bestScore + 1e-9) { best = i; bestScore = score; bestDistinct = distinct; }
    }
    const [pick] = rest.splice(best, 1) as [(typeof rest)[number]];
    out.push({ ...pick.c, rank: out.length + 1, quality: pick.quality, distinct: bestDistinct });
  }
  return out;
}

export interface CandidatesResult {
  schema: 'gen.map-candidates/0';
  generator: { id: string; version: string };
  palette: string;
  biome: string;
  slate: string;
  slots: { slot: SlateSlot; candidates: Ranked[] }[];
}

const pathOf = (out: string, slot: string, label: string): string => join(out, slot, label);

/** One candidate: generate, analyse with the 2050 ruleset, write the source folder, preview.png and report.json under `<out>/<slot>/<label>/`. */
export async function buildCandidate(slate: Slate, slot: SlateSlot, n: number, out: string): Promise<CandidateSummary> {
  const t0 = Date.now();
  const palette: MapPaletteV0 = loadPalette(slate.palette);
  const biome = loadBiome(slate.biome);
  const settings = candidateSettings(slate, slot, n);
  const label = candidateLabel(slot.id, n);
  const g = generateChecked({ settings, palette, biome, id: `gen.core-${label.toLowerCase()}`, title: label, author: 'generator' });
  const c = await compile(g.folder, { palette });
  const r = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads }, { palette, symmetry: symmetryOf(g.folder.doc), host: u2050Host(), ...(laneGradeBarOf(g.folder.doc, biome) === undefined ? {} : { laneGradeMax: laneGradeBarOf(g.folder.doc, biome) as number }) });
  if (g.report !== null) r.generator = g.report.generator;
  const lin = g.folder.doc.meta.lineage.generator;
  const base = {
    label, slot: slot.id, n, seed: settings.seed, logicHash: c.logicHash, generatorVersion: lin?.version ?? GENERATOR_VERSION,
    passed: g.passed && r.errors.length === 0, attempt: g.attempt + 1, attempts: g.attempts,
    errors: r.errors.map((e) => ({ code: e.code, message: e.message })), warnings: r.warnings.map((e) => ({ code: e.code, message: e.message })),
    layout: (lin?.settings as { layout?: string } | undefined)?.layout ?? 'star', symmetry: (lin?.settings as { symmetry?: string } | undefined)?.symmetry ?? 'auto',
    features: g.features, signature: layoutSignature(g.folder.doc, g.folder.passability), fairness: fairnessOf(r),
  };
  const summary: CandidateSummary = { ...base, penalty: 0, ms: Date.now() - t0 };
  summary.penalty = penaltyOf(summary);
  const dir = pathOf(out, slot.id, label);
  mkdirSync(dir, { recursive: true });
  for (const [rel, bytes] of Object.entries(encodeFolder(g.folder, { deflate }))) writeFileSync(join(dir, rel), bytes);
  writeFileSync(join(dir, 'preview.png'), renderPreview(g.folder, { size: 640, palette, deflate }));
  writeFileSync(join(dir, 'report.json'), `${JSON.stringify({ ...r, startDistances: undefined, walledCells: undefined, skipped: undefined, settings, summary }, null, 2)}\n`);
  return summary;
}

const arg = (argv: string[], k: string): string | undefined => { const i = argv.indexOf(`--${k}`); return i < 0 ? undefined : argv[i + 1]; };

/** The child process of a sweep: `candidates-chunk --slate F --out D --job slot:n,slot:n`, a JSON line per candidate on stdout. */
export async function runChunk(argv: string[]): Promise<void> {
  const slate = parseSlate(readFileSync(resolve(arg(argv, 'slate') ?? DEFAULT_SLATE), 'utf8'));
  const out = resolve(arg(argv, 'out') ?? DEFAULT_OUT);
  for (const job of (arg(argv, 'job') ?? '').split(',').filter((j) => j !== '')) {
    const [slotId, n] = job.split(':');
    const slot = slate.slots.find((s) => s.id === slotId);
    if (slot === undefined) throw new Error(`no slot ${String(slotId)}`);
    process.stdout.write(`${JSON.stringify(await buildCandidate(slate, slot, Number(n), out))}\n`);
  }
}

/** `candidates`: returns the exit code (0 written; 1 when a candidate threw). */
export async function runCandidates(argv: string[], selfPath: string): Promise<number> {
  const slatePath = resolve(arg(argv, 'slate') ?? DEFAULT_SLATE);
  const slate = parseSlate(readFileSync(slatePath, 'utf8'));
  const out = resolve(arg(argv, 'out') ?? DEFAULT_OUT);
  const count = Number(arg(argv, 'count') ?? slate.perSlot);
  const offset = Number(arg(argv, 'offset') ?? 0);
  if (!(count >= 1) || !(offset >= 0)) throw new Error('--count must be at least 1 and --offset 0 or more');
  const only = arg(argv, 'slot')?.split(',');
  const slots = slate.slots.filter((s) => only === undefined || only.includes(s.id));
  if (slots.length === 0) throw new Error(`no slot matches ${String(only)} (the slate has ${slate.slots.map((s) => s.id).join(', ')})`);
  const jobsAll: { slot: string; n: number }[] = [];
  for (let k = 1; k <= count; k++) for (const s of slots) jobsAll.push({ slot: s.id, n: offset + k });
  const workers = Math.max(1, Math.min(jobsAll.length, Number(arg(argv, 'jobs') ?? Math.max(1, Math.min(10, cpus().length - 2)))));
  const lists: string[][] = Array.from({ length: workers }, () => []);
  jobsAll.forEach((j, i) => (lists[i % workers] as string[]).push(`${j.slot}:${j.n}`));
  const t0 = Date.now();
  const got: CandidateSummary[] = [];
  const failed: string[] = [];
  await Promise.all(lists.map((list, w) => new Promise<void>((done) => {
    const child = spawn(process.execPath, ['--import', 'tsx', selfPath, 'candidates-chunk', '--slate', slatePath, '--out', out, '--job', list.join(',')], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = '';
    child.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        if (line.trim() === '') continue;
        got.push(JSON.parse(line) as CandidateSummary);
        if (got.length % 10 === 0 || got.length === jobsAll.length) console.log(`  ${got.length}/${jobsAll.length} candidates (${Math.round((Date.now() - t0) / 1000)} s)`);
      }
    });
    child.on('exit', (code) => { if (code !== 0) failed.push(`worker ${w} exited with ${String(code)}`); done(); });
  })));
  // the summaries of earlier sweeps come back from results.json when it is there
  let previous: CandidatesResult | null = null;
  try { previous = JSON.parse(readFileSync(join(out, 'results.json'), 'utf8')) as CandidatesResult; } catch { /* a first run */ }
  const result: CandidatesResult = {
    schema: 'gen.map-candidates/0', generator: { id: GENERATOR_ID, version: GENERATOR_VERSION }, palette: slate.palette, biome: slate.biome, slate: slatePath, slots: [],
  };
  for (const slot of slate.slots) {
    const fresh = got.filter((g) => g.slot === slot.id);
    // slots this run did not sweep, and (with --offset) the earlier numbers of a slot it did, stay in the sheet; candidates of another generator version do not
    const swept = slots.some((s) => s.id === slot.id);
    const kept = (previous?.slots.find((p) => p.slot.id === slot.id)?.candidates ?? []).filter((p) => (!swept || (offset > 0 && !fresh.some((f) => f.n === p.n))) && p.generatorVersion === GENERATOR_VERSION);
    const all = [...kept, ...fresh];
    if (all.length > 0) result.slots.push({ slot, candidates: rankSlot(all) });
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'results.json'), `${JSON.stringify(result, null, 2)}\n`);
  const { writeContactSheet } = await import('../../../tools/maps/contact-sheet');
  const pages = writeContactSheet(result, out);
  for (const s of result.slots) {
    const top = s.candidates[0] as Ranked;
    const clean = s.candidates.filter((c) => c.passed && c.warnings.length === 0).length;
    console.log(`${s.slot.id.padEnd(6)} ${String(s.candidates.length).padStart(2)} candidates, ${clean} with no warnings; first to look at: ${top.label} (${top.warnings.length} warnings, ${top.layout})`);
  }
  console.log(`wrote ${got.length} candidates (previews, source folders, reports) and the contact sheet in ${((Date.now() - t0) / 1000).toFixed(0)} s\n  sheet: ${pages.index}`);
  if (failed.length > 0) { for (const f of failed) console.error(`  ${f}`); return 1; }
  return 0;
}
