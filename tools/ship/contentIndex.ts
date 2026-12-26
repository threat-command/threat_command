// Building and checking a gen.content-index/0 (packages/packs/src/contentIndex.ts has the types and the validator the game uses).
import { CONTENT_INDEX_SCHEMA, makeRef, splitRef, validateContentIndex } from '@threat-command/packs';
import type { ContentGroupKind, ContentGroupV0, ContentIndexV0, ContentUnitV0 } from '@threat-command/packs';
import { parseGlb, sha256 } from './glb';

/** One file about to be shipped: where it belongs and its bytes. */
export interface ShipFile {
  pack: string;
  path: string;
  bytes: Uint8Array;
  derived?: boolean;
}

export interface GroupSpec {
  id: string;
  kind: ContentGroupKind;
  lod?: 'game' | 'close';
  optional?: boolean;
  /** "pack:path" */
  files: string[];
}

export interface IndexInput {
  game: string;
  version: string;
  engine: string;
  files: ShipFile[];
  groups: GroupSpec[];
  units: Record<string, ContentUnitV0>;
  build?: Record<string, string>;
}

/** Builds the index. A file two packs hold with identical bytes has one hash: that is how the store dedupes. */
export function buildContentIndex(input: IndexInput): ContentIndexV0 {
  const packs: ContentIndexV0['packs'] = {};
  const sizes = new Map<string, number>();
  const groupOfRef = new Map<string, string>();
  for (const g of input.groups) for (const ref of g.files) if (!groupOfRef.has(ref)) groupOfRef.set(ref, g.id);
  for (const f of [...input.files].sort((a, b) => (a.pack + '\0' + a.path < b.pack + '\0' + b.path ? -1 : 1))) {
    const hash = sha256(f.bytes);
    const ref = makeRef(f.pack, f.path);
    const packFiles = (packs[f.pack] ??= {});
    if (packFiles[f.path] !== undefined) throw new Error(`${ref} is shipped twice`);
    const g = groupOfRef.get(ref);
    packFiles[f.path] = { hash, size: f.bytes.length, ...(g !== undefined ? { group: g } : {}), ...(f.derived === true ? { derived: true } : {}) };
    sizes.set(ref, f.bytes.length);
  }
  const hashOf = (ref: string): string => {
    const sp = splitRef(ref);
    const h = sp === null ? undefined : packs[sp[0]]?.[sp[1]]?.hash;
    if (h === undefined) throw new Error(`group names ${ref}, which is not a shipped file`);
    return h;
  };
  const groups: Record<string, ContentGroupV0> = {};
  for (const g of [...input.groups].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const distinct = new Map<string, number>();
    for (const ref of g.files) distinct.set(hashOf(ref), sizes.get(ref) ?? 0);
    groups[g.id] = {
      kind: g.kind, bytes: [...distinct.values()].reduce((a, b) => a + b, 0), files: [...new Set(g.files)].sort(),
      ...(g.lod !== undefined ? { lod: g.lod } : {}), ...(g.optional === true ? { optional: true } : {}),
    };
  }
  const index: ContentIndexV0 = {
    schema: CONTENT_INDEX_SCHEMA, game: input.game, version: input.version, engine: input.engine, packs, groups,
    units: Object.fromEntries(Object.entries(input.units).sort(([a], [b]) => (a < b ? -1 : 1))),
    ...(input.build !== undefined ? { build: input.build } : {}),
  };
  const v = validateContentIndex(index);
  if (!v.ok) throw new Error(`the content index built is invalid:\n${v.errors.slice(0, 8).map((e) => `  ${e.path}: ${e.message}`).join('\n')}`);
  return index;
}

export type ReadShipped = (pack: string, path: string) => Uint8Array;

/** "../textures/a.ktx2" read from "models/x.glb" -> "textures/a.ktx2"; null when it leaves the pack. */
function resolveFrom(file: string, ref: string): string | null {
  if (ref.startsWith('/') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(ref)) return null;
  const stack = file.split('/').slice(0, -1);
  for (const seg of ref.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { if (stack.length === 0) return null; stack.pop(); } else stack.push(seg);
  }
  return stack.join('/');
}

