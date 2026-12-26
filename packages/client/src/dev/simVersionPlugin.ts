// Vite plugin (dev server AND build): the virtual module `virtual:gen-sim-version`, whose default export is a hash of every file that decides how the sim plays and what
// its full-state checkpoints hold (save/load stage 2, docs/plans/save-load.md section 10). A save's checkpoint is taken only by a build with the same hash; any other build
// replays the save's log instead, so a save still loads after a change that keeps the game the same, and never restores state laid out by other code.
// Node-only code: nothing in the browser bundle imports this file. `simVersionHash` is also what the Node tools (scripts/measure-saveload.ts) pass the sim host.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

export const SIM_VERSION_ID = 'virtual:gen-sim-version';
const RESOLVED = '\0' + SIM_VERSION_ID;

/** The sim, the pack schemas and compile it reads, and the worker host (its own part of a checkpoint). Tests do not count. */
export const SIM_VERSION_DIRS: readonly string[] = ['packages/sim/src', 'packages/packs/src', 'apps/game/src/sim'];
export const SIM_VERSION_FILES: readonly string[] = ['packages/client/src/ui/endStats.ts'];

function listFiles(dir: string, out: string[]): void {
  let names: string[];
  try { names = readdirSync(dir); } catch { return; }
  for (const n of names.sort()) {
    const full = join(dir, n);
    if (statSync(full).isDirectory()) listFiles(full, out);
    else if (/\.(ts|json)$/.test(n)) out.push(full);
  }
}

/** Content hash of the sim build, 16 hex digits. */
export function simVersionHash(repoRoot: string): string {
  const files: string[] = [];
  for (const d of SIM_VERSION_DIRS) listFiles(join(repoRoot, d), files);
  for (const f of SIM_VERSION_FILES) files.push(join(repoRoot, f));
  const all = createHash('sha256');
  for (const f of files) {
    let bytes: Buffer;
    try { bytes = readFileSync(f); } catch { continue; }
    all.update(relative(repoRoot, f).split(sep).join('/')).update('\0').update(createHash('sha256').update(bytes).digest('hex')).update('\0');
  }
  return all.digest('hex').slice(0, 16);
}

export function simVersionPlugin(repoRoot: string): Plugin {
  const roots = SIM_VERSION_DIRS.map((d) => join(repoRoot, d) + sep);
  const singles = new Set(SIM_VERSION_FILES.map((f) => join(repoRoot, f)));
  return {
    name: 'gen-sim-version',
    resolveId(id) { return id === SIM_VERSION_ID ? RESOLVED : null; },
    load(id) { return id === RESOLVED ? `export default ${JSON.stringify(simVersionHash(repoRoot))};` : null; },
    configureServer(server) {
      const touch = (file: string): void => {
        if (!singles.has(file) && !roots.some((r) => file.startsWith(r))) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (mod) server.moduleGraph.invalidateModule(mod);
      };
      server.watcher.on('change', touch).on('add', touch).on('unlink', touch);
    },
  };
}
