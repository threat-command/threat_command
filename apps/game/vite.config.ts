import { defineConfig } from 'vite';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize, resolve } from 'node:path';
import type { Connect, Plugin } from 'vite';
import { devDataPlugin } from '../../packages/client/src/dev/devDataPlugin.ts';
import { overlayStorePlugin } from '../../packages/client/src/dev/overlayStorePlugin.ts';
import { reportSettingsFromEnv } from './report-env.ts';
import { retryImportsPlugin } from './retry-imports.ts';
import { reportStorePlugin } from '../../packages/client/src/dev/reportStorePlugin.ts';
import { importerBuildPlugin } from '../../packages/client/src/dev/importerBuildPlugin.ts';
import { simVersionPlugin } from '../../packages/client/src/dev/simVersionPlugin.ts';
import { qaLibraryPlugin } from '../../packages/client/src/dev/qaLibraryPlugin.ts';
import { decodersPlugin } from '../../packages/client/src/dev/decodersPlugin.ts';
import { contentServePlugin } from '../../packages/client/src/dev/contentServePlugin.ts';

// Host and port come from the package.json scripts (port block: infra/port-registry.json), as in the viewer.
// strictPort: never drift to another port.
// GEN_GAME_PUBLIC_HOST names the Tailscale front door; set, hot reload is off for the same reason as the viewer
// (its websocket cannot reach both the loopback and the tailnet page through one port).
// The shared dev data plugin from @threat-command/client (decision D7) serves GEN_ZH_DATA read-only, for `vite serve` only.
// Milestone 7 (decision M7-D7): the tuning preset store is a SEPARATE opt-in plugin, on only when GEN_OVERLAY_DIR names a directory
// outside the install and the repo; it is the only write path, and the data plugin stays read-only.
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const publicHost = process.env.GEN_GAME_PUBLIC_HOST;
const privateBuild = process.env.GEN_PRIVATE_BUILD === '1';

/** The checkout's commit for the issue reporter's build id (`__GEN_BUILD__`); a source tree that is not a checkout reports no sha. */
function buildInfo(root: string): { id: string; gitSha: string | null; dirty: boolean | null; builtAt: string } {
  const builtAt = new Date().toISOString();
  try {
    const run = (args: string[]): string => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const gitSha = run(['rev-parse', '--short=10', 'HEAD']);
    const dirty = run(['status', '--porcelain', '--untracked-files=no']) !== '';
    return { id: `${gitSha}${dirty ? '+dirty' : ''}`, gitSha, dirty, builtAt };
  } catch {
    return { id: 'unknown', gitSha: null, dirty: null, builtAt };
  }
}

/**
 * The 2050 open map for a dev game (docs/plans/base-shield.md "Running the open map"): `?game=2050&openmap=1` reads the ruleset's files from `/__gen/open-pack/<path>`, which this serves from the
 * open-map variant of the pack (`npm run content -- open-pack`; built on the first request into a temp folder, or the folder `GEN_OPEN_PACK` names). The dev server only: a build has no such route.
 */
function openPackPlugin(root: string): Plugin {
  const PREFIX = '/__gen/open-pack/';
  let dir: string | undefined = process.env.GEN_OPEN_PACK === undefined ? undefined : join(process.env.GEN_OPEN_PACK, 'content/packs/u2050-rules');
  return {
    name: 'gen-open-pack',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0] ?? '';
        if (!url.startsWith(PREFIX)) return next();
        const rest = url.slice(PREFIX.length);
        if (!/^[A-Za-z0-9_./-]+\.json$/.test(rest) || normalize(rest).startsWith('..') || rest.includes('..')) { res.statusCode = 404; res.end('not an open-pack path'); return; }
        try {
          if (dir === undefined) {
            const out = mkdtempSync(join(tmpdir(), 'gen-open-pack-'));
            execFileSync(process.execPath, ['--import', 'tsx', join(root, 'tools/content/content.ts'), 'open-pack', '--out', out], { cwd: root, stdio: 'pipe' });
            dir = join(out, 'content/packs/u2050-rules');
          }
          // a file the open variant does not regenerate (the art bindings) is the committed one
          let file = join(dir, rest);
          if (!existsSync(file)) file = join(root, 'content/packs/u2050-rules', rest);
          if (!existsSync(file)) { res.statusCode = 404; res.end('no such file'); return; }
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(readFileSync(file));
        } catch (e) { res.statusCode = 500; res.end(String(e)); }
      });
    },
  };
}

/**
 * `vite preview` answers any unknown path with index.html and 200, a build file under /assets/ included. A page left open across a deploy asks for files the new build no longer has, and only a 404
 * makes that load fail at once, so the page can offer Reload (src/boot/staleBuild.ts). The dev server does the same, and the game service falls back to it when a build fails
 * (scripts/game-service.sh), with such a page still open. Page routes keep the fallback.
 */