/**
 * Every logical path the game can ask for must be in the index: each binding's visual states, each model and animation a visual state names, each texture and team mask a
 * model names. Returns one line per path that is missing (empty = all resolve). `read` supplies a file's bytes (from the shipped directory, or from memory in a test).
 */
export function unresolvedPaths(index: ContentIndexV0, read: ReadShipped): string[] {
  const missing: string[] = [];
  const seen = new Set<string>();
  const has = (pack: string, path: string): boolean => index.packs[pack]?.[path] !== undefined;
  const need = (pack: string, path: string | null, why: string): boolean => {
    if (path === null || !has(pack, path)) { missing.push(`${pack}:${path ?? '(outside the pack)'}  <- ${why}`); return false; }
    return true;
  };
  for (const [pack, files] of Object.entries(index.packs)) {
    if (files['bindings.json'] === undefined) continue;
    const bindings = JSON.parse(new TextDecoder().decode(read(pack, 'bindings.json'))) as { bindings: Record<string, { visualStates: string }> };
    for (const [id, b] of Object.entries(bindings.bindings)) {
      if (!need(pack, b.visualStates, `binding ${id}`)) continue;
      const vs = JSON.parse(new TextDecoder().decode(read(pack, b.visualStates))) as { parts: { states: { model: string | null; animations: { asset: string }[] }[]; transitions?: { model: string | null; animations: { asset: string }[] }[] }[] };
      for (const part of vs.parts) {
        for (const st of [...part.states, ...(part.transitions ?? [])]) {
          if (st.model !== null) {
            if (need(pack, st.model, `${b.visualStates} model`)) checkModel(pack, st.model);
          }
          for (const a of st.animations) need(pack, a.asset, `${b.visualStates} animation`);
        }
      }
    }
  }
  // the map props (props.json, gen.prop-pack/0): every glb a template names, and each texture it names (a prop glb sits two folders down: models/prop/x.glb)
  for (const [pack, files] of Object.entries(index.packs)) {
    if (files['props.json'] === undefined) continue;
    const doc = JSON.parse(new TextDecoder().decode(read(pack, 'props.json'))) as { props?: Record<string, { variants?: string[]; far?: string[]; pieces?: Record<string, string[]> }> };
    for (const [id, e] of Object.entries(doc.props ?? {})) {
      for (const f of [...(e.variants ?? []), ...(e.far ?? []), ...Object.values(e.pieces ?? {}).flat()]) if (need(pack, f, `props.json ${id}`)) checkModel(pack, f);
    }
  }
  function checkModel(pack: string, path: string): void {
    const key = `${pack}:${path}`;
    if (seen.has(key)) return;
    seen.add(key);
    const glb = parseGlb(read(pack, path));
    for (const im of glb.json.images ?? []) if (im.uri !== undefined) need(pack, resolveFrom(path, decodeURIComponent(im.uri)), `${path} image`);
    for (const m of glb.json.materials ?? []) {
      const mask = m.extras?.gen?.teamMask;
      if (mask !== undefined) need(pack, mask, `${path} material ${m.name ?? '?'} teamMask`);
      const windows = m.extras?.gen?.windowMask;
      if (windows !== undefined) need(pack, windows, `${path} material ${m.name ?? '?'} windowMask`);
    }
  }
  return [...new Set(missing)];
}

/** Hash and size of every indexed file against the bytes `read` returns: the release is what the index says it is. Returns one line per mismatch. */
export function integrityProblems(index: ContentIndexV0, read: ReadShipped): string[] {
  const problems: string[] = [];
  for (const [pack, files] of Object.entries(index.packs)) {
    for (const [path, f] of Object.entries(files)) {
      let bytes: Uint8Array;
      try { bytes = read(pack, path); } catch (e) { problems.push(`${pack}:${path}: cannot read (${e instanceof Error ? e.message : String(e)})`); continue; }
      if (bytes.length !== f.size) problems.push(`${pack}:${path}: ${bytes.length} bytes, the index says ${f.size}`);
      else if (sha256(bytes) !== f.hash) problems.push(`${pack}:${path}: hash differs from the index`);
    }
  }
  return problems;
}
