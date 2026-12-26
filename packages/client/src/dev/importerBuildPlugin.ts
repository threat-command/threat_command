// Vite plugin (dev server AND build): the virtual module `virtual:gen-importer-build`, whose default export is a hash of every file that decides what the
// importer produces. The load cache (packages/client/src/cache) puts it in its namespace, so editing the importer, the file readers, the pack
// schemas or the cache code itself makes the next load a cold one instead of serving data a changed importer would no longer make.
// Node-only code: nothing in the browser bundle imports this file.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

export const IMPORTER_BUILD_ID = 'virtual:gen-importer-build';
const RESOLVED = '\0' + IMPORTER_BUILD_ID;

/** Directories (relative to the repo) whose files decide the cached data. Tests live elsewhere and do not count. */
export const IMPORTER_BUILD_DIRS: readonly string[] = [
  'packages/importer/src', 'packages/formats/src', 'packages/packs/src', 'packages/client/src/cache', 'packages/client/src/worker', 'packages/client/src/data',
];
/** Single files outside those directories that also decide it. */
export const IMPORTER_BUILD_FILES: readonly string[] = ['apps/game/src/data/rulesWorker.ts', 'package-lock.json'];

function listFiles(dir: string, out: string[]): void {
  let names: string[];
  try { names = readdirSync(dir); } catch { return; }
  for (const n of names.sort()) {
    const full = join(dir, n);
    const st = statSync(full);
    if (st.isDirectory()) listFiles(full, out);
    else if (/\.(ts|json)$/.test(n)) out.push(full);
  }
}

const digests = new Map<string, { mtimeMs: number; size: number; hex: string }>();

/** Content hash of the importer build. Files are re-read only when their size or modification time changed since the last call. */
export function importerBuildHash(repoRoot: string): string {
  const files: string[] = [];
  for (const d of IMPORTER_BUILD_DIRS) listFiles(join(repoRoot, d), files);
  for (const f of IMPORTER_BUILD_FILES) files.push(join(repoRoot, f));
  const all = createHash('sha256');
  for (const f of files) {
    let st;
    try { st = statSync(f); } catch { continue; }
    const known = digests.get(f);
    let hex: string;
    if (known && known.mtimeMs === st.mtimeMs && known.size === st.size) hex = known.hex;
    else {
      hex = createHash('sha256').update(readFileSync(f)).digest('hex');
      digests.set(f, { mtimeMs: st.mtimeMs, size: st.size, hex });
    }
    all.update(relative(repoRoot, f).split(sep).join('/')).update('\0').update(hex).update('\0');
  }
  return all.digest('hex').slice(0, 16);
}

export function importerBuildPlugin(repoRoot: string): Plugin {
  const roots = IMPORTER_BUILD_DIRS.map((d) => join(repoRoot, d) + sep);
  const singles = new Set(IMPORTER_BUILD_FILES.map((f) => join(repoRoot, f)));
  return {
    name: 'gen-importer-build',
    resolveId(id) { return id === IMPORTER_BUILD_ID ? RESOLVED : null; },
    load(id) { return id === RESOLVED ? `export default ${JSON.stringify(importerBuildHash(repoRoot))};` : null; },
    configureServer(server) {
      // an edit under the watched directories makes the module stale: the next page load asks for it again and gets the new hash
      const touch = (file: string): void => {
        if (!singles.has(file) && !roots.some((r) => file.startsWith(r))) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (mod) server.moduleGraph.invalidateModule(mod);
      };
      server.watcher.on('change', touch).on('add', touch).on('unlink', touch);
    },
  };
}