function missingAssetPlugin(): Plugin {
  const notFound = (root: string): Connect.NextHandleFunction => (req, res, next) => {
    const path = (req.url ?? '').split('?')[0] ?? '';
    if (!path.startsWith('/assets/')) return next();
    const file = join(root, normalize(path));
    if (existsSync(file) && statSync(file).isFile()) return next();
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain');
    res.end('not found');
  };
  return {
    name: 'gen-missing-asset',
    configureServer(server) { server.middlewares.use(notFound(server.config.root)); },
    configurePreviewServer(server) { server.middlewares.use(notFound(resolve(server.config.root, server.config.build.outDir))); },
  };
}

type ChunkContext = { getModuleInfo: (id: string) => { importedIds: readonly string[] } | null };

/** Whether a module loads Babylon by its static imports, its own or those of what it imports. */
function reachesBabylon(id: string, ctx: ChunkContext): boolean {
  const seen = new Set([id]);
  for (const m of seen) {
    if (/@babylonjs[\\/]/.test(m)) return true;
    for (const next of ctx.getModuleInfo(m)?.importedIds ?? []) seen.add(next);
  }
  return false;
}

/** Babylon 9 ships ~250 tiny `*.pure` and shader modules; unbundled they were ~520 requests before the first paint (each a round trip on the tailnet).
 *  Two chunks instead: the engine with every shader (the WGSL set cannot be split off: core imports one of its modules statically, which made a cycle), and the glTF loaders. */
const BABYLON_GROUPS = [
  { name: 'babylon-loaders', test: /@babylonjs[\\/]loaders/, priority: 20 },
  { name: 'babylon', test: /@babylonjs[\\/]core/, priority: 10 },
  // Our own modules that several later loads share came out one small chunk each once the core download loaded beside the page (69 scripts at start, buildBundle.test.ts allows 59). Those the same
  // pages load go together, and a group under 20 kB joins its nearest neighbour. Left out, because the merging would hand them to a page that must not load them: the importer, and
  // whatever reaches Babylon (the mod page has none).
  {
    name: (id: string, ctx: ChunkContext) => (reachesBabylon(id, ctx) ? null : 'shared'),
    test: /[\\/](?:apps[\\/]game|packages[\\/](?!importer)[\w-]+)[\\/]src[\\/]/, minShareCount: 2, entriesAware: true, entriesAwareMergeThreshold: 20_000, priority: 5,
  },
];

export default defineConfig(({ command }) => ({
  // __GEN_SERVER_INSTALL__: the "play from this server's install" path (packages/client/src/data/serverInstall.ts). Off in a public build; a private build (the
  // dev and static-hosting services, scripts/game-service.sh) sets GEN_PRIVATE_BUILD=1. The data plugin below follows the same switch.
  define: { __GEN_BUILD__: JSON.stringify(buildInfo(repoRoot)), __GEN_REPORT__: JSON.stringify(reportSettingsFromEnv(process.env)), __GEN_SERVER_INSTALL__: JSON.stringify(privateBuild) },
  server: {
    host: '127.0.0.1',
    strictPort: true,
    ...(publicHost ? { allowedHosts: [publicHost], hmr: false } : {}),
  },
  preview: { host: '127.0.0.1', strictPort: true, ...(publicHost ? { allowedHosts: [publicHost] } : {}) },
  // Babylon core is one large chunk; the game is a local tool, not a page-weight problem.
  // Two pages (decision MOD-D1): the game, and the mod app (`mod.html`), which shares the game's origin and loads none of its 3D or sim code.
  build: {
    target: 'es2023', sourcemap: true, chunkSizeWarningLimit: 7000,
    // keepNames: a save names the sim's classes by `Class.name` (packages/sim/src/persist/registry.ts), which minifying would rename or empty
    rollupOptions: { input: { main: fileURLToPath(new URL('./index.html', import.meta.url)), mod: fileURLToPath(new URL('./mod.html', import.meta.url)) }, output: { keepNames: true, codeSplitting: { includeDependenciesRecursively: false, groups: BABYLON_GROUPS } } },
  },
  worker: { format: 'es', plugins: () => [simVersionPlugin(repoRoot), retryImportsPlugin()], rollupOptions: { output: { keepNames: true } } },
  // `virtual:gen-importer-build` (the load cache's importer version) is wanted by both the dev server and the build
  // retryImportsPlugin (retry-imports.ts): an import() cut off by the connection can be asked for again without a reload
  // decodersPlugin: our own meshopt and KTX2 decoders (DS-2). contentServePlugin: the shipped 2050 content, read-only, dev server and preview only (DS-3).
  // simVersionPlugin: `virtual:gen-sim-version`, the sim build a save's checkpoint belongs to (save/load stage 2); the worker's imports need it in `worker.plugins` too
  plugins: [importerBuildPlugin(repoRoot), simVersionPlugin(repoRoot), decodersPlugin(), contentServePlugin(repoRoot), openPackPlugin(repoRoot), missingAssetPlugin(), retryImportsPlugin(), ...(command === 'serve' ? [...(privateBuild ? [devDataPlugin()] : []), overlayStorePlugin(repoRoot), reportStorePlugin(repoRoot), qaLibraryPlugin(repoRoot)] : [])].filter((p) => p !== null),
}));
