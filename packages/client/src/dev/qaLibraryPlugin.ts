// Vite DEV-ONLY plugin for the QA library seam (`?qa-library=http`, qaLibraryStore.ts). A folder on the dev machine, read and write, behind /__gen/qa-library/:
//   GET/HEAD <path>   the file        GET <dir>/?list=1   JSON [{name, kind, size}]        PUT <path>   writes it (atomic: temp file + rename)        DELETE <path>   removes a file or tree
// On only for `vite serve` and only when GEN_QA_LIBRARY names a directory. It refuses to start when the directory is inside the Zero Hour data, contains it, is inside the repo,
// or is not under /private/tmp, /tmp or the user's temp area; writes need `x-gen-qa-library-write: 1` and an Origin naming the request's own host. Node-only; the browser bundle never imports it.
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { realpathSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

export const QA_LIBRARY_PREFIX = '/__gen/qa-library/';
// Windows paths compare without case; everywhere else they are exact.
const fold = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p);
const isInside = (inner: string, outer: string): boolean => { const i = fold(inner); const o = fold(outer); return i === o || i.startsWith(o.endsWith(sep) ? o : o + sep); };

/** The temp areas a QA library may live in: the macOS/Linux ones, and this machine's own temp directory (`%TEMP%` on Windows, `$TMPDIR` elsewhere). */
export const defaultTempRoots = (): string[] => ['/private/tmp', '/tmp', '/private/var/folders', tmpdir()];

export function qaLibraryDir(env: NodeJS.ProcessEnv, repoRoot: string, tempRoots: readonly string[] = defaultTempRoots()): string | null {
  const raw = env.GEN_QA_LIBRARY;
  if (!raw) return null;
  const real = (p: string): string => { try { return realpathSync.native(p); } catch { return resolve(p); } };
  try { if (!statSync(raw).isDirectory()) return null; } catch { return null; }
  const dir = real(raw);
  for (const key of ['GEN_ZH_DATA', 'GEN_GENERALS_DATA'] as const) {
    const data = env[key];
    if (data && (isInside(dir, real(data)) || isInside(real(data), dir))) throw new Error(`GEN_QA_LIBRARY (${dir}) overlaps the Zero Hour data: refusing to start`);
  }
  if (isInside(dir, real(repoRoot))) throw new Error(`GEN_QA_LIBRARY (${dir}) is inside the repo: refusing to start`);
  if (!tempRoots.some((root) => isInside(dir, root) || isInside(dir, real(root)))) throw new Error(`GEN_QA_LIBRARY (${dir}) is not under a temp directory: refusing to start`);
  return dir;
}

function safe(root: string, urlPath: string): string | null {
  let rel: string;
  try { rel = decodeURIComponent(urlPath); } catch { return null; }
  if (rel.split('/').some((s) => s === '..' || s === '.') || rel.includes('\0') || rel.includes('\\')) return null;
  const full = resolve(join(root, rel));
  return isInside(full, root) ? full : null;
}

async function body(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const c of req) parts.push(c as Buffer);
  return Buffer.concat(parts);
}

export function createQaLibraryHandler(root: string): (req: IncomingMessage, res: ServerResponse, next: () => void) => Promise<void> {
  return async (req, res, next) => {
    const raw = req.url ?? '';
    if (!raw.startsWith(QA_LIBRARY_PREFIX)) { next(); return; }
    const u = new URL(raw, 'http://x');
    const rel = u.pathname.slice(QA_LIBRARY_PREFIX.length);
    const full = safe(root, rel.replace(/\/$/, ''));
    const send = (code: number, text = ''): void => { res.statusCode = code; res.end(text); };
    if (full === null) { send(400, 'bad path'); return; }
    try {
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (u.searchParams.has('list')) {
          const entries = await readdir(full, { withFileTypes: true }).catch(() => []);
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(entries.map((e) => ({ name: e.name, kind: e.isDirectory() ? 'directory' : 'file' }))));
          return;
        }
        const st = await stat(full).catch(() => null);
        if (st === null || !st.isFile()) { send(404); return; }
        res.setHeader('content-length', st.size);
        res.setHeader('content-type', 'application/octet-stream');
        if (req.method === 'HEAD') { res.end(); return; }
        res.end(await readFile(full));
        return;
      }
      if (req.method === 'PUT' || req.method === 'DELETE') {
        const origin = req.headers.origin;
        if (req.headers['x-gen-qa-library-write'] !== '1' || (origin !== undefined && new URL(origin).host !== req.headers.host)) { send(403, 'write refused'); return; }
        if (req.method === 'DELETE') { await rm(full, { recursive: true, force: true }); send(200); return; }
        await mkdir(dirname(full), { recursive: true });
        const tmp = `${full}.tmp`;
        await writeFile(tmp, await body(req));
        await rename(tmp, full);
        send(200);
        return;
      }
      send(405);
    } catch (e) {
      send(500, e instanceof Error ? e.message : String(e));
    }
  };
}

export function qaLibraryPlugin(repoRoot: string): Plugin | null {
  const dir = qaLibraryDir(process.env, repoRoot);
  if (dir === null) return null;
  const handler = createQaLibraryHandler(dir);
  return { name: 'gen-qa-library', apply: 'serve', configureServer(server) { server.middlewares.use((req, res, next) => { void handler(req, res, next); }); } };
}
