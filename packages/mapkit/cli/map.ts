// `npm run map -- <command>` (docs/plans/maps-2050.md MK-1): the map tools from the command line. Exit codes: 0 ok, 1 the map has errors (or a check failed), 2 usage or I/O.
//
//   generate --seed N [--players 2..8] [--size S|M|L|XL] [--symmetry auto|rotate|mirror-x|mirror-y|mirror-diag|mirror-xy|none] [--wild] [--teams "1,3;2,4"]
//            [--relief 0..100] [--plateaus 0..3] [--cliffs 0..100] [--water none|lakes|river|coast] [--water-amount N] [--roads none|some|many] [--resources low|standard|high]
//            [--expansions 0..4] [--tech none|some|many] [--density N] [--lanes 2|3] [--base-exits 1..3] [--layout auto|star|ring|fronts|valley|corridors|scatter] [--season summer|autumn|winter] [--settings FILE] [--biome ID] [--palette fixture]
//            [--generator-version 1.4.0] [--id ID] [--title T] [--author A] [--out DIR] [--report]                         write a source folder (default: print its logicHash); exit 1 if no attempt passed
//   variety  [--count 50] [--sizes M,L,XL] [--players 2,4,6] [--versions 1.2.0,1.3.0]            how alike the generated maps look: the share that are the 1.2.0 star, and how far apart they are
//   lookbook [--out docs/qa/lookbook] [--versions 1.7.0,1.8.0] [--recipe id[,id]]     the fixed seed set of the maps plan, each version drawn and measured, with an HTML page (docs/qa/lookbook.md)
//   fuzz     [--count 500] [--seed 7] [--jobs N] [--from 0] [--csv FILE] [--no-routes] [--palette fixture]  sweep the settings space; exit 1 below 95% passes, or (route objectives, on unless --no-routes) below the route bar (docs/components/map-generator.md)
//   candidates [--slate content/maps/core/slate.json] [--out .scratch/maps/candidates] [--slot 2pSa,4pMb] [--count 20] [--offset 0] [--jobs N]   core-map candidates per slate slot, ranked, with previews and an HTML contact sheet
//   compile  <source dir> [--palette fixture] [--out DIR]                                     compile, analyse, write the pack (maps.json, maps/<slug>/*, roads.json) and report.json
//   validate <source dir> [--palette fixture]                                                the document, its schema shape and rasters, then the analyser's report
//   hash     <source dir> [--palette fixture]                                                print logicHash, lookHash and sourceHash
//   diff     <dir a> <dir b> [--out IMAGE.png]                                                lines of map.json and changed samples of each raster; exit 1 when they differ
//   export   <source dir> --out FILE.tcmap [--palette fixture]                                pack a source folder into a share file
//   import   <FILE.tcmap> --out DIR [--palette fixture]                                       validate a share file (untrusted input) and write its source folder
//   apply    <source dir> <edits.json> [--out DIR]                                            editor commands, headless
//
// The analyser runs against the palette's game: `--palette fixture` is the sim's own skirmish fixture (packages/sim/tests/fixtures).

import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { validateMapGenSettings, validateMapSrc, validateMapSrcShape } from '@threat-command/packs';
import type { MapGenSettingsV0, MapIndexV1, MapPaletteV0 } from '@threat-command/packs';
import { FUZZ_BAR, GENERATOR_ID, ROUTE_BAR, objectivesLines, analyze, compile, decodeFolder, laneGradeBarOf, diffFolders, diffImagePng, encodeFolder, fuzz, fuzzCase, fuzzSettings, generateChecked, layoutSignature, packTcmap, slugOf, starLike, summarize, symmetryOf, unpackTcmap, varietyOf } from '../src';
import type { CompiledMap, FuzzOutcome, LayoutSignature, MapAnalysis } from '../src';
import { fixtureContent, fixtureHost, loadBiome, loadPalette } from './fixtureHost';
import { u2050Host } from './u2050Host';

const deflate = (b: Uint8Array): Uint8Array => new Uint8Array(deflateSync(b, { level: 9 }));

interface Args { cmd: string; pos: string[]; opt: Map<string, string> }

const FLAGS = new Set(['wild', 'report', 'routes', 'no-routes']);

