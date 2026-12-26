// One release of the 2050 content: read the source packs (READ ONLY), pack every model, group the files, write the content-hashed layout and the index.
//
//   source (.scratch/candidates/u2050-*)          shipped (packs/2050-dist)
//   models/K.glb        LOD0, 4K, close-up        closeup:<unit>  (optional)  models/K.glb + textures/<h16>.ktx2 + LOD0 team masks
//   models/K_lod1.glb   LOD1, game zoom           unit:<unit>                 models/K_lod1.glb (the visual states are rewritten to name it)
//   models/K_damaged.glb, K_wreck.glb             unit:<unit>                 models/K_damaged.glb, models/K_wreck.glb
//   anims/*.glb, textures/*_team.png, *.json      copied byte for byte
//
// Nothing here changes the source: the content belongs to another session, this builds the pipeline that packages it.
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { validateContentIndex } from '@threat-command/packs';
import type { ContentIndexV0, ContentUnitV0, SkinBindingsV0, UnitsFileV0 } from '@threat-command/packs';
import { buildContentIndex } from './contentIndex';
import type { GroupSpec, ShipFile } from './contentIndex';
import { maxSizeFor, resolveAll } from './config';
import type { ShipConfig } from './config';
import { parseGlb, sha256 } from './glb';
import { trimIndex } from './reachable';
import type { Dropped } from './reachable';
import type { TextureClass } from './glb';
import { ktx2Info } from './ktx2';
import { packModel } from './packModel';
import type { PackedModel, PackerEnv } from './packModel';

export interface ReleaseOptions {
  src: string;
  out: string;
  version: string;
  game: string;
  /** Oldest engine content version that reads the release ("major.minor"). */
  engine: string;
  config: ShipConfig;
  /** Unit ids to ship (a comparison build ships one); everything when absent. */
  only?: readonly string[];
  /** The unit art ids the ruleset can show (reachable.ts `reachableArt`): other unit groups are left out of the index. Everything is kept when absent. */
  reachable?: ReadonlySet<string>;
  /** Also pack the LOD0 models into optional `closeup:<unit>` groups. */
  closeup: boolean;
  /** The audio pack directory to ship as-is (Ogg Opus), or null. */
  audio: string | null;
  jobs: number;
  /** `hashed`: `c/<sha256>` plus indexes (what the downloader reads). `plain`: ordinary pack directories (what the viewer's `?pack=` reads). */
  layout: 'hashed' | 'plain';
  /**
   * A hashed release to build on (`--base`): its packs, groups and units that this build does not ship are carried into the new index, and its files are hard-linked
   * into `c/` (never written through: a `c/` file does not change under its name). A scratch release of new art then holds the shipped units too, at no copy cost.
   */
  base?: string;
  packer: PackerEnv;
  log: (line: string) => void;
}

interface SourcePack { name: string; dir: string; units: UnitsFileV0; bindings: SkinBindingsV0 }

/**
 * A map-props pack (`props.json`, gen.prop-pack/0, written by tools/skin-art/build_props.py; docs/plans/map-props-art.md section 0): per template its family and its glb files,
 * `variants` (models/prop/<Name>_<n>.glb), an optional far level of detail (`far`, <Name>_<n>_far.glb), or a bridge kit's `pieces` (models/bridge/<Name>_<Piece>_<n>.glb).
 */
export interface PropPackFileV0 {
  schema: 'gen.prop-pack/0';
  farFrom?: number;
  props: Record<string, { family: string; variants?: string[]; far?: string[]; pieces?: Record<string, string[]> }>;
}
interface PropSourcePack { name: string; dir: string; props: PropPackFileV0 }

