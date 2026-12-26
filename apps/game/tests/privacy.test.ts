// TP-D5 (docs/plans/two-paths.md 5.1 "What is never sent anywhere"): the code that touches the player's copy and the converted install never reaches the network. A source scan, because a
// network call here would be invisible to every other test; the browser network log of the whole intake (gate TP2 item 4) is the real proof.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative as nodeRelative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
/** Repo-relative path with `/` separators on every OS. */
const relative = (from: string, to: string): string => nodeRelative(from, to).split(sep).join('/');

const repo = fileURLToPath(new URL('../../..', import.meta.url));

/** Every place that reads the copy, writes the install or draws the intake. `dev/` (the dev data endpoint and the QA seam) is deliberately not here: it is dev-server code. */
const SCANNED: readonly string[] = [
  'packages/importer/src',
  'packages/client/src/store',
  'packages/client/src/save',
  'apps/game/src/save',
  'packages/client/src/install',
  'packages/client/src/worker/installWorker.ts',
  'apps/game/src/intake',
  'apps/game/src/data/storeGameData.ts',
  'apps/game/src/games/zhStore.ts',
];

/** The APIs that can send data out. `fetch` only counts as a call (`fetch(` or `.fetch(`), so a word in a message is not a hit. */
export const FORBIDDEN: readonly { name: string; re: RegExp }[] = [
  { name: 'fetch', re: /(^|[^\w$])fetch\s*\(/ },
  { name: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
  { name: 'sendBeacon', re: /\bsendBeacon\b/ },
  { name: 'WebSocket', re: /\bWebSocket\b/ },
  { name: 'EventSource', re: /\bEventSource\b/ },
  { name: 'importScripts', re: /\bimportScripts\b/ },
  { name: 'new Image().src', re: /new Image\(\)/ },
  { name: 'dynamic import of a URL', re: /import\(\s*['"`]https?:/ },
];

function files(path: string): string[] {
  const full = join(repo, path);
  if (statSync(full).isFile()) return [full];
  return readdirSync(full, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(path, e.name)) : /\.(ts|css)$/.test(e.name) ? [join(full, e.name)] : []));
}

/** Source with comments removed (line and block), so the explanation of a rule is not a violation of it. String contents stay: a URL in a string is a hit. */
export function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

export function violations(src: string): string[] {
  const code = stripComments(src);
  return FORBIDDEN.filter((f) => f.re.test(code)).map((f) => f.name);
}

describe('privacy: the importer, the store and the intake never use the network', () => {
  const all = SCANNED.flatMap(files);

  it('scans a real set of files', () => {
    expect(all.length).toBeGreaterThan(40);
    for (const must of ['packages/importer/src/source/detect.ts', 'packages/client/src/store/handleStore.ts', 'packages/client/src/install/installAll.ts', 'apps/game/src/intake/intake.ts']) {
      expect(all.map((f) => relative(repo, f))).toContain(must);
    }
  });

  it('none of them calls fetch, XMLHttpRequest, sendBeacon, WebSocket or EventSource', () => {
    const hits = all.map((f) => ({ f: relative(repo, f), v: violations(readFileSync(f, 'utf8')) })).filter((x) => x.v.length > 0);
    expect(hits).toEqual([]);
  });

  it('the scanner itself sees each forbidden call (so "no hits" means something)', () => {
    expect(violations("await fetch('/x');")).toEqual(['fetch']);
    expect(violations('const r = await window.fetch(url);')).toEqual(['fetch']);
    expect(violations('new XMLHttpRequest()')).toEqual(['XMLHttpRequest']);
    expect(violations('navigator.sendBeacon(u, d)')).toEqual(['sendBeacon']);
    expect(violations("new WebSocket('wss://x')")).toEqual(['WebSocket']);
    expect(violations('// fetch(x) is not used here\n/* new WebSocket */ const a = 1;')).toEqual([]);
    expect(violations("throw new Error('fetching is not done here')")).toEqual([]);
  });

  it('the production build has no route that accepts data: the dev plugins and the QA seam are dev-server code only', () => {
    const config = readFileSync(join(repo, 'apps/game/vite.config.ts'), 'utf8');
    expect(config).toMatch(/command === 'serve' \? \[\.\.\.\(privateBuild \? \[devDataPlugin\(\)\] : \[\]\), overlayStorePlugin\(repoRoot\), reportStorePlugin\(repoRoot\), qaLibraryPlugin\(repoRoot\)\]/);
    const target = readFileSync(join(repo, 'packages/client/src/store/target.ts'), 'utf8');
    expect(target).toMatch(/if \(!import\.meta\.env\.DEV\) throw/);
  });

  it('the Content-Security-Policy plan is documented and names the directives', () => {
    const doc = readFileSync(join(repo, 'docs/formats/install-store.md'), 'utf8');
    for (const d of ["default-src 'self'", "connect-src 'self'", "img-src 'self' blob: data:", "media-src 'self' blob:"]) expect(doc).toContain(d);
  });
});

// The mod app (docs/plans/mod-app.md WP-C, TP-D5): the page and its model call out to nothing. The one file that fetches is the dev store's client, and only
// relative same-origin URLs (`/__gen/mods/`, `/__gen/overlays/status`); no absolute URL appears anywhere in either tree.
describe('privacy: the mod app and its model never use the network', () => {
  const modFiles = ['apps/game/src/mod', 'packages/client/src/mods'].flatMap(files);
  const DEV_STORE = join(repo, 'packages/client/src/mods/devModStore.ts');
  /** The SVG namespace is an XML name, not an address: the icon helper passes it to createElementNS. */
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const absoluteUrls = (src: string): string[] => [...stripComments(src).replaceAll(SVG_NS, '').matchAll(/\b(?:https?|wss?):\/\/[^\s'"`)]*/gi)].map((m) => m[0]);

  it('scans a real set of files', () => {
    expect(modFiles.length).toBeGreaterThan(30);
    for (const must of ['apps/game/src/mod/main.ts', 'apps/game/src/mod/session.ts', 'apps/game/src/mod/mod.css', 'packages/client/src/mods/edits.ts', 'packages/client/src/mods/devModStore.ts']) {
      expect(modFiles.map((f) => relative(repo, f))).toContain(must);
    }
  });

  it('none of them but the dev store calls fetch, XMLHttpRequest, sendBeacon, WebSocket or EventSource', () => {
    const hits = modFiles.filter((f) => f !== DEV_STORE).map((f) => ({ f: relative(repo, f), v: violations(readFileSync(f, 'utf8')) })).filter((x) => x.v.length > 0);
    expect(hits).toEqual([]);
  });

  it('the dev store fetches, and only relative same-origin paths', () => {
    const src = readFileSync(DEV_STORE, 'utf8');
    expect(violations(src)).toEqual(['fetch']);
    expect(src).toMatch(/MODS_ENDPOINT = '\/__gen\/mods\/'/);
    expect(src).toMatch(/MODS_STATUS_ENDPOINT = '\/__gen\/overlays\/status'/);
  });

  it('no absolute URL appears in the mod app or its model (the scanner sees one when it is there)', () => {
    const hits = modFiles.map((f) => ({ f: relative(repo, f), u: absoluteUrls(readFileSync(f, 'utf8')) })).filter((x) => x.u.length > 0);
    expect(hits).toEqual([]);
    expect(absoluteUrls("const u = 'https://fonts.googleapis.com/css2?family=Oxanium';")).toEqual(['https://fonts.googleapis.com/css2?family=Oxanium']);
    expect(absoluteUrls(`@import url(http://x.test/a.css);\nconst ns = '${SVG_NS}';`)).toEqual(['http://x.test/a.css']);
  });
});