function parse(argv: string[]): Args {
  const [cmd = '', ...rest] = argv;
  const pos: string[] = [];
  const opt = new Map<string, string>();
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] as string;
    if (a.startsWith('--')) opt.set(a.slice(2), FLAGS.has(a.slice(2)) ? '1' : (rest[++i] ?? ''));
    else pos.push(a);
  }
  return { cmd, pos, opt };
}

function die(msg: string, code = 2): never {
  console.error(`map: ${msg}`);
  process.exit(code);
}

function readFolderFiles(dir: string): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) out[f] = new Uint8Array(readFileSync(join(dir, f)));
  return out;
}

function writeFiles(root: string, files: Record<string, Uint8Array>): void {
  for (const [rel, bytes] of Object.entries(files)) {
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, bytes);
  }
}

function palette(a: Args): MapPaletteV0 {
  const id = a.opt.get('palette') ?? 'fixture';
  try { return loadPalette(id); } catch { return die(`no palette "${id}" (content/maps/palettes/${id}.json)`); }
}

function host(p: MapPaletteV0): ReturnType<typeof fixtureHost> | undefined {
  return p.id === 'fixture' ? fixtureHost() : p.id === 'u2050' ? u2050Host() : undefined;
}

function print(c: CompiledMap, r: MapAnalysis): void {
  console.log(`map ${c.id}\n  logicHash ${c.logicHash}\n  lookHash  ${c.lookHash}\n  sourceHash ${c.sourceHash}`);
  console.log(`  ai paths ${c.ai.paths.map((p) => `${p.name}(${p.points.length})`).join(' ')}; areas ${c.ai.areas.map((x) => x.name).join(' ')}`);
  if (c.paint.approximated > 0 || c.paint.dropped > 0) console.log(`  paint: ${c.paint.approximated} cells approximated, ${c.paint.dropped} dropped a layer`);
  for (const issue of c.ai.issues) console.log(`  ai issue: ${issue}`);
  for (const e of r.errors) console.log(`  ERROR   ${e.code}: ${e.message}${e.pos === null ? '' : ` @ ${e.pos[0]},${e.pos[1]}`}`);
  for (const w of r.warnings) console.log(`  warning ${w.code}: ${w.message}${w.pos === null ? '' : ` @ ${w.pos[0]},${w.pos[1]}`}`);
  if (r.symmetryResidual !== null) console.log(`  symmetry residual ${(r.symmetryResidual * 100).toFixed(3)}%`);
  if (r.skipped.length > 0) console.log(`  skipped checks: ${r.skipped.join(', ')}`);
  if (r.objectives !== undefined) for (const line of objectivesLines(r.objectives)) console.log(line);
  console.log(`  ${r.errors.length} errors, ${r.warnings.length} warnings (${Math.round(r.timings.total ?? 0)} ms)`);
}

const num = (a: Args, k: string): number | undefined => (a.opt.has(k) ? Number(a.opt.get(k)) : undefined);
const str = <T extends string>(a: Args, k: string): T | undefined => (a.opt.has(k) ? (a.opt.get(k) as T) : undefined);

