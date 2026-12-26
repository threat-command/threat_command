// Serves a shipped content directory (the output of `npm run ship`: `index.json`, `indexes/<version>.json`, `c/<sha256>`) read-only at `/__gen/content/`, the local static
// route the game's content downloader reads (DS-3; plan 12.1 "Hosting"). It follows the hosting rules the plan sets for a real static host, so the same index and the same
// URLs work unchanged on one later:
//   * `c/<sha256>`: the file never changes under its name, so `Cache-Control: public, max-age=31536000, immutable` and the hash as the ETag;
//   * the index files: `no-cache`, so a new release is seen at once.
// Read-only: GET and HEAD only, a fixed set of path shapes (never a directory listing, never `..`), the same host check as the dev data endpoint. Node-side dev code; a build
// has no route that serves content (the plugin is registered for `serve` and `preview`).
import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { hostAllowed, parseRange, resolveInside } from './devDataPlugin.ts';

export const CONTENT_PREFIX = '/__gen/content/';

/** The shapes the endpoint serves; the rest is a 404. Exported for the tests. */
export function contentRoute(rest: string): { kind: 'blob'; hash: string } | { kind: 'index' } | null {
  if (/^c\/[0-9a-f]{64}$/.test(rest)) return { kind: 'blob', hash: rest.slice(2) };
  if (rest === 'index.json' || rest === 'report.json' || /^indexes\/[A-Za-z0-9._-]+\.json$/.test(rest)) return { kind: 'index' };
  return null;
}

export function createContentHandler(root: string, prefix = CONTENT_PREFIX, extraHosts: readonly string[] = []) {
  const extra = new Set(extraHosts.map((h) => h.toLowerCase()));
  return async function handle(req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> {
    const url = req.url ?? '';
    const qs = url.indexOf('?');
    const pathname = qs >= 0 ? url.slice(0, qs) : url;
    if (!pathname.startsWith(prefix)) return next();
    const fail = (status: number, text: string): void => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(text);
    };
    try {
      if (!hostAllowed(req, extra)) return fail(403, 'forbidden host');
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET, HEAD'); return fail(405, 'read-only'); }
      const rest = pathname.slice(prefix.length);
      const route = contentRoute(rest);
      if (route === null) return fail(404, 'not a content path');
      const file = await resolveInside(root, rest.split('/'));
      if (file === null) return fail(403, 'forbidden path');
      let st;
      try { st = await stat(file); } catch { return fail(404, 'not found'); }
      if (!st.isFile()) return fail(404, 'not a file');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (route.kind === 'blob') {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader('ETag', `"${route.hash}"`);
      } else {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
      }
      const range = parseRange(req.headers.range, st.size);
      if (range === 'invalid') { res.statusCode = 416; res.setHeader('Content-Range', `bytes */${st.size}`); res.end(); return; }
      if (range === null) {
        res.statusCode = 200;
        res.setHeader('Content-Length', String(st.size));
        if (req.method === 'HEAD' || st.size === 0) { res.end(); return; }
        createReadStream(file).pipe(res);
        return;
      }
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${st.size}`);
      res.setHeader('Content-Length', String(range.end - range.start + 1));
      if (req.method === 'HEAD') { res.end(); return; }
      createReadStream(file, { start: range.start, end: range.end }).pipe(res);
    } catch (e) {
      if (!res.headersSent) fail(500, e instanceof Error ? e.message : 'error');
      else res.destroy();
    }
  };
}

/** The content directory: `GEN_CONTENT_DIR`, else `<repo>/packs/2050-dist` when it exists, else none (the plugin is then absent). */
export function contentDir(repoRoot: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const dir = env.GEN_CONTENT_DIR ?? join(repoRoot, 'packs', '2050-dist');
  return existsSync(join(dir, 'index.json')) ? dir : null;
}

export function contentServePlugin(repoRoot: string, env: NodeJS.ProcessEnv = process.env): Plugin | null {
  const dir = contentDir(repoRoot, env);
  if (dir === null) return null;
  const publicHost = env.GEN_GAME_PUBLIC_HOST;
  const handler = createContentHandler(dir, CONTENT_PREFIX, publicHost ? [publicHost] : []);
  return {
    name: 'gen-content-serve',
    apply: (_config, { command }) => command === 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => { void handler(req, res, next); });
      server.config.logger.info(`[gen-content] serving ${dir} read-only at ${CONTENT_PREFIX}`);
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => { void handler(req, res, next); });
      server.config.logger.info(`[gen-content] serving ${dir} read-only at ${CONTENT_PREFIX}`);
    },
  };
}
