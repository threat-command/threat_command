// `npm run ship -- <command>`: package the 2050 content for the player (plan 12.1, work package DS-1). See tools/ship/README.md.
//
//   build    pack the source units into a content-hashed release: c/<sha256>, indexes/<version>.json, index.json, report.json
//   verify   check a built directory: every indexed file is there with the right bytes, and every path the game can ask for resolves
//   recompress  a new release from a shipped one, textures re-packed losslessly (--base <dir> --out <dir>)
//   gc       drop files no kept index names
//   trim     a new release from a shipped one without the unit art nothing can show (--base <dir> --out <dir>; reachable.ts). `build` does the same to what it builds
//   compare  the Sabre in each texture codec, as plain packs the viewer opens (Q12)
//   tools    download the pinned gltfpack
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateContentIndex } from '@threat-command/packs';
import type { ContentIndexV0 } from '@threat-command/packs';
import { integrityProblems, unresolvedPaths } from './contentIndex';
import { uniformConfig, validateShipConfig } from './config';
import type { ShipConfig, TextureCodec } from './config';
import { findGltfpack, GLTFPACK_VERSION, installGltfpack } from './gltfpackBinary';
import { RECOMPRESS_JOBS, recompressRelease } from './recompressRelease';
import { buildRelease } from './release';
import { reachableArt, trimIndex } from './reachable';
import type { TrimResult } from './reachable';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const DEFAULT_CONFIG = join(REPO, 'tools/ship/ship.config.json');
/** The ruleset that says which unit art can ever be on screen. */
const RULES_DIR = join(REPO, 'content/packs/u2050-rules');

/** The content version the engine in this repo reads; an index with a newer `engine` is refused by the game. */
export const ENGINE_CONTENT_VERSION = '0.1';

function parseArgs(argv: string[]): { cmd: string; flags: Map<string, string | true> } {
  const [cmd = 'build', ...rest] = argv;
  const flags = new Map<string, string | true>();
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] ?? '';
    if (!a.startsWith('--')) throw new Error(`unexpected argument "${a}"`);
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith('--')) { flags.set(a.slice(2), next); i++; } else flags.set(a.slice(2), true);
  }
  return { cmd, flags };
}

const str = (f: Map<string, string | true>, k: string): string | undefined => { const v = f.get(k); return typeof v === 'string' ? v : undefined; };

function loadConfig(path: string): ShipConfig { return validateShipConfig(JSON.parse(readFileSync(path, 'utf8'))); }

function defaultVersion(out: string): string {
  const d = new Date();
  const day = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  const have = existsSync(join(out, 'indexes')) ? readdirSync(join(out, 'indexes')).filter((n) => n.startsWith(`${day}-`)).length : 0;
  return `${day}-${have + 1}`;
}

export function readShipped(out: string, index: ContentIndexV0): (pack: string, path: string) => Uint8Array {
  return (pack, path) => {
    const f = index.packs[pack]?.[path];
    if (f === undefined) throw new Error('not in the index');
    return new Uint8Array(readFileSync(join(out, 'c', f.hash)));
  };
}

