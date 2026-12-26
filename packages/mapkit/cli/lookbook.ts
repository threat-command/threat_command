// `npm run map -- lookbook [--out docs/qa/lookbook] [--versions 1.7.0,1.8.0] [--recipe id[,id]]` (docs/plans/maps-quality.md S1): the maps every slice of the maps plan is shown against.
// For each fixed recipe (`src/lookbook/seeds.ts`) and each generator version: the map is generated under the retry loop, drawn as a preview, and measured (`src/lookbook/measures.ts`,
// the plan's section 3); the result is `measures.json` and an HTML page that sets each version beside the others with the plan's targets. The in-game shots (four fixed camera spots per
// map) are taken separately by `scripts/qa/lookbook/shots.mjs` from the spots recorded here; the page shows the shots that exist.

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { GENERATOR_VERSION, analyze, compile, generateChecked, laneGradeBarOf, renderPreview, symmetryOf } from '../src';
import { measureMap, spotsOf } from '../src/lookbook/measures';
import type { MapMeasures } from '../src/lookbook/measures';
import { LOOKBOOK_RECIPES, LOOKBOOK_SPOTS } from '../src/lookbook/seeds';
import type { LookbookRecipe } from '../src/lookbook/seeds';
import { loadBiome, loadPalette } from './fixtureHost';

export const LOOKBOOK_OUT = 'docs/qa/lookbook';
const deflate = (b: Uint8Array): Uint8Array => new Uint8Array(deflateSync(b, { level: 9 }));

/** The plan's section 3 targets the lookbook reports against (a null bound is no bound). */
export const TARGETS = {
  treesPerKm2: { min: 55, max: 75, label: 'trees per km2 (1,000 x 1,000 units) of dry ground' },
  dirtShare: { max: 0.06, label: 'dirt share of the ground' },
  roadFarShare: { max: 0.1, label: 'road length more than 1,400 from every base and lane' },
  coverage: { min: 0.75, label: 'map within 1,000 of a base or lane' },
  backRoom: { min: 300, label: 'ground behind every base, past its pad' },
  smallProps: { min: 60, label: 'small props (fences, cars, wrecks, bushes)' },
} as const;

export interface LookbookEntry {
  version: string;
  passed: boolean; attempt: number; attempts: number;
  errors: number; warnings: number;
  logicHash: string;
  features: string[];
  measures: MapMeasures;
  preview: string;
  spots: ReturnType<typeof spotsOf>;
  ms: number;
}
export interface LookbookRow { recipe: LookbookRecipe; entries: LookbookEntry[] }

