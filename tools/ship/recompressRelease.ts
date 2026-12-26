// `ship recompress`: a new release from a shipped one, with every KTX2 texture re-packed losslessly (recompress.ts). A texture is named by its bytes and a model names its
// textures, so a smaller texture is a new name, its models are rewritten to it and the index follows. Everything else is hard-linked from the base release, which is only read.
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { validateContentIndex } from '@threat-command/packs';
import type { ContentIndexV0 } from '@threat-command/packs';
import { parseGlb, sha256, writeGlb } from './glb';
import { recompressKtx2 } from './recompress';

export interface RecompressResult { version: string; textures: number; models: number; before: number; after: number }

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** Bytes of every distinct file a release names. */
const releaseBytes = (index: ContentIndexV0): number => {
  const seen = new Map<string, number>();
  for (const files of Object.values(index.packs)) for (const f of Object.values(files)) seen.set(f.hash, f.size);
  return [...seen.values()].reduce((a, b) => a + b, 0);
};

/** Textures packed at once; each is one thread of Node's pool (UV_THREADPOOL_SIZE, 4 unless set). */
export const RECOMPRESS_JOBS = 6;

export async function recompressRelease(base: string, out: string, version: string, log: (line: string) => void = () => {}, jobs = RECOMPRESS_JOBS): Promise<RecompressResult> {
  if (resolve(base) === resolve(out)) throw new Error('recompress writes a new directory; --out must not be the base release');
  const index = JSON.parse(readFileSync(join(base, 'index.json'), 'utf8')) as ContentIndexV0;
  if (index.version === version) throw new Error(`the base release is already ${version}; a release needs its own version`);
  const before = releaseBytes(index);
  mkdirSync(join(out, 'c'), { recursive: true });
  mkdirSync(join(out, 'indexes'), { recursive: true });
  const write = (bytes: Uint8Array): string => {
    const hash = sha256(bytes);
    if (!existsSync(join(out, 'c', hash))) writeFileSync(join(out, 'c', hash), bytes);
    return hash;
  };

  const renamedKeys = new Map<string, string>(); // 'pack:path' of a texture to its new 'pack:path'
  const textures = new Map<string, { hash: string; size: number; name: string }>(); // by old hash, those that got smaller
  const queue = [...new Set(Object.values(index.packs).flatMap((files) => Object.entries(files).filter(([path]) => path.endsWith('.ktx2')).map(([, f]) => f.hash)))];
  let next = 0;
  let changedModels = 0;
  await Promise.all(Array.from({ length: jobs }, async () => {
    while (next < queue.length) {
      const old = queue[next++] as string;
      const bytes = new Uint8Array(readFileSync(join(base, 'c', old)));
      const packed = await recompressKtx2(bytes);
      if (packed !== bytes) { const hash = write(packed); textures.set(old, { hash, size: packed.length, name: `${hash.slice(0, 16)}.ktx2` }); }
      if (next % 250 === 0) log(`  ${next}/${queue.length} textures`);
    }
  }));

  for (const [pack, files] of Object.entries(index.packs)) {
    const names = new Map<string, string>(); // old file name to new, within this pack
    for (const [path, f] of Object.entries(files)) {
      if (!path.endsWith('.ktx2')) continue;
      const done = textures.get(f.hash);
      if (done === undefined) continue;
      const renamed = `${path.slice(0, path.lastIndexOf('/') + 1)}${done.name}`;
      delete files[path];
      files[renamed] = { ...f, hash: done.hash, size: done.size };
      names.set(baseName(path), done.name);
      renamedKeys.set(`${pack}:${path}`, `${pack}:${renamed}`);
    }
    for (const [path, f] of Object.entries(files)) {
      if (!path.endsWith('.glb') || names.size === 0) continue;
      const glb = parseGlb(new Uint8Array(readFileSync(join(base, 'c', f.hash))));
      let touched = false;
      for (const image of glb.json.images ?? []) {
        const uri = image.uri;
        const next = uri === undefined ? undefined : names.get(baseName(uri));
        if (uri === undefined || next === undefined) continue;
        image.uri = `${uri.slice(0, uri.lastIndexOf('/') + 1)}${next}`;
        touched = true;
      }
      if (!touched) continue;
      const bytes = writeGlb(glb.json, glb.bin);
      files[path] = { ...f, hash: write(bytes), size: bytes.length };
      changedModels++;
    }
  }

  for (const group of Object.values(index.groups)) {
    group.files = group.files.map((k) => renamedKeys.get(k) ?? k);
    group.bytes = group.files.reduce((a, k) => {
      const i = k.indexOf(':');
      return a + (index.packs[k.slice(0, i)]?.[k.slice(i + 1)]?.size ?? 0);
    }, 0);
  }
  for (const files of Object.values(index.packs)) {
    for (const f of Object.values(files)) {
      const to = join(out, 'c', f.hash);
      if (existsSync(to)) continue;
      const from = join(base, 'c', f.hash);
      try { linkSync(from, to); } catch { copyFileSync(from, to); }
    }
  }
  index.version = version;
  const v = validateContentIndex(index);
  if (!v.ok) throw new Error(`the recompressed index is invalid: ${v.errors.slice(0, 5).map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  const text = JSON.stringify(index);
  writeFileSync(join(out, 'indexes', `${version}.json`), text);
  writeFileSync(join(out, 'index.json'), text);
  return { version, textures: textures.size, models: changedModels, before, after: releaseBytes(index) };
}
