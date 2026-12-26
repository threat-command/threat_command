// The full install pass (docs/plans/two-paths.md 5.1 step 5, work package 2C): converts the whole of the player's copy ONCE into a content store, so the game never needs the copy again.
// This is the only place besides the dev worker that loads the importer; the play path reads the finished pack tree with `StoreContent` and never imports it.
//
//   * One pass: models, animations, textures, visual states for every unit, the ruleset, the skin UI, the audio catalogue with its samples decoded to playable WAV, the look
//     documents, the official maps, and then what the dev path still reads lazily: music files and the textures the environment and fx documents name.
//   * Resumable: every finished W3D file and unit is marked in `_progress.json` (written after the files it covers). A reload continues from the last mark.
//   * PNGs are recompressed with the browser's CompressionStream on the way in (`pngRecompress.ts`).
//   * `install.json` is written LAST with `complete: true`; a pass that stops before it leaves an unfinished install the library does not point at.
import { ConversionSession, IMPORTER_VERSION, importPacks, openGameData, readSkinFile } from '@threat-command/importer';
import type { DataDirectory, DetectReport, GameData } from '@threat-command/importer';
import type { Deflate } from '@threat-command/formats';
import { INSTALL_FILE, PROGRESS_FILE, STORE_LAYOUT, serializeManifest } from '../store/installManifest';
import type { InstallManifestV0 } from '../store/installManifest';
import { installRoot } from '../store/library';
import type { ContentStore } from '../store/contentStore';
import type { PackLayout } from '../content/contentSet';
import { recompressPng } from './pngRecompress';

export class InstallAborted extends Error {
  constructor() { super('the install was stopped'); this.name = 'InstallAborted'; }
}

export interface InstallParams {
  zh: DataDirectory;
  base: DataDirectory | null;
  store: ContentStore;
  installId: string;
  game?: string;
  /** The pack directories the importer wrote, as the game manifest names them (the importer's own names must agree; checked after the pass). */
  layout: PackLayout;
  /** What the detector said; its profile, edition, language, mods and warnings go into install.json. */
  report?: Pick<DetectReport, 'profile' | 'edition' | 'language' | 'messages' | 'modArchives'>;
  deflate?: Deflate;
  progress?: (phase: string, done: number, total: number) => void;
  /** set `aborted` to stop; the pass throws `InstallAborted` at its next write and can be resumed later */
  signal?: { aborted: boolean };
  now?: () => string;
  /** false leaves PNGs as the importer wrote them (tests that compare bytes) */
  recompress?: boolean;
}

interface Progress { done: { w3d: string[]; unit: string[] }; bytes: number; files: number }

const enc = new TextEncoder();
const dec = new TextDecoder();

/** Files of the skin pack the play path asks for by name, found in the look documents: textures, models and the music files music.json lists. */
const EXTRA_PATH = /^(textures\/[a-z0-9_.-]+\.png|models\/[a-z0-9_.-]+\.glb|audio\/music\/[a-z0-9_.-]+\.(?:mp3|wav))$/;

function collectStrings(v: unknown, out: Set<string>): void {
  if (typeof v === 'string') out.add(v);
  else if (Array.isArray(v)) for (const x of v) collectStrings(x, out);
  else if (typeof v === 'object' && v !== null) for (const x of Object.values(v)) collectStrings(x, out);
}

export async function readProgress(store: ContentStore, root: string): Promise<Progress | null> {
  const bytes = await store.read(`${root}${PROGRESS_FILE}`);
  if (bytes === null) return null;
  try { return JSON.parse(dec.decode(bytes)) as Progress; } catch { return null; }
}

