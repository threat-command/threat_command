// The production bundle (docs/plans/two-paths.md 5.1, TP-D5): it has no route that takes data, none of the dev-only seams, and the importer sits in chunks that only the intake and the
// workers load. Built for real into a temp folder, so this is the shipped shape and not a reading of the source.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
let out = '';
const chunks = new Map<string, string>();

beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), 'gen-bundle-'));
  execFileSync('npx', ['vite', 'build', 'apps/game', '--outDir', out, '--emptyOutDir'], { shell: process.platform === 'win32', cwd: repo, stdio: 'pipe', maxBuffer: 64 * 1024 * 1024, timeout: 240_000, env: { ...process.env, NODE_ENV: 'production' } });
  const assets = join(out, 'assets');
  for (const f of readdirSync(assets)) if (f.endsWith('.js')) chunks.set(f, readFileSync(join(assets, f), 'utf8'));
}, 300_000);
afterAll(() => { if (out !== '') rmSync(out, { recursive: true, force: true }); });

/** Chunks a chunk loads at start (static `import ... from "./x.js"` and `import "./x.js"`); dynamic `import("./x.js")` is a later load and is not followed. */
function staticDeps(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/(?:^|[;}\s])(?:import|export)\s*(?:[^'"`;]*?\sfrom\s*)?["'`]\.\/([^"'`]+\.js)["'`]/g)) out.push(m[1] as string);
  return out;
}
function reach(entry: string): Set<string> {
  const seen = new Set([entry]);
  for (const c of seen) for (const d of staticDeps(chunks.get(c) ?? '')) if (chunks.has(d)) seen.add(d);
  return seen;
}