/** The settings the command line names (a `--settings FILE` first, then the flags over it). */
function settingsOf(a: Args, pal: MapPaletteV0): MapGenSettingsV0 {
  let base: Record<string, unknown> = { schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: Number(a.opt.get('seed')) };
  if (a.opt.has('settings')) base = { ...base, ...(JSON.parse(readFileSync(resolve(a.opt.get('settings') as string), 'utf8')) as Record<string, unknown>) };
  const set = (k: string, v: unknown): void => { if (v !== undefined) base[k] = v; };
  if (a.opt.has('seed')) base.seed = Number(a.opt.get('seed'));
  set('players', num(a, 'players')); set('size', str(a, 'size')); set('symmetry', a.opt.has('wild') ? 'none' : str(a, 'symmetry'));
  set('relief', num(a, 'relief')); set('plateaus', num(a, 'plateaus')); set('cliffs', num(a, 'cliffs'));
  set('water', str(a, 'water')); set('waterAmount', num(a, 'water-amount')); set('roads', str(a, 'roads')); set('resources', str(a, 'resources'));
  set('expansions', num(a, 'expansions')); set('tech', str(a, 'tech')); set('density', num(a, 'density')); set('lanes', num(a, 'lanes')); set('baseExits', num(a, 'base-exits')); set('layout', str(a, 'layout'));
  set('season', str(a, 'season'));
  if (a.opt.has('teams')) set('teams', (a.opt.get('teams') as string).split(';').map((t) => t.split(',').map(Number)));
  set('biome', str(a, 'biome') ?? (base.biome === undefined ? pal.biomes[0] : undefined));
  const v = validateMapGenSettings(base);
  if (!v.ok) die(`the settings are not valid: ${v.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  return base as unknown as MapGenSettingsV0;
}

const biomeFileOf = (biomeId: string): string => biomeId;

/** One chunk of a fuzz sweep in a child process: a JSON line per outcome on stdout. */
async function fuzzChunk(a: Args): Promise<void> {
  const pal = palette(a);
  const biome = loadBiome(biomeFileOf(pal.biomes[0] ?? ''));
  const from = Number(a.opt.get('from') ?? 0);
  const count = Number(a.opt.get('count') ?? 1);
  const base = Number(a.opt.get('seed') ?? 7);
  const h = host(pal);
  for (let i = from; i < from + count; i++) {
    const s = fuzzSettings(i, base);
    const o = await fuzzCase({ index: i, seed: s.seed, settings: s }, pal, biome, h);
    process.stdout.write(`${JSON.stringify(o)}\n`);
  }
}

async function runFuzz(a: Args): Promise<void> {
  const pal = palette(a);
  const count = Number(a.opt.get('count') ?? 500);
  const base = Number(a.opt.get('seed') ?? 7);
  const first = Number(a.opt.get('from') ?? 0);
  /** The route bar is on unless `--no-routes` (D3 of docs/plans/gen-routes-1.12.md); `--routes` is the default and still accepted. */
  const routes = !a.opt.has('no-routes');
  const jobs = Math.max(1, Math.min(count, Number(a.opt.get('jobs') ?? Math.max(1, Math.min(10, cpus().length - 2)))));
  const outcomes: FuzzOutcome[] = [];
  const t0 = Date.now();
  const show = (o: FuzzOutcome): void => {
    outcomes.push(o);
    if (!o.ok) console.log(`FAIL #${o.index} seed ${o.seed} ${o.threw !== undefined ? `threw: ${o.threw}` : o.errors.slice(0, 2).join(' | ')}\n     settings ${JSON.stringify(o.settings)}`);
    if (outcomes.length % 25 === 0) console.log(`  ${outcomes.length}/${count} done, ${outcomes.filter((x) => x.ok).length} passed (${Math.round((Date.now() - t0) / 1000)} s)`);
  };
  if (jobs === 1) {
    await fuzz(count, base, pal, loadBiome(biomeFileOf(pal.biomes[0] ?? '')), host(pal), first, show);
  } else {
    const me = fileURLToPath(import.meta.url);
    const per = Math.ceil(count / jobs);
    await Promise.all(Array.from({ length: jobs }, (_, j) => new Promise<void>((done, fail) => {
      const from = first + j * per;
      const n = Math.min(per, first + count - from);
      if (n <= 0) { done(); return; }
      const child = spawn(process.execPath, ['--import', 'tsx', me, 'fuzz-chunk', '--from', String(from), '--count', String(n), '--seed', String(base), '--palette', pal.id], { stdio: ['ignore', 'pipe', 'inherit'] });
      let buf = '';
      child.stdout.on('data', (d: Buffer) => {
        buf += d.toString();
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (line.trim() !== '') show(JSON.parse(line) as FuzzOutcome); }
      });
      child.on('exit', (code) => (code === 0 ? done() : fail(new Error(`fuzz worker ${j} exited with ${code}`))));
    })));
  }
  outcomes.sort((x, y) => x.index - y.index);
  const sum = summarize(outcomes, Date.now() - t0);
  console.log(`\nfuzz: ${sum.passed}/${sum.count} maps passed (${(sum.rate * 100).toFixed(1)}%), ${sum.firstAttempt} on the first attempt, ${sum.failed.length} failed; ${(sum.ms / 1000).toFixed(0)} s with ${jobs} job(s)`);
  console.log(`  by players: ${Object.entries(sum.byPlayers).sort().map(([k, v]) => `${k}p ${v.passed}/${v.count}`).join('  ')}`);
  console.log(`  by symmetry: ${Object.entries(sum.bySymmetry).sort().map(([k, v]) => `${k} ${v.passed}/${v.count}`).join('  ')}`);
  console.log(`  by layout: ${Object.entries(sum.byLayout).sort().map(([k, v]) => `${k} ${v.passed}/${v.count}`).join('  ')}`);
  console.log(`  route objectives: ${sum.routeCovered}/${sum.count} maps pass an armed structure on every neighbouring route${routes ? ` (${(sum.routeRate * 100).toFixed(1)}%, the route bar is ${ROUTE_BAR * 100}%)` : ' (reported only; --no-routes)'}; by players: ${Object.entries(sum.routeByPlayers).sort().map(([k, v]) => `${k}p ${v.covered}/${v.count}`).join('  ')}`);
  console.log(`  worst symmetry residual ${(sum.maxResidual * 100).toFixed(2)}%`);
  const csv = a.opt.get('csv');
  if (csv !== undefined) {
    const rows = ['index,seed,ok,attempt,attempts,warnings,residual,ms,error,settings', ...outcomes.filter((o) => !o.ok).map((o) => [o.index, o.seed, o.ok, o.attempt, o.attempts, o.warnings, o.residual ?? '', o.ms, JSON.stringify(o.threw ?? o.errors[0] ?? ''), JSON.stringify(JSON.stringify(o.settings))].join(','))];
    mkdirSync(dirname(resolve(csv)), { recursive: true });
    writeFileSync(resolve(csv), `${rows.join('\n')}\n`);
    console.log(`  wrote ${sum.failed.length} failures to ${csv}`);
  }
  if (sum.rate < FUZZ_BAR) die(`the fuzz gate needs ${FUZZ_BAR * 100}% and got ${(sum.rate * 100).toFixed(1)}%`, 1);
  if (routes && sum.routeRate + 1e-9 < ROUTE_BAR) die(`the route bar needs ${ROUTE_BAR * 100}% of maps with an armed structure on every neighbouring route and got ${(sum.routeRate * 100).toFixed(1)}%`, 1);
  console.log(`  fuzz gate: PASS (${FUZZ_BAR * 100}% bar${routes ? `, ${ROUTE_BAR * 100}% route bar` : ''})`);
}