export async function installAll(p: InstallParams): Promise<InstallManifestV0> {
  const game = p.game ?? 'zh';
  const root = installRoot(game, p.installId);
  const progress = p.progress ?? (() => undefined);
  const { store } = p;
  const recompress = p.recompress ?? (typeof (globalThis as { CompressionStream?: unknown }).CompressionStream !== 'undefined');

  const prior = await readProgress(store, root);
  const state: Progress = prior ?? { done: { w3d: [], unit: [] }, bytes: 0, files: 0 };
  const done = { w3d: new Set(state.done.w3d), unit: new Set(state.done.unit) };
  let unflushed = 0;
  let lastFlush = Date.now();
  const flush = async (): Promise<void> => {
    state.done = { w3d: [...done.w3d], unit: [...done.unit] };
    await store.write(`${root}${PROGRESS_FILE}`, enc.encode(JSON.stringify(state)));
    unflushed = 0;
    lastFlush = Date.now();
  };

  progress('Opening archives', 0, 1);
  const data: GameData = await openGameData(p.zh, p.base, { profile: 'stock' });
  progress('Opening archives', 1, 1);

  const write = async (path: string, bytes: Uint8Array): Promise<void> => {
    if (p.signal?.aborted) { await flush(); throw new InstallAborted(); }
    const out = recompress && path.endsWith('.png') ? await recompressPng(bytes) : bytes;
    await store.write(`${root}${path}`, out);
    state.bytes += out.byteLength;
    state.files++;
  };
  const resume = {
    done: (stage: 'w3d' | 'unit', key: string): boolean => done[stage].has(key),
    mark: async (stage: 'w3d' | 'unit', key: string): Promise<void> => {
      done[stage].add(key);
      unflushed++;
      if (unflushed >= 200 || Date.now() - lastFlush > 5000) await flush();
    },
  };

  await importPacks(data, {
    writer: { write }, profile: 'stock', rules: {}, maps: { scope: 'official' }, resume, progress,
    ...(p.deflate ? { deflate: p.deflate } : {}),
  });
  await flush();
  // the importer names its packs itself; the manifest's names must be the same ones, or the play path would look in the wrong folders
  for (const dir of [p.layout.rules, p.layout.skin, p.layout.maps]) {
    if ((await store.size(`${root}${dir}/pack.json`)) === null) throw new Error(`the importer wrote no ${dir}/pack.json: the game manifest's pack names do not match the importer's`);
  }

  // What the dev path reads lazily and the batch does not write: the textures and models the look documents name, and the music files (left in the install by decision L-D9).
  progress('Music and look files', 0, 1);
  const wanted = new Set<string>();
  const skinDocs = ['environment.json', 'lod.json', 'fx/particles.json', 'fx/fxlists.json', 'fx/damage.json', 'fx/objects.json', 'audio/links.json'];
  for (const d of skinDocs) {
    const b = await store.read(`${root}${p.layout.skin}/${d}`);
    if (b !== null) { const s = new Set<string>(); collectStrings(JSON.parse(dec.decode(b)), s); for (const x of s) if (EXTRA_PATH.test(x)) wanted.add(x); }
  }
  const music = await store.read(`${root}${p.layout.skin}/audio/music.json`);
  if (music !== null) {
    for (const t of (JSON.parse(dec.decode(music)) as { tracks?: { file?: string; missing?: boolean }[] }).tracks ?? []) {
      if (typeof t.file === 'string' && t.missing !== true) wanted.add(`audio/music/${(t.file.split('/').pop() ?? '').toLowerCase()}`);
    }
  }
  const session = new ConversionSession(data, { retainBytes: false, ...(p.deflate ? { deflate: p.deflate } : {}) });
  const list = [...wanted].sort();
  let n = 0;
  for (const path of list) {
    progress('Music and look files', n++, list.length);
    if ((await store.size(`${root}${p.layout.skin}/${path}`)) !== null) continue;
    const bytes = await readSkinFile({ data, session, text: null }, path);
    if (bytes !== null) await write(`${p.layout.skin}/${path}`, bytes);
  }
  progress('Music and look files', list.length, list.length);

  const rulesFile = await store.read(`${root}${p.layout.rules}/rules/objects.json`);
  const rulesSchema = rulesFile === null ? 'unknown' : String((JSON.parse(dec.decode(rulesFile)) as { schema?: unknown }).schema ?? 'unknown');
  const sizes = new Map<string, number>();
  for (const [dir, d] of [['zh', p.zh], ['base', p.base]] as const) {
    if (d !== null) for (const e of await d.list()) if (e.kind === 'file') sizes.set(`${dir}:${e.name}`, e.size ?? 0);
  }
  const manifest: InstallManifestV0 = {
    schema: 'gen.install/0',
    layout: STORE_LAYOUT,
    game,
    installId: p.installId,
    importerVersion: IMPORTER_VERSION,
    profile: p.report?.profile ?? 'stock',
    edition: p.report?.edition ?? null,
    language: p.report?.language ?? data.language,
    packSchemas: { rules: rulesSchema, maps: 'gen.maps/0' },
    archives: data.plan.archives.map((a) => ({ name: a.file, dir: a.dir, size: sizes.get(`${a.dir}:${a.file}`) ?? 0 })),
    warnings: (p.report?.messages ?? []).filter((m) => m.level === 'warn').map((m) => m.text),
    ignoredMods: p.report?.modArchives ?? [],
    complete: true,
    bytes: state.bytes,
    files: state.files,
    createdAt: (p.now ?? (() => new Date().toISOString()))(),
  };
  await store.write(`${root}${INSTALL_FILE}`, serializeManifest(manifest));
  await store.remove(`${root}${PROGRESS_FILE}`);
  return manifest;
}
