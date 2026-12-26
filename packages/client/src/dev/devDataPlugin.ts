// Vite DEV-ONLY plugin (decision D7): serves a Zero Hour install read-only on the dev server so
// browser QA can run on real data without the native folder picker.
//
//   GET /__gen/data/status            -> {"zh":true,"base":true|false}
//   GET /__gen/data/{zh|base}/        -> JSON listing [{name, kind, size?}]
//   GET /__gen/data/{zh|base}/<path>  -> file bytes; supports Range (206) and HEAD
//   GET /__gen/data/packs/<path>      -> the same for GEN_PACKS_DIR, generated packs kept out of git
//
// Enabled only when GEN_ZH_DATA is set and only for `vite serve` and `vite preview` (see vite.config.ts); it is
// never part of a build. Node-only code: nothing in the browser bundle imports this file.
import { createReadStream } from 'node:fs';
import { readdir, realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

export const DATA_PREFIX = '/__gen/data/';

export interface DevDataRoots { zh: string; base: string | null; packs?: string | null }
export type ByteRange = { start: number; end: number };

/**
 * Parses a single-range `Range: bytes=...` header against a file size.
 * Returns null when there is no header, 'invalid' when it cannot be satisfied.
 * Multi-range requests are not supported and are treated as invalid.
 */
export function parseRange(header: string | undefined, size: number): ByteRange | 'invalid' | null {
  if (header === undefined) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m) return 'invalid';
  const [, a = '', b = ''] = m;
  if (a === '' && b === '') return 'invalid';
  let start: number;
  let end: number;
  if (a === '') {
    const suffix = Number(b);
    if (suffix === 0) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(a);
    end = b === '' ? size - 1 : Math.min(Number(b), size - 1);
  }
  if (start >= size || start > end) return 'invalid';
  return { start, end };
}

/**
 * Segment forms that mean something other than a plain name on Windows (and never occur in a Zero Hour install): a drive or NTFS stream
 * (`C:`, `file::$DATA`), a trailing dot or space (Windows drops it, so `name.` aliases `name`), a wildcard or other reserved character,
 * and a DOS device name (`CON`, `NUL`, `COM1`, `aux.txt`). Refused on every OS so a Mac test covers the Windows rule.
 */