const dec = new TextDecoder();
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const rd = (path: string): Uint8Array => new Uint8Array(readFileSync(path));
const priorJson = <T>(bytes: Uint8Array | null): T | null => (bytes === null ? null : JSON.parse(dec.decode(bytes)) as T);
/** A base pack's list with each entry this build ships replaced in place by the new one; a shipped entry the base lacks is added at the end. */
const withShipped = <T extends { id: string }>(base: readonly T[], shipped: readonly T[]): T[] => {
  const fresh = new Map(shipped.map((e) => [e.id, e]));
  const known = new Set(base.map((e) => e.id));
  return [...base.map((e) => fresh.get(e.id) ?? e), ...shipped.filter((e) => !known.has(e.id))];
};
const packDirs = (src: string, file: string): string[] => readdirSync(src).filter((n) => /^u2050-[a-z0-9-]+$/.test(n) && existsSync(join(src, n, file))).sort();

export function discoverPacks(src: string, allowNone = false): SourcePack[] {
  const names = packDirs(src, 'units.json').filter((n) => existsSync(join(src, n, 'bindings.json')));
  if (names.length === 0 && !allowNone) throw new Error(`no u2050-* packs (with units.json and bindings.json) in ${src}`);
  return names.map((name) => ({ name, dir: join(src, name), units: readJson<UnitsFileV0>(join(src, name, 'units.json')), bindings: readJson<SkinBindingsV0>(join(src, name, 'bindings.json')) }));
}

/** The u2050-* packs that hold map props (a props.json, no units.json). */
export function discoverPropPacks(src: string): PropSourcePack[] {
  return packDirs(src, 'props.json').filter((n) => !existsSync(join(src, n, 'units.json'))).map((name) => {
    const props = readJson<PropPackFileV0>(join(src, name, 'props.json'));
    if (props.schema !== 'gen.prop-pack/0') throw new Error(`${name}/props.json: expected schema gen.prop-pack/0`);
    return { name, dir: join(src, name), props };
  });
}

/** The download group of a prop template (map-props-art.md 0: `prop:<Name>`; the bridge kit `prop:bridge.Span`). */
export const propGroupOf = (id: string): string => `prop:${id.replace(/^u2050\.prop\./, '').replace(/^u2050\./, '')}`;

/** Every glb a prop template ships. */
export const propFilesOf = (e: PropPackFileV0['props'][string]): string[] => [...(e.variants ?? []), ...(e.far ?? []), ...Object.values(e.pieces ?? {}).flat()];

interface VisualStateDoc { parts: { states: { model: string | null; animations: { asset: string }[] }[]; transitions?: { model: string | null; animations: { asset: string }[] }[] }[] }
const statesOf = (vs: VisualStateDoc): { model: string | null; animations: { asset: string }[] }[] => vs.parts.flatMap((p) => [...p.states, ...(p.transitions ?? [])]);

/** LOD1 build of a visual state's model, when the source has one (`models/K.glb` -> `models/K_lod1.glb`). */
const lod1Of = (model: string): string => model.replace(/\.glb$/, '_lod1.glb');

interface ModelJob { pack: { name: string; dir: string }; unit: string; srcPath: string; outPath: string; lod: 'game' | 'closeup' }

export interface ReleaseResult {
  indexPath: string;
  version: string;
  report: Report;
}

export interface Report {
  version: string;
  generatedMs: number;
  models: { packed: number; fromCache: number; gltfpackSeconds: number };
  textures: { etc1s: number; uastc: number; source: number; files: number };
  sizes: {
    /** core + every unit group (what a player who plays every unit downloads), bytes */
    gameSet: number;
    /** every map-prop group (prop:<Name>), bytes */
    props: number;
    closeupSet: number;
    audio: number;
    total: number;
    perFaction: Record<string, { game: number; closeup: number; units: number }>;
    sourceBytes: { game: number; closeup: number };
  };
  largestUnits: { unit: string; bytes: number }[];
  /** Unit art left out because nothing in the ruleset can show it. */
  dropped: Dropped[];
  codecs: Record<string, string>;
}