describe('the production bundle', () => {
  it('sends every chunk import through the retry, so one cut off by the connection can be asked for again (retry-imports.ts)', () => {
    const bare = [...chunks].filter(([, code]) => /(?<![.\w$])import\(\s*["'`]\.\.?\//.test(code)).map(([name]) => name);
    expect(bare).toEqual([]);
    expect([...chunks.values()].some((code) => code.includes('__tcI_('))).toBe(true);
  });

  it('was built, with the game chunk, the install worker and the intake as separate chunks', () => {
    const names = [...chunks.keys()];
    expect(names.some((n) => n.startsWith('app-'))).toBe(true);
    expect(names.some((n) => n.startsWith('installWorker-'))).toBe(true);
    expect(names.some((n) => n.startsWith('intake-'))).toBe(true);
  });

  it('contains no data-taking route and no dev-only seam', () => {
    for (const needle of ['__gen/qa-library', 'x-gen-qa-library-write', 'createQaLibraryHandler', 'createDataHandler', 'overlayStoreConfig', 'configureServer']) {
      const hits = [...chunks].filter(([, src]) => src.includes(needle)).map(([n]) => n);
      expect(hits, needle).toEqual([]);
    }
  });

  it('has no QA debug surface: no __game hooks, none of __game.debug (money, health, debug.damage)', () => {
    const everything = [...chunks.values()].join('\n');
    // the marker is a literal of apps/game/src/debug/qaDebug.ts, so a chunk holding the module holds it; the dev build holds it too (qaDebug.test.ts)
    for (const needle of ['gen-qa-debug-surface', 'window.__game', '__game=', 'moneyOf']) expect(everything.includes(needle), needle).toBe(false);
  });

  it('the importer is in chunks the game does not load at start: the app chunk and its static imports hold none of it', () => {
    const importerChunks = [...chunks].filter(([, src]) => src.includes('planLoadOrder') && src.includes('detectInstall')).map(([n]) => n);
    expect(importerChunks.length).toBeGreaterThan(0);
    const app = [...chunks.keys()].find((n) => n.startsWith('app-')) as string;
    const loaded = reach(app);
    expect([...loaded].filter((c) => importerChunks.includes(c))).toEqual([]);
    // something does reference them (the intake and the workers, by dynamic import or as a worker), so the reader can see the importer when it is there
    const referencers = [...chunks].filter(([n, src]) => !importerChunks.includes(n) && importerChunks.some((ic) => src.includes(ic))).map(([n]) => n);
    expect(referencers.length).toBeGreaterThan(0);
    expect(referencers.filter((n) => loaded.has(n) && n !== app)).toEqual([]);
  });

  // save/load stage 2 registers the sim's classes by `Class.name` when their modules load; a minifier that renames classes made every page and worker throw at start
  it('every chunk that registers checkpoint classes loads (the minified bundle keeps class names)', () => {
    const registering = [...chunks].filter(([, src]) => src.includes('persist: two classes are registered')).map(([n]) => n);
    expect(registering.length).toBeGreaterThanOrEqual(3);
    for (const n of registering) {
      // in a child process: a worker chunk keeps the process alive once loaded. `self` is the least a worker chunk needs to load in Node
      const script = `globalThis.self={addEventListener(){},removeEventListener(){},postMessage(){},location:{href:'http://localhost/'}};import(${JSON.stringify(pathToFileURL(join(out, 'assets', n)).href)}).then(()=>{console.log('loaded');process.exit(0)},(e)=>{console.log(String(e));process.exit(0)})`;
      const got = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 60_000 }).trim();
      expect(got, n).toBe('loaded');
    }
  });

  // "A long period when Zero Hour starts and nothing is on screen": Babylon 9 came out as ~250 tiny chunks, and the page asked for ~560 scripts before it could draw (each a round trip over the
  // tailnet). The start-up set is what the page loads for a game route: the entry, every modulepreload of index.html, their static imports, and the chunks `import('./app')` preloads
  // (the `__vite__mapDeps` list in the entry). Measured 45 with Babylon grouped (apps/game/vite.config.ts BABYLON_GROUPS), 563 without it.
  it('loads fewer than 60 scripts at start for a game route, with Babylon in at most two of them', () => {
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    const entry = /<script type="module"[^>]*src="\/assets\/([^"]+\.js)"/.exec(html)?.[1] as string;
    expect(entry).toMatch(/^main-/);
    const preloads = [...html.matchAll(/rel="modulepreload"[^>]*href="\/assets\/([^"]+\.js)"/g)].map((m) => m[1] as string);
    const appDeps = [...(/m\.f\|\|\(m\.f=\[([^\]]*)\]/.exec(chunks.get(entry) ?? '')?.[1] ?? '').matchAll(/"assets\/([^"]+\.js)"/g)].map((m) => m[1] as string);
    expect(appDeps.some((c) => c.startsWith('app-'))).toBe(true); // the list was read: it names the game chunk
    const start = new Set([entry, ...preloads, ...appDeps].flatMap((c) => [...reach(c)]));
    expect([...start].every((c) => chunks.has(c))).toBe(true);
    expect(start.size).toBeGreaterThan(20);
    expect(start.size).toBeLessThan(60);
    const babylon = [...start].filter((c) => (chunks.get(c) ?? '').includes('Babylon.js v') || (chunks.get(c) ?? '').includes('class ShaderStore'));
    expect(babylon.length).toBeGreaterThan(0);
    expect(babylon.length).toBeLessThanOrEqual(2);
    // the splash is plain HTML in the page itself: painted before any script, with nothing of the game's art or engine in it
    expect(html).toContain('id="boot-splash"');
    expect(html).toContain('data-boot-status');
  });

  // the mod app (docs/plans/mod-app.md WP-C, decision MOD-D1): a second page of the same build, served next to the game
  it('builds the mod app as its own page (dist/mod.html): its entry and what it loads at start hold neither Babylon nor the importer, and it names no outside address', () => {
    const html = readFileSync(join(out, 'mod.html'), 'utf8');
    const entry = /<script type="module"[^>]*src="\/assets\/([^"]+\.js)"/.exec(html)?.[1];
    expect(entry).toMatch(/^mod-/);
    // what loads at start: the entry, every chunk the page preloads (Vite lists the entry's static imports there) and their static imports
    const preloads = [...html.matchAll(/rel="modulepreload"[^>]*href="\/assets\/([^"]+\.js)"/g)].map((m) => m[1] as string);
    expect(preloads.length).toBeGreaterThan(3);
    const loaded = new Set([entry as string, ...preloads].flatMap((c) => [...reach(c)]));
    expect([...loaded].every((c) => chunks.has(c))).toBe(true);
    const babylon = [...chunks].filter(([, src]) => src.includes('Babylon.js v')).map(([n]) => n);
    expect(babylon.length).toBeGreaterThan(0);
    expect([...loaded].filter((c) => babylon.includes(c))).toEqual([]);
    const importer = [...chunks].filter(([, src]) => src.includes('planLoadOrder') && src.includes('detectInstall')).map(([n]) => n);
    expect([...loaded].filter((c) => importer.includes(c))).toEqual([]);
    expect(html.replaceAll('http://www.w3.org/2000/svg', '')).not.toMatch(/https?:\/\//);
  });
});