export function isWindowsSpecial(seg: string): boolean {
  if (/[:<>"|?*\x00-\x1f]/.test(seg)) return true;
  if (/[. ]$/.test(seg)) return true;
  return /^(con|prn|aux|nul|conin\$|conout\$|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])(\..*)?$/i.test(seg);
}

/**
 * Maps URL path segments (still percent-encoded) to a path inside `root`, or null if the
 * request is not a plain relative path under it. Rejects empty segments (absolute paths and
 * '//'), '.' and '..', encoded separators, backslashes and NUL, then re-checks the real path
 * so a symlink cannot lead out of the root.
 */
export async function resolveInside(root: string, rawSegments: readonly string[]): Promise<string | null> {
  let rel = '';
  for (const raw of rawSegments) {
    let seg: string;
    try { seg = decodeURIComponent(raw); } catch { return null; }
    if (seg === '' || seg === '.' || seg === '..' || /[\\/\0]/.test(seg) || isWindowsSpecial(seg)) return null;
    rel = rel === '' ? seg : join(rel, seg);
  }
  const rootReal = await realpath(root);
  const target = resolve(rootReal, rel);
  if (target !== rootReal && !target.startsWith(rootReal + sep)) return null;
  try {
    const real = await realpath(target);
    if (real !== rootReal && !real.startsWith(rootReal + sep)) return null;
    return real;
  } catch {
    return target; // does not exist; the caller turns this into a 404
  }
}

function send(res: ServerResponse, status: number, body: string, type = 'text/plain; charset=utf-8'): void {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(body);
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
export function hostAllowed(req: IncomingMessage, extraHosts: ReadonlySet<string>): boolean {
  const host = (req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
  return LOOPBACK_HOSTS.has(host) || extraHosts.has(host);
}

/** The request handler, separated from Vite so tests can mount it on a plain http server. */
/** `extraHosts`: exact host names allowed besides loopback, e.g. the tailnet front door. */
export function createDataHandler(roots: DevDataRoots, prefix = DATA_PREFIX, extraHosts: readonly string[] = []) {
  const extra = new Set(extraHosts.map((h) => h.toLowerCase()));
  return async function handle(req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> {
    const url = req.url ?? '';
    const qs = url.indexOf('?');
    const pathname = qs >= 0 ? url.slice(0, qs) : url;
    if (!pathname.startsWith(prefix)) return next();
    try {
      if (!hostAllowed(req, extra)) return send(res, 403, 'forbidden host');
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        return send(res, 405, 'read-only');
      }
      const rest = pathname.slice(prefix.length);
      if (rest === 'status') {
        return send(res, 200, JSON.stringify({ zh: true, base: roots.base !== null }), 'application/json');
      }
      const segments = rest.split('/');
      const which = segments.shift();
      const root = which === 'zh' ? roots.zh : which === 'base' ? roots.base : which === 'packs' ? roots.packs ?? null : undefined;
      if (root === undefined) return send(res, 404, 'unknown root');
      if (root === null) return send(res, 404, 'root not configured');
      const trailingSlash = segments.length > 0 && segments[segments.length - 1] === '';
      if (trailingSlash) segments.pop();
      const file = await resolveInside(root, segments);
      if (file === null) return send(res, 403, 'forbidden path');
      let st;
      try { st = await stat(file); } catch { return send(res, 404, 'not found'); }

      if (st.isDirectory()) {
        const names = await readdir(file, { withFileTypes: true });
        const entries = await Promise.all(names.map(async (d) => {
          const full = join(file, d.name);
          const s = await stat(full).catch(() => null);
          if (!s) return null;
          return s.isDirectory() ? { name: d.name, kind: 'directory' as const } : { name: d.name, kind: 'file' as const, size: s.size, mtime: Math.floor(s.mtimeMs) };
        }));
        const list = entries.filter((e) => e !== null).sort((a, b) => (a.name < b.name ? -1 : 1));
        return send(res, 200, JSON.stringify(list), 'application/json');
      }
      if (trailingSlash) return send(res, 404, 'not a directory');

      const range = parseRange(req.headers.range, st.size);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (range === 'invalid') {
        res.statusCode = 416;
        res.setHeader('Content-Range', `bytes */${st.size}`);
        res.end();
        return;
      }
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
      if (!res.headersSent) send(res, 500, e instanceof Error ? e.message : 'error');
      else res.destroy();
    }
  };
}

/** Returns the plugin, or null when GEN_ZH_DATA is not set. */
export function devDataPlugin(env: NodeJS.ProcessEnv = process.env): Plugin | null {
  const zh = env.GEN_ZH_DATA;
  if (!zh) return null;
  const guess = join(zh, 'ZH_Generals');
  const base = env.GEN_GENERALS_DATA ?? (existsSync(guess) ? guess : null);
  const publicHost = env.GEN_VIEWER_PUBLIC_HOST;
  const packs = env.GEN_PACKS_DIR !== undefined && existsSync(env.GEN_PACKS_DIR) ? env.GEN_PACKS_DIR : null;
  const handler = createDataHandler({ zh, base, packs }, DATA_PREFIX, publicHost ? [publicHost] : []);
  return {
    name: 'gen-dev-data',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => { void handler(req, res, next); });
      server.config.logger.info(`[gen-dev-data] serving read-only: zh=${zh} base=${base ?? '(none)'} packs=${packs ?? '(none)'}`);
    },
    // `vite preview` (a production build served by the game service) gets the same read-only endpoint. It is middleware: nothing of it is in the bundle.
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => { void handler(req, res, next); });
      server.config.logger.info(`[gen-dev-data] serving read-only: zh=${zh} base=${base ?? '(none)'} packs=${packs ?? '(none)'}`);
    },
  };
}