export async function buildLookbook(opts: { versions: string[]; recipes?: string[]; out: string; log?: (s: string) => void }): Promise<LookbookRow[]> {
  const palette = loadPalette('u2050');
  const biome = loadBiome('u2050.temperate');
  mkdirSync(join(opts.out, 'previews'), { recursive: true });
  const rows: LookbookRow[] = [];
  for (const recipe of LOOKBOOK_RECIPES) {
    if (opts.recipes !== undefined && !opts.recipes.includes(recipe.id)) continue;
    const entries: LookbookEntry[] = [];
    for (const version of opts.versions) {
      const t0 = Date.now();
      const settings = { schema: 'gen.mapgen-settings/0' as const, generator: 'gen.mapgen/1', seed: recipe.seed, biome: 'u2050.temperate', size: recipe.size, players: recipe.players, ...(recipe.extra ?? {}) };
      const res = generateChecked({ settings, palette, biome, version });
      const compiled = await compile(res.folder, { palette });
      const bar = laneGradeBarOf(res.folder.doc, biome);
      const rep = analyze({ map: compiled.map, heights: compiled.heights, cliffs: compiled.cliffs, logicHash: compiled.logicHash, roads: compiled.roads }, { palette, symmetry: symmetryOf(res.folder.doc), ...(bar === undefined ? {} : { laneGradeMax: bar }) });
      const preview = `previews/${recipe.id}-${version}.png`;
      writeFileSync(join(opts.out, preview), renderPreview(res.folder, { deflate }));
      const entry: LookbookEntry = {
        version, passed: res.passed, attempt: res.attempt + 1, attempts: res.attempts, errors: rep.errors.length, warnings: rep.warnings.length, logicHash: compiled.logicHash,
        features: res.features, measures: measureMap(res.folder, palette), preview, spots: spotsOf(res.folder), ms: Date.now() - t0,
      };
      entries.push(entry);
      opts.log?.(`${recipe.id} ${version}: ${res.passed ? 'pass' : 'FAIL'} attempt ${entry.attempt}/${entry.attempts}, trees/km2 ${entry.measures.treesPerKm2.toFixed(0)}, dirt ${(entry.measures.dirtShare * 100).toFixed(1)}%, ${(entry.ms / 1000).toFixed(1)}s`);
    }
    rows.push({ recipe, entries });
  }
  return rows;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;

/** Whether a measure meets its target (null when the measure has none). */
export function meets(key: keyof typeof TARGETS, m: MapMeasures): boolean {
  const t = TARGETS[key] as { min?: number; max?: number };
  const v = m[key as keyof MapMeasures] as number;
  return (t.min === undefined || v >= t.min) && (t.max === undefined || v <= t.max);
}

export function lookbookHtml(rows: LookbookRow[], out: string, versions: string[]): string {
  const shots = (id: string, version: string): string[] => LOOKBOOK_SPOTS.filter((s) => existsSync(join(out, 'shots', `${id}-${version}-${s}.jpg`))).map((s) => `shots/${id}-${version}-${s}.jpg`);
  const head = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Map lookbook</title><style>
:root{--bg:#fff;--fg:#1c1f23;--mute:#5d6570;--line:#d8dce1;--ok:#1d7a3b;--bad:#b3261e;--card:#f5f6f8}
@media (prefers-color-scheme:dark){:root{--bg:#16181b;--fg:#e6e8eb;--mute:#9aa3ad;--line:#2c3136;--ok:#5bd183;--bad:#ff8a80;--card:#1e2125}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 system-ui,sans-serif}main{max-width:1280px;margin:0 auto;padding:16px}
h1{font-size:22px}h2{font-size:17px;margin:28px 0 4px}p.note{color:var(--mute);margin:2px 0 10px}
.row{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px}.card{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:8px}
.card img{width:100%;height:auto;display:block;border-radius:4px}table{border-collapse:collapse;width:100%;font-size:13px;margin-top:6px}td,th{border-bottom:1px solid var(--line);padding:2px 6px;text-align:right}th:first-child,td:first-child{text-align:left}
.ok{color:var(--ok)}.bad{color:var(--bad)}.shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px;margin-top:8px}.shots figure{margin:0}.shots img{width:100%;border-radius:4px}figcaption{font-size:12px;color:var(--mute)}
</style></head><body><main><h1>Map lookbook</h1><p class="note">The fixed seed set of docs/plans/maps-quality.md, generated by <code>npm run map -- lookbook</code>. Versions: ${versions.join(', ')}. Targets (green when met): ${Object.values(TARGETS).map((t) => esc(t.label) + ' ' + ('min' in t ? `at least ${(t as { min: number }).min}` : '') + ('max' in t ? `${'min' in t ? ', ' : ''}at most ${(t as { max: number }).max}` : '')).join('; ')}.</p>`;
  const body = rows.map(({ recipe, entries }) => {
    const cards = entries.map((e) => {
      const m = e.measures;
      const cell = (k: keyof typeof TARGETS, text: string): string => `<td class="${meets(k, m) ? 'ok' : 'bad'}">${text}</td>`;
      return `<div class="card"><b>${e.version}</b> ${e.passed ? '' : '<span class="bad">did not pass</span> '}<img src="${e.preview}" alt="${esc(recipe.id)} ${e.version}" loading="lazy"><table>
<tr><td>trees per km2</td>${cell('treesPerKm2', `${m.treesPerKm2.toFixed(0)} (${m.trees})`)}</tr>
<tr><td>dirt share</td>${cell('dirtShare', pct(m.dirtShare))}</tr>
<tr><td>buildings (near a lane)</td><td>${m.buildings} (${m.buildingsNearLane})</td></tr>
<tr><td>small props</td>${cell('smallProps', String(m.smallProps))}</tr>
<tr><td>far road share</td>${cell('roadFarShare', pct(m.roadFarShare))}</tr>
<tr><td>coverage</td>${cell('coverage', m.coverage.toFixed(2))}</tr>
<tr><td>ground behind a base</td>${cell('backRoom', String(Math.round(m.backRoom)))}</tr>
<tr><td>objects, attempt</td><td>${m.objects}, ${e.attempt}/${e.attempts}</td></tr>
<tr><td>analyser errors, warnings</td><td>${e.errors}, ${e.warnings}</td></tr>
<tr><td>logicHash</td><td>${e.logicHash.slice(0, 12)}</td></tr></table></div>`;
    }).join('');
    const shotHtml = entries.map((e) => shots(recipe.id, e.version).map((src) => `<figure><img src="${src}" alt="" loading="lazy"><figcaption>${e.version} ${src.replace(/^.*-(base|lane-crossing|outskirts|zoomed-out)\.jpg$/, '$1')}</figcaption></figure>`).join('')).join('');
    return `<h2>${esc(recipe.id)}: seed ${recipe.seed}, ${recipe.size}, ${recipe.players} players</h2><p class="note">${esc(recipe.note)}</p><div class="row">${cards}</div>${shotHtml === '' ? '' : `<div class="shots">${shotHtml}</div>`}`;
  }).join('');
  return `${head}${body}</main></body></html>\n`;
}

export async function runLookbook(argv: string[]): Promise<number> {
  const opt = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) opt.set((argv[i] as string).replace(/^--/, ''), argv[i + 1] ?? '');
  const out = resolve(opt.get('out') ?? LOOKBOOK_OUT);
  const versions = (opt.get('versions') ?? `1.7.0,${GENERATOR_VERSION}`).split(',');
  const recipes = opt.has('recipe') ? (opt.get('recipe') as string).split(',') : undefined;
  const rows = await buildLookbook({ versions, ...(recipes === undefined ? {} : { recipes }), out, log: (s) => console.log(s) });
  writeFileSync(join(out, 'measures.json'), JSON.stringify({ schema: 'gen.lookbook/0', versions, rows }, null, 1) + '\n');
  writeFileSync(join(out, 'index.html'), lookbookHtml(rows, out, versions));
  console.log(`lookbook: ${rows.length} maps x ${versions.length} versions in ${out}`);
  return rows.every((r) => r.entries.every((e) => e.passed)) ? 0 : 1;
}