/**
 * `variety [--count 50] [--sizes M,L] [--players 2,4] [--versions 1.2.0,1.3.0] [--palette u2050]`: how alike the maps of a version look (src/generate/variety.ts). For every size and player
 * count, `count` seeds are generated (one attempt each: the layout does not depend on the retries) and the table says how many are the 1.2.0 picture (bases on a ring, one hub) and how
 * far apart the maps are in the features that make a layout read as one picture.
 */
async function runVariety(a: Args): Promise<void> {
  const pal = palette(a);
  const count = Number(a.opt.get('count') ?? 50);
  const sizes = (a.opt.get('sizes') ?? 'M,L,XL').split(',') as ('S' | 'M' | 'L' | 'XL')[];
  const players = (a.opt.get('players') ?? '2,4,6').split(',').map(Number);
  const versions = (a.opt.get('versions') ?? '1.2.0,1.3.0').split(',');
  const biome = loadBiome(biomeFileOf(pal.biomes[0] ?? ''));
  console.log('version  size  players  star-like  variety  layouts');
  for (const size of sizes) for (const n of players) for (const version of versions) {
    const sigs: LayoutSignature[] = [];
    const layouts: Record<string, number> = {};
    for (let seed = 1; seed <= count; seed++) {
      try {
        const f = generateChecked({ settings: { schema: 'gen.mapgen-settings/0', generator: GENERATOR_ID, seed, players: n, size, biome: biome.id }, palette: pal, biome, version, maxAttempts: 1 }).folder;
        sigs.push(layoutSignature(f.doc, f.passability));
        const l = (f.doc.meta.lineage.generator?.settings as { layout?: string } | undefined)?.layout ?? 'star';
        layouts[l] = (layouts[l] ?? 0) + 1;
      } catch { /* a count the size cannot hold under the layout the seed drew */ }
    }
    if (sigs.length === 0) continue;
    const star = sigs.filter(starLike).length;
    console.log(`${version.padEnd(8)} ${size.padEnd(5)} ${String(n).padEnd(8)} ${`${star}/${sigs.length}`.padEnd(10)} ${varietyOf(sigs).toFixed(3).padEnd(8)} ${Object.entries(layouts).sort().map(([k, v]) => `${k} ${v}`).join(' ')}`);
  }
}