export async function buildRelease(o: ReleaseOptions): Promise<ReleaseResult> {
  const t0 = Date.now();
  const propPacks = discoverPropPacks(o.src);
  const packs = discoverPacks(o.src, propPacks.length > 0);
  const only = o.only === undefined ? null : new Set(o.only);
  const base = o.base === undefined ? null : readJson<ContentIndexV0>(join(o.base, 'index.json'));
  // a base pack's file (the bytes the base release holds under `c/`), or null when the base has no such file
  const baseFile = (pack: string, name: string): Uint8Array | null => {
    const hash = base?.packs[pack]?.[name]?.hash;
    return o.base === undefined || hash === undefined ? null : rd(join(o.base, 'c', hash));
  };
  const files = new Map<string, ShipFile>();
  const groups: GroupSpec[] = [];
  const units: Record<string, ContentUnitV0> = {};
  const jobs: { job: ModelJob; groupId: string }[] = [];
  const addFile = (f: ShipFile): void => {
    const ref = `${f.pack}:${f.path}`;
    const prev = files.get(ref);
    if (prev !== undefined) {
      if (sha256(prev.bytes) !== sha256(f.bytes)) throw new Error(`${ref} would ship with two different contents`);
      return;
    }
    files.set(ref, f);
  };
  const sourceBytes = { game: 0, closeup: 0 };
  const perFactionSource = new Map<string, number>();

  // 1. plan: what each unit needs
  const unitPlans: { pack: SourcePack; id: string; groupId: string; closeupId: string; vs: Map<string, VisualStateDoc>; wreck: string | null }[] = [];
  for (const pack of packs) {
    const wrecks = new Set(pack.units.units.filter((u) => u.kinds.includes('wreck')).map((u) => u.id));
    for (const u of pack.units.units) {
      if (wrecks.has(u.id)) continue;
      if (only !== null && !only.has(u.id)) continue;
      if (pack.bindings.bindings[u.id] === undefined) continue; // a unit with no art yet
      const vs = new Map<string, VisualStateDoc>();
      vs.set(u.id, readJson<VisualStateDoc>(join(pack.dir, pack.bindings.bindings[u.id]?.visualStates ?? '')));
      const wreckId = `${u.id}Wreck`;
      const wreckBinding = wrecks.has(wreckId) ? pack.bindings.bindings[wreckId] : undefined;
      if (wreckBinding !== undefined) vs.set(wreckId, readJson<VisualStateDoc>(join(pack.dir, wreckBinding.visualStates)));
      unitPlans.push({ pack, id: u.id, groupId: `unit:${u.id}`, closeupId: `closeup:${u.id}`, vs, wreck: wreckBinding !== undefined ? wreckId : null });
    }
  }
  // the map props: one group per template, each glb packed like a unit's game model (map-props-art.md 0)
  const propPlans: { pack: PropSourcePack; id: string; groupId: string; family: string; files: string[] }[] = [];
  for (const pack of propPacks) {
    for (const [id, e] of Object.entries(pack.props.props).sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (only !== null && !only.has(id)) continue;
      propPlans.push({ pack, id, groupId: propGroupOf(id), family: e.family, files: propFilesOf(e) });
    }
  }
  if (unitPlans.length === 0 && propPlans.length === 0) throw new Error(only === null ? 'no unit has a binding to ship' : `none of ${[...only].join(', ')} is a unit with art in ${o.src}`);

  const unitFiles = new Map<string, Set<string>>(); // group id -> refs
  const closeupOf = new Map<string, boolean>();
  const addTo = (groupId: string, f: ShipFile): void => {
    addFile(f);
    let set = unitFiles.get(groupId);
    if (set === undefined) unitFiles.set(groupId, (set = new Set()));
    set.add(`${f.pack}:${f.path}`);
  };

  for (const plan of unitPlans) {
    const { pack } = plan;
    for (const [vsId, vs] of plan.vs) {
      const binding = pack.bindings.bindings[vsId];
      if (binding === undefined) continue;
      const rewritten: VisualStateDoc = JSON.parse(JSON.stringify(vs)) as VisualStateDoc;
      let changed = false;
      for (const st of statesOf(rewritten)) {
        if (st.model !== null) {
          const lod1 = lod1Of(st.model);
          const hasLod1 = lod1 !== st.model && existsSync(join(pack.dir, lod1));
          const gameModel = hasLod1 ? lod1 : st.model;
          if (hasLod1) {
            // the LOD0 build is the optional close-up; the game plays the LOD1 build
            jobs.push({ job: { pack, unit: plan.id, srcPath: lod1, outPath: lod1, lod: 'game' }, groupId: plan.groupId });
            if (o.closeup) { jobs.push({ job: { pack, unit: plan.id, srcPath: st.model, outPath: st.model, lod: 'closeup' }, groupId: plan.closeupId }); closeupOf.set(plan.id, true); }
            st.model = gameModel;
            changed = true;
          } else {
            jobs.push({ job: { pack, unit: plan.id, srcPath: gameModel, outPath: gameModel, lod: 'game' }, groupId: plan.groupId });
          }
        }
        for (const a of st.animations) addTo(plan.groupId, { pack: pack.name, path: a.asset, bytes: rd(join(pack.dir, a.asset)) });
      }
      const text = changed ? JSON.stringify(rewritten, null, 2) : readFileSync(join(pack.dir, binding.visualStates), 'utf8');
      addTo(plan.groupId, { pack: pack.name, path: binding.visualStates, bytes: new TextEncoder().encode(text), ...(changed ? { derived: true } : {}) });
      units[vsId] = { pack: pack.name, group: plan.groupId, ...(closeupOf.get(plan.id) === true ? { closeup: plan.closeupId } : {}) };
    }
  }
  for (const plan of propPlans) {
    for (const f of plan.files) jobs.push({ job: { pack: plan.pack, unit: plan.id, srcPath: f, outPath: f, lod: 'game' }, groupId: plan.groupId });
    units[plan.id] = { pack: plan.pack.name, group: plan.groupId, family: plan.family };
  }
  // damaged and wreck models are LOD1 builds already; a model two states name is packed once
  const seenJobs = new Set<string>();
  const uniqueJobs = jobs.filter(({ job }) => { const k = `${job.pack.name}:${job.srcPath}:${job.lod}`; if (seenJobs.has(k)) return false; seenJobs.add(k); return true; });

  // 2. pack every model (a small pool: each gltfpack already uses several threads for textures)
  const stats = { packed: 0, fromCache: 0, gltfpackMs: 0, etc1s: 0, uastc: 0, source: 0, files: 0 };
  const queue = [...uniqueJobs];
  let done = 0;
  const worker = async (): Promise<void> => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      const { job, groupId } = item;
      const srcBytes = rd(join(job.pack.dir, job.srcPath));
      const settings = resolveAll(o.config, job.unit, job.lod);
      const maxSize = maxSizeFor(o.config, job.srcPath, job.lod); // wrecks ship smaller (ship.config.json maxSizeOverrides)
      const packed: PackedModel = await packModel(o.packer, srcBytes, { settings, maxSize, depth: job.outPath.split('/').length - 1 });
      stats.packed++;
      if (packed.info.fromCache) stats.fromCache++;
      stats.gltfpackMs += packed.info.gltfpackMs;
      addTo(groupId, { pack: job.pack.name, path: job.outPath, bytes: packed.glb });
      for (const [path, bytes] of packed.textures) {
        addTo(groupId, { pack: job.pack.name, path, bytes });
        stats.files++;
        if (path.endsWith('.ktx2')) stats[ktx2Info(bytes).codec]++; else stats.source++;
      }
      // the team masks the model names stay PNG (lossless greyscale), copied byte for byte
      const glb = parseGlb(packed.glb);
      for (const m of glb.json.materials ?? []) {
        // (and a prop page's window mask, docs/plans/window-lighting.md: RGBA data a texture codec would change)
        for (const mask of [m.extras?.gen?.teamMask, m.extras?.gen?.windowMask]) {
          if (mask === undefined) continue;
          const full = resolve(job.pack.dir, String(mask));
          if (!full.startsWith(resolve(job.pack.dir) + sep)) throw new Error(`${job.srcPath}: mask path "${String(mask)}" leaves the pack directory`);
          const bytes = rd(full);
          addTo(groupId, { pack: job.pack.name, path: mask, bytes });
          sourceBytes[job.lod] += bytes.length;
        }
      }
      sourceBytes[job.lod] += srcBytes.length;
      perFactionSource.set(job.pack.name, (perFactionSource.get(job.pack.name) ?? 0) + srcBytes.length);
      done++;
      o.log(`  [${done}/${uniqueJobs.length}] ${job.pack.name}:${job.srcPath}  ${(packed.glb.length / 1024).toFixed(0)} KB glb, ${packed.textures.size} textures${packed.info.fromCache ? ' (cached)' : ` (${(packed.info.gltfpackMs / 1000).toFixed(1)} s)`}`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, o.jobs) }, worker));

  // 3. core files (small, always fetched) and the audio pack
  const coreRefs: string[] = [];
  for (const pack of packs) {
    const shippedIds = new Set(Object.keys(units).filter((id) => units[id]?.pack === pack.name));
    const keep = (id: string): boolean => only === null || shippedIds.has(id);
    for (const name of ['pack.json', 'units.json', 'bindings.json']) {
      let bytes = rd(join(pack.dir, name));
      let derived = false;
      // over a base, a partial build's units.json and bindings.json start from the base's file for this pack: the units it ships replace theirs (or are added),
      // and a pack it ships nothing of keeps the base's file as it is
      const prior = only !== null && name !== 'pack.json' ? baseFile(pack.name, name) : null;
      if (prior !== null && shippedIds.size === 0) {
        bytes = prior;
      } else if (only !== null && name === 'units.json') {
        derived = true;
        const baseUnits = priorJson<UnitsFileV0>(prior)?.units ?? [];
        bytes = new TextEncoder().encode(JSON.stringify({ ...pack.units, units: withShipped(baseUnits, pack.units.units.filter((u) => keep(u.id))) }, null, 2));
      } else if (only !== null && name === 'bindings.json') {
        derived = true;
        const baseBindings = priorJson<SkinBindingsV0>(prior)?.bindings ?? {};
        bytes = new TextEncoder().encode(JSON.stringify({ ...pack.bindings, bindings: { ...baseBindings, ...Object.fromEntries(Object.entries(pack.bindings.bindings).filter(([id]) => keep(id))) } }, null, 2));
      }
      addFile({ pack: pack.name, path: name, bytes, ...(derived ? { derived: true } : {}) });
      coreRefs.push(`${pack.name}:${name}`);
    }
  }
  for (const pack of propPacks) {
    for (const name of ['pack.json', 'props.json']) { addFile({ pack: pack.name, path: name, bytes: rd(join(pack.dir, name)) }); coreRefs.push(`${pack.name}:${name}`); }
  }
  groups.push({ id: 'core', kind: 'core', files: coreRefs });
  for (const plan of unitPlans) {
    groups.push({ id: plan.groupId, kind: 'unit', lod: 'game', files: [...(unitFiles.get(plan.groupId) ?? [])] });
    if (closeupOf.get(plan.id) === true) groups.push({ id: plan.closeupId, kind: 'closeup', lod: 'close', optional: true, files: [...(unitFiles.get(plan.closeupId) ?? [])] });
  }
  // a prop group is a `unit` group to the downloader (fetched whole when the map needs the template); its index entry carries the `family` the provider dedupes textures on
  for (const plan of propPlans) groups.push({ id: plan.groupId, kind: 'unit', lod: 'game', files: [...(unitFiles.get(plan.groupId) ?? [])] });
  if (o.audio !== null) {
    const packName = basename(o.audio);
    const refs: string[] = [];
    const walk = (dir: string, rel: string): void => {
      for (const name of readdirSync(dir).sort()) {
        const full = join(dir, name);
        const r = rel === '' ? name : `${rel}/${name}`;
        if (statSync(full).isDirectory()) walk(full, r);
        else { addFile({ pack: packName, path: r, bytes: rd(full) }); refs.push(`${packName}:${r}`); }
      }
    };
    walk(o.audio, '');
    groups.push({ id: 'audio:u2050', kind: 'audio', files: refs });
  }

  // 4. the index, then the files
  const codecs: Record<string, string> = {};
  for (const [cls, label] of [['color', 'color'], ['normal', 'normal'], ['attrib', 'attrib']] as [TextureClass, string][]) {
    const s = resolveAll(o.config, '*', 'game')[cls];
    const c = resolveAll(o.config, '*', 'closeup')[cls];
    codecs[`game.${label}`] = `${s.codec}${s.codec === 'source' ? '' : ` q${s.quality}`}`;
    codecs[`closeup.${label}`] = `${c.codec}${c.codec === 'source' ? '' : ` q${c.quality}`}`;
  }
  let index = buildContentIndex({
    game: o.game, version: o.version, engine: o.engine, files: [...files.values()], groups, units,
    build: { gltfpack: o.packer.gltfpackVersion, tool: 'tools/ship', ...(only !== null ? { only: [...only].join(',') } : {}) },
  });
  if (base !== null) {
    if (o.layout !== 'hashed') throw new Error('--base needs the hashed layout');
    index = mergeBase(index, base);
  }
  let dropped: Dropped[] = [];
  const rewritten = new Map<string, Uint8Array>();
  if (o.reachable !== undefined) {
    const inMemory = new Map([...files.values()].map((f) => [sha256(f.bytes), f.bytes]));
    const trimmed = trimIndex(index, o.reachable, (hash) => inMemory.get(hash) ?? rd(join(o.base ?? '', 'c', hash)));
    index = trimmed.index;
    dropped = trimmed.dropped;
    for (const [hash, bytes] of trimmed.written) rewritten.set(hash, bytes);
    for (const d of dropped) o.log(`  left out, nothing can show it: ${d.units.join(' ')} (${((d.bytes + d.closeupBytes) / 1e6).toFixed(1)} MB with its close-up)`);
  }
  // what the index names; the files of dropped art are not written
  const listed = Object.values(index.packs).flatMap((pf) => Object.values(pf));
  const hashes = new Set(listed.map((f) => f.hash));
  mkdirSync(o.out, { recursive: true });
  const indexText = `${JSON.stringify(index, null, 2)}\n`;
  const indexPath = join(o.out, 'index.json');
  if (o.layout === 'hashed') {
    mkdirSync(join(o.out, 'c'), { recursive: true });
    mkdirSync(join(o.out, 'indexes'), { recursive: true });
    for (const f of [...files.values()].map((x) => x.bytes).concat([...rewritten.values()])) {
      const hash = sha256(f);
      const target = join(o.out, 'c', hash);
      if (hashes.has(hash) && !existsSync(target)) writeFileSync(target, f);
    }
    if (o.base !== undefined) {
      // the base's files, as hard links (a content server refuses a symbolic link that leaves its directory; a `c/` file is never written in place, so the link
      // cannot change the base), copied only across file systems
      for (const f of listed) {
        const target = join(o.out, 'c', f.hash);
        if (existsSync(target)) continue;
        const from = realpathSync(resolve(o.base, 'c', f.hash));
        try { linkSync(from, target); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'EXDEV') copyFileSync(from, target); else throw e; }
      }
    }
    writeFileSync(join(o.out, 'indexes', `${o.version}.json`), indexText);
    writeFileSync(indexPath, indexText);
  } else {
    for (const f of files.values()) {
      const entry = index.packs[f.pack]?.[f.path];
      if (entry === undefined) continue;
      const target = join(o.out, f.pack, f.path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, rewritten.get(entry.hash) ?? f.bytes);
    }
    writeFileSync(indexPath, indexText);
  }

  // 5. the report
  const sum = (ids: string[]): number => {
    const distinct = new Map<string, number>();
    for (const id of ids) for (const ref of index.groups[id]?.files ?? []) { const sp = ref.indexOf(':'); const f = index.packs[ref.slice(0, sp)]?.[ref.slice(sp + 1)]; if (f !== undefined) distinct.set(f.hash, f.size); }
    return [...distinct.values()].reduce((a, b) => a + b, 0);
  };
  const ofKind = (k: string): string[] => Object.entries(index.groups).filter(([, g]) => g.kind === k).map(([id]) => id);
  const perFaction: Report['sizes']['perFaction'] = {};
  for (const pack of packs) {
    const mine = unitPlans.filter((p) => p.pack === pack);
    if (mine.length === 0) continue;
    perFaction[pack.name] = {
      units: mine.length,
      game: sum(['core', ...mine.map((p) => p.groupId)]),
      closeup: sum(mine.filter((p) => closeupOf.get(p.id) === true).map((p) => p.closeupId)),
    };
  }
  const bytesOfUnit = unitPlans.map((p) => ({ unit: p.id, bytes: index.groups[p.groupId]?.bytes ?? 0 })).sort((a, b) => b.bytes - a.bytes).slice(0, 8);
  const report: Report = {
    version: o.version,
    generatedMs: Date.now() - t0,
    models: { packed: stats.packed, fromCache: stats.fromCache, gltfpackSeconds: Math.round(stats.gltfpackMs / 100) / 10 },
    textures: { etc1s: stats.etc1s, uastc: stats.uastc, source: stats.source, files: stats.files },
    sizes: {
      gameSet: sum(['core', ...ofKind('unit')]),
      props: sum(Object.keys(index.groups).filter((id) => id.startsWith('prop:'))),
      closeupSet: sum(ofKind('closeup')),
      audio: sum(ofKind('audio')),
      total: sum(Object.keys(index.groups)),
      perFaction,
      sourceBytes,
    },
    largestUnits: bytesOfUnit,
    dropped,
    codecs,
  };
  writeFileSync(join(o.out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  void dec;
  return { indexPath, version: o.version, report };
}

/**
 * The new index over a base release (`--base`): every pack file, group and unit of the base that the new build does not ship is kept, and the `core` group holds both cores
 * (the base's packs keep their pack.json, units.json and bindings.json). A pack file both name keeps the new build's bytes. Pure; validated before it is returned.
 */
export function mergeBase(next: ContentIndexV0, base: ContentIndexV0): ContentIndexV0 {
  const packs: ContentIndexV0['packs'] = {};
  for (const [p, files] of Object.entries(base.packs)) packs[p] = { ...files };
  for (const [p, files] of Object.entries(next.packs)) packs[p] = { ...(packs[p] ?? {}), ...files };
  const groups: ContentIndexV0['groups'] = { ...base.groups };
  for (const [id, g] of Object.entries(next.groups)) groups[id] = g;
  const coreFiles = [...new Set([...(base.groups['core']?.files ?? []), ...(next.groups['core']?.files ?? [])])].sort();
  const coreBytes = new Map<string, number>();
  for (const ref of coreFiles) { const i = ref.indexOf(':'); const f = packs[ref.slice(0, i)]?.[ref.slice(i + 1)]; if (f !== undefined) coreBytes.set(f.hash, f.size); }
  groups['core'] = { kind: 'core', bytes: [...coreBytes.values()].reduce((a, b) => a + b, 0), files: coreFiles };
  const units = { ...base.units, ...next.units };
  const merged: ContentIndexV0 = { ...next, packs, groups: Object.fromEntries(Object.entries(groups).sort(([a], [b]) => (a < b ? -1 : 1))), units: Object.fromEntries(Object.entries(units).sort(([a], [b]) => (a < b ? -1 : 1))) };
  const v = validateContentIndex(merged);
  if (!v.ok) throw new Error(`the merged index is invalid:\n${v.errors.slice(0, 8).map((e) => `  ${e.path}: ${e.message}`).join('\n')}`);
  return merged;
}