export function verifyDirectory(out: string): { index: ContentIndexV0; problems: string[] } {
  const raw: unknown = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
  const v = validateContentIndex(raw);
  if (!v.ok || v.value === undefined) throw new Error(`index.json is invalid: ${v.errors.slice(0, 5).map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  const read = readShipped(out, v.value);
  return { index: v.value, problems: [...integrityProblems(v.value, read), ...unresolvedPaths(v.value, read).map((m) => `unresolved ${m}`)] };
}

const mb = (n: number): string => `${(n / 1e6).toFixed(1)} MB`;

async function gltfpackOrFail(): Promise<string> {
  const found = findGltfpack();
  if (found !== null) return found;
  throw new Error(`gltfpack ${GLTFPACK_VERSION()} is not installed. Run: npm run ship -- tools`);
}

async function build(flags: Map<string, string | true>): Promise<void> {
  const src = resolve(str(flags, 'src') ?? process.env.GEN_2050_SRC ?? join(REPO, '.scratch/candidates'));
  if (!existsSync(src)) throw new Error(`the source packs are not at ${src}; pass --src <dir holding u2050-argent, u2050-kiln, u2050-fray> or set GEN_2050_SRC`);
  const out = resolve(str(flags, 'out') ?? join(REPO, 'packs/2050-dist'));
  let config = loadConfig(resolve(str(flags, 'config') ?? DEFAULT_CONFIG));
  const codec = str(flags, 'codec');
  if (codec !== undefined) {
    if (!['etc1s', 'uastc', 'source', 'mixed'].includes(codec)) throw new Error('--codec is etc1s, uastc, source or mixed');
    config = uniformConfig(config, codec as TextureCodec | 'mixed');
  }
  const audioFlag = str(flags, 'audio');
  const audioDefault = join(src, '..', '..', 'packs', 'u2050-audio');
  const audio = audioFlag === 'none' ? null : resolve(audioFlag ?? (existsSync(audioDefault) ? audioDefault : join(REPO, 'packs/u2050-audio')));
  const only = str(flags, 'only')?.split(',').map((s) => s.trim()).filter((s) => s !== '');
  const version = str(flags, 'version') ?? defaultVersion(out);
  const layout = str(flags, 'layout') === 'plain' ? 'plain' : 'hashed';
  const threads = Number(str(flags, 'threads') ?? 4);
  const jobs = Number(str(flags, 'jobs') ?? 3);
  console.log(`ship ${version}: ${src} -> ${out} (${layout}${only ? `, only ${only.join(',')}` : ''}${flags.has('closeup') ? ', with close-ups' : ''})`);
  const base = str(flags, 'base');
  const result = await buildRelease({
    src, out, version, game: '2050', engine: ENGINE_CONTENT_VERSION, config, ...(only !== undefined ? { only } : {}), ...(base !== undefined ? { base: resolve(base) } : {}),
    reachable: reachableArt(RULES_DIR), closeup: flags.has('closeup'), audio: audio !== null && existsSync(audio) ? audio : null, jobs, layout,
    packer: { gltfpack: await gltfpackOrFail(), gltfpackVersion: GLTFPACK_VERSION(), cacheDir: join(out, '.cache'), threads },
    log: (l) => console.log(l),
  });
  const r = result.report;
  console.log(`\nrelease ${r.version}: game set ${mb(r.sizes.gameSet)}, map props ${mb(r.sizes.props)}, close-ups ${mb(r.sizes.closeupSet)}, audio ${mb(r.sizes.audio)}, ${r.models.packed} models (${r.models.fromCache} from cache) in ${(r.generatedMs / 1000).toFixed(0)} s${base !== undefined ? `, over ${base}` : ''}`);
  for (const [f, s] of Object.entries(r.sizes.perFaction)) console.log(`  ${f}: ${s.units} units, game ${mb(s.game)}, close-up ${mb(s.closeup)}`);
  if (layout === 'hashed') {
    const v = verifyDirectory(out);
    if (v.problems.length > 0) throw new Error(`the release did not verify:\n${v.problems.slice(0, 20).join('\n')}`);
    console.log('verified: every indexed file is present with the right bytes and every path resolves');
  }
}

async function recompress(flags: Map<string, string | true>): Promise<void> {
  const base = resolve(str(flags, 'base') ?? join(REPO, 'packs/2050-dist'));
  const dir = str(flags, 'out');
  if (dir === undefined) throw new Error('recompress needs --out <new directory>');
  const out = resolve(dir);
  const r = await recompressRelease(base, out, str(flags, 'version') ?? `${defaultVersion(out)}-z`, (l) => console.log(l), Number(str(flags, 'jobs') ?? RECOMPRESS_JOBS));
  const v = verifyDirectory(out);
  if (v.problems.length > 0) throw new Error(`the release did not verify:\n${v.problems.slice(0, 20).join('\n')}`);
  console.log(`release ${r.version}: ${r.textures} textures and ${r.models} models rewritten, ${mb(r.before)} -> ${mb(r.after)}, verified`);
}

function gc(flags: Map<string, string | true>): void {
  const out = resolve(str(flags, 'out') ?? join(REPO, 'packs/2050-dist'));
  const keep = Number(str(flags, 'keep') ?? 2);
  const names = readdirSync(join(out, 'indexes')).filter((n) => n.endsWith('.json')).sort();
  const kept = names.slice(-keep);
  const live = new Set<string>();
  for (const n of kept) {
    const idx = JSON.parse(readFileSync(join(out, 'indexes', n), 'utf8')) as ContentIndexV0;
    for (const files of Object.values(idx.packs)) for (const f of Object.values(files)) live.add(f.hash);
  }
  let removed = 0;
  let bytes = 0;
  for (const h of readdirSync(join(out, 'c'))) {
    if (live.has(h)) continue;
    const p = join(out, 'c', h);
    bytes += readFileSync(p).length;
    rmSync(p);
    removed++;
  }
  for (const n of names.slice(0, Math.max(0, names.length - keep))) rmSync(join(out, 'indexes', n));
  console.log(`gc: kept ${kept.join(', ')}; removed ${removed} files (${mb(bytes)}) and ${Math.max(0, names.length - keep)} old indexes`);
}

/** The Sabre in each codec, as plain packs `?pack=` opens in the viewer: the answer to Q12 is a look, not a number. */
async function compare(flags: Map<string, string | true>): Promise<void> {
  const out = resolve(str(flags, 'out') ?? join(REPO, 'packs/2050-compare'));
  const src = resolve(str(flags, 'src') ?? process.env.GEN_2050_SRC ?? join(REPO, '.scratch/candidates'));
  const base = loadConfig(resolve(str(flags, 'config') ?? DEFAULT_CONFIG));
  const gltfpack = await gltfpackOrFail();
  mkdirSync(out, { recursive: true });
  const rows: string[] = [];
  for (const variant of ['source', 'etc1s', 'mixed', 'uastc'] as const) {
    const dir = join(out, variant);
    rmSync(dir, { recursive: true, force: true });
    const res = await buildRelease({
      src, out: dir, version: `compare-${variant}`, game: '2050', engine: ENGINE_CONTENT_VERSION, config: uniformConfig(base, variant), only: ['u2050.Sabre'], closeup: false, audio: null,
      jobs: 1, layout: 'plain', packer: { gltfpack, gltfpackVersion: GLTFPACK_VERSION(), cacheDir: join(out, '.cache'), threads: Number(str(flags, 'threads') ?? 6) }, log: () => {},
    });
    rows.push(`${variant.padEnd(7)} game set ${mb(res.report.sizes.gameSet)}  textures ${JSON.stringify(res.report.textures)}`);
  }
  writeFileSync(join(out, 'sizes.txt'), `${rows.join('\n')}\n`);
  console.log(rows.join('\n'));
  console.log(`\nopen each in the viewer: ?pack=<url of ${out}/<variant>/>`);
}

/**
 * A release without the unit art nothing can show, made from a shipped one with nothing re-encoded. The files are copies (copy-on-write where the file system has it): the
 * base release is only read.
 */
export function trimRelease(base: string, out: string, version: string, reachable: ReadonlySet<string>): TrimResult {
  if (resolve(base) === resolve(out)) throw new Error('trim writes a new release: --out must differ from --base');
  const before = validateContentIndex(JSON.parse(readFileSync(join(base, 'index.json'), 'utf8')) as unknown);
  if (!before.ok || before.value === undefined) throw new Error(`${base}/index.json is invalid`);
  const result = trimIndex(before.value, reachable, (hash) => new Uint8Array(readFileSync(join(base, 'c', hash))));
  const index: ContentIndexV0 = { ...result.index, version };
  mkdirSync(join(out, 'c'), { recursive: true });
  mkdirSync(join(out, 'indexes'), { recursive: true });
  for (const f of Object.values(index.packs).flatMap((p) => Object.values(p))) {
    const target = join(out, 'c', f.hash);
    if (existsSync(target)) continue;
    const bytes = result.written.get(f.hash);
    if (bytes !== undefined) writeFileSync(target, bytes);
    else copyFileSync(join(base, 'c', f.hash), target, constants.COPYFILE_FICLONE);
  }
  const text = `${JSON.stringify(index, null, 2)}\n`;
  writeFileSync(join(out, 'indexes', `${version}.json`), text);
  writeFileSync(join(out, 'index.json'), text);
  return { ...result, index };
}

function trim(flags: Map<string, string | true>): void {
  const base = str(flags, 'base');
  const to = str(flags, 'out');
  if (base === undefined || to === undefined) throw new Error('trim needs --base <release dir> and --out <new release dir>');
  const out = resolve(to);
  const r = trimRelease(resolve(base), out, str(flags, 'version') ?? defaultVersion(out), reachableArt(RULES_DIR));
  for (const d of r.dropped) console.log(`  left out: ${d.units.join(' ')}  ${mb(d.bytes)}, close-up ${mb(d.closeupBytes)}`);
  console.log(`${r.dropped.length} unit groups left out, ${mb(r.dropped.reduce((a, d) => a + d.bytes, 0))} of game art and ${mb(r.dropped.reduce((a, d) => a + d.closeupBytes, 0))} of close-ups`);
  const v = verifyDirectory(out);
  if (v.problems.length > 0) throw new Error(`the release did not verify:\n${v.problems.slice(0, 20).join('\n')}`);
  console.log('verified: every indexed file is present with the right bytes and every path resolves');
}

async function main(): Promise<void> {
  const { cmd, flags } = parseArgs(process.argv.slice(2));
  switch (cmd) {
    case 'build': return build(flags);
    case 'verify': {
      const out = resolve(str(flags, 'out') ?? join(REPO, 'packs/2050-dist'));
      const v = verifyDirectory(out);
      if (v.problems.length > 0) { console.error(v.problems.slice(0, 40).join('\n')); process.exitCode = 1; return; }
      console.log(`${v.index.version}: ${Object.values(v.index.packs).reduce((a, p) => a + Object.keys(p).length, 0)} files, all present and resolving`);
      return;
    }
    case 'recompress': return recompress(flags);
    case 'gc': return gc(flags);
    case 'trim': return trim(flags);
    case 'compare': return compare(flags);
    case 'tools': { const p = await installGltfpack(); console.log(`gltfpack ${GLTFPACK_VERSION()} installed at ${p}`); return; }
    default: throw new Error(`unknown command "${cmd}" (build, verify, recompress, gc, trim, compare, tools)`);
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; });
}