async function main(): Promise<void> {
  const a = parse(process.argv.slice(2));
  switch (a.cmd) {
    case 'generate': {
      const pal = palette(a);
      if (!a.opt.has('seed') && !a.opt.has('settings')) die('generate needs --seed N (or --settings FILE)');
      const settings = settingsOf(a, pal);
      const r = generateChecked({
        settings, palette: pal, biome: loadBiome(biomeFileOf(settings.biome ?? pal.biomes[0] ?? '')),
        ...(a.opt.has('generator-version') ? { version: a.opt.get('generator-version') as string } : {}),
        ...(a.opt.has('id') ? { id: a.opt.get('id') as string } : {}), ...(a.opt.has('title') ? { title: a.opt.get('title') as string } : {}), ...(a.opt.has('author') ? { author: a.opt.get('author') as string } : {}),
      });
      const folder = r.folder;
      console.log(`generated ${folder.doc.meta.id} (${folder.doc.grid.samplesX} x ${folder.doc.grid.samplesY} samples): attempt ${r.attempt + 1} of ${r.attempts}${r.passed ? ' passed' : ' DID NOT PASS (best attempt shown)'}${r.features.length > 0 ? `; ${r.features.join(', ')}` : ''}`);
      if (a.opt.has('report') && r.report !== null) {
        for (const e of r.report.errors) console.log(`  ERROR   ${e.code}: ${e.message}`);
        for (const w of r.report.warnings) console.log(`  warning ${w.code}: ${w.message}`);
        if (r.report.objectives !== undefined) for (const l of objectivesLines(r.report.objectives)) console.log(l);
      }
      const out = a.opt.get('out');
      if (out === undefined) console.log('pass --out DIR to write it');
      else {
        writeFiles(resolve(out), encodeFolder(folder, { deflate }));
        // 1.5.0: the land-use plan beside the source (not part of the map: the road tools measure each place with it)
        if (r.landuse !== undefined) writeFileSync(join(resolve(out), 'landuse.json'), JSON.stringify({ reps: r.landuse.plan.reps, images: r.landuse.plan.images, area: r.landuse.plan.area, stats: r.landuse.stats }));
        console.log(`wrote ${out}`);
      }
      process.exit(r.passed ? 0 : 1);
    }
    case 'candidates': process.exit(await (await import('./candidates')).runCandidates(process.argv.slice(3), fileURLToPath(import.meta.url)));
    case 'candidates-chunk': await (await import('./candidates')).runChunk(process.argv.slice(3)); return;
    case 'variety': await runVariety(a); return;
    case 'lookbook': process.exit(await (await import('./lookbook')).runLookbook(process.argv.slice(3)));
    case 'fuzz': await runFuzz(a); return;
    case 'fuzz-chunk': await fuzzChunk(a); return;
    case 'compile':
    case 'validate':
    case 'hash': {
      const dir = a.pos[0];
      if (dir === undefined) die(`${a.cmd} needs a source folder`);
      const pal = palette(a);
      const folder = await decodeFolder(readFolderFiles(resolve(dir)));
      const v = validateMapSrc(folder.doc);
      if (!v.ok) { for (const e of v.errors) console.error(`  ${e.path}: ${e.message}`); die('the source does not validate', 1); }
      if (a.cmd === 'validate') { const sh = validateMapSrcShape(folder.doc); if (!sh.ok) { for (const e of sh.errors.slice(0, 10)) console.error(`  ${e.path}: ${e.message}`); die('the source does not match its JSON Schema', 1); } }
      const c = await compile(folder, { palette: pal });
      if (a.cmd === 'hash') { console.log(`logicHash ${c.logicHash}\nlookHash ${c.lookHash}\nsourceHash ${c.sourceHash}`); return; }
      const laneBar = laneGradeBarOf(folder.doc, (() => { try { return loadBiome(folder.doc.meta.biome); } catch { return undefined; } })());
      const r = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads, waterLocked: c.waterLocked }, { palette: pal, symmetry: symmetryOf(folder.doc), ...(laneBar === undefined ? {} : { laneGradeMax: laneBar }), ...(host(pal) === undefined ? {} : { host: host(pal) as ReturnType<typeof fixtureHost> }) });
      print(c, r);
      if (a.cmd === 'compile') {
        const out = a.opt.get('out');
        if (out === undefined) die('compile needs --out DIR');
        const slug = slugOf(c.id);
        const index: MapIndexV1 = { schema: 'gen.maps/1', maps: [{
          id: c.id, label: c.map.label, path: `maps/${slug}/map.json`, official: false, skirmish: true, players: c.map.startPositions.length,
          size: [c.map.boundaries[0]![0] * 10, c.map.boundaries[0]![1] * 10], preview: `maps/${slug}/preview.png`, logicHash: c.logicHash, author: c.map.meta.author, sizeClass: c.map.meta.sizeClass, biome: c.map.meta.biome,
        }] };
        const files = { ...c.packFiles({ deflate }), 'maps.json': new TextEncoder().encode(`${JSON.stringify(index, null, 2)}\n`), 'report.json': new TextEncoder().encode(`${JSON.stringify({ ...r, startDistances: undefined, walledCells: undefined, skipped: undefined }, null, 2)}\n`) };
        writeFiles(resolve(out), files);
        console.log(`wrote pack ${out}`);
      }
      process.exit(r.errors.length > 0 ? 1 : 0);
    }
    case 'diff': {
      const [da, db] = a.pos;
      if (da === undefined || db === undefined) die('diff needs two source folders');
      const d = diffFolders(await decodeFolder(readFolderFiles(resolve(da))), await decodeFolder(readFolderFiles(resolve(db))));
      for (const l of d.removed) console.log(`- ${l.trim()}`);
      for (const l of d.added) console.log(`+ ${l.trim()}`);
      for (const r of d.rasters) console.log(`${r.name}: ${r.changed < 0 ? 'the grids differ' : `${r.changed} samples changed${r.bbox === null ? '' : ` in [${r.bbox.join(', ')}]`}`}`);
      const out = a.opt.get('out');
      if (out !== undefined) { const png = diffImagePng(d, deflate); if (png === null) die('the grids differ, so there is no image'); else { writeFileSync(resolve(out), png); console.log(`wrote ${out}`); } }
      process.exit(d.same ? 0 : 1);
    }
    case 'export': {
      const dir = a.pos[0];
      const out = a.opt.get('out');
      if (dir === undefined || out === undefined) die('export needs a source folder and --out FILE.tcmap');
      const pal = palette(a);
      const files = readFolderFiles(resolve(dir));
      const c = await compile(await decodeFolder(files), { palette: pal });
      const bytes = await packTcmap({ files, title: c.map.meta.title, logicHash: c.logicHash, sourceHash: c.sourceHash, palette: pal, deflate });
      writeFileSync(resolve(out), bytes);
      console.log(`wrote ${out} (${bytes.length} bytes)\nlogicHash ${c.logicHash}`);
      return;
    }
    case 'import': {
      const file = a.pos[0];
      const out = a.opt.get('out');
      if (file === undefined || out === undefined) die('import needs a .tcmap file and --out DIR');
      const pal = palette(a);
      const content = pal.id === 'fixture' ? fixtureContent() : null;
      const bytes = new Uint8Array(readFileSync(resolve(file)));
      let u;
      try {
        u = await unpackTcmap(bytes, { palettes: new Set([pal.id]), ...(content === null ? {} : { templates: { has: (id: string) => content.template(id) !== undefined } as unknown as ReadonlySet<string> }) });
      } catch (e) { die(`refused: ${e instanceof Error ? e.message : String(e)}`, 1); }
      const c = await compile(await decodeFolder(u.files), { palette: pal });
      writeFiles(resolve(out), u.files);
      console.log(`imported "${u.title}" (${u.manifest.id}) to ${out}\nlogicHash ${c.logicHash}${c.logicHash === u.manifest.logicHash ? ' (matches the manifest)' : ` (the manifest says ${u.manifest.logicHash}: another build of the compiler)`}`);
      return;
    }
    case 'apply': {
      // editor commands, headless (docs/plans/maps-2050.md 5.2): apply <source dir> <edits.json> [--out DIR]
      const [dir, edits] = a.pos;
      if (dir === undefined || edits === undefined) die('apply needs a source folder and an edits file');
      const { runApply } = await import('./mapApply');
      const r = await runApply(dir, edits, a.opt.get('out'), palette(a));
      console.log(`applied ${r.applied} commands -> ${r.out}\nlogicHash ${r.logicHash}\nsourceHash ${r.sourceHash}`);
      return;
    }
    default:
      die(`unknown command "${a.cmd}". Commands: generate, candidates, fuzz, compile, validate, hash, diff, export, import, apply`);
  }
}

main().catch((e: unknown) => die(e instanceof Error ? (e.stack ?? e.message) : String(e), 2));
